<template>
  <span ref="host" class="document-cover">
    <img v-if="url" :src="url" alt="" decoding="async" @error="release" />
    <slot v-else />
  </span>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue';
import { getDocumentCover } from '@/service/api/document-api';
import { authUser, sessionExpired } from '@/service/auth-session';

const props = defineProps<{ fileKey: string; hash: string }>();
const host = ref<HTMLElement | null>(null);
const url = ref('');
function release() {
  if (url.value) URL.revokeObjectURL(url.value);
  url.value = '';
}
watch(
  [host, () => props.fileKey, () => props.hash, () => authUser.value?.id, sessionExpired],
  ([element, key, hash, user, expired], _previous, cleanup) => {
    release();
    if (!element || !key || !hash || !user || expired) return;
    const controller = new AbortController();
    let observer: IntersectionObserver | undefined;
    const load = async () => {
      observer?.disconnect();
      try {
        const blob = await getDocumentCover(key, hash, controller.signal);
        if (!controller.signal.aborted && blob?.size && blob.type === 'image/jpeg')
          url.value = URL.createObjectURL(blob);
      } catch {
        /* Keep the file icon if the cover is unavailable. */
      }
    };
    cleanup(() => {
      controller.abort();
      observer?.disconnect();
      release();
    });
    if (typeof IntersectionObserver === 'undefined') void load();
    else {
      observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) void load();
        },
        { rootMargin: '100px' }
      );
      observer.observe(element);
    }
  },
  { flush: 'post', immediate: true }
);
</script>

<style scoped lang="stylus">
.document-cover
  display grid
  width 100%
  height 100%
  place-items center
  overflow hidden
  img
    display block
    width 100%
    height 100%
    object-fit cover
    object-position left top
</style>
