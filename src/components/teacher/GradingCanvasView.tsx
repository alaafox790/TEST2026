import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Eraser,
  Highlighter,
  MessageSquarePlus,
  Pen,
  Plus,
  Square,
  Trash2,
  Undo2,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { apiRequest, getTeacherToken } from '../../lib/api.ts';
import { compressImageFile, drawAnnotationsOnContext, exportGradedSubmissionPdf } from '../../lib/pdfTools.ts';
import type {
  AnnotationToolType,
  PageAnnotation,
  QuestionGrade,
  SubmissionPage,
  SubmissionSummary,
} from '../../types.ts';
import { useProtectedImages } from '../ProtectedMedia.tsx';

interface GradingDetailResponse {
  submission: SubmissionSummary;
  pages: SubmissionPage[];
  questionGrades: QuestionGrade[];
}

const PEN_COLORS = [
  { label: 'أحمر تصحيح', value: '#DC2626' },
  { label: 'أخضر زمردي', value: '#0F6B4E' },
  { label: 'أزرق', value: '#1D4ED8' },
  { label: 'كهرماني', value: '#B45309' },
];

export function GradingCanvasView({
  submissionId,
  platformName,
  onBack,
}: {
  submissionId: number;
  platformName: string;
  onBack: () => void;
}) {
  const [submission, setSubmission] = useState<SubmissionSummary | null>(null);
  const [pages, setPages] = useState<SubmissionPage[]>([]);
  const [pageIdx, setPageIdx] = useState(0);
  const [annotationsByPage, setAnnotationsByPage] = useState<Record<number, PageAnnotation[]>>({});
  const [questionGrades, setQuestionGrades] = useState<QuestionGrade[]>([]);
  const [generalFeedback, setGeneralFeedback] = useState('');
  const [manualFinalScore, setManualFinalScore] = useState<string>('');

  // Drawing states
  const [tool, setTool] = useState<AnnotationToolType>('pen');
  const [color, setColor] = useState('#DC2626');
  const [zoom, setZoom] = useState(1);
  const [pendingNotePos, setPendingNotePos] = useState<{ x: number; y: number } | null>(null);
  const [pendingNoteText, setPendingNoteText] = useState('');

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawingRef = useRef(false);
  const activeStrokeRef = useRef<PageAnnotation | null>(null);
  const loadedImageRef = useRef<HTMLImageElement | null>(null);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadDetail = async () => {
    setLoading(true);
    try {
      const res = await apiRequest<GradingDetailResponse>(`/api/teacher/submissions/${submissionId}`, {
        authMode: 'teacher',
      });
      setSubmission(res.submission);
      setPages(res.pages);
      const map: Record<number, PageAnnotation[]> = {};
      for (const p of res.pages) {
        try {
          map[p.id] = JSON.parse(p.annotations_json || '[]');
        } catch {
          map[p.id] = [];
        }
      }
      setAnnotationsByPage(map);

      if (res.questionGrades.length > 0) {
        setQuestionGrades(res.questionGrades);
      } else {
        setQuestionGrades([
          { question_number: 1, question_label: 'السؤال الأول', max_score: Math.round(res.submission.total_score / 2), awarded_score: 0, note: '' },
          { question_number: 2, question_label: 'السؤال الثاني', max_score: Math.floor(res.submission.total_score / 2), awarded_score: 0, note: '' },
        ]);
      }
      setGeneralFeedback(res.submission.general_feedback || '');
      setManualFinalScore(
        res.submission.manual_final_score !== null && res.submission.manual_final_score !== undefined
          ? String(res.submission.manual_final_score)
          : ''
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر فتح ورقة الإجابة.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadDetail();
  }, [submissionId]);

  const currentPage = pages[pageIdx];
  const { imageUrls, loading: imgLoading } = useProtectedImages(
    currentPage?.file_id,
    currentPage?.mime_type,
    'teacher'
  );

  const currentAnnotations = currentPage ? annotationsByPage[currentPage.id] || [] : [];

  const redrawCanvas = (extraDraft?: PageAnnotation | null) => {
    const canvas = canvasRef.current;
    const img = loadedImageRef.current;
    if (!canvas || !img || !currentPage) return;

    const rot = currentPage.rotation || 0;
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

    const list = extraDraft ? [...currentAnnotations, extraDraft] : currentAnnotations;
    drawAnnotationsOnContext(ctx, canvas.width, canvas.height, list);
  };

  useEffect(() => {
    if (imageUrls.length === 0) {
      loadedImageRef.current = null;
      return;
    }
    const img = new Image();
    img.onload = () => {
      loadedImageRef.current = img;
      redrawCanvas();
    };
    img.src = imageUrls[0];
  }, [imageUrls, currentPage?.id]);

  useEffect(() => {
    redrawCanvas();
  }, [currentAnnotations]);

  const getRelativePoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)),
      y: Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height)),
    };
  };

  const pushAnnotation = (ann: PageAnnotation) => {
    if (!currentPage) return;
    setAnnotationsByPage((prev) => ({
      ...prev,
      [currentPage.id]: [...(prev[currentPage.id] || []), ann],
    }));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!currentPage) return;
    const pt = getRelativePoint(e);

    if (tool === 'check' || tool === 'cross') {
      pushAnnotation({
        id: `${tool}-${Date.now()}`,
        type: tool,
        color: tool === 'check' ? '#0F6B4E' : '#DC2626',
        x: pt.x,
        y: pt.y,
        size: 30,
      });
      return;
    }

    if (tool === 'note') {
      setPendingNotePos(pt);
      setPendingNoteText('');
      return;
    }

    e.currentTarget.setPointerCapture(e.pointerId);
    isDrawingRef.current = true;

    if (tool === 'pen' || tool === 'highlighter') {
      activeStrokeRef.current = {
        id: `${tool}-${Date.now()}`,
        type: tool,
        color: tool === 'highlighter' ? '#EAB308' : color,
        width: tool === 'highlighter' ? 18 : 3.5,
        points: [pt],
      };
    } else if (tool === 'rect') {
      activeStrokeRef.current = {
        id: `rect-${Date.now()}`,
        type: 'rect',
        color,
        x: pt.x,
        y: pt.y,
        w: 0,
        h: 0,
      };
    }
    redrawCanvas(activeStrokeRef.current);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current || !activeStrokeRef.current) return;
    const pt = getRelativePoint(e);
    const draft = activeStrokeRef.current;

    if (draft.type === 'pen' || draft.type === 'highlighter') {
      draft.points.push(pt);
    } else if (draft.type === 'rect') {
      draft.w = pt.x - draft.x;
      draft.h = pt.y - draft.y;
    }
    redrawCanvas(draft);
  };

  const handlePointerUp = () => {
    if (!isDrawingRef.current || !activeStrokeRef.current) return;
    isDrawingRef.current = false;
    const finished = activeStrokeRef.current;
    activeStrokeRef.current = null;
    if (finished.type === 'rect') {
      const norm = {
        ...finished,
        x: finished.w < 0 ? finished.x + finished.w : finished.x,
        y: finished.h < 0 ? finished.y + finished.h : finished.y,
        w: Math.abs(finished.w),
        h: Math.abs(finished.h),
      };
      if (norm.w > 0.01 && norm.h > 0.01) pushAnnotation(norm);
    } else {
      pushAnnotation(finished);
    }
  };

  const handleUndo = () => {
    if (!currentPage) return;
    setAnnotationsByPage((prev) => {
      const list = prev[currentPage.id] || [];
      return { ...prev, [currentPage.id]: list.slice(0, -1) };
    });
  };

  const handleClearPage = () => {
    if (!currentPage) return;
    setAnnotationsByPage((prev) => ({ ...prev, [currentPage.id]: [] }));
  };

  const autoSum = useMemo(
    () => Math.round(questionGrades.reduce((sum, q) => sum + Number(q.awarded_score || 0), 0) * 100) / 100,
    [questionGrades]
  );

  const effectiveFinal = manualFinalScore.trim() !== '' ? Number(manualFinalScore) : autoSum;

  const handleSave = async (approve: boolean) => {
    if (!submission) return;
    setSaving(true);
    setError(null);
    setToast(null);
    try {
      const pageAnnotations = pages.map((p) => ({
        pageId: p.id,
        annotationsJson: JSON.stringify(annotationsByPage[p.id] || []),
      }));

      await apiRequest(`/api/teacher/submissions/${submission.id}/grade`, {
        method: 'PUT',
        authMode: 'teacher',
        body: JSON.stringify({
          pageAnnotations,
          questionGrades: questionGrades.map((q, idx) => ({
            questionNumber: idx + 1,
            questionLabel: q.question_label,
            maxScore: Number(q.max_score || 0),
            awardedScore: Number(q.awarded_score || 0),
            note: q.note || '',
          })),
          generalFeedback,
          manualFinalScore: manualFinalScore.trim() !== '' ? Number(manualFinalScore) : null,
          approve,
        }),
      });

      setToast(
        approve
          ? 'تم اعتماد التصحيح وإرسال النتيجة والإجابة المصححة للطالب بنجاح!'
          : 'تم حفظ مسودة التصحيح.'
      );
      await loadDetail();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ التصحيح.');
    } finally {
      setSaving(false);
    }
  };

  const handleUploadModelAnswer = async (file: File | null) => {
    if (!submission || !file) return;
    const prepared = file.type.startsWith('image/') ? await compressImageFile(file) : file;
    const fd = new FormData();
    fd.append('file', prepared);
    const res = await fetch(`/api/teacher/exams/${submission.exam_id}/model-answer`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${getTeacherToken()}` },
      body: fd,
    });
    if (res.ok) {
      setToast('تم رفع نموذج الإجابة الصحيح لهذا الاختبار.');
      await loadDetail();
    }
  };

  const handleDownloadFullAnswer = async () => {
    if (!submission) return;
    setExporting(true);
    try {
      const updatedPages = pages.map((p) => ({
        ...p,
        annotations_json: JSON.stringify(annotationsByPage[p.id] || []),
      }));
      await exportGradedSubmissionPdf({
        platformName,
        studentName: submission.student_name,
        className: submission.class_name,
        examTitle: submission.exam_title,
        subject: submission.exam_subject,
        finalScore: effectiveFinal,
        totalScore: submission.total_score,
        generalFeedback,
        questionGrades,
        pages: updatedPages,
        authMode: 'teacher',
      });
    } finally {
      setExporting(false);
    }
  };

  if (loading) {
    return <div className="p-10 text-center text-sm text-[#52605A]">جارٍ تجهيز شاشة التصحيح التفاعلي...</div>;
  }

  if (!submission) {
    return (
      <div className="p-8 bg-white border border-[#E5E0D5] rounded-xl text-center">
        <p className="text-sm text-[#B45309] mb-4">{error || 'تعذر العثور على الإجابة.'}</p>
        <button type="button" onClick={onBack} className="px-4 py-2 bg-[#0F6B4E] text-white text-xs rounded-lg">
          العودة
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Top Action Header */}
      <div className="bg-white border border-[#E5E0D5] rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="p-2 rounded-lg border border-[#E5E0D5] hover:bg-[#F3EFE6]"
            title="العودة لمتابعة الإجابات"
          >
            <ArrowRight className="w-4 h-4" />
          </button>
          <div>
            <h2 className="text-base font-bold text-[#18221E]">
              تصحيح إجابة: {submission.student_name}
            </h2>
            <p className="text-xs text-[#52605A] mt-0.5">
              {submission.exam_title} · {submission.class_name} · الكود{' '}
              <span className="font-mono-num font-bold text-[#0F6B4E]">{submission.code}</span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={exporting || pages.length === 0}
            onClick={handleDownloadFullAnswer}
            className="px-3.5 py-2 rounded-lg border border-[#E5E0D5] bg-white hover:border-[#0F6B4E] text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Download className="w-4 h-4 text-[#0F6B4E]" />
            <span>{exporting ? 'جارٍ التصدير...' : 'تحميل الإجابة كاملة PDF'}</span>
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => handleSave(false)}
            className="px-3.5 py-2 rounded-lg border border-[#E5E0D5] bg-[#F3EFE6] hover:bg-[#E5E0D5] text-xs font-semibold"
          >
            حفظ مسودة
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => handleSave(true)}
            className="px-4 py-2 rounded-lg bg-[#0F6B4E] hover:bg-[#0B553E] text-white text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>اعتماد التصحيح وإرسال النتيجة</span>
          </button>
        </div>
      </div>

      {toast && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-[#0F6B4E]">
          {toast}
        </div>
      )}
      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-700">
          {error}
        </div>
      )}

      {/* Split Grading Stage: Canvas (70%) + Rubric & Notes (30%) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Interactive Annotation Canvas */}
        <div className="lg:col-span-8 bg-white border border-[#E5E0D5] rounded-xl overflow-hidden">
          {/* Toolbar */}
          <div className="p-3 bg-[#F3EFE6] border-b border-[#E5E0D5] flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setTool('pen')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 ${
                  tool === 'pen' ? 'bg-[#0F6B4E] text-white' : 'bg-white border border-[#E5E0D5]'
                }`}
              >
                <Pen className="w-3.5 h-3.5" />
                <span>قلم</span>
              </button>
              <button
                type="button"
                onClick={() => setTool('highlighter')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 ${
                  tool === 'highlighter' ? 'bg-[#B45309] text-white' : 'bg-white border border-[#E5E0D5]'
                }`}
              >
                <Highlighter className="w-3.5 h-3.5" />
                <span>تظليل</span>
              </button>
              <button
                type="button"
                onClick={() => setTool('rect')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 ${
                  tool === 'rect' ? 'bg-[#0F6B4E] text-white' : 'bg-white border border-[#E5E0D5]'
                }`}
              >
                <Square className="w-3.5 h-3.5" />
                <span>تحديد جزء</span>
              </button>
              <button
                type="button"
                onClick={() => setTool('check')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 ${
                  tool === 'check' ? 'bg-[#0F6B4E] text-white' : 'bg-white border border-[#E5E0D5] text-[#0F6B4E]'
                }`}
              >
                <Check className="w-3.5 h-3.5" />
                <span>صح</span>
              </button>
              <button
                type="button"
                onClick={() => setTool('cross')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 ${
                  tool === 'cross' ? 'bg-red-600 text-white' : 'bg-white border border-[#E5E0D5] text-red-600'
                }`}
              >
                <X className="w-3.5 h-3.5" />
                <span>خطأ</span>
              </button>
              <button
                type="button"
                onClick={() => setTool('note')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 ${
                  tool === 'note' ? 'bg-[#0F6B4E] text-white' : 'bg-white border border-[#E5E0D5]'
                }`}
              >
                <MessageSquarePlus className="w-3.5 h-3.5" />
                <span>ملاحظة على الورقة</span>
              </button>

              <div className="h-5 w-px bg-[#E5E0D5] mx-1" />

              <div className="flex items-center gap-1">
                {PEN_COLORS.map((c) => (
                  <button
                    key={c.value}
                    type="button"
                    title={c.label}
                    onClick={() => setColor(c.value)}
                    className={`w-6 h-6 rounded-full border-2 ${
                      color === c.value ? 'border-[#18221E] scale-110' : 'border-white'
                    }`}
                    style={{ backgroundColor: c.value }}
                  />
                ))}
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleUndo}
                className="p-1.5 rounded-lg bg-white border border-[#E5E0D5] hover:border-[#0F6B4E]"
                title="تراجع"
              >
                <Undo2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleClearPage}
                className="p-1.5 rounded-lg bg-white border border-[#E5E0D5] hover:border-red-400 text-red-600"
                title="مسح تعليقات الصفحة"
              >
                <Eraser className="w-4 h-4" />
              </button>
              <div className="h-5 w-px bg-[#E5E0D5] mx-1" />
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.6, +(z - 0.15).toFixed(2)))}
                className="p-1.5 rounded-lg bg-white border border-[#E5E0D5]"
                title="تصغير"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <span className="text-xs font-mono-num px-1">{Math.round(zoom * 100)}%</span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(2.2, +(z + 0.15).toFixed(2)))}
                className="p-1.5 rounded-lg bg-white border border-[#E5E0D5]"
                title="تكبير"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Pending Note Inline Input */}
          {pendingNotePos && (
            <div className="px-4 py-2.5 bg-amber-50 border-b border-amber-200 flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-[#B45309]">اكتب الملاحظة المراد تثبيتها على الورقة:</span>
              <input
                type="text"
                autoFocus
                value={pendingNoteText}
                onChange={(e) => setPendingNoteText(e.target.value)}
                placeholder="مثال: أحسنت، خطوة موفقة (-0.5)"
                className="flex-1 min-w-[200px] px-3 py-1.5 rounded-lg border border-amber-300 bg-white text-xs"
              />
              <button
                type="button"
                onClick={() => {
                  if (pendingNoteText.trim()) {
                    pushAnnotation({
                      id: `note-${Date.now()}`,
                      type: 'note',
                      color,
                      x: pendingNotePos.x,
                      y: pendingNotePos.y,
                      text: pendingNoteText.trim(),
                    });
                  }
                  setPendingNotePos(null);
                }}
                className="px-3 py-1.5 rounded-lg bg-[#0F6B4E] text-white text-xs font-semibold"
              >
                تثبيت الملاحظة
              </button>
              <button
                type="button"
                onClick={() => setPendingNotePos(null)}
                className="px-2.5 py-1.5 rounded-lg bg-white border border-[#E5E0D5] text-xs"
              >
                إلغاء
              </button>
            </div>
          )}

          {/* Canvas Viewport */}
          <div className="bg-[#FAF8F4] p-4 overflow-auto max-h-[720px] flex justify-center">
            {pages.length === 0 ? (
              <div className="py-24 text-sm text-[#52605A]">لم يرفع الطالب أي صور إجابة بعد.</div>
            ) : imgLoading ? (
              <div className="py-24 text-sm text-[#52605A]">جارٍ تحميل ورقة إجابة الطالب...</div>
            ) : (
              <canvas
                ref={canvasRef}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                style={{
                  width: `${Math.round(zoom * 100)}%`,
                  maxWidth: zoom === 1 ? '760px' : 'none',
                  height: 'auto',
                  touchAction: 'none',
                }}
                className="bg-white rounded-lg shadow-sm border border-[#E5E0D5] cursor-crosshair"
              />
            )}
          </div>

          {/* Page Switcher */}
          {pages.length > 1 && (
            <div className="p-3 bg-[#F3EFE6] border-t border-[#E5E0D5] flex items-center justify-center gap-3">
              <button
                type="button"
                disabled={pageIdx === 0}
                onClick={() => setPageIdx((i) => Math.max(0, i - 1))}
                className="px-3 py-1 rounded bg-white border border-[#E5E0D5] text-xs font-semibold disabled:opacity-40 inline-flex items-center gap-1"
              >
                <ChevronRight className="w-4 h-4" />
                <span>الصفحة السابقة</span>
              </button>
              <span className="text-xs font-mono-num font-bold">
                صفحة {pageIdx + 1} من {pages.length}
              </span>
              <button
                type="button"
                disabled={pageIdx >= pages.length - 1}
                onClick={() => setPageIdx((i) => Math.min(pages.length - 1, i + 1))}
                className="px-3 py-1 rounded bg-white border border-[#E5E0D5] text-xs font-semibold disabled:opacity-40 inline-flex items-center gap-1"
              >
                <span>الصفحة التالية</span>
                <ChevronLeft className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>

        {/* Right: Per-Question Grades & Feedback */}
        <div className="lg:col-span-4 space-y-4">
          {/* Score Summary */}
          <div className="bg-white border border-[#E5E0D5] rounded-xl p-5">
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-semibold text-[#52605A]">المجموع المحسوب تلقائيًا</span>
              <span className="text-2xl font-bold font-mono-num text-[#0F6B4E]">
                {autoSum} / {submission.total_score}
              </span>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#18221E] mb-1">
                تعديل الدرجة النهائية يدويًا (اختياري)
              </label>
              <input
                type="number"
                step="0.5"
                min={0}
                max={submission.total_score}
                value={manualFinalScore}
                onChange={(e) => setManualFinalScore(e.target.value)}
                placeholder={`اتركه فارغًا لاعتماد ${autoSum}`}
                className="w-full px-3 py-2 rounded-lg border border-[#E5E0D5] bg-[#FAF8F4] text-sm font-mono-num"
              />
            </div>
          </div>

          {/* Per-question Grades */}
          <div className="bg-white border border-[#E5E0D5] rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#18221E]">درجات الأسئلة والملاحظات</h3>
              <button
                type="button"
                onClick={() =>
                  setQuestionGrades((prev) => [
                    ...prev,
                    {
                      question_number: prev.length + 1,
                      question_label: `السؤال ${prev.length + 1}`,
                      max_score: 5,
                      awarded_score: 0,
                      note: '',
                    },
                  ])
                }
                className="text-xs font-semibold text-[#0F6B4E] hover:underline inline-flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>إضافة سؤال</span>
              </button>
            </div>

            <div className="space-y-3 max-h-[340px] overflow-y-auto pl-1">
              {questionGrades.map((q, idx) => (
                <div key={idx} className="p-3 rounded-lg bg-[#FAF8F4] border border-[#E5E0D5] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <input
                      type="text"
                      value={q.question_label}
                      onChange={(e) =>
                        setQuestionGrades((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, question_label: e.target.value } : item))
                        )
                      }
                      className="flex-1 px-2.5 py-1 rounded border border-[#E5E0D5] bg-white text-xs font-semibold"
                    />
                    <button
                      type="button"
                      onClick={() => setQuestionGrades((prev) => prev.filter((_, i) => i !== idx))}
                      className="p-1 text-[#52605A] hover:text-red-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] text-[#52605A]">الدرجة المستحقة</label>
                      <input
                        type="number"
                        step="0.5"
                        min={0}
                        max={q.max_score}
                        value={q.awarded_score}
                        onChange={(e) =>
                          setQuestionGrades((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, awarded_score: Number(e.target.value) } : item
                            )
                          )
                        }
                        className="w-full px-2.5 py-1 rounded border border-[#E5E0D5] bg-white text-xs font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[#52605A]">الدرجة القصوى</label>
                      <input
                        type="number"
                        step="0.5"
                        min={0}
                        value={q.max_score}
                        onChange={(e) =>
                          setQuestionGrades((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, max_score: Number(e.target.value) } : item
                            )
                          )
                        }
                        className="w-full px-2.5 py-1 rounded border border-[#E5E0D5] bg-white text-xs font-mono-num"
                      />
                    </div>
                  </div>
                  <input
                    type="text"
                    value={q.note}
                    onChange={(e) =>
                      setQuestionGrades((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, note: e.target.value } : item))
                      )
                    }
                    placeholder="ملاحظة بجوار هذا السؤال..."
                    className="w-full px-2.5 py-1 rounded border border-[#E5E0D5] bg-white text-xs"
                  />
                </div>
              ))}
            </div>
          </div>

          {/* General Feedback & Model Answer */}
          <div className="bg-white border border-[#E5E0D5] rounded-xl p-5 space-y-3">
            <label className="block text-sm font-bold text-[#18221E]">ملاحظات المعلم العامة للطالب</label>
            <textarea
              rows={3}
              value={generalFeedback}
              onChange={(e) => setGeneralFeedback(e.target.value)}
              placeholder="اكتب توجيهًا أو إشادة بمستوى الطالب..."
              className="w-full px-3 py-2 rounded-lg border border-[#E5E0D5] bg-[#FAF8F4] text-xs"
            />

            <div className="pt-2 border-t border-[#E5E0D5] flex items-center justify-between gap-2">
              <div className="text-xs">
                <div className="font-semibold text-[#18221E]">نموذج الإجابة الصحيح</div>
                <div className="text-[#52605A] truncate max-w-[160px]">
                  {submission.model_answer_name || 'غير مرفوع'}
                </div>
              </div>
              <label className="cursor-pointer px-3 py-1.5 rounded-lg border border-[#E5E0D5] hover:border-[#0F6B4E] text-xs font-semibold inline-flex items-center gap-1">
                <Upload className="w-3.5 h-3.5 text-[#0F6B4E]" />
                <span>رفع نموذج</span>
                <input
                  type="file"
                  accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
                  className="hidden"
                  onChange={(e) => {
                    void handleUploadModelAnswer(e.target.files?.[0] || null);
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
