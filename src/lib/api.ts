// In-memory session tokens (never persisted in localStorage/sessionStorage for security)
let teacherToken: string | null = null;
let studentToken: string | null = null;
let onTeacherAuthExpired: (() => void) | null = null;

export function setOnTeacherAuthExpired(cb: (() => void) | null) {
  onTeacherAuthExpired = cb;
}

export function setTeacherToken(token: string | null) {
  teacherToken = token;
}

export function getTeacherToken(): string | null {
  return teacherToken;
}

export function setStudentToken(token: string | null) {
  studentToken = token;
}

export function getStudentToken(): string | null {
  return studentToken;
}

export async function apiRequest<T>(
  url: string,
  options: RequestInit & { authMode?: 'teacher' | 'student' | 'none' } = {}
): Promise<T> {
  const { authMode = 'none', headers: customHeaders, body, ...rest } = options;
  const headers = new Headers(customHeaders);

  const token = authMode === 'teacher' ? teacherToken : authMode === 'student' ? studentToken : null;
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  if (typeof body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, { ...rest, headers, body });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (authMode === 'teacher' && (res.status === 401 || res.status === 403)) {
      teacherToken = null;
      onTeacherAuthExpired?.();
    }
    throw new Error((data as { error?: string }).error || 'حدث خطأ غير متوقع في الخادم.');
  }
  return data as T;
}

export async function fetchProtectedFileBlob(
  fileId: string,
  authMode: 'teacher' | 'student'
): Promise<{ blob: Blob; url: string; mimeType: string }> {
  const token = authMode === 'teacher' ? teacherToken : studentToken;
  if (!token) {
    throw new Error('غير مصرح بالوصول إلى الملف.');
  }
  const res = await fetch(`/api/files/${encodeURIComponent(fileId)}`, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error((err as { error?: string }).error || 'تعذر تحميل الملف المحمي.');
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  return { blob, url, mimeType: blob.type };
}
