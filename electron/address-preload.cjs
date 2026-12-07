const { ipcRenderer } = require('electron')

window.addEventListener('DOMContentLoaded', () => {
  const form = document.querySelector('form')
  form.addEventListener('submit', (event) => {
    event.preventDefault()
    ipcRenderer.send('select-address', form.elements.address.value)
  })
  document.getElementById('cancel').addEventListener('click', () => window.close())
})
