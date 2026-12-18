import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import multer from 'multer';
import { db, seedDemoData, UPLOADS_DIR } from './db.ts';
import {
  hashPassword,
  verifyPassword,
  signSessionToken,
  verifySessionToken,
  requireTeacher,
  requireStudent,
  requireAnyAuth,
  validateMagicBytes,
  resolveSafeUploadPath,
  logActivity,
  type AuthenticatedRequest,
} from './auth.ts';

seedDemoData();

export const app = express();
app.use(express.json({ limit: '10mb' }));

const ALLOWED_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'application/pdf']);
const ALLOWED_EXTS = new Set(['.jpg', '.jpeg', '.png', '.pdf']);

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const safeExt = ALLOWED_EXTS.has(ext) ? ext : '.bin';
    cb(null, `${crypto.randomUUID()}${safeExt}`);
  },
});

const upload = multer({
  storage,
  limits: {
    fileSize: 15 * 1024 * 1024, // 15 MB max
    files: 20,
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_MIMES.has(file.mimetype) || !ALLOWED_EXTS.has(ext)) {
      cb(new Error('صيغة الملف غير مدعومة. الصيغ المسموحة هي JPG و PNG و PDF فقط.'));
      return;
    }
    cb(null, true);
  },
});

function cleanupFiles(files: Express.Multer.File[]) {
  for (const f of files) {
    try {
      if (fs.existsSync(f.path)) fs.unlinkSync(f.path);
    } catch {
      // ignore cleanup errors
    }
  }
}

