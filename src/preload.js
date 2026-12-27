const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, cb) {
  if (typeof cb !== 'function') return () => {};
  const handler = (_e, ...args) => cb(...args);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

contextBridge.exposeInMainWorld('desktopAzur', {
  // 公共状态
  getState: () => ipcRenderer.invoke('state:get'),
  onStateUpdated: (cb) => subscribe('state:updated', cb),

  // 桌宠窗口控制
  setIgnoreMouse: (ignore) => ipcRenderer.send('window:set-ignore-mouse', ignore),
  setFocusable: (focusable) => ipcRenderer.send('window:set-focusable', focusable),
  moveBy: (dx, dy) => ipcRenderer.send('window:move-by', dx, dy),
  startDrag: (charRect) => ipcRenderer.send('window:drag-start', charRect),
  endDrag: (charRect) => ipcRenderer.send('window:drag-end', charRect),
  reportCharRect: (charRect) => ipcRenderer.send('window:char-rect', charRect),
  hideWindow: () => ipcRenderer.invoke('window:hide'),
  saveScale: (scale) => ipcRenderer.invoke('window:save-scale', scale),
  setDisplayMode: (mode) => ipcRenderer.invoke('window:set-display-mode', mode),
  toggleHitZones: () => ipcRenderer.invoke('window:toggle-hit-zones'),
  openHub: (tab) => ipcRenderer.invoke('hub:open', tab),
  onRemind: (cb) => subscribe('pet:remind', cb),
  onOathVoice: (cb) => subscribe('pet:oath-voice', cb),
  onWelcomeBack: (cb) => subscribe('pet:welcome-back', cb),
  onVoiceEvent: (cb) => subscribe('pet:voice-event', cb),
  onResetInteraction: (cb) => subscribe('window:reset-interaction', cb),
  onDesktopContext: (cb) => subscribe('pet:desktop-context', cb),
  onDockState: (cb) => subscribe('pet:dock-state', cb),
  onSnapPreview: (cb) => subscribe('pet:snap-preview', cb),
  onVisibilityChange: (cb) => subscribe('pet:visibility-change', cb),

  // 语音、互动规则与封面
  getInteractionVoice: (payload) => ipcRenderer.invoke('voice:get-interaction', payload),
  getVoiceCatalog: (payload) => ipcRenderer.invoke('voice:get-catalog', payload),
  saveVoicePool: (payload) => ipcRenderer.invoke('voice:save-pool', payload),
  previewVoice: (payload) => ipcRenderer.invoke('voice:preview', payload),
  getL2dRules: (voiceSkinId) => ipcRenderer.invoke('l2d:get-rules', voiceSkinId),

  // 轻游戏养成（亲密 / 心情 / 后宅存粮 / 补给商店 / 日周任务）
  gameInteract: (payload) => ipcRenderer.invoke('game:interact', payload),
  gameBuyFood: (payload) => ipcRenderer.invoke('game:buy-food', payload),
  gameFeedFood: (payload) => ipcRenderer.invoke('game:feed-food', payload),
  gameClaimTask: (payload) => ipcRenderer.invoke('game:claim-task', payload),
  gameClaimAllTasks: () => ipcRenderer.invoke('game:claim-all-tasks'),
  gameCompleteFocus: (payload) => ipcRenderer.invoke('game:complete-focus', payload),
  gameDebugAdjust: (payload) => ipcRenderer.invoke('game:debug-adjust', payload),
  saveL2dState: (key, l2dState) => ipcRenderer.invoke('l2d:save-state', { key, l2dState }),
  resetL2dState: (key) => ipcRenderer.invoke('l2d:reset-state', key),
  saveSkinPreview: (payload) => ipcRenderer.invoke('dock:save-skin-preview', payload),
  importChibiSpine: (payload) => ipcRenderer.invoke('dock:import-chibi-spine', payload),
  ensureChibiSpine: (payload) => ipcRenderer.invoke('dock:ensure-chibi-spine', payload),
  syncDockMissingAssets: () => ipcRenderer.invoke('dock:sync-missing-assets'),
  onDockSyncProgress: (cb) => subscribe('dock:sync-progress', cb),

  // 船坞与秘书舰
  activateSkin: (payload) => ipcRenderer.invoke('dock:activate-skin', payload),
  deleteSkin: (payload) => ipcRenderer.invoke('dock:delete-skin', payload),
  toggleShipOath: (payload) => ipcRenderer.invoke('dock:toggle-oath', payload),
  markShipIntroduced: (shipId) => ipcRenderer.invoke('dock:mark-introduced', { shipId }),
  setPreferredSkin: (payload) => ipcRenderer.invoke('dock:set-preferred-skin', payload),
  importLocalFolder: (shipName) => ipcRenderer.invoke('dock:import-local', shipName),
  nextSecretary: () => ipcRenderer.invoke('secretary:next'),
  addSecretary: (payload) => ipcRenderer.invoke('secretary:add', payload),
  updateSecretarySlot: (payload) => ipcRenderer.invoke('secretary:update-slot', payload),
  removeSecretarySlot: (index) => ipcRenderer.invoke('secretary:remove-slot', index),
  selectSecretarySlot: (index) => ipcRenderer.invoke('secretary:select-slot', index),
  reorderSecretaries: (payload) => ipcRenderer.invoke('secretary:reorder', payload),
  toggleSecretaryPool: (payload) => ipcRenderer.invoke('secretary:toggle-pool', payload),
  setSecretaryPool: (list) => ipcRenderer.invoke('secretary:set-pool', list),
  rollSecretariesFromPool: () => ipcRenderer.invoke('secretary:roll-from-pool'),

  // 换装商城
  searchSupply: (payload) => ipcRenderer.invoke('supply:search', payload),
  refreshSupplyIndex: () => ipcRenderer.invoke('supply:refresh-index'),
  downloadSupply: (item) => ipcRenderer.invoke('supply:download', item),
  onSupplyProgress: (cb) => subscribe('supply:progress', cb),

  // 设置与 AI
  saveSettings: (patch) => ipcRenderer.invoke('settings:save', patch),
  chatWithAI: (payload) => ipcRenderer.invoke('ai:chat', payload),

  // 诊断日志
  logEvent: (level, tag, message, data) => ipcRenderer.send('log:write', { level, tag, message, data }),
  openLogsDir: () => ipcRenderer.invoke('log:open-dir'),

  // 港区中心标签切换
  onHubSwitchTab: (cb) => subscribe('hub:switch-tab', cb),
});
