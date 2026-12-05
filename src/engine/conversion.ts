/** A color in the generated palette. `id` is also the value used in cells. */
export interface PaletteColor {
  id: string;
  name: string;
  hex: string;
}

export interface ConversionOptions {
  width: number;
  height: number;
  maxColors: number;
  algorithm?: "median-cut" | "kmeans";
  dithering?: "none" | "floyd-steinberg" | "ordered";
  /** Opaque #RGB or #RRGGBB background used to composite alpha (default: white). */
  background?: string;
  /**
   * How source pixels become one cell when the source is larger than the output.
   * `nearest` (default) takes one pixel; `area` averages every pixel the cell covers.
   */
  sampling?: "nearest" | "area";
}

/** The same result with cells as indexes into `palette`; cheap to pass between threads. */
export interface IndexedConversionResult {
  width: number;
  height: number;
  indices: Uint32Array;
  palette: PaletteColor[];
}

export interface ConversionResult {
  width: number;
  height: number;
  cells: string[];
  palette: PaletteColor[];
}

type RGB = [number, number, number];
interface Color {
  rgb: RGB;
  count: number;
}
interface Box {
  colors: Color[];
  /** Widest channel range in the box and the first channel that has it. */
  range: number;
  channel: number;
}

function dimensions(width: number, height: number, label: string): number {
  if (!Number.isSafeInteger(width) || width <= 0 ||
      !Number.isSafeInteger(height) || height <= 0 ||
      !Number.isSafeInteger(width * height)) {
    throw new RangeError(`${label} dimensions must be positive safe integers`);
  }
  return width * height;
}

function parseBackground(value: string): RGB {
  if (!/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(value)) {
    throw new TypeError("background must be a #RGB or #RRGGBB color");
  }
  const hex = value.length === 4
    ? value.slice(1).split("").map((c) => c + c).join("")
    : value.slice(1);
  return [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)];
}

