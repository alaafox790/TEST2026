import { useEffect, useState } from 'react';
import { ArrowRight, Eye, EyeOff, KeyRound, Lock, ShieldCheck, User } from 'lucide-react';
import { apiRequest, setTeacherToken } from '../../lib/api.ts';
import type { TeacherProfile } from '../../types.ts';

export function TeacherAuth({
  platformName,
  onAuthenticated,
  onBack,
}: {
  platformName: string;
  onAuthenticated: (teacher: TeacherProfile) => void;
  onBack: () => void;
}) {
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [fullName, setFullName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiRequest<{ needsSetup: boolean }>('/api/teacher/auth-status')
      .then((res) => {
        setNeedsSetup(res.needsSetup);
      })
      .catch((err) => {
        setNeedsSetup(false);
        setError(err instanceof Error ? err.message : 'تعذر الاتصال بخادم المنصة.');
      })
      .finally(() => setLoadingStatus(false));
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (needsSetup) {
        const res = await apiRequest<{ token: string; teacher: TeacherProfile }>('/api/teacher/setup', {
          method: 'POST',
          body: JSON.stringify({ username, password, fullName }),
        });
        setTeacherToken(res.token);
        onAuthenticated(res.teacher);
      } else {
        const res = await apiRequest<{ token: string; teacher: TeacherProfile }>('/api/teacher/login', {
          method: 'POST',
          body: JSON.stringify({ username, password }),
        });
        setTeacherToken(res.token);
        onAuthenticated(res.teacher);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تسجيل الدخول.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAF8F4] flex flex-col justify-center items-center p-6">
      <div className="max-w-md w-full">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-sm font-medium text-[#52605A] hover:text-[#18221E] mb-6 transition-colors"
        >
          <ArrowRight className="w-4 h-4" />
          <span>العودة إلى بوابة المنصة</span>
        </button>

        <div className="bg-white border border-[#E5E0D5] rounded-2xl p-8">
          <div className="flex items-center gap-3 mb-6 pb-5 border-b border-[#E5E0D5]">
            <div className="w-11 h-11 rounded-xl bg-[#0F6B4E]/10 text-[#0F6B4E] flex items-center justify-center shrink-0">
              {needsSetup ? <ShieldCheck className="w-5 h-5" /> : <Lock className="w-5 h-5" />}
            </div>
            <div>
              <h1 className="text-xl font-bold text-[#18221E]">
                {needsSetup ? 'إعداد حساب المعلم الأولي' : 'تسجيل دخول المعلم'}
              </h1>
              <p className="text-xs text-[#52605A] mt-0.5">{platformName}</p>
            </div>
          </div>

          {loadingStatus ? (
            <div className="py-10 text-center text-sm text-[#52605A]">جارٍ التحقق من حالة الحساب...</div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {needsSetup && (
                <div className="p-3.5 rounded-xl bg-[#F3EFE6] border border-[#E5E0D5] text-xs text-[#18221E] leading-relaxed">
                  مرحبًا بك! لم يتم تعيين بيانات دخول المعلم بعد. أنشئ اسم المستخدم وكلمة المرور الآن لحماية لوحة التحكم.
                </div>
              )}

              {needsSetup && (
                <div>
                  <label className="block text-xs font-semibold text-[#18221E] mb-1.5">الاسم الكامل للمعلم</label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="مثال: أ. سارة المنصور"
                    className="w-full px-3.5 py-2.5 rounded-lg border border-[#E5E0D5] bg-[#FAF8F4] text-sm focus:outline-none focus:border-[#0F6B4E]"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-[#18221E] mb-1.5">اسم المستخدم</label>
                <div className="relative">
                  <User className="w-4 h-4 text-[#52605A] absolute right-3.5 top-3" />
                  <input
                    type="text"
                    required
                    dir="ltr"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    autoComplete="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="أدخل اسم المستخدم"
                    className="w-full pr-10 pl-3.5 py-2.5 rounded-lg border border-[#E5E0D5] bg-[#FAF8F4] text-sm text-right focus:outline-none focus:border-[#0F6B4E]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#18221E] mb-1.5">كلمة المرور</label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-[#52605A] absolute right-3.5 top-3" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    dir="ltr"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    autoComplete={needsSetup ? 'new-password' : 'current-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={needsSetup ? '4 أحرف على الأقل' : 'أدخل كلمة المرور'}
                    className="w-full pr-10 pl-10 py-2.5 rounded-lg border border-[#E5E0D5] bg-[#FAF8F4] text-sm text-right focus:outline-none focus:border-[#0F6B4E]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                    className="absolute left-3 top-2.5 text-[#52605A] hover:text-[#18221E]"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {error && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs font-medium text-red-700">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 bg-[#0F6B4E] hover:bg-[#0B553E] text-white text-sm font-semibold rounded-lg transition-colors disabled:opacity-60"
              >
                {submitting
                  ? 'جارٍ التحقق...'
                  : needsSetup
                    ? 'حفظ بيانات المعلم والدخول للوحة التحكم'
                    : 'دخول إلى لوحة تحكم المعلم'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
