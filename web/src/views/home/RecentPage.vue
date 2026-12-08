<template>
  <section class="recent-page" :class="{ 'recent-page--mobile': isMobile }" aria-label="最近文件">
    <header v-if="!isMobile" class="recent-page__header">
      <h1 class="recent-page__title">最近文件</h1>
    </header>
    <FileList
      ref="fileList"
      :entries="entries"
      :total="total"
      :loading="loading"
      :busy="!!busy"
      :error="loadError"
      :menu="entryMenu"
      label="最近查看的文件及当前访问权限"
      loading-label="正在加载最近文件…"
      refresh-label="刷新最近文件"
      error-title="最近文件加载失败"
      empty-title="还没有最近查看的文件"
      :empty-description="
        isMobile
          ? '在「项目」中打开一篇文档，就能在这里继续阅读。'
          : '从侧边栏选择项目并打开文件，或访问分享链接，查看记录会显示在这里。'
      "
      empty-icon="clock-outline"
      time-label="最近查看"
      type-label="访问权限"
      @refresh="load"
      @action="selectEntryMenu"
    >
      <template #navigation>
        <h1 v-if="isMobile" class="recent-page__mobile-title">最近打开</h1>
        <p v-else class="recent-page__description">
          最多保留最近 {{ limit }} 条查看记录，包含项目文件和分享文件。
        </p>
      </template>
      <template #mobile-feature="{ entry, remaining }">
        <RouterLink
          v-if="entry.location"
          class="recent-page__resume"
          :to="entry.location"
          :aria-label="`继续阅读 ${entry.name}`"
        >
          <span class="recent-page__resume-info">
            <span class="recent-page__resume-action"
              ><SvgIcon name="book-open" :size="16" aria-hidden="true" />继续阅读</span
            >
            <strong class="recent-page__resume-title">{{ entry.name }}</strong>
            <span class="recent-page__resume-meta">
              <span>{{ entry.typeLabel }}</span>
              <template v-if="entry.updated_at">
                <span aria-hidden="true">·</span>
                <time :datetime="entry.updated_at">{{
                  formatMobileFileTime(entry.updated_at)
                }}</time>
              </template>
            </span>
          </span>
          <span class="recent-page__book" aria-hidden="true">
            <span class="recent-page__book-cover">
              <DocumentCover v-if="entry.coverHash" :file-key="entry.key" :hash="entry.coverHash">
                <SvgIcon name="page" :size="28" />
              </DocumentCover>
              <SvgIcon v-else name="page" :size="28" />
            </span>
          </span>
        </RouterLink>
        <div v-if="remaining" class="recent-page__history">
          <h2>浏览记录</h2>
          <span>{{ remaining }} 篇</span>
        </div>
      </template>
    </FileList>
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import FileList from '@/components/files/FileList.vue';
import DocumentCover from '@/components/files/DocumentCover.vue';
import SvgIcon from '@/components/SvgIcon.vue';
import type { FileListEntry } from '@/components/files/types';
import {
  queryRecentFiles,
  removeRecentFile,
  getRecentFileDetails,
  type RecentFile,
} from '@/service/api/recent-api';
import type { FileDetails } from '@/service/api/document-api';
import type { ContextMenuItem } from '@/plugins/context-menu';
import { useConfirm } from '@/composables/useConfirm';
import { useDialog } from '@/composables/useDialog';
import { ModalType } from '@/stores/modal';
import { useNotificationStore } from '@/stores/notification';
import { usePermissionStore } from '@/stores/permission';
import { useTeamStore } from '@/stores/team';
import { authUser } from '@/service/auth-session';
import { desktopLocation, formatMobileFileTime } from '@/utils/workspace';
import { isMobile } from '@/utils/platform';
import { errorMessage } from '@/utils/error';
import { MessageType } from '@/constant/status';

interface RecentEntry extends FileListEntry {
  file: RecentFile;
}
const route = useRoute();
const router = useRouter();
const { confirm } = useConfirm();
const notification = useNotificationStore();
const permission = usePermissionStore();
const teams = useTeamStore();
const items = ref<RecentFile[]>([]);
const total = ref(0);
const limit = 40;
const loading = ref(true);
const loadError = ref('');
const busy = ref('');
const fileList = ref<{ focusEntry: (key?: string) => void }>();
const shareOpen = ref(false);
const shareFile = ref({ key: '', name: '' });
useDialog(ModalType.SHARE_DIALOG, {
  visible: () => shareOpen.value,
  props: () => ({ fileKey: shareFile.value.key, fileName: shareFile.value.name }),
  onClose: () => {
    shareOpen.value = false;
  },
});
const detailsOpen = ref(false);
const detailsFile = ref({ key: '', name: '' });
useDialog(ModalType.FILE_DETAILS_DIALOG, {
  visible: () => detailsOpen.value,
  props: () => ({
    fileKey: detailsFile.value.key,
    fileName: detailsFile.value.name,
    source: 'recent',
    onResolved: applyDetails,
  }),
  onClose: () => {
    detailsOpen.value = false;
  },
});
let controller: AbortController | undefined;
let directoryController: AbortController | undefined;
let disposed = false;

