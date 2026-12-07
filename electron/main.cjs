const path = require('node:path')
const { app, BrowserWindow, Menu } = require('electron')

const development = 'https://dev.jmin.win'
const production = 'https://voex.jmin.win'

function httpAddress(address) {
  const url = URL.parse(address)
  if (url && ['http:', 'https:'].includes(url.protocol)) return url.href
}

function isProductionPage(address) {
  const url = URL.parse(address)
  return url?.protocol === 'https:' && url.origin === production
}

function isDocumentPage(url) {
  return url && /\/(?:edit|recent)\/[^/]+\/?$/.test(url.pathname)
}

function canSwitchEnvironment(window) {
  return window && !window.isModal() && !isDocumentPage(URL.parse(window.webContents.getURL()))
}

function updateEnvironmentMenu() {
  const item = Menu.getApplicationMenu()?.getMenuItemById('switch-environment')
  if (item) item.enabled = Boolean(canSwitchEnvironment(BrowserWindow.getFocusedWindow()))
}

app.on('web-contents-created', (_event, contents) => {
  function guardNavigation(event) {
    if (!event.isMainFrame) return
    const current = URL.parse(contents.getURL())
    const target = URL.parse(event.url)
    const leavingFile = isDocumentPage(current) &&
      (target?.origin !== current.origin || target.pathname !== current.pathname)
    if (leavingFile || (app.isPackaged && !isProductionPage(event.url))) event.preventDefault()
  }
  contents.on('will-navigate', guardNavigation)
  contents.on('will-redirect', guardNavigation)
  if (!app.isPackaged) {
    contents.on('did-navigate', updateEnvironmentMenu)
    contents.on('did-navigate-in-page', updateEnvironmentMenu)
  }

  contents.setWindowOpenHandler(({ url }) => {
    if (app.isPackaged && !isProductionPage(url)) return { action: 'deny' }
    return { action: 'allow', outlivesOpener: true }
  })
})

function openPage(window, address) {
  if (!canSwitchEnvironment(window)) return
  window.loadURL(address).catch((error) => {
    if (error.code !== 'ERR_ABORTED') console.error(error.message)
  })
}

function askForAddress(parent) {
  if (!canSwitchEnvironment(parent)) return
  const prompt = new BrowserWindow({
    parent,
    modal: true,
    title: '自定义地址',
    width: 440,
    height: 155,
    useContentSize: true,
    resizable: false,
    webPreferences: { preload: path.join(__dirname, 'address-preload.cjs'), sandbox: true }
  })
  prompt.setMenu(null)
  prompt.webContents.ipc.on('select-address', (_event, address) => {
    const url = httpAddress(address)
    if (!url) return
    prompt.close()
    openPage(parent, url)
  })
  prompt.loadFile(path.join(__dirname, 'address.html'))
}

function configureMenu() {
  const menu = process.platform === 'darwin' ? [{ role: 'appMenu' }, { role: 'editMenu' }] : []
  if (!app.isPackaged) {
    menu.push({
      label: '调试',
      submenu: [{
        id: 'switch-environment',
        label: '切换环境',
        submenu: [
          { label: '开发环境（dev.jmin.win）', click: (_item, win) => openPage(win, development) },
          { label: '生产环境（voex.jmin.win）', click: (_item, win) => openPage(win, production) },
          { label: '自定义地址…', click: (_item, win) => askForAddress(win) }
        ]
      }]
    })
  }
  Menu.setApplicationMenu(menu.length ? Menu.buildFromTemplate(menu) : null)
}

function createWindow() {
  const window = new BrowserWindow({
    title: 'Voex',
    width: 1200,
    height: 800,
    webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true }
  })
  const address = app.isPackaged
    ? production
    : httpAddress(app.commandLine.getSwitchValue('url')) || development
  openPage(window, address)
}

app.whenReady().then(() => {
  configureMenu()
  if (!app.isPackaged) app.on('browser-window-focus', updateEnvironmentMenu)
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
