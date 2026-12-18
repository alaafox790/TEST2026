import { useEffect, useState } from 'react';
import { apiRequest } from '../../lib/api.ts';
import type { DashboardStats } from '../../types.ts';

interface ActivityLogRow {
  id: number;
  actor_type: string;
  actor_id: string;
  action: string;
  details: string;
  created_at: string;
}

export function TeacherStatsView() {
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [logs, setLogs] = useState<ActivityLogRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      apiRequest<DashboardStats>('/api/teacher/stats', { authMode: 'teacher' }),
      apiRequest<{ logs: ActivityLogRow[] }>('/api/teacher/activity-logs', { authMode: 'teacher' }),
    ])
      .then(([s, l]) => {
        setStats(s);
        setLogs(l.logs);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'تعذر تحميل الإحصائيات'))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-3">
          {Array.from({ length: 7 }).map((_, i) => (
            <div key={i} className="h-24 bg-white border border-[#E5E0D5] rounded-xl animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (error || !stats) {
    return (
      <div className="bg-white border border-[#E5E0D5] rounded-xl p-6 text-sm text-[#B45309]">
        {error || 'تعذر قراءة الإحصائيات.'}
      </div>
    );
  }

  const kpis = [
    { label: 'إجمالي الاختبارات', value: stats.totalExams, accent: 'text-[#18221E]' },
    { label: 'إجمالي الطلاب', value: stats.totalStudents, accent: 'text-[#18221E]' },
    { label: 'إجابات مستلمة', value: stats.receivedCount, accent: 'text-[#0369A1]' },
    { label: 'لم تُرفع بعد', value: stats.notUploadedCount, accent: 'text-[#52605A]' },
    { label: 'قيد التصحيح', value: stats.gradingCount, accent: 'text-[#B45309]' },
    { label: 'تم تصحيحها', value: stats.gradedCount, accent: 'text-[#0F6B4E]' },
    { label: 'متوسط الدرجات', value: `${stats.averagePercent}%`, accent: 'text-[#0F6B4E]' },
  ];

  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-xl font-bold text-[#18221E]">ملخص الأداء والإحصائيات</h2>
        <p className="text-sm text-[#52605A] mt-1">
          متابعة مباشرة لحالة الاختبارات واستلام الأوراق ومعدلات الدرجات عبر جميع الفصول.
        </p>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-3">
        {kpis.map((item) => (
          <div key={item.label} className="bg-white border border-[#E5E0D5] rounded-xl p-4">
            <div className="text-xs text-[#52605A] font-medium mb-2">{item.label}</div>
            <div className={`text-2xl font-bold font-mono-num tabular-nums ${item.accent}`}>{item.value}</div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-[#E5E0D5] rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E5E0D5] bg-[#F3EFE6]/60">
            <h3 className="text-base font-bold text-[#18221E]">إحصائيات كل اختبار</h3>
          </div>
          {stats.examBreakdown.length === 0 ? (
            <div className="p-8 text-center text-sm text-[#52605A]">لا توجد اختبارات مسجلة بعد.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-right text-sm">
                <thead>
                  <tr className="border-b border-[#E5E0D5] text-xs text-[#52605A]">
                    <th className="py-3 px-4 font-semibold">الاختبار</th>
                    <th className="py-3 px-4 font-semibold">الفصل</th>
                    <th className="py-3 px-4 font-semibold">المستلم</th>
                    <th className="py-3 px-4 font-semibold">المصحح</th>
                    <th className="py-3 px-4 font-semibold">المتوسط</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E0D5]">
                  {stats.examBreakdown.map((ex) => (
                    <tr key={ex.id} className="hover:bg-[#FAF8F4]">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-[#18221E]">{ex.title}</div>
                        <div className="text-xs text-[#52605A]">{ex.subject}</div>
                      </td>
                      <td className="py-3 px-4 text-xs text-[#52605A]">{ex.class_name}</td>
                      <td className="py-3 px-4 font-mono-num tabular-nums text-xs">
                        {ex.received_count} / {ex.total_codes}
                      </td>
                      <td className="py-3 px-4 font-mono-num tabular-nums text-xs text-[#0F6B4E]">
                        {ex.graded_count}
                      </td>
                      <td className="py-3 px-4 font-mono-num tabular-nums text-xs font-semibold">
                        {ex.avg_score !== null ? `${ex.avg_score} / ${ex.total_score}` : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="bg-white border border-[#E5E0D5] rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E5E0D5] bg-[#F3EFE6]/60">
            <h3 className="text-base font-bold text-[#18221E]">إحصائيات الفصول الدراسية</h3>
          </div>
          {stats.classBreakdown.length === 0 ? (
            <div className="p-8 text-center text-sm text-[#52605A]">لا توجد فصول دراسية بعد.</div>
          ) : (
            <div className="divide-y divide-[#E5E0D5]">
              {stats.classBreakdown.map((cls) => {
                const pct = cls.avg_percent ?? 0;
                return (
                  <div key={cls.id} className="p-4">
                    <div className="flex items-center justify-between mb-2">
                      <div>
                        <span className="font-semibold text-sm text-[#18221E]">{cls.name}</span>
                        <span className="text-xs text-[#52605A] mx-2">·</span>
                        <span className="text-xs text-[#52605A]">{cls.students_count} طالب</span>
                      </div>
                      <span className="text-xs font-mono-num font-bold text-[#0F6B4E]">
                        {cls.avg_percent !== null ? `${pct}% متوسط` : 'لا توجد نتائج'}
                      </span>
                    </div>
                    <div className="w-full h-2 bg-[#F3EFE6] rounded-full overflow-hidden">
                      <div
                        className="h-full bg-[#0F6B4E] rounded-full transition-all"
                        style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <div className="bg-white border border-[#E5E0D5] rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E5E0D5] bg-[#F3EFE6]/60">
          <h3 className="text-base font-bold text-[#18221E]">سجل عمليات الرفع والتصحيح</h3>
        </div>
        <div className="divide-y divide-[#E5E0D5] max-h-72 overflow-y-auto">
          {logs.map((log) => (
            <div key={log.id} className="px-5 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-[#18221E]">{log.action}</span>
                <span className="text-[#52605A]">·</span>
                <span className="text-[#52605A]">{log.details}</span>
              </div>
              <span className="font-mono-num text-[#52605A]">
                {new Date(log.created_at.replace(' ', 'T') + (log.created_at.includes('T') ? '' : 'Z')).toLocaleString('ar-SA')}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
