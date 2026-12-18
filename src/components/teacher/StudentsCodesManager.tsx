import { useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  Ban,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  KeyRound,
  Plus,
  Printer,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiRequest } from '../../lib/api.ts';
import type { AccessCodeRecord, ClassRoom, ExamRecord, StudentRecord } from '../../types.ts';
import { StatusLabel } from '../StatusLabel.tsx';

export function StudentsCodesManager({ platformName }: { platformName: string }) {
  const [classes, setClasses] = useState<ClassRoom[]>([]);
  const [students, setStudents] = useState<StudentRecord[]>([]);
  const [exams, setExams] = useState<ExamRecord[]>([]);
  const [codes, setCodes] = useState<AccessCodeRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Add Class
  const [newClassName, setNewClassName] = useState('');
  const [newClassGrade, setNewClassGrade] = useState('');

  // Add Student
  const [newStudentName, setNewStudentName] = useState('');
  const [newStudentNumber, setNewStudentNumber] = useState('');
  const [newStudentClassId, setNewStudentClassId] = useState<number>(0);

  // Generate Codes
  const [genExamId, setGenExamId] = useState<number>(0);
  const [genMode, setGenMode] = useState<'class' | 'single'>('class');
  const [genClassId, setGenClassId] = useState<number>(0);
  const [genStudentId, setGenStudentId] = useState<number>(0);
  const [generatingCodes, setGeneratingCodes] = useState(false);
  const [genFeedback, setGenFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Search & Filter codes
  const [search, setSearch] = useState('');
  const [filterExamId, setFilterExamId] = useState<string>('all');

  const loadAll = async () => {
    setLoading(true);
    try {
      const [clRes, stRes, exRes, coRes] = await Promise.all([
        apiRequest<{ classes: ClassRoom[] }>('/api/teacher/classes', { authMode: 'teacher' }),
        apiRequest<{ students: StudentRecord[] }>('/api/teacher/students', { authMode: 'teacher' }),
        apiRequest<{ exams: ExamRecord[] }>('/api/teacher/exams', { authMode: 'teacher' }),
        apiRequest<{ codes: AccessCodeRecord[] }>('/api/teacher/codes', { authMode: 'teacher' }),
      ]);
      setClasses(clRes.classes);
      setStudents(stRes.students);
      setExams(exRes.exams);
      setCodes(coRes.codes);

      const nextExamId = exRes.exams.some((e) => e.id === genExamId) ? genExamId : exRes.exams[0]?.id ?? 0;
      const selectedExam = exRes.exams.find((e) => e.id === nextExamId);
      const classWithStudents = clRes.classes.find((c) => (c.student_count ?? 0) > 0)?.id;
      const fallbackClassId =
        (selectedExam && clRes.classes.some((c) => c.id === selectedExam.class_id) ? selectedExam.class_id : 0) ||
        classWithStudents ||
        clRes.classes[0]?.id ||
        0;

      setNewStudentClassId((prev) => (clRes.classes.some((c) => c.id === prev) ? prev : fallbackClassId));
      setGenClassId((prev) => (clRes.classes.some((c) => c.id === prev) ? prev : fallbackClassId));
      setGenExamId(nextExamId);
      setGenStudentId((prev) => (stRes.students.some((s) => s.id === prev) ? prev : stRes.students[0]?.id ?? 0));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل البيانات.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const filteredCodes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return codes.filter((c) => {
      if (filterExamId !== 'all' && String(c.exam_id) !== filterExamId) return false;
      if (!q) return true;
      return (
        c.student_name.toLowerCase().includes(q) ||
        c.code.toLowerCase().includes(q) ||
        c.class_name.toLowerCase().includes(q)
      );
    });
  }, [codes, search, filterExamId]);

  const handleAddClass = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiRequest('/api/teacher/classes', {
        method: 'POST',
        authMode: 'teacher',
        body: JSON.stringify({ name: newClassName, gradeLevel: newClassGrade }),
      });
      setNewClassName('');
      setNewClassGrade('');
      setMessage('تمت إضافة الفصل الدراسي.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إضافة الفصل.');
    }
  };

  const [studentFeedback, setStudentFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const handleAddStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setStudentFeedback(null);
    if (!newStudentName.trim()) {
      const text = 'يرجى إدخال اسم الطالب.';
      setError(text);
      setStudentFeedback({ type: 'error', text });
      return;
    }
    const selectedClass = classes.find((c) => c.id === newStudentClassId);
    if (!selectedClass) {
      const text = 'يرجى إضافة أو اختيار فصل دراسي أولاً من صندوق «إضافة فصل دراسي».';
      setError(text);
      setStudentFeedback({ type: 'error', text });
      return;
    }
    try {
      await apiRequest('/api/teacher/students', {
        method: 'POST',
        authMode: 'teacher',
        body: JSON.stringify({
          fullName: newStudentName,
          studentNumber: newStudentNumber,
          classId: selectedClass.id,
          className: selectedClass.name,
          gradeLevel: selectedClass.grade_level,
        }),
      });
      setNewStudentName('');
      setNewStudentNumber('');
      setMessage('تمت إضافة الطالب بنجاح.');
      setStudentFeedback({ type: 'success', text: 'تمت إضافة الطالب بنجاح.' });
      await loadAll();
    } catch (err) {
      const text = err instanceof Error ? err.message : 'تعذر إضافة الطالب.';
      setError(text);
      setStudentFeedback({ type: 'error', text });
    }
  };

  const handleExcelImport = async (file: File | null) => {
    if (!file) return;
    setError(null);
    setMessage(null);
    if (file.size > 5 * 1024 * 1024) {
      setError('حجم ملف Excel يتجاوز الحد الأقصى المسموح (5 ميجابايت).');
      return;
    }
    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array' });
      const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
      const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet);
      const rows = rawRows.slice(0, 500).map((r) => ({
        fullName: Object.prototype.hasOwnProperty.call(r, 'اسم الطالب')
          ? r['اسم الطالب']
          : Object.prototype.hasOwnProperty.call(r, 'fullName')
            ? r.fullName
            : r['الاسم'] ?? r.name ?? '',
        studentNumber: r['الرقم الأكاديمي'] ?? r['الرقم'] ?? r.studentNumber ?? r.number ?? '',
        className: r['الفصل'] ?? r.className ?? r.class ?? '',
        gradeLevel: r['الصف'] ?? r.gradeLevel ?? 'عام',
      }));
      const res = await apiRequest<{ importedCount: number }>('/api/teacher/students/import', {
        method: 'POST',
        authMode: 'teacher',
        body: JSON.stringify({ rows, defaultClassId: newStudentClassId }),
      });
      setMessage(`تم استيراد ${res.importedCount} طالبًا من ملف Excel بنجاح.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر قراءة ملف Excel.');
    }
  };

  const handleDownloadTemplate = () => {
    const sampleRows = [
      { 'اسم الطالب': 'سلمان محمد العتيبي', 'الرقم الأكاديمي': '1015', 'الفصل': classes[0]?.name || 'الثالث ثانوي - أ', 'الصف': 'الصف الثالث ثانوي' },
      { 'اسم الطالب': 'رهف عبد العزيز الشهري', 'الرقم الأكاديمي': '1016', 'الفصل': classes[0]?.name || 'الثالث ثانوي - أ', 'الصف': 'الصف الثالث ثانوي' },
    ];
    const ws = XLSX.utils.json_to_sheet(sampleRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'الطلاب');
    XLSX.writeFile(wb, 'نموذج_استيراد_الطلاب.xlsx');
  };

  const handleGenerateCodes = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setGenFeedback(null);
    if (!genExamId) {
      const msg = 'يرجى إنشاء اختبار واختياره أولاً قبل توليد الأكواد.';
      setError(msg);
      setGenFeedback({ type: 'error', text: msg });
      return;
    }
    if ((genMode === 'class' && !genClassId) || (genMode === 'single' && !genStudentId)) {
      const msg = 'يرجى اختيار الفصل أو الطالب أولاً.';
      setError(msg);
      setGenFeedback({ type: 'error', text: msg });
      return;
    }
    setGeneratingCodes(true);
    try {
      const payload =
        genMode === 'class'
          ? { examId: genExamId, classId: genClassId }
          : { examId: genExamId, studentIds: [genStudentId] };
      const res = await apiRequest<{ createdCount: number }>('/api/teacher/codes/generate', {
        method: 'POST',
        authMode: 'teacher',
        body: JSON.stringify(payload),
      });
      const text =
        res.createdCount > 0
          ? `تم توليد ${res.createdCount} كود دخول جديد بنجاح.`
          : 'الطلاب المحددون لديهم أكواد بالفعل لهذا الاختبار.';
      setMessage(text);
      setGenFeedback({ type: 'success', text });
      await loadAll();
    } catch (err) {
      const text = err instanceof Error ? err.message : 'تعذر توليد الأكواد.';
      setError(text);
      setGenFeedback({ type: 'error', text });
    } finally {
      setGeneratingCodes(false);
    }
  };

  const handleExportCodesExcel = () => {
    const exportRows = filteredCodes.map((c) => ({
      'اسم الطالب': c.student_name,
      'الرقم الأكاديمي': c.student_number,
      'الفصل': c.class_name,
      'الاختبار': c.exam_title,
      'كود الدخول': c.code,
      'حالة الكود': c.is_active === 1 ? 'مفعّل' : 'موقوف',
    }));
    const ws = XLSX.utils.json_to_sheet(exportRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'أكواد_الدخول');
    XLSX.writeFile(wb, 'أكواد_دخول_الطلاب.xlsx');
  };

  const handleToggleCode = async (id: number) => {
    setError(null);
    try {
      await apiRequest(`/api/teacher/codes/${id}/toggle`, { method: 'PATCH', authMode: 'teacher' });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث حالة الكود.');
    }
  };

  const handleDeleteCode = async (id: number) => {
    setError(null);
    try {
      await apiRequest(`/api/teacher/codes/${id}`, { method: 'DELETE', authMode: 'teacher' });
      setMessage('تم حذف الكود بنجاح.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حذف الكود.');
    }
  };

  const handleDeleteStudent = async (id: number) => {
    setError(null);
    try {
      await apiRequest(`/api/teacher/students/${id}`, { method: 'DELETE', authMode: 'teacher' });
      setMessage('تم حذف الطالب بنجاح.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حذف الطالب.');
    }
  };

  const handleDeleteClass = async (id: number) => {
    setError(null);
    try {
      await apiRequest(`/api/teacher/classes/${id}`, { method: 'DELETE', authMode: 'teacher' });
      setMessage('تم حذف الفصل الدراسي بنجاح.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حذف الفصل الدراسي.');
    }
  };

  return (
    <div className="space-y-8">
      <div className="no-print flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-[#18221E]">إدارة الفصول والطلاب وأكواد الدخول</h2>
          <p className="text-sm text-[#52605A] mt-1">
            أضف الطلاب يدويًا أو استوردهم من Excel، وولّد أكواد دخول فريدة مع خيارات الطباعة والتصدير والتحكم.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportCodesExcel}
            className="px-3.5 py-2 rounded-lg border border-[#E5E0D5] bg-white hover:border-[#0F6B4E] text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Download className="w-4 h-4 text-[#0F6B4E]" />
            <span>تصدير الأكواد Excel</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="px-3.5 py-2 rounded-lg bg-[#0F6B4E] hover:bg-[#0B553E] text-white text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Printer className="w-4 h-4" />
            <span>طباعة بطاقات الأكواد</span>
          </button>
        </div>
      </div>

      {message && (
        <div className="no-print p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-medium text-[#0F6B4E]">
          {message}
        </div>
      )}
      {error && (
        <div className="no-print p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs font-medium text-red-700">
          {error}
        </div>
      )}

      {/* Forms Row */}
      <div className="no-print grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Class Form */}
        <form onSubmit={handleAddClass} className="bg-white border border-[#E5E0D5] rounded-xl p-5 space-y-3">
          <h3 className="text-sm font-bold text-[#18221E]">إضافة فصل دراسي</h3>
          <input
            type="text"
            required
            value={newClassName}
            onChange={(e) => setNewClassName(e.target.value)}
            placeholder="اسم الفصل (مثال: الأول ثانوي - ج)"
            className="w-full px-3 py-2 rounded-lg border border-[#E5E0D5] bg-[#FAF8F4] text-sm"
          />
          <input
            type="text"
            required
            value={newClassGrade}
            onChange={(e) => setNewClassGrade(e.target.value)}
            placeholder="الصف (مثال: الصف الأول ثانوي)"
            className="w-full px-3 py-2 rounded-lg border border-[#E5E0D5] bg-[#FAF8F4] text-sm"
          />
          <button
            type="submit"
            className="w-full py-2 rounded-lg bg-[#F3EFE6] hover:bg-[#E5E0D5] text-[#18221E] text-xs font-bold transition-colors"
          >
            إضافة الفصل
          </button>
          {classes.length > 0 && (
            <div className="pt-2 border-t border-[#E5E0D5] space-y-1.5 max-h-28 overflow-y-auto">
              {classes.map((c) => (
                <div key={c.id} className="flex items-center justify-between text-xs text-[#52605A] bg-[#FAF8F4] px-2.5 py-1.5 rounded-lg">
                  <span className="truncate">{c.name} ({c.student_count ?? 0})</span>
                  <button
                    type="button"
                    onClick={() => void handleDeleteClass(c.id)}
                    className="p-1 text-[#52605A] hover:text-red-600 shrink-0"
                    title="حذف الفصل"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </form>

        {/* Student Manual + Excel Import */}
        <div className="bg-white border border-[#E5E0D5] rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#18221E]">إضافة طالب أو استيراد Excel</h3>
            <button
              type="button"
              onClick={handleDownloadTemplate}
              className="text-xs text-[#0F6B4E] hover:underline inline-flex items-center gap-1"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>قالب Excel</span>
            </button>
          </div>
          <form onSubmit={handleAddStudent} className="space-y-2.5">
            <input
              type="text"
              required
              value={newStudentName}
              onChange={(e) => setNewStudentName(e.target.value)}
              placeholder="اسم الطالب الثلاثي"
              className="w-full px-3 py-2 rounded-lg border border-[#E5E0D5] bg-[#FAF8F4] text-sm"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={newStudentNumber}
                onChange={(e) => setNewStudentNumber(e.target.value)}
                placeholder="الرقم الأكاديمي"
                className="w-full px-3 py-2 rounded-lg border border-[#E5E0D5] bg-[#FAF8F4] text-sm font-mono-num"
              />
              <select
                value={newStudentClassId}
                onChange={(e) => {
                  setNewStudentClassId(Number(e.target.value));
                  setStudentFeedback(null);
                }}
                className="w-full px-2.5 py-2 rounded-lg border border-[#E5E0D5] bg-[#FAF8F4] text-xs"
              >
                {classes.length === 0 ? (
                  <option value={0}>أضف فصلاً دراسياً أولاً</option>
                ) : (
                  classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))
                )}
              </select>
            </div>
            {studentFeedback && (
              <div
                className={`p-2.5 rounded-lg border text-xs font-medium ${
                  studentFeedback.type === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-[#0F6B4E]'
                    : 'bg-red-50 border-red-200 text-red-700'
                }`}
              >
                {studentFeedback.text}
              </div>
            )}
            <div className="flex items-center gap-2">
              <button
                type="submit"
                className="flex-1 py-2 rounded-lg bg-[#0F6B4E] hover:bg-[#0B553E] text-white text-xs font-semibold inline-flex items-center justify-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>إضافة طالب</span>
              </button>
              <label className="cursor-pointer py-2 px-3 rounded-lg border border-[#E5E0D5] hover:border-[#0F6B4E] text-xs font-semibold inline-flex items-center gap-1.5">
                <Upload className="w-3.5 h-3.5 text-[#0F6B4E]" />
                <span>استيراد Excel</span>
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  className="hidden"
                  onChange={(e) => {
                    void handleExcelImport(e.target.files?.[0] || null);
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
          </form>
        </div>

        {/* Code Generator */}
        <form onSubmit={handleGenerateCodes} className="bg-white border border-[#E5E0D5] rounded-xl p-5 space-y-3">
          <h3 className="text-sm font-bold text-[#18221E] flex items-center gap-1.5">
            <KeyRound className="w-4 h-4 text-[#0F6B4E]" />
            <span>توليد أكواد الدخول</span>
          </h3>
          {exams.length === 0 ? (
            <div className="p-3 rounded-lg bg-[#F3EFE6] text-xs text-[#52605A] leading-relaxed">
              لا توجد اختبارات حاليًا. أنشئ اختبارًا من تبويب «الاختبارات والأسئلة» أولاً لتوليد الأكواد.
            </div>
          ) : (
            <select
              value={genExamId}
              onChange={(e) => {
                const nextId = Number(e.target.value);
                setGenExamId(nextId);
                setGenFeedback(null);
                const chosenExam = exams.find((ex) => ex.id === nextId);
                if (chosenExam && classes.some((c) => c.id === chosenExam.class_id)) {
                  setGenClassId(chosenExam.class_id);
                }
              }}
              className="w-full px-3 py-2 rounded-lg border border-[#E5E0D5] bg-[#FAF8F4] text-xs"
            >
              {exams.map((ex) => (
                <option key={ex.id} value={ex.id}>
                  {ex.title}
                </option>
              ))}
            </select>
          )}

          <div className="flex items-center gap-1 p-1 bg-[#F3EFE6] rounded-lg">
            <button
              type="button"
              onClick={() => {
                setGenMode('class');
                setGenFeedback(null);
              }}
              className={`flex-1 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                genMode === 'class' ? 'bg-white text-[#18221E] shadow-sm' : 'text-[#52605A]'
              }`}
            >
              لفصل كامل
            </button>
            <button
              type="button"
              onClick={() => {
                setGenMode('single');
                setGenFeedback(null);
              }}
              className={`flex-1 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                genMode === 'single' ? 'bg-white text-[#18221E] shadow-sm' : 'text-[#52605A]'
              }`}
            >
              لطالب محدد
            </button>
          </div>

          {genMode === 'class' ? (
            <select
              value={genClassId}
              onChange={(e) => {
                setGenClassId(Number(e.target.value));
                setGenFeedback(null);
              }}
              className="w-full px-3 py-2 rounded-lg border border-[#E5E0D5] bg-[#FAF8F4] text-xs"
            >
              {classes.length === 0 ? (
                <option value={0}>لا توجد فصول دراسية بعد</option>
              ) : (
                classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.student_count ?? 0} طالب)
                  </option>
                ))
              )}
            </select>
          ) : (
            <select
              value={genStudentId}
              onChange={(e) => {
                setGenStudentId(Number(e.target.value));
                setGenFeedback(null);
              }}
              className="w-full px-3 py-2 rounded-lg border border-[#E5E0D5] bg-[#FAF8F4] text-xs"
            >
              {students.length === 0 ? (
                <option value={0}>لا يوجد طلاب مسجلون بعد</option>
              ) : (
                students.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.full_name} — {st.class_name}
                  </option>
                ))
              )}
            </select>
          )}

          {genFeedback && (
            <div
              className={`p-2.5 rounded-lg border text-xs font-medium ${
                genFeedback.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-[#0F6B4E]'
                  : 'bg-red-50 border-red-200 text-red-700'
              }`}
            >
              {genFeedback.text}
            </div>
          )}

          <button
            type="submit"
            disabled={generatingCodes}
            className="w-full py-2 rounded-lg bg-[#0F6B4E] hover:bg-[#0B553E] text-white text-xs font-semibold disabled:opacity-50"
          >
            {generatingCodes ? 'جارٍ توليد الأكواد...' : 'توليد الأكواد الآن'}
          </button>
        </form>
      </div>

      {/* Access Codes Table */}
      <div className="no-print bg-white border border-[#E5E0D5] rounded-xl overflow-hidden">
        <div className="p-4 border-b border-[#E5E0D5] bg-[#F3EFE6]/60 flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="w-4 h-4 text-[#52605A] absolute right-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث باسم الطالب أو الكود أو الفصل..."
              className="w-full pr-9 pl-3 py-2 rounded-lg border border-[#E5E0D5] bg-white text-xs"
            />
          </div>
          <select
            value={filterExamId}
            onChange={(e) => setFilterExamId(e.target.value)}
            className="px-3 py-2 rounded-lg border border-[#E5E0D5] bg-white text-xs"
          >
            <option value="all">جميع الاختبارات</option>
            {exams.map((ex) => (
              <option key={ex.id} value={String(ex.id)}>
                {ex.title}
              </option>
            ))}
          </select>
        </div>

        {loading ? (
          <div className="p-8 text-center text-sm text-[#52605A]">جارٍ تحميل الأكواد...</div>
        ) : filteredCodes.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#52605A]">لا توجد أكواد مطابقة للبحث.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-sm">
              <thead>
                <tr className="border-b border-[#E5E0D5] text-xs text-[#52605A]">
                  <th className="py-3 px-4 font-semibold">كود الدخول</th>
                  <th className="py-3 px-4 font-semibold">الطالب</th>
                  <th className="py-3 px-4 font-semibold">الفصل</th>
                  <th className="py-3 px-4 font-semibold">الاختبار</th>
                  <th className="py-3 px-4 font-semibold">حالة التسليم</th>
                  <th className="py-3 px-4 font-semibold">حالة الكود</th>
                  <th className="py-3 px-4 font-semibold">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E0D5]">
                {filteredCodes.map((c) => (
                  <tr key={c.id} className="hover:bg-[#FAF8F4]">
                    <td className="py-3 px-4 font-mono-num font-bold text-[#0F6B4E] whitespace-nowrap">{c.code}</td>
                    <td className="py-3 px-4 font-medium text-[#18221E]">{c.student_name}</td>
                    <td className="py-3 px-4 text-xs text-[#52605A]">{c.class_name}</td>
                    <td className="py-3 px-4 text-xs text-[#18221E]">{c.exam_title}</td>
                    <td className="py-3 px-4">
                      <StatusLabel status={c.submission_status} />
                    </td>
                    <td className="py-3 px-4 text-xs font-semibold">
                      {c.is_active === 1 ? (
                        <span className="text-[#0F6B4E] inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>مفعّل</span>
                        </span>
                      ) : (
                        <span className="text-red-600 inline-flex items-center gap-1">
                          <Ban className="w-3.5 h-3.5" />
                          <span>موقوف</span>
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleToggleCode(c.id)}
                          className="px-2.5 py-1 rounded border border-[#E5E0D5] bg-white hover:border-[#0F6B4E] text-xs font-medium"
                        >
                          {c.is_active === 1 ? 'إيقاف' : 'تفعيل'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteCode(c.id)}
                          className="p-1.5 text-[#52605A] hover:text-red-600"
                          title="حذف الكود"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Print-Only Cards View */}
      <div className="hidden print-only space-y-4">
        <div className="text-center border-b pb-3 mb-4">
          <h1 className="text-lg font-bold">{platformName} — بطاقات أكواد دخول الطلاب</h1>
        </div>
        <div className="print-grid">
          {filteredCodes
            .filter((c) => c.is_active === 1)
            .map((c) => (
              <div key={c.id} className="print-card p-4 rounded-lg border border-slate-300">
                <div className="text-xs text-slate-600">{platformName}</div>
                <div className="font-bold text-base mt-1">{c.student_name}</div>
                <div className="text-xs text-slate-700 mt-0.5">
                  {c.class_name} · {c.exam_title}
                </div>
                <div className="mt-3 pt-2 border-t border-slate-200 flex items-center justify-between">
                  <span className="text-xs font-semibold">كود الدخول الخاص بك:</span>
                  <span className="font-mono-num text-lg font-bold tracking-wider">{c.code}</span>
                </div>
              </div>
            ))}
        </div>
      </div>

      {/* Registered Students List */}
      <div className="no-print bg-white border border-[#E5E0D5] rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E5E0D5] bg-[#F3EFE6]/60 flex items-center justify-between">
          <h3 className="text-sm font-bold text-[#18221E]">قائمة الطلاب المسجلين ({students.length})</h3>
        </div>
        <div className="overflow-x-auto max-h-64 overflow-y-auto">
          <table className="w-full text-right text-sm">
            <thead>
              <tr className="border-b border-[#E5E0D5] text-xs text-[#52605A]">
                <th className="py-2.5 px-4 font-semibold">اسم الطالب</th>
                <th className="py-2.5 px-4 font-semibold">الرقم الأكاديمي</th>
                <th className="py-2.5 px-4 font-semibold">الفصل</th>
                <th className="py-2.5 px-4 font-semibold">حذف</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E0D5]">
              {students.map((st) => (
                <tr key={st.id} className="hover:bg-[#FAF8F4]">
                  <td className="py-2.5 px-4 font-medium text-[#18221E]">{st.full_name}</td>
                  <td className="py-2.5 px-4 font-mono-num text-xs text-[#52605A]">{st.student_number || '—'}</td>
                  <td className="py-2.5 px-4 text-xs text-[#52605A]">{st.class_name}</td>
                  <td className="py-2.5 px-4">
                    <button
                      type="button"
                      onClick={() => void handleDeleteStudent(st.id)}
                      className="p-1 text-[#52605A] hover:text-red-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
