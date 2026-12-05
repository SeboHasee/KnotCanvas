import { validatePattern, validatePatternSettings, type Pattern } from './pattern.ts';

const VERSION = 1;
const MAX_PROJECT_LENGTH = 8 * 1024 * 1024;
const MAX_CELLS = 250_000;
const MAX_PALETTE = 4096;
const MAX_TEXT_LENGTH = 256;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hasKeys(value: Record<string, unknown>, keys: string[]): boolean {
  const actual = Object.keys(value);
  return actual.length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

function checkText(value: unknown): boolean {
  return typeof value === 'string' && value.length <= MAX_TEXT_LENGTH;
}

// Bound work before invoking the engine validator, including on programmatic exports.
function checkSettingLimits(value: unknown): asserts value is Pattern {
  if (!isRecord(value) ||
      !hasKeys(value, ['id', 'name', 'width', 'height', 'cells', 'palette', 'startingDirection']) ||
      !checkText(value.id) || !checkText(value.name) ||
      !Number.isSafeInteger(value.width) || !Number.isSafeInteger(value.height) ||
      (value.width as number) <= 0 || (value.height as number) <= 0 ||
      (value.width as number) * (value.height as number) > MAX_CELLS ||
      !Array.isArray(value.cells) || value.cells.length > MAX_CELLS ||
      !Array.isArray(value.palette) || value.palette.length > MAX_PALETTE) {
    throw new Error('Invalid or oversized project pattern');
  }
  for (const color of value.palette) {
    if (!isRecord(color) || !hasKeys(color, ['id', 'name', 'hex']) ||
        !checkText(color.id) || !checkText(color.name) || !checkText(color.hex)) {
      throw new Error('Invalid or oversized project palette');
    }
  }
}

/**
 * Check a pattern against the project limits without reading its cells. Use it
 * for edits that keep the cell array and every palette ID, such as renaming or
 * recolouring; anything that replaces cells needs `checkPattern`.
 */
export function checkPatternSettings(pattern: Pattern): void {
  checkSettingLimits(pattern);
  validatePatternSettings(pattern);
}

/** Check a whole pattern against the project limits. */
export function checkPattern(value: unknown): asserts value is Pattern {
  checkSettingLimits(value);
  if (!value.cells.every(checkText)) throw new Error('Invalid or oversized project cells');
  validatePattern(value as Pattern);
}

/** Serialize a validated pattern as a versioned, portable JSON project. */
export function serializeProject(pattern: Pattern): string {
  checkPattern(pattern);
  const json = JSON.stringify({ version: VERSION, pattern });
  if (json.length > MAX_PROJECT_LENGTH) throw new Error('Project exceeds the maximum size');
  return json;
}

/** Parse a complete version 1 project; unknown versions and malformed patterns are rejected. */
export function parseProject(json: string): Pattern {
  if (typeof json !== 'string' || json.length > MAX_PROJECT_LENGTH) {
    throw new Error('Invalid or oversized project');
  }
  let project: unknown;
  try {
    project = JSON.parse(json) as unknown;
  } catch {
    throw new Error('Invalid project JSON');
  }
  if (!isRecord(project) || !hasKeys(project, ['version', 'pattern'])) {
    throw new Error('Invalid project schema');
  }
  if (project.version !== VERSION) throw new Error('Unsupported project version');
  checkPattern(project.pattern);
  return project.pattern;
}

function xmlText(value: string): string {
  const cleaned = Array.from(value, char => {
    const code = char.codePointAt(0)!;
    return (code < 0x20 && code !== 9 && code !== 10 && code !== 13) ||
      (code >= 0xd800 && code <= 0xdfff) || code === 0xfffe || code === 0xffff
      ? '\ufffd' : char;
  }).join('');
  return cleaned
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

/** Export the grid as an SVG with one unit square per cell. */
export function exportSvg(pattern: Pattern): string {
  checkPattern(pattern);
  const colors = new Map(pattern.palette.map(color => [color.id, color.hex]));
  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${pattern.width} ${pattern.height}" width="${pattern.width}" height="${pattern.height}" shape-rendering="crispEdges">`,
    `<title>${xmlText(pattern.name)}</title>`,
  ];
  for (let y = 0; y < pattern.height; y++) {
    for (let x = 0; x < pattern.width; x++) {
      const color = colors.get(pattern.cells[y * pattern.width + x])!;
      parts.push(`<rect x="${x}" y="${y}" width="1" height="1" fill="${color}"/>`);
    }
  }
  parts.push('</svg>');
  return parts.join('\n');
}

function csvField(value: string | number): string {
  let text = String(value);
  if (/^\s*[\t\r\n]/u.test(text) || /^\s*[=+\-@]/u.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

/** Export a spatial grid, palette and runs in alternating knotting order as CSV. */
export function exportCsv(pattern: Pattern): string {
  checkPattern(pattern);
  const lines: string[] = [];
  const row = (fields: (string | number)[]) => lines.push(fields.map(csvField).join(','));
  row(['Grid']);
  row(['Row', ...Array.from({ length: pattern.width }, (_, x) => `Column ${x + 1}`)]);
  for (let y = 0; y < pattern.height; y++) {
    row([y + 1, ...pattern.cells.slice(y * pattern.width, (y + 1) * pattern.width)]);
  }
  row(['Palette']);
  row(['Color ID', 'Color name', 'Hex']);
  for (const color of pattern.palette) row([color.id, color.name, color.hex]);
  row(['Instructions']);
  row(['Row', 'Direction', 'Start column', 'End column', 'Color ID', 'Count']);
  for (let y = 0; y < pattern.height; y++) {
    const forward = (y % 2 === 0) === (pattern.startingDirection === 'forward');
    const direction = forward ? 'forward' : 'backward';
    let start = forward ? 0 : pattern.width - 1;
    let previous = start;
    let color = pattern.cells[y * pattern.width + start];
    let count = 0;
    for (let position = 0; position < pattern.width; position++) {
      const x = forward ? position : pattern.width - 1 - position;
      const current = pattern.cells[y * pattern.width + x];
      if (current !== color) {
        row([y + 1, direction, start + 1, previous + 1, color, count]);
        start = x;
        color = current;
        count = 0;
      }
      count++;
      previous = x;
    }
    row([y + 1, direction, start + 1, previous + 1, color, count]);
  }
  return lines.join('\r\n') + '\r\n';
}
