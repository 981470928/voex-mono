<template>
  <form class="comment-composer" novalidate @submit.prevent="submit">
    <label :for="fieldId">{{ label }}</label>
    <textarea
      :id="fieldId"
      ref="field"
      :value="body"
      rows="3"
      style="resize: none"
      placeholder="写下内容，可输入 @ 提及成员"
      :disabled="sending"
      @input="edit"
      @click="updateQuery"
      @keyup="updateQuery"
      @keydown="keydown"
      @compositionstart="compositionStart"
      @compositionend="compositionDone"
    />
    <div v-if="query !== null" class="comment-composer__members" aria-label="可提及成员">
      <p v-if="searching" role="status">正在查找成员…</p>
      <p v-else-if="memberError" role="alert">
        {{ memberError }} <button type="button" @click="searchMembers">重试</button>
      </p>
      <p v-else-if="!members.length" role="status">没有匹配的成员</p>
      <button
        v-for="(member, index) in members"
        :key="member.id"
        type="button"
        class="comment-composer__member"
        :class="{ 'comment-composer__member--current': index === current }"
        @mousedown.prevent
        @click="choose(member)"
      >
        {{ member.name }}
        <small
          v-if="members.some((other) => other.id !== member.id && other.name === member.name)"
          >{{ member.id.slice(-6) }}</small
        >
      </button>
    </div>
    <p v-if="failure" class="comment-composer__error" role="alert">{{ failure }}</p>
    <div class="comment-composer__actions">
      <button v-if="cancelable" type="button" :disabled="sending" @click="$emit('cancel')">
        取消
      </button>
      <button type="submit" :disabled="sending || !body.trim()" :aria-busy="sending">
        {{ sending ? '发送中…' : label }}
      </button>
    </div>
  </form>
</template>

<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, useId, watch } from 'vue';
import type { Creator } from '@/service/auth-session';
import { findCommentMembers, type CommentInput } from '@/service/api/comment-api';
import { randomUUID } from '@/utils/id';
import { errorMessage } from '@/utils/error';

const props = defineProps<{
  fileKey: string;
  label: string;
  cancelable?: boolean;
  send: (input: CommentInput) => Promise<void>;
}>();
defineEmits<{ cancel: [] }>();
const fieldId = useId();
const field = ref<HTMLTextAreaElement | null>(null);
const body = ref('');
const sending = ref(false);
const failure = ref('');
const members = ref<Creator[]>([]);
const searching = ref(false);
const memberError = ref('');
const current = ref(0);
const query = ref<string | null>(null);
let requestId = randomUUID();
let composing = false;
let queryStart = 0;
let closedAt = '';
let mentions: { start: number; end: number; id: string }[] = [];
let controller: AbortController | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;

function updateQuery() {
  if (composing || !field.value) return;
  const { selectionStart, selectionEnd } = field.value;
  const match =
    selectionStart === selectionEnd &&
    body.value
      .slice(0, selectionStart)
      .match(/(?:^|[^A-Za-z0-9_@.])@([^\s@，。；、()（）]{0,40})$/u);
  const endKey = body.value + '|' + selectionStart;
  const term = match && closedAt !== endKey ? (match[1] ?? '') : null;
  if (term !== null) queryStart = selectionStart - term.length - 1;
  query.value = term;
}

function edit(event: Event) {
  const text = (event.target as HTMLTextAreaElement).value;
  const old = body.value;
  let left = 0,
    suffix = 0;
  while (left < old.length && left < text.length && old[left] === text[left]) left++;
  while (
    suffix < old.length - left &&
    suffix < text.length - left &&
    old[old.length - 1 - suffix] === text[text.length - 1 - suffix]
  )
    suffix++;
  const delta = text.length - old.length;
  mentions = mentions
    .filter((m) => m.end <= left || m.start >= old.length - suffix)
    .map((m) => (m.end <= left ? m : { ...m, start: m.start + delta, end: m.end + delta }));
  body.value = text;
  failure.value = '';
  requestId = randomUUID();
  updateQuery();
}
function compositionStart() {
  composing = true;
}
function compositionDone() {
  composing = false;
  updateQuery();
}
function searchMembers() {
  controller?.abort();
  clearTimeout(timer);
  members.value = [];
  memberError.value = '';
  current.value = 0;
  const term = query.value;
  searching.value = term !== null;
  if (term === null) return;
  const owner = new AbortController();
  controller = owner;
  timer = setTimeout(async () => {
    try {
      const result = await findCommentMembers(props.fileKey, term, owner.signal);
      if (!owner.signal.aborted) members.value = result.items;
    } catch (cause) {
      if (!owner.signal.aborted) memberError.value = errorMessage(cause, '查找成员失败');
    } finally {
      if (!owner.signal.aborted) searching.value = false;
    }
  }, 250);
}
watch(query, searchMembers);
onBeforeUnmount(() => {
  clearTimeout(timer);
  controller?.abort();
});

