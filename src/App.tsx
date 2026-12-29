import { useCallback, useEffect, useMemo, useRef, useState, FormEvent } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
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
  Sparkles,
  Link2,
  ChevronDown,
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
  getDateKey,
  getOrCreateClientId,
  normalizeTags,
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

const DEMO_BARS = [34, 48, 41, 62, 55, 86, 68];

const FEATURE_CARDS = [
  {
    num: '01',
    title: 'Tùy chỉnh theo cách của bạn',
    desc: 'Đặt slug dễ nhớ, thêm tiêu đề và gom link bằng nhãn.',
  },
  {
    num: '02',
    title: 'Bảo vệ khi cần thiết',
    desc: 'Thêm mật khẩu để kiểm soát ai có thể mở liên kết.',
  },
  {
    num: '03',
    title: 'QR sẵn sàng để chia sẻ',
    desc: 'Tạo mã QR PNG hoặc SVG rõ nét cho mọi liên kết.',
  },
  {
    num: '04',
    title: 'Số liệu đáng tin cậy',
    desc: 'Lọc bot xem trước, xem lượt truy cập và nguồn truy cập.',
  },
];

const FAQ_ITEMS = [
  {
    q: 'Liên kết rút gọn có bị hết hạn không?',
    a: 'Không. Mọi đường dẫn tạo trên LinkGo đều được lưu trữ trọn đời và không thể xóa vĩnh viễn. Bạn vẫn có thể tạm dừng chuyển hướng hoặc cập nhật URL đích bất cứ lúc nào.',
  },
  {
    q: 'Tôi có cần đăng nhập để sử dụng không?',
    a: 'Không cần. Bạn có thể rút gọn link, tạo mã QR và xem thống kê ngay lập tức. Hãy lưu lại "Mã khôi phục" trong nút Sao lưu để đồng bộ danh sách sang thiết bị khác.',
  },
  {
    q: 'Làm sao xem trước địa chỉ đích trước khi mở link?',
    a: 'Chỉ cần thêm dấu + vào cuối đường dẫn rút gọn (ví dụ: linkgo.cloud.run/abc+). Trang xem trước an toàn sẽ hiển thị nơi liên kết trỏ tới mà không cộng lượt nhấn.',
  },
];