function distance(a: RGB, b: RGB): number {
  return (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
}

function nearest(rgb: RGB, palette: RGB[]): number {
  let best = 0;
  let bestDistance = Infinity;
  for (let i = 0; i < palette.length; i++) {
    const d = distance(rgb, palette[i]);
    if (d < bestDistance) {
      best = i;
      bestDistance = d;
    }
  }
  return best;
}

function average(colors: Color[]): RGB {
  const sum: RGB = [0, 0, 0];
  let count = 0;
  for (const color of colors) {
    count += color.count;
    for (let c = 0; c < 3; c++) sum[c] += color.rgb[c] * color.count;
  }
  return sum.map((value) => Math.round(value / count)) as RGB;
}

function box(colors: Color[]): Box {
  let range = -1;
  let channel = 0;
  for (let c = 0; c < 3; c++) {
    let min = 255;
    let max = 0;
    for (const color of colors) {
      const value = color.rgb[c];
      if (value < min) min = value;
      if (value > max) max = value;
    }
    if (max - min > range) {
      range = max - min;
      channel = c;
    }
  }
  return { colors, range, channel };
}

function medianCut(colors: Color[], limit: number): RGB[] {
  const boxes = [box(colors)];
  while (boxes.length < limit) {
    // Split the box with the widest channel; the first such box wins a tie.
    let selected = -1;
    let largestRange = -1;
    for (let i = 0; i < boxes.length; i++) {
      if (boxes[i].colors.length >= 2 && boxes[i].range > largestRange) {
        selected = i;
        largestRange = boxes[i].range;
      }
    }
    if (selected < 0) break;
    const channel = boxes[selected].channel;
    const sorted = boxes[selected].colors.slice().sort((a, b) =>
      a.rgb[channel] - b.rgb[channel] ||
      a.rgb[0] - b.rgb[0] || a.rgb[1] - b.rgb[1] || a.rgb[2] - b.rgb[2]);
    const half = sorted.reduce((sum, color) => sum + color.count, 0) / 2;
    let accumulated = 0;
    let split = 0;
    while (split < sorted.length - 1 && accumulated < half) {
      accumulated += sorted[split++].count;
    }
    boxes.splice(selected, 1, box(sorted.slice(0, split)), box(sorted.slice(split)));
  }
  return boxes.map((item) => average(item.colors));
}

function kmeans(colors: Color[], limit: number): RGB[] {
  // Start with the most common color, then repeatedly choose the farthest.
  let first = 0;
  for (let i = 1; i < colors.length; i++) {
    if (colors[i].count > colors[first].count) first = i;
  }
  let centers: RGB[] = [colors[first].rgb.slice() as RGB];
  const distances = colors.map((color) => distance(color.rgb, centers[0]));
  while (centers.length < limit) {
    let farthest = -1;
    let maxDistance = 0;
    for (let i = 0; i < colors.length; i++) {
      if (distances[i] > maxDistance) {
        farthest = i;
        maxDistance = distances[i];
      }
    }
    if (farthest < 0) break;
    const center = colors[farthest].rgb.slice() as RGB;
    centers.push(center);
    for (let i = 0; i < colors.length; i++) {
      distances[i] = Math.min(distances[i], distance(colors[i].rgb, center));
    }
  }
  for (let iteration = 0; iteration < 32; iteration++) {
    const groups: Color[][] = centers.map(() => []);
    for (const color of colors) groups[nearest(color.rgb, centers)].push(color);
    const next = groups.map((group, i) => group.length ? average(group) : centers[i]);
    if (next.every((center, i) => distance(center, centers[i]) === 0)) break;
    centers = next;
  }
  return centers;
}

function hex(rgb: RGB): string {
  return "#" + rgb.map((value) => value.toString(16).padStart(2, "0")).join("").toUpperCase();
}

/**
 * Resize, composite alpha, quantize, and map each cell to a palette index.
 * The palette contains at most maxColors opaque colors; output is deterministic.
 */
export function convertImageIndexed(
  rgba: Uint8ClampedArray,
  sourceWidth: number,
  sourceHeight: number,
  options: ConversionOptions,
): IndexedConversionResult {
  const sourcePixels = dimensions(sourceWidth, sourceHeight, "source");
  if (!(rgba instanceof Uint8ClampedArray) || rgba.length !== sourcePixels * 4) {
    throw new RangeError("RGBA buffer length must equal source width * height * 4");
  }
  if (!options || typeof options !== "object") throw new TypeError("options are required");
  const count = dimensions(options.width, options.height, "output");
  if (!Number.isSafeInteger(options.maxColors) || options.maxColors <= 0) {
    throw new RangeError("maxColors must be a positive safe integer");
  }
  const algorithm = options.algorithm ?? "median-cut";
  const dithering = options.dithering ?? "none";
  const sampling = options.sampling ?? "nearest";
  if (algorithm !== "median-cut" && algorithm !== "kmeans") throw new TypeError("invalid algorithm");
  if (dithering !== "none" && dithering !== "floyd-steinberg" && dithering !== "ordered") {
    throw new TypeError("invalid dithering");
  }
  if (sampling !== "nearest" && sampling !== "area") throw new TypeError("invalid sampling");
  const background = parseBackground(options.background ?? "#FFFFFF");
  const { width, height } = options;
  // Three channel values per cell. Error diffusion later adds fractions to them.
  const pixels = new Float64Array(count * 3);
  const histogram = new Map<number, Color>();
  for (let y = 0; y < height; y++) {
    const top = Math.floor(y * sourceHeight / height);
    const bottom = sampling === "area" ? Math.max(top + 1, Math.floor((y + 1) * sourceHeight / height)) : top + 1;
    for (let x = 0; x < width; x++) {
      const left = Math.floor(x * sourceWidth / width);
      const right = sampling === "area" ? Math.max(left + 1, Math.floor((x + 1) * sourceWidth / width)) : left + 1;
      let r = 0;
      let g = 0;
      let b = 0;
      for (let sy = top; sy < bottom; sy++) {
        for (let sx = left; sx < right; sx++) {
          const offset = (sy * sourceWidth + sx) * 4;
          const alpha = rgba[offset + 3] / 255;
          r += rgba[offset] * alpha + background[0] * (1 - alpha);
          g += rgba[offset + 1] * alpha + background[1] * (1 - alpha);
          b += rgba[offset + 2] * alpha + background[2] * (1 - alpha);
        }
      }
      const covered = (bottom - top) * (right - left);
      const rgb: RGB = [Math.round(r / covered), Math.round(g / covered), Math.round(b / covered)];
      const index = (y * width + x) * 3;
      pixels[index] = rgb[0];
      pixels[index + 1] = rgb[1];
      pixels[index + 2] = rgb[2];
      const key = rgb[0] << 16 | rgb[1] << 8 | rgb[2];
      const existing = histogram.get(key);
      if (existing) existing.count++;
      else histogram.set(key, { rgb, count: 1 });
    }
  }
  const colors = Array.from(histogram.values());
  const limit = Math.min(options.maxColors, colors.length);
  const candidates = limit === colors.length ? colors.map((color) => color.rgb)
    : algorithm === "median-cut" ? medianCut(colors, limit) : kmeans(colors, limit);
  const unique = new Map<string, RGB>();
  for (const color of candidates) unique.set(hex(color), color);
  const paletteRGB = Array.from(unique.values());
  const palette = paletteRGB.map((color, i) => ({
    id: `color-${i + 1}`,
    name: `Color ${i + 1}`,
    hex: hex(color),
  }));
  const size = paletteRGB.length;
  const paletteR = paletteRGB.map((color) => color[0]);
  const paletteG = paletteRGB.map((color) => color[1]);
  const paletteB = paletteRGB.map((color) => color[2]);
  const indices = new Uint32Array(count);
  // Without dithering a cell's choice depends only on its color, so each color is looked up once.
  const chosen = dithering === "none" ? new Map<number, number>() : null;
  const bayer = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]];
  const spread = (nx: number, ny: number, er: number, eg: number, eb: number, weight: number) => {
    if (nx < 0 || nx >= width || ny >= height) return;
    const neighbor = (ny * width + nx) * 3;
    pixels[neighbor] += er * weight;
    pixels[neighbor + 1] += eg * weight;
    pixels[neighbor + 2] += eb * weight;
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const cell = y * width + x;
      const adjustment = dithering === "ordered" ? (bayer[y % 4][x % 4] - 7.5) * 4 : 0;
      const r = Math.max(0, Math.min(255, pixels[cell * 3] + adjustment));
      const g = Math.max(0, Math.min(255, pixels[cell * 3 + 1] + adjustment));
      const b = Math.max(0, Math.min(255, pixels[cell * 3 + 2] + adjustment));
      const key = chosen ? r << 16 | g << 8 | b : 0;
      let selected = chosen?.get(key) ?? -1;
      if (selected < 0) {
        selected = 0;
        let bestDistance = Infinity;
        for (let i = 0; i < size; i++) {
          const d = (r - paletteR[i]) ** 2 + (g - paletteG[i]) ** 2 + (b - paletteB[i]) ** 2;
          if (d < bestDistance) {
            selected = i;
            bestDistance = d;
          }
        }
        chosen?.set(key, selected);
      }
      indices[cell] = selected;
      if (dithering === "floyd-steinberg") {
        const er = r - paletteR[selected];
        const eg = g - paletteG[selected];
        const eb = b - paletteB[selected];
        spread(x + 1, y, er, eg, eb, 7 / 16);
        spread(x - 1, y + 1, er, eg, eb, 3 / 16);
        spread(x, y + 1, er, eg, eb, 5 / 16);
        spread(x + 1, y + 1, er, eg, eb, 1 / 16);
      }
    }
  }
  return { width, height, indices, palette };
}

/** `convertImageIndexed` with cells as palette IDs, the form a pattern stores. */
export function convertImage(
  rgba: Uint8ClampedArray,
  sourceWidth: number,
  sourceHeight: number,
  options: ConversionOptions,
): ConversionResult {
  const { width, height, indices, palette } = convertImageIndexed(rgba, sourceWidth, sourceHeight, options);
  return { width, height, cells: Array.from(indices, (index) => palette[index].id), palette };
}
