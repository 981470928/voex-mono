<template>
  <div
    class="download-queue"
    :class="{ 'download-queue--embedded': embedded }"
    @keydown.esc="onEscape"
  >
    <button
      v-if="!embedded"
      ref="trigger"
      type="button"
      class="download-queue__trigger"
      :aria-expanded="store.expanded"
      :aria-controls="panelId"
      @click="store.expanded = !store.expanded"
    >
      <SvgIcon name="download" :size="18" />
      <span>下载</span>
      <span v-if="store.activeCount" class="download-queue__count">{{ store.activeCount }}</span>
      <SvgIcon
        name="chevron-right"
        :size="14"
        class="download-queue__chevron"
        :class="{ 'download-queue__chevron--expanded': store.expanded }"
      />
    </button>
    <section
      v-show="embedded || store.expanded"
      :id="panelId"
      ref="panel"
      class="download-queue__panel"
      :aria-label="embedded ? '下载列表' : undefined"
      :aria-labelledby="embedded ? undefined : titleId"
      tabindex="-1"
    >
      <header class="download-queue__header">
        <div>
          <h2 v-if="!embedded" :id="titleId">下载列表</h2>
          <p aria-live="polite">{{ summary }}</p>
        </div>
        <button
          type="button"
          class="download-queue__action"
          :disabled="!hasFinished"
          @click="store.clearFinished"
        >
          清除记录
        </button>
        <button
          v-if="!embedded"
          type="button"
          class="download-queue__action download-queue__close"
          aria-label="收起下载列表"
          title="收起下载列表"
          @click="close()"
        >
          <SvgIcon name="close" :size="16" />
        </button>
      </header>
      <ul v-if="store.items.length" class="download-queue__list" aria-label="下载任务">
        <li v-for="item in displayedItems" :key="item.id" class="download-queue__item">
          <div class="download-queue__row">
            <SvgIcon name="page" :size="18" class="download-queue__file-icon" />
            <span class="download-queue__name">{{ item.name }}</span>
            <button
              v-if="item.status === 'queued' || item.status === 'downloading'"
              type="button"
              class="download-queue__action"
              :aria-label="'中止下载：' + item.name"
              @click="cancel(item.id)"
            >
              中止
            </button>
            <button
              v-else-if="
                (item.status === 'failed' || item.status === 'canceled') &&
                retryFiles.has(item.hash)
              "
              type="button"
              class="download-queue__action"
              :aria-label="'重新下载 ' + item.name"
              @click="retry(item)"
            >
              重试
            </button>
          </div>
          <div class="download-queue__details">
            <span
              class="download-queue__status"
              :class="{ 'download-queue__status--failed': item.status === 'failed' }"
              aria-live="polite"
              >{{ statusText[item.status] }}</span
            >
            <span v-if="item.status === 'downloading'" class="download-queue__bytes">
              {{ formatBytes(item.loaded) }}
              <template v-if="item.total !== null">
                / {{ formatBytes(item.total) }} · {{ percent(item) }}%
              </template>
            </span>
          </div>
          <progress
            v-if="item.status === 'downloading'"
            class="download-queue__progress"
            :value="item.total === null ? undefined : percent(item)"
            max="100"
            :aria-label="item.name + '下载进度'"
          />
          <p v-if="item.error" class="download-queue__error">{{ item.error }}</p>
        </li>
      </ul>
      <p v-else class="download-queue__empty">暂无下载任务<br />点击附件的下载按钮开始</p>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, useId } from 'vue';
import type { FileInfo } from '@/service/api/document-api';
import SvgIcon from '@/components/SvgIcon.vue';
import {
  isDownloadActive,
  useDownloadStore,
  type DownloadItem,
  type DownloadStatus,
} from '@/stores/download';

const props = defineProps<{ embedded?: boolean; attachments?: FileInfo[] }>();
const emit = defineEmits<{ retry: [file: FileInfo] }>();
const id = useId();
const panelId = id + '-download-panel';
const titleId = id + '-download-title';
const panel = ref<HTMLElement>();
const store = useDownloadStore();
const trigger = ref<HTMLButtonElement>();
const retryFiles = computed(() => new Map(props.attachments?.map((file) => [file.hash, file])));
const displayedItems = computed(() => [
  ...store.items.filter(isDownloadActive),
  ...store.items.filter((item) => !isDownloadActive(item)).reverse(),
]);
const hasFinished = computed(() => store.items.some((item) => !isDownloadActive(item)));
const summary = computed(() =>
  store.activeCount ? store.activeCount + ' 个任务进行中' : '当前没有进行中的下载'
);
const statusText: Record<DownloadStatus, string> = {
  queued: '排队等待',
  downloading: '正在下载',
  saving: '正在交给浏览器',
  completed: '已交给浏览器',
  canceled: '已中止',
  failed: '下载失败',
};
const numberFormat = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1 });

