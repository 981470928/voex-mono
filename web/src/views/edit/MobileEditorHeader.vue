<template>
  <header v-if="isMobile" class="mobile-editor-header" aria-label="文档导航">
    <button
      type="button"
      class="mobile-editor-header__button mobile-editor-header__back"
      aria-label="返回"
      title="返回"
      @click="goBack"
    >
      <SvgIcon name="chevron-right" :size="20" aria-hidden="true" />
    </button>
    <h1 ref="heading" class="mobile-editor-header__title" :title="title" @dblclick="emit('rename')">
      {{ title }}
    </h1>
    <VoexTrigger
      v-model:popup-visible="menuOpen"
      trigger="click"
      position="bottom-end"
      strategy="fixed"
      :popup-offset="6"
      :unmount-on-close="false"
      content-class="mobile-editor-menu"
      role="dialog"
      aria-label="文档菜单"
      @show="focusActions"
    >
      <button
        ref="menuButton"
        type="button"
        class="mobile-editor-header__button"
        aria-label="文档菜单"
        aria-haspopup="dialog"
        title="文档菜单"
        @keydown.down.prevent="menuOpen = true"
      >
        <SvgIcon name="more-16" :size="22" aria-hidden="true" />
        <span v-if="downloadCount" class="mobile-editor-header__activity" aria-hidden="true" />
      </button>
      <template #content>
        <div
          v-if="menuOpen && (titleClipped || $slots.presence)"
          class="mobile-editor-menu__summary"
        >
          <strong v-if="titleClipped" class="mobile-editor-menu__title">{{ title }}</strong>
          <slot name="presence" />
        </div>
        <div ref="actions" @click.capture="handleActionClick">
          <slot />
        </div>
      </template>
    </VoexTrigger>
  </header>
  <slot v-else />
</template>

<script setup lang="ts">
import { ref, watch } from 'vue';
import { useRoute, useRouter, type RouteLocationRaw } from 'vue-router';
import SvgIcon from '@/components/SvgIcon.vue';
import { VoexTrigger } from '@/plugins/trigger';
import { isMobile } from '@/utils/platform';

const props = defineProps<{ title: string; home: RouteLocationRaw; downloadCount: number }>();
const emit = defineEmits<{ rename: [] }>();
const route = useRoute();
const router = useRouter();
const menuOpen = ref(false);
const heading = ref<HTMLHeadingElement>();
const titleClipped = ref(false);
const menuButton = ref<HTMLButtonElement>();
const actions = ref<HTMLElement>();

watch(
  [heading, menuOpen, () => props.title],
  ([element, open], _previous, onCleanup) => {
    if (!element || !open) return;
    const measure = () => {
      titleClipped.value = element.scrollWidth > element.clientWidth;
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    onCleanup(() => observer.disconnect());
  },
  { flush: 'post' }
);

function goBack() {
  if (typeof router.options.history.state.back === 'string') router.back();
  else void router.replace(props.home);
}

function closeMenu() {
  menuOpen.value = false;
  menuButton.value?.focus({ preventScroll: true });
}

function focusActions() {
  if (menuOpen.value && document.activeElement === menuButton.value)
    actions.value
      ?.querySelector<HTMLElement>('button:not(:disabled), a[href]')
      ?.focus({ preventScroll: true });
}

function handleActionClick(event: MouseEvent) {
  if (event.target instanceof Element && event.target.closest('button:enabled, a[href]'))
    closeMenu();
}

watch(
  () => route.fullPath,
  () => {
    menuOpen.value = false;
  }
);
defineExpose({ closeMenu });
</script>

<style lang="stylus">
.mobile-editor-header
  flex-shrink 0
  display grid
  grid-template-columns 44px minmax(0, 1fr) 44px
  align-items center
  gap 4px
  min-height calc(54px + env(safe-area-inset-top))
  padding 4px unquote('max(8px, env(safe-area-inset-left), env(safe-area-inset-right))')
  padding-top calc(4px + env(safe-area-inset-top))
  background var(--color-bg-primary)
  border-bottom 1px solid var(--color-border-translucent-strong)

  &__title
    min-width 0
    margin 0
    overflow hidden
    color var(--color-text-primary)
    font-size 1.0625rem
    font-weight 650
    line-height 1.4
    text-align center
    text-overflow ellipsis
    white-space nowrap

  &__button
    position relative
    display grid
    place-items center
    width 44px
    height 44px
    padding 0
    border 0
    border-radius 12px
    background transparent
    color var(--color-text-primary)
    touch-action manipulation
    &:active, &[aria-expanded='true']
      background var(--color-bg-translucent)
    &:focus-visible
      outline 2px solid var(--color-link-primary)
      outline-offset -2px

  &__back svg
    transform rotate(180deg)

  &__activity
    position absolute
    top 9px
    right 7px
    width 7px
    height 7px
    border-radius 50%
    background var(--color-link-primary)

.mobile-editor-menu.voex-trigger__content
  width unquote('min(268px, calc(100vw - 24px))')
  padding 6px
  border 1px solid var(--color-border-translucent-strong)
  border-radius 16px
  background var(--color-bg-panel)
  box-shadow var(--shadow-medium)
  overscroll-behavior contain

.mobile-editor-menu
  &__summary
    margin 0 6px 4px
    padding 8px 4px 10px
    border-bottom 1px solid var(--color-border-translucent-strong)

  &__title
    display block
    color var(--color-text-primary)
    font-size 1rem
    font-weight 650
    line-height 1.45
    overflow-wrap anywhere

  &__presence
    display flex
    align-items center
    justify-content space-between
    gap 6px
    .collaboration-users__trigger
      min-width 44px
      min-height 44px
      justify-content center

  &__title + &__presence
    margin-top 4px

  &__sync
    display inline-flex
    align-items center
    gap 6px
    min-width 0
    color var(--color-text-tertiary)
    font-size .8125rem
    line-height 1.4
    svg
      flex-shrink 0
      color var(--color-green)
    &--pending svg
      color var(--color-orange)

  .edit-page__rail-actions
    align-items stretch
    gap 1px

  .edit-page__icon-button
    justify-content flex-start
    gap 12px
    width 100%
    height auto
    min-height 46px
    padding 8px 12px
    border-radius 10px
    background transparent
    color var(--color-text-primary)
    font-size .9375rem
    font-weight 500
    line-height 1.4
    text-align start
    touch-action manipulation
    svg
      flex-shrink 0
      color var(--color-text-secondary)
    &:active:not(:disabled)
      background var(--color-bg-translucent)
    &:focus-visible
      outline 2px solid var(--color-link-primary)
      outline-offset -2px

  .edit-page__download-count
    position static
    margin-inline-start auto

  &__switch
    display inline-flex
    align-items center
    width 30px
    height 18px
    padding 2px
    margin-inline-start auto
    border-radius 10px
    background var(--color-border-tertiary)
    &::after
      content ''
      width 14px
      height 14px
      border-radius 50%
      background var(--color-white)

  [aria-checked='true'] &__switch
    justify-content flex-end
    background var(--color-brand-bg)

@media (orientation: landscape) and (max-height: 500px)
  .mobile-editor-header
    min-height calc(48px + env(safe-area-inset-top))
    padding-block-end 1px
    padding-block-start calc(1px + env(safe-area-inset-top))
</style>
