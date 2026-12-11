const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('pet', {
  init: () => ipcRenderer.invoke('init'),
  update: (patch) => ipcRenderer.send('update', patch),
  roster: (op, a, b) => ipcRenderer.invoke('roster', op, a, b),
  mouseOverPet: (over) => ipcRenderer.send('mouse-over-pet', over),
  menu: (info) => ipcRenderer.send('menu', info),
  command: (c, ...a) => ipcRenderer.send('pet-cmd', c, ...a),
  positions: (p) => ipcRenderer.send('positions', p),
  stats: (s) => ipcRenderer.send('stats', s),
  openManager: (tab) => ipcRenderer.send('open-manager', tab),
  window: (action) => ipcRenderer.send('window', action),
  shortcut: () => ipcRenderer.invoke('shortcut'),
  openPacks: () => ipcRenderer.invoke('open-packs'),
  on: (ch, fn) => ipcRenderer.on(ch, (_, ...a) => fn(...a)),
})
