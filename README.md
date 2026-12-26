# 长门好可爱

## DesktopAzur

基于 **Electron + PixiJS** 打造的《碧蓝航线》Windows 桌面伙伴应用，支持透明点击穿透、Live2D / Spine / 静态原画与动态 SD Q 版骨骼渲染、高刷自适应（60 / 120 / 144 / 165 / 240Hz）、港区船坞管理、专注计时与桌面感知互动。

### 核心特性

- **三合一高清渲染引擎 & 高刷自适应**：支持 Live2D（Cubism 4，对齐官方拖拽与彩蛋规则、誓约婚戒 `Paramring`、状态持久化与彩蛋秘籍）、Spine 动态立绘、高清静态立绘与在线按需缓存 SD Q 版 Spine 骨骼；渲染 ticker 与拖拽/落回动画自动跟随显示器原生高刷率。
- **港区中心**：原版 5:7 竖卡比例、誓约樱粉名、皮肤按官方编号固定排序与「换装置顶」、5 槽位拖拽排序秘书舰与候选池（按舰名归类 + 随机皮肤）、本地预编译索引 0ms 秒开多维筛选换装商城、「🔄 刷新资源」一键补全缺失 Q 版骨骼/封面/元数据、开机自启。
- **物理与桌面互动**：窗口顶部边框磁吸偷看（支持普通浮窗与最大化贴顶窗口，始终保持在任务栏上方）、摸头眯眼微表情与小爱心、拎起超过 0.5 秒慌张反馈、Windows GSMTC 放歌律动、深夜 IDE 催睡与全屏应用自动临时勿扰。
- **专注计时 & AI 陪聊**：右键专注计时（15/30/60 分钟与自定义）、头顶倒计时胶囊、碧蓝原版海军蓝 + 琥珀金斜切「委托完成！」收官横幅与胜利和弦音效；双击角色唤出 OpenAI 兼容 AI 陪聊。

### 快速开始

```bash
# 安装依赖
npm install

# 开发启动
npm start

# 热同步源码与数据至 dist/win-unpacked/resources/app
npm run sync-app

# 生成主目录轻量原生启动器 DesktopAzur.exe
npm run build-launcher

# 打包 Windows 目录版
npm run build

# 重建本地预编译索引
npm run sync-index
```

生成后可直接双击主目录的 `DesktopAzur.exe`（优先启动 `dist/win-unpacked/DesktopAzur.exe`，否则以无黑窗方式启动 Electron 开发环境）。
