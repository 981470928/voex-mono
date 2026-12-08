<template>
  <div class="file-list" :class="{ 'file-list--mobile': isMobile }">
    <div class="file-list__toolbar">
      <div class="file-list__navigation">
        <slot name="navigation">
          <span v-if="isMobile && !loading && !error" class="file-list__count">{{ total }} 项</span>
        </slot>
      </div>
      <div class="file-list__tools">
        <button
          v-if="isMobile"
          class="file-list__icon-button file-list__tool"
          type="button"
          :aria-label="view === 'list' ? '切换为网格布局' : '切换为列表布局'"
          :title="view === 'list' ? '切换为网格布局' : '切换为列表布局'"
          @click="setView(view === 'list' ? 'grid' : 'list')"
        >
          <SvgIcon :name="view === 'list' ? 'grid' : 'list'" :size="18" />
        </button>
        <div v-else class="file-list__view" role="group" aria-label="展示方式">
          <button
            v-for="mode in viewModes"
            :key="mode.value"
            class="file-list__icon-button file-list__tool"
            :class="{ 'file-list__icon-button--selected': view === mode.value }"
            type="button"
            :aria-pressed="view === mode.value"
            :title="mode.label"
            :aria-label="mode.label"
            @click="setView(mode.value)"
          >
            <SvgIcon :name="mode.value" :size="16" />
          </button>
        </div>
        <slot name="actions" />
        <button
          class="file-list__icon-button file-list__tool"
          type="button"
          :title="refreshLabel"
          :aria-label="refreshLabel"
          :disabled="loading || busy"
          @click="refresh"
        >
          <SvgIcon name="refresh" :size="isMobile ? 18 : 14" />
        </button>
      </div>
    </div>
    <section
      ref="contentElement"
      class="file-list__content"
      :aria-busy="loading"
      :aria-label="label"
      tabindex="-1"
    >
      <div v-if="loading" class="file-list__state" role="status">
        <span class="file-list__spinner" aria-hidden="true" />
        <p>{{ loadingLabel }}</p>
      </div>
      <div v-else-if="error" class="file-list__state" role="alert">
        <SvgIcon name="alert" :size="32" />
        <h2>{{ errorTitle }}</h2>
        <p>{{ error }}</p>
        <div class="file-list__state-actions">
          <button class="file-list__button" type="button" :disabled="busy" @click="refresh">
            重新加载
          </button>
          <slot name="error-actions" />
        </div>
      </div>
      <div v-else-if="!entries.length" class="file-list__state">
        <SvgIcon :name="emptyIcon" :size="40" />
        <h2>{{ emptyTitle }}</h2>
        <p>{{ emptyDescription }}</p>
        <slot name="empty-actions" />
      </div>
      <template v-else>
        <div
          v-if="featuredEntry"
          class="file-list__featured"
          :data-entry-key="featuredEntry.key"
          @contextmenu.prevent
          @keydown="handleEntryKeydown($event, featuredEntry)"
        >
          <slot name="mobile-feature" :entry="featuredEntry" :remaining="listedEntries.length" />
        </div>
        <div v-if="!isMobile && view === 'list'" class="file-list__heading" aria-hidden="true">
          <span>名称</span><span class="file-list__type">{{ typeLabel }}</span>
          <span class="file-list__time">{{ timeLabel }}</span
          ><span v-if="!isMobile">操作</span>
        </div>
        <ul
          v-if="listedEntries.length"
          class="file-list__entries"
          :class="`file-list__entries--${view}`"
        >
          <li
            v-for="entry in listedEntries"
            :key="entry.kind + '-' + entry.key"
            class="file-list__entry"
            :class="{
              'file-list__entry--context': isMenuOpen(entry),
              'file-list__entry--unavailable': !entry.location,
            }"
            :data-entry-key="entry.key"
            @contextmenu.prevent.stop="openMenu($event, entry)"
            @keydown="handleEntryKeydown($event, entry)"
          >
            <component
              :is="entry.location ? RouterLink : 'div'"
              class="file-list__link"
              :to="entry.location"
              :title="entry.name"
              :aria-disabled="entry.location ? undefined : true"
            >
              <span class="file-list__identity">
                <span
                  class="file-list__icon"
                  :class="{ 'file-list__icon--file': entry.kind === 'document' }"
                >
                  <DocumentCover
                    v-if="entry.kind === 'document' && entry.location && entry.coverHash"
                    :file-key="entry.key"
                    :hash="entry.coverHash"
                  >
                    <SvgIcon name="page" :size="fileIconSize" />
                  </DocumentCover>
                  <SvgIcon
                    v-else
                    :name="entry.kind === 'document' ? 'page' : 'folder'"
                    :size="fileIconSize"
                  />
                </span>
                <span class="file-list__info">
                  <span class="file-list__name">{{ entry.name }}</span>
                  <span v-if="entry.description" class="file-list__description">{{
                    entry.description
                  }}</span>
                  <span v-if="isMobile" class="file-list__meta">
                    <span class="file-list__context">{{ entry.typeLabel }}</span>
                    <template v-if="entry.updated_at">
                      <span aria-hidden="true">·</span>
                      <time :datetime="entry.updated_at" :title="formatTime(entry.updated_at)">{{
                        formatMobileFileTime(entry.updated_at)
                      }}</time>
                    </template>
                  </span>
                </span>
              </span>
              <SvgIcon
                v-if="isMobile && view === 'list' && entry.location"
                class="file-list__chevron"
                name="chevron-right"
                :size="14"
                aria-hidden="true"
              />
              <template v-if="!isMobile">
                <span class="file-list__type">{{ entry.typeLabel }}</span>
                <time class="file-list__time" :datetime="entry.updated_at || undefined">{{
                  formatTime(entry.updated_at)
                }}</time>
              </template>
            </component>
            <button
              v-if="!isMobile"
              class="file-list__icon-button file-list__menu"
              type="button"
              :aria-label="entry.name + '的更多操作'"
              title="更多操作"
              aria-haspopup="menu"
              :aria-expanded="isMenuOpen(entry)"
              :disabled="busy"
              @click.stop="openMenu($event, entry, true)"
              @keydown.down.prevent.stop="openMenu($event, entry, true)"
            >
              <SvgIcon name="more-16" :size="16" />
            </button>
          </li>
        </ul>
        <nav v-if="pageCount > 1" class="file-list__pagination" aria-label="目录分页">
          <button
            class="file-list__button"
            type="button"
            :disabled="page <= 1 || busy"
            @click="$emit('page', page - 1)"
          >
            上一页
          </button>
          <span>第 {{ page }} / {{ pageCount }} 页 · 每页 {{ pageSize }} 项</span>
          <button
            class="file-list__button"
            type="button"
            :disabled="page >= pageCount || busy"
            @click="$emit('page', page + 1)"
          >
            下一页
          </button>
        </nav>
      </template>
    </section>
    <footer v-if="!isMobile" class="file-list__footer" role="status">
      {{ loading ? loadingLabel : error ? errorTitle : `${total} 项` }}
    </footer>
    <VoexContextMenu
      v-if="contextMenu"
      v-model="menuOpen"
      :items="menuItems"
      :x="contextMenu.x"
      :y="contextMenu.y"
      :trigger="contextMenu.trigger"
      :label="(contextEntry?.name || '文件') + '的操作'"
      @select="selectMenu"
    />
  </div>
