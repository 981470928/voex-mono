const path = require('node:path')
const { app, BrowserWindow, Menu, nativeTheme } = require('electron')
const { createTabs, barHeight } = require('./tabs.cjs')

const development = 'https://dev.jmin.win'
const production = 'https://voex.jmin.win'
let mainWindow
let host

function httpAddress(address) {
  const url = URL.parse(address)
  if (url && ['http:', 'https:'].includes(url.protocol)) return url.href
}

function askForAddress() {
  if (!host?.canSwitchEnvironment()) return
  const prompt = new BrowserWindow({
    parent: mainWindow, modal: true, title: '自定义地址',
    width: 440, height: 155, useContentSize: true, resizable: false,
    webPreferences: { preload: path.join(__dirname, 'address-preload.cjs'), sandbox: true }
  })
  prompt.setMenu(null)
  prompt.webContents.ipc.on('select-address', (event, address) => {
    if (event.senderFrame !== prompt.webContents.mainFrame || typeof address !== 'string') return
    const url = httpAddress(address)
    if (!url) return
    prompt.close()
    host?.openWorkspace(url)
  })
  prompt.loadFile(path.join(__dirname, 'address.html'))
}

function configureMenu() {
  const menu = process.platform === 'darwin' ? [{ role: 'appMenu' }, { role: 'editMenu' }] : []
  if (!app.isPackaged) {
    menu.push({
      label: '调试',
      submenu: [{
        id: 'switch-environment', label: '切换环境',
        submenu: [
          { label: '开发环境（dev.jmin.win）', click: () => host?.openWorkspace(development) },
          { label: '生产环境（voex.jmin.win）', click: () => host?.openWorkspace(production) },
          { label: '自定义地址…', click: askForAddress }
        ]
      }]
    })
  }
  Menu.setApplicationMenu(menu.length ? Menu.buildFromTemplate(menu) : null)
}

function overlay() {
  return {
    color: nativeTheme.shouldUseDarkColors ? '#202124' : '#edeef0',
    symbolColor: nativeTheme.shouldUseDarkColors ? '#e4e5e7' : '#45474a',
    height: barHeight
  }
}

function createWindow() {
  const window = new BrowserWindow({
    title: 'Voex', width: 1200, height: 800,
    ...(process.platform === 'win32' && {
      titleBarStyle: 'hidden', titleBarOverlay: overlay(), autoHideMenuBar: app.isPackaged
    }),
    webPreferences: {
      preload: path.join(__dirname, 'tabbar-preload.cjs'),
      sandbox: true, contextIsolation: true, nodeIntegration: false
    }
  })
  mainWindow = window
  host = createTabs(window, production, isWorkspace => {
    const item = Menu.getApplicationMenu()?.getMenuItemById('switch-environment')
    if (item) item.enabled = isWorkspace
  })
  window.webContents.on('will-navigate', event => event.preventDefault())
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.once('closed', () => { host = undefined; mainWindow = undefined })
  window.loadFile(path.join(__dirname, 'tabbar.html'))
  host.openWorkspace(app.isPackaged ? production : httpAddress(app.commandLine.getSwitchValue('url')) || development)
}

app.whenReady().then(() => {
  configureMenu()
  createWindow()
  nativeTheme.on('updated', () => {
    if (process.platform === 'win32') mainWindow?.setTitleBarOverlay(overlay())
  })
  app.on('activate', () => { if (!mainWindow) createWindow() })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
