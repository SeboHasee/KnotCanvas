/**
 * Project files. Version 2 is a ZIP container (docs/PROJECT_FORMAT.md);
 * version 1 was a single JSON document. Both are recognised by content, never
 * by file name, and version 1 is migrated when opened.
 */
import { DEFAULT_CONSTRUCTION, parseConstruction, type ConstructionSettings } from './construction.ts';
import { validatePattern, type Pattern } from './pattern.ts';
import { parseProject } from './project.ts';
import { looksLikeZip, zipRead, zipWrite } from './zip.ts';

export const PROJECT_MIME_TYPE = 'application/vnd.knotcanvas.project+zip';
export const FORMAT_VERSION = 2;
/** Optional capabilities this build understands. A file that requires anything else is refused. */
export const SUPPORTED_FEATURES: readonly string[] = [];

const MAX_CELLS = 250_000;
const MAX_PALETTE = 4096;
const MAX_TEXT = 256;
const MAX_JSON_BYTES = 2 * 1024 * 1024;
const EMPTY_CELL = 0xffff;
const LAYER_ID = 'layer-1';
const CELLS_ENTRY = `cells/${LAYER_ID}.bin`;

export type ProjectDocument = { pattern: Pattern; construction: ConstructionSettings };
export type DecodedProject = ProjectDocument & { sourceVersion: 1 | 2 };

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hasExactKeys(value: Record<string, unknown>, keys: string[]): boolean {
  const actual = Object.keys(value);
  return actual.length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.length <= MAX_TEXT;
}

function invalid(message: string): never {
  throw new Error(`Invalid project file: ${message}`);
}

/** Encode a project as a version 2 file. */
export async function encodeProjectFile(document: ProjectDocument, appVersion = ''): Promise<Uint8Array> {
  const { pattern } = document;
  validatePattern(pattern);
  const construction = parseConstruction(document.construction);
  if (pattern.width * pattern.height > MAX_CELLS) throw new Error('Project exceeds the maximum number of cells');
  if (pattern.palette.length > MAX_PALETTE) throw new Error('Project exceeds the maximum palette size');
  if (!isText(pattern.id) || !isText(pattern.name) || !isText(appVersion)) throw new Error('Project text is too long');
  for (const color of pattern.palette) {
    if (!isText(color.id) || !isText(color.name)) throw new Error('Project text is too long');
  }

  const indexOf = new Map(pattern.palette.map((color, index) => [color.id, index]));
  const cells = new Uint8Array(pattern.cells.length * 2);
  const view = new DataView(cells.buffer);
  pattern.cells.forEach((id, i) => view.setUint16(i * 2, indexOf.get(id)!, true));

  const json = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
  return zipWrite([
    // First and uncompressed, so the file type is readable at a fixed offset.
    { name: 'mimetype', data: new TextEncoder().encode(PROJECT_MIME_TYPE), compress: false },
    { name: 'manifest.json', data: json({
      format: 'knotcanvas', formatVersion: FORMAT_VERSION, requires: [],
      app: { name: 'KnotCanvas', version: appVersion }, id: pattern.id, name: pattern.name,
    }) },
    { name: 'design.json', data: json({
      width: pattern.width, height: pattern.height,
      palette: pattern.palette.map(({ id, name, hex }) => ({ id, name, hex })),
      layers: [{ id: LAYER_ID, name: 'Layer 1', visible: true, locked: false, cells: CELLS_ENTRY }],
    }) },
    { name: 'construction.json', data: json({
      ...construction, firstRowDirection: pattern.startingDirection === 'forward' ? 'right' : 'left',
    }) },
    { name: CELLS_ENTRY, data: cells },
  ]);
}

function readJson(entries: Map<string, Uint8Array>, name: string): Record<string, unknown> {
  const data = entries.get(name);
  if (!data) invalid(`${name} is missing`);
  if (data.length > MAX_JSON_BYTES) invalid(`${name} is too large`);
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data));
  } catch {
    invalid(`${name} is not valid JSON`);
  }
  if (!isRecord(value)) invalid(`${name} must be an object`);
  return value;
}

