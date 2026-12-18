-- ============================================================================
-- منصة ورقة وقلم للاختبارات - مخطط قاعدة بيانات Supabase وسياسات الحماية (RLS)
-- ============================================================================
-- نفذ هذا الملف بالكامل داخل SQL Editor في لوحة تحكم Supabase.
-- يتضمن: الجداول، العلاقات، الفهارس، سياسات الأمان RLS، وحاويات التخزين Storage.

create extension if not exists "pgcrypto";

-- 1. جدول المعلمين (مرتبط بمستخدمي Supabase Auth)
create table if not exists public.teachers (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid unique references auth.users(id) on delete cascade,
  username text not null unique,
  full_name text not null,
  email text,
  created_at timestamptz not null default now()
);

-- 2. إعدادات المنصة القابلة للتعديل
create table if not exists public.platform_settings (
  id int primary key default 1 check (id = 1),
  teacher_id uuid references public.teachers(id) on delete set null,
  platform_name text not null default 'منصة ورقة وقلم للاختبارات',
  school_name text not null default 'المدرسة الثانوية النموذجية',
  teacher_display_name text not null default 'المعلم',
  updated_at timestamptz not null default now()
);

-- 3. جدول الفصول الدراسية
create table if not exists public.classes (
  id bigserial primary key,
  teacher_id uuid not null references public.teachers(id) on delete cascade,
  name text not null,
  grade_level text not null,
  created_at timestamptz not null default now(),
  unique (teacher_id, name)
);

-- 4. جدول الطلاب
create table if not exists public.students (
  id bigserial primary key,
  teacher_id uuid not null references public.teachers(id) on delete cascade,
  class_id bigint not null references public.classes(id) on delete cascade,
  full_name text not null,
  student_number text not null default '',
  created_at timestamptz not null default now()
);

