import katex from 'katex';
import type { BoardStep, DrawOp, InkColor } from '@whiteboard/shared';
import { layoutTextOp } from './glyphs';
import { compileShapeOp } from './rough';
import { reduceBoardState } from './scheduler';

const INK_HEX: Record<InkColor, string> = {
  black: '#1e2022',
  blue: '#1f5e5b',
  red: '#c0483e',
  green: '#2f7a53',
  orange: '#c97a28',
};

function escapeXml(s: string): string {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

/** Render a static set of DrawOps to an inline standalone SVG markup string */
function renderOpsToSvgString(ops: DrawOp[]): string {
  const parts: string[] = [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900" width="1600" height="900">',
    '<rect width="1600" height="900" fill="#faf8f2"/>',
  ];

  for (const op of ops) {
    const color = INK_HEX[op.color];
    if (op.op === 'text') {
      const layout = layoutTextOp(op);
      if (layout.strokes.length) {
        parts.push(
          `<path d="${layout.strokes.map((s) => s.d).join(' ')}" fill="none" stroke="${color}" stroke-width="${layout.lineWidth}" stroke-linecap="round" stroke-linejoin="round"/>`,
        );
      }
      for (const fb of layout.fallbacks) {
        parts.push(
          `<text x="${fb.x}" y="${fb.y}" font-size="${op.size}" fill="${color}" font-family="Kaiti SC, STKaiti, serif">${escapeXml(fb.ch)}</text>`,
        );
      }
    } else if (op.op === 'math') {
      parts.push(
        `<text x="${op.x}" y="${op.y + op.size * 0.9}" font-size="${op.size * 0.72}" fill="${color}" font-family="Georgia, serif" font-style="italic">${escapeXml(op.tex)}</text>`,
      );
    } else if (op.op === 'plot') {
      parts.push(
        `<rect x="${op.x}" y="${op.y}" width="${op.w}" height="${op.h}" rx="12" fill="rgba(31,94,91,0.05)" stroke="${color}" stroke-width="2" stroke-dasharray="6 4"/>`,
        `<text x="${op.x + op.w / 2}" y="${op.y + op.h / 2}" text-anchor="middle" font-size="24" fill="${color}" font-family="sans-serif">${escapeXml(op.title || `交互图表 (${op.paramName})`)}</text>`,
      );
    } else {
      const strokes = compileShapeOp(op);
      for (const s of strokes) {
        if (s.solid) {
          parts.push(`<path d="${s.d}" fill="${color}" fill-opacity="0.16" stroke="none"/>`);
        } else {
          parts.push(
            `<path d="${s.d}" fill="none" stroke="${color}" stroke-width="${s.width}" stroke-linecap="round" stroke-linejoin="round" stroke-opacity="${s.fill ? 0.55 : 0.92}"${op.op === 'line' && op.dash ? ' stroke-dasharray="14 12"' : ''}/>`,
          );
        }
      }
    }
  }

  parts.push('</svg>');
  return parts.join('');
}

async function svgStringToPngDataUrl(svg: string): Promise<string> {
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = 1280;
    canvas.height = 720;
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';
    ctx.drawImage(img, 0, 0, 1280, 720);
    return canvas.toDataURL('image/png');
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Export complete lesson notes (all steps + transcripts + LaTeX math + quizzes) as Markdown */
export function exportLessonMarkdown(title: string, steps: BoardStep[]): void {
  const lines: string[] = [
    `# ${title}`,
    '',
    `> 由 **墨板 InkStudio** 生成 · 共 ${steps.length} 步板书`,
    '',
  ];

  steps.forEach((step, idx) => {
    lines.push(`## ${String(idx + 1).padStart(2, '0')}. ${step.title || `板书步骤 ${idx + 1}`}`);
    lines.push('');
    if (step.say) {
      lines.push(step.say);
      lines.push('');
    }
    const mathOps = step.ops.filter((op) => op.op === 'math');
    if (mathOps.length) {
      for (const m of mathOps) {
        if (m.op === 'math') {
          lines.push(`$$${m.tex}$$`);
          lines.push('');
        }
      }
    }
    const textOps = step.ops.filter((op) => op.op === 'text');
    if (textOps.length) {
      lines.push('**本步板书要点**：');
      for (const t of textOps) {
        if (t.op === 'text') {
          const tag = t.page ? ` *(P.${t.page})*` : '';
          lines.push(`- ${t.text}${tag}`);
        }
      }
      lines.push('');
    }
    if (step.quiz) {
      lines.push(`> **随堂小测**：${step.quiz.prompt}`);
      for (const opt of step.quiz.options) {
        lines.push(`> - **${opt.key}**. ${opt.label}`);
      }
      lines.push(`> - **答案**：${step.quiz.correct}${step.quiz.explanation ? `（${step.quiz.explanation}）` : ''}`);
      lines.push('');
    }
  });

  const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${title.replace(/[\\/:*?"<>|\s]+/g, '-')}-讲义.md`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/** Generate a print-ready illustrated study handout with rendered whiteboard frames and open Print / Save as PDF */
export async function exportLessonPrintablePdf(title: string, steps: BoardStep[]): Promise<void> {
  const frames: Array<{ step: BoardStep; img: string; mathHtml: string[] }> = [];
  for (let i = 0; i < steps.length; i++) {
    const visibleOps = reduceBoardState(steps.slice(0, i + 1));
    const img = await svgStringToPngDataUrl(renderOpsToSvgString(visibleOps));
    const mathHtml = steps[i].ops
      .filter((op) => op.op === 'math')
      .map((op) => (op.op === 'math' ? katex.renderToString(op.tex, { throwOnError: false, displayMode: true }) : ''));
    frames.push({ step: steps[i], img, mathHtml });
  }

  const win = window.open('', '_blank', 'width=960,height=760');
  if (!win) return;

  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8"/>
  <title>${escapeXml(title)} — 墨板讲义</title>
  <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/katex@0.16.21/dist/katex.min.css"/>
  <style>
    body { font-family: "PingFang SC", "Microsoft YaHei", sans-serif; color: #1f1d1a; max-width: 820px; margin: 32px auto; padding: 0 24px; line-height: 1.65; }
    h1 { font-size: 26px; margin-bottom: 4px; border-bottom: 2px solid #1f5e5b; padding-bottom: 10px; }
    .meta { color: #6e6961; font-size: 13px; margin-bottom: 28px; }
    .card { break-inside: avoid; margin-bottom: 28px; border: 1px solid #e2ddd4; border-radius: 12px; padding: 16px 18px; background: #fbfaf6; }
    .card h2 { font-size: 16px; margin: 0 0 10px; color: #1f5e5b; }
    .card img { width: 100%; border-radius: 8px; border: 1px solid #ddd6ca; display: block; margin-bottom: 12px; }
    .say { margin: 0 0 8px; font-size: 14px; }
    .quiz { background: #f2efe8; padding: 10px 14px; border-radius: 8px; font-size: 13px; margin-top: 8px; }
    @media print { body { margin: 0; } .no-print { display: none; } }
  </style>
</head>
<body>
  <div class="no-print" style="margin-bottom:16px;text-align:right">
    <button onclick="window.print()" style="background:#1f5e5b;color:#fff;border:0;padding:8px 16px;border-radius:8px;cursor:pointer;font-size:14px">打印 / 另存为 PDF</button>
  </div>
  <h1>${escapeXml(title)}</h1>
  <div class="meta">墨板 InkStudio 图文讲义 · 共 ${steps.length} 步</div>
  ${frames
    .map(
      (f, idx) => `<section class="card">
        <h2>${String(idx + 1).padStart(2, '0')}. ${escapeXml(f.step.title || `步骤 ${idx + 1}`)}</h2>
        ${f.img ? `<img src="${f.img}" alt="step ${idx + 1}"/>` : ''}
        <p class="say">${escapeXml(f.step.say)}</p>
        ${f.mathHtml.join('')}
        ${
          f.step.quiz
            ? `<div class="quiz"><strong>随堂小测：</strong>${escapeXml(f.step.quiz.prompt)}<br/>${f.step.quiz.options
                .map((o) => `${o.key}. ${escapeXml(o.label)}`)
                .join(' &nbsp;|&nbsp; ')}<br/><strong>参考答案：</strong>${f.step.quiz.correct}</div>`
            : ''
        }
      </section>`,
    )
    .join('')}
</body>
</html>`;

  win.document.open();
  win.document.write(html);
  win.document.close();
}
