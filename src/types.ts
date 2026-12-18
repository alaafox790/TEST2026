export interface PlatformSettings {
  platformName: string;
  schoolName: string;
  teacherDisplayName: string;
}

export interface TeacherProfile {
  id: number;
  username: string;
  fullName: string;
}

export interface ClassRoom {
  id: number;
  name: string;
  grade_level: string;
  student_count?: number;
}

export interface StudentRecord {
  id: number;
  full_name: string;
  student_number: string;
  class_id: number;
  class_name: string;
  grade_level: string;
}

export interface ExamPage {
  id: number;
  exam_id?: number;
  page_order: number;
  file_id: string;
  original_name: string;
  mime_type: string;
}

export interface ExamRecord {
  id: number;
  title: string;
  subject: string;
  grade_level: string;
  class_id: number;
  class_name: string;
  start_at: string;
  end_at: string;
  duration_minutes: number;
  total_score: number;
  instructions: string;
  status: 'draft' | 'published';
  model_answer_file_id: string | null;
  model_answer_name: string | null;
  model_answer_mime: string | null;
  pages_count?: number;
  assigned_count?: number;
  submitted_count?: number;
  graded_count?: number;
  pages: ExamPage[];
}

export type SubmissionStatus = 'not_started' | 'started' | 'submitted' | 'grading' | 'graded';

export interface AccessCodeRecord {
  id: number;
  code: string;
  is_active: number;
  created_at: string;
  student_id: number;
  student_name: string;
  student_number: string;
  class_id: number;
  class_name: string;
  exam_id: number;
  exam_title: string;
  exam_subject: string;
  submission_id: number;
  submission_status: SubmissionStatus;
  final_score: number | null;
  total_score: number;
}

export type AnnotationToolType = 'pen' | 'highlighter' | 'rect' | 'check' | 'cross' | 'note';

export interface PenAnnotation {
  id: string;
  type: 'pen' | 'highlighter';
  color: string;
  width: number;
  points: { x: number; y: number }[];
}

export interface RectAnnotation {
  id: string;
  type: 'rect';
  color: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface StampAnnotation {
  id: string;
  type: 'check' | 'cross';
  color: string;
  x: number;
  y: number;
  size: number;
}

export interface NoteAnnotation {
  id: string;
  type: 'note';
  color: string;
  x: number;
  y: number;
  text: string;
}

export type PageAnnotation = PenAnnotation | RectAnnotation | StampAnnotation | NoteAnnotation;

export interface SubmissionPage {
  id: number;
  submission_id: number;
  page_order: number;
  file_id: string;
  original_name: string;
  mime_type: string;
  rotation: number;
  annotations_json: string;
}

export interface QuestionGrade {
  id?: number;
  question_number: number;
  question_label: string;
  max_score: number;
  awarded_score: number;
  note: string;
}

export interface SubmissionSummary {
  id: number;
  access_code_id: number;
  exam_id: number;
  student_id: number;
  status: SubmissionStatus;
  started_at: string | null;
  submitted_at: string | null;
  graded_at: string | null;
  total_awarded_score: number | null;
  manual_final_score: number | null;
  general_feedback: string;
  allow_resubmit: number;
  updated_at: string;
  code: string;
  code_active: number;
  student_name: string;
  student_number: string;
  class_name: string;
  exam_title: string;
  exam_subject: string;
  total_score: number;
  pages_count: number;
  model_answer_file_id?: string | null;
  model_answer_name?: string | null;
  model_answer_mime?: string | null;
}

export interface StudentExamView {
  id: number;
  title: string;
  subject: string;
  grade_level: string;
  start_at: string;
  end_at: string;
  duration_minutes: number;
  total_score: number;
  instructions: string;
  model_answer_file_id: string | null;
  model_answer_name: string | null;
  model_answer_mime: string | null;
  access_code_id: number;
  code: string;
  submission_id: number;
  submission_status: SubmissionStatus;
  started_at: string | null;
  submitted_at: string | null;
  graded_at: string | null;
  total_awarded_score: number | null;
  manual_final_score: number | null;
  general_feedback: string;
  allow_resubmit: number;
  examPages: ExamPage[];
  submissionPages: SubmissionPage[];
  questionGrades: QuestionGrade[];
}

export interface StudentNotification {
  id: number;
  student_id: number;
  exam_id: number | null;
  title: string;
  message: string;
  type: 'received' | 'grading' | 'graded' | 'resubmit';
  is_read: number;
  created_at: string;
}

export interface DashboardStats {
  totalExams: number;
  totalStudents: number;
  receivedCount: number;
  notUploadedCount: number;
  gradingCount: number;
  gradedCount: number;
  averagePercent: number;
  examBreakdown: {
    id: number;
    title: string;
    subject: string;
    total_score: number;
    class_name: string;
    total_codes: number;
    received_count: number;
    graded_count: number;
    avg_score: number | null;
  }[];
  classBreakdown: {
    id: number;
    name: string;
    grade_level: string;
    students_count: number;
    total_submissions: number;
    graded_count: number;
    avg_percent: number | null;
  }[];
}