-- 5. جدول الاختبارات
create table if not exists public.exams (
  id bigserial primary key,
  teacher_id uuid not null references public.teachers(id) on delete cascade,
  class_id bigint not null references public.classes(id) on delete cascade,
  title text not null,
  subject text not null,
  grade_level text not null,
  start_at timestamptz not null,
  end_at timestamptz not null,
  duration_minutes int not null default 60 check (duration_minutes > 0),
  total_score numeric(6,2) not null default 20 check (total_score > 0),
  instructions text not null default '',
  status text not null default 'draft' check (status in ('draft', 'published')),
  model_answer_path text,
  model_answer_name text,
  model_answer_mime text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 6. صفحات أوراق الأسئلة
create table if not exists public.exam_pages (
  id bigserial primary key,
  exam_id bigint not null references public.exams(id) on delete cascade,
  page_order int not null check (page_order > 0),
  storage_path text not null,
  original_name text not null,
  mime_type text not null,
  file_size bigint not null default 0,
  created_at timestamptz not null default now()
);

-- 7. أكواد الدخول الفريدة للطلاب
create table if not exists public.access_codes (
  id bigserial primary key,
  code text not null unique,
  student_id bigint not null references public.students(id) on delete cascade,
  exam_id bigint not null references public.exams(id) on delete cascade,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (student_id, exam_id)
);

-- 8. جدول إجابات وحالة الطلاب
create table if not exists public.submissions (
  id bigserial primary key,
  access_code_id bigint not null unique references public.access_codes(id) on delete cascade,
  exam_id bigint not null references public.exams(id) on delete cascade,
  student_id bigint not null references public.students(id) on delete cascade,
  status text not null default 'not_started'
    check (status in ('not_started', 'started', 'submitted', 'grading', 'graded')),
  started_at timestamptz,
  submitted_at timestamptz,
  graded_at timestamptz,
  total_awarded_score numeric(6,2),
  manual_final_score numeric(6,2),
  general_feedback text not null default '',
  allow_resubmit boolean not null default false,
  updated_at timestamptz not null default now()
);

-- 9. صور أو ملفات إجابة الطالب + طبقة التصحيح
create table if not exists public.submission_pages (
  id bigserial primary key,
  submission_id bigint not null references public.submissions(id) on delete cascade,
  page_order int not null check (page_order > 0),
  storage_path text not null,
  original_name text not null,
  mime_type text not null,
  rotation int not null default 0 check (rotation in (0, 90, 180, 270)),
  annotations_json jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

-- 10. درجات الأسئلة الفردية وملاحظات المعلم
create table if not exists public.question_grades (
  id bigserial primary key,
  submission_id bigint not null references public.submissions(id) on delete cascade,
  question_number int not null,
  question_label text not null,
  max_score numeric(6,2) not null check (max_score >= 0),
  awarded_score numeric(6,2) not null default 0 check (awarded_score >= 0),
  note text not null default '',
  created_at timestamptz not null default now()
);

-- 11. إشعارات الطلاب وسجل العمليات
create table if not exists public.student_notifications (
  id bigserial primary key,
  student_id bigint not null references public.students(id) on delete cascade,
  exam_id bigint references public.exams(id) on delete cascade,
  title text not null,
  message text not null,
  type text not null default 'received' check (type in ('received', 'grading', 'graded', 'resubmit')),
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.activity_logs (
  id bigserial primary key,
  actor_type text not null check (actor_type in ('teacher', 'student', 'system')),
  actor_id text not null,
  action text not null,
  details text not null default '',
  created_at timestamptz not null default now()
);

-- الفهارس لتحسين الأداء
create index if not exists idx_students_class on public.students(class_id);
create index if not exists idx_exams_class_status on public.exams(class_id, status);
create index if not exists idx_codes_code on public.access_codes(code);
create index if not exists idx_submissions_exam_status on public.submissions(exam_id, status);
create index if not exists idx_submission_pages_sub on public.submission_pages(submission_id, page_order);
create index if not exists idx_notifications_student on public.student_notifications(student_id, is_read);

-- ============================================================================
-- تفعيل سياسات الحماية Row Level Security (RLS)
-- ============================================================================

alter table public.teachers enable row level security;
alter table public.platform_settings enable row level security;
alter table public.classes enable row level security;
alter table public.students enable row level security;
alter table public.exams enable row level security;
alter table public.exam_pages enable row level security;
alter table public.access_codes enable row level security;
alter table public.submissions enable row level security;
alter table public.submission_pages enable row level security;
alter table public.question_grades enable row level security;
alter table public.student_notifications enable row level security;
alter table public.activity_logs enable row level security;

-- دالة مساعدة للتحقق من هوية المعلم الحالي
create or replace function public.is_teacher_owner(target_teacher_id uuid)
returns boolean
language sql
stable
security definer
as $$
  select exists (
    select 1 from public.teachers t
    where t.id = target_teacher_id
      and t.auth_user_id = auth.uid()
  );
$$;

-- دالة مساعدة لاستخراج كود الطالب من ترويسة الطلب x-student-code عند العمل عبر Edge/API
create or replace function public.current_student_code()
returns text
language sql
stable
as $$
  select nullif(current_setting('request.headers', true)::json->>'x-student-code', '');
$$;

-- سياسات المعلم (وصول كامل لبياناته فقط)
create policy "teacher_self_access" on public.teachers
  for all using (auth_user_id = auth.uid())
  with check (auth_user_id = auth.uid());

create policy "platform_settings_read_public" on public.platform_settings
  for select using (true);

create policy "platform_settings_teacher_write" on public.platform_settings
  for update using (public.is_teacher_owner(teacher_id));

create policy "classes_teacher_manage" on public.classes
  for all using (public.is_teacher_owner(teacher_id))
  with check (public.is_teacher_owner(teacher_id));

create policy "students_teacher_manage" on public.students
  for all using (public.is_teacher_owner(teacher_id))
  with check (public.is_teacher_owner(teacher_id));

create policy "exams_teacher_manage" on public.exams
  for all using (public.is_teacher_owner(teacher_id))
  with check (public.is_teacher_owner(teacher_id));

create policy "exam_pages_teacher_manage" on public.exam_pages
  for all using (
    exists (
      select 1 from public.exams e
      where e.id = exam_pages.exam_id
        and public.is_teacher_owner(e.teacher_id)
    )
  );

create policy "access_codes_teacher_manage" on public.access_codes
  for all using (
    exists (
      select 1 from public.exams e
      where e.id = access_codes.exam_id
        and public.is_teacher_owner(e.teacher_id)
    )
  );

create policy "submissions_teacher_manage" on public.submissions
  for all using (
    exists (
      select 1 from public.exams e
      where e.id = submissions.exam_id
        and public.is_teacher_owner(e.teacher_id)
    )
  );

create policy "submission_pages_teacher_manage" on public.submission_pages
  for all using (
    exists (
      select 1 from public.submissions s
      join public.exams e on e.id = s.exam_id
      where s.id = submission_pages.submission_id
        and public.is_teacher_owner(e.teacher_id)
    )
  );

create policy "question_grades_teacher_manage" on public.question_grades
  for all using (
    exists (
      select 1 from public.submissions s
      join public.exams e on e.id = s.exam_id
      where s.id = question_grades.submission_id
        and public.is_teacher_owner(e.teacher_id)
    )
  );

create policy "notifications_teacher_manage" on public.student_notifications
  for all using (
    exists (
      select 1 from public.students st
      where st.id = student_notifications.student_id
        and public.is_teacher_owner(st.teacher_id)
    )
  );

-- سياسات عزل الطالب (يستطيع الطالب قراءة اختباره وإجابته وإشعاراته فقط عبر RPC أو ترويسة موقّعة)
create policy "student_view_own_submission" on public.submissions
  for select using (
    exists (
      select 1 from public.access_codes ac
      where ac.id = submissions.access_code_id
        and ac.code = public.current_student_code()
        and ac.is_active = true
    )
  );

create policy "student_view_own_pages" on public.submission_pages
  for select using (
    exists (
      select 1 from public.submissions s
      join public.access_codes ac on ac.id = s.access_code_id
      where s.id = submission_pages.submission_id
        and ac.code = public.current_student_code()
        and ac.is_active = true
    )
  );

create policy "student_view_own_notifications" on public.student_notifications
  for select using (
    exists (
      select 1 from public.access_codes ac
      where ac.student_id = student_notifications.student_id
        and ac.code = public.current_student_code()
        and ac.is_active = true
    )
  );

-- ============================================================================
-- حاويات التخزين الخاصة (Private Storage Buckets)
-- ============================================================================
insert into storage.buckets (id, name, public)
values
  ('exam-sheets', 'exam-sheets', false),
  ('student-answers', 'student-answers', false),
  ('model-answers', 'model-answers', false)
on conflict (id) do nothing;

-- يسمح فقط للمعلم المصادق برفع وإدارة ملفات حاوياته
create policy "teacher_storage_all" on storage.objects
  for all to authenticated
  using (bucket_id in ('exam-sheets', 'student-answers', 'model-answers'))
  with check (bucket_id in ('exam-sheets', 'student-answers', 'model-answers'));
