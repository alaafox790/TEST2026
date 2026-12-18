import { useEffect, useMemo, useState } from 'react';
import { PenTool, RotateCcw, Search } from 'lucide-react';
import { apiRequest } from '../../lib/api.ts';
import type { SubmissionStatus, SubmissionSummary } from '../../types.ts';
import { StatusLabel } from '../StatusLabel.tsx';

const STATUS_FILTERS: { id: 'all' | SubmissionStatus; label: string }[] = [
  { id: 'all', label: 'الكل' },
  { id: 'not_started', label: 'لم يبدأ' },
  { id: 'started', label: 'بدأ الاختبار' },
  { id: 'submitted', label: 'تم رفع الإجابة' },
  { id: 'grading', label: 'قيد التصحيح' },
  { id: 'graded', label: 'تم التصحيح وإرسال النتيجة' },
];

export function SubmissionsTracker({
  onOpenGrading,
}: {
  onOpenGrading: (submissionId: number) => void;
}) {
  const [submissions, setSubmissions] = useState<SubmissionSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | SubmissionStatus>('all');
  const [error, setError] = useState<string | null>(null);

  const loadSubmissions = async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ submissions: SubmissionSummary[] }>('/api/teacher/submissions', {
        authMode: 'teacher',
      });
      setSubmissions(res.submissions);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل الإجابات.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadSubmissions();
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return submissions.filter((s) => {
      if (statusFilter !== 'all' && s.status !== statusFilter) return false;
      if (!q) return true;
      return (
        s.student_name.toLowerCase().includes(q) ||
        s.code.toLowerCase().includes(q) ||
        s.class_name.toLowerCase().includes(q) ||
        s.exam_title.toLowerCase().includes(q)
      );
    });
  }, [submissions, search, statusFilter]);

  const handleToggleResubmit = async (sub: SubmissionSummary) => {
    await apiRequest(`/api/teacher/submissions/${sub.id}/resubmit`, {
      method: 'PATCH',
      authMode: 'teacher',
      body: JSON.stringify({ allowResubmit: sub.allow_resubmit !== 1 }),
    });
    await loadSubmissions();
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-[#18221E]">متابعة الإجابات والتصحيح</h2>
        <p className="text-sm text-[#52605A] mt-1">
          راقب حالة كل طالب، ابحث بالاسم أو الكود أو الفصل، وافتح أوراق الإجابات للتصحيح الإلكتروني.
        </p>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">{error}</div>
      )}

      <div className="bg-white border border-[#E5E0D5] rounded-xl overflow-hidden">
        <div className="p-4 border-b border-[#E5E0D5] bg-[#F3EFE6]/60 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[240px] max-w-md">
              <Search className="w-4 h-4 text-[#52605A] absolute right-3 top-2.5" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="بحث باسم الطالب أو الكود أو الفصل..."
                className="w-full pr-9 pl-3 py-2 rounded-lg border border-[#E5E0D5] bg-white text-xs"
              />
            </div>
            <button
              type="button"
              onClick={loadSubmissions}
              className="px-3 py-2 rounded-lg border border-[#E5E0D5] bg-white hover:border-[#0F6B4E] text-xs font-semibold"
            >
              تحديث القائمة
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1 p-1 bg-[#FAF8F4] border border-[#E5E0D5] rounded-lg">
            {STATUS_FILTERS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  statusFilter === tab.id
                    ? 'bg-[#0F6B4E] text-white'
                    : 'text-[#52605A] hover:text-[#18221E]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="p-10 text-center text-sm text-[#52605A]">جارٍ تحميل جدول الإجابات...</div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#52605A]">لا توجد سجلات مطابقة.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-sm">
              <thead>
                <tr className="border-b border-[#E5E0D5] text-xs text-[#52605A]">
                  <th className="py-3 px-4 font-semibold">اسم الطالب</th>
                  <th className="py-3 px-4 font-semibold">الكود</th>
                  <th className="py-3 px-4 font-semibold">الفصل</th>
                  <th className="py-3 px-4 font-semibold">الاختبار</th>
                  <th className="py-3 px-4 font-semibold">الحالة</th>
                  <th className="py-3 px-4 font-semibold">تاريخ الرفع</th>
                  <th className="py-3 px-4 font-semibold">الدرجة</th>
                  <th className="py-3 px-4 font-semibold">الإجراء</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E0D5]">
                {filtered.map((sub) => {
                  const finalScore = sub.manual_final_score ?? sub.total_awarded_score;
                  const canGrade = sub.pages_count > 0 || sub.status === 'submitted' || sub.status === 'grading' || sub.status === 'graded';
                  return (
                    <tr key={sub.id} className="hover:bg-[#FAF8F4]">
                      <td className="py-3 px-4 font-semibold text-[#18221E]">{sub.student_name}</td>
                      <td className="py-3 px-4 font-mono-num text-xs font-bold text-[#0F6B4E]">{sub.code}</td>
                      <td className="py-3 px-4 text-xs text-[#52605A]">{sub.class_name}</td>
                      <td className="py-3 px-4 text-xs text-[#18221E]">{sub.exam_title}</td>
                      <td className="py-3 px-4">
                        <StatusLabel status={sub.status} />
                      </td>
                      <td className="py-3 px-4 font-mono-num text-xs text-[#52605A] whitespace-nowrap">
                        {sub.submitted_at
                          ? new Date(sub.submitted_at).toLocaleString('ar-SA', {
                              dateStyle: 'short',
                              timeStyle: 'short',
                            })
                          : '—'}
                      </td>
                      <td className="py-3 px-4 font-mono-num text-xs font-bold whitespace-nowrap">
                        {sub.status === 'graded' && finalScore !== null ? (
                          <span className="text-[#0F6B4E]">
                            {finalScore} / {sub.total_score}
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={!canGrade}
                            onClick={() => onOpenGrading(sub.id)}
                            className="px-3 py-1.5 rounded-lg bg-[#0F6B4E] hover:bg-[#0B553E] text-white text-xs font-semibold disabled:opacity-40 inline-flex items-center gap-1.5 whitespace-nowrap"
                          >
                            <PenTool className="w-3.5 h-3.5" />
                            <span>{sub.status === 'graded' ? 'مراجعة التصحيح' : 'تصحيح الإجابة'}</span>
                          </button>

                          {(sub.status === 'submitted' || sub.status === 'grading' || sub.status === 'graded') && (
                            <button
                              type="button"
                              onClick={() => handleToggleResubmit(sub)}
                              title="السماح للطالب بإعادة رفع الإجابة"
                              className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap ${
                                sub.allow_resubmit === 1
                                  ? 'border-[#B45309] bg-amber-50 text-[#B45309]'
                                  : 'border-[#E5E0D5] bg-white text-[#52605A] hover:border-[#18221E]'
                              }`}
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>{sub.allow_resubmit === 1 ? 'إعادة الرفع مفعّلة' : 'إذن إعادة رفع'}</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
