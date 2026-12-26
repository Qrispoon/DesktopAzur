const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktopAzur', {
  // 公共状态
  getState: () => ipcRenderer.invoke('state:get'),
  onStateUpdated: (cb) => ipcRenderer.on('state:updated', (_e, state) => cb(state)),

  // 桌宠窗口控制
  setIgnoreMouse: (ignore) => ipcRenderer.send('window:set-ignore-mouse', ignore),
  setFocusable: (focusable) => ipcRenderer.send('window:set-focusable', focusable),
  moveBy: (dx, dy) => ipcRenderer.send('window:move-by', dx, dy),
  startDrag: (charRect) => ipcRenderer.send('window:drag-start', charRect),
  endDrag: (charRect) => ipcRenderer.send('window:drag-end', charRect),
  hideWindow: () => ipcRenderer.invoke('window:hide'),
  saveScale: (scale) => ipcRenderer.invoke('window:save-scale', scale),
  setDisplayMode: (mode) => ipcRenderer.invoke('window:set-display-mode', mode),
  toggleHitZones: () => ipcRenderer.invoke('window:toggle-hit-zones'),
  toggleDnd: () => ipcRenderer.invoke('window:toggle-dnd'),
  openHub: (tab) => ipcRenderer.invoke('hub:open', tab),
  onRemind: (cb) => ipcRenderer.on('pet:remind', (_e, msg) => cb(msg)),
  onOathVoice: (cb) => ipcRenderer.on('pet:oath-voice', (_e, payload) => cb(payload)),
  onWelcomeBack: (cb) => ipcRenderer.on('pet:welcome-back', () => cb()),
  onResetInteraction: (cb) => ipcRenderer.on('window:reset-interaction', () => cb()),
  onDesktopContext: (cb) => ipcRenderer.on('pet:desktop-context', (_e, ctx) => cb(ctx)),
  onDockState: (cb) => ipcRenderer.on('pet:dock-state', (_e, info) => cb(info)),
  onSnapPreview: (cb) => ipcRenderer.on('pet:snap-preview', (_e, info) => cb(info)),

  // 语音、互动规则与封面
  getInteractionVoice: (payload) => ipcRenderer.invoke('voice:get-interaction', payload),
  getL2dRules: (voiceSkinId) => ipcRenderer.invoke('l2d:get-rules', voiceSkinId),
  saveL2dState: (key, l2dState) => ipcRenderer.invoke('l2d:save-state', { key, l2dState }),
  resetL2dState: (key) => ipcRenderer.invoke('l2d:reset-state', key),
  saveSkinPreview: (payload) => ipcRenderer.invoke('dock:save-skin-preview', payload),
  importChibiSpine: (payload) => ipcRenderer.invoke('dock:import-chibi-spine', payload),
  ensureChibiSpine: (payload) => ipcRenderer.invoke('dock:ensure-chibi-spine', payload),
  syncDockMissingAssets: () => ipcRenderer.invoke('dock:sync-missing-assets'),
  onDockSyncProgress: (cb) => ipcRenderer.on('dock:sync-progress', (_e, data) => cb(data)),

  // 船坞与秘书舰
  activateSkin: (payload) => ipcRenderer.invoke('dock:activate-skin', payload),
  deleteSkin: (payload) => ipcRenderer.invoke('dock:delete-skin', payload),
  toggleShipOath: (payload) => ipcRenderer.invoke('dock:toggle-oath', payload),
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
  onSupplyProgress: (cb) => ipcRenderer.on('supply:progress', (_e, data) => cb(data)),

  // 设置与 AI
  saveSettings: (patch) => ipcRenderer.invoke('settings:save', patch),
  chatWithAI: (payload) => ipcRenderer.invoke('ai:chat', payload),

  // 港区中心标签切换
  onHubSwitchTab: (cb) => ipcRenderer.on('hub:switch-tab', (_e, tab) => cb(tab)),
});