const entries = computed<RecentEntry[]>(() =>
  items.value.map((file) => {
    const access = permission.recent(file);
    const source = access.directory ? file.path?.project_name || '项目文件' : '分享文件';
    const permissionLabel = access.write ? '可编辑' : '只读';
    return {
      key: file.file_key,
      coverHash: access.read ? file.cover_hash : undefined,
      kind: 'document',
      name: file.file_name,
      typeLabel: access.read ? (isMobile ? source : permissionLabel) : '不可访问',
      description: !access.read
        ? '权限已变更或分享已撤销'
        : isMobile
          ? undefined
          : access.directory
            ? '项目文件'
            : '分享文件',
      updated_at: file.viewed_at,
      location: access.read
        ? { name: access.directory ? 'edit' : 'recent-file', params: { file_key: file.file_key } }
        : undefined,
      file,
    };
  })
);

function entryMenu(entry: RecentEntry): ContextMenuItem[] {
  const access = permission.recent(entry.file);
  return [
    {
      value: 'open',
      label: '打开',
      icon: 'page',
      disabled: !access.read,
      description: !access.read ? '没有访问权限或分享已撤销' : undefined,
    },
    ...(access.write ? [{ value: 'share', label: '分享', icon: 'share' }] : []),
    ...(access.directory
      ? [{ value: 'directory', label: '跳转文件目录', icon: 'folder-open' }]
      : []),
    {
      value: 'details',
      label: '详细信息',
      icon: 'info',
      disabled: !access.details,
      description: !access.details ? '没有访问权限或分享已撤销' : undefined,
    },
    { separator: true },
    {
      value: 'remove-record',
      label: '删除记录',
      icon: 'trash',
      danger: true,
      disabled: !access.removeRecord,
    },
  ];
}

function selectEntryMenu(value: string, selected: RecentEntry) {
  const entry = entries.value.find((item) => item.key === selected.key);
  if (!entry || loading.value || busy.value) return;
  const access = permission.recent(entry.file);
  if (value === 'open' && access.read && entry.location) void router.push(entry.location);
  else if (value === 'share' && access.write) {
    shareFile.value = { key: entry.key, name: entry.name };
    shareOpen.value = true;
  } else if (value === 'remove-record' && access.removeRecord) void remove(entry.file);
  else if (value === 'directory' && access.directory) void openDirectory(entry.file);
  else if (value === 'details' && access.details) {
    detailsFile.value = { key: entry.key, name: entry.name };
    detailsOpen.value = true;
  }
}

function applyDetails(details: FileDetails) {
  items.value = items.value.map((file) =>
    file.file_key === details.file_key
      ? {
          ...file,
          file_name: details.file_name,
          cover_hash: details.cover_hash,
          access: details.access,
          permissions: details.permissions,
          path: details.path,
        }
      : file
  );
}

async function openDirectory(file: RecentFile) {
  if (busy.value || !permission.recent(file).directory) return;
  busy.value = file.file_key;
  const from = route.fullPath;
  const request = new AbortController();
  directoryController?.abort();
  directoryController = request;
  try {
    const details = await getRecentFileDetails(file.file_key, request.signal);
    if (request.signal.aborted || disposed || route.fullPath !== from) return;
    applyDetails(details);
    if (!permission.recent(details).directory || !details.path) {
      notification.show('你已没有此文件所属项目的访问权限', 'info');
      return;
    }
    const path = details.path;
    await router.push(desktopLocation(path.project_key, path.folder_key, path.team_key));
  } catch (cause) {
    if (!request.signal.aborted && !disposed && route.fullPath === from) {
      notification.show(errorMessage(cause, '无法打开文件目录，请重试'), 'error');
      await load();
    }
  } finally {
    busy.value = '';
    await nextTick();
    if (!disposed && route.fullPath === from && document.activeElement === document.body)
      fileList.value?.focusEntry(file.file_key);
  }
}

async function load() {
  controller?.abort();
  const request = new AbortController();
  controller = request;
  loading.value = true;
  loadError.value = '';
  try {
    const result = await queryRecentFiles(limit, request.signal);
    if (request.signal.aborted || disposed) return;
    items.value = result.items;
    total.value = result.total;
  } catch (cause) {
    if (!request.signal.aborted && !disposed)
      loadError.value = errorMessage(cause, '最近文件加载失败，请重试');
  } finally {
    if (!request.signal.aborted && !disposed) loading.value = false;
  }
}

async function remove(item: RecentFile) {
  if (busy.value || loading.value || !permission.recent(item).removeRecord) return;
  busy.value = item.file_key;
  const location = route.fullPath;
  try {
    const accepted = await confirm({
      type: MessageType.WARNING,
      title: '删除最近查看记录',
      content:
        '从最近文件中删除「' +
        item.file_name +
        '」的查看记录？原文件和附件会保留，再次打开文件后会重新记录。',
      confirmText: '删除记录',
    });
    if (!accepted || disposed || route.fullPath !== location) return;
    const result = await removeRecentFile(item.file_key);
    if (!result.success) throw new Error('删除记录失败，请重试');
    if (disposed) return;
    items.value = items.value.filter((entry) => entry.file_key !== item.file_key);
    notification.show('最近查看记录已删除', 'success');
    await load();
  } catch (cause) {
    if (!disposed) notification.show(errorMessage(cause, '删除记录失败，请重试'), 'error');
  } finally {
    busy.value = '';
    await nextTick();
    if (!disposed && route.fullPath === location) fileList.value?.focusEntry(item.file_key);
  }
}

