/**
 * 生成精致的 DesktopAzur 应用图标（256x256 PNG + 标准 Windows ICO）
 * 设计：深海蓝圆角徽章 + 金色船锚与罗盘外环 + 粉白樱花星辉
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const SIZE = 256;

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePNG(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0;
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function encodeICO(pngBuf, size) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // ICO type
  header.writeUInt16LE(1, 4); // 1 image

  const entry = Buffer.alloc(16);
  entry[0] = size >= 256 ? 0 : size;
  entry[1] = size >= 256 ? 0 : size;
  entry[2] = 0;
  entry[3] = 0;
  entry.writeUInt16LE(1, 4); // planes
  entry.writeUInt16LE(32, 6); // bpp
  entry.writeUInt32LE(pngBuf.length, 8);
  entry.writeUInt32LE(22, 12); // offset

  return Buffer.concat([header, entry, pngBuf]);
}

function blendPixel(rgba, x, y, r, g, b, a) {
  if (x < 0 || x >= SIZE || y < 0 || y >= SIZE || a <= 0) return;
  const idx = (y * SIZE + x) * 4;
  const sa = Math.min(1, a);
  const da = rgba[idx + 3] / 255;
  const outA = sa + da * (1 - sa);
  if (outA <= 0) return;
  rgba[idx] = Math.round((r * sa + rgba[idx] * da * (1 - sa)) / outA);
  rgba[idx + 1] = Math.round((g * sa + rgba[idx + 1] * da * (1 - sa)) / outA);
  rgba[idx + 2] = Math.round((b * sa + rgba[idx + 2] * da * (1 - sa)) / outA);
  rgba[idx + 3] = Math.round(outA * 255);
}

function sdRoundRect(px, py, halfW, halfH, rad) {
  const qx = Math.abs(px) - halfW + rad;
  const qy = Math.abs(py) - halfH + rad;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - rad;
}

function sdSegment(px, py, ax, ay, bx, by) {
  const pax = px - ax, pay = py - ay;
  const bax = bx - ax, bay = by - ay;
  const h = Math.max(0, Math.min(1, (pax * bax + pay * bay) / (bax * bax + bay * bay || 1)));
  return Math.hypot(pax - bax * h, pay - bay * h);
}

function clamp01(v) {
  return Math.max(0, Math.min(1, v));
}

function renderIcon() {
  const rgba = Buffer.alloc(SIZE * SIZE * 4);
  const cx = SIZE / 2;
  const cy = SIZE / 2;

  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const px = x - cx + 0.5;
      const py = y - cy + 0.5;

      // 1. 圆角深海蓝底板
      const bgDist = sdRoundRect(px, py, 114, 114, 48);
      if (bgDist < 1.5) {
        const bgAlpha = clamp01(1.0 - bgDist / 1.5);
        const grad = clamp01((py + 114) / 228);
        const glow = Math.exp(-(px * px + (py + 28) * (py + 28)) / (2 * 82 * 82));
        let r = 14 + grad * 8 + glow * 32;
        let g = 34 + (1 - grad) * 32 + glow * 58;
        let b = 78 + (1 - grad) * 62 + glow * 92;

        // 外圈金边
        const borderDist = Math.abs(bgDist + 4.5);
        if (borderDist < 4.5) {
          const ba = clamp01(1 - borderDist / 4.5);
          r = r * (1 - ba) + 245 * ba;
          g = g * (1 - ba) + 196 * ba;
          b = b * (1 - ba) + 102 * ba;
        }
        blendPixel(rgba, x, y, r, g, b, bgAlpha);

        // 2. 内侧金色细罗盘环
        const distR = Math.hypot(px, py);
        const ringA = clamp01(1.6 - Math.abs(distR - 86));
        if (ringA > 0) {
          blendPixel(rgba, x, y, 255, 214, 128, ringA * 0.45);
        }

        // 3. 罗盘四向微光刻度
        const onDiag = Math.abs(Math.abs(px) - Math.abs(py)) < 2.2;
        if (onDiag && distR > 76 && distR < 94) {
          blendPixel(rgba, x, y, 165, 218, 255, 0.55);
        }

        // 4. 金色船锚主体
        let anchorD = Infinity;
        // 顶部圆环
        anchorD = Math.min(anchorD, Math.abs(Math.hypot(px, py + 58) - 16) - 5.5);
        // 竖杆
        anchorD = Math.min(anchorD, sdSegment(px, py, 0, -42, 0, 58) - 7.5);
        // 横梁
        anchorD = Math.min(anchorD, sdSegment(px, py, -36, -24, 36, -24) - 6.5);
        // 底部弧钩（左右对称弧）
        const hookR = Math.hypot(px, py - 8);
        if (py > 10 && Math.abs(px) < 58) {
          anchorD = Math.min(anchorD, Math.abs(hookR - 50) - 7.2);
        }
        // 左右锚尖三角
        anchorD = Math.min(anchorD, sdSegment(px, py, -46, 28, -56, 10) - 5.2);
        anchorD = Math.min(anchorD, sdSegment(px, py, -46, 28, -32, 22) - 4.6);
        anchorD = Math.min(anchorD, sdSegment(px, py, 46, 28, 56, 10) - 5.2);
        anchorD = Math.min(anchorD, sdSegment(px, py, 46, 28, 32, 22) - 4.6);

        // 船锚投影
        if (anchorD < 5.0 && anchorD > 0) {
          blendPixel(rgba, x, y, 8, 16, 36, clamp01(1 - anchorD / 5.0) * 0.45);
        }
        if (anchorD < 1.2) {
          const aa = clamp01(1.2 - anchorD);
          const shine = clamp01((58 - py) / 130);
          blendPixel(rgba, x, y, 255, 212 + shine * 34, 118 + shine * 85, aa);
        }

        // 5. 右上角樱花（五瓣粉白）
        const fx = px - 52;
        const fy = py + 52;
        const fr = Math.hypot(fx, fy);
        if (fr < 32) {
          const ang = Math.atan2(fy, fx) + 0.3;
          const petal = 14 + 9 * Math.cos(5 * ang) - 2.2 * Math.max(0, Math.cos(5 * ang));
          const fd = fr - petal;
          if (fd < 1.5) {
            const fa = clamp01(1.5 - fd);
            const coreMix = clamp01(1 - fr / 12);
            const pr = 255;
            const pg = 186 + coreMix * 55;
            const pb = 205 + coreMix * 40;
            blendPixel(rgba, x, y, pr, pg, pb, fa * 0.96);
          }
          if (fr < 5.5) {
            blendPixel(rgba, x, y, 255, 232, 130, clamp01(1.2 - fr / 5.5));
          }
        }

        // 6. 左下角四角星辉
        const sx = px + 56;
        const sy = py - 48;
        const sr = Math.hypot(sx, sy);
        if (sr < 20) {
          const starD = Math.abs(sx) * Math.abs(sy) / (sr + 0.01) + sr * 0.22 - 4.8;
          if (starD < 1.2) {
            blendPixel(rgba, x, y, 232, 246, 255, clamp01(1.2 - starD) * 0.95);
          }
        }
      }
    }
  }

  return rgba;
}

const root = path.resolve(__dirname, '..');
const assetsDir = path.join(root, 'src', 'assets');
const buildDir = path.join(root, 'build');
fs.mkdirSync(assetsDir, { recursive: true });
fs.mkdirSync(buildDir, { recursive: true });

const rgba = renderIcon();
const pngBuf = encodePNG(SIZE, SIZE, rgba);
const icoBuf = encodeICO(pngBuf, SIZE);

fs.writeFileSync(path.join(assetsDir, 'icon.png'), pngBuf);
fs.writeFileSync(path.join(buildDir, 'icon.ico'), icoBuf);
console.log(`✅ 图标生成完成: src/assets/icon.png (${pngBuf.length}B), build/icon.ico (${icoBuf.length}B)`);
