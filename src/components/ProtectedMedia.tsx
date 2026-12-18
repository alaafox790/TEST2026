import { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { fetchProtectedFileBlob } from '../lib/api.ts';
import { drawAnnotationsOnContext, renderPdfBlobToImages } from '../lib/pdfTools.ts';
import type { ExamPage, PageAnnotation, SubmissionPage } from '../types.ts';

export function useProtectedImages(
  fileId: string | null | undefined,
  mimeType: string | undefined,
  authMode: 'teacher' | 'student'
) {
  const [imageUrls, setImageUrls] = useState<string[]>([]);
  const [rawBlobUrl, setRawBlobUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!fileId) {
      setImageUrls([]);
      setRawBlobUrl(null);
      return;
    }
    let cancelled = false;
    let objectUrlToRevoke: string | null = null;
    setLoading(true);
    setError(null);

    fetchProtectedFileBlob(fileId, authMode)
      .then(async ({ blob, url, mimeType: fetchedMime }) => {
        objectUrlToRevoke = url;
        if (cancelled) return;
        setRawBlobUrl(url);
        if ((mimeType || fetchedMime) === 'application/pdf') {
          const pages = await renderPdfBlobToImages(blob, 1.7);
          if (!cancelled) setImageUrls(pages);
        } else {
          if (!cancelled) setImageUrls([url]);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'تعذر تحميل الورقة');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      if (objectUrlToRevoke) {
        URL.revokeObjectURL(objectUrlToRevoke);
      }
    };
  }, [fileId, mimeType, authMode]);

  return { imageUrls, rawBlobUrl, loading, error };
}

export function ProtectedThumbnail({
  fileId,
  mimeType,
  authMode,
  alt,
  className = 'w-full h-40 object-cover rounded-lg',
}: {
  fileId: string;
  mimeType: string;
  authMode: 'teacher' | 'student';
  alt: string;
  className?: string;
}) {
  const { imageUrls, loading, error } = useProtectedImages(fileId, mimeType, authMode);

  if (loading) {
    return (
      <div className={`bg-[#F3EFE6] animate-pulse flex items-center justify-center text-xs text-[#52605A] ${className}`}>
        جارٍ التحميل...
      </div>
    );
  }
  if (error || imageUrls.length === 0) {
    return (
      <div className={`bg-[#F3EFE6] border border-[#E5E0D5] flex flex-col items-center justify-center p-3 text-center text-xs text-[#52605A] ${className}`}>
        <FileText className="w-6 h-6 mb-1 text-[#0F6B4E]" />
        <span className="truncate max-w-full">{alt}</span>
      </div>
    );
  }

  return <img src={imageUrls[0]} alt={alt} referrerPolicy="no-referrer" className={className} />;
}

export function AnnotatedSubmissionImage({
  page,
  authMode,
}: {
  page: SubmissionPage;
  authMode: 'teacher' | 'student';
}) {
  const { imageUrls, loading, error } = useProtectedImages(page.file_id, page.mime_type, authMode);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [zoom, setZoom] = useState(1);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || imageUrls.length === 0) return;

    const img = new Image();
    img.onload = () => {
      const rot = page.rotation || 0;
      const swap = rot === 90 || rot === 270;
      canvas.width = swap ? img.height : img.width;
      canvas.height = swap ? img.width : img.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.save();
      ctx.translate(canvas.width / 2, canvas.height / 2);
      ctx.rotate((rot * Math.PI) / 180);
      ctx.drawImage(img, -img.width / 2, -img.height / 2);
      ctx.restore();

      let parsed: PageAnnotation[] = [];
      try {
        parsed = JSON.parse(page.annotations_json || '[]');
      } catch {
        parsed = [];
      }
      if (parsed.length > 0) {
        drawAnnotationsOnContext(ctx, canvas.width, canvas.height, parsed);
      }
    };
    img.src = imageUrls[0];
  }, [imageUrls, page.rotation, page.annotations_json]);

  if (loading) {
    return (
      <div className="h-80 bg-[#F3EFE6] rounded-xl flex items-center justify-center text-sm text-[#52605A]">
        جارٍ تحميل الورقة المصححة...
      </div>
    );
  }

  if (error || imageUrls.length === 0) {
    return (
      <div className="h-64 bg-[#F3EFE6] border border-[#E5E0D5] rounded-xl flex items-center justify-center text-sm text-[#B45309]">
        {error || 'تعذر عرض الصفحة'}
      </div>
    );
  }

  return (
    <div className="border border-[#E5E0D5] rounded-xl bg-white overflow-hidden">
      <div className="flex items-center justify-between px-4 py-2.5 bg-[#F3EFE6] border-b border-[#E5E0D5]">
        <span className="text-xs font-semibold text-[#18221E]">{page.original_name}</span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.6, +(z - 0.2).toFixed(2)))}
            className="p-1.5 rounded-lg bg-white border border-[#E5E0D5] hover:border-[#0F6B4E] text-[#18221E]"
            title="تصغير"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <span className="text-xs font-mono-num px-2 text-[#52605A]">{Math.round(zoom * 100)}%</span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(2.5, +(z + 0.2).toFixed(2)))}
            className="p-1.5 rounded-lg bg-white border border-[#E5E0D5] hover:border-[#0F6B4E] text-[#18221E]"
            title="تكبير"
          >
            <ZoomIn className="w-4 h-4" />
          </button>
        </div>
      </div>
      <div className="overflow-auto max-h-[680px] p-4 bg-[#FAF8F4] flex justify-center">
        <canvas
          ref={canvasRef}
          style={{ width: `${Math.round(zoom * 100)}%`, maxWidth: zoom === 1 ? '760px' : 'none', height: 'auto' }}
          className="rounded-lg shadow-sm bg-white"
        />
      </div>
    </div>
  );
}

