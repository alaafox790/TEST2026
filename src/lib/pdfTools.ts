import { jsPDF } from 'jspdf';
import * as pdfjsLib from 'pdfjs-dist';
import type { PageAnnotation, QuestionGrade, SubmissionPage } from '../types.ts';
import { fetchProtectedFileBlob } from './api.ts';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url
).toString();

export async function compressImageFile(file: File, maxDim = 1800, quality = 0.86): Promise<File> {
  if (!file.type.startsWith('image/')) {
    return file;
  }
  return new Promise((resolve) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      if (scale >= 1 && file.size <= 1.2 * 1024 * 1024) {
        resolve(file);
        return;
      }
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(file);
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const outType = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            resolve(file);
            return;
          }
          const compressed = new File([blob], file.name, { type: outType });
          resolve(compressed.size < file.size ? compressed : file);
        },
        outType,
        quality
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(file);
    };
    img.src = url;
  });
}

export async function renderPdfBlobToImages(blob: Blob, scale = 1.8): Promise<string[]> {
  const arrayBuffer = await blob.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  const pages: string[] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) continue;
    await page.render({ canvasContext: ctx, viewport, canvas }).promise;
    pages.push(canvas.toDataURL('image/jpeg', 0.9));
  }
  return pages;
}

export function drawAnnotationsOnContext(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  annotations: PageAnnotation[]
) {
  for (const ann of annotations) {
    ctx.save();
    if (ann.type === 'pen' || ann.type === 'highlighter') {
      if (ann.points.length < 2) {
        ctx.restore();
        continue;
      }
      ctx.beginPath();
      ctx.strokeStyle = ann.color;
      ctx.lineWidth = ann.width * (width / 800);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.globalAlpha = ann.type === 'highlighter' ? 0.35 : 0.95;
      ctx.moveTo(ann.points[0].x * width, ann.points[0].y * height);
      for (let i = 1; i < ann.points.length; i++) {
        ctx.lineTo(ann.points[i].x * width, ann.points[i].y * height);
      }
      ctx.stroke();
    } else if (ann.type === 'rect') {
      ctx.strokeStyle = ann.color;
      ctx.lineWidth = 3 * (width / 800);
      ctx.fillStyle = `${ann.color}18`;
      const rx = ann.x * width;
      const ry = ann.y * height;
      const rw = ann.w * width;
      const rh = ann.h * height;
      ctx.fillRect(rx, ry, rw, rh);
      ctx.strokeRect(rx, ry, rw, rh);
    } else if (ann.type === 'check') {
      const cx = ann.x * width;
      const cy = ann.y * height;
      const s = (ann.size || 28) * (width / 800);
      ctx.strokeStyle = ann.color;
      ctx.lineWidth = 4 * (width / 800);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(cx - s * 0.45, cy);
      ctx.lineTo(cx - s * 0.1, cy + s * 0.38);
      ctx.lineTo(cx + s * 0.55, cy - s * 0.42);
      ctx.stroke();
    } else if (ann.type === 'cross') {
      const cx = ann.x * width;
      const cy = ann.y * height;
      const s = (ann.size || 28) * (width / 800);
      ctx.strokeStyle = ann.color;
      ctx.lineWidth = 4 * (width / 800);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx - s * 0.38, cy - s * 0.38);
      ctx.lineTo(cx + s * 0.38, cy + s * 0.38);
      ctx.moveTo(cx + s * 0.38, cy - s * 0.38);
      ctx.lineTo(cx - s * 0.38, cy + s * 0.38);
      ctx.stroke();
    } else if (ann.type === 'note') {
      const nx = ann.x * width;
      const ny = ann.y * height;
      const fontSize = Math.max(14, Math.round(16 * (width / 800)));
      ctx.font = `600 ${fontSize}px "IBM Plex Sans Arabic", Cairo, sans-serif`;
      const metrics = ctx.measureText(ann.text);
      const padX = 10 * (width / 800);
      const boxW = metrics.width + padX * 2;
      const boxH = fontSize + 14 * (width / 800);
      ctx.fillStyle = '#FFFFFFEE';
      ctx.strokeStyle = ann.color;
      ctx.lineWidth = 2 * (width / 800);
      ctx.beginPath();
      ctx.roundRect(nx - boxW / 2, ny - boxH / 2, boxW, boxH, 8);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = ann.color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(ann.text, nx, ny);
    }
    ctx.restore();
  }
}

