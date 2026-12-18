import { useEffect, useState } from 'react';
import { BookOpen, Camera, KeyRound, Lock, MessageCircle, PenTool } from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { StudentPortal, type StudentIdentity } from './components/student/StudentPortal.tsx';
import { TeacherAuth } from './components/teacher/TeacherAuth.tsx';
import { TeacherDashboard } from './components/teacher/TeacherDashboard.tsx';
import { apiRequest, setOnTeacherAuthExpired, setStudentToken } from './lib/api.ts';
import type {
  PlatformSettings,
  StudentExamView,
  StudentNotification,
  TeacherProfile,
} from './types.ts';

type AppRoute = 'landing' | 'teacher-auth' | 'teacher-dashboard' | 'student-portal';

interface StudentSessionState {
  student: StudentIdentity;
  exams: StudentExamView[];
  notifications: StudentNotification[];
  activeExamId: number;
}

export default function App() {
  const [route, setRoute] = useState<AppRoute>('landing');
  const [settings, setSettings] = useState<PlatformSettings>({
    platformName: 'منصة ورقة وقلم للاختبارات',
    schoolName: 'المدرسة الثانوية النموذجية',
    teacherDisplayName: 'أ. سارة المنصور',
  });
  const [teacher, setTeacher] = useState<TeacherProfile | null>(null);
  const [teacherSessionExpired, setTeacherSessionExpired] = useState(false);
  const [studentSession, setStudentSession] = useState<StudentSessionState | null>(null);

  // Student Code Form
  const [accessCode, setAccessCode] = useState('');
  const [enteringCode, setEnteringCode] = useState(false);
  const [codeError, setCodeError] = useState<string | null>(null);

  useEffect(() => {
    setOnTeacherAuthExpired(() => {
      setTeacher(null);
      setTeacherSessionExpired(true);
      setRoute('teacher-auth');
    });
    return () => setOnTeacherAuthExpired(null);
  }, []);

  useEffect(() => {
    apiRequest<PlatformSettings>('/api/public/settings')
      .then((res) => {
        setSettings(res);
        document.title = res.platformName;
      })
      .catch(() => {});
  }, []);

  const handleSettingsUpdated = (next: PlatformSettings) => {
    setSettings(next);
    document.title = next.platformName;
  };

  const handleStudentLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setCodeError(null);
    setEnteringCode(true);
    try {
      const res = await apiRequest<{
        token: string;
        activeExamId: number;
        student: StudentIdentity;
        exams: StudentExamView[];
        notifications: StudentNotification[];
      }>('/api/student/login', {
        method: 'POST',
        body: JSON.stringify({ code: accessCode.trim() }),
      });
      setStudentToken(res.token);
      setStudentSession({
        student: res.student,
        exams: res.exams,
        notifications: res.notifications,
        activeExamId: res.activeExamId,
      });
      setRoute('student-portal');
    } catch (err) {
      setCodeError(err instanceof Error ? err.message : 'كود الدخول غير صالح.');
    } finally {
      setEnteringCode(false);
    }
  };

  return (
    <ErrorBoundary>
      {route === 'teacher-auth' && (
        <TeacherAuth
          platformName={settings.platformName}
          sessionExpired={teacherSessionExpired}
          onAuthenticated={(profile) => {
            setTeacherSessionExpired(false);
            setTeacher(profile);
            setRoute('teacher-dashboard');
          }}
          onBack={() => {
            setTeacherSessionExpired(false);
            setRoute('landing');
          }}
        />
      )}

      {route === 'teacher-dashboard' && teacher && (
        <TeacherDashboard
          teacher={teacher}
          settings={settings}
          onSettingsUpdated={handleSettingsUpdated}
          onLogout={() => {
            setTeacher(null);
            setRoute('landing');
          }}
        />
      )}

      {route === 'student-portal' && studentSession && (
        <StudentPortal
          settings={settings}
          initialStudent={studentSession.student}
          initialExams={studentSession.exams}
          initialNotifications={studentSession.notifications}
          initialActiveExamId={studentSession.activeExamId}
          onLogout={() => {
            setStudentSession(null);
            setAccessCode('');
            setRoute('landing');
          }}
        />
      )}

      {route === 'landing' && (
        <div className="min-h-screen bg-[#FAF8F4] flex flex-col">
          {/* 3-Zone Top Bar Contract */}
          <header className="bg-white border-b border-[#E5E0D5] px-6 py-4 flex items-center justify-between gap-8">
            <a
              href="#top"
              className="font-display text-lg font-bold text-[#18221E] whitespace-nowrap shrink-0"
            >
              {settings.platformName}
            </a>

            <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#52605A]">
              <a href="#student-entry" className="hover:text-[#18221E] transition-colors whitespace-nowrap shrink-0">
                دخول الطالب
              </a>
              <a href="#how-it-works" className="hover:text-[#18221E] transition-colors whitespace-nowrap shrink-0">
                آلية العمل
              </a>
            </nav>

            <div className="shrink-0">
              <button
                type="button"
                onClick={() => setRoute('teacher-auth')}
                className="px-4 py-2 bg-[#0F6B4E] hover:bg-[#0B553E] text-white text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>دخول المعلم</span>
              </button>
            </div>
          </header>

          {/* Hero Split Section */}
          <main id="top" className="flex-1">
            <section id="student-entry" className="max-w-[1200px] mx-auto px-6 py-12 lg:py-16">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
                {/* Student Code Login & Hero Copy */}
                <div className="lg:col-span-6 flex flex-col justify-between gap-6">
                  <div className="space-y-4">
                    <div className="text-xs font-semibold text-[#0F6B4E]">
                      {settings.schoolName} · {settings.teacherDisplayName}
                    </div>
                    <h1 className="text-3xl sm:text-4xl font-bold text-[#18221E] leading-tight">
                      اختبارات مصورة وإجابات ورقية بتصحيح إلكتروني دقيق
                    </h1>
                    <p className="text-base text-[#52605A] leading-relaxed max-w-xl">
                      أدخل كود الاختبار الخاص بك لعرض أوراق الأسئلة، ثم حل الاختبار على ورقة خارجية وصوّر إجابتك وارفعها لتستلم تصحيح المعلم ودرجتك مباشرة.
                    </p>
                  </div>

                  {/* Student Access Card */}
                  <div className="bg-white border border-[#E5E0D5] rounded-2xl p-6 space-y-4">
                    <form onSubmit={handleStudentLogin} className="space-y-3">
                      <label htmlFor="student-code-input" className="block text-sm font-bold text-[#18221E]">
                        بوابة الطالب — أدخل كود الاختبار
                      </label>
                      <div className="flex flex-col sm:flex-row gap-2.5">
                        <div className="relative flex-1">
                          <KeyRound className="w-4 h-4 text-[#52605A] absolute right-3.5 top-3.5" />
                          <input
                            id="student-code-input"
                            type="text"
                            inputMode="numeric"
                            maxLength={5}
                            required
                            dir="ltr"
                            value={accessCode}
                            onChange={(e) => setAccessCode(e.target.value.replace(/\D/g, '').slice(0, 5))}
                            placeholder="12345"
                            className="w-full pr-10 pl-4 py-3 rounded-xl border border-[#E5E0D5] bg-[#FAF8F4] text-base font-mono-num text-center tracking-wider focus:outline-none focus:border-[#0F6B4E]"
                          />
                        </div>
                        <button
                          type="submit"
                          disabled={enteringCode}
                          className="px-6 py-3 bg-[#0F6B4E] hover:bg-[#0B553E] text-white text-sm font-bold rounded-xl transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
                        >
                          {enteringCode ? 'جارٍ التحقق...' : 'دخول للاختبار'}
                        </button>
                      </div>

                      {codeError && (
                        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs font-medium text-red-700">
                          {codeError}
                        </div>
                      )}
                    </form>

                    <div className="pt-3 border-t border-[#E5E0D5]">
                      <a
                        href={`https://wa.me/201030302005?text=${encodeURIComponent('السلام عليكم، أرجو تزويدي بكود دخول الاختبار.')}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-full px-4 py-2.5 rounded-xl border border-[#0F6B4E]/30 bg-[#FAF8F4] hover:bg-[#0F6B4E]/10 text-[#0F6B4E] text-sm font-bold transition-colors flex items-center justify-center gap-2"
                      >
                        <MessageCircle className="w-4 h-4 shrink-0" />
                        <span>اطلب الكود من المعلم</span>
                      </a>
                    </div>
                  </div>
                </div>

                {/* Partner & School Logos */}
                <div className="lg:col-span-6">
                  <div className="h-full min-h-[340px] rounded-2xl overflow-hidden border border-[#E5E0D5] bg-white p-8 flex flex-col items-center justify-center gap-8">
                    <img
                      src="/assets/aistudio/00_a2dc1f39.jpg"
                      alt="شعار مدارس WE للتكنولوجيا التطبيقية"
                      referrerPolicy="no-referrer"
                      className="w-full max-w-[360px] max-h-36 object-contain"
                    />
                    <div className="w-2/3 h-px bg-[#E5E0D5]" />
                    <img
                      src="/assets/aistudio/000_9e590d4b.jpg"
                      alt="شعار وزارة الاتصالات وتكنولوجيا المعلومات و Galaxy For Development"
                      referrerPolicy="no-referrer"
                      className="w-full max-w-[440px] max-h-28 object-contain"
                    />
                  </div>
                </div>
              </div>
            </section>

            {/* How It Works */}
            <section id="how-it-works" className="border-t border-[#E5E0D5] bg-white">
              <div className="max-w-[1200px] mx-auto px-6 py-14">
                <h2 className="text-2xl font-bold text-[#18221E] mb-8">خطوات الاختبار والتصحيح</h2>
                <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
                  <div className="p-5 rounded-xl bg-[#FAF8F4] border border-[#E5E0D5] space-y-2.5">
                    <div className="w-9 h-9 rounded-lg bg-[#0F6B4E]/10 text-[#0F6B4E] flex items-center justify-center">
                      <KeyRound className="w-4 h-4" />
                    </div>
                    <h3 className="font-bold text-sm text-[#18221E]">01. الدخول بالكود الخاص</h3>
                    <p className="text-xs text-[#52605A] leading-relaxed">
                      يدخل الطالب بكوده الفريد دون إنشاء حساب، فيظهر اسمه وفصله والاختبارات المتاحة له.
                    </p>
                  </div>

                  <div className="p-5 rounded-xl bg-[#FAF8F4] border border-[#E5E0D5] space-y-2.5">
                    <div className="w-9 h-9 rounded-lg bg-[#0F6B4E]/10 text-[#0F6B4E] flex items-center justify-center">
                      <BookOpen className="w-4 h-4" />
                    </div>
                    <h3 className="font-bold text-sm text-[#18221E]">02. قراءة الأسئلة والحل ورقيًا</h3>
                    <p className="text-xs text-[#52605A] leading-relaxed">
                      يتصفح الطالب صفحات الأسئلة المصورة مع التكبير والتصغير ويحلها بالقلم على ورقة خارجية.
                    </p>
                  </div>

                  <div className="p-5 rounded-xl bg-[#FAF8F4] border border-[#E5E0D5] space-y-2.5">
                    <div className="w-9 h-9 rounded-lg bg-[#0F6B4E]/10 text-[#0F6B4E] flex items-center justify-center">
                      <Camera className="w-4 h-4" />
                    </div>
                    <h3 className="font-bold text-sm text-[#18221E]">03. تصوير الإجابة ورفعها</h3>
                    <p className="text-xs text-[#52605A] leading-relaxed">
                      يرفع الطالب صور الأوراق أو ملف PDF مع إمكانية المعاينة والتدوير والترتيب قبل الإرسال.
                    </p>
                  </div>

                  <div className="p-5 rounded-xl bg-[#FAF8F4] border border-[#E5E0D5] space-y-2.5">
                    <div className="w-9 h-9 rounded-lg bg-[#0F6B4E]/10 text-[#0F6B4E] flex items-center justify-center">
                      <PenTool className="w-4 h-4" />
                    </div>
                    <h3 className="font-bold text-sm text-[#18221E]">04. التصحيح وإرسال النتيجة</h3>
                    <p className="text-xs text-[#52605A] leading-relaxed">
                      يصحح المعلم على الصورة مباشرة بالقلم والملاحظات والدرجات، ويصل الطالب ملف PDF المصحح.
                    </p>
                  </div>
                </div>
              </div>
            </section>
          </main>

          <footer className="bg-white border-t border-[#E5E0D5] px-6 py-5 text-center text-xs text-[#52605A]">
            {settings.platformName} · {settings.schoolName}
          </footer>
        </div>
      )}
    </ErrorBoundary>
  );
}