onMounted(load);
watch([() => teams.projectRevision, () => authUser.value?.id], load);
watch(
  () => route.fullPath,
  () => directoryController?.abort()
);
watch(
  [loading, loadError],
  () => {
    document.title =
      (loading.value ? '正在加载最近文件' : loadError.value ? '最近文件不可用' : '最近文件') +
      ' · Voex';
  },
  { immediate: true }
);
onBeforeUnmount(() => {
  disposed = true;
  controller?.abort();
  directoryController?.abort();
});
</script>

<style scoped lang="stylus">
.recent-page
  position relative
  z-index 1
  display flex
  flex-direction column
  width 100%
  height 100%
  min-width 0
  min-height 0
  overflow hidden
  color var(--color-text-secondary)
  &__header
    display flex
    align-items center
    flex-shrink 0
    min-height 44px
    padding 0 18px
    border-bottom 1px solid var(--color-border-translucent)
  &__title
    margin 0
    font-size 12px
    font-weight 600
  &__description
    margin 0
    padding 4px 10px
    color var(--color-text-tertiary)
    font-size 12px
    line-height 20px
    overflow-wrap anywhere

  &--mobile
    display block
    height auto
    overflow visible

    :deep(.file-list__toolbar)
      padding-top 6px
      padding-bottom 16px

  &__mobile-title
    margin 0
    color var(--color-text-primary)
    font-size 32px
    font-weight 700
    letter-spacing -.04em
    line-height 1.25

  &__resume
    display grid
    grid-template-columns minmax(0, 1fr) clamp(58px, 19vw, 84px)
    align-items center
    gap 16px
    min-height 130px
    padding 19px 23px 19px 18px
    overflow hidden
    border 1px solid unquote('color-mix(in srgb, var(--color-link-primary) 19%, var(--color-border-translucent))')
    border-radius 18px
    background unquote('linear-gradient(112deg, color-mix(in srgb, var(--color-link-primary) 9%, var(--color-bg-panel)), color-mix(in srgb, var(--color-accent) 22%, var(--color-bg-panel)))')
    color var(--color-text-primary)
    text-decoration none
    touch-action manipulation
    -webkit-touch-callout none
    &:active
      filter brightness(.94)
    &:focus-visible
      outline 2px solid var(--color-link-primary)
      outline-offset -2px

  &__resume-info
    display flex
    flex-direction column
    align-items flex-start
    min-width 0

  &__resume-action
    display inline-flex
    align-items center
    gap 7px
    color var(--color-link-primary)
    font-size 13px
    font-weight 600
    line-height 1.4

  &__resume-title
    display -webkit-box
    -webkit-box-orient vertical
    -webkit-line-clamp 2
    overflow hidden
    overflow-wrap anywhere
    margin 9px 0 7px
    font-size 22px
    font-weight 650
    letter-spacing -.035em
    line-height 1.3

  &__resume-meta
    display flex
    flex-wrap wrap
    gap 0 6px
    max-width 100%
    color var(--color-text-secondary)
    font-size 12px
    line-height 1.6
    > span:first-child
      max-width 100%
      overflow hidden
      text-overflow ellipsis
      white-space nowrap
    time
      white-space nowrap

  &__book
    position relative
    display block
    aspect-ratio .78
    width 100%
    isolation isolate
    &::before, &::after
      content ''
      position absolute
      inset 0
      border-radius 4px 7px 7px 4px
    &::before
      transform translate(6px, 3px) rotate(8deg)
      background unquote('color-mix(in srgb, var(--color-link-primary) 43%, var(--color-bg-panel))')
    &::after
      transform translate(2px, 2px) rotate(2deg)
      background unquote('color-mix(in srgb, var(--color-link-primary) 63%, var(--color-bg-panel))')

  &__book-cover
    position absolute
    inset 0
    z-index 1
    display grid
    place-items center
    overflow hidden
    border 1px solid unquote('color-mix(in srgb, var(--color-brand-text) 20%, transparent)')
    border-radius 4px 7px 7px 4px
    background var(--color-brand-bg)
    color var(--color-brand-text)
    box-shadow 0 4px 12px unquote('color-mix(in srgb, var(--color-black) 18%, transparent)')
    transform rotate(-6deg)
    &::after
      content ''
      position absolute
      inset 0 auto 0 5px
      width 1px
      background unquote('color-mix(in srgb, var(--color-brand-text) 28%, transparent)')

  &__history
    display flex
    align-items baseline
    justify-content space-between
    gap 10px
    margin 25px 0 6px
    h2
      margin 0
      color var(--color-text-primary)
      font-size 18px
      font-weight 650
      letter-spacing -.025em
      line-height 1.45
    span
      color var(--color-text-tertiary)
      font-size 13px
</style>
