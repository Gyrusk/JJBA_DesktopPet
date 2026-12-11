const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('pet', {
  init: () => ipcRenderer.invoke('init'),
  update: (patch) => ipcRenderer.send('update', patch),
  mouseOverPet: (over) => ipcRenderer.send('mouse-over-pet', over),
  openPanel: (tab) => ipcRenderer.send('open-panel', tab),
  panel: (action) => ipcRenderer.send('panel', action),
  command: (c, arg) => ipcRenderer.send('pet-cmd', c, arg),
  capture: () => ipcRenderer.invoke('capture'),
  setWallpaper: (rel) => ipcRenderer.invoke('set-wallpaper', rel),
  shortcut: () => ipcRenderer.invoke('shortcut'),
  on: (ch, fn) => ipcRenderer.on(ch, (_, ...a) => fn(...a)),
})