function registerUploadedFile(
  file: Express.Multer.File,
  ownerType: 'exam_page' | 'submission_page' | 'model_answer',
  examId: number,
  studentId: number | null
): string {
  if (!validateMagicBytes(file.path, file.mimetype)) {
    throw new Error(`الملف "${file.originalname}" تالف أو لا يطابق صيغ الصور وPDF المسموحة.`);
  }
  const fileId = crypto.randomUUID();
  db.prepare(
    `INSERT INTO files (id, storage_filename, original_name, mime_type, byte_size, owner_type, exam_id, student_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    fileId,
    path.basename(file.path),
    file.originalname,
    file.mimetype === 'image/jpg' ? 'image/jpeg' : file.mimetype,
    file.size,
    ownerType,
    examId,
    studentId
  );
  return fileId;
}

function generateUniqueCode(): string {
  const checkStmt = db.prepare('SELECT id FROM access_codes WHERE code = ?');
  for (let i = 0; i < 300; i++) {
    const candidate = String(crypto.randomInt(10000, 100000));
    if (!checkStmt.get(candidate)) return candidate;
  }
  for (let num = 10000; num <= 99999; num++) {
    const candidate = String(num);
    if (!checkStmt.get(candidate)) return candidate;
  }
  throw new Error('استنفدت جميع الأكواد المتاحة.');
}

// ============================================================================
// Public Settings & Health
// ============================================================================
app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.get('/api/public/settings', (_req, res) => {
  const settings = db
    .prepare('SELECT platform_name, school_name, teacher_display_name, updated_at FROM platform_settings WHERE id = 1')
    .get() as { platform_name: string; school_name: string; teacher_display_name: string; updated_at: string } | undefined;

  res.json({
    platformName: settings?.platform_name ?? 'منصة ورقة وقلم للاختبارات',
    schoolName: settings?.school_name ?? 'المدرسة الثانوية النموذجية',
    teacherDisplayName: settings?.teacher_display_name ?? 'المعلم',
  });
});

// ============================================================================
// Teacher Authentication
// ============================================================================
function safeComparePasscode(input: string, expected: string): boolean {
  const inputDigest = crypto.createHash('sha256').update(input).digest();
  const expectedDigest = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(inputDigest, expectedDigest);
}

app.get('/api/teacher/auth-status', (req, res) => {
  const envCode = process.env.TEACHER_ACCESS_CODE?.trim();
  const envConfigured = Boolean(envCode);
  const teacherCount = (db.prepare('SELECT COUNT(*) as c FROM teachers').get() as { c: number }).c;
  const needsSetup = !envConfigured && teacherCount === 0;

  let authenticated = false;
  let teacher: { id: number; username: string; fullName: string } | null = null;
  const header = req.headers.authorization;
  if (header?.startsWith('Bearer ')) {
    const token = header.slice(7).trim();
    const payload = verifySessionToken(token);
    if (payload && payload.role === 'teacher') {
      authenticated = true;
      const row = db
        .prepare('SELECT id, username, full_name FROM teachers WHERE id = ?')
        .get(payload.teacherId) as { id: number; username: string; full_name: string } | undefined;
      const settings = db.prepare('SELECT teacher_display_name FROM platform_settings WHERE id = 1').get() as
        | { teacher_display_name: string }
        | undefined;
      teacher = row
        ? { id: row.id, username: row.username, fullName: row.full_name }
        : { id: 0, username: payload.username, fullName: settings?.teacher_display_name ?? 'المعلم' };
    }
  }

  res.json({ needsSetup, envConfigured, authenticated, teacher });
});

function normalizeCodeInput(raw: unknown): string {
  return String(raw ?? '')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/\s+/g, '')
    .trim();
}

app.post('/api/teacher/setup', (req, res) => {
  try {
    const envCode = process.env.TEACHER_ACCESS_CODE?.trim();
    if (envCode) {
      res.status(409).json({ error: 'كود المعلم مضبوط بالفعل عبر متغيرات البيئة.' });
      return;
    }
    const teacherCount = (db.prepare('SELECT COUNT(*) as c FROM teachers').get() as { c: number }).c;
    if (teacherCount > 0) {
      res.status(409).json({ error: 'تم تعيين كود المعلم مسبقًا، يرجى إدخال الكود للدخول.' });
      return;
    }

    const code = normalizeCodeInput(req.body?.code ?? req.body?.password);
    const settings = db.prepare('SELECT teacher_display_name FROM platform_settings WHERE id = 1').get() as
      | { teacher_display_name: string }
      | undefined;
    const fullName = String(req.body?.fullName ?? '').trim() || settings?.teacher_display_name || 'المعلم';
    const username = 'teacher';

    if (code.length < 4) {
      res.status(400).json({ error: 'يجب أن يكون كود دخول المعلم 4 أحرف أو أرقام على الأقل.' });
      return;
    }

    const passwordHash = hashPassword(code);
    const info = db
      .prepare('INSERT INTO teachers (username, password_hash, full_name) VALUES (?, ?, ?)')
      .run(username, passwordHash, fullName);
    const teacherId = Number(info.lastInsertRowid);

    logActivity('teacher', username, 'تعيين كود المعلم الأولي', 'تم تأمين لوحة تحكم المعلم بكود دخول خاص.');

    const token = signSessionToken({ role: 'teacher', teacherId, username });
    res.json({ token, teacher: { id: teacherId, username, fullName } });
  } catch (err) {
    console.error('Teacher setup error:', err);
    res.status(500).json({ error: 'تعذر حفظ كود المعلم.' });
  }
});

app.post('/api/teacher/login', (req, res) => {
  try {
    const code = normalizeCodeInput(req.body?.code ?? req.body?.password);
    if (!code) {
      res.status(400).json({ error: 'يرجى إدخال كود دخول المعلم.' });
      return;
    }

    const envCode = process.env.TEACHER_ACCESS_CODE?.trim();
    const settings = db.prepare('SELECT teacher_display_name FROM platform_settings WHERE id = 1').get() as
      | { teacher_display_name: string }
      | undefined;

    if (envCode) {
      if (safeComparePasscode(code, envCode)) {
        const token = signSessionToken({ role: 'teacher', teacherId: 0, username: 'teacher' });
        logActivity('teacher', 'teacher', 'تسجيل دخول المعلم', 'دخول ناجح إلى لوحة التحكم');
        res.json({
          token,
          teacher: { id: 0, username: 'teacher', fullName: settings?.teacher_display_name ?? 'المعلم' },
        });
        return;
      }
      res.status(401).json({ error: 'كود دخول المعلم غير صحيح.' });
      return;
    }

    const rows = db
      .prepare('SELECT id, username, password_hash, full_name FROM teachers ORDER BY id ASC')
      .all() as { id: number; username: string; password_hash: string; full_name: string }[];

    const matched = rows.find((r) => verifyPassword(code, r.password_hash));
    if (!matched) {
      res.status(401).json({ error: 'كود دخول المعلم غير صحيح.' });
      return;
    }

    const token = signSessionToken({ role: 'teacher', teacherId: matched.id, username: matched.username });
    logActivity('teacher', matched.username, 'تسجيل دخول المعلم', 'دخول ناجح إلى لوحة التحكم');
    res.json({
      token,
      teacher: {
        id: matched.id,
        username: matched.username,
        fullName: settings?.teacher_display_name ?? matched.full_name,
      },
    });
  } catch (err) {
    console.error('Teacher login error:', err);
    res.status(500).json({ error: 'حدث خطأ أثناء تسجيل الدخول.' });
  }
});

// ============================================================================
// Teacher Settings & Stats & Logs & Supabase SQL Export
// ============================================================================
app.put('/api/teacher/settings', requireTeacher, (req: AuthenticatedRequest, res) => {
  try {
    const platformName = String(req.body?.platformName ?? '').trim();
    const schoolName = String(req.body?.schoolName ?? '').trim();
    const teacherDisplayName = String(req.body?.teacherDisplayName ?? '').trim();
    const newPassword = String(req.body?.newPassword ?? '');

    if (!platformName || platformName.length < 3) {
      res.status(400).json({ error: 'يرجى كتابة اسم صالح للمنصة.' });
      return;
    }

    db.prepare(
      `UPDATE platform_settings
       SET platform_name = ?, school_name = ?, teacher_display_name = ?, updated_at = datetime('now')
       WHERE id = 1`
    ).run(platformName, schoolName || 'المدرسة الثانوية النموذجية', teacherDisplayName || 'المعلم');

    if (newPassword && newPassword.length >= 4 && req.session?.role === 'teacher' && req.session.teacherId > 0) {
      db.prepare('UPDATE teachers SET password_hash = ?, full_name = ? WHERE id = ?').run(
        hashPassword(newPassword),
        teacherDisplayName || 'المعلم',
        req.session.teacherId
      );
    }

    logActivity('teacher', req.session?.role === 'teacher' ? req.session.username : 'teacher', 'تحديث إعدادات المنصة', platformName);
    res.json({
      platformName,
      schoolName: schoolName || 'المدرسة الثانوية النموذجية',
      teacherDisplayName: teacherDisplayName || 'المعلم',
    });
  } catch (err) {
    console.error('Update settings error:', err);
    res.status(500).json({ error: 'تعذر حفظ الإعدادات.' });
  }
});

app.get('/api/teacher/stats', requireTeacher, (_req, res) => {
  try {
    const totalExams = (db.prepare('SELECT COUNT(*) as c FROM exams').get() as { c: number }).c;
    const totalStudents = (db.prepare('SELECT COUNT(*) as c FROM students').get() as { c: number }).c;
    const statusCounts = db
      .prepare('SELECT status, COUNT(*) as c FROM submissions GROUP BY status')
      .all() as { status: string; c: number }[];

    const map = new Map(statusCounts.map((r) => [r.status, r.c]));
    const notStarted = map.get('not_started') ?? 0;
    const started = map.get('started') ?? 0;
    const submitted = map.get('submitted') ?? 0;
    const grading = map.get('grading') ?? 0;
    const graded = map.get('graded') ?? 0;

    const avgRow = db
      .prepare(
        `SELECT AVG(COALESCE(s.manual_final_score, s.total_awarded_score) * 100.0 / NULLIF(e.total_score, 0)) as avg_pct
         FROM submissions s
         JOIN exams e ON e.id = s.exam_id
         WHERE s.status = 'graded'`
      )
      .get() as { avg_pct: number | null };

    const examBreakdown = db
      .prepare(
        `SELECT e.id, e.title, e.subject, e.total_score, c.name as class_name,
                COUNT(s.id) as total_codes,
                SUM(CASE WHEN s.status IN ('submitted', 'grading', 'graded') THEN 1 ELSE 0 END) as received_count,
                SUM(CASE WHEN s.status = 'graded' THEN 1 ELSE 0 END) as graded_count,
                ROUND(AVG(CASE WHEN s.status = 'graded' THEN COALESCE(s.manual_final_score, s.total_awarded_score) END), 2) as avg_score
         FROM exams e
         JOIN classes c ON c.id = e.class_id
         LEFT JOIN submissions s ON s.exam_id = e.id
         GROUP BY e.id
         ORDER BY e.created_at DESC`
      )
      .all();

    const classBreakdown = db
      .prepare(
        `SELECT c.id, c.name, c.grade_level,
                COUNT(DISTINCT st.id) as students_count,
                COUNT(DISTINCT s.id) as total_submissions,
                SUM(CASE WHEN s.status = 'graded' THEN 1 ELSE 0 END) as graded_count,
                ROUND(AVG(CASE WHEN s.status = 'graded' THEN COALESCE(s.manual_final_score, s.total_awarded_score) * 100.0 / NULLIF(e.total_score, 0) END), 1) as avg_percent
         FROM classes c
         LEFT JOIN students st ON st.class_id = c.id
         LEFT JOIN submissions s ON s.student_id = st.id
         LEFT JOIN exams e ON e.id = s.exam_id
         GROUP BY c.id
         ORDER BY c.id ASC`
      )
      .all();

    res.json({
      totalExams,
      totalStudents,
      receivedCount: submitted + grading + graded,
      notUploadedCount: notStarted + started,
      gradingCount: grading,
      gradedCount: graded,
      averagePercent: avgRow?.avg_pct != null ? Math.round(avgRow.avg_pct * 10) / 10 : 0,
      examBreakdown,
      classBreakdown,
    });
  } catch (err) {
    console.error('Stats error:', err);
    res.status(500).json({ error: 'تعذر تحميل الإحصائيات.' });
  }
});

app.get('/api/teacher/activity-logs', requireTeacher, (_req, res) => {
  const logs = db
    .prepare('SELECT id, actor_type, actor_id, action, details, created_at FROM activity_logs ORDER BY id DESC LIMIT 40')
    .all();
  res.json({ logs });
});

app.get('/api/teacher/export-supabase-sql', requireTeacher, (_req, res) => {
  const sqlPath = path.resolve(process.cwd(), 'supabase_schema.sql');
  const guidePath = path.resolve(process.cwd(), 'DEPLOYMENT_GUIDE.md');
  const sql = fs.existsSync(sqlPath) ? fs.readFileSync(sqlPath, 'utf8') : '';
  const guide = fs.existsSync(guidePath) ? fs.readFileSync(guidePath, 'utf8') : '';
  res.json({ sql, guide });
});

// ============================================================================
// Classes & Students & Access Codes
// ============================================================================
app.get('/api/teacher/classes', requireTeacher, (_req, res) => {
  const classes = db
    .prepare(
      `SELECT c.id, c.name, c.grade_level, c.created_at, COUNT(s.id) as student_count
       FROM classes c
       LEFT JOIN students s ON s.class_id = c.id
       GROUP BY c.id
       ORDER BY c.id ASC`
    )
    .all();
  res.json({ classes });
});

app.post('/api/teacher/classes', requireTeacher, (req, res) => {
  try {
    const name = String(req.body?.name ?? '').trim();
    const gradeLevel = String(req.body?.gradeLevel ?? '').trim();
    if (!name || !gradeLevel) {
      res.status(400).json({ error: 'يرجى إدخال اسم الفصل والصف الدراسي.' });
      return;
    }
    const info = db.prepare('INSERT INTO classes (name, grade_level) VALUES (?, ?)').run(name, gradeLevel);
    res.json({ id: Number(info.lastInsertRowid), name, gradeLevel });
  } catch (err) {
    console.error('Create class error:', err);
    res.status(400).json({ error: 'قد يكون اسم الفصل موجودًا بالفعل.' });
  }
});

app.delete('/api/teacher/classes/:id', requireTeacher, (req, res) => {
  try {
    const id = Number(req.params.id);
    db.prepare('DELETE FROM classes WHERE id = ?').run(id);
    res.json({ ok: true });
  } catch (err) {
    console.error('Delete class error:', err);
    res.status(500).json({ error: 'تعذر حذف الفصل الدراسي.' });
  }
});

app.get('/api/teacher/students', requireTeacher, (_req, res) => {
  const students = db
    .prepare(
      `SELECT st.id, st.full_name, st.student_number, st.class_id, c.name as class_name, c.grade_level, st.created_at
       FROM students st
       JOIN classes c ON c.id = st.class_id
       ORDER BY c.id ASC, st.full_name ASC`
    )
    .all();
  res.json({ students });
});

function resolveOrCreateClassId(
  rawClassId: unknown,
  rawClassName?: unknown,
  rawGradeLevel?: unknown
): number | null {
  const classId = Number(rawClassId || 0);
  if (Number.isInteger(classId) && classId > 0) {
    const existingById = db.prepare('SELECT id FROM classes WHERE id = ?').get(classId) as { id: number } | undefined;
    if (existingById) return existingById.id;
  }
  const className = String(rawClassName ?? '').trim();
  if (className) {
    const existingByName = db.prepare('SELECT id FROM classes WHERE name = ?').get(className) as
      | { id: number }
      | undefined;
    if (existingByName) return existingByName.id;
    const gradeLevel = String(rawGradeLevel ?? '').trim() || 'عام';
    const info = db.prepare('INSERT INTO classes (name, grade_level) VALUES (?, ?)').run(className, gradeLevel);
    return Number(info.lastInsertRowid);
  }
  return null;
}

app.post('/api/teacher/students', requireTeacher, (req, res) => {
  try {
    const fullName = String(req.body?.fullName ?? '').trim();
    const studentNumber = String(req.body?.studentNumber ?? '').trim();
    if (!fullName) {
      res.status(400).json({ error: 'يرجى إدخال اسم الطالب.' });
      return;
    }
    const resolvedClassId = resolveOrCreateClassId(req.body?.classId, req.body?.className, req.body?.gradeLevel);
    if (!resolvedClassId) {
      res.status(400).json({ error: 'يرجى إضافة أو اختيار فصل دراسي صالح أولاً.' });
      return;
    }
    const info = db
      .prepare('INSERT INTO students (full_name, class_id, student_number) VALUES (?, ?, ?)')
      .run(fullName, resolvedClassId, studentNumber);
    res.json({ id: Number(info.lastInsertRowid), fullName, classId: resolvedClassId, studentNumber });
  } catch (err) {
    console.error('Create student error:', err);
    res.status(500).json({ error: 'تعذر إضافة الطالب.' });
  }
});

app.post('/api/teacher/students/import', requireTeacher, (req, res) => {
  try {
    const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
    const defaultClassId = Number(req.body?.defaultClassId || 0);
    if (rows.length === 0) {
      res.status(400).json({ error: 'الملف لا يحتوي على بيانات طلاب صالحة.' });
      return;
    }

    let importedCount = 0;
    const findClassByName = db.prepare('SELECT id FROM classes WHERE name = ?');
    const insertClass = db.prepare('INSERT INTO classes (name, grade_level) VALUES (?, ?)');
    const insertStudent = db.prepare('INSERT INTO students (full_name, class_id, student_number) VALUES (?, ?, ?)');

    for (const raw of rows) {
      const fullName = String(raw.fullName ?? raw['اسم الطالب'] ?? raw['الاسم'] ?? raw.name ?? '').trim();
      if (!fullName) continue;
      const studentNumber = String(raw.studentNumber ?? raw['الرقم الأكاديمي'] ?? raw['الرقم'] ?? raw.number ?? '').trim();
      const className = String(raw.className ?? raw['الفصل'] ?? raw.class ?? '').trim();
      const gradeLevel = String(raw.gradeLevel ?? raw['الصف'] ?? 'عام').trim();

      let targetClassId = defaultClassId;
      if (className) {
        const existingClass = findClassByName.get(className) as { id: number } | undefined;
        if (existingClass) {
          targetClassId = existingClass.id;
        } else {
          targetClassId = Number(insertClass.run(className, gradeLevel).lastInsertRowid);
        }
      }
      if (!targetClassId) continue;

      insertStudent.run(fullName, targetClassId, studentNumber);
      importedCount++;
    }

    logActivity('teacher', 'teacher', 'استيراد طلاب من Excel', `تم استيراد ${importedCount} طالب.`);
    res.json({ importedCount });
  } catch (err) {
    console.error('Import students error:', err);
    res.status(500).json({ error: 'تعذر استيراد بيانات الطلاب.' });
  }
});

app.delete('/api/teacher/students/:id', requireTeacher, (req, res) => {
  try {
    const id = Number(req.params.id);
    db.prepare('DELETE FROM students WHERE id = ?').run(id);
    res.json({ ok: true });
  } catch (err) {
    console.error('Delete student error:', err);
    res.status(500).json({ error: 'تعذر حذف الطالب.' });
  }
});

app.get('/api/teacher/codes', requireTeacher, (_req, res) => {
  const codes = db
    .prepare(
      `SELECT ac.id, ac.code, ac.is_active, ac.created_at,
              st.id as student_id, st.full_name as student_name, st.student_number,
              c.id as class_id, c.name as class_name,
              e.id as exam_id, e.title as exam_title, e.subject as exam_subject,
              sub.id as submission_id, sub.status as submission_status,
              COALESCE(sub.manual_final_score, sub.total_awarded_score) as final_score,
              e.total_score
       FROM access_codes ac
       JOIN students st ON st.id = ac.student_id
       JOIN classes c ON c.id = st.class_id
       JOIN exams e ON e.id = ac.exam_id
       LEFT JOIN submissions sub ON sub.access_code_id = ac.id
       ORDER BY ac.id DESC`
    )
    .all();
  res.json({ codes });
});

app.post('/api/teacher/codes/generate', requireTeacher, (req, res) => {
  try {
    const examId = Number(req.body?.examId);
    const studentIds: number[] = Array.isArray(req.body?.studentIds)
      ? req.body.studentIds.map(Number).filter((n: number) => Number.isInteger(n) && n > 0)
      : [];
    const classId = Number(req.body?.classId || 0);

    if (!Number.isInteger(examId) || examId <= 0) {
      res.status(400).json({ error: 'يرجى اختيار الاختبار أولاً.' });
      return;
    }

    const exam = db.prepare('SELECT id, title, subject FROM exams WHERE id = ?').get(examId) as
      | { id: number; title: string; subject: string }
      | undefined;
    if (!exam) {
      res.status(404).json({ error: 'الاختبار المحدد غير موجود.' });
      return;
    }

    let targets: { id: number }[] = [];
    if (studentIds.length > 0) {
      const checkStudent = db.prepare('SELECT id FROM students WHERE id = ?');
      const seen = new Set<number>();
      for (const sid of studentIds) {
        if (seen.has(sid)) continue;
        const found = checkStudent.get(sid) as { id: number } | undefined;
        if (found) {
          seen.add(sid);
          targets.push({ id: found.id });
        }
      }
    } else if (classId > 0) {
      targets = db.prepare('SELECT id FROM students WHERE class_id = ?').all(classId) as { id: number }[];
    }

    if (targets.length === 0) {
      res.status(400).json({ error: 'يرجى تحديد طالب واحد على الأقل أو فصل دراسي يحتوي على طلاب.' });
      return;
    }

    const checkExisting = db.prepare('SELECT id FROM access_codes WHERE student_id = ? AND exam_id = ?');
    const checkSubmission = db.prepare('SELECT id FROM submissions WHERE access_code_id = ?');
    const insertCode = db.prepare('INSERT INTO access_codes (code, student_id, exam_id, is_active) VALUES (?, ?, ?, 1)');
    const insertSubmission = db.prepare(
      `INSERT INTO submissions (access_code_id, exam_id, student_id, status) VALUES (?, ?, ?, 'not_started')`
    );

    let createdCount = 0;
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const t of targets) {
        const existing = checkExisting.get(t.id, examId) as { id: number } | undefined;
        if (existing) {
          if (!checkSubmission.get(existing.id)) {
            insertSubmission.run(existing.id, examId, t.id);
          }
          continue;
        }
        const code = generateUniqueCode();
        const codeRes = insertCode.run(code, t.id, examId);
        const accessCodeId = Number(codeRes.lastInsertRowid);
        insertSubmission.run(accessCodeId, examId, t.id);
        createdCount++;
      }
      db.exec('COMMIT');
    } catch (txErr) {
      db.exec('ROLLBACK');
      throw txErr;
    }

    logActivity('teacher', 'teacher', 'توليد أكواد دخول', `تم إنشاء ${createdCount} كود لاختبار: ${exam.title}`);
    res.json({ createdCount });
  } catch (err) {
    console.error('Generate codes error:', err);
    res.status(500).json({ error: 'تعذر توليد الأكواد.' });
  }
});

app.patch('/api/teacher/codes/:id/toggle', requireTeacher, (req, res) => {
  const id = Number(req.params.id);
  const row = db.prepare('SELECT is_active FROM access_codes WHERE id = ?').get(id) as { is_active: number } | undefined;
  if (!row) {
    res.status(404).json({ error: 'الكود غير موجود.' });
    return;
  }
  const next = row.is_active === 1 ? 0 : 1;
  db.prepare('UPDATE access_codes SET is_active = ? WHERE id = ?').run(next, id);
  res.json({ id, isActive: next === 1 });
});

app.delete('/api/teacher/codes/:id', requireTeacher, (req, res) => {
  const id = Number(req.params.id);
  db.prepare('DELETE FROM access_codes WHERE id = ?').run(id);
  res.json({ ok: true });
});

// ============================================================================
// Exams Management
// ============================================================================
app.get('/api/teacher/exams', requireTeacher, (_req, res) => {
  const exams = db
    .prepare(
      `SELECT e.*, c.name as class_name,
              (SELECT COUNT(*) FROM exam_pages ep WHERE ep.exam_id = e.id) as pages_count,
              (SELECT COUNT(*) FROM submissions s WHERE s.exam_id = e.id) as assigned_count,
              (SELECT COUNT(*) FROM submissions s WHERE s.exam_id = e.id AND s.status IN ('submitted', 'grading', 'graded')) as submitted_count,
              (SELECT COUNT(*) FROM submissions s WHERE s.exam_id = e.id AND s.status = 'graded') as graded_count
       FROM exams e
       JOIN classes c ON c.id = e.class_id
       ORDER BY e.created_at DESC`
    )
    .all();

  const pagesStmt = db.prepare('SELECT * FROM exam_pages WHERE exam_id = ? ORDER BY page_order ASC');
  const enriched = exams.map((ex: Record<string, unknown>) => ({
    ...ex,
    pages: pagesStmt.all(ex.id as number),
  }));
  res.json({ exams: enriched });
});

app.get('/api/teacher/exams/:id', requireTeacher, (req, res) => {
  const id = Number(req.params.id);
  const exam = db
    .prepare(
      `SELECT e.*, c.name as class_name
       FROM exams e
       JOIN classes c ON c.id = e.class_id
       WHERE e.id = ?`
    )
    .get(id);
  if (!exam) {
    res.status(404).json({ error: 'الاختبار غير موجود.' });
    return;
  }
  const pages = db.prepare('SELECT * FROM exam_pages WHERE exam_id = ? ORDER BY page_order ASC').all(id);
  res.json({ exam: { ...exam, pages } });
});

app.post('/api/teacher/exams', requireTeacher, (req, res) => {
  try {
    const title = String(req.body?.title ?? '').trim();
    const subject = String(req.body?.subject ?? '').trim();
    const gradeLevel = String(req.body?.gradeLevel ?? '').trim();
    const resolvedClassId = resolveOrCreateClassId(
      req.body?.classId,
      req.body?.className ?? (Number(req.body?.classId || 0) <= 0 ? gradeLevel || 'الفصل العام' : ''),
      gradeLevel
    );
    const now = new Date();
    const defaultStart = now.toISOString().slice(0, 16);
    const defaultEnd = new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000).toISOString().slice(0, 16);
    const startAt = String(req.body?.startAt ?? '').trim() || defaultStart;
    const endAt = String(req.body?.endAt ?? '').trim() || defaultEnd;
    const durationMinutes = Math.max(5, Number(req.body?.durationMinutes || 60));
    const totalScore = Math.max(1, Number(req.body?.totalScore || 20));
    const instructions = String(req.body?.instructions ?? '').trim();
    const status = req.body?.status === 'draft' ? 'draft' : 'published';

    if (!title || !subject || !resolvedClassId) {
      res.status(400).json({ error: 'يرجى استكمال كافة حقول الاختبار الأساسية واختيار الفصل.' });
      return;
    }

    const info = db
      .prepare(
        `INSERT INTO exams (title, subject, grade_level, class_id, start_at, end_at, duration_minutes, total_score, instructions, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(title, subject, gradeLevel || 'عام', resolvedClassId, startAt, endAt, durationMinutes, totalScore, instructions, status);

    const id = Number(info.lastInsertRowid);
    logActivity('teacher', 'teacher', 'إنشاء اختبار جديد', `${title} (${status === 'published' ? 'منشور' : 'مسودة'})`);
    res.json({ id });
  } catch (err) {
    console.error('Create exam error:', err);
    res.status(500).json({ error: 'تعذر إنشاء الاختبار.' });
  }
});

