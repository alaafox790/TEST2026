import { useState } from 'react';
import {
  BarChart3,
  ClipboardCheck,
  FileText,
  LogOut,
  Settings,
  Users,
} from 'lucide-react';
import { setTeacherToken } from '../../lib/api.ts';
import type { PlatformSettings, TeacherProfile } from '../../types.ts';
import { ExamsManager } from './ExamsManager.tsx';
import { GradingCanvasView } from './GradingCanvasView.tsx';
import { StudentsCodesManager } from './StudentsCodesManager.tsx';
import { SubmissionsTracker } from './SubmissionsTracker.tsx';
import { TeacherSettingsView } from './TeacherSettingsView.tsx';
import { TeacherStatsView } from './TeacherStatsView.tsx';

type TeacherTab = 'stats' | 'exams' | 'students' | 'submissions' | 'settings';

export function TeacherDashboard({
  teacher,
  settings,
  onSettingsUpdated,
  onLogout,
}: {
  teacher: TeacherProfile;
  settings: PlatformSettings;
  onSettingsUpdated: (next: PlatformSettings) => void;
  onLogout: () => void;
}) {
  const [activeTab, setActiveTab] = useState<TeacherTab>('stats');
  const [gradingSubmissionId, setGradingSubmissionId] = useState<number | null>(null);

  const navItems: { id: TeacherTab; label: string; icon: typeof BarChart3 }[] = [
    { id: 'stats', label: 'لوحة الإحصائيات', icon: BarChart3 },
    { id: 'exams', label: 'إدارة الاختبارات', icon: FileText },
    { id: 'students', label: 'الطلاب والأكواد', icon: Users },
    { id: 'submissions', label: 'متابعة الإجابات', icon: ClipboardCheck },
    { id: 'settings', label: 'إعدادات المنصة', icon: Settings },
  ];

  const handleOpenGrading = (subId: number) => {
    setGradingSubmissionId(subId);
  };

  return (
    <div className="min-h-screen bg-[#FAF8F4] flex flex-col">
      {/* Top Bar Contract (3 zones) */}
      <header className="no-print bg-white border-b border-[#E5E0D5] px-6 py-3.5 flex items-center justify-between gap-6">
        <span className="font-display text-lg font-bold text-[#18221E] whitespace-nowrap shrink-0">
          {settings.platformName}
        </span>

        <nav className="hidden lg:flex items-center gap-6 text-sm font-medium text-[#52605A]">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setGradingSubmissionId(null);
                setActiveTab(item.id);
              }}
              className={`whitespace-nowrap shrink-0 pb-1 border-b-2 transition-colors ${
                activeTab === item.id && gradingSubmissionId === null
                  ? 'border-[#0F6B4E] text-[#0F6B4E] font-semibold'
                  : 'border-transparent hover:text-[#18221E]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>

        <div className="flex items-center gap-3 shrink-0">
          <span className="hidden sm:inline text-xs text-[#52605A] whitespace-nowrap">
            {teacher.fullName}
          </span>
          <button
            type="button"
            onClick={() => {
              setTeacherToken(null);
              onLogout();
            }}
            className="px-3.5 py-2 rounded-lg border border-[#E5E0D5] hover:border-red-300 text-xs font-semibold text-[#18221E] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>تسجيل الخروج</span>
          </button>
        </div>
      </header>

      {/* Mobile Nav Bar */}
      <div className="no-print lg:hidden bg-white border-b border-[#E5E0D5] px-4 py-2 overflow-x-auto flex items-center gap-2">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id && gradingSubmissionId === null;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setGradingSubmissionId(null);
                setActiveTab(item.id);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                active ? 'bg-[#0F6B4E] text-white' : 'bg-[#F3EFE6] text-[#52605A]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* Main Content */}
      <main className="flex-1 max-w-[1360px] w-full mx-auto px-4 sm:px-6 py-7">
        {gradingSubmissionId !== null ? (
          <GradingCanvasView
            submissionId={gradingSubmissionId}
            platformName={settings.platformName}
            onBack={() => {
              setGradingSubmissionId(null);
              setActiveTab('submissions');
            }}
          />
        ) : activeTab === 'stats' ? (
          <TeacherStatsView />
        ) : activeTab === 'exams' ? (
          <ExamsManager />
        ) : activeTab === 'students' ? (
          <StudentsCodesManager platformName={settings.platformName} />
        ) : activeTab === 'submissions' ? (
          <SubmissionsTracker onOpenGrading={handleOpenGrading} />
        ) : (
          <TeacherSettingsView settings={settings} onSettingsUpdated={onSettingsUpdated} />
        )}
      </main>
    </div>
  );
}
