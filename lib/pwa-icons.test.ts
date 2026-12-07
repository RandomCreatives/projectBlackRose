import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { inflateSync } from "node:zlib";
import manifest from "../app/manifest";
import { brandAssets } from "./brand-assets";

const publicFile = (url: string) => join(process.cwd(), "public", url.slice(1));
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

// The generator writes opaque, non-interlaced 8-bit RGB PNGs. Decode them with
// Node's built-ins so these asset checks don't need ImageMagick at test/runtime.
function readRgbPng(url: string) {
  const png = readFileSync(publicFile(url));
  assert.ok(png.subarray(0, 8).equals(pngSignature), `${url} is not a PNG`);
  let offset = 8;
  let width = 0;
  let height = 0;
  let hasTransparency = false;
  const idat: Buffer[] = [];
  while (offset < png.length) {
    const length = png.readUInt32BE(offset);
    const type = png.toString("ascii", offset + 4, offset + 8);
    const chunk = png.subarray(offset + 8, offset + 8 + length);
    if (type === "IHDR") {
      width = chunk.readUInt32BE(0);
      height = chunk.readUInt32BE(4);
      assert.equal(chunk[8], 8, `${url} must be 8-bit`);
      assert.equal(chunk[9], 2, `${url} must be RGB without an alpha channel`);
      assert.equal(chunk[12], 0, `${url} must not be interlaced`);
    } else if (type === "IDAT") {
      idat.push(chunk);
    } else if (type === "tRNS") {
      hasTransparency = true;
    }
    offset += length + 12;
    if (type === "IEND") break;
  }
  assert.ok(width && height && idat.length, `${url} is missing PNG data`);
  assert.equal(hasTransparency, false, `${url} must be opaque`);
  const scanlines = inflateSync(Buffer.concat(idat));
  const stride = width * 3;
  assert.equal(scanlines.length, (stride + 1) * height);
  const pixels = Buffer.alloc(stride * height);

  for (let y = 0; y < height; y++) {
    const filter = scanlines[y * (stride + 1)];
    assert.ok(filter <= 4, `Unknown PNG filter ${filter}`);
    for (let x = 0; x < stride; x++) {
      const i = y * stride + x;
      const value = scanlines[y * (stride + 1) + 1 + x];
      const left = x >= 3 ? pixels[i - 3] : 0;
      const above = y ? pixels[i - stride] : 0;
      const upperLeft = y && x >= 3 ? pixels[i - stride - 3] : 0;
      let predictor = 0;
      if (filter === 1) predictor = left;
      if (filter === 2) predictor = above;
      if (filter === 3) predictor = Math.floor((left + above) / 2);
      if (filter === 4) {
        const p = left + above - upperLeft;
        const dl = Math.abs(p - left);
        const da = Math.abs(p - above);
        const du = Math.abs(p - upperLeft);
        predictor = dl <= da && dl <= du ? left : da <= du ? above : upperLeft;
      }
      pixels[i] = (value + predictor) & 255;
    }
  }
  return { width, height, pixels };
}

const expectedPngs: Array<[string, number]> = [
  [brandAssets.browser.png16, 16],
  [brandAssets.browser.png32, 32],
  [brandAssets.browser.png48, 48],
  [brandAssets.browser.png192, 192],
  [brandAssets.browser.png512, 512],
  [brandAssets.app.appleTouch, 180],
  [brandAssets.app.icon192, 192],
  [brandAssets.app.icon512, 512],
  [brandAssets.app.maskable192, 192],
  [brandAssets.app.maskable512, 512],
];

for (const [url, size] of expectedPngs) {
  const image = readRgbPng(url);
  assert.equal(image.width, size, `${url} width`);
  assert.equal(image.height, size, `${url} height`);
}

const ico = readFileSync(publicFile(brandAssets.browser.ico));
assert.equal(ico.readUInt16LE(0), 0);
assert.equal(ico.readUInt16LE(2), 1);
assert.equal(ico.readUInt16LE(4), 3);
assert.deepEqual([ico[6], ico[22], ico[38]], [16, 32, 48]);

const appManifest = manifest();
assert.deepEqual(appManifest.icons, [
  { src: brandAssets.app.icon192, sizes: "192x192", type: "image/png", purpose: "any" },
  { src: brandAssets.app.icon512, sizes: "512x512", type: "image/png", purpose: "any" },
  { src: brandAssets.app.maskable192, sizes: "192x192", type: "image/png", purpose: "maskable" },
  { src: brandAssets.app.maskable512, sizes: "512x512", type: "image/png", purpose: "maskable" },
]);
assert.equal(appManifest.shortcuts?.length, 4);
for (const shortcut of appManifest.shortcuts ?? []) {
  assert.equal(shortcut.icons?.[0]?.src, brandAssets.app.icon192);
}

// Check the rendered app PNGs, not just their declared dimensions. Their
// centred artwork should be the whole browser illustration, not a face crop.
// Allow small colour differences from the different resampling sizes.
const reference = readRgbPng(brandAssets.browser.png512);
function regularArtSize(size: number) {
  const rounded = Math.round(size * 0.82);
  return rounded + ((size - rounded) % 2);
}
for (const [url, size, maskable] of [
  [brandAssets.app.appleTouch, 180, false],
  [brandAssets.app.icon192, 192, false],
  [brandAssets.app.icon512, 512, false],
  [brandAssets.app.maskable192, 192, true],
  [brandAssets.app.maskable512, 512, true],
] as const) {
  const { pixels } = readRgbPng(url);
  const artSize = maskable ? (size * 9) / 16 : regularArtSize(size);
  const start = (size - artSize) / 2;
  if (maskable) {
    // All four corners fit inside Android's 80%-diameter safe circle.
    assert.ok(Math.hypot(artSize / 2, artSize / 2) < size * 0.4);
  }
  let minX: number = size, minY: number = size, maxX = -1, maxY = -1;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 3;
      if (pixels[i] === 228 && pixels[i + 1] === 144 && pixels[i + 2] === 72) continue;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }
  assert.deepEqual([minX, minY, maxX, maxY], [start, start, start + artSize - 1, start + artSize - 1]);

  let difference = 0, samples = 0;
  const step = Math.max(1, Math.floor(artSize / 64));
  for (let y = 0; y < artSize; y += step) {
    for (let x = 0; x < artSize; x += step) {
      const refX = Math.floor(((x + 0.5) * reference.width) / artSize);
      const refY = Math.floor(((y + 0.5) * reference.height) / artSize);
      const refIndex = (refY * reference.width + refX) * 3;
      const index = ((start + y) * size + start + x) * 3;
      for (let c = 0; c < 3; c++) difference += Math.abs(pixels[index + c] - reference.pixels[refIndex + c]);
      samples += 3;
    }
  }
  assert.ok(difference / samples < 12, `${url} does not match the complete illustration`);
}

const serviceWorker = readFileSync("public/sw.js", "utf8");
for (const url of [brandAssets.browser.ico, ...expectedPngs.map(([path]) => path)]) {
  assert.ok(serviceWorker.includes(`"${url}"`), `${url} must be precached for offline use`);
}
console.log("PWA logo assets, manifest and maskable safe areas: OK");
