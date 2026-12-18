import { CheckCircle2, Clock, FileCheck2, Loader2, MinusCircle } from 'lucide-react';
import type { SubmissionStatus } from '../types.ts';

export function getStatusMeta(status: SubmissionStatus) {
  switch (status) {
    case 'not_started':
      return {
        label: 'لم يبدأ',
        textClass: 'text-[#52605A]',
        icon: MinusCircle,
      };
    case 'started':
      return {
        label: 'بدأ الاختبار',
        textClass: 'text-[#B45309]',
        icon: Clock,
      };
    case 'submitted':
      return {
        label: 'تم رفع الإجابة',
        textClass: 'text-[#0369A1]',
        icon: FileCheck2,
      };
    case 'grading':
      return {
        label: 'قيد التصحيح',
        textClass: 'text-[#B45309]',
        icon: Loader2,
      };
    case 'graded':
      return {
        label: 'تم التصحيح وإرسال النتيجة',
        textClass: 'text-[#0F6B4E]',
        icon: CheckCircle2,
      };
  }
}

export function StatusLabel({ status }: { status: SubmissionStatus }) {
  const meta = getStatusMeta(status);
  const Icon = meta.icon;
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap ${meta.textClass}`}>
      <Icon className="w-3.5 h-3.5 shrink-0" />
      <span>{meta.label}</span>
    </span>
  );
}
