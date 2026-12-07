const { ipcRenderer } = require('electron')

window.addEventListener('DOMContentLoaded', () => {
  const home = document.getElementById('home')
  const files = document.getElementById('files')
  const nodes = new Map()
  let activeId

  home.addEventListener('click', () => ipcRenderer.send('tabs:select', Number(home.dataset.id)))
  function makeTab(id) {
    const tab = document.createElement('div')
    tab.className = 'tab'
    const title = document.createElement('button')
    title.className = 'name'
    title.setAttribute('role', 'tab')
    title.onclick = () => ipcRenderer.send('tabs:select', id)
    const close = document.createElement('button')
    close.className = 'close'
    close.textContent = '×'
    close.onclick = () => ipcRenderer.send('tabs:close', id)
    tab.append(title, close)
    files.append(tab)
    return { tab, title, close }
  }

  ipcRenderer.on('tabs:state', (_event, tabs) => {
    const ids = new Set(tabs.map(tab => tab.id))
    for (const [id, node] of nodes) {
      if (!ids.has(id)) { node.tab.remove(); nodes.delete(id) }
    }
    for (const tab of tabs) {
      if (tab.home) {
        home.dataset.id = tab.id
        home.setAttribute('aria-selected', String(tab.selected))
      } else {
        const node = nodes.get(tab.id) || makeTab(tab.id)
        nodes.set(tab.id, node)
        node.title.textContent = tab.title
        node.title.title = tab.title
        node.title.setAttribute('aria-selected', String(tab.selected))
        node.close.setAttribute('aria-label', '关闭 ' + tab.title)
        node.close.title = '关闭标签'
        node.tab.classList.toggle('active', tab.selected)
        if (tab.selected && activeId !== tab.id) node.tab.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      }
      if (tab.selected) activeId = tab.id
    }
  })
  ipcRenderer.send('tabs:ready')
})
