/**
 * A small writer for one-page vector PDF files: filled and stroked shapes and
 * text in the two standard Helvetica fonts, which every PDF reader has built in.
 * Coordinates are millimetres from the top-left corner of the page.
 */

/** Acrobat's limit on a page side is 200 inches. */
export const MAX_PAGE_MM = 5080;
const POINTS_PER_MM = 72 / 25.4;

export type PdfFont = 'regular' | 'bold';
export type TextAlign = 'left' | 'center' | 'right';

// Advance widths of the characters from space to tilde, in thousandths of the font size, from the Adobe font metrics.
const WIDTHS: Record<PdfFont, readonly number[]> = {
  regular: [
    278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278,
    556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
    1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
    667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
    333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556,
    556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
  ],
  bold: [
    278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278,
    556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611,
    975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778,
    667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556,
    333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611,
    611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584,
  ],
};
/** No character of these fonts is wider than this. Used for the ones not in the table, so a measured line is never too short. */
const WIDEST = 1000;

/** Width of `text` at `size`. Exact for the characters from space to tilde; an upper limit for the rest. */
export function textWidth(text: string, font: PdfFont, size: number): number {
  let width = 0;
  for (const char of text) {
    const code = char.codePointAt(0)!;
    width += code >= 32 && code <= 126 ? WIDTHS[font][code - 32] : WIDEST;
  }
  return width / 1000 * size;
}

// Characters outside Latin-1 that the standard encoding of these fonts can still show.
const WIN_ANSI: Record<string, number> = {
  '€': 0x80, '‚': 0x82, '„': 0x84, '…': 0x85, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '™': 0x99,
};

/** `text` as a PDF string in the fonts' encoding. A character the fonts do not have becomes a question mark. */
export function pdfString(text: string): string {
  let out = '(';
  for (const char of text) {
    const code = char.codePointAt(0)!;
    const byte = code >= 32 && code < 127 ? code : code >= 0xa0 && code <= 0xff ? code : WIN_ANSI[char] ?? 63;
    if (byte === 40 || byte === 41 || byte === 92) out += `\\${String.fromCharCode(byte)}`;
    else if (byte < 127) out += String.fromCharCode(byte);
    else out += `\\${byte.toString(8).padStart(3, '0')}`;
  }
  return `${out})`;
}

const n = (value: number) => {
  const text = value.toFixed(3);
  return text.includes('.') ? text.replace(/\.?0+$/, '') : text;
};

function rgb(hex: string): string {
  const value = hex.length === 4 ? hex.slice(1).split('').map(part => part + part).join('') : hex.slice(1);
  return [0, 2, 4].map(offset => n((parseInt(value.slice(offset, offset + 2), 16) || 0) / 255)).join(' ');
}

/** The drawing of one page. */
export class PdfPage {
  readonly width: number;
  readonly height: number;
  private readonly parts: string[] = [];
  private fillColor = '';
  private strokeColor = '';
  private lineWidth = -1;

  constructor(width: number, height: number) {
    if (!(width > 0) || !(height > 0) || width > MAX_PAGE_MM || height > MAX_PAGE_MM) throw new RangeError('Page size out of range');
    this.width = width;
    this.height = height;
  }

  private fill(hex: string) {
    if (hex !== this.fillColor) { this.fillColor = hex; this.parts.push(`${rgb(hex)} rg`); }
  }

  private stroke(hex: string, width: number) {
    if (hex !== this.strokeColor) { this.strokeColor = hex; this.parts.push(`${rgb(hex)} RG`); }
    if (width !== this.lineWidth) { this.lineWidth = width; this.parts.push(`${n(width)} w`); }
  }

  fillRect(x: number, y: number, width: number, height: number, hex: string) {
    this.fill(hex);
    this.parts.push(`${n(x)} ${n(y)} ${n(width)} ${n(height)} re f`);
  }

  strokeRect(x: number, y: number, width: number, height: number, hex: string, lineWidth: number) {
    this.stroke(hex, lineWidth);
    this.parts.push(`${n(x)} ${n(y)} ${n(width)} ${n(height)} re S`);
  }

  /** Straight lines, each `[x1, y1, x2, y2]`, drawn in one stroke. */
  lines(segments: readonly (readonly [number, number, number, number])[], hex: string, lineWidth: number) {
    if (segments.length === 0) return;
    this.stroke(hex, lineWidth);
    this.parts.push(`${segments.map(([x1, y1, x2, y2]) => `${n(x1)} ${n(y1)} m ${n(x2)} ${n(y2)} l`).join(' ')} S`);
  }

