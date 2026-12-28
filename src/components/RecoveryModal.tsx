import { useState, FormEvent } from 'react';
import { X, Copy, Check, Download, KeyRound, RefreshCw, AlertCircle } from 'lucide-react';
import { CLIENT_ID_REGEX, buildShortUrl } from '../utils';
import type { ShortLink } from '../types';

interface RecoveryModalProps {
  open: boolean;
  clientId: string;
  links: ShortLink[];
  onClose: () => void;
  onRestoreClientId: (newId: string) => void;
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
  onCopy,
}: RecoveryModalProps) {
  const [copiedKey, setCopiedKey] = useState(false);
  const [inputKey, setInputKey] = useState('');
  const [error, setError] = useState('');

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

  const handleExportJson = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      recoveryCode: clientId,
      links: links.map((l) => ({
        code: l.code,
        shortUrl: buildShortUrl(l.code),
        originalUrl: l.originalUrl,
        title: l.title || '',
        isActive: l.isActive,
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
    const header = ['code', 'shortUrl', 'originalUrl', 'title', 'isActive', 'clickCount', 'createdAt'];
    const rows = links.map((l) =>
      [
        l.code,
        buildShortUrl(l.code),
        l.originalUrl,
        l.title || '',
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
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-lg font-bold text-slate-900">
              <KeyRound className="h-5 w-5 text-indigo-600" />
              Sao lưu &amp; Mã khôi phục
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Quản lý danh sách link trên thiết bị khác mà không cần đăng nhập
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
            aria-label="Đóng"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Current recovery code */}
        <div className="mb-5 rounded-xl border border-indigo-100 bg-indigo-50/60 p-4">
          <div className="mb-1.5 text-xs font-semibold text-indigo-900">
            Mã khôi phục hiện tại của bạn
          </div>
          <div className="flex items-center gap-2">
            <code className="flex-1 truncate rounded-lg border border-indigo-200 bg-white px-3 py-2 font-mono text-xs text-slate-800">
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
          <p className="mt-2 text-[11px] leading-relaxed text-indigo-800/80">
            Hãy lưu lại mã này. Dù mọi link rút gọn đều <strong>lưu trữ trọn đời</strong>, mã này
            giúp bạn mở lại danh sách quản lý nếu xóa dữ liệu trình duyệt hoặc đổi máy.
          </p>
        </div>

        {/* Restore code */}
        <form onSubmit={handleRestore} className="mb-5">
          <label className="mb-1.5 block text-xs font-semibold text-slate-700">
            Khôi phục danh sách từ mã khác
          </label>
          <div className="flex gap-2">
            <input
              type="text"
              value={inputKey}
              onChange={(e) => setInputKey(e.target.value)}
              placeholder="Dán mã khôi phục tại đây..."
              className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900 outline-none transition focus:border-indigo-500 focus:bg-white focus:ring-4 focus:ring-indigo-500/10"
            />
            <button
              type="submit"
              className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 transition hover:bg-slate-50"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Đồng bộ
            </button>
          </div>
          {error && (
            <div className="mt-2 flex items-center gap-1.5 text-[11px] font-medium text-rose-600">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}
        </form>

        {/* Export backup */}
        <div className="border-t border-slate-100 pt-4">
          <div className="mb-2 text-xs font-semibold text-slate-700">
            Xuất bản sao lưu ({links.length} đường dẫn)
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <button
              onClick={handleExportCsv}
              disabled={links.length === 0}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              Xuất CSV
            </button>
            <button
              onClick={handleExportJson}
              disabled={links.length === 0}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              Xuất JSON
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
