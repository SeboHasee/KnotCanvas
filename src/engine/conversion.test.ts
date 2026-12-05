import { test } from "node:test";
import { deepStrictEqual, equal, notDeepStrictEqual, ok, throws } from "node:assert/strict";
import { convertImage, convertImageIndexed } from "./conversion.ts";

const rgba = (...pixels: number[][]) => new Uint8ClampedArray(pixels.flat());
const paletteCells = (result: ReturnType<typeof convertImage>) =>
  result.cells.map((id) => result.palette.find((color) => color.id === id)?.hex);

test("composites transparent and partially transparent pixels over the configured background", () => {
  const result = convertImage(rgba([255, 0, 0, 0], [255, 0, 0, 128], [1, 2, 3, 255]), 3, 1, {
    width: 3, height: 1, maxColors: 3, background: "#00F",
  });
  deepStrictEqual(paletteCells(result), ["#0000FF", "#80007F", "#010203"]);
  const defaultBackground = convertImage(rgba([0, 0, 0, 0]), 1, 1, {
    width: 1, height: 1, maxColors: 1,
  });
  equal(defaultBackground.palette[0].hex, "#FFFFFF");
});

test("nearest-neighbor resizing honors source and output edges", () => {
  const source = rgba([255, 0, 0, 255], [0, 255, 0, 255], [0, 0, 255, 255], [255, 255, 255, 255]);
  const enlarged = convertImage(source, 2, 2, { width: 4, height: 4, maxColors: 4 });
  deepStrictEqual(paletteCells(enlarged), [
    "#FF0000", "#FF0000", "#00FF00", "#00FF00",
    "#FF0000", "#FF0000", "#00FF00", "#00FF00",
    "#0000FF", "#0000FF", "#FFFFFF", "#FFFFFF",
    "#0000FF", "#0000FF", "#FFFFFF", "#FFFFFF",
  ]);
  const reduced = convertImage(source, 2, 2, { width: 1, height: 1, maxColors: 4 });
  deepStrictEqual(paletteCells(reduced), ["#FF0000"]);
  deepStrictEqual(Array.from(source), [255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255]);
});