async function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('تعذر تحميل الصورة للتصدير'));
    img.src = src;
  });
}

function renderArabicSummaryCanvas(params: {
  platformName: string;
  studentName: string;
  className: string;
  examTitle: string;
  subject: string;
  finalScore: number;
  totalScore: number;
  generalFeedback: string;
  questionGrades: QuestionGrade[];
}): string {
  const canvas = document.createElement('canvas');
  canvas.width = 1240;
  canvas.height = 1754;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#FAF8F4';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Header band
  ctx.fillStyle = '#0F6B4E';
  ctx.fillRect(0, 0, canvas.width, 190);

  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 34px Cairo, "IBM Plex Sans Arabic", sans-serif';
  ctx.fillText(params.platformName, 1170, 75);

  ctx.font = '500 22px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillStyle = '#E2F3EC';
  ctx.fillText('تقرير النتيجة والإجابة المصححة', 1170, 125);

  // Score badge on left
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.roundRect(70, 42, 240, 106, 14);
  ctx.fill();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#0F6B4E';
  ctx.font = '700 40px "IBM Plex Mono", Cairo, sans-serif';
  ctx.fillText(`${params.finalScore} / ${params.totalScore}`, 190, 96);
  ctx.font = '600 18px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillStyle = '#52605A';
  ctx.fillText('الدرجة النهائية', 190, 130);

  // Info Card
  ctx.fillStyle = '#FFFFFF';
  ctx.strokeStyle = '#E5E0D5';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(70, 230, 1100, 190, 16);
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = 'right';
  ctx.fillStyle = '#18221E';
  ctx.font = '700 24px Cairo, sans-serif';
  ctx.fillText(`الطالب: ${params.studentName}`, 1130, 285);
  ctx.font = '500 21px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillStyle = '#52605A';
  ctx.fillText(`الفصل: ${params.className}`, 1130, 330);
  ctx.fillText(`الاختبار: ${params.examTitle} (${params.subject})`, 1130, 375);

  let y = 465;

  // Question Grades table
  if (params.questionGrades.length > 0) {
    ctx.fillStyle = '#18221E';
    ctx.font = '700 24px Cairo, sans-serif';
    ctx.fillText('تفصيل درجات الأسئلة', 1170, y);
    y += 28;

    ctx.fillStyle = '#F3EFE6';
    ctx.fillRect(70, y, 1100, 52);
    ctx.fillStyle = '#18221E';
    ctx.font = '700 19px "IBM Plex Sans Arabic", sans-serif';
    ctx.fillText('السؤال', 1140, y + 33);
    ctx.fillText('الدرجة', 740, y + 33);
    ctx.fillText('ملاحظة المعلم', 560, y + 33);
    y += 52;

    for (const q of params.questionGrades) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(70, y, 1100, 58);
      ctx.strokeStyle = '#E5E0D5';
      ctx.strokeRect(70, y, 1100, 58);
      ctx.fillStyle = '#18221E';
      ctx.font = '600 18px "IBM Plex Sans Arabic", sans-serif';
      ctx.fillText(q.question_label.slice(0, 36), 1140, y + 36);
      ctx.fillStyle = '#0F6B4E';
      ctx.fillText(`${q.awarded_score} / ${q.max_score}`, 740, y + 36);
      ctx.fillStyle = '#52605A';
      ctx.font = '400 17px "IBM Plex Sans Arabic", sans-serif';
      ctx.fillText((q.note || '—').slice(0, 48), 560, y + 36);
      y += 58;
    }
    y += 35;
  }

  // General Feedback
  ctx.fillStyle = '#18221E';
  ctx.font = '700 24px Cairo, sans-serif';
  ctx.fillText('ملاحظات المعلم العامة', 1170, y);
  y += 22;

  ctx.fillStyle = '#FFFFFF';
  ctx.strokeStyle = '#E5E0D5';
  ctx.beginPath();
  ctx.roundRect(70, y, 1100, 180, 14);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#18221E';
  ctx.font = '400 20px "IBM Plex Sans Arabic", sans-serif';
  const feedback = params.generalFeedback.trim() || 'لا توجد ملاحظات إضافية.';
  const words = feedback.split(' ');
  let line = '';
  let textY = y + 48;
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > 1020) {
      ctx.fillText(line, 1135, textY);
      line = w;
      textY += 34;
    } else {
      line = test;
    }
  }
  if (line) ctx.fillText(line, 1135, textY);

  return canvas.toDataURL('image/jpeg', 0.92);
}

