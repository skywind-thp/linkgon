import { useRef, useState, FormEvent, ChangeEvent } from 'react';
import { X, Copy, Check, Download, Upload, KeyRound, RefreshCw, AlertCircle } from 'lucide-react';
import { CLIENT_ID_REGEX, buildShortUrl } from '../utils';
import type { ShortLink } from '../types';

interface RecoveryModalProps {
  open: boolean;
  clientId: string;
  links: ShortLink[];
  onClose: () => void;
  onRestoreClientId: (newId: string) => void;
  onImportJson: (items: Array<{ originalUrl: string; code?: string; title?: string; tags?: string[]; isActive?: boolean }>) => Promise<void>;
  onCopy: (text: string) => void;
}

function csvEscape(val: unknown): string {
  const str = String(val ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replaceAll('"', '""')}"`;
  }
  return str;
}

export function RecoveryModal({
  open,
  clientId,
  links,
  onClose,
  onRestoreClientId,
  onImportJson,
  onCopy,
}: RecoveryModalProps) {
  const [copiedKey, setCopiedKey] = useState(false);
  const [inputKey, setInputKey] = useState('');
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!open) return null;

  const handleCopyKey = () => {
    onCopy(clientId);
    setCopiedKey(true);
    setTimeout(() => setCopiedKey(false), 1800);
  };

  const handleRestore = (e: FormEvent) => {
    e.preventDefault();
    setError('');
    const trimmed = inputKey.trim();
    if (!CLIENT_ID_REGEX.test(trimmed)) {
      setError('Mã khôi phục không hợp lệ (12–80 ký tự chữ, số, dấu - hoặc _).');
      return;
    }
    onRestoreClientId(trimmed);
    setInputKey('');
    onClose();
  };

  const handleImportFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    setImporting(true);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const rawList = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.links) ? parsed.links : [];
      if (rawList.length === 0) {
        setError('Tệp JSON không chứa danh sách đường dẫn hợp lệ.');
        return;
      }
      const items = rawList
        .filter((x: unknown): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
        .map((x: Record<string, unknown>) => ({
          originalUrl: String(x.originalUrl || ''),
          code: typeof x.code === 'string' ? x.code : undefined,
          title: typeof x.title === 'string' ? x.title : undefined,
          tags: Array.isArray(x.tags) ? x.tags.filter((t): t is string => typeof t === 'string') : undefined,
          isActive: x.isActive !== false,
        }))
        .filter((x: { originalUrl: string }) => x.originalUrl.trim().length > 0);
      if (items.length === 0) {
        setError('Không tìm thấy đường dẫn hợp lệ trong tệp JSON.');
        return;
      }
      await onImportJson(items);
      onClose();
    } catch {
      setError('Không thể đọc tệp JSON. Vui lòng kiểm tra định dạng tệp sao lưu.');
    } finally {
      setImporting(false);
    }
  };

  const handleExportJson = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      recoveryCode: clientId,
      links: links.map((l) => ({
        code: l.code,
        shortUrl: buildShortUrl(l.code),
        originalUrl: l.originalUrl,
        title: l.title || '',
        tags: l.tags || [],
        isActive: l.isActive,
        hasPassword: Boolean(l.hasPassword),
        clickCount: l.clickCount,
        createdAt: l.createdAt ? new Date(l.createdAt).toISOString() : null,
      })),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `linkgo-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleExportCsv = () => {
    const header = ['code', 'shortUrl', 'originalUrl', 'title', 'tags', 'isActive', 'clickCount', 'createdAt'];
    const rows = links.map((l) =>
      [
        l.code,
        buildShortUrl(l.code),
        l.originalUrl,
        l.title || '',
        (l.tags || []).join('|'),
        l.isActive ? 'active' : 'paused',
        l.clickCount,
        l.createdAt ? new Date(l.createdAt).toISOString() : '',
      ]
        .map(csvEscape)
        .join(',')
    );
    const csv = '\uFEFF' + [header.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `linkgo-links-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-lg font-bold text-slate-900 dark:text-slate-100">
              <KeyRound className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
              Sao lưu &amp; Mã khôi phục
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Quản lý, xuất và nhập danh sách link mà không cần đăng nhập
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            aria-label="Đóng"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Current recovery code */}
        <div className="mb-5 rounded-xl border border-indigo-100 bg-indigo-50/60 p-4 dark:border-indigo-900/60 dark:bg-indigo-950/30">
          <div className="mb-1.5 text-xs font-semibold text-indigo-900 dark:text-indigo-300">
            Mã khôi phục hiện tại của bạn
          </div>
          <div className="flex items-center gap-2">
            <code className="flex-1 truncate rounded-lg border border-indigo-200 bg-white px-3 py-2 font-mono text-xs text-slate-800 dark:border-indigo-800 dark:bg-slate-950 dark:text-slate-200">
              {clientId}
            </code>
            <button
              onClick={handleCopyKey}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-indigo-700"
            >
              {copiedKey ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedKey ? 'Đã chép' : 'Chép'}
            </button>
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-indigo-800/80 dark:text-indigo-300/80">
            Hãy lưu lại mã này để mở lại danh sách quản lý nếu xóa dữ liệu trình duyệt hoặc đổi máy.
          </p>
        </div>

        {/* Restore code */}
        <form onSubmit={handleRestore} className="mb-5">
          <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
            Khôi phục danh sách từ mã khác
          </label>
          <div className="flex gap-2">
            <input
              type="text"
              value={inputKey}
              onChange={(e) => setInputKey(e.target.value)}
              placeholder="Dán mã khôi phục tại đây..."
              className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900 outline-none transition focus:border-indigo-500 focus:bg-white focus:ring-4 focus:ring-indigo-500/10 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
            <button
              type="submit"
              className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Đồng bộ
            </button>
          </div>
        </form>

        {error && (
          <div className="mb-4 flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] font-medium text-rose-700 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-300">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Export / Import backup */}
        <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
          <div className="mb-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
            Xuất &amp; nhập bản sao lưu ({links.length} đường dẫn)
          </div>
          <div className="grid grid-cols-3 gap-2">
            <button
              onClick={handleExportCsv}
              disabled={links.length === 0}
              className="inline-flex items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <Download className="h-3.5 w-3.5" />
              CSV
            </button>
            <button
              onClick={handleExportJson}
              disabled={links.length === 0}
              className="inline-flex items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <Download className="h-3.5 w-3.5" />
              JSON
            </button>
            <button
              onClick={() => fileInputRef.current?.click()}
              disabled={importing}
              className="inline-flex items-center justify-center gap-1 rounded-xl border border-indigo-200 bg-indigo-50 px-2.5 py-2 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100 disabled:opacity-50 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300"
            >
              <Upload className="h-3.5 w-3.5" />
              {importing ? 'Đang...' : 'Nhập JSON'}
            </button>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            onChange={handleImportFile}
            className="hidden"
          />
        </div>
      </div>
    </div>
  );
}
