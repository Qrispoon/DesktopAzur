const path = require('path');
const fs = require('fs');
const { compileAllToDir } = require('../src/core/indexBuilder');

async function main() {
  const outDir = path.resolve(__dirname, '..', 'data');
  const fallbackCacheDir = path.join(process.env.APPDATA || '', 'desktop-azur', 'cache');
  console.log('正在拉取并编译紧凑本地索引...');
  console.log('输出目录:', outDir);
  console.log('回退缓存:', fallbackCacheDir);

  const res = await compileAllToDir(outDir, fallbackCacheDir);

  const sizes = ['supply_index.json', 'voices_index.json', 'l2d_rules_index.json'].map((name) => {
    const p = path.join(outDir, name);
    const mb = (fs.statSync(p).size / 1024 / 1024).toFixed(2);
    return { name, mb: `${mb} MB` };
  });

  console.log('\n✅ 编译完成！');
  console.log('supply_index:', res.supply.stats);
  console.log('voices_index skins:', res.voices.skinCount);
  console.log('l2d_rules_index:', { skins: res.l2dRules.skinCount, totalRules: res.l2dRules.totalRules });
  console.log('文件体积:', sizes);
}

main().catch((err) => {
  console.error('❌ 编译失败:', err);
  process.exit(1);
});