</template>

<script setup lang="ts" generic="T extends FileListEntry">
import { computed, nextTick, ref, shallowRef, useSlots, watch } from 'vue';
import { RouterLink, useRoute } from 'vue-router';
import DocumentCover from './DocumentCover.vue';
import SvgIcon from '@/components/SvgIcon.vue';
import {
  VoexContextMenu,
  type ContextMenuItem,
  type ContextMenuOption,
} from '@/plugins/context-menu';
import { formatMobileFileTime, formatTime } from '@/utils/workspace';
import { isMobile } from '@/utils/platform';
import type { FileListEntry } from './types';

const props = withDefaults(
  defineProps<{
    entries: T[];
    total: number;
    loading: boolean;
    busy?: boolean;
    error?: string;
    menu: (entry: T) => ContextMenuItem[];
    label?: string;
    loadingLabel?: string;
    refreshLabel?: string;
    errorTitle?: string;
    emptyTitle?: string;
    emptyDescription?: string;
    emptyIcon?: string;
    timeLabel?: string;
    typeLabel?: string;
    page?: number;
    pageCount?: number;
    pageSize?: number;
  }>(),
  {
    busy: false,
    error: '',
    label: '目录内容',
    loadingLabel: '正在加载目录…',
    refreshLabel: '刷新目录',
    errorTitle: '无法加载目录',
    emptyTitle: '此目录为空',
    emptyDescription: '',
    emptyIcon: 'folder-open',
    timeLabel: '修改时间',
    typeLabel: '类型',
    page: 1,
    pageCount: 1,
    pageSize: 48,
  }
);
const emit = defineEmits<{
  refresh: [];
  page: [value: number];
  action: [value: string, entry: T, trigger: HTMLElement | null];
}>();
const route = useRoute();
const contentElement = ref<HTMLElement>();
let refreshTrigger: HTMLElement | null = null;
let refreshLocation = '';
const viewPreferenceKey = isMobile ? 'voex-mobile-view' : 'voex-desktop-view';
const view = ref<'grid' | 'list'>(isMobile ? 'list' : 'grid');
const slots = useSlots();
const featuredEntry = computed(() =>
  isMobile && slots['mobile-feature'] && props.entries[0]?.location ? props.entries[0] : undefined
);
const listedEntries = computed(() =>
  featuredEntry.value ? props.entries.slice(1) : props.entries
);
const fileIconSize = computed(() =>
  view.value === 'grid' ? (isMobile ? 34 : 48) : isMobile ? 24 : 20
);
const viewModes = [
  { value: 'grid', label: '网格布局' },
  { value: 'list', label: '列表布局' },
] as const;
try {
  const saved = localStorage.getItem(viewPreferenceKey);
  if (saved === 'grid' || saved === 'list') view.value = saved;
} catch {
  /* Browsing remains available when storage is restricted. 存储受限时仍可继续浏览。 */
}
const menuOpen = ref(false);
const contextMenu = shallowRef<{
  key: string;
  kind: string;
  x: number;
  y: number;
  trigger: HTMLElement | null;
} | null>(null);
const contextEntry = computed(() =>
  props.entries.find(
    (entry) => entry.key === contextMenu.value?.key && entry.kind === contextMenu.value.kind
  )
);
const menuItems = computed(() => (contextEntry.value ? props.menu(contextEntry.value) : []));

