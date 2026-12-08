<template>
  <VoexTrigger
    :id="listId"
    v-model:popup-visible="open"
    trigger="click"
    position="bottom-start"
    strategy="fixed"
    :popup-offset="5"
    auto-fit-popup-width
    prevent-focus
    :disabled="unavailable"
    content-class="voex-dropdown__popup"
    role="listbox"
    :aria-label="label"
    @show="revealActive"
  >
    <button
      v-bind="$attrs"
      class="voex-dropdown__trigger"
      type="button"
      role="combobox"
      aria-haspopup="listbox"
      :aria-label="label"
      :aria-activedescendant="open ? optionId(activeIndex) : undefined"
      :disabled="unavailable"
      :title="currentLabel"
      @keydown="navigate"
      @blur="open = false"
    >
      <span class="voex-dropdown__value">{{ currentLabel }}</span>
      <SvgIcon class="voex-dropdown__chevron" name="chevron-down" :size="13" />
    </button>
    <template #content>
      <div
        v-for="(option, index) in options"
        :id="optionId(index)"
        :key="option.value"
        class="voex-dropdown__option"
        :class="{ 'voex-dropdown__option--active': index === activeIndex }"
        role="option"
        :aria-selected="option.value === modelValue"
        @pointermove="activeValue = option.value"
        @click="choose(option.value)"
      >
        <span>{{ option.label }}</span>
        <span v-if="option.value === modelValue" class="voex-dropdown__check" aria-hidden="true"
          >✓</span
        >
      </div>
    </template>
  </VoexTrigger>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, useId, watch } from 'vue';
import SvgIcon from '@/components/SvgIcon.vue';
import { VoexTrigger } from '@/plugins/trigger';

defineOptions({ inheritAttrs: false });
const props = withDefaults(
  defineProps<{
    modelValue: string;
    options: ReadonlyArray<{ value: string; label: string }>;
    label: string;
    placeholder?: string;
    disabled?: boolean;
  }>(),
  { placeholder: '请选择' }
);
const emit = defineEmits<{ 'update:modelValue': [value: string] }>();
const open = ref(false);
const activeValue = ref<string>();
const listId = 'voex-dropdown-' + useId();
const unavailable = computed(() => props.disabled || !props.options.length);
const currentLabel = computed(
  () =>
    props.options.find((option) => option.value === props.modelValue)?.label ?? props.placeholder
);
const activeIndex = computed(() =>
  Math.max(
    0,
    props.options.findIndex((option) => option.value === (activeValue.value ?? props.modelValue))
  )
);
let prefix = '';
let lastTypedAt = 0;

watch(
  open,
  (visible, _previous, onCleanup) => {
    if (!visible) {
      activeValue.value = undefined;
      prefix = '';
      return;
    }
    const popup = document.getElementById(listId);
    if (!popup) return;
    const observer = new ResizeObserver(revealActive);
    observer.observe(popup);
    onCleanup(() => observer.disconnect());
  },
  { flush: 'post' }
);

function optionId(index: number) {
  return `${listId}-option-${index}`;
}

function revealActive() {
  if (open.value)
    document.getElementById(optionId(activeIndex.value))?.scrollIntoView({ block: 'nearest' });
}

function choose(value: string) {
  if (unavailable.value) return;
  open.value = false;
  if (value !== props.modelValue) emit('update:modelValue', value);
}

function navigate(event: KeyboardEvent) {
  if (unavailable.value || event.isComposing || event.ctrlKey || event.metaKey) return;
  if (event.key === 'Tab') {
    open.value = false;
    return;
  }
  if (event.key === 'Enter' || event.key === ' ') {
    const option = props.options[activeIndex.value];
    if (open.value && option) {
      event.preventDefault();
      choose(option.value);
    }
    return;
  }

  const last = props.options.length - 1;
  let index = activeIndex.value;
  switch (event.key) {
    case 'ArrowDown':
      if (open.value) index = Math.min(last, index + 1);
      break;
    case 'ArrowUp':
      if (open.value) index = Math.max(0, index - 1);
      break;
    case 'Home':
      index = 0;
      break;
    case 'End':
      index = last;
      break;
    default:
      if (event.key.length !== 1 || event.altKey) return;
      prefix = (event.timeStamp - lastTypedAt < 700 ? prefix : '') + event.key.toLocaleLowerCase();
      lastTypedAt = event.timeStamp;
      index = props.options.findIndex((option) =>
        option.label.toLocaleLowerCase().startsWith(prefix)
      );
      if (index < 0) return;
  }
  event.preventDefault();
  open.value = true;
  activeValue.value = props.options[index]?.value;
  void nextTick(revealActive);
}
</script>

<style scoped lang="stylus">
.voex-dropdown__trigger
  display flex
  align-items center
  justify-content space-between
  gap 8px
  width 100%
  min-width 0
  height 32px
  padding 0 9px
  border 1px solid transparent
  border-radius var(--border-radius-item-m)
  background transparent
  color var(--color-text-primary)
  font inherit
  font-weight 600
  text-align start
  &:hover:not(:disabled), &[aria-expanded='true']
    background var(--color-bg-translucent)
  &:focus-visible
    border-color var(--color-accent)
  &:disabled
    opacity .5

.voex-dropdown__value
  overflow hidden
  text-overflow ellipsis
  white-space nowrap

.voex-dropdown__chevron
  color var(--color-text-tertiary)
  .voex-dropdown__trigger[aria-expanded='true'] &
    transform rotate(180deg)

:global(.voex-dropdown__popup)
  max-height unquote('min(320px, var(--voex-trigger-available-height, 70vh))')
  padding 4px
  border 1px solid var(--color-border-secondary)
  border-radius var(--border-radius-item-m)
  overscroll-behavior contain

.voex-dropdown__option
  display flex
  align-items center
  justify-content space-between
  gap 10px
  min-height 34px
  padding 6px 9px
  border-radius var(--border-radius-item-s)
  color var(--color-text-secondary)
  font-size 13px
  line-height 20px
  overflow-wrap anywhere
  cursor pointer
  &--active
    background var(--color-bg-translucent)
    color var(--color-text-primary)
  &[aria-selected='true']
    color var(--color-text-primary)
    font-weight 600

.voex-dropdown__check
  flex-shrink 0
  color var(--color-accent-hover)
</style>
