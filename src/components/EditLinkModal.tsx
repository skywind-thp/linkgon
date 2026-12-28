import { useEffect, useState, FormEvent } from 'react';
import { X, Save, Loader2 } from 'lucide-react';
import { normalizeUrl } from '../utils';
import type { ShortLink } from '../types';

interface EditLinkModalProps {
  link: ShortLink | null;
  onClose: () => void;
  onSave: (link: ShortLink, data: { originalUrl: string; title: string; isActive: boolean }) => Promise<void>;
}

export function EditLinkModal({ link, onClose, onSave }: EditLinkModalProps) {
  const [originalUrl, setOriginalUrl] = useState('');
  const [title, setTitle] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (link) {
      setOriginalUrl(link.originalUrl);
      setTitle(link.title || '');
      setIsActive(link.isActive);
      setError('');
    }
  }, [link]);

  if (!link) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    const normalized = normalizeUrl(originalUrl);
    if (!normalized) {
      setError('Vui lòng nhập đường dẫn web hợp lệ (bắt đầu bằng http:// hoặc https://).');
      return;
    }
    if (title.trim().length > 120) {
      setError('Tiêu đề tối đa 120 ký tự.');
      return;
    }

    setSaving(true);
    try {
      await onSave(link, {
        originalUrl: normalized,
        title: title.trim(),
        isActive,
      });
      onClose();
    } catch (err) {
      console.error(err);
      setError('Không thể cập nhật đường dẫn. Vui lòng thử lại.');
    } finally {
      setSaving(false);
    }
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
        <div className="mb-5 flex items-center justify-between">
          <div>
            <h3 className="text-lg font-bold text-slate-900">Chỉnh sửa đường dẫn</h3>
            <p className="font-mono text-xs text-indigo-600">/{link.code}</p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
            aria-label="Đóng"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-sm font-medium text-slate-700">
              Đường dẫn đích
            </label>
            <input
              type="text"
              value={originalUrl}
              onChange={(e) => setOriginalUrl(e.target.value)}
              maxLength={2048}
              required
              placeholder="https://example.com/bai-viet-rat-dai"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 outline-none transition focus:border-indigo-500 focus:bg-white focus:ring-4 focus:ring-indigo-500/10"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-sm font-medium text-slate-700">
              Ghi chú / Tiêu đề (tùy chọn)
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={120}
              placeholder="Ví dụ: Trang khuyến mãi tháng 12"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 outline-none transition focus:border-indigo-500 focus:bg-white focus:ring-4 focus:ring-indigo-500/10"
            />
          </div>

          <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3">
            <div>
              <div className="text-sm font-semibold text-slate-800">Cho phép chuyển hướng</div>
              <div className="text-xs text-slate-500">
                Tắt nếu muốn tạm ngừng người dùng truy cập
              </div>
            </div>
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
          </label>

          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-60"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              Lưu thay đổi
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
