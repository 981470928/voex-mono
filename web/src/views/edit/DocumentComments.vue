<template>
  <aside class="document-comments" aria-label="段落评论">
    <header v-if="!mobile" class="document-comments__header">
      <h2><SvgIcon name="chat-line" :size="18" />段落评论</h2>
      <button
        class="edit-page__icon-button"
        type="button"
        aria-label="关闭评论"
        @click="emit('close')"
      >
        <SvgIcon name="close" :size="18" />
      </button>
    </header>
    <div class="document-comments__scroll">
      <div v-if="canWrite" class="document-comments__new">
        <button
          v-if="!draftAnchor"
          type="button"
          class="document-comments__button"
          @click="emit('new')"
        >
          评论所选文字或当前段落
        </button>
        <template v-else>
          <blockquote>{{ draftAnchor.quote }}</blockquote>
          <CommentComposer
            :key="draftKey"
            ref="newComposer"
            :file-key="fileKey"
            label="发表评论"
            :send="sendNew"
            cancelable
            @cancel="emit('cancel')"
          />
        </template>
      </div>
      <p v-if="error" role="alert">
        {{ error }}
        <button class="document-comments__button" type="button" @click="load">重试</button>
      </p>
      <p v-if="loading && !loaded" role="status">正在加载评论…</p>
      <p v-else-if="loaded && !threads.length" role="status">这篇文档还没有评论。</p>
      <p v-if="loaded && selected && !threads.some((t) => t.id === selected)" role="status">
        这条评论已无法查看。
      </p>
      <article
        v-for="thread in threads"
        :key="thread.id"
        :ref="(el) => trackElement(thread.id, el)"
        class="document-comments__thread"
        :class="{ 'document-comments__thread--active': selected === thread.id }"
      >
        <button
          type="button"
          class="document-comments__quote"
          :title="thread.anchor.quote"
          @click="select(thread, true)"
        >
          <span>{{ thread.resolved ? '已解决' : '原文' }}</span
          >{{ thread.anchor.quote }}
        </button>
        <p v-if="selected === thread.id && orphaned" role="status">原文已变动，无法定位。</p>
        <div
          v-for="message in thread.messages"
          :key="message.id"
          class="document-comments__message"
        >
          <div class="document-comments__meta">
            <strong>{{ message.author.name || '成员' }}</strong>
            <time :datetime="message.created_at" :title="date(message.created_at)">{{
              date(message.created_at)
            }}</time>
          </div>
          <div class="document-comments__body">{{ message.body }}</div>
        </div>
        <div v-if="canWrite" class="document-comments__actions">
          <button
            v-if="!thread.resolved"
            type="button"
            class="document-comments__button"
            @click="openReply(thread)"
          >
            回复
          </button>
          <button
            type="button"
            class="document-comments__button"
            :disabled="updating.has(thread.id)"
            @click="resolve(thread)"
          >
            {{ thread.resolved ? '重新打开' : '标记已解决' }}
          </button>
        </div>
        <CommentComposer
          v-if="canWrite && replying === thread.id && !thread.resolved"
          ref="replyComposers"
          :file-key="fileKey"
          label="发送回复"
          :send="(input) => sendReply(thread.id, input)"
          cancelable
          @cancel="replying = ''"
        />
      </article>
    </div>
  </aside>
</template>

<script setup lang="ts">
import {
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  watch,
  type ComponentPublicInstance,
} from 'vue';
import SvgIcon from '@/components/SvgIcon.vue';
import { formatTime as date } from '@/utils/workspace';
import CommentComposer from './CommentComposer.vue';
import {
  createComment,
  getComments,
  replyToComment,
  setCommentResolved,
  type CommentAnchor,
  type CommentInput,
  type CommentThread,
} from '@/service/api/comment-api';
import { errorMessage } from '@/utils/error';
const props = defineProps<{
  fileKey: string;
  canWrite: boolean;
  mobile: boolean;
  open: boolean;
  selected: string;
  draftAnchor: CommentAnchor | null;
  reveal: (thread: CommentThread) => boolean;
}>();
const emit = defineEmits<{
  close: [];
  new: [];
  cancel: [];
  selected: [id: string];
  loaded: [threads: CommentThread[]];
}>();
const threads = shallowRef<CommentThread[]>([]);
const error = ref('');
const loading = ref(false);
const loaded = ref(false);
const orphaned = ref(false);
const replying = ref('');
const draftKey = ref(0);
const newComposer = ref<InstanceType<typeof CommentComposer> | null>(null);
const replyComposers = ref<InstanceType<typeof CommentComposer>[]>([]);
const updating = ref(new Set<string>());
const elements = new Map<string, HTMLElement>();

let request: AbortController | undefined;
let timer: ReturnType<typeof setInterval> | undefined;
let disposed = false;
let openedTarget = '';
defineExpose({ focusComposer: () => newComposer.value?.focus() });

