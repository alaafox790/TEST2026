import { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Eye,
  FileCheck,
  ImagePlus,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiRequest, getTeacherToken } from '../../lib/api.ts';
import { compressImageFile } from '../../lib/pdfTools.ts';
import type { ClassRoom, ExamRecord } from '../../types.ts';
import { ProtectedThumbnail, ZoomableExamViewer } from '../ProtectedMedia.tsx';

export function ExamsManager() {
  const [exams, setExams] = useState<ExamRecord[]>([]);
  const [classes, setClasses] = useState<ClassRoom[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedExam, setSelectedExam] = useState<ExamRecord | null>(null);
  const [previewExam, setPreviewExam] = useState<ExamRecord | null>(null);
  const [showForm, setShowForm] = useState(false);

  // Form fields
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState('');
  const [gradeLevel, setGradeLevel] = useState('');
  const [classId, setClassId] = useState<number>(0);
  const [startAt, setStartAt] = useState('');
  const [endAt, setEndAt] = useState('');
  const [durationMinutes, setDurationMinutes] = useState(60);
  const [totalScore, setTotalScore] = useState(20);
  const [instructions, setInstructions] = useState('');
  const [status, setStatus] = useState<'draft' | 'published'>('published');

  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadData = async () => {
    setLoading(true);
    try {
      const [exRes, clRes] = await Promise.all([
        apiRequest<{ exams: ExamRecord[] }>('/api/teacher/exams', { authMode: 'teacher' }),
        apiRequest<{ classes: ClassRoom[] }>('/api/teacher/classes', { authMode: 'teacher' }),
      ]);
      setExams(exRes.exams);
      setClasses(clRes.classes);
      if (selectedExam) {
        const refreshed = exRes.exams.find((e) => e.id === selectedExam.id) || null;
        setSelectedExam(refreshed);
      }
      if (!classId && clRes.classes.length > 0) {
        setClassId(clRes.classes[0].id);
        setGradeLevel(clRes.classes[0].grade_level);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل الاختبارات.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const openCreateForm = () => {
    setSelectedExam(null);
    setTitle('');
    setSubject('');
    const firstClass = classes[0];
    setClassId(firstClass?.id || 0);
    setGradeLevel(firstClass?.grade_level || '');
    const now = new Date();
    const later = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000);
    setStartAt(now.toISOString().slice(0, 16));
    setEndAt(later.toISOString().slice(0, 16));
    setDurationMinutes(60);
    setTotalScore(20);
    setInstructions('حل جميع الأسئلة على ورقة خارجية واضحة، ثم صور الإجابة وارفعها عبر الموقع.');
    setStatus('published');
    setShowForm(true);
    setError(null);
    setMessage(null);
  };

  const openEditForm = (exam: ExamRecord) => {
    setSelectedExam(exam);
    setTitle(exam.title);
    setSubject(exam.subject);
    setGradeLevel(exam.grade_level);
    setClassId(exam.class_id);
    setStartAt(exam.start_at.slice(0, 16));
    setEndAt(exam.end_at.slice(0, 16));
    setDurationMinutes(exam.duration_minutes);
    setTotalScore(exam.total_score);
    setInstructions(exam.instructions);
    setStatus(exam.status);
    setShowForm(true);
    setError(null);
    setMessage(null);
  };

  const handleSaveExam = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const selectedClass = classes.find((c) => c.id === classId);
      if (selectedExam) {
        await apiRequest(`/api/teacher/exams/${selectedExam.id}`, {
          method: 'PUT',
          authMode: 'teacher',
          body: JSON.stringify({
            title,
            subject,
            gradeLevel,
            classId,
            startAt,
            endAt,
            durationMinutes,
            totalScore,
            instructions,
            status,
          }),
        });
        setMessage('تم تحديث بيانات الاختبار بنجاح.');
      } else {
        const res = await apiRequest<{ id: number }>('/api/teacher/exams', {
          method: 'POST',
          authMode: 'teacher',
          body: JSON.stringify({
            title,
            subject,
            gradeLevel,
            classId,
            className: selectedClass?.name,
            startAt,
            endAt,
            durationMinutes,
            totalScore,
            instructions,
            status,
          }),
        });
        const list = await apiRequest<{ exams: ExamRecord[] }>('/api/teacher/exams', { authMode: 'teacher' });
        setExams(list.exams);
        const created = list.exams.find((item) => item.id === res.id) || null;
        setSelectedExam(created);
        setMessage('تم إنشاء الاختبار! يمكنك الآن رفع أوراق الأسئلة بالأسفل.');
        setBusy(false);
        return;
      }
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ الاختبار.');
    } finally {
      setBusy(false);
    }
  };

  const handleUploadPages = async (files: FileList | null) => {
    if (!files || files.length === 0 || !selectedExam) return;
    setBusy(true);
    setError(null);
    try {
      const formData = new FormData();
      for (const file of Array.from(files)) {
        const prepared = file.type.startsWith('image/') ? await compressImageFile(file) : file;
        formData.append('files', prepared);
      }
      const res = await fetch(`/api/teacher/exams/${selectedExam.id}/pages`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${getTeacherToken()}` },
        body: formData,
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'فشل رفع الصفحات.');
      setMessage('تمت إضافة صفحات الأسئلة بنجاح.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر رفع الصفحات.');
    } finally {
      setBusy(false);
    }
  };

  const handleMovePage = async (idx: number, dir: -1 | 1) => {
    if (!selectedExam) return;
    const pages = [...selectedExam.pages];
    const target = idx + dir;
    if (target < 0 || target >= pages.length) return;
    const [item] = pages.splice(idx, 1);
    pages.splice(target, 0, item);
    await apiRequest(`/api/teacher/exams/${selectedExam.id}/pages/reorder`, {
      method: 'PUT',
      authMode: 'teacher',
      body: JSON.stringify({ pageIds: pages.map((p) => p.id) }),
    });
    await loadData();
  };

  const handleDeletePage = async (pageId: number) => {
    if (!selectedExam) return;
    await apiRequest(`/api/teacher/exams/${selectedExam.id}/pages/${pageId}`, {
      method: 'DELETE',
      authMode: 'teacher',
    });
    await loadData();
  };

  const handleReplacePage = async (pageId: number, file: File | null) => {
    if (!selectedExam || !file) return;
    setBusy(true);
    try {
      const prepared = file.type.startsWith('image/') ? await compressImageFile(file) : file;
      const formData = new FormData();
      formData.append('file', prepared);
      const res = await fetch(`/api/teacher/exams/${selectedExam.id}/pages/${pageId}/replace`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${getTeacherToken()}` },
        body: formData,
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'تعذر استبدال الصفحة.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر استبدال الصفحة.');
    } finally {
      setBusy(false);
    }
  };

  const handleUploadModelAnswer = async (file: File | null) => {
    if (!selectedExam || !file) return;
    setBusy(true);
    try {
      const prepared = file.type.startsWith('image/') ? await compressImageFile(file) : file;
      const formData = new FormData();
      formData.append('file', prepared);
      const res = await fetch(`/api/teacher/exams/${selectedExam.id}/model-answer`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${getTeacherToken()}` },
        body: formData,
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'تعذر رفع نموذج الإجابة.');
      setMessage('تم رفع نموذج الإجابة الصحيح.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر رفع نموذج الإجابة.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteExam = async (examId: number) => {
    setError(null);
    setMessage(null);
    try {
      await apiRequest(`/api/teacher/exams/${examId}`, { method: 'DELETE', authMode: 'teacher' });
      if (selectedExam?.id === examId) {
        setSelectedExam(null);
        setShowForm(false);
      }
      setMessage('تم حذف الاختبار بنجاح.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حذف الاختبار.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-[#18221E]">إدارة الاختبارات وأوراق الأسئلة</h2>
          <p className="text-sm text-[#52605A] mt-1">
            أنشئ الاختبارات، ارفع صور الأسئلة أو ملفات PDF، رتب الصفحات، وانشرها للطلاب.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateForm}
          className="px-4 py-2.5 bg-[#0F6B4E] hover:bg-[#0B553E] text-white text-sm font-semibold rounded-lg inline-flex items-center gap-2 whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>إنشاء اختبار جديد</span>
        </button>
      </div>

      {previewExam && (
        <div className="fixed inset-0 z-50 bg-black/50 p-4 flex items-center justify-center">
          <div className="bg-white rounded-2xl max-w-4xl w-full max-h-[90vh] overflow-y-auto p-5">
            <div className="flex items-center justify-between mb-4 pb-3 border-b border-[#E5E0D5]">
              <div>
                <h3 className="font-bold text-base text-[#18221E]">{previewExam.title}</h3>
                <p className="text-xs text-[#52605A]">
                  {previewExam.subject} · {previewExam.class_name} · الدرجة الكلية {previewExam.total_score}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewExam(null)}
                className="px-3 py-1.5 rounded-lg border border-[#E5E0D5] text-xs font-semibold hover:bg-[#F3EFE6]"
              >
                إغلاق المعاينة
              </button>
            </div>
            <ZoomableExamViewer pages={previewExam.pages} authMode="teacher" />
          </div>
        </div>
      )}

      {showForm && (
        <div className="bg-white border border-[#E5E0D5] rounded-xl p-6 space-y-6">
          <div className="flex items-center justify-between pb-4 border-b border-[#E5E0D5]">
            <h3 className="text-base font-bold text-[#18221E]">
              {selectedExam ? `تعديل الاختبار: ${selectedExam.title}` : 'بيانات الاختبار الجديد'}
            </h3>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="text-xs font-semibold text-[#52605A] hover:text-[#18221E]"
            >
              إغلاق النموذج
            </button>
          </div>

          {message && (
            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-medium text-[#0F6B4E]">
              {message}
            </div>
          )}
          {error && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs font-medium text-red-700">
              {error}
            </div>
          )}

          <form onSubmit={handleSaveExam} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2">
              <label className="block text-xs font-semibold text-[#18221E] mb-1">اسم الاختبار</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="مثال: اختبار منتصف الفصل الثاني - الرياضيات"
                className="w-full px-3 py-2 rounded-lg border border-[#E5E0D5] bg-[#FAF8F4] text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#18221E] mb-1">المادة</label>
              <input
                type="text"
                required
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="الرياضيات / الفيزياء..."
                className="w-full px-3 py-2 rounded-lg border border-[#E5E0D5] bg-[#FAF8F4] text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#18221E] mb-1">الفصل الدراسي</label>
              <select
                value={classId}
                onChange={(e) => {
                  const id = Number(e.target.value);
                  setClassId(id);
                  const found = classes.find((c) => c.id === id);
                  if (found) setGradeLevel(found.grade_level);
                }}
                className="w-full px-3 py-2 rounded-lg border border-[#E5E0D5] bg-[#FAF8F4] text-sm"
              >
                {classes.length === 0 ? (
                  <option value={0}>أضف فصلاً من تبويب «الطلاب والأكواد» أولاً</option>
                ) : (
                  classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#18221E] mb-1">الصف الدراسي</label>
              <input
                type="text"
                required
                value={gradeLevel}
                onChange={(e) => setGradeLevel(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#E5E0D5] bg-[#FAF8F4] text-sm"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#18221E] mb-1">المدة (دقيقة)</label>
                <input
                  type="number"
                  min={5}
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-lg border border-[#E5E0D5] bg-[#FAF8F4] text-sm font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#18221E] mb-1">الدرجة النهائية</label>
                <input
                  type="number"
                  min={1}
                  step="0.5"
                  value={totalScore}
                  onChange={(e) => setTotalScore(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-lg border border-[#E5E0D5] bg-[#FAF8F4] text-sm font-mono-num"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#18221E] mb-1">بداية الاختبار</label>
              <input
                type="datetime-local"
                required
                value={startAt}
                onChange={(e) => setStartAt(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#E5E0D5] bg-[#FAF8F4] text-sm font-mono-num"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#18221E] mb-1">نهاية الاختبار</label>
              <input
                type="datetime-local"
                required
                value={endAt}
                onChange={(e) => setEndAt(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#E5E0D5] bg-[#FAF8F4] text-sm font-mono-num"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#18221E] mb-1">حالة النشر</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as 'draft' | 'published')}
                className="w-full px-3 py-2 rounded-lg border border-[#E5E0D5] bg-[#FAF8F4] text-sm"
              >
                <option value="published">منشور للطلاب</option>
                <option value="draft">مسودة</option>
              </select>
            </div>

            <div className="md:col-span-2 lg:col-span-3">
              <label className="block text-xs font-semibold text-[#18221E] mb-1">تعليمات الاختبار للطالب</label>
              <textarea
                rows={2}
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#E5E0D5] bg-[#FAF8F4] text-sm"
              />
            </div>

            <div className="md:col-span-2 lg:col-span-3 flex justify-end gap-3">
              <button
                type="submit"
                disabled={busy}
                className="px-5 py-2.5 bg-[#0F6B4E] hover:bg-[#0B553E] text-white text-sm font-semibold rounded-lg disabled:opacity-60"
              >
                {busy ? 'جارٍ الحفظ...' : selectedExam ? 'حفظ التعديلات' : 'إنشاء الاختبار والمتابعة لرفع الصفحات'}
              </button>
            </div>
          </form>

          {selectedExam && (
            <div className="pt-6 border-t border-[#E5E0D5] space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h4 className="text-sm font-bold text-[#18221E]">أوراق الأسئلة (JPG / PNG / PDF)</h4>
                  <p className="text-xs text-[#52605A]">يمكنك رفع عدة صفحات وترتيبها أو استبدال أي صفحة.</p>
                </div>
                <label className="cursor-pointer px-4 py-2 bg-[#0F6B4E] hover:bg-[#0B553E] text-white text-xs font-semibold rounded-lg inline-flex items-center gap-2">
                  <ImagePlus className="w-4 h-4" />
                  <span>رفع صفحات الأسئلة</span>
                  <input
                    type="file"
                    multiple
                    accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
                    className="hidden"
                    onChange={(e) => {
                      void handleUploadPages(e.target.files);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>

              {selectedExam.pages.length === 0 ? (
                <div className="p-8 border border-dashed border-[#E5E0D5] rounded-xl text-center text-xs text-[#52605A]">
                  لم يتم رفع أوراق أسئلة بعد. اختر صورًا أو ملف PDF لرفعها الآن.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  {selectedExam.pages.map((page, idx) => (
                    <div key={page.id} className="border border-[#E5E0D5] rounded-xl p-3 bg-[#FAF8F4] space-y-2.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold text-[#18221E] font-mono-num">صفحة {idx + 1}</span>
                        <span className="text-[#52605A] truncate max-w-[140px]">{page.original_name}</span>
                      </div>
                      <ProtectedThumbnail
                        fileId={page.file_id}
                        mimeType={page.mime_type}
                        authMode="teacher"
                        alt={page.original_name}
                        className="w-full h-44 object-cover rounded-lg border border-[#E5E0D5] bg-white"
                      />
                      <div className="flex items-center justify-between gap-1">
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => handleMovePage(idx, -1)}
                            className="p-1.5 rounded bg-white border border-[#E5E0D5] disabled:opacity-40"
                            title="تقديم"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === selectedExam.pages.length - 1}
                            onClick={() => handleMovePage(idx, 1)}
                            className="p-1.5 rounded bg-white border border-[#E5E0D5] disabled:opacity-40"
                            title="تأخير"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <div className="flex items-center gap-1">
                          <label
                            className="cursor-pointer p-1.5 rounded bg-white border border-[#E5E0D5] hover:border-[#0F6B4E]"
                            title="استبدال الصفحة"
                          >
                            <RefreshCw className="w-3.5 h-3.5 text-[#0F6B4E]" />
                            <input
                              type="file"
                              accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
                              className="hidden"
                              onChange={(e) => {
                                void handleReplacePage(page.id, e.target.files?.[0] || null);
                                e.target.value = '';
                              }}
                            />
                          </label>
                          <button
                            type="button"
                            onClick={() => handleDeletePage(page.id)}
                            className="p-1.5 rounded bg-white border border-[#E5E0D5] hover:border-red-400 text-red-600"
                            title="حذف الصفحة"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="pt-4 border-t border-[#E5E0D5] flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs">
                  <FileCheck className="w-4 h-4 text-[#0F6B4E]" />
                  <span className="font-semibold text-[#18221E]">نموذج الإجابة الصحيح:</span>
                  <span className="text-[#52605A]">
                    {selectedExam.model_answer_name || 'غير مرفوع (اختياري)'}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <label className="cursor-pointer px-3 py-1.5 rounded-lg border border-[#E5E0D5] bg-white hover:border-[#0F6B4E] text-xs font-semibold inline-flex items-center gap-1.5">
                    <Upload className="w-3.5 h-3.5" />
                    <span>{selectedExam.model_answer_file_id ? 'تغيير النموذج' : 'رفع نموذج الإجابة'}</span>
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
                  {selectedExam.model_answer_file_id && (
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/api/teacher/exams/${selectedExam.id}/model-answer`, {
                          method: 'DELETE',
                          authMode: 'teacher',
                        });
                        await loadData();
                      }}
                      className="px-3 py-1.5 rounded-lg border border-red-200 text-xs font-semibold text-red-700 hover:bg-red-50"
                    >
                      حذف النموذج
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {loading ? (
        <div className="h-44 bg-white border border-[#E5E0D5] rounded-xl animate-pulse" />
      ) : exams.length === 0 ? (
        <div className="bg-white border border-[#E5E0D5] rounded-xl p-10 text-center">
          <p className="text-sm text-[#52605A] mb-4">لا توجد اختبارات بعد.</p>
          <button
            type="button"
            onClick={openCreateForm}
            className="px-4 py-2 bg-[#0F6B4E] text-white text-sm font-semibold rounded-lg"
          >
            أنشئ أول اختبار الآن
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {exams.map((exam) => (
            <div key={exam.id} className="bg-white border border-[#E5E0D5] rounded-xl p-5 flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-base font-bold text-[#18221E]">{exam.title}</h3>
                    <p className="text-xs text-[#52605A] mt-1">
                      {exam.subject} · {exam.class_name} · الدرجة الكلية {exam.total_score} · {exam.duration_minutes} دقيقة
                    </p>
                  </div>
                  <span
                    className={`text-xs font-semibold whitespace-nowrap ${
                      exam.status === 'published' ? 'text-[#0F6B4E]' : 'text-[#B45309]'
                    }`}
                  >
                    {exam.status === 'published' ? 'منشور' : 'مسودة'}
                  </span>
                </div>

                <div className="mt-4 pt-3 border-t border-[#E5E0D5] flex flex-wrap items-center gap-4 text-xs text-[#52605A]">
                  <span>صفحات الأسئلة: <strong className="text-[#18221E] font-mono-num">{exam.pages.length}</strong></span>
                  <span>الأكواد الصادرة: <strong className="text-[#18221E] font-mono-num">{exam.assigned_count ?? 0}</strong></span>
                  <span>الإجابات المستلمة: <strong className="text-[#0F6B4E] font-mono-num">{exam.submitted_count ?? 0}</strong></span>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openEditForm(exam)}
                    className="px-3.5 py-1.5 rounded-lg bg-[#0F6B4E] hover:bg-[#0B553E] text-white text-xs font-semibold"
                  >
                    تعديل ورفع الصفحات
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewExam(exam)}
                    className="px-3 py-1.5 rounded-lg border border-[#E5E0D5] hover:border-[#0F6B4E] text-xs font-semibold inline-flex items-center gap-1"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>معاينة الأسئلة</span>
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => handleDeleteExam(exam.id)}
                  className="p-1.5 rounded-lg text-[#52605A] hover:text-red-600 hover:bg-red-50"
                  title="حذف الاختبار"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