export function ZoomableExamViewer({
  pages,
  authMode,
}: {
  pages: ExamPage[];
  authMode: 'teacher' | 'student';
}) {
  const [pageIdx, setPageIdx] = useState(0);
  const [subPdfIdx, setSubPdfIdx] = useState(0);
  const [zoom, setZoom] = useState(1);

  const activePage = pages[pageIdx];
  const { imageUrls, rawBlobUrl, loading, error } = useProtectedImages(
    activePage?.file_id,
    activePage?.mime_type,
    authMode
  );

  useEffect(() => {
    setSubPdfIdx(0);
  }, [pageIdx]);

  if (pages.length === 0) {
    return (
      <div className="bg-white border border-[#E5E0D5] rounded-xl p-10 text-center text-sm text-[#52605A]">
        لم يرفع المعلم صفحات أسئلة لهذا الاختبار بعد.
      </div>
    );
  }

  const currentSrc = imageUrls[subPdfIdx] || imageUrls[0];

  return (
    <div className="bg-white border border-[#E5E0D5] rounded-xl overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-[#F3EFE6] border-b border-[#E5E0D5]">
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={pageIdx === 0}
            onClick={() => setPageIdx((i) => Math.max(0, i - 1))}
            className="px-3 py-1.5 rounded-lg bg-white border border-[#E5E0D5] text-xs font-semibold disabled:opacity-40 flex items-center gap-1"
          >
            <ChevronRight className="w-4 h-4" />
            <span>السابقة</span>
          </button>
          <span className="text-xs font-medium text-[#18221E] font-mono-num whitespace-nowrap">
            ورقة {pageIdx + 1} من {pages.length}
            {imageUrls.length > 1 ? ` (صفحة PDF ${subPdfIdx + 1}/${imageUrls.length})` : ''}
          </span>
          <button
            type="button"
            disabled={pageIdx >= pages.length - 1}
            onClick={() => setPageIdx((i) => Math.min(pages.length - 1, i + 1))}
            className="px-3 py-1.5 rounded-lg bg-white border border-[#E5E0D5] text-xs font-semibold disabled:opacity-40 flex items-center gap-1"
          >
            <span>التالية</span>
            <ChevronLeft className="w-4 h-4" />
          </button>
          {imageUrls.length > 1 && (
            <div className="flex items-center gap-1 mr-2">
              {imageUrls.map((_, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setSubPdfIdx(idx)}
                  className={`px-2 py-1 text-xs rounded font-mono-num ${
                    subPdfIdx === idx ? 'bg-[#0F6B4E] text-white' : 'bg-white border border-[#E5E0D5]'
                  }`}
                >
                  {idx + 1}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.6, +(z - 0.2).toFixed(2)))}
            className="p-2 rounded-lg bg-white border border-[#E5E0D5] hover:border-[#0F6B4E]"
            title="تصغير"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <span className="text-xs font-mono-num px-1.5 text-[#52605A]">{Math.round(zoom * 100)}%</span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(2.6, +(z + 0.2).toFixed(2)))}
            className="p-2 rounded-lg bg-white border border-[#E5E0D5] hover:border-[#0F6B4E]"
            title="تكبير"
          >
            <ZoomIn className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setZoom(1)}
            className="p-2 rounded-lg bg-white border border-[#E5E0D5] hover:border-[#0F6B4E]"
            title="الحجم الافتراضي"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
          {rawBlobUrl && (
            <a
              href={rawBlobUrl}
              download={activePage?.original_name || 'exam_sheet'}
              className="px-3 py-1.5 rounded-lg bg-white border border-[#E5E0D5] hover:border-[#0F6B4E] text-xs font-semibold flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              <span>تحميل الورقة</span>
            </a>
          )}
        </div>
      </div>

      <div className="overflow-auto max-h-[760px] p-4 bg-[#FAF8F4] flex justify-center">
        {loading ? (
          <div className="py-24 text-sm text-[#52605A]">جارٍ تجهيز ورقة الأسئلة...</div>
        ) : error ? (
          <div className="py-20 text-sm text-[#B45309]">{error}</div>
        ) : currentSrc ? (
          <img
            src={currentSrc}
            alt={activePage.original_name}
            referrerPolicy="no-referrer"
            style={{ width: `${Math.round(zoom * 100)}%`, maxWidth: zoom === 1 ? '820px' : 'none' }}
            className="h-auto rounded-lg border border-[#E5E0D5] bg-white shadow-sm"
          />
        ) : null}
      </div>
    </div>
  );
}
