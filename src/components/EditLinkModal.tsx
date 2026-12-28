import { useEffect, useState, FormEvent } from 'react';
import { X, Save, Loader2, Lock, Unlock } from 'lucide-react';
import { normalizeTags, normalizeUrl } from '../utils';
import type { ShortLink } from '../types';

export interface EditLinkPayload {
  originalUrl: string;
  title: string;
  tags: string[];
  isActive: boolean;
  password?: string;
  removePassword?: boolean;
}

interface EditLinkModalProps {
  link: ShortLink | null;
  onClose: () => void;
  onSave: (link: ShortLink, data: EditLinkPayload) => Promise<void>;
}

export function EditLinkModal({ link, onClose, onSave }: EditLinkModalProps) {
  const [originalUrl, setOriginalUrl] = useState('');
  const [title, setTitle] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [newPassword, setNewPassword] = useState('');
  const [removePassword, setRemovePassword] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (link) {
      setOriginalUrl(link.originalUrl);
      setTitle(link.title || '');
      setTagsInput((link.tags || []).join(', '));
      setIsActive(link.isActive);
      setNewPassword('');
      setRemovePassword(false);
      setError('');
    }
  }, [link]);

  if (!link) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    const normalized = normalizeUrl(originalUrl);
    if (!normalized) {
      setError('Vui lòng nhập đường dẫn web công khai hợp lệ (bắt đầu bằng http:// hoặc https://).');
      return;
    }
    if (title.trim().length > 120) {
      setError('Tiêu đề tối đa 120 ký tự.');
      return;
    }
    if (newPassword.length > 128) {
      setError('Mật khẩu tối đa 128 ký tự.');
      return;
    }

    const payload: EditLinkPayload = {
      originalUrl: normalized,
      title: title.trim(),
      tags: normalizeTags(tagsInput),
      isActive,
    };
    if (removePassword) {
      payload.removePassword = true;
    } else if (newPassword.length > 0) {
      payload.password = newPassword;
    }

    setSaving(true);
    try {
      await onSave(link, payload);
      onClose();
    } catch (err) {
      console.error(err);
      setError(err instanceof Error ? err.message : 'Không thể cập nhật đường dẫn. Vui lòng thử lại.');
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
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-5 flex items-center justify-between">
          <div>
            <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">Chỉnh sửa đường dẫn</h3>
            <p className="font-mono text-xs text-indigo-600 dark:text-indigo-400">/{link.code}</p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            aria-label="Đóng"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">
              Đường dẫn đích
            </label>
            <input
              type="text"
              value={originalUrl}
              onChange={(e) => setOriginalUrl(e.target.value)}
              maxLength={2048}
              required
              placeholder="https://example.com/bai-viet-rat-dai"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 outline-none transition focus:border-indigo-500 focus:bg-white focus:ring-4 focus:ring-indigo-500/10 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Ghi chú / Tiêu đề
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={120}
                placeholder="Trang khuyến mãi..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 outline-none transition focus:border-indigo-500 focus:bg-white focus:ring-4 focus:ring-indigo-500/10 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Nhãn / Nhóm (cách nhau dấu phẩy)
              </label>
              <input
                type="text"
                value={tagsInput}
                onChange={(e) => setTagsInput(e.target.value)}
                placeholder="cong-viec, marketing"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 outline-none transition focus:border-indigo-500 focus:bg-white focus:ring-4 focus:ring-indigo-500/10 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/70">
            <div className="mb-2 flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
                {link.hasPassword && !removePassword ? (
                  <Lock className="h-3.5 w-3.5 text-amber-600" />
                ) : (
                  <Unlock className="h-3.5 w-3.5 text-slate-400" />
                )}
                {link.hasPassword ? 'Đang khóa mật khẩu' : 'Mật khẩu bảo vệ (tùy chọn)'}
              </span>
              {link.hasPassword && (
                <button
                  type="button"
                  onClick={() => setRemovePassword((v) => !v)}
                  className="text-[11px] font-semibold text-rose-600 hover:underline dark:text-rose-400"
                >
                  {removePassword ? 'Giữ lại mật khẩu' : 'Gỡ mật khẩu'}
                </button>
              )}
            </div>
            {!removePassword && (
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                maxLength={128}
                placeholder={
                  link.hasPassword
                    ? 'Nhập mật khẩu mới (để trống nếu giữ nguyên)'
                    : 'Đặt mật khẩu để bảo vệ liên kết...'
                }
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
              />
            )}
          </div>

          <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 dark:border-slate-700 dark:bg-slate-800/70">
            <div>
              <div className="text-sm font-semibold text-slate-800 dark:text-slate-200">Cho phép chuyển hướng</div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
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
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-300">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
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
