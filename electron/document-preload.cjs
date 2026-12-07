const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('voexTabs', {
  openDocument: href => ipcRenderer.send('document:open', href),
  closeDocument: () => ipcRenderer.send('document:close')
})
