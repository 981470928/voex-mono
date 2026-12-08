<script setup>
import Icon from './Icon.vue'
import mark from './assets/voex-mark.png'
import artwork from './assets/voex-sculpture.webp'
import wordmark from './assets/voex-wordmark.png'

const release = __VOEX_RELEASE__
const primary = release.files[0]
const webApp = 'https://voex.jmin.win/app/'

const sizeLabel = bytes => new Intl.NumberFormat('zh-CN', {
  maximumFractionDigits: 1,
}).format(bytes / 1024 ** 2) + ' MiB'

const formats = {
  exe: { label: '安装版', format: 'EXE', action: '下载安装包', instruction: '双击下载的 .exe 文件，按提示完成安装。' },
  zip: { label: '免安装版', format: 'ZIP', action: '下载免安装版', instruction: '完整解压 ZIP，打开解压目录中的 Voex.exe。' },
}
</script>

<template>
  <a class="skip-link" href="#main">跳至主要内容</a>
  <header id="top" class="header">
    <div class="wrap header-inner">
      <a class="brand" href="#top" aria-label="Voex 首页">
        <img :src="mark" alt="" width="38" height="38">
        <img class="wordmark" :src="wordmark" alt="" width="72" height="28">
      </a>
      <nav aria-label="主导航">
        <a class="nav-link" href="#features">产品功能</a>
        <a class="nav-link" href="#download">下载</a>
        <a class="web-link" :href="webApp">打开网页版 <Icon name="external"/></a>
      </nav>
    </div>
  </header>

  <main id="main">
    <section class="masthead" aria-label="Voex 桌面版">
      <div class="hero wrap">
        <div class="hero-copy">
          <a class="release-pill" href="#download">
            <span class="status-dot" aria-hidden="true"></span> Voex 桌面版
            <span class="pill-version">v{{ release.version }}</span><Icon name="chevron"/>
          </a>
          <h1>从一个想法，<br><span>到一份文档。</span></h1>
          <p class="hero-description">用 Markdown 写作，在多份文档间切换，<br class="desktop-break">与团队一起完成每一份稿件。</p>
          <div class="hero-actions">
            <a class="button primary-button" :href="primary.href" :download="primary.name">
              <Icon name="download"/> 下载 Windows 版
            </a>
            <a class="text-button" href="#features">了解功能 <Icon name="down"/></a>
          </div>
          <p class="package-note"><Icon name="windows"/>Windows x64 <i></i>{{ formats[primary.type].format }} {{ formats[primary.type].label }} <i></i>{{ sizeLabel(primary.size) }}</p>
        </div>
        <div class="hero-art" aria-hidden="true">
          <img class="sculpture" :src="artwork" alt="" width="1250" height="833" fetchpriority="high">
        </div>
      </div>
    </section>

    <section id="features" class="features section" aria-labelledby="feature-title">
      <div class="wrap">
        <div class="section-heading">
          <h2 id="feature-title">桌面工作台</h2>
          <a class="quiet-link" :href="webApp">体验网页版 <Icon name="external"/></a>
        </div>
        <div class="feature-grid">
          <article class="feature">
            <div class="feature-art tabs-art" aria-hidden="true">
              <div class="mini-window">
                <div class="mini-tabs"><span class="mini-home"><Icon name="home"/></span><span class="mini-tab selected"><Icon name="file"/>会议纪要</span><span class="mini-tab">产品草稿</span></div>
                <div class="mini-page"><b>会议纪要</b><i></i><i></i></div>
              </div>
            </div>
            <h3>多标签工作台</h3>
            <p>在一个窗口打开多份文档，切回标签就能接着写。</p>
          </article>
          <article class="feature">
            <div class="feature-art markdown-art" aria-hidden="true">
              <div class="markdown-sheet">
                <div class="md-heading"><span>#</span> 项目计划</div>
                <div class="md-item"><span class="checkbox checked"><Icon name="check"/></span> 整理写作提纲</div>
                <div class="md-item"><span class="checkbox"></span> 完成第一版草稿</div>
              </div>
            </div>
            <h3>Markdown 写作</h3>
            <p>用标题、清单、表格和公式，把零散的想法整理成稿。</p>
          </article>
          <article class="feature">
            <div class="feature-art collab-art" aria-hidden="true">
              <div class="collab-sheet"><i></i><b>一起完善这份提案</b><i></i></div>
              <div class="mini-pointer first"><Icon name="cursor"/><span>小林</span></div>
              <div class="mini-pointer second"><Icon name="cursor"/><span>我</span></div>
            </div>
            <h3>实时协作</h3>
            <p>和团队编辑同一份文档，实时看到彼此的修改。</p>
          </article>
        </div>
      </div>
    </section>

    <section id="download" class="download-section section" aria-labelledby="download-title">
      <div class="wrap release-layout">
        <div class="release-intro">
          <div class="release-label"><span class="status-dot" aria-hidden="true"></span>最新正式版 <span>v{{ release.version }}</span></div>
          <h2 id="download-title">下载 Voex 桌面版</h2>
          <p>适用于 Windows x64。</p>
        </div>
        <div class="release-files">
          <article v-for="file in release.files" :key="file.name" class="release-file">
            <div class="file-top">
              <div class="platform-tile"><Icon name="windows"/></div>
              <div class="file-info">
                <h3>Windows {{ formats[file.type].label }}</h3>
                <p>{{ formats[file.type].format }} <i></i> x64 <i></i> {{ sizeLabel(file.size) }}</p>
              </div>
              <a class="button file-button" :href="file.href" :download="file.name">{{ formats[file.type].action }} <Icon name="download"/></a>
            </div>
            <details class="package-details">
              <summary>使用说明与校验值 <Icon name="chevron"/></summary>
              <div class="details-body">
                <p>{{ formats[file.type].instruction }}</p>
                <p class="hash-label">SHA-256</p>
                <code>{{ file.sha256 }}</code>
              </div>
            </details>
          </article>
        </div>
      </div>
    </section>

  </main>

  <footer>
    <div class="wrap footer-inner">
      <a class="brand footer-brand" href="#top" aria-label="Voex 首页"><img :src="mark" width="30" height="30" alt=""><img class="wordmark" :src="wordmark" width="59" height="24" alt=""></a>
      <a class="quiet-link" href="#top">返回顶部 <Icon name="up"/></a>
    </div>
  </footer>
</template>
