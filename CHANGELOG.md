# Changelog

本项目的重要变更均记录于此文件，格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)。

## [0.1.0] - 2026-12-26

### Added
- **三合一高清渲染引擎**：集成 PixiJS、Live2D（Cubism 4，支持官方拖拽与彩蛋规则、誓约婚戒 `Paramring`、状态持久化及彩蛋秘籍）、Spine 动态立绘与高清静态原画渲染。
- **港区中心（船坞 / 秘书舰 / 换装商城 / 设置）**：
  - 统一原版 5:7 竖卡比例与誓约樱粉舰娘名。
  - 船坞皮肤按官方编号固定排序，支持「换装置顶」联动封面。
  - 5 槽位拖拽排序秘书舰，候选池支持「按舰名归类」与「每次随机皮肤」。
  - 基于本地预编译索引（`data/`）的 0ms 秒开多维筛选换装商城与一键下载入船坞。
  - 船坞新增 **「🔄 刷新资源」** 按钮，可一键扫描并补全缺失的 Q 版动态骨骼、封面图、静态 Q 版图、`voiceSkinId` 与舰娘元数据。
  - 新增开机自动启动（`app.setLoginItemSettings`）与角色无级缩放防裁切。
- **在线 SD Q 版 Spine 自动缓存与状态机**：按需拉取 `algwiki.moe` 的 SD Q 版骨骼并缓存至 `models/sd_cache/`，内置散步 / 坐下 / 打盹 / 拖拽拎起 / 庆祝状态机及文件完整性校验。
- **专注计时与「委托完成！」横幅**：右键菜单提供 15 分钟 / 30 分钟 / 1 小时及自定义专注计时，头顶倒计时胶囊，完成时弹出碧蓝原版海军蓝 + 琥珀金斜切「委托完成！」横幅、胜利和弦音效、`mission_complete` / `mvp` 语音与一键休息/再来一轮。
- **全场景语音与 AI 陪聊**：支持多区域互动语音、待机与互动频率彩蛋、气泡精确跟随音频播放时长，以及双击唤出的 OpenAI 兼容 AI 陪聊窗口。
- **5 项物理与桌面互动升级**：
  - Win32 + `DwmGetWindowAttribute` 常驻感知桥实现窗口顶部边框磁吸偷看、窗口移动跟随及关闭/最小化平滑落回桌面。
  - 摸头来回轻抚触发 Live2D 柔和眯眼微表情与小爱心；拖拽拎起超过 0.5 秒触发慌张 `drag` 语音与反馈。
  - Windows GSMTC 系统媒体播放感知，放歌时柔和节奏晃头并飘出小音符。
  - 深夜（23:00–05:00）前台 IDE 检测与专属催睡吐槽；全屏游戏/应用自动进入临时勿扰。
- **全链路高刷适配（60–240Hz）**：PixiJS 渲染 ticker 解除帧率上限（`maxFPS = 0`），主进程拖拽与窗口落回动画根据显示器 `displayFrequency` 动态计算刷新间隔。
- **主目录轻量原生启动器**：新增 `scripts/build-launcher.js` 与 `npm run build-launcher`，使用系统自带 `csc.exe` 编译带应用图标的轻量 `DesktopAzur.exe` 启动器。

### Fixed
- 修复 Q 版 Spine 默认待机动作因字母序误选 `normal` 而非 `stand` 的问题。
- 修复 Q 版 Spine 包围盒估算与底边间距不足导致的下半身裁切问题，新增 `clampChibiBottomInStage()` 实时底边护栏及主进程统一任务栏上方钳制 `clampPetBoundsAboveTaskbar()`。
- 修复 Q 版动画播放后 `clampChibiBottomInStage()` 累积减法导致角色与按钮忽远忽近、位置漂移的问题，改为每帧从基准地平线平滑计算抬升量 `clampLiftY`。
- 修复 Q 版单次动作（如 `dance` / `victory` / 互动点击）播到一半被状态机强行打断的问题，新增 `isOneShotPlaying()` 与 `playOneShotEmote()` 等待动作完整播放结束。
- 修复窗口磁吸偷看在透明覆盖层与最大化/贴顶窗口下失效的问题，升级为 `top-edge` / `top-inner` 双模式磁吸并将预览胶囊移至角色头顶上方。
- 修复播放 Q 版动画后底部「立绘 / Q版」切换按钮合成消失与位置偏移的问题，移除 `backdrop-filter` 并绑定稳定脚底基准点 `getAnchorFootPoint()`。
