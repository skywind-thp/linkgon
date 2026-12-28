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
  Lock,
  Tag,
  Sun,
  Moon,
  Layers,
  Eye,
} from 'lucide-react';
import type { AliasStatus, ShortLink, SortOption } from './types';
import {
  CODE_REGEX,
  MAX_BULK_URLS,
  RESERVED_CODES,
  THEME_KEY,
  appendUtmParams,
  buildShortUrl,
  extractDomain,
  formatRelativeTimeVi,
  getOrCreateClientId,
  normalizeTags,
  normalizeUrl,
  parseBulkUrls,
  setStoredClientId,
} from './utils';
import { QrModal } from './components/QrModal';
import { EditLinkModal, type EditLinkPayload } from './components/EditLinkModal';
import { AnalyticsModal } from './components/AnalyticsModal';
import { RecoveryModal } from './components/RecoveryModal';

type FilterStatus = 'all' | 'active' | 'paused';
type ShortenMode = 'single' | 'bulk';
const PAGE_SIZE = 50;

export default function App() {
  const [clientId, setClientId] = useState<string>(() => getOrCreateClientId());
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem(THEME_KEY);
      if (saved === 'dark') return true;
      if (saved === 'light') return false;
      return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
    } catch {
      return false;
    }
  });

  // Shortener form state
  const [mode, setMode] = useState<ShortenMode>('single');
  const [longUrl, setLongUrl] = useState('');
  const [bulkInput, setBulkInput] = useState('');
  const [customAlias, setCustomAlias] = useState('');
  const [title, setTitle] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [password, setPassword] = useState('');
  const [utmSource, setUtmSource] = useState('');
  const [utmMedium, setUtmMedium] = useState('');
  const [utmCampaign, setUtmCampaign] = useState('');
  const [showOptions, setShowOptions] = useState(true);
  const [aliasStatus, setAliasStatus] = useState<AliasStatus>('idle');
  const [aliasMessage, setAliasMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [latestLink, setLatestLink] = useState<ShortLink | null>(null);
  const [bulkCreatedLinks, setBulkCreatedLinks] = useState<ShortLink[]>([]);
  const [bulkSummary, setBulkSummary] = useState<{ created: number; skipped: number } | null>(null);

  // Links list state
  const [links, setLinks] = useState<ShortLink[]>([]);
  const [totalLinksCount, setTotalLinksCount] = useState(0);
  const [nextCursor, setNextCursor] = useState<number | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [linksLoading, setLinksLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterStatus, setFilterStatus] = useState<FilterStatus>('all');
  const [selectedTag, setSelectedTag] = useState<string>('');
  const [sortBy, setSortBy] = useState<SortOption>('newest');

  // UI state
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [qrLink, setQrLink] = useState<ShortLink | null>(null);
  const [editingLink, setEditingLink] = useState<ShortLink | null>(null);
  const [analyticsLink, setAnalyticsLink] = useState<ShortLink | null>(null);
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const toastTimer = useRef<number | null>(null);

  // Sync dark class on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    try {
      window.localStorage.setItem(THEME_KEY, darkMode ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
  }, [darkMode]);

  const loadLinks = useCallback(
    async (silent = false, targetClientId?: string) => {
      const activeId = targetClientId || clientId;
      if (silent) {
        setRefreshing(true);
      } else {
        setLinksLoading(true);
      }
      try {
        const res = await fetch(`/api/links?limit=${PAGE_SIZE}`, {
          headers: { 'X-Client-Id': activeId },
        });
        if (!res.ok) return;
        const data = await res.json();
        if (Array.isArray(data.links)) {
          setLinks(data.links);
          setTotalLinksCount(typeof data.total === 'number' ? data.total : data.links.length);
          setNextCursor(typeof data.nextCursor === 'number' ? data.nextCursor : null);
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
    if (loadingMore || !hasMore || !nextCursor) return;
    setLoadingMore(true);
    try {
      const res = await fetch(`/api/links?limit=${PAGE_SIZE}&cursor=${nextCursor}`, {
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
        setNextCursor(typeof data.nextCursor === 'number' ? data.nextCursor : null);
        setHasMore(Boolean(data.hasMore));
      }
    } catch (err) {
      console.error('Failed to load more links:', err);
    } finally {
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    loadLinks(false);
    const onFocus = () => loadLinks(true);
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [loadLinks]);

  // Debounced live custom alias availability check
  useEffect(() => {
    if (mode !== 'single') {
      setAliasStatus('idle');
      setAliasMessage('');
      return;
    }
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
  }, [customAlias, mode]);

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
    setSelectedTag('');
    loadLinks(false, newId);
    showToast('Đã đồng bộ danh sách đường dẫn theo mã khôi phục!');
  };

  const handleImportJson = async (
    items: Array<{ originalUrl: string; code?: string; title?: string; tags?: string[]; isActive?: boolean }>
  ) => {
    const res = await fetch('/api/links/bulk', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Client-Id': clientId,
      },
      body: JSON.stringify({ items }),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || 'Không thể nhập tệp JSON.');
      return;
    }
    const created: ShortLink[] = Array.isArray(data.created) ? data.created : [];
    const skippedCount = Array.isArray(data.skipped) ? data.skipped.length : 0;
    if (created.length > 0) {
      setLinks((prev) => {
        const seen = new Set(prev.map((i) => i.code));
        return [...created.filter((i) => !seen.has(i.code)), ...prev];
      });
      setTotalLinksCount((prev) => prev + created.length);
    }
    showToast(`Đã nhập ${created.length} đường dẫn${skippedCount ? ` (bỏ qua ${skippedCount})` : ''}.`);
  };

  const handleShorten = async (e: FormEvent) => {
    e.preventDefault();
    setFormError('');
    setBulkSummary(null);

    const parsedTags = normalizeTags(tagsInput);
    if (password.length > 128) {
      setFormError('Mật khẩu tối đa 128 ký tự.');
      return;
    }

    if (mode === 'bulk') {
      const urls = parseBulkUrls(bulkInput);
      if (urls.length === 0) {
        setFormError('Vui lòng dán ít nhất 1 đường dẫn web (mỗi dòng 1 link).');
        return;
      }
      setSubmitting(true);
      try {
        const res = await fetch('/api/links/bulk', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Client-Id': clientId,
          },
          body: JSON.stringify({
            urls,
            tags: parsedTags,
            items: urls.map((u) => ({
              originalUrl: u,
              tags: parsedTags,
              password: password || undefined,
            })),
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          setFormError(data.error || 'Không thể rút gọn hàng loạt.');
          return;
        }
        const created: ShortLink[] = Array.isArray(data.created) ? data.created : [];
        const skipped = Array.isArray(data.skipped) ? data.skipped : [];
        if (created.length > 0) {
          setLinks((prev) => [...created, ...prev]);
          setTotalLinksCount((prev) => prev + created.length);
          setLatestLink(null);
          setBulkCreatedLinks(created);
        }
        setBulkSummary({ created: created.length, skipped: skipped.length });
        setBulkInput('');
        setPassword('');
        showToast(`Đã tạo ${created.length}/${urls.length} đường dẫn rút gọn!`);
      } catch (err) {
        console.error('Bulk shorten error:', err);
        setFormError('Lỗi kết nối, vui lòng thử lại.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    // Single shorten
    const normalized = appendUtmParams(longUrl, {
      source: utmSource,
      medium: utmMedium,
      campaign: utmCampaign,
    });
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
          tags: parsedTags,
          password: password || undefined,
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
      setBulkCreatedLinks([]);
      setLinks((prev) => [created, ...prev.filter((item) => item.code !== created.code)]);
      setTotalLinksCount((prev) => prev + 1);
      setLongUrl('');
      setCustomAlias('');
      setTitle('');
      setTagsInput('');
      setPassword('');
      setUtmSource('');
      setUtmMedium('');
      setUtmCampaign('');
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

  const handleUpdateLink = async (link: ShortLink, payload: EditLinkPayload) => {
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
        tags: link.tags || [],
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

  const allTags = useMemo(() => {
    const set = new Set<string>();
    for (const l of links) {
      for (const t of l.tags || []) {
        set.add(t);
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'vi'));
  }, [links]);

  const filteredLinks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = links.filter((item) => {
      if (filterStatus === 'active' && !item.isActive) return false;
      if (filterStatus === 'paused' && item.isActive) return false;
      if (selectedTag && !(item.tags || []).includes(selectedTag)) return false;
      if (!q) return true;
      return (
        item.code.toLowerCase().includes(q) ||
        item.originalUrl.toLowerCase().includes(q) ||
        (item.title || '').toLowerCase().includes(q) ||
        (item.tags || []).some((t) => t.toLowerCase().includes(q))
      );
    });

    list.sort((a, b) => {
      if (sortBy === 'most_clicks') return (b.clickCount || 0) - (a.clickCount || 0);
      if (sortBy === 'last_clicked') return (b.lastClickedAt || 0) - (a.lastClickedAt || 0);
      if (sortBy === 'oldest') return (a.createdAt || 0) - (b.createdAt || 0);
      return (b.createdAt || 0) - (a.createdAt || 0);
    });
    return list;
  }, [links, searchQuery, filterStatus, selectedTag, sortBy]);

  const shortHostLabel = typeof window !== 'undefined' ? window.location.host : 'linkgo.cloud.run';

  return (
    <div className="min-h-screen bg-slate-50 bg-grid text-slate-900 transition-colors dark:bg-slate-950 dark:text-slate-100">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/85 backdrop-blur-md dark:border-slate-800/80 dark:bg-slate-900/85">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm shadow-indigo-600/25">
              <Link2 className="h-5 w-5" />
            </div>
            <div className="leading-tight">
              <span className="text-lg font-extrabold tracking-tight text-slate-900 dark:text-white">
                Link<span className="text-indigo-600 dark:text-indigo-400">Go</span>
              </span>
              <span className="ml-2 hidden rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-600 dark:bg-indigo-950 dark:text-indigo-300 sm:inline-block">
                Rút gọn tức thì
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="hidden items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300 md:inline-flex">
              <InfinityIcon className="h-3.5 w-3.5" />
              Lưu trữ trọn đời
            </span>
            <button
              onClick={() => setRecoveryOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-sm transition hover:border-indigo-200 hover:bg-indigo-50/60 hover:text-indigo-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              title="Sao lưu, nhập/xuất CSV/JSON hoặc khôi phục mã danh sách"
            >
              <KeyRound className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
              <span className="hidden sm:inline">Sao lưu</span>
            </button>
            <button
              onClick={() => setDarkMode((v) => !v)}
              className="rounded-xl border border-slate-200 bg-white p-2 text-slate-600 shadow-sm transition hover:bg-slate-50 hover:text-indigo-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
              title={darkMode ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'}
              aria-label={darkMode ? 'Giao diện sáng' : 'Giao diện tối'}
            >
              {darkMode ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 pb-20 pt-10 sm:px-6 sm:pt-14">
        {/* Hero */}
        <section className="mx-auto mb-8 max-w-2xl text-center">
          <h1 className="text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white sm:text-4xl md:text-5xl">
            Rút gọn đường dẫn{' '}
            <span className="bg-gradient-to-r from-indigo-600 to-violet-600 bg-clip-text text-transparent dark:from-indigo-400 dark:to-violet-400">
              nhanh &amp; chuyên nghiệp
            </span>
          </h1>
          <p className="mx-auto mt-3.5 max-w-xl text-sm leading-relaxed text-slate-600 dark:text-slate-400 sm:text-base">
            Biến đường link dài thành liên kết ngắn gọn, <strong>lưu trữ trọn đời</strong> và không
            cần đăng nhập. Hỗ trợ nhãn phân loại, khóa mật khẩu, QR PNG/SVG và lọc bot tự động.
          </p>
        </section>

        {/* Shortener Card */}
        <section className="mx-auto max-w-3xl">
          <div className="rounded-3xl border border-slate-200/90 bg-white p-5 shadow-xl shadow-slate-200/50 dark:border-slate-800 dark:bg-slate-900 dark:shadow-black/30 sm:p-7">
            {/* Single / Bulk mode toggle */}
            <div className="mb-4 inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1 dark:border-slate-700 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => {
                  setMode('single');
                  setFormError('');
                  setBulkSummary(null);
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  mode === 'single'
                    ? 'bg-white text-indigo-700 shadow-sm dark:bg-slate-900 dark:text-indigo-300'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                <Link2 className="h-3.5 w-3.5" />
                Rút gọn đơn
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('bulk');
                  setFormError('');
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  mode === 'bulk'
                    ? 'bg-white text-indigo-700 shadow-sm dark:bg-slate-900 dark:text-indigo-300'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                <Layers className="h-3.5 w-3.5" />
                Rút gọn hàng loạt
              </button>
            </div>

            <form onSubmit={handleShorten} className="space-y-4">
              {mode === 'single' ? (
                <div>
                  <label
                    htmlFor="long-url"
                    className="mb-1.5 block text-sm font-semibold text-slate-800 dark:text-slate-200"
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
                        className="w-full rounded-2xl border border-slate-200 bg-slate-50 py-3.5 pl-10 pr-4 text-sm text-slate-900 placeholder:text-slate-400 outline-none transition focus:border-indigo-500 focus:bg-white focus:ring-4 focus:ring-indigo-500/10 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:bg-slate-800"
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
              ) : (
                <div>
                  <label
                    htmlFor="bulk-urls"
                    className="mb-1.5 block text-sm font-semibold text-slate-800 dark:text-slate-200"
                  >
                    Dán nhiều đường dẫn (mỗi dòng 1 link, tối đa {MAX_BULK_URLS} link/lần)
                  </label>
                  <textarea
                    id="bulk-urls"
                    rows={4}
                    value={bulkInput}
                    onChange={(e) => setBulkInput(e.target.value)}
                    placeholder={'https://example.com/bai-viet-1\nhttps://example.com/bai-viet-2'}
                    className="w-full rounded-2xl border border-slate-200 bg-slate-50 p-3.5 font-mono text-xs text-slate-900 placeholder:text-slate-400 outline-none transition focus:border-indigo-500 focus:bg-white focus:ring-4 focus:ring-indigo-500/10 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                  <div className="mt-2.5 flex justify-end">
                    <button
                      type="submit"
                      disabled={submitting}
                      className="inline-flex items-center justify-center gap-2 rounded-2xl bg-indigo-600 px-6 py-3 text-sm font-bold text-white shadow-md shadow-indigo-600/20 transition hover:bg-indigo-700 disabled:opacity-60"
                    >
                      {submitting ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          Đang xử lý...
                        </>
                      ) : (
                        `Rút gọn hàng loạt`
                      )}
                    </button>
                  </div>
                </div>
              )}

              {/* Optional toggle */}
              <div className="flex items-center justify-between pt-0.5">
                <button
                  type="button"
                  onClick={() => setShowOptions((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 transition hover:text-indigo-600 dark:text-slate-400 dark:hover:text-indigo-400"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  {showOptions ? 'Ẩn tùy chọn nâng cao' : 'Tùy chỉnh tên, nhãn, ghi chú & mật khẩu'}
                </button>
              </div>

              {showOptions && (
                <div className="grid gap-3.5 rounded-2xl border border-slate-100 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-slate-800/50 sm:grid-cols-2">
                  {mode === 'single' && (
                    <div>
                      <label
                        htmlFor="custom-alias"
                        className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                      >
                        Tên rút gọn tùy chỉnh (tùy chọn)
                      </label>
                      <div className="flex items-center overflow-hidden rounded-xl border border-slate-200 bg-white focus-within:border-indigo-500 focus-within:ring-4 focus-within:ring-indigo-500/10 dark:border-slate-700 dark:bg-slate-900">
                        <span className="max-w-[140px] truncate border-r border-slate-200 bg-slate-50 px-2.5 py-2.5 font-mono text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                          {shortHostLabel}/
                        </span>
                        <input
                          id="custom-alias"
                          type="text"
                          value={customAlias}
                          onChange={(e) => setCustomAlias(e.target.value)}
                          maxLength={40}
                          placeholder="ten-cua-ban"
                          className="w-full min-w-0 bg-transparent px-3 py-2.5 font-mono text-xs text-slate-900 placeholder:text-slate-400 outline-none dark:text-slate-100"
                        />
                      </div>
                      {aliasStatus !== 'idle' && (
                        <div
                          className={`mt-1.5 flex items-center gap-1 text-[11px] font-medium ${
                            aliasStatus === 'available'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : aliasStatus === 'checking'
                                ? 'text-slate-500'
                                : 'text-rose-600 dark:text-rose-400'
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
                  )}

                  {mode === 'single' && (
                    <div>
                      <label
                        htmlFor="link-title"
                        className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300"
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
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs text-slate-900 placeholder:text-slate-400 outline-none transition focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      />
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor="link-tags"
                      className="mb-1.5 flex items-center gap-1 text-xs font-semibold text-slate-700 dark:text-slate-300"
                    >
                      <Tag className="h-3.5 w-3.5 text-indigo-500" />
                      Nhãn / Nhóm (cách nhau dấu phẩy)
                    </label>
                    <input
                      id="link-tags"
                      type="text"
                      value={tagsInput}
                      onChange={(e) => setTagsInput(e.target.value)}
                      placeholder="cong-viec, marketing, tai-lieu"
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs text-slate-900 placeholder:text-slate-400 outline-none transition focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="link-password"
                      className="mb-1.5 flex items-center gap-1 text-xs font-semibold text-slate-700 dark:text-slate-300"
                    >
                      <Lock className="h-3.5 w-3.5 text-amber-500" />
                      Mật khẩu bảo vệ (tùy chọn)
                    </label>
                    <input
                      id="link-password"
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      maxLength={128}
                      placeholder="Để trống nếu công khai..."
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs text-slate-900 placeholder:text-slate-400 outline-none transition focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                  </div>

                  {mode === 'single' && (
                    <div className="sm:col-span-2">
                      <div className="mb-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Tham số UTM chiến dịch (tùy chọn)
                      </div>
                      <div className="grid gap-2 sm:grid-cols-3">
                        <input
                          type="text"
                          value={utmSource}
                          onChange={(e) => setUtmSource(e.target.value)}
                          maxLength={64}
                          placeholder="utm_source (vd: facebook)"
                          className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        />
                        <input
                          type="text"
                          value={utmMedium}
                          onChange={(e) => setUtmMedium(e.target.value)}
                          maxLength={64}
                          placeholder="utm_medium (vd: social)"
                          className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        />
                        <input
                          type="text"
                          value={utmCampaign}
                          onChange={(e) => setUtmCampaign(e.target.value)}
                          maxLength={64}
                          placeholder="utm_campaign (vd: tet_2027)"
                          className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              {formError && (
                <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-300">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              {bulkSummary && (
                <div className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-4 dark:border-indigo-800 dark:bg-indigo-950/40">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-indigo-800 dark:text-indigo-200">
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                      <span>
                        Đã rút gọn thành công <strong>{bulkSummary.created}</strong> đường dẫn
                        {bulkSummary.skipped > 0 ? ` (bỏ qua ${bulkSummary.skipped} dòng không hợp lệ)` : ''}.
                      </span>
                    </div>
                    {bulkCreatedLinks.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          handleCopy(
                            bulkCreatedLinks.map((l) => buildShortUrl(l.code)).join('\n'),
                            'bulk-copy-all'
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-700"
                      >
                        {copiedId === 'bulk-copy-all' ? (
                          <Check className="h-3.5 w-3.5" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        {copiedId === 'bulk-copy-all' ? 'Đã chép tất cả' : 'Sao chép tất cả'}
                      </button>
                    )}
                  </div>
                  {bulkCreatedLinks.length > 0 && (
                    <div className="mt-3 max-h-40 space-y-1.5 overflow-y-auto rounded-xl border border-indigo-100 bg-white p-2.5 dark:border-indigo-900 dark:bg-slate-900">
                      {bulkCreatedLinks.map((item) => {
                        const sUrl = buildShortUrl(item.code);
                        return (
                          <div
                            key={item.code}
                            className="flex items-center justify-between gap-2 text-xs"
                          >
                            <span className="truncate font-mono font-semibold text-indigo-600 dark:text-indigo-400">
                              {sUrl}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleCopy(sUrl, `bulk-${item.code}`)}
                              className="shrink-0 text-[11px] font-semibold text-slate-500 hover:text-indigo-600 dark:text-slate-400"
                            >
                              {copiedId === `bulk-${item.code}` ? 'Đã chép' : 'Chép'}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </form>

            {/* Newly Created Highlight */}
            {latestLink && (
              <div className="mt-5 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 dark:border-emerald-900/70 dark:bg-emerald-950/30">
                <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                  <div className="min-w-0">
                    <div className="mb-1 inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="h-4 w-4" />
                      Đường dẫn rút gọn đã sẵn sàng (lưu trữ trọn đời)!
                    </div>
                    <div className="truncate font-mono text-base font-bold text-indigo-700 dark:text-indigo-300">
                      {buildShortUrl(latestLink.code)}
                    </div>
                    <div className="truncate text-xs text-slate-500 dark:text-slate-400">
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
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      <QrCode className="h-3.5 w-3.5" />
                      Mã QR
                    </button>
                    <a
                      href={buildShortUrl(latestLink.code)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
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
                <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
                  <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Tổng đường dẫn</div>
                  <div className="mt-1 text-2xl font-extrabold text-slate-900 dark:text-white">
                    {stats.totalLinks}
                  </div>
                </div>
                <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
                  <div className="flex items-center gap-1 text-xs font-medium text-slate-500 dark:text-slate-400">
                    <BarChart3 className="h-3.5 w-3.5 text-indigo-500" />
                    Tổng lượt nhấn
                  </div>
                  <div className="mt-1 text-2xl font-extrabold text-indigo-600 dark:text-indigo-400">
                    {stats.totalClicks}
                  </div>
                </div>
                <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
                  <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Đang hoạt động</div>
                  <div className="mt-1 text-2xl font-extrabold text-emerald-600 dark:text-emerald-400">
                    {stats.activeLinks}
                  </div>
                </div>
              </div>

              {/* Filter, Sort & Search bar */}
              <div className="mb-3 flex flex-col justify-between gap-3 md:flex-row md:items-center">
                <div className="flex items-center gap-2">
                  <h2 className="text-lg font-bold text-slate-900 dark:text-white">Đường dẫn đã tạo</h2>
                  <button
                    onClick={() => loadLinks(true)}
                    disabled={refreshing}
                    className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 transition hover:bg-slate-50 hover:text-indigo-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                    title="Làm mới lượt nhấn"
                    aria-label="Làm mới lượt nhấn"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative flex-1 sm:flex-none">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Tìm mã, URL, nhãn..."
                      className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-xs text-slate-800 outline-none transition focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 sm:w-48"
                    />
                  </div>
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as SortOption)}
                    aria-label="Sắp xếp danh sách"
                    className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  >
                    <option value="newest">Mới nhất</option>
                    <option value="most_clicks">Nhiều lượt nhấn nhất</option>
                    <option value="last_clicked">Mới nhấn gần đây</option>
                    <option value="oldest">Cũ nhất</option>
                  </select>
                  <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 dark:border-slate-700 dark:bg-slate-900">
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
                            : 'text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Tag filter chips */}
              {allTags.length > 0 && (
                <div className="mb-4 flex flex-wrap items-center gap-1.5">
                  <button
                    onClick={() => setSelectedTag('')}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                      !selectedTag
                        ? 'bg-slate-900 text-white dark:bg-indigo-500'
                        : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                    }`}
                  >
                    Tất cả nhãn
                  </button>
                  {allTags.map((tag) => (
                    <button
                      key={tag}
                      onClick={() => setSelectedTag((prev) => (prev === tag ? '' : tag))}
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                        selectedTag === tag
                          ? 'bg-indigo-600 text-white'
                          : 'border border-slate-200 bg-white text-slate-600 hover:border-indigo-200 hover:text-indigo-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                      }`}
                    >
                      #{tag}
                    </button>
                  ))}
                </div>
              )}

              {/* Links list */}
              {linksLoading ? (
                <div className="flex items-center justify-center rounded-2xl border border-slate-200 bg-white py-14 text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                  <Loader2 className="mr-2 h-4 w-4 animate-spin text-indigo-600" />
                  Đang tải danh sách đường dẫn...
                </div>
              ) : filteredLinks.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-white/70 px-6 py-12 text-center dark:border-slate-700 dark:bg-slate-900/50">
                  <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950 dark:text-indigo-400">
                    <Link2 className="h-6 w-6" />
                  </div>
                  <h3 className="text-sm font-bold text-slate-800 dark:text-slate-200">
                    Không tìm thấy đường dẫn phù hợp
                  </h3>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Hãy thử đổi từ khóa tìm kiếm, nhãn lọc hoặc bộ lọc trạng thái.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredLinks.map((item) => {
                    const shortUrl = buildShortUrl(item.code);
                    return (
                      <div
                        key={item.code}
                        className={`rounded-2xl border bg-white p-4 shadow-sm transition hover:border-indigo-200 hover:shadow-md dark:bg-slate-900 dark:hover:border-indigo-700 ${
                          item.isActive
                            ? 'border-slate-200/90 dark:border-slate-800'
                            : 'border-slate-200/70 opacity-80 dark:border-slate-800/70'
                        }`}
                      >
                        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <a
                                href={shortUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="truncate font-mono text-sm font-bold text-indigo-600 hover:underline dark:text-indigo-400 sm:text-base"
                              >
                                {shortHostLabel}/{item.code}
                              </a>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                  item.isActive
                                    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                    : 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                                }`}
                              >
                                {item.isActive ? 'Hoạt động' : 'Tạm dừng'}
                              </span>
                              <span className="inline-flex items-center gap-0.5 rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                                <InfinityIcon className="h-3 w-3" />
                                Trọn đời
                              </span>
                              {item.hasPassword && (
                                <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
                                  <Lock className="h-3 w-3" />
                                  Mật khẩu
                                </span>
                              )}
                            </div>

                            {item.title && (
                              <div className="mt-0.5 truncate text-sm font-semibold text-slate-800 dark:text-slate-100">
                                {item.title}
                              </div>
                            )}

                            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                              <span className="max-w-[320px] truncate" title={item.originalUrl}>
                                {extractDomain(item.originalUrl)} — {item.originalUrl}
                              </span>
                            </div>

                            <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                              <button
                                onClick={() => setAnalyticsLink(item)}
                                className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 font-semibold text-slate-700 transition hover:bg-indigo-50 hover:text-indigo-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-indigo-950"
                              >
                                <BarChart3 className="h-3 w-3 text-indigo-500" />
                                {item.clickCount} lượt nhấn
                              </button>
                              <span>Tạo {formatRelativeTimeVi(item.createdAt)}</span>
                              {item.lastClickedAt && (
                                <span>Nhấn gần nhất {formatRelativeTimeVi(item.lastClickedAt)}</span>
                              )}
                              {(item.tags || []).map((tag) => (
                                <button
                                  key={tag}
                                  onClick={() => setSelectedTag(tag)}
                                  className="rounded-md bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:text-indigo-300"
                                >
                                  #{tag}
                                </button>
                              ))}
                            </div>
                          </div>

                          {/* Actions */}
                          <div className="flex shrink-0 items-center gap-1.5">
                            <button
                              onClick={() => handleCopy(shortUrl, item.code)}
                              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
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
                            <a
                              href={`${shortUrl}+`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="rounded-xl border border-slate-200 bg-white p-2 text-slate-600 transition hover:bg-slate-50 hover:text-indigo-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                              title="Xem trước liên kết đích (+)"
                              aria-label="Xem trước liên kết đích"
                            >
                              <Eye className="h-4 w-4" />
                            </a>
                            <button
                              onClick={() => setAnalyticsLink(item)}
                              className="rounded-xl border border-slate-200 bg-white p-2 text-slate-600 transition hover:bg-slate-50 hover:text-indigo-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                              title="Xem thống kê chi tiết"
                              aria-label="Xem thống kê chi tiết"
                            >
                              <BarChart3 className="h-4 w-4" />
                            </button>
                            <button
                              onClick={() => setQrLink(item)}
                              className="rounded-xl border border-slate-200 bg-white p-2 text-slate-600 transition hover:bg-slate-50 hover:text-indigo-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                              title="Xem & tải mã QR (PNG/SVG)"
                              aria-label="Xem mã QR"
                            >
                              <QrCode className="h-4 w-4" />
                            </button>
                            <button
                              onClick={() => setEditingLink(item)}
                              className="rounded-xl border border-slate-200 bg-white p-2 text-slate-600 transition hover:bg-slate-50 hover:text-indigo-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                              title="Chỉnh sửa"
                              aria-label="Chỉnh sửa"
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                            <button
                              onClick={() => handleToggleActive(item)}
                              className={`rounded-xl border p-2 transition ${
                                item.isActive
                                  ? 'border-slate-200 bg-white text-slate-600 hover:bg-amber-50 hover:text-amber-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                                  : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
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
                        className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-xs font-semibold text-slate-700 shadow-sm transition hover:border-indigo-200 hover:text-indigo-700 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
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
              <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
                <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950 dark:text-indigo-400">
                  <InfinityIcon className="h-5 w-5" />
                </div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">Lưu trữ trọn đời</h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                  Mọi đường dẫn rút gọn không bao giờ hết hạn, hỗ trợ nhãn, mật khẩu và xuất/nhập JSON.
                </p>
              </div>
              <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
                <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950 dark:text-emerald-400">
                  <QrCode className="h-5 w-5" />
                </div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">Mã QR PNG &amp; SVG</h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                  Tạo và tải ảnh mã QR độ nét cao tức thì cho từng liên kết để in ấn hoặc chia sẻ.
                </p>
              </div>
              <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
                <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-violet-50 text-violet-600 dark:bg-violet-950 dark:text-violet-400">
                  <BarChart3 className="h-5 w-5" />
                </div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">Thống kê chuẩn xác</h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                  Tự động lọc bot xem trước, xem biểu đồ 7/30 ngày và top nguồn truy cập.
                </p>
              </div>
            </div>
          )}
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-slate-200/70 bg-white/70 py-6 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-400">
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
        onImportJson={handleImportJson}
        onCopy={(t) => handleCopy(t)}
      />

      {/* Toast */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-3 text-xs font-semibold text-white shadow-xl dark:bg-indigo-600">
          <CheckCircle2 className="h-4 w-4 text-emerald-400 dark:text-white" />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