function formatBytes(bytes: number) {
  if (bytes < 1024) return numberFormat.format(bytes) + ' B';
  if (bytes < 1024 ** 2) return numberFormat.format(bytes / 1024) + ' KB';
  if (bytes < 1024 ** 3) return numberFormat.format(bytes / 1024 ** 2) + ' MB';
  return numberFormat.format(bytes / 1024 ** 3) + ' GB';
}

function percent(item: DownloadItem) {
  return item.total ? Math.min(100, Math.floor((item.loaded / item.total) * 100)) : 0;
}

function close() {
  store.expanded = false;
  trigger.value?.focus({ preventScroll: true });
}

async function cancel(id: number) {
  store.cancel(id);
  await nextTick();
  (props.embedded ? panel.value : trigger.value)?.focus({ preventScroll: true });
}

function retry(item: DownloadItem) {
  const file = retryFiles.value.get(item.hash);
  if (file) emit('retry', file);
}

function onEscape(event: KeyboardEvent) {
  if (props.embedded || !store.expanded || event.defaultPrevented || event.isComposing) return;
  event.preventDefault();
  event.stopPropagation();
  close();
}
</script>

<style scoped lang="stylus">
.download-queue
  display flex
  flex-direction column
  flex-shrink 0
  min-width 0
  border-top 1px solid var(--color-border-primary)
  color var(--color-text-primary)
  font-size 13px
  line-height 1.5
  &__trigger
    display flex
    align-items center
    gap 8px
    width 100%
    min-height 44px
    padding 10px 16px
    border 0
    background transparent
    color var(--color-text-primary)
  &__count
    min-width 20px
    padding 0 5px
    border-radius 4px
    background var(--color-brand-bg)
    color var(--color-brand-text)
    font-size 12px
    text-align center
    font-variant-numeric tabular-nums
  &__chevron
    margin-left auto
    transform rotate(90deg)
    &--expanded
      transform rotate(-90deg)
  &__panel
    display flex
    flex-direction column
    min-height 0
    max-height 42dvh
    border-top 1px solid var(--color-border-primary)
    background var(--color-bg-secondary)
    overflow hidden
  &__header
    display flex
    align-items center
    gap 4px
    flex-shrink 0
    padding 12px
    border-bottom 1px solid var(--color-border-primary)
    > div
      flex 1
      min-width 0
    h2
      margin 0
      font-size 14px
      font-weight 600
    p
      margin 3px 0 0
      font-size 12px
      color var(--color-text-tertiary)
  &__action
    display inline-flex
    align-items center
    justify-content center
    flex-shrink 0
    min-height 36px
    padding 6px 8px
    border-radius 6px
    color var(--color-text-secondary)
    font-size 12px
    white-space nowrap
  &__close
    width 36px
  &__trigger, &__action
    cursor pointer
    &:hover:not(:disabled)
      background var(--color-bg-tertiary)
    &:active:not(:disabled)
      background var(--color-bg-quaternary)
    &:disabled
      opacity .45
      cursor not-allowed
  &__list
    min-height 0
    max-height 280px
    overflow-y auto
    overscroll-behavior contain
    scrollbar-gutter stable
    margin 0
    padding 0
    list-style none
  &__item
    padding 12px 14px
    & + &
      border-top 1px solid var(--color-border-primary)
  &__row
    display flex
    align-items flex-start
    gap 8px
  &__file-icon
    margin-top 2px
    color var(--color-text-tertiary)
  &__name
    flex 1
    min-width 0
    overflow-wrap anywhere
  &__details
    display flex
    flex-wrap wrap
    justify-content space-between
    gap 4px 10px
    margin-top 6px
    color var(--color-text-tertiary)
    font-size 12px
  &__bytes
    font-variant-numeric tabular-nums
  &__progress
    display block
    width 100%
    height 6px
    margin-top 8px
    border 0
    border-radius 3px
    overflow hidden
    accent-color var(--color-accent)
    &::-webkit-progress-bar
      background var(--color-bg-quaternary)
    &::-webkit-progress-value
      background var(--color-accent)
    &::-moz-progress-bar
      background var(--color-accent)
  &__status--failed, &__error
    color var(--color-red)
  &__error
    margin 6px 0 0
    font-size 12px
    overflow-wrap anywhere
  &__empty
    margin 0
    padding 28px 16px
    color var(--color-text-tertiary)
    text-align center


  &--embedded
    flex 1
    min-height 0
    border 0

    .download-queue__panel
      flex 1
      max-height none
      border 0
      background transparent

    .download-queue__list
      flex 1
      max-height none
      padding-bottom env(safe-area-inset-bottom)

@media print
  .download-queue
    display none
</style>
