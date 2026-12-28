import { useMemo, useState } from 'react';
import { X, BarChart3, Globe2, Calendar } from 'lucide-react';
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
    const today = new Date();
    for (let i = range - 1; i >= 0; i--) {
      const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - i));
      const key = getDateKey(d);
      const label = `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
      days.push({ key, label, value: counts[key] || 0 });
    }
    return days;
  }, [link, range]);

  const maxValue = useMemo(
    () => Math.max(1, ...series.map((s) => s.value)),
    [series]
  );

  const rangeTotal = useMemo(
    () => series.reduce((sum, s) => sum + s.value, 0),
    [series]
  );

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

  if (!link) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="flex items-center gap-2 text-lg font-bold text-slate-900">
              <BarChart3 className="h-5 w-5 text-indigo-600" />
              Thống kê truy cập
            </h3>
            <p className="mt-0.5 truncate font-mono text-xs font-medium text-indigo-600">
              {buildShortUrl(link.code)}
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

        {/* Summary KPIs */}
        <div className="mb-5 grid grid-cols-3 gap-2.5">
          <div className="rounded-xl border border-slate-100 bg-slate-50 p-3">
            <div className="text-[11px] font-medium text-slate-500">Tổng lượt nhấn</div>
            <div className="mt-0.5 text-xl font-extrabold text-indigo-600">{link.clickCount}</div>
          </div>
          <div className="rounded-xl border border-slate-100 bg-slate-50 p-3">
            <div className="text-[11px] font-medium text-slate-500">{range} ngày qua</div>
            <div className="mt-0.5 text-xl font-extrabold text-slate-900">{rangeTotal}</div>
          </div>
          <div className="rounded-xl border border-slate-100 bg-slate-50 p-3">
            <div className="text-[11px] font-medium text-slate-500">Gần nhất</div>
            <div className="mt-1 truncate text-xs font-bold text-slate-700">
              {link.lastClickedAt ? formatRelativeTimeVi(link.lastClickedAt) : 'Chưa có'}
            </div>
          </div>
        </div>

        {/* Daily Bar Chart */}
        <div className="mb-5">
          <div className="mb-2.5 flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700">
              <Calendar className="h-3.5 w-3.5 text-indigo-500" />
              Lượt nhấn theo ngày (UTC)
            </span>
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
              {([7, 30] as const).map((days) => (
                <button
                  key={days}
                  onClick={() => setRange(days)}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                    range === days ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  {days} ngày
                </button>
              ))}
            </div>
          </div>

          <div className="flex h-36 items-end gap-1 rounded-xl border border-slate-100 bg-slate-50/70 px-3 pb-2 pt-4">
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
                        : 'bg-slate-200'
                    }`}
                    style={{ height: `${heightPct}%` }}
                  />
                  {range === 7 && (
                    <span className="mt-1.5 text-[10px] font-medium text-slate-500">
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

        {/* Referrers */}
        <div>
          <div className="mb-2 flex items-center gap-1.5 text-xs font-bold text-slate-700">
            <Globe2 className="h-3.5 w-3.5 text-emerald-600" />
            Nguồn truy cập hàng đầu
          </div>
          {referrers.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 py-5 text-center text-xs text-slate-500">
              Chưa có dữ liệu nguồn truy cập chi tiết cho đường dẫn này.
            </div>
          ) : (
            <div className="space-y-2">
              {referrers.map(([host, count]) => {
                const pct = totalReferrerClicks > 0 ? Math.round((count / totalReferrerClicks) * 100) : 0;
                return (
                  <div key={host} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="truncate font-medium text-slate-700">{host}</span>
                      <span className="shrink-0 font-semibold text-slate-600">
                        {count} ({pct}%)
                      </span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-slate-100">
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