  /** A filled shape with straight sides. */
  polygon(points: readonly (readonly [number, number])[], hex: string) {
    this.fill(hex);
    this.parts.push(`${points.map(([x, y], index) => `${n(x)} ${n(y)} ${index === 0 ? 'm' : 'l'}`).join(' ')} h f`);
  }

  circle(cx: number, cy: number, r: number, hex: string) {
    const k = r * .5523;
    this.fill(hex);
    this.parts.push([
      `${n(cx + r)} ${n(cy)} m`,
      `${n(cx + r)} ${n(cy + k)} ${n(cx + k)} ${n(cy + r)} ${n(cx)} ${n(cy + r)} c`,
      `${n(cx - k)} ${n(cy + r)} ${n(cx - r)} ${n(cy + k)} ${n(cx - r)} ${n(cy)} c`,
      `${n(cx - r)} ${n(cy - k)} ${n(cx - k)} ${n(cy - r)} ${n(cx)} ${n(cy - r)} c`,
      `${n(cx + k)} ${n(cy - r)} ${n(cx + r)} ${n(cy - k)} ${n(cx + r)} ${n(cy)} c f`,
    ].join(' '));
  }

  /**
   * Pieces of text in one font, size and colour. `x` is the left edge, the centre
   * or the right edge according to `align`; `y` is the baseline.
   */
  texts(items: readonly { x: number; y: number; text: string }[], font: PdfFont, size: number, hex: string, align: TextAlign = 'left') {
    if (items.length === 0) return;
    this.fill(hex);
    const lines = [`BT /${font === 'bold' ? 'F2' : 'F1'} ${n(size)} Tf`];
    for (const { x, y, text } of items) {
      const width = align === 'left' ? 0 : textWidth(text, font, size);
      const left = align === 'center' ? x - width / 2 : align === 'right' ? x - width : x;
      // The page is drawn top-down, so each piece of text is turned upright again.
      lines.push(`1 0 0 -1 ${n(left)} ${n(y)} Tm ${pdfString(text)} Tj`);
    }
    lines.push('ET');
    this.parts.push(lines.join('\n'));
  }

  text(x: number, y: number, text: string, font: PdfFont, size: number, hex = '#000000', align: TextAlign = 'left') {
    this.texts([{ x, y, text }], font, size, hex, align);
  }

  /** The page's drawing instructions. */
  content(): string {
    const scale = n(POINTS_PER_MM);
    return `${scale} 0 0 -${scale} 0 ${n(this.height * POINTS_PER_MM)} cm\n${this.parts.join('\n')}\n`;
  }
}

function latin1(text: string): Uint8Array {
  const bytes = new Uint8Array(text.length);
  for (let index = 0; index < text.length; index++) bytes[index] = text.charCodeAt(index) & 0xff;
  return bytes;
}

async function deflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function utf16Hex(text: string): string {
  let hex = 'FEFF';
  for (let index = 0; index < text.length; index++) hex += text.charCodeAt(index).toString(16).padStart(4, '0').toUpperCase();
  return `<${hex}>`;
}

/** A PDF file with exactly one page. */
export async function writePdf(page: PdfPage, title: string): Promise<Uint8Array> {
  const stream = await deflate(latin1(page.content()));
  const width = n(page.width * POINTS_PER_MM);
  const height = n(page.height * POINTS_PER_MM);
  const objects: (string | Uint8Array)[][] = [
    ['<< /Type /Catalog /Pages 2 0 R >>'],
    ['<< /Type /Pages /Kids [3 0 R] /Count 1 >>'],
    [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>`],
    ['<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'],
    ['<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'],
    [`<< /Length ${stream.length} /Filter /FlateDecode >>\nstream\n`, stream, '\nendstream'],
    [`<< /Title ${utf16Hex(title.slice(0, 200))} /Producer (KnotCanvas) >>`],
  ];
  const chunks: Uint8Array[] = [];
  let length = 0;
  const push = (part: string | Uint8Array) => {
    const bytes = typeof part === 'string' ? latin1(part) : part;
    chunks.push(bytes);
    length += bytes.length;
  };
  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  const offsets: number[] = [];
  objects.forEach((parts, index) => {
    offsets.push(length);
    push(`${index + 1} 0 obj\n`);
    parts.forEach(push);
    push('\nendobj\n');
  });
  const xref = length;
  push(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`);
  for (const offset of offsets) push(`${String(offset).padStart(10, '0')} 00000 n \n`);
  push(`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 7 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const file = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { file.set(chunk, offset); offset += chunk.length; }
  return file;
}
