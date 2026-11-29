<template>
  <section class="inbox team-ui" aria-labelledby="inbox-title">
    <header class="inbox__header">
      <h1 id="inbox-title">通知</h1>
      <button class="team-ui__button" type="button" :disabled="loading || !!saving" @click="load()">
        刷新
      </button>
      <button
        class="team-ui__button"
        type="button"
        :disabled="!items.length || !inbox.unread || loading || !!saving"
        @click="read(items[0]!, true)"
      >
        全部标为已读
      </button>
    </header>
    <div class="inbox__body" :aria-busy="loading">
      <p v-if="loading && !items.length" role="status">正在加载通知…</p>
      <div v-if="failure" class="inbox__state" role="alert">
        <span>{{ failure }}</span>
        <button
          class="team-ui__button"
          type="button"
          :disabled="loading"
          @click="load(retryCursor)"
        >
          重试
        </button>
      </div>
      <p v-else-if="loaded && !items.length" class="inbox__state">
        暂无通知。权限变更、评论回复和提及会显示在这里。
      </p>
      <ul v-if="items.length" class="inbox__list">
        <li
          v-for="item in items"
          :key="item.id"
          class="inbox__row"
          :class="{ 'inbox__row--unread': !item.read }"
        >
          <span class="inbox__dot" :aria-label="item.read ? '已读' : '未读'" role="img"></span>
          <div class="inbox__entry">
            <InboxMessage :notice="item" @follow="read(item)" />
            <time :datetime="item.created_at">{{ formatTime(item.created_at) }}</time>
          </div>
          <button
            v-if="!item.read"
            class="inbox__read"
            type="button"
            :disabled="!!saving || loading"
            @click="read(item)"
          >
            标为已读
          </button>
        </li>
      </ul>
      <button
        v-if="next && !failure"
        type="button"
        class="team-ui__button inbox__more"
        :disabled="loading || !!saving"
        @click="load(next)"
      >
        {{ loading ? '加载中…' : '加载更多' }}
      </button>
    </div>
  </section>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import InboxMessage from '@/components/InboxMessage.vue';
import { fetchNotices, markNoticesRead, type InboxNotice } from '@/service/api/inbox-api';
import { authUser } from '@/service/auth-session';
import { useInboxStore } from '@/stores/inbox';
import { useNotificationStore } from '@/stores/notification';
import { errorMessage } from '@/utils/error';
import { formatTime } from '@/utils/workspace';

const inbox = useInboxStore();
const toast = useNotificationStore();
const items = ref<InboxNotice[]>([]);
const next = ref('');
const loading = ref(false);
const loaded = ref(false);
const saving = ref('');
const failure = ref('');
const retryCursor = ref('');
let request: AbortController | undefined;

async function load(before = '', background = false) {
  request?.abort();
  const task = new AbortController();
  request = task;
  loading.value = true;
  failure.value = '';
  retryCursor.value = before;
  try {
    const result = await fetchNotices(before || undefined, task.signal);
    if (task.signal.aborted) return;
    const oldestFresh = result.items.at(-1)?.id;
    const overlap =
      background && oldestFresh ? items.value.findIndex((row) => row.id === oldestFresh) : -1;
    if (overlap >= 0 && overlap < items.value.length - 1) {
      items.value = [...result.items, ...items.value.slice(overlap + 1)];
    } else {
      items.value = before ? [...items.value, ...result.items] : result.items;
      next.value = result.next;
    }
    loaded.value = true;
    inbox.setCount(result.unread);
  } catch (cause) {
    if (!task.signal.aborted && !background) failure.value = errorMessage(cause, '通知加载失败');
  } finally {
    if (!task.signal.aborted) loading.value = false;
  }
}
async function read(item: InboxNotice, through = false) {
  if (saving.value || (!through && item.read)) return;
  const userId = authUser.value?.id;
  saving.value = item.id;
  try {
    await markNoticesRead(item.id, through);
    if (userId !== authUser.value?.id) return;
    if (through) {
      for (const entry of items.value) entry.read = true;
    } else {
      const row = items.value.find((entry) => entry.id === item.id);
      if (row) row.read = true;
    }
    inbox.setCount(through ? 0 : Math.max(0, inbox.unread - 1));
    void inbox.refresh();
  } catch (cause) {
    if (userId === authUser.value?.id)
      toast.show(errorMessage(cause, '未能标记为已读，请重试'), 'error');
  } finally {
    saving.value = '';
  }
}
watch(
  () => authUser.value?.id,
  (id) => {
    request?.abort();
    items.value = [];
    next.value = '';
    loaded.value = false;
    failure.value = '';
    if (id) void load();
  },
  { immediate: true }
);
let timer: number | undefined;
function refreshVisible() {
  if (
    document.visibilityState === 'visible' &&
    loaded.value &&
    !loading.value &&
    !saving.value &&
    !failure.value
  )
    void load('', true);
}
onMounted(() => {
  timer = window.setInterval(refreshVisible, 45000);
  document.addEventListener('visibilitychange', refreshVisible);
});
onBeforeUnmount(() => {
  window.clearInterval(timer);
  document.removeEventListener('visibilitychange', refreshVisible);
  request?.abort();
});
</script>

<style scoped lang="stylus">
@import '../../components/team/team.styl'
.inbox
  position relative
  z-index 1
  display flex
  flex-direction column
  height 100%
  min-height 0
  color var(--color-text-secondary)
  &__header
    display flex
    align-items center
    flex-wrap wrap
    gap 8px
    min-height 44px
    padding 5px 18px
    border-bottom 1px solid var(--color-border-translucent)
    h1
      margin 0 auto 0 0
      font-size 13px
      font-weight 600
      color var(--color-text-primary)
  &__body
    min-height 0
    overflow auto
    padding 0 18px
    flex 1
  &__list
    margin 0
    padding 0
    list-style none
  &__row
    display flex
    align-items baseline
    gap 10px
    padding 14px 0
    border-bottom 1px solid var(--color-border-translucent)
    &--unread .inbox__dot
      background var(--color-accent)
  &__dot
    width 7px
    height 7px
    flex 0 0 7px
    border-radius 50%
  &__entry
    flex 1
    min-width 0
    color var(--color-text-primary)
    time
      display block
      color var(--color-text-tertiary)
      font-size 12px
      margin-top 2px
  &__read
    background transparent
    border 0
    padding 6px 0
    color var(--color-link-primary)
    cursor pointer
    font inherit
    flex-shrink 0
  &__state
    padding 20px 0
    display flex
    gap 10px
    align-items center
  &__more
    margin 12px 0
</style>