function dismiss() {
  closedAt = body.value + '|' + (field.value?.selectionStart ?? 0);
  query.value = null;
}
function choose(person: Creator) {
  if (!field.value || query.value === null) return;
  const start = queryStart,
    end = start + 1 + query.value.length;
  const inserted = '@' + person.name;
  const delta = inserted.length + 1 - (end - start);
  mentions = mentions
    .filter((m) => m.end <= start || m.start >= end)
    .map((m) => (m.start >= end ? { ...m, start: m.start + delta, end: m.end + delta } : m));
  mentions.push({ start, end: start + inserted.length, id: person.id });
  body.value = body.value.slice(0, start) + inserted + ' ' + body.value.slice(end);
  requestId = randomUUID();
  query.value = null;
  void nextTick(() => {
    field.value?.focus();
    field.value?.setSelectionRange(start + inserted.length + 1, start + inserted.length + 1);
  });
}
function keydown(event: KeyboardEvent) {
  if (event.isComposing || composing || query.value === null) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    dismiss();
  }
  if (!members.value.length) return;
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    current.value =
      (current.value + (event.key === 'ArrowDown' ? 1 : -1) + members.value.length) %
      members.value.length;
  } else if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault();
    const person = members.value[current.value];
    if (person) choose(person);
  }
}
async function submit() {
  if (sending.value || composing || !body.value.trim()) return;
  const ids = [...new Set(mentions.map((m) => m.id))];
  if (Array.from(body.value.trim()).length > 2000 || ids.length > 20) {
    failure.value = '评论最多 2000 字，可提及最多 20 位成员。';
    return;
  }
  dismiss();
  sending.value = true;
  failure.value = '';
  try {
    await props.send({ body: body.value.trim(), mention_ids: ids, request_id: requestId });
    body.value = '';
    mentions = [];
    requestId = randomUUID();
  } catch (cause) {
    failure.value = errorMessage(cause, '发送失败，请重试');
  } finally {
    sending.value = false;
  }
}
defineExpose({ focus: () => field.value?.focus() });
</script>

<style scoped lang="stylus">
.comment-composer
  display grid
  gap 7px
  font-size 13px
  label
    font-weight 600
  textarea
    box-sizing border-box
    width 100%
    min-height 80px
    padding 8px 10px
    border 1px solid var(--color-border-translucent-strong)
    border-radius 6px
    background var(--color-bg-secondary)
    color var(--color-text-primary)
    font inherit
    field-sizing content
    max-height 240px
  button
    border 0
    border-radius 6px
    padding 6px 10px
    color var(--color-text-primary)
    background var(--color-bg-secondary)
    cursor pointer
    &:hover:not(:disabled)
      background var(--color-bg-tertiary)
    &:focus-visible
      outline 2px solid var(--color-accent)
    &:disabled
      opacity .5
      cursor default
  &__members
    max-height 170px
    overflow-y auto
    border 1px solid var(--color-border-translucent-strong)
    border-radius 6px
    p
      margin 8px
  &__member
    text-align left
    display block
    width 100%
    small
      color var(--color-text-tertiary)
    &--current
      color var(--color-brand-text)
      background var(--color-brand-bg)
  &__actions
    display flex
    justify-content flex-end
    gap 6px
    button[type=submit]
      background var(--color-brand-bg)
      color var(--color-brand-text)
  &__error
    color var(--color-red)
    margin 0
</style>
