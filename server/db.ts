import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const IS_VERCEL = process.env.VERCEL === '1' || process.env.VERCEL === 'true';
function resolveWritableBase(): string {
  if (IS_VERCEL) {
    return '/tmp/paperpen';
  }
  try {
    fs.accessSync(process.cwd(), fs.constants.W_OK);
    return process.cwd();
  } catch {
    return '/tmp/paperpen';
  }
}

const WRITABLE_BASE = resolveWritableBase();
export const DATA_DIR = path.resolve(WRITABLE_BASE, 'data');
export const UPLOADS_DIR = path.resolve(WRITABLE_BASE, 'uploads');
const ASSETS_IMAGES_DIR = path.resolve(process.cwd(), 'src', 'assets', 'images');

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'platform.sqlite');
export const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS teachers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    full_name TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS platform_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    platform_name TEXT NOT NULL DEFAULT 'منصة ورقة وقلم للاختبارات',
    school_name TEXT NOT NULL DEFAULT 'المدرسة الثانوية النموذجية',
    teacher_display_name TEXT NOT NULL DEFAULT 'أ. سارة المنصور',
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS classes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    grade_level TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS students (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    full_name TEXT NOT NULL,
    class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
    student_number TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS files (
    id TEXT PRIMARY KEY,
    storage_filename TEXT NOT NULL,
    original_name TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    byte_size INTEGER NOT NULL,
    owner_type TEXT NOT NULL CHECK (owner_type IN ('exam_page', 'submission_page', 'model_answer')),
    exam_id INTEGER,
    student_id INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS exams (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    subject TEXT NOT NULL,
    grade_level TEXT NOT NULL,
    class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
    start_at TEXT NOT NULL,
    end_at TEXT NOT NULL,
    duration_minutes INTEGER NOT NULL DEFAULT 60,
    total_score REAL NOT NULL DEFAULT 20,
    instructions TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
    model_answer_file_id TEXT REFERENCES files(id) ON DELETE SET NULL,
    model_answer_name TEXT,
    model_answer_mime TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS exam_pages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    exam_id INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
    page_order INTEGER NOT NULL,
    file_id TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
    original_name TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS access_codes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL UNIQUE,
    student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    exam_id INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(student_id, exam_id)
  );

  CREATE TABLE IF NOT EXISTS submissions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    access_code_id INTEGER NOT NULL UNIQUE REFERENCES access_codes(id) ON DELETE CASCADE,
    exam_id INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
    student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'not_started' CHECK (status IN ('not_started', 'started', 'submitted', 'grading', 'graded')),
    started_at TEXT,
    submitted_at TEXT,
    graded_at TEXT,
    total_awarded_score REAL,
    manual_final_score REAL,
    general_feedback TEXT NOT NULL DEFAULT '',
    allow_resubmit INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS submission_pages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    submission_id INTEGER NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
    page_order INTEGER NOT NULL,
    file_id TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
    original_name TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    rotation INTEGER NOT NULL DEFAULT 0,
    annotations_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS question_grades (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    submission_id INTEGER NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
    question_number INTEGER NOT NULL,
    question_label TEXT NOT NULL,
    max_score REAL NOT NULL,
    awarded_score REAL NOT NULL DEFAULT 0,
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS student_notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    exam_id INTEGER REFERENCES exams(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'received' CHECK (type IN ('received', 'grading', 'graded', 'resubmit')),
    is_read INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS activity_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    actor_type TEXT NOT NULL CHECK (actor_type IN ('teacher', 'student', 'system')),
    actor_id TEXT NOT NULL,
    action TEXT NOT NULL,
    details TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS app_config (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`);

export function ensureDefaultSettings() {
  const row = db.prepare('SELECT id FROM platform_settings WHERE id = 1').get();
  if (!row) {
    db.prepare(
      `INSERT INTO platform_settings (id, platform_name, school_name, teacher_display_name)
       VALUES (1, 'منصة ورقة وقلم للاختبارات', 'المدرسة الثانوية النموذجية', 'أ. سارة المنصور')`
    ).run();
  }
}

function registerAssetFile(
  sourceFilename: string,
  originalName: string,
  ownerType: 'exam_page' | 'submission_page' | 'model_answer',
  examId: number,
  studentId: number | null
): string | null {
  const srcPath = path.join(ASSETS_IMAGES_DIR, sourceFilename);
  if (!fs.existsSync(srcPath)) {
    return null;
  }
  const fileId = crypto.randomUUID();
  const ext = path.extname(sourceFilename) || '.jpg';
  const storageFilename = `${fileId}${ext}`;
  const destPath = path.join(UPLOADS_DIR, storageFilename);
  fs.copyFileSync(srcPath, destPath);
  const stat = fs.statSync(destPath);
  db.prepare(
    `INSERT INTO files (id, storage_filename, original_name, mime_type, byte_size, owner_type, exam_id, student_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(fileId, storageFilename, originalName, 'image/jpeg', stat.size, ownerType, examId, studentId);
  return fileId;
}

function normalizeNumericAccessCodes() {
  const rows = db.prepare('SELECT id, code FROM access_codes').all() as { id: number; code: string }[];
  const updateStmt = db.prepare('UPDATE access_codes SET code = ? WHERE id = ?');
  const existsStmt = db.prepare('SELECT id FROM access_codes WHERE code = ?');
  for (const row of rows) {
    if (/^\d{5}$/.test(row.code)) continue;
    let candidate = '';
    for (let i = 0; i < 100; i++) {
      const num = String(crypto.randomInt(10000, 100000));
      if (!existsStmt.get(num)) {
        candidate = num;
        break;
      }
    }
    if (candidate) {
      updateStmt.run(candidate, row.id);
    }
  }
}

export function seedDemoData() {
  ensureDefaultSettings();
  normalizeNumericAccessCodes();
  if (process.env.SEED_DEMO_DATA !== 'true') {
    return;
  }
  const examCountRow = db.prepare('SELECT COUNT(*) as count FROM exams').get() as { count: number };
  const classCountRow = db.prepare('SELECT COUNT(*) as count FROM classes').get() as { count: number };
  const seededRow = db.prepare("SELECT id FROM activity_logs WHERE actor_id = 'seed' LIMIT 1").get();
  if (examCountRow.count > 0 || classCountRow.count > 0 || seededRow) {
    return;
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    // Insert classes safely
    const insertClass = db.prepare('INSERT OR IGNORE INTO classes (name, grade_level) VALUES (?, ?)');
    const findClass = db.prepare('SELECT id FROM classes WHERE name = ?');
    const getOrCreateClass = (name: string, grade: string) => {
      insertClass.run(name, grade);
      return Number((findClass.get(name) as { id: number }).id);
    };
    const c1 = getOrCreateClass('الثالث ثانوي - أ', 'الصف الثالث ثانوي');
    const c2 = getOrCreateClass('الثالث ثانوي - ب', 'الصف الثالث ثانوي');
    const c3 = getOrCreateClass('الثاني ثانوي - أ', 'الصف الثاني ثانوي');

  // Insert students
  const insertStudent = db.prepare('INSERT INTO students (full_name, class_id, student_number) VALUES (?, ?, ?)');
  const s1 = Number(insertStudent.run('أحمد خالد العمري', c1, '1001').lastInsertRowid);
  const s2 = Number(insertStudent.run('ليان فهد السالم', c1, '1002').lastInsertRowid);
  const s3 = Number(insertStudent.run('يوسف عبد الله الحربي', c1, '1003').lastInsertRowid);
  const s4 = Number(insertStudent.run('نورة سعد القحطاني', c1, '1004').lastInsertRowid);
  const s5 = Number(insertStudent.run('عمر طارق الزهراني', c2, '2001').lastInsertRowid);
  const s6 = Number(insertStudent.run('مريم ناصر الدوسري', c3, '3001').lastInsertRowid);

  const now = new Date();
  const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString().slice(0, 16);
  const nextWeek = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 16);

  // Insert exams
  const insertExam = db.prepare(`
    INSERT INTO exams (title, subject, grade_level, class_id, start_at, end_at, duration_minutes, total_score, instructions, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const e1 = Number(
    insertExam.run(
      'اختبار منتصف الفصل الأول - الجبر والهندسة',
      'الرياضيات',
      'الصف الثالث ثانوي',
      c1,
      yesterday,
      nextWeek,
      60,
      16,
      'اقرأ جميع الأسئلة بعناية، واكتب خطوات الحل كاملة بالقلم الأزرق أو الأسود على ورقة خارجية مرقمة بوضوح، ثم صور الورقة وارفعها قبل انتهاء الوقت.',
      'published'
    ).lastInsertRowid
  );

  const e2 = Number(
    insertExam.run(
      'اختبار الفيزياء - الدوائر الكهربائية وقانون أوم',
      'الفيزياء',
      'الصف الثالث ثانوي',
      c2,
      yesterday,
      nextWeek,
      45,
      15,
      'وضح القوانين المستخدمة ووحدات القياس في كل مسألة، وأرفق صورة واضحة للورقة.',
      'published'
    ).lastInsertRowid
  );

  const e3 = Number(
    insertExam.run(
      'مراجعة التحليل الرياضي والتكامل',
      'الرياضيات',
      'الصف الثاني ثانوي',
      c3,
      yesterday,
      nextWeek,
      50,
      20,
      'نموذج مسودة قيد المراجعة قبل النشر.',
      'draft'
    ).lastInsertRowid
  );

  // Register generated images into uploads & exam_pages
  const mathSheetFileId = registerAssetFile(
    'demo_math_exam_sheet_1797576856362.jpg',
    'ورقة_الأسئلة_الرياضيات_صفحة_1.jpg',
    'exam_page',
    e1,
    null
  );
  if (mathSheetFileId) {
    db.prepare(
      'INSERT INTO exam_pages (exam_id, page_order, file_id, original_name, mime_type) VALUES (?, 1, ?, ?, ?)'
    ).run(e1, mathSheetFileId, 'ورقة_الأسئلة_الرياضيات_صفحة_1.jpg', 'image/jpeg');
  }

  const scienceSheetFileId = registerAssetFile(
    'demo_science_exam_sheet_1797576856914.jpg',
    'ورقة_الأسئلة_الفيزياء_صفحة_1.jpg',
    'exam_page',
    e2,
    null
  );
  if (scienceSheetFileId) {
    db.prepare(
      'INSERT INTO exam_pages (exam_id, page_order, file_id, original_name, mime_type) VALUES (?, 1, ?, ?, ?)'
    ).run(e2, scienceSheetFileId, 'ورقة_الأسئلة_الفيزياء_صفحة_1.jpg', 'image/jpeg');
  }

  // Model answer for Exam 1
  const modelAnswerFileId = registerAssetFile(
    'demo_math_exam_sheet_1797576856362.jpg',
    'نموذج_الإجابة_المعتمد_رياضيات.jpg',
    'model_answer',
    e1,
    null
  );
  if (modelAnswerFileId) {
    db.prepare(
      'UPDATE exams SET model_answer_file_id = ?, model_answer_name = ?, model_answer_mime = ? WHERE id = ?'
    ).run(modelAnswerFileId, 'نموذج_الإجابة_المعتمد_رياضيات.jpg', 'image/jpeg', e1);
  }

  // Access codes & submissions
  const insertCode = db.prepare(
    'INSERT INTO access_codes (code, student_id, exam_id, is_active) VALUES (?, ?, ?, 1)'
  );
  const insertSub = db.prepare(`
    INSERT INTO submissions (access_code_id, exam_id, student_id, status, started_at, submitted_at, graded_at, total_awarded_score, manual_final_score, general_feedback, allow_resubmit)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
  `);

  const ac1 = Number(insertCode.run('10101', s1, e1).lastInsertRowid);
  const ac2 = Number(insertCode.run('10102', s2, e1).lastInsertRowid);
  const ac3 = Number(insertCode.run('10103', s3, e1).lastInsertRowid);
  const ac4 = Number(insertCode.run('10104', s4, e1).lastInsertRowid);
  const ac5 = Number(insertCode.run('20201', s1, e2).lastInsertRowid);
  const ac6 = Number(insertCode.run('20202', s5, e2).lastInsertRowid);
  const ac7 = Number(insertCode.run('30301', s6, e3).lastInsertRowid);

  const sub1Time = new Date(now.getTime() - 3 * 60 * 60 * 1000).toISOString();
  const sub1GradedTime = new Date(now.getTime() - 60 * 60 * 1000).toISOString();

  // Submission 1: Graded with annotations and question grades
  const sub1 = Number(
    insertSub.run(
      ac1,
      e1,
      s1,
      'graded',
      sub1Time,
      sub1Time,
      sub1GradedTime,
      14.5,
      null,
      'أداء ممتاز يا أحمد! خطوات الحل مرتبة وواضحة جدًا، انتبه فقط لتبسيط الأسس في السؤال الثالث.'
    ).lastInsertRowid
  );

  const s1AnsFileId = registerAssetFile(
    'demo_student_handwritten_answer_1797576857491.jpg',
    'إجابة_أحمد_صفحة_1.jpg',
    'submission_page',
    e1,
    s1
  );
  if (s1AnsFileId) {
    const sampleAnnotations = JSON.stringify([
      { id: 'st-1', type: 'check', x: 0.78, y: 0.27, color: '#0F6B4E', size: 28 },
      { id: 'st-2', type: 'check', x: 0.78, y: 0.48, color: '#0F6B4E', size: 28 },
      { id: 'note-1', type: 'note', x: 0.65, y: 0.72, color: '#B45309', text: 'خطوة ممتازة، راجع الأس السالب (-0.5)' },
      { id: 'rect-1', type: 'rect', x: 0.49, y: 0.25, w: 0.14, h: 0.04, color: '#0F6B4E' }
    ]);
    db.prepare(
      `INSERT INTO submission_pages (submission_id, page_order, file_id, original_name, mime_type, rotation, annotations_json)
       VALUES (?, 1, ?, ?, 'image/jpeg', 0, ?)`
    ).run(sub1, s1AnsFileId, 'إجابة_أحمد_صفحة_1.jpg', sampleAnnotations);
  }

  const insertQGrade = db.prepare(
    'INSERT INTO question_grades (submission_id, question_number, question_label, max_score, awarded_score, note) VALUES (?, ?, ?, ?, ?, ?)'
  );
  insertQGrade.run(sub1, 1, 'السؤال الأول: الهندسة والمثلثات', 4, 4, 'حل صحيح وكامل');
  insertQGrade.run(sub1, 2, 'السؤال الثاني: المعادلة الخطية', 3, 3, 'إجابة دقيقة');
  insertQGrade.run(sub1, 3, 'السؤال الثالث: تبسيط العبارة الجبرية', 4, 3.5, 'تبسيط صحيح مع نقص نصف درجة في الخطوة الأخيرة');
  insertQGrade.run(sub1, 4, 'السؤال الرابع: مسألة المربع والقطر', 5, 4, 'خطوات صحيحة، التقريب لأقرب منزلتين');

  db.prepare(
    `INSERT INTO student_notifications (student_id, exam_id, title, message, type, is_read)
     VALUES (?, ?, ?, ?, ?, 0)`
  ).run(s1, e1, 'تم اعتماد التصحيح وإصدار النتيجة', 'حصلت على 14.5 من 16 في اختبار منتصف الفصل الأول - الجبر والهندسة.', 'graded');

  // Submission 2: Submitted (awaiting teacher grading)
  const sub2 = Number(
    insertSub.run(
      ac2,
      e1,
      s2,
      'submitted',
      sub1Time,
      new Date(now.getTime() - 45 * 60 * 1000).toISOString(),
      null,
      null,
      null,
      ''
    ).lastInsertRowid
  );
  const s2AnsFileId = registerAssetFile(
    'demo_student_handwritten_answer_1797576857491.jpg',
    'إجابة_ليان_صفحة_1.jpg',
    'submission_page',
    e1,
    s2
  );
  if (s2AnsFileId) {
    db.prepare(
      `INSERT INTO submission_pages (submission_id, page_order, file_id, original_name, mime_type, rotation, annotations_json)
       VALUES (?, 1, ?, ?, 'image/jpeg', 0, '[]')`
    ).run(sub2, s2AnsFileId, 'إجابة_ليان_صفحة_1.jpg');
  }
  db.prepare(
    `INSERT INTO student_notifications (student_id, exam_id, title, message, type, is_read)
     VALUES (?, ?, ?, ?, ?, 0)`
  ).run(s2, e1, 'تم استلام إجابتك بنجاح', 'وصلت ورقة إجابتك في اختبار الرياضيات وهي بانتظار تصحيح المعلم.', 'received');

  // Submission 3: Grading in progress
  const sub3 = Number(
    insertSub.run(
      ac3,
      e1,
      s3,
      'grading',
      sub1Time,
      sub1Time,
      null,
      null,
      null,
      ''
    ).lastInsertRowid
  );
  const s3AnsFileId = registerAssetFile(
    'demo_student_handwritten_answer_1797576857491.jpg',
    'إجابة_يوسف_صفحة_1.jpg',
    'submission_page',
    e1,
    s3
  );
  if (s3AnsFileId) {
    db.prepare(
      `INSERT INTO submission_pages (submission_id, page_order, file_id, original_name, mime_type, rotation, annotations_json)
       VALUES (?, 1, ?, ?, 'image/jpeg', 0, '[]')`
    ).run(sub3, s3AnsFileId, 'إجابة_يوسف_صفحة_1.jpg');
  }
  db.prepare(
    `INSERT INTO student_notifications (student_id, exam_id, title, message, type, is_read)
     VALUES (?, ?, ?, ?, ?, 0)`
  ).run(s3, e1, 'بدأ المعلم تصحيح إجابتك', 'إجابتك في اختبار الرياضيات قيد المراجعة والتصحيح حاليًا.', 'grading');

  // Submission 4: Not started
  insertSub.run(ac4, e1, s4, 'not_started', null, null, null, null, null, '');
  // Submission 5: Ahmed Physics (not_started)
  insertSub.run(ac5, e2, s1, 'not_started', null, null, null, null, null, '');
  // Submission 6: Omar Physics (started)
  insertSub.run(ac6, e2, s5, 'started', sub1Time, null, null, null, null, '');
  // Submission 7: Draft exam code
  insertSub.run(ac7, e3, s6, 'not_started', null, null, null, null, null, '');

    db.prepare(
      `INSERT INTO activity_logs (actor_type, actor_id, action, details)
       VALUES ('system', 'seed', 'تهيئة البيانات التجريبية', 'تم إنشاء الفصول والاختبارات والأكواد التجريبية للتحقق من جميع الوظائف.')`
    ).run();
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
