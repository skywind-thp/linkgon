import { useEffect, useMemo, useRef, useState, FormEvent } from 'react';
import {
  GoogleAuthProvider,
  User,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  Link2,
  Copy,
  Check,
  QrCode,
  ExternalLink,
  Pencil,
  Trash2,
  Search,
  BarChart3,
  Power,
  Loader2,
  Sparkles,
  AlertCircle,
  LogOut,
  CheckCircle2,
  XCircle,
  SlidersHorizontal,
} from 'lucide-react';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import type { AliasStatus, ShortLink } from './types';
import {
  CODE_REGEX,
  RESERVED_CODES,
  buildShortUrl,
  extractDomain,
  formatRelativeTimeVi,
  generateShortCode,
  normalizeUrl,
} from './utils';
import { QrModal } from './components/QrModal';
import { EditLinkModal } from './components/EditLinkModal';

type FilterStatus = 'all' | 'active' | 'paused';

function getStandaloneUrl(): string {
  const url = new URL(window.location.href);
  if (url.hostname === '127.0.0.1') {
    url.hostname = 'localhost';
  }
  return url.toString();
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [showBrowserSignInLink, setShowBrowserSignInLink] = useState(false);

  // Shortener form state
  const [longUrl, setLongUrl] = useState('');
  const [customAlias, setCustomAlias] = useState('');
  const [title, setTitle] = useState('');
  const [showOptions, setShowOptions] = useState(true);
  const [aliasStatus, setAliasStatus] = useState<AliasStatus>('idle');
  const [aliasMessage, setAliasMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [latestLink, setLatestLink] = useState<ShortLink | null>(null);

  // Links list state
  const [links, setLinks] = useState<ShortLink[]>([]);
  const [linksLoading, setLinksLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterStatus, setFilterStatus] = useState<FilterStatus>('all');

  // UI state
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [qrLink, setQrLink] = useState<ShortLink | null>(null);
  const [editingLink, setEditingLink] = useState<ShortLink | null>(null);
  const toastTimer = useRef<number | null>(null);

  // Redirect 127.0.0.1 to localhost for Firebase Auth compatibility
  useEffect(() => {
    const standalone = new URL(window.location.href);
    if (standalone.hostname === '127.0.0.1') {
      standalone.hostname = 'localhost';
      window.location.replace(standalone.toString());
    }
  }, []);

  // Auth listener + scoped Firestore listener
  useEffect(() => {
    let unsubLinks: Unsubscribe | null = null;
    const unsubAuth = onAuthStateChanged(auth, (currentUser) => {
      unsubLinks?.();
      unsubLinks = null;
      setUser(currentUser);
      setAuthReady(true);

      if (!currentUser) {
        setLinks([]);
        setLinksLoading(false);
        return;
      }

      setLinksLoading(true);
      const q = query(collection(db, 'links'), where('ownerId', '==', currentUser.uid));
      unsubLinks = onSnapshot(
        q,
        (snapshot) => {
          const items: ShortLink[] = snapshot.docs.map((docSnap) => {
            const data = docSnap.data();
            return {
              id: docSnap.id,
              code: String(data.code || docSnap.id),
              originalUrl: String(data.originalUrl || ''),
              title: typeof data.title === 'string' ? data.title : '',
              ownerId: String(data.ownerId || ''),
              isActive: Boolean(data.isActive),
              clickCount: typeof data.clickCount === 'number' ? data.clickCount : 0,
              createdAt: data.createdAt ?? null,
              updatedAt: data.updatedAt ?? null,
              lastClickedAt: data.lastClickedAt ?? null,
            };
          });
          items.sort((a, b) => {
            const am = a.createdAt?.toMillis?.() ?? Date.now();
            const bm = b.createdAt?.toMillis?.() ?? Date.now();
            return bm - am;
          });
          setLinks(items);
          setLinksLoading(false);
        },
        (err) => {
          setLinksLoading(false);
          handleFirestoreError(err, OperationType.LIST, 'links');
        }
      );
    });

    return () => {
      unsubLinks?.();
      unsubAuth();
    };
  }, []);

  // Debounced live custom alias availability check
  useEffect(() => {
    const trimmed = customAlias.trim();
    if (!trimmed) {
      setAliasStatus('idle');
      setAliasMessage('');
      return;
    }

    if (!CODE_REGEX.test(trimmed)) {
      setAliasStatus('invalid');
      setAliasMessage('Gồm 3–40 ký tự: chữ cái, số, dấu gạch ngang (-) hoặc gạch dưới (_).');
      return;
    }

    if (RESERVED_CODES.has(trimmed.toLowerCase())) {
      setAliasStatus('reserved');
      setAliasMessage('Tên này được hệ thống sử dụng, vui lòng chọn tên khác.');
      return;
    }

    setAliasStatus('checking');
    setAliasMessage('Đang kiểm tra...');

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(`/api/links/check?code=${encodeURIComponent(trimmed)}`, {
          signal: controller.signal,
        });
        const data = await res.json();
        if (data.available) {
          setAliasStatus('available');
          setAliasMessage('Đường dẫn có thể sử dụng!');
        } else if (data.reason === 'reserved') {
          setAliasStatus('reserved');
          setAliasMessage(data.message || 'Tên này được hệ thống sử dụng.');
        } else if (data.reason === 'invalid_format') {
          setAliasStatus('invalid');
          setAliasMessage(data.message || 'Định dạng chưa hợp lệ.');
        } else {
          setAliasStatus('taken');
          setAliasMessage(data.message || 'Tên rút gọn này đã có người sử dụng.');
        }
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        setAliasStatus('idle');
        setAliasMessage('');
      }
    }, 350);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [customAlias]);

  const showToast = (msg: string) => {
    setToast(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2600);
  };

  const handleCopy = async (text: string, id?: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
    }
    if (id) {
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    }
    showToast('Đã sao chép đường dẫn vào bộ nhớ tạm!');
  };

  const handleGoogleSignIn = async (): Promise<User | null> => {
    const standalone = new URL(window.location.href);
    if (standalone.hostname === '127.0.0.1') {
      standalone.hostname = 'localhost';
      window.location.replace(standalone.toString());
      return null;
    }

    setAuthLoading(true);
    setShowBrowserSignInLink(false);
    setFormError('');
    try {
      const result = await signInWithPopup(auth, new GoogleAuthProvider());
      return result.user;
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (
        window.self !== window.top ||
        code === 'auth/popup-blocked' ||
        code === 'auth/popup-closed-by-user' ||
        code === 'auth/cancelled-popup-request' ||
        code === 'auth/unauthorized-domain'
      ) {
        setShowBrowserSignInLink(true);
      }
      setFormError('Vui lòng đăng nhập Google để lưu và quản lý đường dẫn rút gọn.');
      return null;
    } finally {
      setAuthLoading(false);
    }
  };

  const handleShorten = async (e: FormEvent) => {
    e.preventDefault();
    setFormError('');

    const normalized = normalizeUrl(longUrl);
    if (!normalized) {
      setFormError('Vui lòng nhập đường dẫn web hợp lệ (ví dụ: https://example.com/bai-viet).');
      return;
    }

    const desiredAlias = customAlias.trim();
    if (desiredAlias) {
      if (!CODE_REGEX.test(desiredAlias)) {
        setFormError('Tên rút gọn tùy chỉnh gồm 3–40 ký tự (chữ, số, dấu - hoặc _).');
        return;
      }
      if (RESERVED_CODES.has(desiredAlias.toLowerCase())) {
        setFormError('Tên rút gọn này được hệ thống sử dụng, vui lòng chọn tên khác.');
        return;
      }
      if (aliasStatus === 'taken') {
        setFormError('Tên rút gọn này đã có người sử dụng, vui lòng chọn tên khác.');
        return;
      }
    }

    const trimmedTitle = title.trim();
    if (trimmedTitle.length > 120) {
      setFormError('Ghi chú / tiêu đề tối đa 120 ký tự.');
      return;
    }

    setSubmitting(true);
    try {
      let currentUser = auth.currentUser;
      if (!currentUser) {
        currentUser = await handleGoogleSignIn();
        if (!currentUser) return;
      }

      let finalCode = desiredAlias;
      if (!finalCode) {
        // Generate a unique short code and verify availability
        for (let attempt = 0; attempt < 5; attempt++) {
          const candidate = generateShortCode(attempt < 3 ? 6 : 7);
          if (RESERVED_CODES.has(candidate.toLowerCase())) continue;
          try {
            const checkRes = await fetch(`/api/links/check?code=${encodeURIComponent(candidate)}`);
            const checkData = await checkRes.json();
            if (checkData.available) {
              finalCode = candidate;
              break;
            }
          } catch {
            finalCode = candidate;
            break;
          }
        }
        if (!finalCode) {
          finalCode = generateShortCode(8);
        }
      } else {
        // Re-check custom alias right before writing
        try {
          const checkRes = await fetch(`/api/links/check?code=${encodeURIComponent(finalCode)}`);
          const checkData = await checkRes.json();
          if (!checkData.available) {
            setAliasStatus(checkData.reason === 'reserved' ? 'reserved' : 'taken');
            setAliasMessage(checkData.message || 'Tên rút gọn này đã có người sử dụng.');
            setFormError(checkData.message || 'Tên rút gọn này đã có người sử dụng.');
            return;
          }
        } catch {
          // Proceed and let Firestore rules enforce uniqueness
        }
      }

      const payload: Record<string, unknown> = {
        code: finalCode,
        originalUrl: normalized,
        ownerId: currentUser.uid,
        isActive: true,
        clickCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (trimmedTitle) {
        payload.title = trimmedTitle;
      }

      try {
        await setDoc(doc(db, 'links', finalCode), payload);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.toLowerCase().includes('permission')) {
          setFormError(
            desiredAlias
              ? 'Tên rút gọn này có thể đã tồn tại. Vui lòng chọn tên khác.'
              : 'Không thể tạo đường dẫn lúc này. Vui lòng thử lại.'
          );
          return;
        }
        handleFirestoreError(err, OperationType.CREATE, `links/${finalCode}`);
      }

      const created: ShortLink = {
        id: finalCode,
        code: finalCode,
        originalUrl: normalized,
        title: trimmedTitle,
        ownerId: currentUser.uid,
        isActive: true,
        clickCount: 0,
      };
      setLatestLink(created);
      setLongUrl('');
      setCustomAlias('');
      setTitle('');
      setAliasStatus('idle');
      setAliasMessage('');
      showToast('Tạo đường dẫn rút gọn thành công!');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateLink = async (
    link: ShortLink,
    data: { originalUrl: string; title: string; isActive: boolean }
  ) => {
    const updatePayload: Record<string, unknown> = {
      originalUrl: data.originalUrl,
      isActive: data.isActive,
      updatedAt: serverTimestamp(),
    };
    if (data.title) {
      updatePayload.title = data.title;
    } else {
      updatePayload.title = '';
    }
    try {
      await updateDoc(doc(db, 'links', link.code), updatePayload);
      showToast('Đã cập nhật đường dẫn!');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `links/${link.code}`);
    }
  };

  const handleToggleActive = async (link: ShortLink) => {
    try {
      await updateDoc(doc(db, 'links', link.code), {
        isActive: !link.isActive,
        updatedAt: serverTimestamp(),
      });
      showToast(link.isActive ? 'Đã tạm dừng liên kết.' : 'Đã kích hoạt lại liên kết.');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `links/${link.code}`);
    }
  };

  const handleDeleteLink = async (link: ShortLink) => {
    const confirmed = window.confirm(`Bạn có chắc muốn xóa đường dẫn /${link.code}?`);
    if (!confirmed) return;
    try {
      await deleteDoc(doc(db, 'links', link.code));
      if (latestLink?.code === link.code) setLatestLink(null);
      showToast('Đã xóa đường dẫn.');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `links/${link.code}`);
    }
  };

  const stats = useMemo(() => {
    const totalLinks = links.length;
    const totalClicks = links.reduce((sum, item) => sum + (item.clickCount || 0), 0);
    const activeLinks = links.filter((item) => item.isActive).length;
    return { totalLinks, totalClicks, activeLinks };
  }, [links]);

  const filteredLinks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return links.filter((item) => {
      if (filterStatus === 'active' && !item.isActive) return false;
      if (filterStatus === 'paused' && item.isActive) return false;
      if (!q) return true;
      return (
        item.code.toLowerCase().includes(q) ||
        item.originalUrl.toLowerCase().includes(q) ||
        (item.title || '').toLowerCase().includes(q)
      );
    });
  }, [links, searchQuery, filterStatus]);

  const shortHostLabel = typeof window !== 'undefined' ? window.location.host : 'linkgon';

  return (
    <div className="min-h-screen bg-slate-50 bg-grid text-slate-900">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm shadow-indigo-600/25">
              <Link2 className="h-5 w-5" />
            </div>
            <div className="leading-tight">
              <span className="text-lg font-extrabold tracking-tight text-slate-900">
                Link<span className="text-indigo-600">Gọn</span>
              </span>
              <span className="ml-2 hidden rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-600 sm:inline-block">
                Rút gọn thông minh
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {!authReady ? (
              <div className="h-9 w-24 animate-pulse rounded-xl bg-slate-100" />
            ) : user ? (
              <div className="flex items-center gap-2.5">
                <div className="hidden items-center gap-2 rounded-full border border-slate-200 bg-slate-50 py-1 pl-1 pr-3 sm:flex">
                  {user.photoURL ? (
                    <img
                      src={user.photoURL}
                      alt={user.displayName || 'Người dùng'}
                      className="h-6 w-6 rounded-full object-cover"
                    />
                  ) : (
                    <div className="flex h-6 w-6 items-center justify-center rounded-full bg-indigo-100 text-xs font-bold text-indigo-700">
                      {(user.displayName || user.email || 'U')[0].toUpperCase()}
                    </div>
                  )}
                  <span className="max-w-[140px] truncate text-xs font-semibold text-slate-700">
                    {user.displayName || user.email}
                  </span>
                </div>
                <button
                  onClick={() => signOut(auth)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                  title="Đăng xuất"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Đăng xuất</span>
                </button>
              </div>
            ) : (
              <button
                onClick={handleGoogleSignIn}
                disabled={authLoading}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 shadow-sm transition hover:border-indigo-200 hover:bg-indigo-50/50 disabled:opacity-60 sm:text-sm"
              >
                {authLoading ? (
                  <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
                ) : (
                  <Sparkles className="h-4 w-4 text-indigo-600" />
                )}
                Đăng nhập với Google
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 pb-20 pt-10 sm:px-6 sm:pt-14">
        {/* Hero */}
        <section className="mx-auto mb-8 max-w-2xl text-center">
          <h1 className="text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl md:text-5xl">
            Rút gọn đường dẫn{' '}
            <span className="bg-gradient-to-r from-indigo-600 to-violet-600 bg-clip-text text-transparent">
              nhanh &amp; chuyên nghiệp
            </span>
          </h1>
          <p className="mx-auto mt-3.5 max-w-xl text-sm leading-relaxed text-slate-600 sm:text-base">
            Biến những đường link dài ngoằng thành liên kết ngắn gọn, dễ nhớ. Hỗ trợ tùy chỉnh tên
            đường dẫn, tạo mã QR sắc nét và thống kê lượt truy cập tức thì.
          </p>
        </section>

        {/* Shortener Card */}
        <section className="mx-auto max-w-3xl">
          <div className="rounded-3xl border border-slate-200/90 bg-white p-5 shadow-xl shadow-slate-200/50 sm:p-7">
            <form onSubmit={handleShorten} className="space-y-4">
              <div>
                <label
                  htmlFor="long-url"
                  className="mb-1.5 block text-sm font-semibold text-slate-800"
                >
                  Đường dẫn gốc cần rút gọn
                </label>
                <div className="flex flex-col gap-2.5 sm:flex-row">
                  <div className="relative flex-1">
                    <Link2 className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      id="long-url"
                      type="text"
                      value={longUrl}
                      onChange={(e) => setLongUrl(e.target.value)}
                      maxLength={2048}
                      placeholder="Dán đường link dài tại đây (ví dụ: https://example.com/...)"
                      className="w-full rounded-2xl border border-slate-200 bg-slate-50 py-3.5 pl-10 pr-4 text-sm text-slate-900 placeholder:text-slate-400 outline-none transition focus:border-indigo-500 focus:bg-white focus:ring-4 focus:ring-indigo-500/10"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={submitting || aliasStatus === 'taken' || aliasStatus === 'reserved'}
                    className="inline-flex shrink-0 items-center justify-center gap-2 rounded-2xl bg-indigo-600 px-6 py-3.5 text-sm font-bold text-white shadow-md shadow-indigo-600/20 transition hover:bg-indigo-700 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Đang tạo...
                      </>
                    ) : (
                      'Rút gọn ngay'
                    )}
                  </button>
                </div>
              </div>

              {/* Optional toggle */}
              <div className="flex items-center justify-between pt-0.5">
                <button
                  type="button"
                  onClick={() => setShowOptions((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 transition hover:text-indigo-600"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  {showOptions ? 'Ẩn tùy chọn nâng cao' : 'Tùy chỉnh tên đường dẫn & ghi chú'}
                </button>
                {!user && (
                  <span className="text-[11px] text-slate-500">
                    Đăng nhập Google khi nhấn lưu link
                  </span>
                )}
              </div>

              {showOptions && (
                <div className="grid gap-3.5 rounded-2xl border border-slate-100 bg-slate-50/80 p-4 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="custom-alias"
                      className="mb-1.5 block text-xs font-semibold text-slate-700"
                    >
                      Tên rút gọn tùy chỉnh (tùy chọn)
                    </label>
                    <div className="flex items-center overflow-hidden rounded-xl border border-slate-200 bg-white focus-within:border-indigo-500 focus-within:ring-4 focus-within:ring-indigo-500/10">
                      <span className="max-w-[125px] truncate border-r border-slate-200 bg-slate-50 px-2.5 py-2.5 font-mono text-xs text-slate-500">
                        {shortHostLabel}/
                      </span>
                      <input
                        id="custom-alias"
                        type="text"
                        value={customAlias}
                        onChange={(e) => setCustomAlias(e.target.value)}
                        maxLength={40}
                        placeholder="ten-cua-ban"
                        className="w-full min-w-0 bg-transparent px-3 py-2.5 font-mono text-xs text-slate-900 placeholder:text-slate-400 outline-none"
                      />
                    </div>
                    {aliasStatus !== 'idle' && (
                      <div
                        className={`mt-1.5 flex items-center gap-1 text-[11px] font-medium ${
                          aliasStatus === 'available'
                            ? 'text-emerald-600'
                            : aliasStatus === 'checking'
                              ? 'text-slate-500'
                              : 'text-rose-600'
                        }`}
                      >
                        {aliasStatus === 'available' && <CheckCircle2 className="h-3.5 w-3.5" />}
                        {aliasStatus === 'checking' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                        {(aliasStatus === 'taken' ||
                          aliasStatus === 'invalid' ||
                          aliasStatus === 'reserved') && <XCircle className="h-3.5 w-3.5" />}
                        <span>{aliasMessage}</span>
                      </div>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="link-title"
                      className="mb-1.5 block text-xs font-semibold text-slate-700"
                    >
                      Ghi chú / Tiêu đề (tùy chọn)
                    </label>
                    <input
                      id="link-title"
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      maxLength={120}
                      placeholder="Ví dụ: Tài liệu họp nhóm, Link ưu đãi..."
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs text-slate-900 placeholder:text-slate-400 outline-none transition focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10"
                    />
                  </div>
                </div>
              )}

              {formError && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
                  <div className="flex items-center gap-2">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    <span>{formError}</span>
                  </div>
                  {showBrowserSignInLink && (
                    <a
                      href={getStandaloneUrl()}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700"
                    >
                      Mở trên trình duyệt để đăng nhập
                    </a>
                  )}
                </div>
              )}
            </form>

            {/* Newly Created Highlight */}
            {latestLink && (
              <div className="mt-5 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4">
                <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                  <div className="min-w-0">
                    <div className="mb-1 inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700">
                      <CheckCircle2 className="h-4 w-4" />
                      Đường dẫn rút gọn đã sẵn sàng!
                    </div>
                    <div className="truncate font-mono text-base font-bold text-indigo-700">
                      {buildShortUrl(latestLink.code)}
                    </div>
                    <div className="truncate text-xs text-slate-500">
                      Đích: {latestLink.originalUrl}
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <button
                      onClick={() => handleCopy(buildShortUrl(latestLink.code), `latest-${latestLink.code}`)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-indigo-700"
                    >
                      {copiedId === `latest-${latestLink.code}` ? (
                        <Check className="h-3.5 w-3.5" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      {copiedId === `latest-${latestLink.code}` ? 'Đã chép' : 'Sao chép'}
                    </button>
                    <button
                      onClick={() => setQrLink(latestLink)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                    >
                      <QrCode className="h-3.5 w-3.5" />
                      Mã QR
                    </button>
                    <a
                      href={buildShortUrl(latestLink.code)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      Mở
                    </a>
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Stats & Links Management */}
        <section className="mx-auto mt-10 max-w-4xl">
          {user ? (
            <>
              {/* Stats row */}
              <div className="mb-6 grid grid-cols-3 gap-3 sm:gap-4">
                <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
                  <div className="text-xs font-medium text-slate-500">Tổng đường dẫn</div>
                  <div className="mt-1 text-2xl font-extrabold text-slate-900">
                    {stats.totalLinks}
                  </div>
                </div>
                <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
                  <div className="flex items-center gap-1 text-xs font-medium text-slate-500">
                    <BarChart3 className="h-3.5 w-3.5 text-indigo-500" />
                    Tổng lượt nhấn
                  </div>
                  <div className="mt-1 text-2xl font-extrabold text-indigo-600">
                    {stats.totalClicks}
                  </div>
                </div>
                <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
                  <div className="text-xs font-medium text-slate-500">Đang hoạt động</div>
                  <div className="mt-1 text-2xl font-extrabold text-emerald-600">
                    {stats.activeLinks}
                  </div>
                </div>
              </div>

              {/* Filter & Search bar */}
              <div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                <h2 className="text-lg font-bold text-slate-900">Đường dẫn của bạn</h2>
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Tìm theo mã, link gốc, ghi chú..."
                      className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-xs text-slate-800 outline-none transition focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10 sm:w-60"
                    />
                  </div>
                  <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1">
                    {(
                      [
                        { id: 'all', label: 'Tất cả' },
                        { id: 'active', label: 'Hoạt động' },
                        { id: 'paused', label: 'Tạm dừng' },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        onClick={() => setFilterStatus(tab.id)}
                        className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                          filterStatus === tab.id
                            ? 'bg-indigo-600 text-white'
                            : 'text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Links list */}
              {linksLoading ? (
                <div className="flex items-center justify-center rounded-2xl border border-slate-200 bg-white py-14 text-sm text-slate-500">
                  <Loader2 className="mr-2 h-4 w-4 animate-spin text-indigo-600" />
                  Đang tải danh sách đường dẫn...
                </div>
              ) : filteredLinks.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-white/70 px-6 py-12 text-center">
                  <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
                    <Link2 className="h-6 w-6" />
                  </div>
                  <h3 className="text-sm font-bold text-slate-800">
                    {links.length === 0
                      ? 'Bạn chưa có đường dẫn rút gọn nào'
                      : 'Không tìm thấy đường dẫn phù hợp'}
                  </h3>
                  <p className="mt-1 text-xs text-slate-500">
                    {links.length === 0
                      ? 'Dán một liên kết dài ở khung phía trên để tạo đường dẫn đầu tiên!'
                      : 'Hãy thử đổi từ khóa tìm kiếm hoặc bộ lọc trạng thái.'}
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredLinks.map((item) => {
                    const shortUrl = buildShortUrl(item.code);
                    return (
                      <div
                        key={item.code}
                        className={`rounded-2xl border bg-white p-4 shadow-sm transition hover:border-indigo-200 hover:shadow-md ${
                          item.isActive ? 'border-slate-200/90' : 'border-slate-200/70 opacity-80'
                        }`}
                      >
                        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <a
                                href={shortUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="truncate font-mono text-sm font-bold text-indigo-600 hover:underline sm:text-base"
                              >
                                {shortHostLabel}/{item.code}
                              </a>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                  item.isActive
                                    ? 'bg-emerald-50 text-emerald-700'
                                    : 'bg-amber-50 text-amber-700'
                                }`}
                              >
                                {item.isActive ? 'Hoạt động' : 'Tạm dừng'}
                              </span>
                            </div>

                            {item.title && (
                              <div className="mt-0.5 truncate text-sm font-semibold text-slate-800">
                                {item.title}
                              </div>
                            )}

                            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                              <span className="max-w-[320px] truncate" title={item.originalUrl}>
                                {extractDomain(item.originalUrl)} — {item.originalUrl}
                              </span>
                            </div>

                            <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px] font-medium text-slate-500">
                              <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 font-semibold text-slate-700">
                                <BarChart3 className="h-3 w-3 text-indigo-500" />
                                {item.clickCount} lượt nhấn
                              </span>
                              <span>Tạo {formatRelativeTimeVi(item.createdAt)}</span>
                              {item.lastClickedAt && (
                                <span>Nhấn gần nhất {formatRelativeTimeVi(item.lastClickedAt)}</span>
                              )}
                            </div>
                          </div>

                          {/* Actions */}
                          <div className="flex shrink-0 items-center gap-1.5">
                            <button
                              onClick={() => handleCopy(shortUrl, item.code)}
                              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700"
                              title="Sao chép đường dẫn"
                            >
                              {copiedId === item.code ? (
                                <Check className="h-3.5 w-3.5 text-emerald-600" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" />
                              )}
                              <span className="hidden md:inline">
                                {copiedId === item.code ? 'Đã chép' : 'Sao chép'}
                              </span>
                            </button>
                            <button
                              onClick={() => setQrLink(item)}
                              className="rounded-xl border border-slate-200 bg-white p-2 text-slate-600 transition hover:bg-slate-50 hover:text-indigo-600"
                              title="Xem mã QR"
                              aria-label="Xem mã QR"
                            >
                              <QrCode className="h-4 w-4" />
                            </button>
                            <button
                              onClick={() => setEditingLink(item)}
                              className="rounded-xl border border-slate-200 bg-white p-2 text-slate-600 transition hover:bg-slate-50 hover:text-indigo-600"
                              title="Chỉnh sửa"
                              aria-label="Chỉnh sửa"
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                            <button
                              onClick={() => handleToggleActive(item)}
                              className={`rounded-xl border p-2 transition ${
                                item.isActive
                                  ? 'border-slate-200 bg-white text-slate-600 hover:bg-amber-50 hover:text-amber-600'
                                  : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                              }`}
                              title={item.isActive ? 'Tạm dừng' : 'Kích hoạt lại'}
                              aria-label={item.isActive ? 'Tạm dừng' : 'Kích hoạt lại'}
                            >
                              <Power className="h-4 w-4" />
                            </button>
                            <button
                              onClick={() => handleDeleteLink(item)}
                              className="rounded-xl border border-slate-200 bg-white p-2 text-slate-500 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
                              title="Xóa"
                              aria-label="Xóa"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          ) : (
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
                <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
                  <Link2 className="h-5 w-5" />
                </div>
                <h3 className="text-sm font-bold text-slate-900">Tên rút gọn tùy chỉnh</h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-500">
                  Tự chọn bí danh ngắn gọn, chuyên nghiệp và kiểm tra trùng lặp ngay khi gõ.
                </p>
              </div>
              <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
                <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                  <QrCode className="h-5 w-5" />
                </div>
                <h3 className="text-sm font-bold text-slate-900">Mã QR độ nét cao</h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-500">
                  Tạo và tải ảnh PNG mã QR tức thì cho từng liên kết để in ấn hoặc chia sẻ.
                </p>
              </div>
              <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
                <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-violet-50 text-violet-600">
                  <BarChart3 className="h-5 w-5" />
                </div>
                <h3 className="text-sm font-bold text-slate-900">Thống kê lượt nhấn</h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-500">
                  Theo dõi số lượt truy cập, tạm dừng hoặc cập nhật link đích bất cứ lúc nào.
                </p>
              </div>
            </div>
          )}
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-slate-200/70 bg-white/70 py-6 text-center text-xs text-slate-500">
        LinkGọn © {new Date().getFullYear()} — Công cụ rút gọn &amp; quản lý đường dẫn
      </footer>

      {/* Modals */}
      <QrModal link={qrLink} onClose={() => setQrLink(null)} onCopy={(t) => handleCopy(t)} />
      <EditLinkModal
        link={editingLink}
        onClose={() => setEditingLink(null)}
        onSave={handleUpdateLink}
      />

      {/* Toast */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-3 text-xs font-semibold text-white shadow-xl">
          <CheckCircle2 className="h-4 w-4 text-emerald-400" />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
