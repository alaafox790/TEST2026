import { useEffect, useState } from 'react';
import { Cloud, Copy, Database, Download, Save } from 'lucide-react';
import { apiRequest } from '../../lib/api.ts';
import { auth, signInTeacherGoogle, signOutTeacherGoogle, syncTeacherBackupSnapshot } from '../../lib/firebase.ts';
import type { DashboardStats, PlatformSettings } from '../../types.ts';

export function TeacherSettingsView({
  settings,
  onSettingsUpdated,
}: {
  settings: PlatformSettings;
  onSettingsUpdated: (next: PlatformSettings) => void;
}) {
  const [platformName, setPlatformName] = useState(settings.platformName);
  const [schoolName, setSchoolName] = useState(settings.schoolName);
  const [teacherDisplayName, setTeacherDisplayName] = useState(settings.teacherDisplayName);
  const [newPassword, setNewPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Supabase SQL & Guide viewer
  const [sqlContent, setSqlContent] = useState('');
  const [guideContent, setGuideContent] = useState('');
  const [showSql, setShowSql] = useState(false);

  // Firebase Cloud Backup state
  const [googleEmail, setGoogleEmail] = useState<string | null>(auth.currentUser?.email ?? null);
  const [syncingCloud, setSyncingCloud] = useState(false);

  useEffect(() => {
    apiRequest<{ sql: string; guide: string }>('/api/teacher/export-supabase-sql', { authMode: 'teacher' })
      .then((res) => {
        setSqlContent(res.sql);
        setGuideContent(res.guide);
      })
      .catch(() => {});
  }, []);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    setError(null);
    try {
      const updated = await apiRequest<PlatformSettings>('/api/teacher/settings', {
        method: 'PUT',
        authMode: 'teacher',
        body: JSON.stringify({
          platformName,
          schoolName,
          teacherDisplayName,
          newPassword: newPassword.trim() || undefined,
        }),
      });
      onSettingsUpdated(updated);
      setNewPassword('');
      setMessage('تم حفظ إعدادات المنصة وتحديث اسمها بنجاح.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ الإعدادات.');
    } finally {
      setSaving(false);
    }
  };

  const handleCloudSync = async () => {
    setSyncingCloud(true);
    setError(null);
    setMessage(null);
    try {
      if (!auth.currentUser) {
        const cred = await signInTeacherGoogle();
        setGoogleEmail(cred.user.email);
      }
      const stats = await apiRequest<DashboardStats>('/api/teacher/stats', { authMode: 'teacher' });
      await syncTeacherBackupSnapshot({
        platformName,
        examsCount: stats.totalExams,
        studentsCount: stats.totalStudents,
        gradedCount: stats.gradedCount,
      });
      setMessage('تم حفظ نسخة احتياطية من ملخص المنصة في السحابة بنجاح.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر المزامنة السحابية.');
    } finally {
      setSyncingCloud(false);
    }
  };

  const handleDownloadSql = () => {
    const blob = new Blob([sqlContent], { type: 'text/sql;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'supabase_schema.sql';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h2 className="text-xl font-bold text-[#18221E]">إعدادات المنصة وقاعدة البيانات</h2>
        <p className="text-sm text-[#52605A] mt-1">
          عدّل اسم المنصة الظاهر للطلاب والمعلمين، أو استعرض ملف SQL الخاص بـ Supabase ودليل النشر.
        </p>
      </div>

      {message && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-[#0F6B4E]">
          {message}
        </div>
      )}
      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-700">
          {error}
        </div>
      )}

      <form onSubmit={handleSaveSettings} className="bg-white border border-[#E5E0D5] rounded-xl p-6 space-y-4">
        <h3 className="text-base font-bold text-[#18221E] pb-3 border-b border-[#E5E0D5]">هوية المنصة وبيانات المعلم</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-[#18221E] mb-1.5">اسم المنصة (قابل للتعديل)</label>
            <input
              type="text"
              required
              value={platformName}
              onChange={(e) => setPlatformName(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg border border-[#E5E0D5] bg-[#FAF8F4] text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#18221E] mb-1.5">اسم المدرسة / المؤسسة</label>
            <input
              type="text"
              value={schoolName}
              onChange={(e) => setSchoolName(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg border border-[#E5E0D5] bg-[#FAF8F4] text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#18221E] mb-1.5">الاسم الظاهر للمعلم</label>
            <input
              type="text"
              value={teacherDisplayName}
              onChange={(e) => setTeacherDisplayName(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg border border-[#E5E0D5] bg-[#FAF8F4] text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#18221E] mb-1.5">تغيير كود دخول المعلم (اختياري)</label>
            <input
              type="password"
              dir="ltr"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="اتركه فارغًا للإبقاء على الكود الحالي"
              className="w-full px-3.5 py-2.5 rounded-lg border border-[#E5E0D5] bg-[#FAF8F4] text-sm text-right"
            />
          </div>
        </div>
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2.5 bg-[#0F6B4E] hover:bg-[#0B553E] text-white text-sm font-semibold rounded-lg inline-flex items-center gap-2"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? 'جارٍ الحفظ...' : 'حفظ الإعدادات'}</span>
          </button>
        </div>
      </form>

      {/* Cloud Snapshot Backup */}
      <div className="bg-white border border-[#E5E0D5] rounded-xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="text-base font-bold text-[#18221E] flex items-center gap-2">
            <Cloud className="w-4 h-4 text-[#0F6B4E]" />
            <span>النسخ الاحتياطي السحابي</span>
          </h3>
          <p className="text-xs text-[#52605A] mt-1">
            {googleEmail
              ? `متصل بالحساب: ${googleEmail}`
              : 'اربط حساب جوجل لحفظ لقطة إحصائية من إعدادات المنصة والاختبارات في السحابة.'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={syncingCloud}
            onClick={handleCloudSync}
            className="px-4 py-2 rounded-lg bg-[#0F6B4E] hover:bg-[#0B553E] text-white text-xs font-semibold"
          >
            {syncingCloud ? 'جارٍ المزامنة...' : 'مزامنة سحابية الآن'}
          </button>
          {googleEmail && (
            <button
              type="button"
              onClick={async () => {
                await signOutTeacherGoogle();
                setGoogleEmail(null);
              }}
              className="px-3 py-2 rounded-lg border border-[#E5E0D5] text-xs font-semibold"
            >
              فصل الحساب
            </button>
          )}
        </div>
      </div>

      {/* Supabase SQL & Deployment Export */}
      <div className="bg-white border border-[#E5E0D5] rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-[#18221E] flex items-center gap-2">
              <Database className="w-4 h-4 text-[#0F6B4E]" />
              <span>ملف قاعدة بيانات Supabase (SQL + RLS) ودليل النشر</span>
            </h3>
            <p className="text-xs text-[#52605A] mt-1">
              يحتوي على جميع الجداول والعلاقات وسياسات الحماية RLS وحاويات Storage الجاهزة للتنفيذ في Supabase.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowSql((v) => !v)}
              className="px-3.5 py-2 rounded-lg border border-[#E5E0D5] hover:border-[#0F6B4E] text-xs font-semibold"
            >
              {showSql ? 'إخفاء الكود' : 'عرض SQL والدليل'}
            </button>
            <button
              type="button"
              onClick={handleDownloadSql}
              className="px-3.5 py-2 rounded-lg bg-[#0F6B4E] text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              <span>تحميل supabase_schema.sql</span>
            </button>
          </div>
        </div>

        {showSql && (
          <div className="space-y-4 pt-3 border-t border-[#E5E0D5]">
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-[#18221E]">supabase_schema.sql</span>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(sqlContent);
                    setMessage('تم نسخ كود SQL إلى الحافظة.');
                  }}
                  className="text-xs text-[#0F6B4E] inline-flex items-center gap-1"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>نسخ</span>
                </button>
              </div>
              <pre
                dir="ltr"
                className="p-4 rounded-lg bg-[#18221E] text-[#FAF8F4] text-xs overflow-x-auto max-h-80 font-mono-num"
              >
                {sqlContent}
              </pre>
            </div>
            {guideContent && (
              <div className="p-4 rounded-lg bg-[#FAF8F4] border border-[#E5E0D5] text-xs whitespace-pre-wrap leading-relaxed">
                {guideContent}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
