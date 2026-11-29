import { defineStore } from 'pinia';
import { ref, watch } from 'vue';
import { authUser, authenticated } from '@/service/auth-session';
import { fetchUnread } from '@/service/api/inbox-api';

export const useInboxStore = defineStore('inbox', () => {
  const unread = ref(0);
  let flight: AbortController | undefined;
  function setCount(value: number) {
    flight?.abort();
    flight = undefined;
    unread.value = value;
  }
  watch(
    () => authUser.value?.id,
    () => setCount(0),
    { flush: 'sync' }
  );
  async function refresh() {
    if (!authenticated.value || flight) return;
    const request = new AbortController();
    flight = request;
    try {
      const result = await fetchUnread(request.signal);
      if (!request.signal.aborted) unread.value = result.unread;
    } catch {
      // Background refresh keeps the last known count. The inbox exposes explicit retry.
    } finally {
      if (flight === request) flight = undefined;
    }
  }
  return { unread, setCount, refresh };
});