async function decodeVersion2(bytes: Uint8Array): Promise<ProjectDocument> {
  const entries = await zipRead(bytes);
  const mimetype = entries.get('mimetype');
  if (!mimetype || new TextDecoder().decode(mimetype) !== PROJECT_MIME_TYPE) invalid('not a KnotCanvas project');

  const manifest = readJson(entries, 'manifest.json');
  if (manifest.format !== 'knotcanvas' || !Number.isSafeInteger(manifest.formatVersion)) invalid('not a KnotCanvas project');
  if ((manifest.formatVersion as number) > FORMAT_VERSION) {
    throw new Error('This project was saved by a newer version of KnotCanvas. Update KnotCanvas to open it.');
  }
  if (manifest.formatVersion !== FORMAT_VERSION) invalid('unsupported format version');
  if (!hasExactKeys(manifest, ['format', 'formatVersion', 'requires', 'app', 'id', 'name'])) invalid('unexpected manifest fields');
  if (!Array.isArray(manifest.requires) || manifest.requires.length > 32 || !manifest.requires.every(isText)) invalid('bad feature list');
  const missing = (manifest.requires as string[]).filter(feature => !SUPPORTED_FEATURES.includes(feature));
  if (missing.length) {
    throw new Error(`This project uses features this version of KnotCanvas does not support (${missing.join(', ')}). Update KnotCanvas to open it.`);
  }
  if (!isRecord(manifest.app) || !hasExactKeys(manifest.app, ['name', 'version']) || !isText(manifest.app.name) || !isText(manifest.app.version)) invalid('bad application record');
  if (!isText(manifest.id) || !isText(manifest.name)) invalid('bad project name or id');

  const design = readJson(entries, 'design.json');
  if (!hasExactKeys(design, ['width', 'height', 'palette', 'layers'])) invalid('unexpected design fields');
  const { width, height, palette, layers } = design;
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || (width as number) < 1 || (height as number) < 1 ||
      (width as number) * (height as number) > MAX_CELLS) invalid('bad dimensions');
  if (!Array.isArray(palette) || palette.length < 1 || palette.length > MAX_PALETTE) invalid('bad palette');
  for (const color of palette) {
    if (!isRecord(color) || !hasExactKeys(color, ['id', 'name', 'hex']) || !isText(color.id) || !isText(color.name) || !isText(color.hex)) invalid('bad palette entry');
  }
  if (!Array.isArray(layers) || layers.length !== 1) invalid('exactly one layer is supported');
  const layer = layers[0];
  if (!isRecord(layer) || !hasExactKeys(layer, ['id', 'name', 'visible', 'locked', 'cells']) || !isText(layer.id) || !isText(layer.name) ||
      typeof layer.visible !== 'boolean' || typeof layer.locked !== 'boolean' || !isText(layer.cells)) invalid('bad layer');
  const cellData = entries.get(layer.cells as string);
  const cellCount = (width as number) * (height as number);
  if (!cellData || cellData.length !== cellCount * 2) invalid('cell data does not match the dimensions');

  const ids = (palette as { id: string }[]).map(color => color.id);
  const view = new DataView(cellData.buffer, cellData.byteOffset, cellData.byteLength);
  const cells = Array.from<string>({ length: cellCount });
  for (let i = 0; i < cellCount; i++) {
    const index = view.getUint16(i * 2, true);
    // The bottom layer has no transparent cells; EMPTY_CELL is reserved for upper layers.
    if (index === EMPTY_CELL || index >= ids.length) invalid('a cell refers to a colour that is not in the palette');
    cells[i] = ids[index];
  }

  const stored = readJson(entries, 'construction.json');
  const { firstRowDirection, ...rest } = stored;
  if (firstRowDirection !== 'right' && firstRowDirection !== 'left') invalid('bad first-row direction');
  let construction: ConstructionSettings;
  try {
    construction = parseConstruction(rest);
  } catch (error) {
    invalid(error instanceof Error ? error.message : 'bad construction settings');
  }

  const pattern: Pattern = {
    id: manifest.id as string,
    name: manifest.name as string,
    width: width as number,
    height: height as number,
    cells,
    palette: (palette as Pattern['palette']).map(({ id, name, hex }) => ({ id, name, hex })),
    startingDirection: firstRowDirection === 'right' ? 'forward' : 'backward',
  };
  try {
    validatePattern(pattern);
  } catch (error) {
    invalid(error instanceof Error ? error.message : 'bad pattern');
  }
  return { pattern, construction };
}

/**
 * Decode a project file of either version. Version 1 files carry no
 * construction settings; they get the defaults, which reproduce version 1
 * behaviour exactly (base strings along columns, knotted from the top).
 */
export async function decodeProjectFile(bytes: Uint8Array): Promise<DecodedProject> {
  if (looksLikeZip(bytes)) return { ...await decodeVersion2(bytes), sourceVersion: 2 };
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new Error('This file is not a KnotCanvas project.');
  }
  if (!text.trimStart().startsWith('{')) throw new Error('This file is not a KnotCanvas project.');
  return { pattern: parseProject(text), construction: { ...DEFAULT_CONSTRUCTION }, sourceVersion: 1 };
}