export async function exportGradedSubmissionPdf(params: {
  platformName: string;
  studentName: string;
  className: string;
  examTitle: string;
  subject: string;
  finalScore: number;
  totalScore: number;
  generalFeedback: string;
  questionGrades: QuestionGrade[];
  pages: SubmissionPage[];
  authMode: 'teacher' | 'student';
}) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const summaryImg = renderArabicSummaryCanvas(params);
  doc.addImage(summaryImg, 'JPEG', 0, 0, 210, 297);

  for (const page of params.pages) {
    const { blob, url } = await fetchProtectedFileBlob(page.file_id, params.authMode);
    let imageSources: string[] = [];
    if (page.mime_type === 'application/pdf') {
      imageSources = await renderPdfBlobToImages(blob, 1.8);
      URL.revokeObjectURL(url);
    } else {
      imageSources = [url];
    }

    let parsedAnnotations: PageAnnotation[] = [];
    try {
      parsedAnnotations = JSON.parse(page.annotations_json || '[]');
    } catch {
      parsedAnnotations = [];
    }

    for (let idx = 0; idx < imageSources.length; idx++) {
      const src = imageSources[idx];
      const img = await loadImageElement(src);
      const canvas = document.createElement('canvas');
      const rot = page.rotation || 0;
      const swap = rot === 90 || rot === 270;
      canvas.width = swap ? img.height : img.width;
      canvas.height = swap ? img.width : img.height;
      const ctx = canvas.getContext('2d')!;
      ctx.save();
      ctx.translate(canvas.width / 2, canvas.height / 2);
      ctx.rotate((rot * Math.PI) / 180);
      ctx.drawImage(img, -img.width / 2, -img.height / 2);
      ctx.restore();

      if (idx === 0 && parsedAnnotations.length > 0) {
        drawAnnotationsOnContext(ctx, canvas.width, canvas.height, parsedAnnotations);
      }

      const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
      const isLandscape = canvas.width > canvas.height;
      doc.addPage('a4', isLandscape ? 'landscape' : 'portrait');
      const pageW = isLandscape ? 297 : 210;
      const pageH = isLandscape ? 210 : 297;
      const ratio = Math.min((pageW - 12) / canvas.width, (pageH - 12) / canvas.height);
      const drawW = canvas.width * ratio;
      const drawH = canvas.height * ratio;
      doc.addImage(dataUrl, 'JPEG', (pageW - drawW) / 2, (pageH - drawH) / 2, drawW, drawH);
    }

    if (page.mime_type !== 'application/pdf') {
      URL.revokeObjectURL(url);
    }
  }

  const safeTitle = params.examTitle.replace(/[^\u0600-\u06FFa-zA-Z0-9_-]+/g, '_');
  doc.save(`إجابة_مصححة_${params.studentName}_${safeTitle}.pdf`);
}
