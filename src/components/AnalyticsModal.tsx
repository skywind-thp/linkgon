import { useMemo, useState } from 'react';
import { X, BarChart3, Globe2, Calendar, Smartphone, Monitor, Tablet } from 'lucide-react';
import { buildShortUrl, formatRelativeTimeVi, getDateKey } from '../utils';
import type { ShortLink } from '../types';

interface AnalyticsModalProps {
  link: ShortLink | null;
  onClose: () => void;
}

export function AnalyticsModal({ link, onClose }: AnalyticsModalProps) {
  const [range, setRange] = useState<7 | 30>(7);

  const series = useMemo(() => {
    if (!link) return [];
    const counts = link.dailyClicks || {};
    const days: { key: string; label: string; value: number }[] = [];
    const nowMs = Date.now();
    for (let i = range - 1; i >= 0; i--) {
      const d = new Date(nowMs - i * 86400 * 1000);
      const key = getDateKey(d);
      const [, mm, dd] = key.split('-');
      days.push({ key, label: `${dd}/${mm}`, value: counts[key] || 0 });
    }
    return days;
  }, [link, range]);

  const maxValue = useMemo(() => Math.max(1, ...series.map((s) => s.value)), [series]);
  const rangeTotal = useMemo(() => series.reduce((sum, s) => sum + s.value, 0), [series]);

  const referrers = useMemo(() => {
    if (!link?.referrerCounts) return [];
    return Object.entries(link.referrerCounts)
      .filter(([, count]) => count > 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6);
  }, [link]);

  const totalReferrerClicks = useMemo(
    () => referrers.reduce((sum, [, count]) => sum + count, 0),
    [referrers]
  );

  const devices = useMemo(() => {
    const raw = link?.deviceCounts || {};
    const items = [
      { key: 'mobile', label: 'Điện thoại', count: raw.mobile || 0, icon: Smartphone, color: 'bg-indigo-500' },
      { key: 'desktop', label: 'Máy tính', count: raw.desktop || 0, icon: Monitor, color: 'bg-emerald-500' },
      { key: 'tablet', label: 'Máy tính bảng', count: raw.tablet || 0, icon: Tablet, color: 'bg-amber-500' },
    ];
    const total = items.reduce((s, i) => s + i.count, 0);
    return { items, total };
  }, [link]);

  if (!link) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="flex items-center gap-2 text-lg font-bold text-slate-900 dark:text-white">
              <BarChart3 className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
              Thống kê truy cập
            </h3>
            <p className="mt-0.5 truncate font-mono text-xs font-medium text-indigo-600 dark:text-indigo-400">
              {buildShortUrl(link.code)}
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

        {/* Summary KPIs */}
        <div className="mb-5 grid grid-cols-3 gap-2.5">
          <div className="rounded-xl border border-slate-100 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-800/60">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Tổng lượt nhấn</div>
            <div className="mt-0.5 text-xl font-extrabold text-indigo-600 dark:text-indigo-400">{link.clickCount}</div>
          </div>
          <div className="rounded-xl border border-slate-100 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-800/60">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">{range} ngày qua</div>
            <div className="mt-0.5 text-xl font-extrabold text-slate-900 dark:text-white">{rangeTotal}</div>
          </div>
          <div className="rounded-xl border border-slate-100 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-800/60">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Gần nhất</div>
            <div className="mt-1 truncate text-xs font-bold text-slate-700 dark:text-slate-200">
              {link.lastClickedAt ? formatRelativeTimeVi(link.lastClickedAt) : 'Chưa có'}
            </div>
          </div>
        </div>

        {/* Daily Bar Chart */}
        <div className="mb-5">
          <div className="mb-2.5 flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
              <Calendar className="h-3.5 w-3.5 text-indigo-500" />
              Lượt nhấn theo ngày (Giờ VN, UTC+7)
            </span>
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-800">
              {([7, 30] as const).map((days) => (
                <button
                  key={days}
                  onClick={() => setRange(days)}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                    range === days
                      ? 'bg-white text-indigo-700 shadow-sm dark:bg-slate-900 dark:text-indigo-300'
                      : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                  }`}
                >
                  {days} ngày
                </button>
              ))}
            </div>
          </div>

          <div className="flex h-36 items-end gap-1 rounded-xl border border-slate-100 bg-slate-50/70 px-3 pb-2 pt-4 dark:border-slate-800 dark:bg-slate-800/40">
            {series.map((bar) => {
              const heightPct = bar.value === 0 ? 4 : Math.max(10, Math.round((bar.value / maxValue) * 100));
              return (
                <div
                  key={bar.key}
                  className="group flex h-full flex-1 flex-col items-center justify-end"
                  title={`${bar.label}: ${bar.value} lượt nhấn`}
                >
                  <div
                    className={`w-full rounded-t transition-all ${
                      bar.value > 0
                        ? 'bg-indigo-500 group-hover:bg-indigo-600'
                        : 'bg-slate-200 dark:bg-slate-700'
                    }`}
                    style={{ height: `${heightPct}%` }}
                  />
                  {range === 7 && (
                    <span className="mt-1.5 text-[10px] font-medium text-slate-500 dark:text-slate-400">
                      {bar.label}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
          {range === 30 && (
            <div className="mt-1 flex justify-between text-[10px] text-slate-400">
              <span>{series[0]?.label}</span>
              <span>{series[Math.floor(series.length / 2)]?.label}</span>
              <span>{series[series.length - 1]?.label}</span>
            </div>
          )}
        </div>

        {/* Device Breakdown */}
        <div className="mb-5">
          <div className="mb-2 flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
            <Smartphone className="h-3.5 w-3.5 text-indigo-500" />
            Thiết bị truy cập
          </div>
          {devices.total === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 py-4 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-800/40 dark:text-slate-400">
              Chưa có dữ liệu thiết bị.
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2">
              {devices.items.map(({ key, label, count, icon: Icon, color }) => {
                const pct = Math.round((count / devices.total) * 100);
                return (
                  <div
                    key={key}
                    className="rounded-xl border border-slate-100 bg-slate-50 p-2.5 dark:border-slate-800 dark:bg-slate-800/50"
                  >
                    <div className="flex items-center gap-1 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      <Icon className="h-3.5 w-3.5 text-slate-400" />
                      <span className="truncate">{label}</span>
                    </div>
                    <div className="mt-1 flex items-baseline justify-between">
                      <span className="text-sm font-extrabold text-slate-900 dark:text-white">{pct}%</span>
                      <span className="text-[10px] text-slate-500">{count}</span>
                    </div>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                      <div className={`h-full rounded-full ${color}`} style={{ width: `${Math.max(count > 0 ? 6 : 0, pct)}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Referrers */}
        <div>
          <div className="mb-2 flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
            <Globe2 className="h-3.5 w-3.5 text-emerald-600" />
            Nguồn truy cập hàng đầu
          </div>
          {referrers.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 py-4 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-800/40 dark:text-slate-400">
              Chưa có dữ liệu nguồn truy cập chi tiết cho đường dẫn này.
            </div>
          ) : (
            <div className="space-y-2">
              {referrers.map(([host, count]) => {
                const pct = totalReferrerClicks > 0 ? Math.round((count / totalReferrerClicks) * 100) : 0;
                return (
                  <div key={host} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="truncate font-medium text-slate-700 dark:text-slate-300">{host}</span>
                      <span className="shrink-0 font-semibold text-slate-600 dark:text-slate-400">
                        {count} ({pct}%)
                      </span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <div
                        className="h-full rounded-full bg-emerald-500 transition-all"
                        style={{ width: `${Math.max(4, pct)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