app.put('/api/teacher/exams/:id', requireTeacher, (req, res) => {
  try {
    const id = Number(req.params.id);
    const existing = db
      .prepare('SELECT id, start_at, end_at, status FROM exams WHERE id = ?')
      .get(id) as { id: number; start_at: string; end_at: string; status: string } | undefined;
    if (!existing) {
      res.status(404).json({ error: 'الاختبار غير موجود.' });
      return;
    }

    const title = String(req.body?.title ?? '').trim();
    const subject = String(req.body?.subject ?? '').trim();
    const gradeLevel = String(req.body?.gradeLevel ?? '').trim();
    const resolvedClassId = resolveOrCreateClassId(
      req.body?.classId,
      req.body?.className ?? (Number(req.body?.classId || 0) <= 0 ? gradeLevel || 'الفصل العام' : ''),
      gradeLevel
    );
    const startAt = String(req.body?.startAt ?? '').trim() || existing.start_at;
    const endAt = String(req.body?.endAt ?? '').trim() || existing.end_at;
    const durationMinutes = Math.max(5, Number(req.body?.durationMinutes || 60));
    const totalScore = Math.max(1, Number(req.body?.totalScore || 20));
    const instructions = String(req.body?.instructions ?? '').trim();
    const status = req.body?.status === 'draft' ? 'draft' : 'published';

    if (!title || !subject || !resolvedClassId) {
      res.status(400).json({ error: 'يرجى استكمال كافة حقول الاختبار الأساسية واختيار الفصل.' });
      return;
    }

    db.prepare(
      `UPDATE exams
       SET title = ?, subject = ?, grade_level = ?, class_id = ?, start_at = ?, end_at = ?,
           duration_minutes = ?, total_score = ?, instructions = ?, status = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(title, subject, gradeLevel || 'عام', resolvedClassId, startAt, endAt, durationMinutes, totalScore, instructions, status, id);

    res.json({ ok: true });
  } catch (err) {
    console.error('Update exam error:', err);
    res.status(500).json({ error: 'تعذر تحديث بيانات الاختبار.' });
  }
});

app.delete('/api/teacher/exams/:id', requireTeacher, (req, res) => {
  try {
    const id = Number(req.params.id);
    db.prepare('DELETE FROM exams WHERE id = ?').run(id);
    res.json({ ok: true });
  } catch (err) {
    console.error('Delete exam error:', err);
    res.status(500).json({ error: 'تعذر حذف الاختبار.' });
  }
});

app.post('/api/teacher/exams/:id/pages', requireTeacher, upload.array('files', 20), (req, res) => {
  const uploadedFiles = (req.files as Express.Multer.File[]) || [];
  try {
    const examId = Number(req.params.id);
    const exam = db.prepare('SELECT id FROM exams WHERE id = ?').get(examId);
    if (!exam) {
      cleanupFiles(uploadedFiles);
      res.status(404).json({ error: 'الاختبار غير موجود.' });
      return;
    }

    const maxOrderRow = db
      .prepare('SELECT COALESCE(MAX(page_order), 0) as max_order FROM exam_pages WHERE exam_id = ?')
      .get(examId) as { max_order: number };
    let order = maxOrderRow.max_order;

    const inserted = [];
    for (const file of uploadedFiles) {
      order += 1;
      const fileId = registerUploadedFile(file, 'exam_page', examId, null);
      const info = db
        .prepare('INSERT INTO exam_pages (exam_id, page_order, file_id, original_name, mime_type) VALUES (?, ?, ?, ?, ?)')
        .run(examId, order, fileId, file.originalname, file.mimetype === 'image/jpg' ? 'image/jpeg' : file.mimetype);
      inserted.push({ id: Number(info.lastInsertRowid), page_order: order, file_id: fileId, original_name: file.originalname });
    }

    res.json({ pages: inserted });
  } catch (err) {
    cleanupFiles(uploadedFiles);
    console.error('Upload exam pages error:', err);
    res.status(400).json({ error: err instanceof Error ? err.message : 'فشل رفع صفحات الأسئلة.' });
  }
});

app.put('/api/teacher/exams/:id/pages/reorder', requireTeacher, (req, res) => {
  const examId = Number(req.params.id);
  const pageIds: number[] = Array.isArray(req.body?.pageIds) ? req.body.pageIds.map(Number) : [];
  const updateStmt = db.prepare('UPDATE exam_pages SET page_order = ? WHERE id = ? AND exam_id = ?');
  pageIds.forEach((pageId, index) => {
    updateStmt.run(index + 1, pageId, examId);
  });
  res.json({ ok: true });
});

app.delete('/api/teacher/exams/:examId/pages/:pageId', requireTeacher, (req, res) => {
  const examId = Number(req.params.examId);
  const pageId = Number(req.params.pageId);
  db.prepare('DELETE FROM exam_pages WHERE id = ? AND exam_id = ?').run(pageId, examId);
  const remaining = db.prepare('SELECT id FROM exam_pages WHERE exam_id = ? ORDER BY page_order ASC').all(examId) as { id: number }[];
  const updateStmt = db.prepare('UPDATE exam_pages SET page_order = ? WHERE id = ?');
  remaining.forEach((row, idx) => updateStmt.run(idx + 1, row.id));
  res.json({ ok: true });
});

app.post('/api/teacher/exams/:examId/pages/:pageId/replace', requireTeacher, upload.single('file'), (req, res) => {
  const file = req.file;
  try {
    const examId = Number(req.params.examId);
    const pageId = Number(req.params.pageId);
    if (!file) {
      res.status(400).json({ error: 'لم يتم إرفاق ملف بديل.' });
      return;
    }
    const page = db.prepare('SELECT id FROM exam_pages WHERE id = ? AND exam_id = ?').get(pageId, examId);
    if (!page) {
      cleanupFiles([file]);
      res.status(404).json({ error: 'الصفحة غير موجودة.' });
      return;
    }
    const fileId = registerUploadedFile(file, 'exam_page', examId, null);
    db.prepare('UPDATE exam_pages SET file_id = ?, original_name = ?, mime_type = ? WHERE id = ?').run(
      fileId,
      file.originalname,
      file.mimetype === 'image/jpg' ? 'image/jpeg' : file.mimetype,
      pageId
    );
    res.json({ ok: true, fileId });
  } catch (err) {
    if (file) cleanupFiles([file]);
    res.status(400).json({ error: err instanceof Error ? err.message : 'تعذر استبدال الصفحة.' });
  }
});

app.post('/api/teacher/exams/:id/model-answer', requireTeacher, upload.single('file'), (req, res) => {
  const file = req.file;
  try {
    const examId = Number(req.params.id);
    if (!file) {
      res.status(400).json({ error: 'يرجى اختيار ملف نموذج الإجابة.' });
      return;
    }
    const exam = db.prepare('SELECT id FROM exams WHERE id = ?').get(examId);
    if (!exam) {
      cleanupFiles([file]);
      res.status(404).json({ error: 'الاختبار غير موجود.' });
      return;
    }
    const fileId = registerUploadedFile(file, 'model_answer', examId, null);
    const mime = file.mimetype === 'image/jpg' ? 'image/jpeg' : file.mimetype;
    db.prepare(
      `UPDATE exams SET model_answer_file_id = ?, model_answer_name = ?, model_answer_mime = ?, updated_at = datetime('now') WHERE id = ?`
    ).run(fileId, file.originalname, mime, examId);
    res.json({ modelAnswerFileId: fileId, modelAnswerName: file.originalname, modelAnswerMime: mime });
  } catch (err) {
    if (file) cleanupFiles([file]);
    res.status(400).json({ error: err instanceof Error ? err.message : 'تعذر رفع نموذج الإجابة.' });
  }
});

app.delete('/api/teacher/exams/:id/model-answer', requireTeacher, (req, res) => {
  const examId = Number(req.params.id);
  db.prepare(
    `UPDATE exams SET model_answer_file_id = NULL, model_answer_name = NULL, model_answer_mime = NULL, updated_at = datetime('now') WHERE id = ?`
  ).run(examId);
  res.json({ ok: true });
});

// ============================================================================
// Submissions Tracking & Interactive Grading
// ============================================================================
app.get('/api/teacher/submissions', requireTeacher, (_req, res) => {
  const submissions = db
    .prepare(
      `SELECT sub.*, ac.code, ac.is_active as code_active,
              st.full_name as student_name, st.student_number,
              c.name as class_name,
              e.title as exam_title, e.subject as exam_subject, e.total_score,
              (SELECT COUNT(*) FROM submission_pages sp WHERE sp.submission_id = sub.id) as pages_count
       FROM submissions sub
       JOIN access_codes ac ON ac.id = sub.access_code_id
       JOIN students st ON st.id = sub.student_id
       JOIN classes c ON c.id = st.class_id
       JOIN exams e ON e.id = sub.exam_id
       ORDER BY
         CASE sub.status
           WHEN 'submitted' THEN 1
           WHEN 'grading' THEN 2
           WHEN 'started' THEN 3
           WHEN 'not_started' THEN 4
           ELSE 5
         END,
         sub.updated_at DESC`
    )
    .all();
  res.json({ submissions });
});

app.get('/api/teacher/submissions/:id', requireTeacher, (req, res) => {
  const id = Number(req.params.id);
  const sub = db
    .prepare(
      `SELECT sub.*, ac.code, st.full_name as student_name, st.student_number,
              c.name as class_name,
              e.title as exam_title, e.subject as exam_subject, e.total_score,
              e.model_answer_file_id, e.model_answer_name, e.model_answer_mime
       FROM submissions sub
       JOIN access_codes ac ON ac.id = sub.access_code_id
       JOIN students st ON st.id = sub.student_id
       JOIN classes c ON c.id = st.class_id
       JOIN exams e ON e.id = sub.exam_id
       WHERE sub.id = ?`
    )
    .get(id) as Record<string, unknown> | undefined;

  if (!sub) {
    res.status(404).json({ error: 'التسليم غير موجود.' });
    return;
  }

  // If currently submitted, transition to grading and notify student
  if (sub.status === 'submitted') {
    db.prepare(`UPDATE submissions SET status = 'grading', updated_at = datetime('now') WHERE id = ?`).run(id);
    db.prepare(
      `INSERT INTO student_notifications (student_id, exam_id, title, message, type)
       VALUES (?, ?, 'بدأ المعلم تصحيح إجابتك', ?, 'grading')`
    ).run(
      sub.student_id as number,
      sub.exam_id as number,
      `بدأ المعلم مراجعة وتصحيح إجابتك في اختبار "${sub.exam_title}".`
    );
    sub.status = 'grading';
  }

  const pages = db
    .prepare('SELECT * FROM submission_pages WHERE submission_id = ? ORDER BY page_order ASC')
    .all(id);
  const questionGrades = db
    .prepare('SELECT * FROM question_grades WHERE submission_id = ? ORDER BY question_number ASC')
    .all(id);

  res.json({ submission: sub, pages, questionGrades });
});

app.patch('/api/teacher/submissions/:id/resubmit', requireTeacher, (req, res) => {
  const id = Number(req.params.id);
  const allow = req.body?.allowResubmit ? 1 : 0;
  const sub = db.prepare('SELECT student_id, exam_id FROM submissions WHERE id = ?').get(id) as
    | { student_id: number; exam_id: number }
    | undefined;
  if (!sub) {
    res.status(404).json({ error: 'التسليم غير موجود.' });
    return;
  }

  db.prepare(`UPDATE submissions SET allow_resubmit = ?, updated_at = datetime('now') WHERE id = ?`).run(allow, id);
  if (allow === 1) {
    db.prepare(
      `INSERT INTO student_notifications (student_id, exam_id, title, message, type)
       VALUES (?, ?, 'تم السماح بإعادة رفع الإجابة', 'سمح لك المعلم بإعادة تصوير ورفع أوراق إجابتك من جديد.', 'resubmit')`
    ).run(sub.student_id, sub.exam_id);
  }
  logActivity('teacher', 'teacher', allow ? 'تفعيل إعادة الرفع' : 'إلغاء إعادة الرفع', `تسليم رقم #${id}`);
  res.json({ allowResubmit: allow === 1 });
});

app.put('/api/teacher/submissions/:id/grade', requireTeacher, (req, res) => {
  try {
    const id = Number(req.params.id);
    const sub = db
      .prepare(
        `SELECT sub.*, e.title as exam_title, e.total_score
         FROM submissions sub
         JOIN exams e ON e.id = sub.exam_id
         WHERE sub.id = ?`
      )
      .get(id) as { id: number; student_id: number; exam_id: number; exam_title: string; total_score: number } | undefined;

    if (!sub) {
      res.status(404).json({ error: 'التسليم غير موجود.' });
      return;
    }

    const pageAnnotations: { pageId: number; annotationsJson: string }[] = Array.isArray(req.body?.pageAnnotations)
      ? req.body.pageAnnotations
      : [];
    const questionGrades: {
      questionNumber: number;
      questionLabel: string;
      maxScore: number;
      awardedScore: number;
      note: string;
    }[] = Array.isArray(req.body?.questionGrades) ? req.body.questionGrades : [];
    const generalFeedback = String(req.body?.generalFeedback ?? '');
    const manualFinalScore =
      req.body?.manualFinalScore !== null && req.body?.manualFinalScore !== undefined && req.body?.manualFinalScore !== ''
        ? Number(req.body.manualFinalScore)
        : null;
    const approve = Boolean(req.body?.approve);

    const updatePage = db.prepare('UPDATE submission_pages SET annotations_json = ? WHERE id = ? AND submission_id = ?');
    for (const pa of pageAnnotations) {
      updatePage.run(typeof pa.annotationsJson === 'string' ? pa.annotationsJson : JSON.stringify(pa.annotationsJson), Number(pa.pageId), id);
    }

    db.prepare('DELETE FROM question_grades WHERE submission_id = ?').run(id);
    const insertQG = db.prepare(
      'INSERT INTO question_grades (submission_id, question_number, question_label, max_score, awarded_score, note) VALUES (?, ?, ?, ?, ?, ?)'
    );
    let sumAwarded = 0;
    for (const qg of questionGrades) {
      const awarded = Math.max(0, Number(qg.awardedScore || 0));
      const maxS = Math.max(0, Number(qg.maxScore || 0));
      sumAwarded += awarded;
      insertQG.run(
        id,
        Number(qg.questionNumber || 1),
        String(qg.questionLabel || `السؤال ${qg.questionNumber}`),
        maxS,
        awarded,
        String(qg.note || '')
      );
    }

    const nextStatus = approve ? 'graded' : 'grading';
    const finalDisplayScore = manualFinalScore !== null ? manualFinalScore : Math.round(sumAwarded * 100) / 100;

    if (approve) {
      db.prepare(
        `UPDATE submissions
         SET status = 'graded', graded_at = COALESCE(graded_at, datetime('now')),
             total_awarded_score = ?, manual_final_score = ?, general_feedback = ?, allow_resubmit = 0,
             updated_at = datetime('now')
         WHERE id = ?`
      ).run(Math.round(sumAwarded * 100) / 100, manualFinalScore, generalFeedback, id);

      db.prepare(
        `INSERT INTO student_notifications (student_id, exam_id, title, message, type)
         VALUES (?, ?, 'تم اعتماد التصحيح وإرسال النتيجة', ?, 'graded')`
      ).run(
        sub.student_id,
        sub.exam_id,
        `تم تصحيح اختبار "${sub.exam_title}"، درجتك النهائية هي ${finalDisplayScore} من ${sub.total_score}.`
      );
      logActivity('teacher', 'teacher', 'اعتماد تصحيح وإرسال النتيجة', `تسليم #${id} — الدرجة: ${finalDisplayScore}/${sub.total_score}`);
    } else {
      db.prepare(
        `UPDATE submissions
         SET status = 'grading', total_awarded_score = ?, manual_final_score = ?, general_feedback = ?, updated_at = datetime('now')
         WHERE id = ?`
      ).run(Math.round(sumAwarded * 100) / 100, manualFinalScore, generalFeedback, id);
    }

    res.json({
      ok: true,
      status: nextStatus,
      totalAwardedScore: Math.round(sumAwarded * 100) / 100,
      finalScore: finalDisplayScore,
    });
  } catch (err) {
    console.error('Save grading error:', err);
    res.status(500).json({ error: 'تعذر حفظ بيانات التصحيح.' });
  }
});

// ============================================================================
// Student Portal Endpoints (Code-Authenticated & Isolated)
// ============================================================================
function buildStudentSessionPayload(studentId: number, activeAccessCodeId: number) {
  const student = db
    .prepare(
      `SELECT st.id, st.full_name, st.student_number, c.name as class_name, c.grade_level
       FROM students st
       JOIN classes c ON c.id = st.class_id
       WHERE st.id = ?`
    )
    .get(studentId) as { id: number; full_name: string; student_number: string; class_name: string; grade_level: string };

  const exams = db
    .prepare(
      `SELECT e.id, e.title, e.subject, e.grade_level, e.start_at, e.end_at, e.duration_minutes,
              e.total_score, e.instructions, e.model_answer_file_id, e.model_answer_name, e.model_answer_mime,
              ac.id as access_code_id, ac.code,
              sub.id as submission_id, sub.status as submission_status, sub.started_at, sub.submitted_at,
              sub.graded_at, sub.total_awarded_score, sub.manual_final_score, sub.general_feedback, sub.allow_resubmit
       FROM access_codes ac
       JOIN exams e ON e.id = ac.exam_id
       LEFT JOIN submissions sub ON sub.access_code_id = ac.id
       WHERE ac.student_id = ? AND ac.is_active = 1 AND e.status = 'published'
       ORDER BY (ac.id = ?) DESC, e.start_at DESC`
    )
    .all(studentId, activeAccessCodeId) as Record<string, unknown>[];

  const examPagesStmt = db.prepare('SELECT id, page_order, file_id, original_name, mime_type FROM exam_pages WHERE exam_id = ? ORDER BY page_order ASC');
  const subPagesStmt = db.prepare('SELECT id, page_order, file_id, original_name, mime_type, rotation, annotations_json FROM submission_pages WHERE submission_id = ? ORDER BY page_order ASC');
  const qGradesStmt = db.prepare('SELECT question_number, question_label, max_score, awarded_score, note FROM question_grades WHERE submission_id = ? ORDER BY question_number ASC');

  const enrichedExams = exams.map((ex) => {
    const isGraded = ex.submission_status === 'graded';
    return {
      ...ex,
      // Only expose model answer after grading is published!
      model_answer_file_id: isGraded ? ex.model_answer_file_id : null,
      model_answer_name: isGraded ? ex.model_answer_name : null,
      model_answer_mime: isGraded ? ex.model_answer_mime : null,
      examPages: examPagesStmt.all(ex.id as number),
      submissionPages: ex.submission_id ? subPagesStmt.all(ex.submission_id as number) : [],
      questionGrades: isGraded && ex.submission_id ? qGradesStmt.all(ex.submission_id as number) : [],
    };
  });

  const notifications = db
    .prepare('SELECT * FROM student_notifications WHERE student_id = ? ORDER BY id DESC LIMIT 20')
    .all(studentId);

  return { student, exams: enrichedExams, notifications };
}

app.post('/api/student/login', (req, res) => {
  try {
    const code = normalizeCodeInput(req.body?.code).toUpperCase();
    if (!code) {
      res.status(400).json({ error: 'يرجى إدخال كود الاختبار الخاص بك.' });
      return;
    }

    const row = db
      .prepare(
        `SELECT ac.id as access_code_id, ac.student_id, ac.exam_id, ac.is_active, e.status as exam_status
         FROM access_codes ac
         JOIN exams e ON e.id = ac.exam_id
         WHERE UPPER(ac.code) = ?`
      )
      .get(code) as { access_code_id: number; student_id: number; exam_id: number; is_active: number; exam_status: string } | undefined;

    if (!row) {
      res.status(404).json({ error: 'كود الدخول غير صحيح. تأكد من الكود أو راجع معلمك.' });
      return;
    }
    if (row.is_active !== 1) {
      res.status(403).json({ error: 'تم إيقاف هذا الكود مؤقتًا من قِبل المعلم.' });
      return;
    }
    if (row.exam_status !== 'published') {
      res.status(403).json({ error: 'هذا الاختبار لم يُنشر بعد من قِبل المعلم.' });
      return;
    }

    const token = signSessionToken({
      role: 'student',
      studentId: row.student_id,
      accessCodeId: row.access_code_id,
    });

    const data = buildStudentSessionPayload(row.student_id, row.access_code_id);
    res.json({ token, activeExamId: row.exam_id, ...data });
  } catch (err) {
    console.error('Student login error:', err);
    res.status(500).json({ error: 'تعذر التحقق من الكود.' });
  }
});

app.get('/api/student/session', requireStudent, (req: AuthenticatedRequest, res) => {
  const session = req.session!;
  if (session.role !== 'student') {
    res.status(403).json({ error: 'غير مصرح.' });
    return;
  }
  const data = buildStudentSessionPayload(session.studentId, session.accessCodeId);
  res.json(data);
});

app.post('/api/student/exams/:examId/start', requireStudent, (req: AuthenticatedRequest, res) => {
  const session = req.session!;
  if (session.role !== 'student') return;
  const examId = Number(req.params.examId);
  const sub = db
    .prepare(
      `SELECT sub.id, sub.status FROM submissions sub
       JOIN access_codes ac ON ac.id = sub.access_code_id
       WHERE sub.student_id = ? AND sub.exam_id = ? AND ac.is_active = 1`
    )
    .get(session.studentId, examId) as { id: number; status: string } | undefined;

  if (!sub) {
    res.status(404).json({ error: 'لا تملك صلاحية الوصول لهذا الاختبار.' });
    return;
  }
  if (sub.status === 'not_started') {
    db.prepare(
      `UPDATE submissions SET status = 'started', started_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`
    ).run(sub.id);
    logActivity('student', String(session.studentId), 'بدء الاختبار', `اختبار #${examId}`);
  }
  res.json({ ok: true });
});

app.post('/api/student/exams/:examId/submit', requireStudent, upload.array('files', 20), (req: AuthenticatedRequest, res) => {
  const uploadedFiles = (req.files as Express.Multer.File[]) || [];
  try {
    const session = req.session!;
    if (session.role !== 'student') {
      cleanupFiles(uploadedFiles);
      return;
    }
    const examId = Number(req.params.examId);
    if (uploadedFiles.length === 0) {
      res.status(400).json({ error: 'يرجى إرفاق صورة واحدة أو ملف PDF على الأقل لإجابتك.' });
      return;
    }

    const sub = db
      .prepare(
        `SELECT sub.id, sub.status, sub.allow_resubmit, e.title as exam_title
         FROM submissions sub
         JOIN access_codes ac ON ac.id = sub.access_code_id
         JOIN exams e ON e.id = sub.exam_id
         WHERE sub.student_id = ? AND sub.exam_id = ? AND ac.is_active = 1 AND e.status = 'published'`
      )
      .get(session.studentId, examId) as
      | { id: number; status: string; allow_resubmit: number; exam_title: string }
      | undefined;

    if (!sub) {
      cleanupFiles(uploadedFiles);
      res.status(404).json({ error: 'الاختبار غير متاح لحسابك.' });
      return;
    }

    if ((sub.status === 'submitted' || sub.status === 'grading' || sub.status === 'graded') && sub.allow_resubmit !== 1) {
      cleanupFiles(uploadedFiles);
      res.status(403).json({ error: 'تم إرسال إجابتك مسبقًا ولا يمكن التعديل إلا بإذن المعلم.' });
      return;
    }

    let rotations: number[] = [];
    try {
      const parsed = JSON.parse(String(req.body?.rotations ?? '[]'));
      if (Array.isArray(parsed)) rotations = parsed.map((n) => ([0, 90, 180, 270].includes(Number(n)) ? Number(n) : 0));
    } catch {
      rotations = [];
    }

    // Replace previous pages if resubmitting
    db.prepare('DELETE FROM submission_pages WHERE submission_id = ?').run(sub.id);

    const insertPage = db.prepare(
      `INSERT INTO submission_pages (submission_id, page_order, file_id, original_name, mime_type, rotation, annotations_json)
       VALUES (?, ?, ?, ?, ?, ?, '[]')`
    );

    uploadedFiles.forEach((file, idx) => {
      const fileId = registerUploadedFile(file, 'submission_page', examId, session.studentId);
      const mime = file.mimetype === 'image/jpg' ? 'image/jpeg' : file.mimetype;
      insertPage.run(sub.id, idx + 1, fileId, file.originalname, mime, rotations[idx] ?? 0);
    });

    db.prepare(
      `UPDATE submissions
       SET status = 'submitted',
           started_at = COALESCE(started_at, datetime('now')),
           submitted_at = datetime('now'),
           allow_resubmit = 0,
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(sub.id);

    db.prepare(
      `INSERT INTO student_notifications (student_id, exam_id, title, message, type)
       VALUES (?, ?, 'تم استلام إجابتك بنجاح', ?, 'received')`
    ).run(
      session.studentId,
      examId,
      `تم استلام ${uploadedFiles.length} صفحة/ملف لإجابتك في اختبار "${sub.exam_title}" بنجاح.`
    );

    logActivity('student', String(session.studentId), 'إرسال إجابة الطالب', `اختبار #${examId} (${uploadedFiles.length} ملف)`);
    res.json({ ok: true, message: 'تم استلام إجابتك بنجاح' });
  } catch (err) {
    cleanupFiles(uploadedFiles);
    console.error('Student submit error:', err);
    res.status(400).json({ error: err instanceof Error ? err.message : 'تعذر إرسال الإجابة.' });
  }
});

app.post('/api/student/notifications/mark-read', requireStudent, (req: AuthenticatedRequest, res) => {
  const session = req.session!;
  if (session.role === 'student') {
    db.prepare('UPDATE student_notifications SET is_read = 1 WHERE student_id = ?').run(session.studentId);
  }
  res.json({ ok: true });
});

// ============================================================================
// Protected Media & File Streaming (Zero Public Exposure)
// ============================================================================
app.get('/api/files/:fileId', requireAnyAuth, (req: AuthenticatedRequest, res) => {
  try {
    const fileId = String(req.params.fileId);
    const fileRow = db
      .prepare('SELECT * FROM files WHERE id = ?')
      .get(fileId) as
      | {
          id: string;
          storage_filename: string;
          original_name: string;
          mime_type: string;
          owner_type: 'exam_page' | 'submission_page' | 'model_answer';
          exam_id: number | null;
          student_id: number | null;
        }
      | undefined;

    if (!fileRow) {
      res.status(404).json({ error: 'الملف غير موجود.' });
      return;
    }

    const session = req.session!;
    if (session.role === 'student') {
      if (fileRow.owner_type === 'submission_page') {
        if (fileRow.student_id !== session.studentId) {
          res.status(403).json({ error: 'غير مصرح لك بمشاهدة إجابة طالب آخر.' });
          return;
        }
      } else if (fileRow.owner_type === 'exam_page') {
        const hasAccess = db
          .prepare(
            `SELECT ac.id FROM access_codes ac
             JOIN exams e ON e.id = ac.exam_id
             WHERE ac.student_id = ? AND ac.exam_id = ? AND ac.is_active = 1 AND e.status = 'published'`
          )
          .get(session.studentId, fileRow.exam_id);
        if (!hasAccess) {
          res.status(403).json({ error: 'غير مصرح لك بمشاهدة هذا الاختبار.' });
          return;
        }
      } else if (fileRow.owner_type === 'model_answer') {
        const isGraded = db
          .prepare(
            `SELECT sub.id FROM submissions sub
             JOIN access_codes ac ON ac.id = sub.access_code_id
             WHERE sub.student_id = ? AND sub.exam_id = ? AND ac.is_active = 1 AND sub.status = 'graded'`
          )
          .get(session.studentId, fileRow.exam_id);
        if (!isGraded) {
          res.status(403).json({ error: 'نموذج الإجابة متاح فقط بعد اعتماد التصحيح.' });
          return;
        }
      }
    }

    const safePath = resolveSafeUploadPath(fileRow.storage_filename);
    if (!safePath || !fs.existsSync(safePath)) {
      res.status(404).json({ error: 'تعذر العثور على الملف على الخادم.' });
      return;
    }

    res.setHeader('Content-Type', fileRow.mime_type);
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(fileRow.original_name)}`);
    fs.createReadStream(safePath).pipe(res);
  } catch (err) {
    console.error('File stream error:', err);
    res.status(500).json({ error: 'تعذر تحميل الملف.' });
  }
});

// Handle Multer errors cleanly
app.use((err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      res.status(400).json({ error: 'حجم الملف يتجاوز الحد الأقصى المسموح (15 ميجابايت).' });
      return;
    }
    res.status(400).json({ error: 'حدث خطأ أثناء رفع الملفات.' });
    return;
  }
  if (err instanceof Error && err.message) {
    res.status(400).json({ error: err.message });
    return;
  }
  next(err);
});
