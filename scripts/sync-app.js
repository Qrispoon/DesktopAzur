const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const RES = path.join(ROOT, 'dist', 'win-unpacked', 'resources');
const APP_OUT = path.join(RES, 'app');
const DATA_OUT = path.join(RES, 'data');

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDir(s, d);
    else if (entry.isFile()) fs.copyFileSync(s, d);
  }
}

const t0 = Date.now();
if (!fs.existsSync(RES)) {
  console.error('❌ 未找到 dist/win-unpacked/resources，请先运行一次 npm run build 生成基础目录。');
  process.exit(1);
}

copyDir(path.join(ROOT, 'src'), path.join(APP_OUT, 'src'));
fs.copyFileSync(path.join(ROOT, 'package.json'), path.join(APP_OUT, 'package.json'));
if (fs.existsSync(path.join(ROOT, 'data'))) {
  copyDir(path.join(ROOT, 'data'), DATA_OUT);
}
const sensorSrc = path.join(ROOT, 'build', 'DesktopSensor.exe');
const sensorDst = path.join(RES, 'DesktopSensor.exe');
if (fs.existsSync(sensorSrc)) {
  try {
    const needCopy =
      !fs.existsSync(sensorDst) ||
      fs.statSync(sensorSrc).size !== fs.statSync(sensorDst).size ||
      fs.statSync(sensorSrc).mtimeMs > fs.statSync(sensorDst).mtimeMs;
    if (needCopy) {
      fs.copyFileSync(sensorSrc, sensorDst);
    }
  } catch (err) {
    console.warn(`⚠️ DesktopSensor.exe 正被运行中的进程占用，已跳过覆盖（重启桌宠后生效）：${err?.code || err?.message}`);
  }
}

console.log(`✅ 热同步完成 (${Date.now() - t0}ms) -> ${APP_OUT}`);
