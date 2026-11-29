import { nextTick, ref, watch } from 'vue';
import type { DocumentInfo } from '@/service/api/document-api';
import { getDocumentDetails, updateDocumentCover } from '@/service/api/document-api';

const COVER_INTERVAL = 5 * 60 * 1000;

async function coverHash(image: Blob | null) {
  if (!image) return '';
  if (!globalThis.crypto?.subtle) return null;
  const bytes = await crypto.subtle.digest('SHA-256', await image.arrayBuffer());
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function useDocumentCover(
  editableKey: () => string,
  current: () => DocumentInfo | null,
  settled: () => boolean,
  capture: (signal: AbortSignal) => Promise<Blob | null>
) {
  const generating = ref(false);
  let generateNow:
    ((save: () => Promise<void>) => Promise<'saved' | 'empty' | undefined>) | undefined;
  watch(
    editableKey,
    (key, _previous, onCleanup) => {
      if (!key) return;
      const controller = new AbortController();
      const { signal } = controller;
      let lastHash = current()?.cover_hash ?? '';
      let lastRevision = current()?.revision;
      async function refresh(save?: () => Promise<void>): Promise<'saved' | 'empty' | undefined> {
        if (generating.value || signal.aborted || editableKey() !== key) return;
        generating.value = true;
        try {
          if (save) await save();
          const doc = current();
          if (signal.aborted || !doc || doc.file_key !== key || editableKey() !== key) return;
          const revision = doc.revision;
          const canUpload = () => {
            if (signal.aborted || editableKey() !== key) return false;
            if (current()?.revision === revision && settled()) return true;
            if (save) throw new Error('正文有新的修改，请保存后重新生成封面');
            return false;
          };
          if (!canUpload()) return;
          const image = await capture(signal);
          if (!canUpload()) return;
          if (!save) {
            const hash = await coverHash(image);
            if (!canUpload()) return;
            // A collaborator may have changed the cover between two identical openings.
            if (hash === lastHash && revision !== lastRevision) {
              lastHash = (await getDocumentDetails(key, signal)).cover_hash ?? '';
              lastRevision = revision;
            }
            if (!canUpload() || hash === lastHash) return;
          }
          const result = await updateDocumentCover(key, revision, image, signal);
          if (signal.aborted) return;
          lastHash = result.cover_hash;
          lastRevision = revision;
          doc.cover_hash = lastHash;
          return image ? 'saved' : 'empty';
        } catch (error) {
          if (save && !signal.aborted) throw error;
          // Background generation will retry on the next tick.
        } finally {
          if (!signal.aborted) generating.value = false;
        }
      }
      generateNow = refresh;
      const timer = window.setInterval(refresh, COVER_INTERVAL);
      onCleanup(() => {
        window.clearInterval(timer);
        controller.abort();
        generateNow = undefined;
        generating.value = false;
      });
      if (!lastHash) void nextTick(refresh);
    },
    { immediate: true, flush: 'sync' }
  );
  return { generating, generateNow: (save: () => Promise<void>) => generateNow?.(save) };
}
