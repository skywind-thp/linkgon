import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { X, Download, Copy, Check, ExternalLink } from 'lucide-react';
import { buildShortUrl } from '../utils';
import type { ShortLink } from '../types';

interface QrModalProps {
  link: ShortLink | null;
  onClose: () => void;
  onCopy: (text: string) => void;
}

export function QrModal({ link, onClose, onCopy }: QrModalProps) {
  const [dataUrl, setDataUrl] = useState<string>('');
  const [svgString, setSvgString] = useState<string>('');
  const [copied, setCopied] = useState(false);

  const shortUrl = link ? buildShortUrl(link.code) : '';

  useEffect(() => {
    if (!link) return;
    let active = true;
    QRCode.toDataURL(shortUrl, {
      width: 512,
      margin: 2,
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch((err) => {
        console.error('QR PNG generation failed:', err);
      });

    QRCode.toString(shortUrl, {
      type: 'svg',
      margin: 2,
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
    })
      .then((svg) => {
        if (active) setSvgString(svg);
      })
      .catch((err) => {
        console.error('QR SVG generation failed:', err);
      });

    return () => {
      active = false;
    };
  }, [link, shortUrl]);

  if (!link) return null;

  const handleCopy = () => {
    onCopy(shortUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownloadPng = () => {
    if (!dataUrl) return;
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `linkgo-${link.code}.png`;
    a.click();
  };

  const handleDownloadSvg = () => {
    if (!svgString) return;
    const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `linkgo-${link.code}.svg`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h3 className="text-lg font-bold text-slate-900">Mã QR chia sẻ</h3>
            <p className="text-xs text-slate-500">Hỗ trợ tải ảnh PNG và vector SVG</p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
            aria-label="Đóng"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mb-4 flex items-center justify-center rounded-xl border border-slate-100 bg-slate-50 p-4">
          {dataUrl ? (
            <img
              src={dataUrl}
              alt={`Mã QR cho ${shortUrl}`}
              className="h-56 w-56 rounded-lg bg-white p-2 shadow-sm"
            />
          ) : (
            <div className="flex h-56 w-56 items-center justify-center text-sm text-slate-400">
              Đang tạo mã QR...
            </div>
          )}
        </div>

        <div className="mb-4 rounded-xl bg-slate-50 px-3 py-2.5 text-center">
          <div className="truncate font-mono text-sm font-medium text-indigo-600">{shortUrl}</div>
          {link.title && <div className="mt-0.5 truncate text-xs text-slate-500">{link.title}</div>}
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <button
            onClick={handleDownloadPng}
            disabled={!dataUrl}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-50"
          >
            <Download className="h-4 w-4" />
            Tải PNG
          </button>
          <button
            onClick={handleDownloadSvg}
            disabled={!svgString}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2.5 text-sm font-semibold text-indigo-700 transition hover:bg-indigo-100 disabled:opacity-50"
          >
            <Download className="h-4 w-4" />
            Tải SVG
          </button>
        </div>

        <button
          onClick={handleCopy}
          className="mt-2.5 inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
        >
          {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
          {copied ? 'Đã sao chép liên kết' : 'Sao chép đường dẫn rút gọn'}
        </button>

        <a
          href={shortUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-3 inline-flex w-full items-center justify-center gap-1.5 text-xs font-medium text-slate-500 transition hover:text-indigo-600"
        >
          <ExternalLink className="h-3.5 w-3.5" />
          Mở đường dẫn trong tab mới
        </a>
      </div>
    </div>
  );
}