export default function App() {
  const [clientId, setClientId] = useState<string>(() => getOrCreateClientId());
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem(THEME_KEY);
      if (saved === 'dark') return true;
      if (saved === 'light') return false;
      return false;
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
  const [showUtm, setShowUtm] = useState(false);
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
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const toastTimer = useRef<number | null>(null);
  const urlInputRef = useRef<HTMLInputElement | null>(null);

  // Sync dark class on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    try {
      window.localStorage.setItem(THEME_KEY, darkMode ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
  }, [darkMode]);

  const scrollToShortener = () => {
    document.getElementById('shortener')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    window.setTimeout(() => urlInputRef.current?.focus(), 350);
  };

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
    setBulkCreatedLinks([]);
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

  // Insights card data (real 7-day data in Vietnam timezone when user has links, else Figma demo preview)
  const insights = useMemo(() => {
    const nowMs = Date.now();
    const keys: string[] = [];
    for (let i = 6; i >= 0; i--) {
      keys.push(getDateKey(new Date(nowMs - i * 86400 * 1000)));
    }
    const realCounts = keys.map((k) =>
      links.reduce((sum, item) => sum + (item.dailyClicks?.[k] || 0), 0)
    );
    const realTotal = realCounts.reduce((a, b) => a + b, 0);
    const hasRealData = links.length > 0 && realTotal > 0;
    const rawValues = hasRealData ? realCounts : DEMO_BARS;
    const maxVal = Math.max(1, ...rawValues);
    const peakIndex = rawValues.indexOf(maxVal);
    return {
      isDemo: !hasRealData,
      totalLabel: hasRealData
        ? new Intl.NumberFormat('vi-VN').format(realTotal)
        : '2.481',
      deltaLabel: hasRealData
        ? `${links.length} liên kết đang lưu`
        : '+18,6% tuần này',
      bars: rawValues.map((v, idx) => ({
        heightPct: hasRealData
          ? v === 0
            ? 14
            : Math.max(22, Math.round((v / maxVal) * 100))
          : v,
        isPeak: idx === peakIndex,
      })),
    };
  }, [links]);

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
    <div className="min-h-screen bg-linkgo-canvas text-slate-900 transition-colors dark:text-slate-100">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200/70 bg-white/95 backdrop-blur-md dark:border-slate-800/80 dark:bg-slate-900/90">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          {/* Logo */}
          <a href="/" className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#4F46E5] text-white shadow-sm shadow-indigo-600/25">
              <ArrowUpRight className="h-5 w-5" strokeWidth={2.4} />
            </div>
            <span className="text-lg font-extrabold tracking-tight text-slate-900 dark:text-white">
              LinkGo
            </span>
          </a>

          {/* Center nav links */}
          <nav className="hidden items-center gap-8 text-sm font-medium text-slate-600 dark:text-slate-300 md:flex">
            <a href="#tinh-nang" className="transition hover:text-[#4F46E5] dark:hover:text-indigo-400">
              Tính năng
            </a>
            <a href="#cach-hoat-dong" className="transition hover:text-[#4F46E5] dark:hover:text-indigo-400">
              Cách hoạt động
            </a>
            <a href="#faq" className="transition hover:text-[#4F46E5] dark:hover:text-indigo-400">
              Câu hỏi thường gặp
            </a>
          </nav>

          {/* Right actions */}
          <div className="flex items-center gap-2">
            <button
              onClick={() => setRecoveryOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700 transition hover:border-indigo-200 hover:bg-indigo-50/60 hover:text-indigo-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              title="Sao lưu, nhập/xuất CSV/JSON hoặc khôi phục mã danh sách"
              aria-label="Sao lưu & mã khôi phục"
            >
              <KeyRound className="h-3.5 w-3.5 text-[#4F46E5] dark:text-indigo-400" />
              <span className="hidden sm:inline">Sao lưu</span>
            </button>
            <button
              onClick={() => setDarkMode((v) => !v)}
              className="rounded-xl border border-slate-200 bg-white p-2 text-slate-600 transition hover:bg-slate-50 hover:text-indigo-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
              title={darkMode ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'}
              aria-label={darkMode ? 'Giao diện sáng' : 'Giao diện tối'}
            >
              {darkMode ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              onClick={scrollToShortener}
              className="hidden rounded-xl bg-[#4F46E5] px-4 py-2 text-xs font-bold text-white shadow-sm shadow-indigo-600/20 transition hover:bg-[#4338CA] sm:inline-flex"
            >
              Rút gọn link miễn phí
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 pb-16 pt-10 sm:px-6 sm:pt-14 lg:px-8">
        {/* Hero Intro */}
        <section className="mb-8 max-w-2xl">
          <div className="mb-4 inline-flex items-center gap-1.5 rounded-full bg-[#EDE9FE] px-3.5 py-1.5 text-[11px] font-bold uppercase tracking-wider text-[#5B46F6] dark:bg-indigo-950/70 dark:text-indigo-300">
            <Sparkles className="h-3.5 w-3.5" />
            Rút gọn link, chia sẻ thật gọn
          </div>

          <h1 className="text-4xl font-extrabold leading-[1.12] tracking-tight text-[#0F172A] dark:text-white sm:text-5xl lg:text-[54px]">
            Một link ngắn.
            <br />
            Mọi thứ gọn gàng.
          </h1>

          <p className="mt-4 max-w-xl text-sm leading-relaxed text-slate-600 dark:text-slate-400 sm:text-base">
            Tạo liên kết dễ nhớ, quản lý tập trung và theo dõi lượt truy cập — tất cả trong một nơi,
            không cần đăng nhập.
          </p>

          <div className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-[#DCFCE7] px-3.5 py-1.5 text-xs font-semibold text-[#15803D] dark:bg-emerald-950/70 dark:text-emerald-300">
            <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
            Miễn phí · Không cần tài khoản
          </div>
        </section>

        {/* Hero 2-Column Main Split: Shortener Card + Insights Dark Card */}
        <section id="shortener" className="grid gap-6 lg:grid-cols-12 lg:items-stretch">
          {/* Left: Shortener Form Card (~60%) */}
          <div className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-xl shadow-indigo-950/5 dark:border-slate-800 dark:bg-slate-900 dark:shadow-black/30 sm:p-7 lg:col-span-7">
            <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-xl font-extrabold text-slate-900 dark:text-white">
                  Rút gọn đường dẫn
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Bắt đầu bằng URL dài của bạn
                </p>
              </div>

              {/* Mode Switcher Tabs */}
              <div className="inline-flex rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setMode('single');
                    setFormError('');
                    setBulkSummary(null);
                  }}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                    mode === 'single'
                      ? 'bg-[#EDE9FE] text-[#4F46E5] dark:bg-indigo-950 dark:text-indigo-300'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  Rút gọn đơn
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('bulk');
                    setFormError('');
                  }}
                  className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                    mode === 'bulk'
                      ? 'bg-[#EDE9FE] text-[#4F46E5] dark:bg-indigo-950 dark:text-indigo-300'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  <Layers className="h-3.5 w-3.5" />
                  Rút gọn hàng loạt
                </button>
              </div>
            </div>

            <form onSubmit={handleShorten} className="space-y-5">
              {mode === 'single' ? (
                <div>
                  <label
                    htmlFor="long-url"
                    className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400"
                  >
                    Đường dẫn gốc
                  </label>
                  <div className="relative">
                    <ArrowUpRight className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5B46F6]" />
                    <input
                      ref={urlInputRef}
                      id="long-url"
                      type="text"
                      value={longUrl}
                      onChange={(e) => setLongUrl(e.target.value)}
                      maxLength={2048}
                      placeholder="Dán liên kết dài của bạn tại đây..."
                      className="w-full rounded-2xl border border-slate-200 bg-slate-50/60 py-3.5 pl-10 pr-4 text-sm text-slate-900 placeholder:text-slate-400 outline-none transition focus:border-[#5B46F6] focus:bg-white focus:ring-4 focus:ring-[#5B46F6]/10 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    />
                  </div>
                </div>
              ) : (
                <div>
                  <label
                    htmlFor="bulk-urls"
                    className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400"
                  >
                    Danh sách đường dẫn (mỗi dòng 1 link · tối đa {MAX_BULK_URLS})
                  </label>
                  <textarea
                    id="bulk-urls"
                    rows={4}
                    value={bulkInput}
                    onChange={(e) => setBulkInput(e.target.value)}
                    placeholder={'https://example.com/bai-viet-1\nhttps://example.com/bai-viet-2'}
                    className="w-full rounded-2xl border border-slate-200 bg-slate-50/60 p-3.5 font-mono text-xs text-slate-900 placeholder:text-slate-400 outline-none transition focus:border-[#5B46F6] focus:bg-white focus:ring-4 focus:ring-[#5B46F6]/10 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
              )}

              {/* Advanced Options 2x2 Grid */}
              <div>
                <div className="mb-2.5 flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Tùy chọn nâng cao
                  </span>
                  {mode === 'single' && (
                    <button
                      type="button"
                      onClick={() => setShowUtm((v) => !v)}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#5B46F6] hover:underline dark:text-indigo-400"
                    >
                      <SlidersHorizontal className="h-3 w-3" />
                      {showUtm ? 'Ẩn UTM' : '+ Thêm UTM'}
                    </button>
                  )}
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  {mode === 'single' && (
                    <div>
                      <label
                        htmlFor="custom-alias"
                        className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300"
                      >
                        Tên rút gọn tùy chỉnh
                      </label>
                      <div className="flex items-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50/50 focus-within:border-[#5B46F6] focus-within:bg-white focus-within:ring-4 focus-within:ring-[#5B46F6]/10 dark:border-slate-700 dark:bg-slate-800">
                        <span className="max-w-[130px] truncate border-r border-slate-200 bg-slate-100/70 px-2.5 py-2.5 font-mono text-[11px] text-slate-500 dark:border-slate-700 dark:bg-slate-900/50 dark:text-slate-400">
                          {shortHostLabel} /
                        </span>
                        <input
                          id="custom-alias"
                          type="text"
                          value={customAlias}
                          onChange={(e) => setCustomAlias(e.target.value)}
                          maxLength={40}
                          placeholder="ten-cua-ban"
                          className="w-full min-w-0 bg-transparent px-2.5 py-2.5 font-mono text-xs text-slate-900 placeholder:text-slate-400 outline-none dark:text-slate-100"
                        />
                      </div>
                      {aliasStatus !== 'idle' && (
                        <div
                          className={`mt-1 flex items-center gap-1 text-[11px] font-medium ${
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
                        className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300"
                      >
                        Tiêu đề / ghi chú
                      </label>
                      <input
                        id="link-title"
                        type="text"
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                        maxLength={120}
                        placeholder="Ví dụ: Tài liệu giới thiệu"
                        className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2.5 text-xs text-slate-900 placeholder:text-slate-400 outline-none transition focus:border-[#5B46F6] focus:bg-white focus:ring-4 focus:ring-[#5B46F6]/10 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                      />
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor="link-tags"
                      className="mb-1 flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300"
                    >
                      <Tag className="h-3 w-3 text-[#5B46F6]" />
                      Nhãn / nhóm
                    </label>
                    <input
                      id="link-tags"
                      type="text"
                      value={tagsInput}
                      onChange={(e) => setTagsInput(e.target.value)}
                      placeholder="marketing, ra-mat"
                      className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2.5 text-xs text-slate-900 placeholder:text-slate-400 outline-none transition focus:border-[#5B46F6] focus:bg-white focus:ring-4 focus:ring-[#5B46F6]/10 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="link-password"
                      className="mb-1 flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300"
                    >
                      <Lock className="h-3 w-3 text-amber-500" />
                      Mật khẩu bảo vệ
                    </label>
                    <input
                      id="link-password"
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      maxLength={128}
                      placeholder="Tùy chọn"
                      className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2.5 text-xs text-slate-900 placeholder:text-slate-400 outline-none transition focus:border-[#5B46F6] focus:bg-white focus:ring-4 focus:ring-[#5B46F6]/10 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    />
                  </div>
                </div>

                {mode === 'single' && showUtm && (
                  <div className="mt-3 grid gap-2 rounded-xl border border-slate-200/70 bg-slate-50/70 p-3 dark:border-slate-700 dark:bg-slate-800/60 sm:grid-cols-3">
                    <input
                      type="text"
                      value={utmSource}
                      onChange={(e) => setUtmSource(e.target.value)}
                      maxLength={64}
                      placeholder="utm_source (facebook)"
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-900 placeholder:text-slate-400 outline-none focus:border-[#5B46F6] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                    <input
                      type="text"
                      value={utmMedium}
                      onChange={(e) => setUtmMedium(e.target.value)}
                      maxLength={64}
                      placeholder="utm_medium (social)"
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-900 placeholder:text-slate-400 outline-none focus:border-[#5B46F6] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                    <input
                      type="text"
                      value={utmCampaign}
                      onChange={(e) => setUtmCampaign(e.target.value)}
                      maxLength={64}
                      placeholder="utm_campaign (tet_2027)"
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-900 placeholder:text-slate-400 outline-none focus:border-[#5B46F6] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                  </div>
                )}
              </div>

              {formError && (
                <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-300">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              {/* Full-width Primary CTA Button */}
              <button
                type="submit"
                disabled={submitting || aliasStatus === 'taken' || aliasStatus === 'reserved'}
                className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-[#4F46E5] px-6 py-3.5 text-sm font-bold text-white shadow-lg shadow-indigo-600/20 transition hover:bg-[#4338CA] active:scale-[0.995] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Đang tạo...
                  </>
                ) : (
                  <>
                    <span>{mode === 'bulk' ? 'Rút gọn hàng loạt' : 'Rút gọn ngay'}</span>
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>
            </form>

            {/* Bulk Result List */}
            {bulkSummary && (
              <div className="mt-5 rounded-2xl border border-indigo-200 bg-indigo-50/70 p-4 dark:border-indigo-800 dark:bg-indigo-950/40">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-indigo-800 dark:text-indigo-200">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                    <span>
                      Đã rút gọn thành công <strong>{bulkSummary.created}</strong> đường dẫn
                      {bulkSummary.skipped > 0 ? ` (bỏ qua ${bulkSummary.skipped} dòng)` : ''}.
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
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#4F46E5] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#4338CA]"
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
                        <div key={item.code} className="flex items-center justify-between gap-2 text-xs">
                          <span className="truncate font-mono font-semibold text-[#4F46E5] dark:text-indigo-400">
                            {sUrl}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleCopy(sUrl, `bulk-${item.code}`)}
                            className="shrink-0 text-[11px] font-semibold text-slate-500 hover:text-[#4F46E5]"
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

            {/* Single Newly Created Highlight */}
            {latestLink && (
              <div className="mt-5 rounded-2xl border border-emerald-200 bg-emerald-50/75 p-4 dark:border-emerald-900/70 dark:bg-emerald-950/30">
                <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                  <div className="min-w-0">
                    <div className="mb-1 inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="h-4 w-4" />
                      Đường dẫn đã sẵn sàng (lưu trữ trọn đời)!
                    </div>
                    <div className="truncate font-mono text-base font-bold text-[#4F46E5] dark:text-indigo-300">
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
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#4F46E5] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#4338CA]"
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

          {/* Right: Dark Navy LINKGO INSIGHTS Card (~40%) */}
          <div className="flex flex-col justify-between rounded-3xl bg-gradient-to-br from-[#131838] via-[#171D45] to-[#1E2547] p-7 text-white shadow-xl shadow-indigo-950/15 lg:col-span-5">
            <div>
              <div className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-[10px] font-bold uppercase tracking-widest text-indigo-200">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                LinkGo Insights
              </div>

              <h3 className="mt-5 text-2xl font-extrabold leading-tight tracking-tight sm:text-3xl">
                Link của bạn.
                <br />
                Tăng trưởng của bạn.
              </h3>
              <p className="mt-2.5 text-sm text-indigo-200/80">
                Xem hiệu quả từng liên kết chỉ trong nháy mắt.
              </p>
            </div>

            <div className="mt-8 rounded-2xl border border-white/10 bg-white/[0.04] p-5 backdrop-blur-sm">
              <div className="text-[10px] font-bold uppercase tracking-wider text-indigo-300/80">
                Lượt truy cập · 7 ngày {insights.isDemo ? '(Minh họa)' : '(Giờ VN)'}
              </div>
              <div className="mt-1.5 flex flex-wrap items-baseline gap-2.5">
                <span className="text-4xl font-extrabold tracking-tight text-white">
                  {insights.totalLabel}
                </span>
                <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-bold text-emerald-300">
                  {insights.deltaLabel}
                </span>
              </div>

              {/* 7-bar rounded vertical chart */}
              <div className="mt-6 flex h-36 items-end gap-2.5">
                {insights.bars.map((bar, idx) => (
                  <div key={idx} className="flex h-full flex-1 items-end">
                    <div
                      className={`w-full rounded-t-xl transition-all ${
                        bar.isPeak
                          ? 'bg-gradient-to-t from-[#5B46F6] to-[#8B7BFF] shadow-lg shadow-indigo-500/30'
                          : 'bg-[#3C426D]/80 hover:bg-[#4A4E7A]'
                      }`}
                      style={{ height: `${bar.heightPct}%` }}
                    />
                  </div>
                ))}
              </div>
            </div>

            <p className="mt-6 text-xs font-medium text-indigo-200/70">
              QR PNG &amp; SVG · Lọc bot tự động · Báo cáo 7/30 ngày
            </p>
          </div>
        </section>

        {/* User's Saved Links Dashboard (shown automatically when user has links) */}
        {(links.length > 0 || linksLoading) && (
          <section className="mt-12">
            {/* Stats row */}
            <div className="mb-5 grid grid-cols-3 gap-3 sm:gap-4">
              <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Tổng đường dẫn</div>
                <div className="mt-1 text-2xl font-extrabold text-slate-900 dark:text-white">
                  {stats.totalLinks}
                </div>
              </div>
              <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
                <div className="flex items-center gap-1 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <BarChart3 className="h-3.5 w-3.5 text-[#5B46F6]" />
                  Tổng lượt nhấn
                </div>
                <div className="mt-1 text-2xl font-extrabold text-[#4F46E5] dark:text-indigo-400">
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
                <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
                  Đường dẫn của bạn
                </h2>
                <button
                  onClick={() => loadLinks(true)}
                  disabled={refreshing}
                  className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 transition hover:bg-slate-50 hover:text-[#4F46E5] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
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
                    className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-xs text-slate-800 outline-none transition focus:border-[#5B46F6] focus:ring-4 focus:ring-[#5B46F6]/10 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 sm:w-48"
                  />
                </div>
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SortOption)}
                  aria-label="Sắp xếp danh sách"
                  className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700 outline-none focus:border-[#5B46F6] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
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
                          ? 'bg-[#4F46E5] text-white'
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
                      ? 'bg-[#131838] text-white dark:bg-indigo-500'
                      : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  Tất cả nhãn
                </button>
                {allTags.map((tag) => (
                  <button
                    key={tag}
                    onClick={() => setSelectedTag((prev) => (prev === tag ? '' : tag))}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                      selectedTag === tag
                        ? 'bg-[#4F46E5] text-white'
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
              <div className="flex items-center justify-center rounded-2xl border border-slate-200 bg-white py-12 text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                <Loader2 className="mr-2 h-4 w-4 animate-spin text-[#4F46E5]" />
                Đang tải danh sách đường dẫn...
              </div>
            ) : filteredLinks.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white/70 px-6 py-10 text-center dark:border-slate-700 dark:bg-slate-900/50">
                <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-[#EDE9FE] text-[#4F46E5] dark:bg-indigo-950 dark:text-indigo-400">
                  <Link2 className="h-5 w-5" />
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
                              className="truncate font-mono text-sm font-bold text-[#4F46E5] hover:underline dark:text-indigo-400 sm:text-base"
                            >
                              {shortHostLabel}/{item.code}
                            </a>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                item.isActive
                                  ? 'bg-[#DCFCE7] text-[#15803D] dark:bg-emerald-950/60 dark:text-emerald-300'
                                  : 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                              }`}
                            >
                              {item.isActive ? 'Hoạt động' : 'Tạm dừng'}
                            </span>
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-[#EDE9FE] px-2 py-0.5 text-[10px] font-bold text-[#5B46F6] dark:bg-indigo-950/60 dark:text-indigo-300">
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

                          <div className="mt-1 truncate text-xs text-slate-500 dark:text-slate-400" title={item.originalUrl}>
                            {extractDomain(item.originalUrl)} — {item.originalUrl}
                          </div>

                          <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                            <button
                              onClick={() => setAnalyticsLink(item)}
                              className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 font-semibold text-slate-700 transition hover:bg-[#EDE9FE] hover:text-[#4F46E5] dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-indigo-950"
                            >
                              <BarChart3 className="h-3 w-3 text-[#5B46F6]" />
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
                                className="rounded-md bg-[#EDE9FE]/80 px-1.5 py-0.5 text-[10px] font-semibold text-[#5B46F6] hover:bg-[#EDE9FE] dark:bg-indigo-950/60 dark:text-indigo-300"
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
                            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:border-indigo-200 hover:bg-[#EDE9FE]/60 hover:text-[#4F46E5] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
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
                            className="rounded-xl border border-slate-200 bg-white p-2 text-slate-600 transition hover:bg-slate-50 hover:text-[#4F46E5] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                            title="Xem trước liên kết đích (+)"
                            aria-label="Xem trước liên kết đích"
                          >
                            <Eye className="h-4 w-4" />
                          </a>
                          <button
                            onClick={() => setAnalyticsLink(item)}
                            className="rounded-xl border border-slate-200 bg-white p-2 text-slate-600 transition hover:bg-slate-50 hover:text-[#4F46E5] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                            title="Xem thống kê chi tiết"
                            aria-label="Xem thống kê chi tiết"
                          >
                            <BarChart3 className="h-4 w-4" />
                          </button>
                          <button
                            onClick={() => setQrLink(item)}
                            className="rounded-xl border border-slate-200 bg-white p-2 text-slate-600 transition hover:bg-slate-50 hover:text-[#4F46E5] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                            title="Xem & tải mã QR (PNG/SVG)"
                            aria-label="Xem mã QR"
                          >
                            <QrCode className="h-4 w-4" />
                          </button>
                          <button
                            onClick={() => setEditingLink(item)}
                            className="rounded-xl border border-slate-200 bg-white p-2 text-slate-600 transition hover:bg-slate-50 hover:text-[#4F46E5] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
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
                      className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-xs font-semibold text-slate-700 shadow-sm transition hover:border-indigo-200 hover:text-[#4F46E5] disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    >
                      {loadingMore && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      Tải thêm ({totalLinksCount - links.length} đường dẫn còn lại)
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>
        )}

        {/* 3-Item Benefit Strip */}
        <section id="cach-hoat-dong" className="mt-16 border-t border-slate-200/70 pt-10 dark:border-slate-800">
          <div className="mb-6 text-[11px] font-bold uppercase tracking-widest text-slate-400">
            Được thiết kế cho công việc hằng ngày
          </div>
          <div className="grid gap-6 sm:grid-cols-3">
            <div className="flex items-center gap-3.5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#EDE9FE] text-[#4F46E5] dark:bg-indigo-950/70 dark:text-indigo-300">
                <InfinityIcon className="h-5 w-5" />
              </div>
              <span className="text-sm font-bold text-slate-800 dark:text-slate-100">
                Liên kết lưu trữ trọn đời
              </span>
            </div>
            <div className="flex items-center gap-3.5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#EDE9FE] text-[#4F46E5] dark:bg-indigo-950/70 dark:text-indigo-300">
                <QrCode className="h-5 w-5" />
              </div>
              <span className="text-sm font-bold text-slate-800 dark:text-slate-100">
                QR sắc nét, tải tức thì
              </span>
            </div>
            <div className="flex items-center gap-3.5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#EDE9FE] text-[#4F46E5] dark:bg-indigo-950/70 dark:text-indigo-300">
                <ArrowUpRight className="h-5 w-5" />
              </div>
              <span className="text-sm font-bold text-slate-800 dark:text-slate-100">
                Theo dõi lượt truy cập
              </span>
            </div>
          </div>
        </section>

        {/* Feature Cards 4-column Grid */}
        <section id="tinh-nang" className="mt-16">
          <div className="mb-8 max-w-xl">
            <h2 className="text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white sm:text-3xl">
              Nhiều hơn một đường link ngắn
            </h2>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
              Những công cụ cần thiết để chia sẻ thông minh và quản lý nhẹ nhàng.
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {FEATURE_CARDS.map((card) => (
              <div
                key={card.num}
                className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm transition hover:-translate-y-0.5 hover:border-indigo-200 hover:shadow-md dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="mb-4 inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#EDE9FE] font-mono text-xs font-extrabold text-[#4F46E5] dark:bg-indigo-950/70 dark:text-indigo-300">
                  {card.num}
                </div>
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  {card.title}
                </h3>
                <p className="mt-2 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                  {card.desc}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* FAQ Section */}
        <section id="faq" className="mt-16">
          <h2 className="mb-6 text-xl font-extrabold tracking-tight text-slate-900 dark:text-white sm:text-2xl">
            Câu hỏi thường gặp
          </h2>
          <div className="space-y-3">
            {FAQ_ITEMS.map((item, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div
                  key={item.q}
                  className="rounded-2xl border border-slate-200/80 bg-white dark:border-slate-800 dark:bg-slate-900"
                >
                  <button
                    type="button"
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left text-sm font-bold text-slate-900 dark:text-white"
                  >
                    <span>{item.q}</span>
                    <ChevronDown
                      className={`h-4 w-4 shrink-0 text-slate-400 transition-transform ${
                        isOpen ? 'rotate-180 text-[#4F46E5]' : ''
                      }`}
                    />
                  </button>
                  {isOpen && (
                    <div className="border-t border-slate-100 px-5 py-3.5 text-xs leading-relaxed text-slate-600 dark:border-slate-800 dark:text-slate-400">
                      {item.a}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* Bottom Soft-Lavender CTA Banner */}
        <section className="mt-16 rounded-3xl bg-[#EDE9FE] px-6 py-8 dark:bg-indigo-950/60 sm:px-10 sm:py-10">
          <div className="flex flex-col items-start justify-between gap-6 sm:flex-row sm:items-center">
            <div>
              <h2 className="text-2xl font-extrabold tracking-tight text-[#0F172A] dark:text-white">
                Sẵn sàng làm gọn liên kết của bạn?
              </h2>
              <p className="mt-1.5 text-sm text-slate-600 dark:text-indigo-200/80">
                Không tài khoản. Không giới hạn trải nghiệm bắt đầu.
              </p>
            </div>
            <button
              onClick={scrollToShortener}
              className="inline-flex shrink-0 items-center gap-2 rounded-2xl bg-[#4F46E5] px-6 py-3.5 text-sm font-bold text-white shadow-md shadow-indigo-600/20 transition hover:bg-[#4338CA]"
            >
              <span>Rút gọn link</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-slate-200/70 bg-white/60 py-6 dark:border-slate-800 dark:bg-slate-900/50">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-2 px-4 text-xs text-slate-500 dark:text-slate-400 sm:flex-row sm:px-6 lg:px-8">
          <span className="font-semibold text-slate-700 dark:text-slate-300">
            LinkGo © {new Date().getFullYear()}
          </span>
          <span>Rút gọn &amp; quản lý liên kết, gọn gàng hơn mỗi ngày.</span>
        </div>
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
        <div className="fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-xl bg-[#131838] px-4 py-3 text-xs font-semibold text-white shadow-xl dark:bg-[#4F46E5]">
          <CheckCircle2 className="h-4 w-4 text-emerald-400 dark:text-white" />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