function setView(value: 'grid' | 'list') {
  view.value = value;
  try {
    localStorage.setItem(viewPreferenceKey, value);
  } catch {
    /* Keep the in-memory preference. 保留内存中的偏好设置。 */
  }
}

function refresh(event: MouseEvent) {
  if (props.loading || props.busy) return;
  refreshTrigger = event.currentTarget as HTMLElement;
  refreshLocation = route.fullPath;
  emit('refresh');
}
function isMenuOpen(entry: T) {
  return (
    menuOpen.value && contextMenu.value?.key === entry.key && contextMenu.value.kind === entry.kind
  );
}
function openMenu(event: MouseEvent | KeyboardEvent, entry: T, dropdown = false) {
  if (isMobile || props.loading || props.busy) return;
  const row = event.currentTarget as HTMLElement;
  if (
    dropdown &&
    event.type === 'click' &&
    isMenuOpen(entry) &&
    contextMenu.value?.trigger === row
  ) {
    menuOpen.value = false;
    return;
  }
  const target =
    event.target instanceof Element ? event.target.closest<HTMLElement>('a, button') : null;
  const trigger =
    target && row.contains(target) && !target.matches(':disabled')
      ? target
      : row.querySelector<HTMLElement>('a, button');
  const rect = (trigger ?? row).getBoundingClientRect();
  const keyboard = event instanceof KeyboardEvent || (event.clientX === 0 && event.clientY === 0);
  contextMenu.value = {
    key: entry.key,
    kind: entry.kind,
    x: dropdown || keyboard ? rect.left : event.clientX,
    y: dropdown ? rect.bottom + 4 : keyboard ? rect.bottom : event.clientY,
    trigger,
  };
  menuOpen.value = true;
}
function handleEntryKeydown(event: KeyboardEvent, entry: T) {
  if (
    event.isComposing ||
    (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10'))
  )
    return;
  event.preventDefault();
  event.stopPropagation();
  openMenu(event, entry);
}
function selectMenu(item: ContextMenuOption) {
  if (!contextEntry.value || props.loading || props.busy || item.disabled) return;
  emit('action', item.value, contextEntry.value, contextMenu.value?.trigger ?? null);
}
function focusEntry(key?: string) {
  const rows = contentElement.value?.querySelectorAll<HTMLElement>('[data-entry-key]');
  const row = Array.from(rows ?? []).find((entry) => entry.dataset.entryKey === key);
  (row?.querySelector<HTMLElement>('a, button') ?? contentElement.value)?.focus({
    preventScroll: true,
  });
}
watch(
  [() => route.fullPath, view, () => props.loading, () => props.busy, () => props.entries],
  () => {
    menuOpen.value = false;
  }
);
watch(
  () => props.page,
  () => {
    if (isMobile) contentElement.value?.scrollIntoView({ block: 'start' });
  },
  { flush: 'post' }
);
defineExpose({ focusEntry });

watch(
  () => props.loading,
  async (loading) => {
    if (loading || !refreshTrigger) return;
    const trigger = refreshTrigger;
    refreshTrigger = null;
    await nextTick();
    if (route.fullPath !== refreshLocation || document.activeElement !== document.body) return;
    if (trigger.isConnected && !trigger.matches(':disabled'))
      trigger.focus({ preventScroll: true });
    else focusEntry();
  }
);
</script>

<style scoped lang="stylus">
.file-list
  display flex
  flex 1
  flex-direction column
  min-width 0
  min-height 0
  container-type inline-size
  color var(--color-text-secondary)
  font-size 13px
  line-height 20px
  &__toolbar
    display flex
    flex-shrink 0
    align-items flex-start
    gap 12px
    min-height 44px
    padding 8px
  &__navigation
    flex 1
    min-width 0
    min-height 28px
  &__tools, &__view
    display flex
    align-items center
    flex-shrink 0
    gap 6px
  &__icon-button
    display inline-flex
    align-items center
    justify-content center
    width 28px
    height 28px
    flex-shrink 0
    border-radius var(--border-radius-item-s)
    color var(--color-text-tertiary)
    cursor pointer
    &:hover:not(:disabled), &--selected
      background var(--color-bg-quaternary)
      color var(--color-text-primary)
    &:active:not(:disabled)
      background var(--color-bg-translucent)
    &:disabled
      cursor not-allowed
      opacity .4
  &__tool
    border 1px solid var(--color-border-translucent-strong)
    border-radius 50%
    background var(--color-bg-translucent)
  &__content
    flex 1
    min-height 0
    padding 24px 32px 32px
    overflow-y auto
    overscroll-behavior contain
    scrollbar-gutter stable
  &__inner
    width 100%
    max-width 800px
  &__entries
    margin 0
    padding 0
    list-style none
  &__entry
    position relative
    min-width 0
    overflow hidden
  &__link
    min-width 0
    color inherit
    text-decoration none
    &[href]
      cursor pointer
      &:hover
        color var(--color-text-primary)
      &:active
        background var(--color-bg-translucent)
  &__identity, &__info
    min-width 0
  &__icon
    display flex
    align-items center
    justify-content center
    flex-shrink 0
    color var(--color-blue)
    &--file
      color var(--color-text-tertiary)
  &__name
    display block
    overflow hidden
    color var(--color-text-primary)
    text-overflow ellipsis
    white-space nowrap
    font-size 12px
    line-height 18px
  &__description
    display block
    margin-top 4px
    color var(--color-text-tertiary)
    font-size 11px
    overflow-wrap anywhere
  &__time, &__type
    color var(--color-text-tertiary)
    font-size 12px
    white-space nowrap
  &__entry--unavailable .file-list__name
    color var(--color-text-tertiary)
  &__entries--grid
    display grid
    grid-template-columns repeat(auto-fill, minmax(0, 196px))
    grid-auto-rows 256px
    gap 20px
    .file-list__entry
      border 1px solid var(--color-border-translucent-strong)
      border-radius var(--border-radius-item-m)
      background var(--color-bg-translucent)
      &:hover, &--context
        border-color var(--color-border-secondary)
    .file-list__link, .file-list__identity
      display flex
      flex-direction column
    .file-list__link
      height 100%
    .file-list__identity, .file-list__icon
      flex 1
      min-height 0
    .file-list__icon
      background var(--color-bg-secondary)
    .file-list__info
      display block
      padding 10px 12px 4px
    .file-list__description
      display -webkit-box
      -webkit-box-orient vertical
      -webkit-line-clamp 2
      overflow hidden
    .file-list__time
      display block
      padding 0 12px 10px
    .file-list__type
      display none
    .file-list__menu
      position absolute
      top 8px
      right 8px
  &__heading
    display grid
    grid-template-columns minmax(0, 1fr) 64px 144px
    grid-auto-flow column
    grid-auto-columns 28px
    gap 16px
    align-items center
    min-height 32px
    padding 0 12px
    border-bottom 1px solid var(--color-border-translucent)
    color var(--color-text-quaternary)
    font-size 11px
  &__entries--list
    display grid
    row-gap 4px
    .file-list__icon:has(.document-cover)
      width 32px
      height 24px
      border-radius 3px
    .file-list__entry
      display grid
      grid-template-columns minmax(0, 1fr)
      grid-auto-flow column
      grid-auto-columns 28px
      align-items center
      gap 16px
      padding 0 12px
      min-height 64px
      border-bottom 1px solid var(--color-border-translucent)
      &:hover, &--context
        background var(--color-bg-translucent)
    .file-list__link
      display grid
      grid-template-columns minmax(0, 1fr) 64px 144px
      align-self stretch
      align-items center
      gap 16px
      padding 10px 0
    .file-list__identity
      display flex
      align-items center
      gap 12px
  &__state
    display flex
    flex-direction column
    align-items center
    justify-content center
    margin 0 auto
    gap 12px
    min-height 280px
    padding 32px 16px
    text-align center
    color var(--color-text-tertiary)
    h2
      margin 0
      color var(--color-text-secondary)
      font-size 14px
      font-weight 500
    p
      max-width 360px
      overflow-wrap anywhere
  &__state-actions, &__pagination
    display flex
    flex-wrap wrap
    align-items center
    justify-content center
    gap 8px
  &__pagination
    margin-top 28px
  &__button
    display inline-flex
    align-items center
    justify-content center
    min-height 30px
    padding 4px 12px
    border 1px solid var(--color-border-translucent-strong)
    border-radius var(--border-radius-item-s)
    background var(--color-bg-translucent)
    color var(--color-text-secondary)
    font-size 12px
    cursor pointer
    &:hover:not(:disabled)
      background var(--color-bg-quaternary)
      color var(--color-text-primary)
    &:active:not(:disabled)
      filter brightness(.94)
    &:disabled
      cursor not-allowed
      opacity .4
  &__footer
    display flex
    flex-shrink 0
    align-items center
    justify-content flex-end
    min-height 32px
    padding 4px 12px
    color var(--color-text-quaternary)
    font-size 12px
  &__spinner
    width 22px
    height 22px
    border 2px solid var(--color-border-primary)
    border-top-color var(--color-text-tertiary)
    border-radius 50%
    animation file-list-spin .8s linear infinite
@container (max-width: 640px)
  .file-list__content
    padding 16px 12px 24px
  .file-list__heading
    grid-template-columns minmax(0, 1fr) 130px
  .file-list__entries--list .file-list__link
    grid-template-columns minmax(0, 1fr) 130px
  .file-list__entries--list .file-list__type, .file-list__heading .file-list__type
    display none
@container (max-width: 440px)
  .file-list__entries--grid
    gap 14px
    .file-list__time
      white-space normal
  .file-list__heading
    grid-template-columns minmax(0, 1fr)
  .file-list__entries--list .file-list__link
    grid-template-columns minmax(0, 1fr)
  .file-list__entries--list .file-list__time, .file-list__heading .file-list__time
    display none
.file-list--mobile
  display block
  container-type normal

  .file-list__toolbar
    align-items center
    min-height 48px
    gap 8px
    padding 0 var(--mobile-inset, 20px) 8px

  .file-list__navigation
    display flex
    align-items center
    min-height 0

  .file-list__count
    color var(--color-text-tertiary)
    font-size 13px

  .file-list__tools
    gap 4px

  .file-list__tool
    width 44px
    height 44px
    border 0
    border-radius 12px
    background transparent
    color var(--color-text-secondary)

    &:active:not(:disabled)
      background var(--color-bg-quaternary)

  .file-list__content
    overflow visible
    padding 0 var(--mobile-inset, 20px) 28px
    scrollbar-gutter auto

  .file-list__entries
    gap 0

  .file-list__link
    width 100%
    -webkit-touch-callout none
    touch-action manipulation

  .file-list__icon
    position relative
    overflow hidden
    border-radius 10px
    background unquote('color-mix(in srgb, var(--color-accent) 12%, var(--color-bg-panel))')
    color var(--color-link-primary)

  .file-list__icon:not(.file-list__icon--file)
    background unquote('color-mix(in srgb, var(--color-blue) 12%, var(--color-bg-panel))')
    color var(--color-blue)

  .file-list__icon :deep(.document-cover)
    border-radius inherit

  .file-list__name
    display -webkit-box
    -webkit-box-orient vertical
    -webkit-line-clamp 2
    white-space normal
    overflow-wrap anywhere
    font-size 16px
    font-weight 600
    line-height 1.4

  .file-list__description
    display -webkit-box
    -webkit-box-orient vertical
    -webkit-line-clamp 2
    overflow hidden
    margin-top 4px
    color var(--color-text-secondary)
    font-size 13px
    line-height 1.45

  .file-list__meta
    display flex
    align-items baseline
    min-width 0
    gap 6px
    margin-top 4px
    color var(--color-text-tertiary)
    font-size 13px
    line-height 1.4

    time
      flex-shrink 0

  .file-list__context
    min-width 0
    overflow hidden
    text-overflow ellipsis
    white-space nowrap

  .file-list__chevron
    flex-shrink 0
    color var(--color-text-tertiary)

  .file-list__entries--list
    .file-list__entry
      display block
      padding 0
      border 0
      min-height 0
      &:hover
        background transparent
      & + .file-list__entry::before
        content ''
        display block
        height 1px
        margin-inline-start 60px
        background var(--color-border-translucent)

    .file-list__link
      display flex
      justify-content space-between
      align-items center
      min-height 76px
      padding 10px 0
      gap 10px
      border-radius 8px

    .file-list__identity
      flex 1
      min-width 0
      gap 14px

    .file-list__icon
      width 46px
      height 50px

    .file-list__info
      flex 1

  .file-list__entries--grid
    grid-template-columns repeat(2, minmax(0, 1fr))
    grid-auto-rows auto
    gap 22px 14px

    .file-list__entry
      border 0
      border-radius 0
      background transparent

    .file-list__link
      border-radius 10px

    .file-list__identity
      flex none
      gap 9px

    .file-list__icon
      flex none
      width 100%
      aspect-ratio 1.65
      border 1px solid var(--color-border-translucent-strong)
      border-radius 12px

    .file-list__info
      padding 0 1px

    .file-list__name
      font-size 15px

    .file-list__meta
      gap 4px
      font-size 12px

  .file-list__state
    min-height 200px
    padding 32px 16px
    h2
      font-size 17px
      font-weight 600
    p
      font-size 14px
      line-height 1.6

  .file-list__button
    min-height 44px
    font-size 14px

  :is(a, button):focus-visible
    outline 2px solid var(--color-link-primary)
    outline-offset -2px

  @media (min-width: 680px)
    .file-list__entries--grid
      grid-template-columns repeat(auto-fill, minmax(165px, 1fr))

@keyframes file-list-spin
  to
    transform rotate(360deg)
@media (prefers-reduced-motion: reduce)
  .file-list__spinner
    animation none
</style>
