import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Request, Response, NextFunction } from 'express';
import { db, UPLOADS_DIR } from './db.ts';

let cachedDbSecret: string | null = null;

function getSessionSecret(): string | Buffer {
  const envSecret = process.env.TEACHER_SESSION_SECRET?.trim();
  if (envSecret && envSecret.length > 0) {
    return crypto.createHash('sha256').update(envSecret).digest();
  }
  if (cachedDbSecret) {
    return cachedDbSecret;
  }
  try {
    const row = db.prepare("SELECT value FROM app_config WHERE key = 'session_secret'").get() as
      | { value: string }
      | undefined;
    if (row && row.value.length >= 32) {
      cachedDbSecret = row.value;
      return row.value;
    }
    const generated = crypto.randomBytes(32).toString('hex');
    db.prepare("INSERT OR IGNORE INTO app_config (key, value) VALUES ('session_secret', ?)").run(generated);
    const saved = db.prepare("SELECT value FROM app_config WHERE key = 'session_secret'").get() as
      | { value: string }
      | undefined;
    cachedDbSecret = saved?.value || generated;
    return cachedDbSecret;
  } catch {
    cachedDbSecret = crypto.randomBytes(32).toString('hex');
    return cachedDbSecret;
  }
}

export interface TeacherTokenPayload {
  role: 'teacher';
  teacherId: number;
  username: string;
  exp: number;
}

export interface StudentTokenPayload {
  role: 'student';
  studentId: number;
  accessCodeId: number;
  exp: number;
}

export type SessionPayload = TeacherTokenPayload | StudentTokenPayload;

export interface AuthenticatedRequest extends Request {
  session?: SessionPayload;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  try {
    const keyBuf = Buffer.from(keyHex, 'hex');
    const derivedBuf = crypto.scryptSync(password, salt, 64);
    if (keyBuf.length !== derivedBuf.length) return false;
    return crypto.timingSafeEqual(keyBuf, derivedBuf);
  } catch {
    return false;
  }
}

export function signSessionToken(payload: Omit<TeacherTokenPayload, 'exp'> | Omit<StudentTokenPayload, 'exp'>): string {
  const fullPayload: SessionPayload = {
    ...payload,
    exp: Date.now() + 12 * 60 * 60 * 1000, // 12 hours
  } as SessionPayload;
  const encoded = Buffer.from(JSON.stringify(fullPayload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  const expectedSig = crypto.createHmac('sha256', getSessionSecret()).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function extractBearer(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice('Bearer '.length).trim();
  return token.length > 0 ? token : null;
}

export function requireTeacher(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const token = extractBearer(req);
  if (!token) {
    res.status(401).json({ error: 'يلزم تسجيل دخول المعلم أولاً.' });
    return;
  }
  const payload = verifySessionToken(token);
  if (!payload || payload.role !== 'teacher') {
    res.status(403).json({ error: 'صلاحية الوصول مقتصرة على المعلم فقط.' });
    return;
  }
  req.session = payload;
  next();
}

export function requireStudent(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const token = extractBearer(req);
  if (!token) {
    res.status(401).json({ error: 'يلزم الدخول بكود الطالب أولاً.' });
    return;
  }
  const payload = verifySessionToken(token);
  if (!payload || payload.role !== 'student') {
    res.status(403).json({ error: 'جلسة الطالب غير صالحة.' });
    return;
  }
  // Verify access code is still active
  const codeRow = db
    .prepare('SELECT is_active FROM access_codes WHERE id = ? AND student_id = ?')
    .get(payload.accessCodeId, payload.studentId) as { is_active: number } | undefined;
  if (!codeRow || codeRow.is_active !== 1) {
    res.status(403).json({ error: 'تم إيقاف كود الدخول الخاص بك، يرجى مراجعة المعلم.' });
    return;
  }
  req.session = payload;
  next();
}

export function requireAnyAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const token = extractBearer(req);
  if (!token) {
    res.status(401).json({ error: 'غير مصرح بالوصول.' });
    return;
  }
  const payload = verifySessionToken(token);
  if (!payload) {
    res.status(401).json({ error: 'انتهت صلاحية الجلسة.' });
    return;
  }
  req.session = payload;
  next();
}

export function validateMagicBytes(filePath: string, mimeType: string): boolean {
  try {
    const fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(8);
    const bytesRead = fs.readSync(fd, buf, 0, 8, 0);
    fs.closeSync(fd);
    if (bytesRead < 4) return false;

    if (mimeType === 'image/jpeg' || mimeType === 'image/jpg') {
      return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    }
    if (mimeType === 'image/png') {
      return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
    }
    if (mimeType === 'application/pdf') {
      return buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46;
    }
    return false;
  } catch {
    return false;
  }
}

export function resolveSafeUploadPath(storageFilename: string): string | null {
  const cleanName = path.basename(storageFilename);
  const resolved = path.resolve(UPLOADS_DIR, cleanName);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep)) {
    return null;
  }
  return resolved;
}

export function logActivity(actorType: 'teacher' | 'student' | 'system', actorId: string, action: string, details: string) {
  db.prepare(
    'INSERT INTO activity_logs (actor_type, actor_id, action, details) VALUES (?, ?, ?, ?)'
  ).run(actorType, actorId, action, details);
}
