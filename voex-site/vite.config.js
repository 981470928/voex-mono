import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { readdir, stat } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

const downloads = new URL('./public/downloads/', import.meta.url)
const packages = [
  { type: 'exe', pattern: /^Voex-Setup-(\d+\.\d+\.\d+)-x64\.exe$/ },
  { type: 'zip', pattern: /^Voex-(\d+\.\d+\.\d+)-win32-x64\.zip$/ },
]

async function latestRelease() {
  const found = []
  for (const entry of await readdir(downloads, { withFileTypes: true })) {
    if (!entry.isFile()) continue
    for (const { type, pattern } of packages) {
      const match = pattern.exec(entry.name)
      if (match) found.push({ name: entry.name, type, version: match[1] })
    }
  }
  if (!found.length) throw new Error('请先将 Voex Windows x64 正式发布包放入 public/downloads/。')

  found.sort((a, b) => b.version.localeCompare(a.version, 'en', { numeric: true }))
  const version = found[0].version
  const current = found.filter(file => file.version === version)
  current.sort((a, b) => a.type.localeCompare(b.type))
  const files = []
  for (const file of current) {
    const path = fileURLToPath(new URL(file.name, downloads))
    const { size } = await stat(path)
    if (size === 0) throw new Error('发布包为空：' + file.name)
    const hash = createHash('sha256')
    for await (const chunk of createReadStream(path)) hash.update(chunk)
    files.push({ type: file.type, name: file.name, href: '/downloads/' + file.name, size, sha256: hash.digest('hex') })
  }
  return { version, files }
}

export default defineConfig(async () => {
  const release = await latestRelease()
  return {
    plugins: [
      vue(),
      {
        name: 'voex-download-link',
        transformIndexHtml(html) {
          return html.replace('VOEX_LATEST_DOWNLOAD', release.files[0].href)
        },
      },
    ],
    define: { __VOEX_RELEASE__: JSON.stringify(release) },
    build: { assetsDir: 'site-assets', assetsInlineLimit: 0 },
  }
})
