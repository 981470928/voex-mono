<template>
  <VoexModal
    class="file-viewer-dialog"
    :model-value="true"
    height="100%"
    width="100%"
    @close="emit('close')"
  >
    <FileViewer class="file-viewer-dialog__viewer" :file="file" :options="options" />
    <button
      type="button"
      class="file-viewer-dialog__close"
      aria-label="关闭预览"
      title="关闭预览（Esc）"
      autofocus
      @click="emit('close')"
    >
      <svg width="20" height="20" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path
          d="M4 4L12 12M12 4L4 12"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linecap="round"
        />
      </svg>
    </button>
  </VoexModal>
</template>

<script setup lang="ts">
import { VoexModal } from '@/plugins/voex-modal';
import { FileViewer, type FileViewerOptions } from '@file-viewer/vue3';
import officePreset from '@file-viewer/preset-standard';
import { isMobile } from '@/utils/platform';

const preset: typeof officePreset = isMobile
  ? {
      id: 'voex-image-preview',
      renderers: officePreset.renderers.filter((renderer) =>
        renderer.definitions?.some((definition) => definition.id === 'image')
      ),
    }
  : officePreset;
const options: FileViewerOptions = {
  preset,
  rendererMode: 'replace',
  theme: 'light',
  styleIsolation: 'shadow',
  ui: { surfaceBackground: 'transparent' },
  toolbar: isMobile
    ? { position: 'bottom-right', download: false, print: false, exportHtml: false, theme: false }
    : { position: 'bottom-right' },
};
defineProps<{ file: File }>();
const emit = defineEmits<{ close: [] }>();
</script>

<style lang="stylus">
.file-viewer-dialog
  .voex-modal-wrapper
    padding 0
    transform none

  .voex-modal
    background transparent
    border-radius 0
    box-shadow none

  .voex-modal__body
    position relative
    padding 0
    padding-top unquote('max(72px, calc(env(safe-area-inset-top) + 56px))')
    overflow hidden

  &__viewer
    width 100%
    height 100%
    min-width 0
    min-height 0

  &__close
    position absolute
    top unquote('max(16px, env(safe-area-inset-top))')
    right unquote('max(16px, env(safe-area-inset-right))')
    display flex
    align-items center
    justify-content center
    width 44px
    height 44px
    padding 0
    border 1px solid var(--color-border-primary)
    border-radius 50%
    background var(--color-bg-secondary)
    color var(--color-text-primary)
    cursor pointer

    &:hover
      background var(--color-bg-tertiary)

    &:active
      background var(--color-bg-primary)
</style>
