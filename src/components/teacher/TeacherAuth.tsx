import { useEffect, useState } from 'react';
import { ArrowRight, Eye, EyeOff, KeyRound, Lock, ShieldCheck } from 'lucide-react';
import { apiRequest, setTeacherToken } from '../../lib/api.ts';
import type { TeacherProfile } from '../../types.ts';

export function TeacherAuth({
  platformName,
  sessionExpired = false,
  onAuthenticated,
  onBack,
}: {
  platformName: string;
  sessionExpired?: boolean;
  onAuthenticated: (teacher: TeacherProfile) => void;
  onBack: () => void;
}) {
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [code, setCode] = useState('');
  const [showCode, setShowCode] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(
    sessionExpired ? 'انتهت صلاحية الجلسة، يُرجى إعادة إدخال كود المعلم للمتابعة.' : null
  );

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

  // Automatically unlock as soon as the teacher enters the valid access code
  useEffect(() => {
    if (loadingStatus || needsSetup || submitting) return;
    const trimmed = code.trim();
    if (trimmed.length < 4) return;

    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const res = await apiRequest<{ token: string; teacher: TeacherProfile }>('/api/teacher/login', {
          method: 'POST',
          body: JSON.stringify({ code: trimmed }),
        });
        if (!cancelled) {
          setTeacherToken(res.token);
          onAuthenticated(res.teacher);
        }
      } catch {
        // Keep silent while typing; errors are shown on explicit form submit
      }
    }, 220);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [code, loadingStatus, needsSetup, submitting, onAuthenticated]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const endpoint = needsSetup ? '/api/teacher/setup' : '/api/teacher/login';
      const res = await apiRequest<{ token: string; teacher: TeacherProfile }>(endpoint, {
        method: 'POST',
        body: JSON.stringify({ code: code.trim() }),
      });
      setTeacherToken(res.token);
      onAuthenticated(res.teacher);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر التحقق من كود المعلم.');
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
                {needsSetup ? 'تعيين كود دخول المعلم' : 'دخول المعلم'}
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
                  أدخل كود المعلم الخاص بك لتفعيله لأول مرة وحماية لوحة التحكم.
                </div>
              )}

              <div>
                <label htmlFor="teacher-access-code" className="block text-xs font-semibold text-[#18221E] mb-1.5">
                  كود دخول المعلم
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-[#52605A] absolute right-3.5 top-3" />
                  <input
                    id="teacher-access-code"
                    type={showCode ? 'text' : 'password'}
                    required
                    autoFocus
                    dir="ltr"
                    inputMode="numeric"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    autoComplete={needsSetup ? 'new-password' : 'current-password'}
                    value={code}
                    onChange={(e) => {
                      setError(null);
                      setCode(e.target.value);
                    }}
                    placeholder="أدخل كود المعلم"
                    className="w-full pr-10 pl-10 py-3 rounded-lg border border-[#E5E0D5] bg-[#FAF8F4] text-base font-mono-num text-center tracking-widest focus:outline-none focus:border-[#0F6B4E]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCode((v) => !v)}
                    aria-label={showCode ? 'إخفاء الكود' : 'إظهار الكود'}
                    className="absolute left-3 top-3 text-[#52605A] hover:text-[#18221E]"
                  >
                    {showCode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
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
                    ? 'حفظ الكود والدخول للوحة التحكم'
                    : 'دخول إلى لوحة تحكم المعلم'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