test("algorithms produce bounded, deterministic palettes and valid cell references", () => {
  const source = rgba(...Array.from({ length: 32 }, (_, i) => [i * 8, 255 - i * 7, (i * 43) % 256, 255]));
  for (const algorithm of ["median-cut", "kmeans"] as const) {
    for (const dithering of ["none", "floyd-steinberg", "ordered"] as const) {
      const options = { width: 8, height: 4, maxColors: 5, algorithm, dithering };
      const result = convertImage(source, 8, 4, options);
      deepStrictEqual(convertImage(source, 8, 4, options), result);
      equal(result.cells.length, 32);
      ok(result.palette.length > 0 && result.palette.length <= 5);
      equal(new Set(result.palette.map((color) => color.id)).size, result.palette.length);
      equal(new Set(result.palette.map((color) => color.hex)).size, result.palette.length);
      ok(result.palette.every((color) => /^#[0-9A-F]{6}$/.test(color.hex) && color.name.length > 0));
      ok(result.cells.every((cell) => result.palette.some((color) => color.id === cell)));
    }
  }
});

test("weighted quantization accounts for pixel frequency", () => {
  const source = rgba([0, 0, 0, 255], [0, 0, 0, 255], [0, 0, 0, 255], [200, 200, 200, 255]);
  for (const algorithm of ["median-cut", "kmeans"] as const) {
    const result = convertImage(source, 4, 1, { width: 4, height: 1, maxColors: 1, algorithm });
    deepStrictEqual(result.palette.map((color) => color.hex), ["#323232"]);
  }
});

test("dithering changes threshold decisions and works on single-row and single-column images", () => {
  const levels = [0, 64, 96, 112, 128, 144, 160, 192, 255, 0, 64, 96, 112, 128, 144, 160];
  const source = rgba(...levels.map((value) => [value, value, value, 255]));
  for (const [width, height] of [[4, 4], [16, 1], [1, 16]]) {
    const options = { width, height, maxColors: 2, algorithm: "kmeans" as const };
    const none = convertImage(source, width, height, options);
    for (const dithering of ["ordered", "floyd-steinberg"] as const) {
      const dithered = convertImage(source, width, height, { ...options, dithering });
      notDeepStrictEqual(dithered.cells, none.cells);
      equal(dithered.cells.length, 16);
    }
  }
});

test("Floyd-Steinberg error diffusion does not wrap across row boundaries", () => {
  const source = rgba(...[160, 96, 192, 112, 144, 64].map((value) => [value, value, value, 255]));
  const result = convertImage(source, 2, 3, {
    width: 2, height: 3, maxColors: 2, algorithm: "kmeans", dithering: "floyd-steinberg",
  });
  deepStrictEqual(paletteCells(result), ["#A5A5A5", "#5B5B5B", "#A5A5A5", "#5B5B5B", "#A5A5A5", "#5B5B5B"]);
});

test("rejects malformed inputs and unsupported options", () => {
  const source = rgba([0, 0, 0, 255]);
  const options = { width: 1, height: 1, maxColors: 1 };
  for (const size of [0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    throws(() => convertImage(source, size, 1, options), RangeError);
    throws(() => convertImage(source, 1, 1, { ...options, width: size }), RangeError);
    throws(() => convertImage(source, 1, 1, { ...options, maxColors: size }), RangeError);
  }
  throws(() => convertImage(source, 2, 1, options), RangeError);
  throws(() => convertImage(new Uint8ClampedArray(5), 1, 1, options), RangeError);
  throws(() => convertImage(source, 1, 1, { ...options, background: "red" }), TypeError);
  throws(() => convertImage(source, 1, 1, { ...options, algorithm: "other" as never }), TypeError);
  throws(() => convertImage(source, 1, 1, { ...options, dithering: "other" as never }), TypeError);
});

test("area sampling averages every source pixel a cell covers", () => {
  // Two 2 × 2 blocks: one half black and half white, one solid red.
  const black = [0, 0, 0, 255];
  const white = [255, 255, 255, 255];
  const red = [255, 0, 0, 255];
  const source = rgba(black, white, red, red, white, black, red, red);
  const averaged = convertImage(source, 4, 2, { width: 2, height: 1, maxColors: 2, sampling: "area" });
  deepStrictEqual(paletteCells(averaged), ["#808080", "#FF0000"]);
  // Nearest sampling takes the top-left pixel of each block instead.
  deepStrictEqual(paletteCells(convertImage(source, 4, 2, { width: 2, height: 1, maxColors: 2 })), ["#000000", "#FF0000"]);
  // Blocks of unequal size still cover every source pixel exactly once.
  const uneven = convertImage(rgba(black, black, white), 3, 1, { width: 2, height: 1, maxColors: 2, sampling: "area" });
  deepStrictEqual(paletteCells(uneven), ["#000000", "#808080"]);
  // Enlarging has one source pixel per cell, so both samplings agree.
  const options = { width: 6, height: 2, maxColors: 3 };
  deepStrictEqual(convertImage(source, 4, 2, { ...options, sampling: "area" }), convertImage(source, 4, 2, options));
  throws(() => convertImage(source, 4, 2, { ...options, sampling: "other" as never }), TypeError);
});

test("area sampling composites transparency before averaging", () => {
  const source = rgba([255, 0, 0, 0], [0, 0, 0, 255]);
  const result = convertImage(source, 2, 1, { width: 1, height: 1, maxColors: 1, sampling: "area", background: "#FFF" });
  deepStrictEqual(paletteCells(result), ["#808080"]);
});

test("the indexed result describes the same cells as the pattern result", () => {
  const source = rgba(...Array.from({ length: 48 }, (_, i) => [i * 5, (i * 37) % 256, 255 - i * 4, 255]));
  for (const dithering of ["none", "floyd-steinberg", "ordered"] as const) {
    const options = { width: 4, height: 3, maxColors: 4, dithering, sampling: "area" as const };
    const indexed = convertImageIndexed(source, 8, 6, options);
    const pattern = convertImage(source, 8, 6, options);
    ok(indexed.indices instanceof Uint32Array);
    deepStrictEqual(indexed.palette, pattern.palette);
    deepStrictEqual(Array.from(indexed.indices, (index) => indexed.palette[index].id), pattern.cells);
  }
});
