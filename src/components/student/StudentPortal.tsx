import { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Bell,
  Camera,
  CheckCircle2,
  Clock,
  Download,
  FileCheck,
  FileText,
  LogOut,
  RotateCw,
  Send,
  Share2,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiRequest, getStudentToken, setStudentToken } from '../../lib/api.ts';
import { compressImageFile, exportGradedSubmissionPdf } from '../../lib/pdfTools.ts';
import type { PlatformSettings, StudentExamView, StudentNotification } from '../../types.ts';
import { AnnotatedSubmissionImage, ProtectedThumbnail, ZoomableExamViewer } from '../ProtectedMedia.tsx';
import { StatusLabel } from '../StatusLabel.tsx';

export interface StudentIdentity {
  id: number;
  full_name: string;
  student_number: string;
  class_name: string;
  grade_level: string;
}

interface LocalDraftPage {
  id: string;
  file: File;
  previewUrl: string;
  isPdf: boolean;
  rotation: number;
}

export function StudentPortal({
  settings,
  initialStudent,
  initialExams,
  initialNotifications,
  initialActiveExamId,
  onLogout,
}: {
  settings: PlatformSettings;
  initialStudent: StudentIdentity;
  initialExams: StudentExamView[];
  initialNotifications: StudentNotification[];
  initialActiveExamId: number;
  onLogout: () => void;
}) {
  const [student, setStudent] = useState<StudentIdentity>(initialStudent);
  const [exams, setExams] = useState<StudentExamView[]>(initialExams);
  const [notifications, setNotifications] = useState<StudentNotification[]>(initialNotifications);
  const [selectedExamId, setSelectedExamId] = useState<number | null>(initialActiveExamId || initialExams[0]?.id || null);

  // Answer Uploader Draft State
  const [draftPages, setDraftPages] = useState<LocalDraftPage[]>([]);
  const [confirmModalOpen, setConfirmModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showModelAnswer, setShowModelAnswer] = useState(false);

  const selectedExam = exams.find((e) => e.id === selectedExamId) || null;

  const refreshSession = async () => {
    const res = await apiRequest<{
      student: StudentIdentity;
      exams: StudentExamView[];
      notifications: StudentNotification[];
    }>('/api/student/session', { authMode: 'student' });
    setStudent(res.student);
    setExams(res.exams);
    setNotifications(res.notifications);
  };

  useEffect(() => {
    if (selectedExam && selectedExam.submission_status === 'not_started') {
      void apiRequest(`/api/student/exams/${selectedExam.id}/start`, {
        method: 'POST',
        authMode: 'student',
      }).then(() => refreshSession());
    }
  }, [selectedExam?.id]);

  const handleAddFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setError(null);
    const additions: LocalDraftPage[] = [];
    for (const rawFile of Array.from(fileList)) {
      const validTypes = ['image/jpeg', 'image/jpg', 'image/png', 'application/pdf'];
      if (!validTypes.includes(rawFile.type)) {
        setError('يرجى اختيار صور JPG أو PNG أو ملف PDF فقط.');
        continue;
      }
      const isPdf = rawFile.type === 'application/pdf';
      const prepared = isPdf ? rawFile : await compressImageFile(rawFile);
      additions.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        file: prepared,
        previewUrl: isPdf ? '' : URL.createObjectURL(prepared),
        isPdf,
        rotation: 0,
      });
    }
    setDraftPages((prev) => [...prev, ...additions]);
  };

  const handleRotateDraft = (id: string) => {
    setDraftPages((prev) =>
      prev.map((p) => (p.id === id ? { ...p, rotation: (p.rotation + 90) % 360 } : p))
    );
  };

  const handleMoveDraft = (idx: number, dir: -1 | 1) => {
    setDraftPages((prev) => {
      const target = idx + dir;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  };

  const handleRemoveDraft = (id: string) => {
    setDraftPages((prev) => {
      const found = prev.find((p) => p.id === id);
      if (found?.previewUrl) URL.revokeObjectURL(found.previewUrl);
      return prev.filter((p) => p.id !== id);
    });
  };

  const handleConfirmSubmit = async () => {
    if (!selectedExam || draftPages.length === 0) return;
    setSubmitting(true);
    setError(null);
    setToast(null);
    try {
      const formData = new FormData();
      draftPages.forEach((p) => formData.append('files', p.file));
      formData.append('rotations', JSON.stringify(draftPages.map((p) => p.rotation)));

      const res = await fetch(`/api/student/exams/${selectedExam.id}/submit`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${getStudentToken()}` },
        body: formData,
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'تعذر إرسال الإجابة.');

      draftPages.forEach((p) => {
        if (p.previewUrl) URL.revokeObjectURL(p.previewUrl);
      });
      setDraftPages([]);
      setConfirmModalOpen(false);
      setToast('تم استلام إجابتك بنجاح');
      await refreshSession();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'حدث خطأ أثناء إرسال الإجابة.');
      setConfirmModalOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  const handleMarkNotificationsRead = async () => {
    await apiRequest('/api/student/notifications/mark-read', { method: 'POST', authMode: 'student' });
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: 1 })));
  };

  const handleExportPdf = async () => {
    if (!selectedExam) return;
    setExportingPdf(true);
    try {
      const finalScore = selectedExam.manual_final_score ?? selectedExam.total_awarded_score ?? 0;
      await exportGradedSubmissionPdf({
        platformName: settings.platformName,
        studentName: student.full_name,
        className: student.class_name,
        examTitle: selectedExam.title,
        subject: selectedExam.subject,
        finalScore,
        totalScore: selectedExam.total_score,
        generalFeedback: selectedExam.general_feedback,
        questionGrades: selectedExam.questionGrades,
        pages: selectedExam.submissionPages,
        authMode: 'student',
      });
    } finally {
      setExportingPdf(false);
    }
  };

  const unreadCount = notifications.filter((n) => n.is_read === 0).length;

  const canUpload =
    selectedExam &&
    (selectedExam.submission_status === 'not_started' ||
      selectedExam.submission_status === 'started' ||
      selectedExam.allow_resubmit === 1);

  const finalScore =
    selectedExam ? selectedExam.manual_final_score ?? selectedExam.total_awarded_score ?? 0 : 0;

  const whatsappUrl = selectedExam
    ? `https://wa.me/?text=${encodeURIComponent(
        `نتيجة اختبار (${selectedExam.title}) في ${settings.platformName}\nالطالب: ${student.full_name}\nالدرجة: ${finalScore} من ${selectedExam.total_score}\nرابط المنصة: ${window.location.origin}`
      )}`
    : '#';

  return (
    <div className="min-h-screen bg-[#FAF8F4] flex flex-col">
      {/* Header */}
      <header className="bg-white border-b border-[#E5E0D5] px-4 sm:px-6 py-3.5 flex items-center justify-between gap-4">
        <span className="font-display text-lg font-bold text-[#18221E] whitespace-nowrap shrink-0">
          {settings.platformName}
        </span>

        <div className="hidden md:flex items-center gap-2 text-xs text-[#52605A]">
          <span className="font-bold text-[#18221E]">{student.full_name}</span>
          <span>·</span>
          <span>{student.class_name}</span>
          {student.student_number && (
            <>
              <span>·</span>
              <span className="font-mono-num">رقم {student.student_number}</span>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={() => {
            setStudentToken(null);
            onLogout();
          }}
          className="px-3.5 py-2 rounded-lg border border-[#E5E0D5] hover:border-red-300 text-xs font-semibold text-[#18221E] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>خروج</span>
        </button>
      </header>

      <main className="flex-1 max-w-[1280px] w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Identity Confirmation & Notifications */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-5 bg-white border border-[#E5E0D5] rounded-xl p-5 flex flex-col justify-between">
            <div>
              <div className="text-xs font-semibold text-[#0F6B4E] mb-1">تم التحقق من هويتك بنجاح</div>
              <h1 className="text-xl font-bold text-[#18221E]">{student.full_name}</h1>
              <p className="text-xs text-[#52605A] mt-1">
                {student.class_name} · {student.grade_level}
              </p>
            </div>
            <div className="mt-4 pt-3 border-t border-[#E5E0D5] flex items-center justify-between text-xs">
              <span className="text-[#52605A]">الاختبارات المتاحة لك</span>
              <span className="font-bold font-mono-num text-[#18221E]">{exams.length} اختبار</span>
            </div>
          </div>

          <div className="lg:col-span-7 bg-white border border-[#E5E0D5] rounded-xl p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-bold text-[#18221E] flex items-center gap-2">
                <Bell className="w-4 h-4 text-[#0F6B4E]" />
                <span>إشعارات الطالب ({unreadCount} غير مقروء)</span>
              </h2>
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={handleMarkNotificationsRead}
                  className="text-xs font-semibold text-[#0F6B4E] hover:underline"
                >
                  تحديد الكل كمقروء
                </button>
              )}
            </div>
            {notifications.length === 0 ? (
              <p className="text-xs text-[#52605A] py-3">لا توجد إشعارات حالية.</p>
            ) : (
              <div className="space-y-2 max-h-36 overflow-y-auto pl-1">
                {notifications.map((n) => (
                  <div
                    key={n.id}
                    className={`p-2.5 rounded-lg border text-xs ${
                      n.is_read === 0
                        ? 'bg-[#0F6B4E]/5 border-[#0F6B4E]/30'
                        : 'bg-[#FAF8F4] border-[#E5E0D5]'
                    }`}
                  >
                    <div className="font-bold text-[#18221E]">{n.title}</div>
                    <div className="text-[#52605A] mt-0.5">{n.message}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Exam Selector Strip */}
        <div className="bg-white border border-[#E5E0D5] rounded-xl p-4">
          <div className="text-xs font-bold text-[#52605A] mb-3">اختر الاختبار المطلوب:</div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {exams.map((ex) => {
              const active = ex.id === selectedExam?.id;
              return (
                <button
                  key={ex.id}
                  type="button"
                  onClick={() => {
                    setSelectedExamId(ex.id);
                    setDraftPages([]);
                    setToast(null);
                    setError(null);
                    setShowModelAnswer(false);
                  }}
                  className={`text-right p-4 rounded-xl border transition-colors ${
                    active
                      ? 'border-[#0F6B4E] bg-[#0F6B4E]/5'
                      : 'border-[#E5E0D5] bg-[#FAF8F4] hover:border-[#0F6B4E]/50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-bold text-sm text-[#18221E]">{ex.title}</span>
                  </div>
                  <div className="text-xs text-[#52605A] mt-1">
                    {ex.subject} · الدرجة الكلية {ex.total_score} · الكود {ex.code}
                  </div>
                  <div className="mt-3 pt-2.5 border-t border-[#E5E0D5] flex items-center justify-between">
                    <StatusLabel status={ex.submission_status} />
                    <span className="text-xs font-semibold text-[#0F6B4E]">فتح</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {toast && (
          <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-sm font-bold text-[#0F6B4E] flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5 shrink-0" />
            <span>{toast}</span>
          </div>
        )}
        {error && (
          <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm font-semibold text-red-700">
            {error}
          </div>
        )}

        {/* Active Exam Workspace */}
        {selectedExam && (
          <div className="space-y-6">
            {/* Exam Header & Instructions */}
            <div className="bg-white border border-[#E5E0D5] rounded-xl p-5 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h2 className="text-lg font-bold text-[#18221E]">{selectedExam.title}</h2>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-[#52605A] mt-1">
                    <span>المادة: {selectedExam.subject}</span>
                    <span>·</span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5" />
                      <span>المدة: {selectedExam.duration_minutes} دقيقة</span>
                    </span>
                    <span>·</span>
                    <span>موعد التسليم: {new Date(selectedExam.end_at).toLocaleString('ar-SA', { dateStyle: 'medium', timeStyle: 'short' })}</span>
                  </div>
                </div>
                <StatusLabel status={selectedExam.submission_status} />
              </div>

              {selectedExam.instructions && (
                <div className="p-3.5 rounded-lg bg-[#F3EFE6] text-xs text-[#18221E] leading-relaxed">
                  <strong>تعليمات الاختبار: </strong>
                  {selectedExam.instructions}
                </div>
              )}
            </div>

            {/* Graded Result View */}
            {selectedExam.submission_status === 'graded' && (
              <div className="space-y-6">
                <div className="bg-white border border-[#E5E0D5] rounded-xl p-6">
                  <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-[#E5E0D5]">
                    <div>
                      <div className="text-xs font-semibold text-[#0F6B4E]">تم اعتماد التصحيح وإصدار النتيجة</div>
                      <h3 className="text-xl font-bold text-[#18221E] mt-1">نتيجتك النهائية</h3>
                    </div>
                    <div className="px-5 py-3 rounded-xl bg-[#0F6B4E]/10 border border-[#0F6B4E]/20 text-center">
                      <div className="text-3xl font-bold font-mono-num text-[#0F6B4E]">
                        {finalScore} <span className="text-base font-normal text-[#52605A]">/ {selectedExam.total_score}</span>
                      </div>
                    </div>
                  </div>

                  {selectedExam.general_feedback && (
                    <div className="mt-4 p-4 rounded-xl bg-[#FAF8F4] border border-[#E5E0D5]">
                      <div className="text-xs font-bold text-[#18221E] mb-1">ملاحظات المعلم:</div>
                      <p className="text-sm text-[#18221E] leading-relaxed">{selectedExam.general_feedback}</p>
                    </div>
                  )}

                  {selectedExam.questionGrades.length > 0 && (
                    <div className="mt-5 overflow-x-auto">
                      <table className="w-full text-right text-sm border border-[#E5E0D5] rounded-lg overflow-hidden">
                        <thead className="bg-[#F3EFE6] text-xs text-[#52605A]">
                          <tr>
                            <th className="py-2.5 px-4 font-semibold">السؤال</th>
                            <th className="py-2.5 px-4 font-semibold">الدرجة</th>
                            <th className="py-2.5 px-4 font-semibold">ملاحظة المعلم</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E5E0D5]">
                          {selectedExam.questionGrades.map((qg, idx) => (
                            <tr key={idx}>
                              <td className="py-2.5 px-4 font-medium">{qg.question_label}</td>
                              <td className="py-2.5 px-4 font-mono-num font-bold text-[#0F6B4E]">
                                {qg.awarded_score} / {qg.max_score}
                              </td>
                              <td className="py-2.5 px-4 text-xs text-[#52605A]">{qg.note || '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  <div className="mt-5 pt-4 border-t border-[#E5E0D5] flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      disabled={exportingPdf}
                      onClick={handleExportPdf}
                      className="px-4 py-2.5 rounded-lg bg-[#0F6B4E] hover:bg-[#0B553E] text-white text-xs font-semibold inline-flex items-center gap-2"
                    >
                      <Download className="w-4 h-4" />
                      <span>{exportingPdf ? 'جارٍ تجهيز الملف...' : 'تحميل الإجابة المصححة PDF'}</span>
                    </button>

                    <a
                      href={whatsappUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-4 py-2.5 rounded-lg border border-[#E5E0D5] bg-white hover:border-[#0F6B4E] text-xs font-semibold text-[#18221E] inline-flex items-center gap-2"
                    >
                      <Share2 className="w-4 h-4 text-[#0F6B4E]" />
                      <span>مشاركة النتيجة عبر واتساب</span>
                    </a>

                    {selectedExam.model_answer_file_id && (
                      <button
                        type="button"
                        onClick={() => setShowModelAnswer((v) => !v)}
                        className="px-4 py-2.5 rounded-lg border border-[#E5E0D5] bg-[#F3EFE6] hover:bg-[#E5E0D5] text-xs font-semibold inline-flex items-center gap-2"
                      >
                        <FileCheck className="w-4 h-4 text-[#0F6B4E]" />
                        <span>{showModelAnswer ? 'إخفاء نموذج الإجابة' : 'عرض نموذج الإجابة الصحيح'}</span>
                      </button>
                    )}
                  </div>
                </div>

                {showModelAnswer && selectedExam.model_answer_file_id && (
                  <div className="bg-white border border-[#E5E0D5] rounded-xl p-5 space-y-3">
                    <h4 className="text-sm font-bold text-[#18221E]">نموذج الإجابة الصحيح المعتمد من المعلم</h4>
                    <ZoomableExamViewer
                      pages={[
                        {
                          id: 0,
                          page_order: 1,
                          file_id: selectedExam.model_answer_file_id,
                          original_name: selectedExam.model_answer_name || 'نموذج الإجابة',
                          mime_type: selectedExam.model_answer_mime || 'image/jpeg',
                        },
                      ]}
                      authMode="student"
                    />
                  </div>
                )}

                <div className="space-y-4">
                  <h3 className="text-base font-bold text-[#18221E]">صور إجابتك مع تصحيحات وتعليقات المعلم</h3>
                  {selectedExam.submissionPages.map((p) => (
                    <AnnotatedSubmissionImage key={p.id} page={p} authMode="student" />
                  ))}
                </div>
              </div>
            )}

            {/* Submitted / Grading Lock State (when resubmit not allowed) */}
            {(selectedExam.submission_status === 'submitted' || selectedExam.submission_status === 'grading') &&
              selectedExam.allow_resubmit !== 1 && (
                <div className="bg-white border border-[#E5E0D5] rounded-xl p-6 space-y-4">
                  <div className="flex items-center gap-3 text-[#0F6B4E]">
                    <CheckCircle2 className="w-6 h-6 shrink-0" />
                    <div>
                      <h3 className="text-base font-bold text-[#18221E]">
                        {selectedExam.submission_status === 'grading'
                          ? 'إجابتك قيد التصحيح لدى المعلم'
                          : 'تم استلام إجابتك بنجاح'}
                      </h3>
                      <p className="text-xs text-[#52605A] mt-0.5">
                        لا يمكن تعديل الإجابة بعد الإرسال إلا إذا سمح المعلم بإعادة الرفع. ستظهر نتيجتك هنا فور اعتماد التصحيح.
                      </p>
                    </div>
                  </div>

                  {selectedExam.submissionPages.length > 0 && (
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 pt-2">
                      {selectedExam.submissionPages.map((sp, idx) => (
                        <div key={sp.id} className="border border-[#E5E0D5] rounded-lg p-2 bg-[#FAF8F4]">
                          <div className="text-[11px] font-semibold text-[#52605A] mb-1.5">صفحة {idx + 1}</div>
                          <ProtectedThumbnail
                            fileId={sp.file_id}
                            mimeType={sp.mime_type}
                            authMode="student"
                            alt={sp.original_name}
                            className="w-full h-36 object-cover rounded"
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

            {/* Question Viewer + Paper Answer Uploader */}
            {canUpload && (
              <div className="space-y-6">
                <div>
                  <h3 className="text-base font-bold text-[#18221E] mb-3">ورقة الأسئلة</h3>
                  <ZoomableExamViewer pages={selectedExam.examPages} authMode="student" />
                </div>

                {/* Uploader Card */}
                <div className="bg-white border border-[#E5E0D5] rounded-xl p-6 space-y-5">
                  <div>
                    <h3 className="text-base font-bold text-[#18221E]">رفع صور الإجابة الورقية</h3>
                    <p className="text-xs text-[#52605A] mt-1">
                      حل الاختبار على ورقة خارجية بالقلم، ثم صور الورقة بكاميرا الجوال أو اختر الصور/ملف PDF من جهازك ورتبها قبل الإرسال.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <label className="cursor-pointer px-4 py-2.5 rounded-lg bg-[#0F6B4E] hover:bg-[#0B553E] text-white text-xs font-semibold inline-flex items-center gap-2">
                      <Camera className="w-4 h-4" />
                      <span>تصوير ورقة الإجابة بالكاميرا</span>
                      <input
                        type="file"
                        accept="image/*"
                        capture="environment"
                        multiple
                        className="hidden"
                        onChange={(e) => {
                          void handleAddFiles(e.target.files);
                          e.target.value = '';
                        }}
                      />
                    </label>

                    <label className="cursor-pointer px-4 py-2.5 rounded-lg border border-[#E5E0D5] bg-[#FAF8F4] hover:border-[#0F6B4E] text-xs font-semibold text-[#18221E] inline-flex items-center gap-2">
                      <Upload className="w-4 h-4 text-[#0F6B4E]" />
                      <span>اختيار صور أو ملف PDF من الجهاز</span>
                      <input
                        type="file"
                        accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
                        multiple
                        className="hidden"
                        onChange={(e) => {
                          void handleAddFiles(e.target.files);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>

                  {draftPages.length === 0 ? (
                    <div className="p-8 border border-dashed border-[#E5E0D5] rounded-xl text-center text-xs text-[#52605A]">
                      لم تقم بإضافة أي صور إجابة بعد. أضف صفحات إجابتك لمعاينتها وتدويرها وترتيبها قبل الإرسال.
                    </div>
                  ) : (
                    <div className="space-y-4">
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                        {draftPages.map((page, idx) => (
                          <div key={page.id} className="border border-[#E5E0D5] rounded-xl p-3 bg-[#FAF8F4] space-y-2.5">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-bold text-[#18221E] font-mono-num">صفحة {idx + 1}</span>
                              <span className="text-[#52605A] truncate max-w-[120px]">{page.file.name}</span>
                            </div>

                            <div className="h-44 rounded-lg border border-[#E5E0D5] bg-white overflow-hidden flex items-center justify-center">
                              {page.isPdf ? (
                                <div className="text-center p-3 text-xs text-[#52605A]">
                                  <FileText className="w-8 h-8 mx-auto mb-1 text-[#0F6B4E]" />
                                  <span>ملف PDF جاهز للإرسال</span>
                                </div>
                              ) : (
                                <img
                                  src={page.previewUrl}
                                  alt={page.file.name}
                                  style={{ transform: `rotate(${page.rotation}deg)` }}
                                  className="max-h-full max-w-full object-contain transition-transform"
                                />
                              )}
                            </div>

                            <div className="flex items-center justify-between gap-1">
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={idx === 0}
                                  onClick={() => handleMoveDraft(idx, -1)}
                                  className="p-1.5 rounded bg-white border border-[#E5E0D5] disabled:opacity-40"
                                  title="تقديم"
                                >
                                  <ArrowUp className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={idx === draftPages.length - 1}
                                  onClick={() => handleMoveDraft(idx, 1)}
                                  className="p-1.5 rounded bg-white border border-[#E5E0D5] disabled:opacity-40"
                                  title="تأخير"
                                >
                                  <ArrowDown className="w-3.5 h-3.5" />
                                </button>
                              </div>
                              <div className="flex items-center gap-1">
                                {!page.isPdf && (
                                  <button
                                    type="button"
                                    onClick={() => handleRotateDraft(page.id)}
                                    className="p-1.5 rounded bg-white border border-[#E5E0D5] hover:border-[#0F6B4E]"
                                    title="تدوير 90 درجة"
                                  >
                                    <RotateCw className="w-3.5 h-3.5 text-[#0F6B4E]" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleRemoveDraft(page.id)}
                                  className="p-1.5 rounded bg-white border border-[#E5E0D5] hover:border-red-400 text-red-600"
                                  title="حذف وإعادة اختيار"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>

                      <div className="pt-2 flex justify-end">
                        <button
                          type="button"
                          onClick={() => setConfirmModalOpen(true)}
                          className="px-6 py-3 rounded-xl bg-[#0F6B4E] hover:bg-[#0B553E] text-white text-sm font-bold inline-flex items-center gap-2"
                        >
                          <Send className="w-4 h-4" />
                          <span>إرسال الإجابة للمعلم</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </main>

      {/* Submit Confirmation Modal */}
      {confirmModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 p-4 flex items-center justify-center">
          <div className="bg-white border border-[#E5E0D5] rounded-2xl max-w-md w-full p-6 space-y-4">
            <h3 className="text-lg font-bold text-[#18221E]">تأكيد إرسال الإجابة للمعلم</h3>
            <p className="text-sm text-[#52605A] leading-relaxed">
              أنت على وشك إرسال <strong className="text-[#18221E]">{draftPages.length}</strong> صفحة/ملف لاختبار{' '}
              <strong className="text-[#18221E]">{selectedExam?.title}</strong>. لن تتمكن من تعديل الإجابة بعد الإرسال إلا بموافقة المعلم.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setConfirmModalOpen(false)}
                className="px-4 py-2 rounded-lg border border-[#E5E0D5] text-xs font-semibold"
              >
                مراجعة الأوراق
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handleConfirmSubmit}
                className="px-5 py-2 rounded-lg bg-[#0F6B4E] hover:bg-[#0B553E] text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <ArrowRight className="w-3.5 h-3.5" />
                <span>{submitting ? 'جارٍ الرفع...' : 'تأكيد الإرسال النهائي'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
