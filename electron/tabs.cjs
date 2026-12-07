const path = require('node:path')
const { app, dialog, WebContentsView } = require('electron')

const barHeight = 36

function documentKey(url) {
  const match = url && /^(.*)\/(?:edit|recent)\/([^/]+)\/?$/.exec(url.pathname)
  return match ? url.origin + match[1] + '/' + match[2] : null
}

function createTabs(window, production, selectionChanged) {
  const shell = window.webContents
  const tabs = []
  let workspace
  let active
  let closingWindow = false

  function allowed(url) {
    return url && ['https:', 'http:'].includes(url.protocol) &&
      (!app.isPackaged || url.origin === production)
  }

  function publish() {
    if (window.isDestroyed() || shell.isDestroyed()) return
    shell.send('tabs:state', tabs.map(tab => ({
      id: tab.id, title: tab.title, home: tab === workspace, selected: tab === active
    })))
    selectionChanged(active === workspace)
  }

  function resize() {
    if (!active || window.isDestroyed()) return
    const [width, height] = window.getContentSize()
    active.view.setBounds({ x: 0, y: barHeight, width, height: Math.max(0, height - barHeight) })
  }

  function select(tab) {
    if (!tab || tab.view.webContents.isDestroyed()) return
    if (active && active !== tab) active.view.setVisible(false)
    active = tab
    resize()
    tab.view.setVisible(true)
    tab.view.webContents.focus()
    publish()
  }

  function load(tab, url) {
    tab.view.webContents.loadURL(url.href).catch(error => {
      if (error.code !== 'ERR_ABORTED') console.error(error.message)
    })
  }

  function openFrom(source, href, documentsOnly) {
    if (closingWindow || typeof href !== 'string') return
    const current = URL.parse(source.view.webContents.getURL())
    const target = current && URL.parse(href, current)
    if (!allowed(target)) return
    const key = documentKey(target)
    if ((documentsOnly || source.key) && (!key || target.origin !== current.origin)) return
    const existing = key && tabs.find(tab => tab.key === key &&
      ((!target.search && !target.hash) || tab.address === target.href))
    if (existing) select(existing)
    else add(target)
  }

  function requestClose(tab) {
    if (!tab || tab.closing || tab.view.webContents.isDestroyed()) return
    tab.closing = true
    tab.view.webContents.close({ waitForBeforeUnload: true })
  }

  function closeNext() {
    if (!closingWindow || window.isDestroyed()) return
    if (!tabs.length) window.close()
    else requestClose(tabs.at(-1))
  }

  function shortcuts(event, input) {
    if (input.type !== 'keyDown' || input.alt || (!input.control && !input.meta) || !active) return
    if (input.key.toLowerCase() === 'w' && active !== workspace) {
      event.preventDefault()
      requestClose(active)
    } else if (input.key === 'Tab' && tabs.length > 1) {
      event.preventDefault()
      select(tabs[(tabs.indexOf(active) + (input.shift ? -1 : 1) + tabs.length) % tabs.length])
    }
  }

  function add(url, home = false) {
    const view = new WebContentsView({
      webPreferences: {
        preload: path.join(__dirname, 'document-preload.cjs'),
        sandbox: true, contextIsolation: true, nodeIntegration: false
      }
    })
    const contents = view.webContents
    const tab = {
      id: contents.id, view, address: url.href, key: home ? null : documentKey(url),
      title: home ? '工作台' : '文档', closing: false
    }
    if (home) workspace = tab
    tabs.push(tab)
    window.contentView.addChildView(view)

    function guardNavigation(event) {
      if (!event.isMainFrame) return
      const target = URL.parse(event.url)
      const current = URL.parse(contents.getURL())
      const locked = documentKey(current)
      if (!allowed(target) || (locked && documentKey(target) !== locked)) event.preventDefault()
    }
    contents.on('will-navigate', guardNavigation)
    contents.on('will-redirect', guardNavigation)
    contents.setWindowOpenHandler(({ url }) => {
      openFrom(tab, url, false)
      return { action: 'deny' }
    })
    contents.ipc.on('document:open', (event, href) => {
      if (event.senderFrame === contents.mainFrame) openFrom(tab, href, true)
    })
    contents.ipc.on('document:close', event => {
      if (tab !== workspace && event.senderFrame === contents.mainFrame) requestClose(tab)
    })
    contents.on('page-title-updated', (_event, title) => {
      if (tab === workspace || !title) return
      tab.title = title.replace(/\s+·\s+Voex$/i, '')
      publish()
    })
    contents.on('before-input-event', shortcuts)
    contents.on('will-prevent-unload', event => {
      const choice = dialog.showMessageBoxSync(window, {
        type: 'warning', message: '此页有尚未保存的修改。',
        buttons: ['继续编辑', '放弃修改'], defaultId: 0, cancelId: 0
      })
      if (choice === 1) event.preventDefault()
      else {
        closingWindow = false
        tab.closing = false
        select(tab)
      }
    })
    contents.once('destroyed', () => {
      const index = tabs.indexOf(tab)
      if (index !== -1) tabs.splice(index, 1)
      if (active === tab) active = undefined
      if (window.isDestroyed()) return
      window.contentView.removeChildView(view)
      if (closingWindow) setImmediate(closeNext)
      else if (!active) select(tabs[index] || tabs.at(-1))
      else publish()
    })
    select(tab)
    load(tab, url)
  }

  // Only the local tab bar receives these controls.
  shell.ipc.on('tabs:ready', publish)
  shell.ipc.on('tabs:select', (_event, id) => select(tabs.find(tab => tab.id === id)))
  shell.ipc.on('tabs:close', (_event, id) => {
    const tab = tabs.find(tab => tab.id === id)
    if (tab !== workspace) requestClose(tab)
  })
  shell.on('before-input-event', shortcuts)
  window.on('resize', resize)
  window.on('close', event => {
    if (!tabs.length) return
    event.preventDefault()
    if (!closingWindow) {
      closingWindow = true
      closeNext()
    }
  })
  window.on('closed', () => {
    for (const tab of [...tabs]) {
      if (!tab.view.webContents.isDestroyed()) tab.view.webContents.close()
    }
  })

  return {
    openWorkspace(address) {
      const url = URL.parse(address)
      if (!allowed(url) || closingWindow) return
      if (!workspace) add(url, true)
      else if (active === workspace) load(workspace, url)
    },
    canSwitchEnvironment: () => Boolean(workspace && active === workspace && !closingWindow)
  }
}

module.exports = { createTabs, barHeight }
