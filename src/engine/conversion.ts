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

function medianCut(colors: Color[], limit: number): RGB[] {
  const boxes = [colors];
  while (boxes.length < limit) {
    let selected = -1;
    let selectedChannel = 0;
    let largestRange = -1;
    for (let i = 0; i < boxes.length; i++) {
      if (boxes[i].length < 2) continue;
      for (let c = 0; c < 3; c++) {
        let min = 255;
        let max = 0;
        for (const color of boxes[i]) {
          min = Math.min(min, color.rgb[c]);
          max = Math.max(max, color.rgb[c]);
        }
        if (max - min > largestRange) {
          selected = i;
          selectedChannel = c;
          largestRange = max - min;
        }
      }
    }
    if (selected < 0) break;
    const box = boxes[selected].slice().sort((a, b) =>
      a.rgb[selectedChannel] - b.rgb[selectedChannel] ||
      a.rgb[0] - b.rgb[0] || a.rgb[1] - b.rgb[1] || a.rgb[2] - b.rgb[2]);
    const half = box.reduce((sum, color) => sum + color.count, 0) / 2;
    let accumulated = 0;
    let split = 0;
    while (split < box.length - 1 && accumulated < half) {
      accumulated += box[split++].count;
    }
    boxes.splice(selected, 1, box.slice(0, split), box.slice(split));
  }
  return boxes.map(average);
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
 * Resize by nearest-neighbor sampling, composite alpha, quantize, and map to palette IDs.
 * The palette contains at most maxColors opaque colors; output is deterministic.
 */
export function convertImage(
  rgba: Uint8ClampedArray,
  sourceWidth: number,
  sourceHeight: number,
  options: ConversionOptions,
): ConversionResult {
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
  if (algorithm !== "median-cut" && algorithm !== "kmeans") throw new TypeError("invalid algorithm");
  if (dithering !== "none" && dithering !== "floyd-steinberg" && dithering !== "ordered") {
    throw new TypeError("invalid dithering");
  }
  const background = parseBackground(options.background ?? "#FFFFFF");
  const pixels: RGB[] = [];
  const histogram = new Map<string, Color>();
  for (let y = 0; y < options.height; y++) {
    const sy = Math.floor(y * sourceHeight / options.height);
    for (let x = 0; x < options.width; x++) {
      const sx = Math.floor(x * sourceWidth / options.width);
      const offset = (sy * sourceWidth + sx) * 4;
      const alpha = rgba[offset + 3] / 255;
      const rgb: RGB = [0, 1, 2].map((c) =>
        Math.round(rgba[offset + c] * alpha + background[c] * (1 - alpha))) as RGB;
      pixels.push(rgb);
      const key = hex(rgb);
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
  const cells: string[] = new Array(count);
  const bayer = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]];
  for (let y = 0; y < options.height; y++) {
    for (let x = 0; x < options.width; x++) {
      const index = y * options.width + x;
      const pixel = pixels[index];
      const adjustment = dithering === "ordered" ? (bayer[y % 4][x % 4] - 7.5) * 4 : 0;
      const adjusted = pixel.map((value) => Math.max(0, Math.min(255, value + adjustment))) as RGB;
      const selected = nearest(adjusted, paletteRGB);
      cells[index] = palette[selected].id;
      if (dithering === "floyd-steinberg") {
        const error = adjusted.map((value, c) => value - paletteRGB[selected][c]) as RGB;
        const spread = (nx: number, ny: number, weight: number) => {
          if (nx < 0 || nx >= options.width || ny >= options.height) return;
          const neighbor = pixels[ny * options.width + nx];
          for (let c = 0; c < 3; c++) neighbor[c] += error[c] * weight;
        };
        spread(x + 1, y, 7 / 16);
        spread(x - 1, y + 1, 3 / 16);
        spread(x, y + 1, 5 / 16);
        spread(x + 1, y + 1, 1 / 16);
      }
    }
  }
  return { width: options.width, height: options.height, cells, palette };
}
