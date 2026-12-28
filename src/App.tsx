import { useCallback, useEffect, useMemo, useRef, useState, FormEvent } from 'react';
import {
  Link2,
  Copy,
  Check,
  QrCode,
  ExternalLink,
  Pencil,
  Infinity as InfinityIcon,
  Search,
  BarChart3,
  Power,
  Loader2,
  AlertCircle,
  CheckCircle2,
  XCircle,
  SlidersHorizontal,
  RefreshCw,
  KeyRound,
} from 'lucide-react';
import type { AliasStatus, ShortLink } from './types';
import {
  CODE_REGEX,
  RESERVED_CODES,
  buildShortUrl,
  extractDomain,
  formatRelativeTimeVi,
  getOrCreateClientId,
  normalizeUrl,
  setStoredClientId,
} from './utils';
import { QrModal } from './components/QrModal';
import { EditLinkModal } from './components/EditLinkModal';
import { AnalyticsModal } from './components/AnalyticsModal';
import { RecoveryModal } from './components/RecoveryModal';

type FilterStatus = 'all' | 'active' | 'paused';
const PAGE_SIZE = 50;

export default function App() {
  const [clientId, setClientId] = useState<string>(() => getOrCreateClientId());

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
  const [totalLinksCount, setTotalLinksCount] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [linksLoading, setLinksLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterStatus, setFilterStatus] = useState<FilterStatus>('all');

  // UI state
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [qrLink, setQrLink] = useState<ShortLink | null>(null);
  const [editingLink, setEditingLink] = useState<ShortLink | null>(null);
  const [analyticsLink, setAnalyticsLink] = useState<ShortLink | null>(null);
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const toastTimer = useRef<number | null>(null);

  const loadLinks = useCallback(
    async (silent = false, targetClientId?: string) => {
      const activeId = targetClientId || clientId;
      if (silent) {
        setRefreshing(true);
      } else {
        setLinksLoading(true);
      }
      try {
        const res = await fetch(`/api/links?limit=${PAGE_SIZE}&offset=0`, {
          headers: { 'X-Client-Id': activeId },
        });
        if (!res.ok) return;
        const data = await res.json();
        if (Array.isArray(data.links)) {
          setLinks(data.links);
          setTotalLinksCount(typeof data.total === 'number' ? data.total : data.links.length);
          setHasMore(Boolean(data.hasMore));
        }
      } catch (err) {
        console.error('Failed to load links:', err);
      } finally {
        setLinksLoading(false);
        setRefreshing(false);
      }
    },
    [clientId]
  );

  const handleLoadMore = async () => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    try {
      const res = await fetch(`/api/links?limit=${PAGE_SIZE}&offset=${links.length}`, {
        headers: { 'X-Client-Id': clientId },
      });
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.links)) {
        setLinks((prev) => {
          const existingCodes = new Set(prev.map((i) => i.code));
          const merged = [...prev];
          for (const item of data.links) {
            if (!existingCodes.has(item.code)) merged.push(item);
          }
          return merged;
        });
        setTotalLinksCount(typeof data.total === 'number' ? data.total : totalLinksCount);
        setHasMore(Boolean(data.hasMore));
      }
    } catch (err) {
      console.error('Failed to load more links:', err);
    } finally {
      setLoadingMore(false);
    }
  };

  // Initial load + refresh when returning to tab
  useEffect(() => {
    loadLinks(false);
    const onFocus = () => loadLinks(true);
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [loadLinks]);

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
    showToast('Đã sao chép vào bộ nhớ tạm!');
  };

  const handleRestoreClientId = (newId: string) => {
    if (!setStoredClientId(newId)) {
      showToast('Mã khôi phục không hợp lệ.');
      return;
    }
    setClientId(newId);
    setLatestLink(null);
    loadLinks(false, newId);
    showToast('Đã đồng bộ danh sách đường dẫn theo mã khôi phục!');
  };

  const handleShorten = async (e: FormEvent) => {
    e.preventDefault();
    setFormError('');

    const normalized = normalizeUrl(longUrl);
    if (!normalized) {
      setFormError(
        'Vui lòng nhập đường dẫn web công khai hợp lệ (ví dụ: https://example.com/bai-viet).'
      );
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
      const res = await fetch('/api/links', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Client-Id': clientId,
        },
        body: JSON.stringify({
          originalUrl: normalized,
          code: desiredAlias || undefined,
          title: trimmedTitle,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 409 && desiredAlias) {
          setAliasStatus('taken');
          setAliasMessage(data.error || 'Tên rút gọn này đã có người sử dụng.');
        }
        setFormError(data.error || 'Không thể tạo đường dẫn lúc này. Vui lòng thử lại.');
        return;
      }

      const created: ShortLink = data.link;
      setLatestLink(created);
      setLinks((prev) => [created, ...prev.filter((item) => item.code !== created.code)]);
      setTotalLinksCount((prev) => prev + 1);
      setLongUrl('');
      setCustomAlias('');
      setTitle('');
      setAliasStatus('idle');
      setAliasMessage('');
      showToast('Tạo đường dẫn rút gọn thành công!');
    } catch (err) {
      console.error('Error creating link:', err);
      setFormError('Lỗi kết nối, vui lòng thử lại.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateLink = async (
    link: ShortLink,
    payload: { originalUrl: string; title: string; isActive: boolean }
  ) => {
    const res = await fetch(`/api/links/${encodeURIComponent(link.code)}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'X-Client-Id': clientId,
      },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Không thể cập nhật đường dẫn.');
    }
    const updated: ShortLink = data.link;
    setLinks((prev) => prev.map((item) => (item.code === updated.code ? updated : item)));
    if (latestLink?.code === updated.code) setLatestLink(updated);
    if (analyticsLink?.code === updated.code) setAnalyticsLink(updated);
    showToast('Đã cập nhật đường dẫn!');
  };

  const handleToggleActive = async (link: ShortLink) => {
    try {
      await handleUpdateLink(link, {
        originalUrl: link.originalUrl,
        title: link.title || '',
        isActive: !link.isActive,
      });
      showToast(link.isActive ? 'Đã tạm dừng liên kết.' : 'Đã kích hoạt lại liên kết.');
    } catch (err) {
      console.error(err);
      showToast('Không thể thay đổi trạng thái.');
    }
  };

  const stats = useMemo(() => {
    const totalLinks = Math.max(totalLinksCount, links.length);
    const totalClicks = links.reduce((sum, item) => sum + (item.clickCount || 0), 0);
    const activeLinks = links.filter((item) => item.isActive).length;
    return { totalLinks, totalClicks, activeLinks };
  }, [links, totalLinksCount]);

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

  const shortHostLabel = typeof window !== 'undefined' ? window.location.host : 'linkgo.cloud.run';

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
                Link<span className="text-indigo-600">Go</span>
              </span>
              <span className="ml-2 hidden rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-600 sm:inline-block">
                Rút gọn tức thì
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="hidden items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700 md:inline-flex">
              <InfinityIcon className="h-3.5 w-3.5" />
              Lưu trữ trọn đời
            </span>
            <button
              onClick={() => setRecoveryOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-sm transition hover:border-indigo-200 hover:bg-indigo-50/60 hover:text-indigo-700"
              title="Sao lưu, xuất CSV/JSON hoặc khôi phục mã danh sách"
            >
              <KeyRound className="h-3.5 w-3.5 text-indigo-600" />
              <span>Sao lưu</span>
            </button>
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
            Biến đường link dài thành liên kết ngắn gọn, <strong>lưu trữ trọn đời</strong> và không
            cần đăng nhập. Hỗ trợ mã QR PNG/SVG và thống kê lượt nhấn theo ngày.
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
                      <span className="max-w-[140px] truncate border-r border-slate-200 bg-slate-50 px-2.5 py-2.5 font-mono text-xs text-slate-500">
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
                <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{formError}</span>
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
                      Đường dẫn rút gọn đã sẵn sàng (lưu trữ trọn đời)!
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
                      onClick={() =>
                        handleCopy(buildShortUrl(latestLink.code), `latest-${latestLink.code}`)
                      }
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
          {links.length > 0 || linksLoading ? (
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
                <div className="flex items-center gap-2">
                  <h2 className="text-lg font-bold text-slate-900">Đường dẫn đã tạo</h2>
                  <button
                    onClick={() => loadLinks(true)}
                    disabled={refreshing}
                    className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 transition hover:bg-slate-50 hover:text-indigo-600"
                    title="Làm mới lượt nhấn"
                    aria-label="Làm mới lượt nhấn"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                  </button>
                </div>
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
                    Không tìm thấy đường dẫn phù hợp
                  </h3>
                  <p className="mt-1 text-xs text-slate-500">
                    Hãy thử đổi từ khóa tìm kiếm hoặc bộ lọc trạng thái.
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
                              <span className="inline-flex items-center gap-0.5 rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700">
                                <InfinityIcon className="h-3 w-3" />
                                Trọn đời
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
                              <button
                                onClick={() => setAnalyticsLink(item)}
                                className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 font-semibold text-slate-700 transition hover:bg-indigo-50 hover:text-indigo-700"
                              >
                                <BarChart3 className="h-3 w-3 text-indigo-500" />
                                {item.clickCount} lượt nhấn
                              </button>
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
                              onClick={() => setAnalyticsLink(item)}
                              className="rounded-xl border border-slate-200 bg-white p-2 text-slate-600 transition hover:bg-slate-50 hover:text-indigo-600"
                              title="Xem thống kê chi tiết"
                              aria-label="Xem thống kê chi tiết"
                            >
                              <BarChart3 className="h-4 w-4" />
                            </button>
                            <button
                              onClick={() => setQrLink(item)}
                              className="rounded-xl border border-slate-200 bg-white p-2 text-slate-600 transition hover:bg-slate-50 hover:text-indigo-600"
                              title="Xem & tải mã QR (PNG/SVG)"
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
                          </div>
                        </div>
                      </div>
                    );
                  })}

                  {hasMore && (
                    <div className="pt-2 text-center">
                      <button
                        onClick={handleLoadMore}
                        disabled={loadingMore}
                        className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-xs font-semibold text-slate-700 shadow-sm transition hover:border-indigo-200 hover:text-indigo-700 disabled:opacity-60"
                      >
                        {loadingMore && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                        Tải thêm ({totalLinksCount - links.length} đường dẫn còn lại)
                      </button>
                    </div>
                  )}
                </div>
              )}
            </>
          ) : (
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
                <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
                  <InfinityIcon className="h-5 w-5" />
                </div>
                <h3 className="text-sm font-bold text-slate-900">Lưu trữ trọn đời</h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-500">
                  Mọi đường dẫn rút gọn không bao giờ hết hạn và hỗ trợ mã khôi phục, xuất CSV/JSON.
                </p>
              </div>
              <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
                <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                  <QrCode className="h-5 w-5" />
                </div>
                <h3 className="text-sm font-bold text-slate-900">Mã QR PNG &amp; SVG</h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-500">
                  Tạo và tải ảnh mã QR độ nét cao tức thì cho từng liên kết để in ấn hoặc chia sẻ.
                </p>
              </div>
              <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
                <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-violet-50 text-violet-600">
                  <BarChart3 className="h-5 w-5" />
                </div>
                <h3 className="text-sm font-bold text-slate-900">Thống kê chi tiết</h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-500">
                  Theo dõi biểu đồ lượt nhấn 7/30 ngày, nguồn truy cập và cập nhật đích đến mọi lúc.
                </p>
              </div>
            </div>
          )}
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-slate-200/70 bg-white/70 py-6 text-center text-xs text-slate-500">
        LinkGo © {new Date().getFullYear()} — Công cụ rút gọn &amp; quản lý đường dẫn
      </footer>

      {/* Modals */}
      <QrModal link={qrLink} onClose={() => setQrLink(null)} onCopy={(t) => handleCopy(t)} />
      <EditLinkModal
        link={editingLink}
        onClose={() => setEditingLink(null)}
        onSave={handleUpdateLink}
      />
      <AnalyticsModal link={analyticsLink} onClose={() => setAnalyticsLink(null)} />
      <RecoveryModal
        open={recoveryOpen}
        clientId={clientId}
        links={links}
        onClose={() => setRecoveryOpen(false)}
        onRestoreClientId={handleRestoreClientId}
        onCopy={(t) => handleCopy(t)}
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