function trackElement(id: string, el: Element | ComponentPublicInstance | null) {
  if (el instanceof HTMLElement) elements.set(id, el);
  else elements.delete(id);
}
function publish(items: CommentThread[]) {
  threads.value = items;
  emit('loaded', items);
}
async function load() {
  request?.abort();
  const owner = new AbortController();
  request = owner;
  loading.value = true;
  try {
    const response = await getComments(props.fileKey, owner.signal);
    if (owner.signal.aborted) return;
    publish(response.items);
    loaded.value = true;
    error.value = '';
    await revealSelected();
  } catch (cause) {
    if (!owner.signal.aborted) error.value = errorMessage(cause, '评论加载失败');
  } finally {
    if (!owner.signal.aborted) loading.value = false;
  }
}
function updated(thread: CommentThread) {
  if (disposed) return;
  request?.abort();
  loading.value = false;
  const next = threads.value.some((item) => item.id === thread.id)
    ? threads.value.map((item) => (item.id === thread.id ? thread : item))
    : [thread, ...threads.value];
  publish(next);
  error.value = '';
  if (!loaded.value) void load();
}
function refreshVisible() {
  if (props.open && !document.hidden && !loading.value) void load();
}
onMounted(() => {
  void load();
  timer = setInterval(refreshVisible, 20000);
  document.addEventListener('visibilitychange', refreshVisible);
  window.addEventListener('focus', refreshVisible);
});
onBeforeUnmount(() => {
  disposed = true;
  request?.abort();
  clearInterval(timer);
  document.removeEventListener('visibilitychange', refreshVisible);
  window.removeEventListener('focus', refreshVisible);
});
async function revealSelected() {
  if (!props.open || !props.selected || openedTarget === props.selected) return;
  const thread = threads.value.find((item) => item.id === props.selected);
  if (!thread) return;
  openedTarget = props.selected;
  await nextTick();
  if (disposed || !props.open || props.selected !== thread.id) return;
  orphaned.value = !props.reveal(thread);
  elements.get(thread.id)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
watch(
  () => [props.selected, props.open] as const,
  ([id, open], [lastId, previousOpen]) => {
    if (id !== lastId || !open) openedTarget = '';
    if (open && !previousOpen && loaded.value) void load();
    if (open) void revealSelected();
  }
);
watch(
  () => props.draftAnchor,
  async (anchor) => {
    if (anchor) {
      draftKey.value++;
      replying.value = '';
      await nextTick();
      newComposer.value?.focus();
    }
  }
);
function select(thread: CommentThread, locate = false) {
  emit('selected', thread.id);
  if (locate) {
    openedTarget = thread.id;
    orphaned.value = !props.reveal(thread);
  }
}
async function openReply(thread: CommentThread) {
  select(thread);
  replying.value = thread.id;
  await nextTick();
  replyComposers.value[0]?.focus();
}
async function sendNew(input: CommentInput) {
  if (!props.draftAnchor || !props.canWrite) throw new Error('请重新选择原文');
  const thread = await createComment(props.fileKey, props.draftAnchor, input);
  if (disposed) return;
  updated(thread);
  emit('cancel');
  emit('selected', thread.id);
}
async function sendReply(id: string, input: CommentInput) {
  const thread = await replyToComment(props.fileKey, id, input);
  if (disposed) return;
  updated(thread);
  replying.value = '';
}
async function resolve(thread: CommentThread) {
  if (updating.value.has(thread.id)) return;
  updating.value.add(thread.id);
  try {
    updated(await setCommentResolved(props.fileKey, thread.id, !thread.resolved));
  } catch (cause) {
    if (!disposed) error.value = errorMessage(cause, '更新评论状态失败');
  } finally {
    updating.value.delete(thread.id);
  }
}
</script>

<style scoped lang="stylus">
.document-comments
  display flex
  flex-direction column
  height 100%
  min-height 0
  color var(--color-text-primary)
  font-size 13px
  &__header
    display flex
    gap 8px
    align-items center
    min-height 56px
    padding 8px 14px
    h2
      display flex
      align-items center
      gap 8px
      flex 1
      margin 0
      font-size 14px
  &__scroll
    min-height 0
    flex 1
    overflow auto
    padding 0 14px 18px
  &__new, &__thread
    padding 12px 0
    border-bottom 1px solid var(--color-border-translucent-strong)
  &__quote, blockquote
    display block
    margin 0 0 8px
    padding 5px 9px
    border 0
    border-left 3px solid var(--color-border-translucent-strong)
    font inherit
    text-align left
    color var(--color-text-secondary)
    overflow-wrap anywhere
    background var(--color-bg-translucent)
  &__quote
    width 100%
    cursor pointer
    white-space nowrap
    overflow hidden
    text-overflow ellipsis
    span
      font-size 11px
      margin-right 8px
    &:hover, &:focus-visible
      color var(--color-brand-text)
  &__thread--active &__quote
    border-left-color var(--color-accent)
  &__message
    margin 10px 0
  &__meta
    display flex
    align-items baseline
    flex-wrap wrap
    gap 6px
    time
      font-size 11px
      color var(--color-text-tertiary)
  &__body
    white-space pre-wrap
    overflow-wrap anywhere
    margin-top 3px
    line-height 1.5
  &__actions
    display flex
    gap 8px
    flex-wrap wrap
    margin-bottom 8px
  &__button
    border 0
    border-radius 6px
    padding 5px 9px
    background var(--color-bg-secondary)
    color var(--color-text-primary)
    cursor pointer
    font inherit
    &:hover:not(:disabled)
      background var(--color-bg-tertiary)
    &:focus-visible
      outline 2px solid var(--color-accent)
    &:disabled
      opacity .5
      cursor default
</style>
