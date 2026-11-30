import zlib from 'node:zlib';

const MAX_EXTRACTED_CHARS = 12_000;

function decodePdfLiteral(raw: string): string {
  return raw
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\t/g, '\t')
    .replace(/\\\(/g, '(')
    .replace(/\\\)/g, ')')
    .replace(/\\\\/g, '\\')
    .replace(/\\([0-7]{1,3})/g, (_, oct) => String.fromCharCode(parseInt(oct, 8)));
}

function decodeHexString(hex: string): string {
  const clean = hex.replace(/\s+/g, '');
  if (clean.length < 2) return '';
  // UTF-16BE BOM or 4-hex-digit CJK/Unicode sequences
  if (clean.startsWith('FEFF') || clean.startsWith('feff') || (clean.length % 4 === 0 && /^[0-9a-fA-F]+$/.test(clean))) {
    const start = clean.toLowerCase().startsWith('feff') ? 4 : 0;
    let out = '';
    for (let i = start; i + 4 <= clean.length; i += 4) {
      const code = parseInt(clean.slice(i, i + 4), 16);
      if (code >= 0x20 || code === 0x0a) out += String.fromCharCode(code);
    }
    if (out.trim()) return out;
  }
  let out = '';
  for (let i = 0; i + 2 <= clean.length; i += 2) {
    const code = parseInt(clean.slice(i, i + 2), 16);
    if (code >= 0x20 && code < 0x7f) out += String.fromCharCode(code);
  }
  return out;
}

function extractTextFromPdfStream(streamText: string): string {
  const pieces: string[] = [];
  const btBlocks = streamText.match(/BT[\s\S]*?ET/g) ?? [streamText];

  for (const block of btBlocks) {
    // Match TJ arrays [(...) -10 (...)] or Tj strings (...) / <...>
    for (const m of block.matchAll(/\(([^()\\]*(?:\\.[^()\\]*)*)\)|<([0-9A-Fa-f\s]{2,})>/g)) {
      const text = m[1] !== undefined ? decodePdfLiteral(m[1]) : m[2] ? decodeHexString(m[2]) : '';
      if (text.trim()) pieces.push(text);
    }
  }
  return pieces.join(' ').replace(/\s+/g, ' ').trim();
}

/**
 * Lightweight zero-native-dependency PDF text extractor:
 * inflates FlateDecode streams via Node zlib and extracts readable text by page.
 */
export function extractPdfText(buffer: Buffer): { text: string; pages: number; scannedHint?: string } {
  const latin = buffer.toString('latin1');
  const pageChunks: string[] = [];

  const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match: RegExpExecArray | null;
  let pageNum = 0;

  while ((match = streamRegex.exec(latin)) !== null) {
    const rawSlice = Buffer.from(match[1], 'latin1');
    let content = '';
    try {
      const inflated = zlib.inflateSync(rawSlice);
      content = inflated.toString('latin1');
    } catch {
      content = match[1];
    }

    if (!content.includes('BT') || !content.includes('Tj') && !content.includes('TJ')) continue;
    const extracted = extractTextFromPdfStream(content);
    // Filter binary noise
    const readableRatio =
      extracted.length > 0
        ? (extracted.match(/[\u3400-\u9fffA-Za-z0-9\s.,;:!?()[\]{}+\-*/=，。！？：；（）]/g)?.length ?? 0) /
          extracted.length
        : 0;
    if (extracted.length >= 12 && readableRatio >= 0.65) {
      pageNum++;
      pageChunks.push(`[P.${pageNum}] ${extracted}`);
    }
    if (pageChunks.join('\n').length >= MAX_EXTRACTED_CHARS) break;
  }

  const combined = pageChunks.join('\n\n').slice(0, MAX_EXTRACTED_CHARS).trim();
  if (!combined) {
    return {
      text: '',
      pages: 0,
      scannedHint: '该 PDF 可能为扫描图片或使用了自定义压缩字库，未能直接提取纯文本；建议直接截图并用 Ctrl+V 粘贴到白板，AI 可直接看图讲解！',
    };
  }
  return { text: combined, pages: pageNum };
}

export function extractUploadedFile(
  name: string,
  base64Data: string,
): { kind: 'pdf' | 'text'; text: string; pages?: number; warning?: string } {
  const cleanBase64 = base64Data.includes(',') ? base64Data.split(',')[1] : base64Data;
  const buf = Buffer.from(cleanBase64, 'base64');

  if (name.toLowerCase().endsWith('.pdf') || buf.subarray(0, 5).toString('ascii') === '%PDF-') {
    const res = extractPdfText(buf);
    return {
      kind: 'pdf',
      text: res.text,
      pages: res.pages,
      warning: res.scannedHint,
    };
  }

  const text = buf.toString('utf8').slice(0, MAX_EXTRACTED_CHARS);
  return { kind: 'text', text };
}
