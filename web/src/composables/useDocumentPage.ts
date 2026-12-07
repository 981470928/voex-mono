import { ref, computed, watch, onBeforeUnmount } from 'vue';
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute, useRouter } from 'vue-router';
import { storeToRefs } from 'pinia';
import { isAxiosError } from 'axios';
import MilkdownEditor from '@/views/edit/milkdown/MilkdownEditor.vue';
import { listFiles, deleteAttachment, downloadFile } from '@/service/api/upload-api';
import {
  getDocument,
  updateDocument,
  deleteDocument,
  type DocumentInfo,
  type DocumentSummary,
  type FileInfo,
} from '@/service/api/document-api';
import { getProjectTree, type ProjectTree } from '@/service/api/workspace-api';
import { FILE_ACCEPT, originalGetImportFiles } from '@/utils/dom';
import { getFileExtension } from '@/utils/file';
import { isElectron } from '@/utils/platform';
import { desktopLocation, formatTime } from '@/utils/workspace';
import { errorMessage } from '@/utils/error';
import { useUploadStore } from '@/stores/upload';
import { useDownloadStore } from '@/stores/download';
import { usePreviewerStore } from '@/stores/previewer';
import { useModalStore, ModalType } from '@/stores/modal';
import { useNotificationStore } from '@/stores/notification';
import { usePermissionStore } from '@/stores/permission';
import { useTeamStore } from '@/stores/team';
import { MessageType } from '@/constant/status';
import { useConfirm } from './useConfirm';
import { useCreateDocument } from './useCreateDocument';
import { useDocumentCollaboration } from './useDocumentCollaboration';
import { applyAIReview } from '@/service/api/ai-api';
import type { DocumentSnapshot, ReviewSnapshot } from '@/agent/types';

export function useDocumentPage() {
  const route = useRoute();
  const router = useRouter();
  const activeDoc = ref<DocumentInfo | null>(null);
  const projectTree = ref<ProjectTree | null>(null);
  const attachments = ref<FileInfo[]>([]);
  const loading = ref(true);
  const loadError = ref('');
  const busy = ref(false);
  const aiBusy = ref(false);
  const isDragging = ref(false);
  const editorRef = ref<InstanceType<typeof MilkdownEditor> | null>(null);
  const editorReady = ref(false);
  const currentContent = ref('');
  const modal = useModalStore();
  const notification = useNotificationStore();
  const permission = usePermissionStore();
  const teams = useTeamStore();
  const previewer = usePreviewerStore();
  const uploadStore = useUploadStore();
  const downloadStore = useDownloadStore();
  const { uploadingFiles } = storeToRefs(uploadStore);
  const { confirm } = useConfirm();
  const { creating, openCreateDocument } = useCreateDocument();
  const activeDocKey = computed(() => activeDoc.value?.file_key ?? '');
  const editorContent = computed(() => activeDoc.value?.file_content ?? '');
  let pendingAIReplacement = false;
  const collaboration = useDocumentCollaboration({
    onPersisted: (receipt) => {
      if (activeDoc.value) activeDoc.value.revision = receipt.revision;
    },
    onPermissions: (permissions) => {
      if (activeDoc.value) activeDoc.value.permissions = permissions;
    },
    onReplaced: () => {
      if (aiBusy.value) pendingAIReplacement = true;
      else void loadDocument();
    },
    onAttachmentsChanged: () => void loadAttachments(),
    onMetadataChanged: () => void refreshMetadata(),
  });
  const canWrite = computed(
    () =>
      permission.document(activeDoc.value, projectTree.value?.project).write &&
      collaboration.editable.value
  );
  const canShare = computed(
    () => permission.document(activeDoc.value, projectTree.value?.project).share
  );
  // 正文只由协同会话管理，界面保持静默，持久化状态仍用于离开保护和失败恢复。
  const dirty = collaboration.dirty;
  const saving = collaboration.saving;
  const saveError = computed(() => (activeDoc.value ? collaboration.error.value : ''));
  const saveConflict = computed(() => collaboration.state.value === 'blocked');
  let controller: AbortController | undefined;
  let generation = 0;
  let attachmentGeneration = 0;
  let navigationCheck: Promise<boolean> | undefined;
  let disposed = false;

  function handleEditorReady(markdown: string) {
    currentContent.value = markdown;
    editorReady.value = true;
  }

  function handleEditorChange(markdown: string) {
    currentContent.value = markdown;
  }

  function hasUnsavedChanges() {
    return collaboration.dirty.value;
  }

  async function mayLeave() {
    if (saving.value || aiBusy.value) return false;
    if (!hasUnsavedChanges()) return true;
    if (!navigationCheck) {
      navigationCheck = confirm({
        type: MessageType.WARNING,
        title: '尚有未保存的修改',
        content: `「${activeDoc.value?.file_name}」的修改尚未保存。离开后将丢失这些修改。`,
        confirmText: '放弃修改并离开',
        cancelText: '继续编辑',
      });
    }
    try {
      return await navigationCheck;
    } finally {
      navigationCheck = undefined;
    }
  }

  onBeforeRouteLeave((to, from) =>
    isElectron && to.params.file_key !== from.params.file_key ? true : mayLeave()
  );
  onBeforeRouteUpdate((to, from) =>
    to.params.file_key !== from.params.file_key ? mayLeave() : true
  );

  function beforeUnload(event: BeforeUnloadEvent) {
    if (!hasUnsavedChanges() && !saving.value && !aiBusy.value) return;
    event.preventDefault();
    event.returnValue = '';
  }
  window.addEventListener('beforeunload', beforeUnload);

  async function loadDocument() {
    pendingAIReplacement = false;
    collaboration.close();
    controller?.abort();
    controller = new AbortController();
    const signal = controller.signal;
    const current = ++generation;
    attachmentGeneration++;
    loading.value = true;
    loadError.value = '';
    activeDoc.value = null;
    projectTree.value = null;
    attachments.value = [];
    editorReady.value = false;
    try {
      const key = String(route.params.file_key ?? '');
      const doc = await getDocument(key, signal);
      const tree = await getProjectTree(doc.project_key, signal).catch((cause: unknown) => {
        // A direct file grant does not grant access to its project's directory.
        // 对文件的直接授权不授予其所属项目目录的访问权限。
        if (isAxiosError(cause) && cause.response?.status === 403) return null;
        throw cause;
      });
      if (signal.aborted || current !== generation) return;
      await collaboration.open(
        { fileKey: key, access: 'workspace', contentMode: doc.content_mode },
        signal
      );
      if (signal.aborted || current !== generation) return;
      if (collaboration.permissions.value) doc.permissions = collaboration.permissions.value;
      activeDoc.value = doc;
      projectTree.value = tree;
      await loadAttachments();
    } catch (cause) {
      if (signal.aborted || current !== generation) return;
      loadError.value = errorMessage(cause, '文件加载失败');
    } finally {
      if (current === generation) loading.value = false;
    }
  }

  async function refreshMetadata() {
    const key = activeDocKey.value;
    const current = generation;
    if (!key) return;
    try {
      const latest = await getDocument(key);
      if (current !== generation || activeDoc.value?.file_key !== key) return;
      activeDoc.value.file_name = latest.file_name;
      activeDoc.value.permissions = latest.permissions;
      activeDoc.value.updated_at = latest.updated_at;
      activeDoc.value.revision = Math.max(activeDoc.value.revision, latest.revision);
    } catch (cause) {
      if (current === generation)
        notification.show(errorMessage(cause, '文件信息刷新失败'), 'error');
    }
  }

  async function refreshTree() {
    if (!projectTree.value) return;
    const key = activeDoc.value?.project_key;
    if (!key) return;
    const current = generation;
    const next = await getProjectTree(key);
    if (current === generation) projectTree.value = next;
  }

  async function ensureSaved() {
    const key = activeDocKey.value;
    const current = generation;
    if (!key || !editorReady.value) throw new Error('请等待文档加载完成');
    await collaboration.flush();
    const latest = await getDocument(key);
    if (current !== generation || key !== activeDocKey.value) throw new Error('文档已切换');
    if (activeDoc.value) Object.assign(activeDoc.value, latest);
    if (collaboration.dirty.value) throw new Error('还有新的修改等待保存，请稍后重试');
  }

  async function prepareAIDocument(): Promise<DocumentSnapshot> {
    await ensureSaved();
    if (
      !activeDoc.value ||
      !editorReady.value ||
      loading.value ||
      saving.value ||
      busy.value ||
      aiBusy.value
    )
      throw new Error('请等待文档加载或保存完成');
    if (saveError.value || hasUnsavedChanges())
      throw new Error('请先等待当前编辑保存完成，再发送 AI 指令');
    const doc = activeDoc.value;
    // Capturing context is read-only, including when Milkdown normalizes stored Markdown.
    // 捕获上下文为只读操作，即使 Milkdown 会规范化已存储的 Markdown。
    // Only the explicit apply action may persist an AI draft.
    // 只有显式的应用操作才可持久化 AI 草稿。
    return {
      file_key: doc.file_key,
      file_name: doc.file_name,
      project_key: doc.project_key,
      folder_key: doc.folder_key,
      content: doc.file_content ?? '',
      revision: doc.revision,
      writable: canWrite.value,
    };
  }

  async function applyDocumentReview(review: ReviewSnapshot): Promise<boolean> {
    await ensureSaved();
    if (
      !activeDoc.value ||
      !editorReady.value ||
      !canWrite.value ||
      saving.value ||
      busy.value ||
      aiBusy.value
    )
      throw new Error('当前文档不可应用修改，请等待保存完成');
    if (hasUnsavedChanges() || saveError.value)
      throw new Error('当前正文还有未保存的修改，请先完成保存后再审阅');
    const key = activeDocKey.value;
    const current = generation;
    const change = review.changes.find((item) => item.kind === 'update' && item.file_key === key);
    const changed =
      change &&
      (activeDoc.value.revision !== change.revision ||
        activeDoc.value.file_name !== change.before_name ||
        (activeDoc.value.file_content ?? '') !== change.before_content);

    function checkTarget() {
      const doc = activeDoc.value;
      if (disposed || current !== generation || !doc || activeDocKey.value !== key)
        throw new Error('文档已切换，请重新打开审阅');
      for (const item of review.changes) {
        if (item.project_key !== doc.project_key || item.folder_key !== doc.folder_key)
          throw new Error('请回到生成该建议的文件夹后再应用');
        if (item.kind === 'update' && item.file_key !== key)
          throw new Error('请回到生成该建议的文档后再应用');
        editorRef.value!.normalizeMarkdown(item.after_content);
      }
    }

    async function confirmForceApply() {
      checkTarget();
      const accepted = await confirm({
        type: MessageType.WARNING,
        title: '文档已发生变化',
        content:
          '强制应用将使用这份 AI 建议中的文件名和正文覆盖当前文档，生成建议后的修改可能丢失。是否继续？',
        confirmText: '强制应用',
        cancelText: '取消',
      });
      if (!accepted) return false;
      checkTarget();
      await ensureSaved();
      checkTarget();
      if (!editorReady.value || !canWrite.value || saving.value || busy.value)
        throw new Error('当前文档不可应用修改，请等待保存完成');
      if (hasUnsavedChanges() || saveError.value)
        throw new Error('当前正文还有未保存的修改，请先完成保存后再审阅');
      return true;
    }

    checkTarget();
    aiBusy.value = true;
    try {
      let force = false;
      if (changed) {
        force = await confirmForceApply();
        if (!force) return false;
      }
      try {
        await applyAIReview(review, force);
      } catch (cause) {
        // 只对明确的旧快照冲突提供覆盖确认，权限、网络和协同状态错误保留原处理。
        if (
          force ||
          !isAxiosError<{ code?: string }>(cause) ||
          cause.response?.status !== 409 ||
          cause.response.data?.code !== 'ai_review_conflict'
        )
          throw cause;
        if (!(await confirmForceApply())) return false;
        await applyAIReview(review, true);
      }
      review.status = 'applied';
      if (disposed || current !== generation || activeDocKey.value !== key) return true;
      if (!review.changes.length) {
        notification.show('审阅已完成，文档保持原样', 'success');
        return true;
      }
      // 后端已原子提交候选状态并切换 epoch，重新连接新的 Y.Doc。
      await loadDocument();
      notification.show('AI 修改已应用', 'success');
      teams.invalidateProjects();
      // Refresh failure must not mislabel an already committed review as failed.
      // 刷新失败不得将已提交的审阅误标为失败。
      try {
        await refreshTree();
      } catch {
        notification.show('AI 修改已应用，目录刷新失败，请稍后刷新', 'error');
      }
      return true;
    } finally {
      aiBusy.value = false;
      // 等待确认时外部也可能替换文档，取消或失败后仍需处理已收到的重载通知。
      if (pendingAIReplacement && !disposed && !hasUnsavedChanges()) void loadDocument();
    }
  }

  function retrySave() {
    void collaboration.flush().catch((cause: unknown) => {
      notification.show(errorMessage(cause, '尚未确认保存，请稍后重试'), 'error');
    });
  }

  async function reloadAfterSaveError() {
    if (saving.value) return;
    if (hasUnsavedChanges()) {
      const accepted = await confirm({
        type: MessageType.WARNING,
        title: '重新加载文件',
        content: '重新加载会丢弃本页尚未保存的修改。请先复制需要保留的内容。',
        confirmText: '丢弃修改并重新加载',
        cancelText: '保留修改',
      });
      if (!accepted) return;
    }
    await loadDocument();
  }

  function handleCreateDoc() {
    if (!permission.folder(projectTree.value?.project).write || !activeDoc.value) return;
    openCreateDocument({
      project_key: activeDoc.value.project_key,
      folder_key: activeDoc.value.folder_key,
    });
  }

  function handleRenameDoc(doc: DocumentSummary) {
    if (!permission.document(doc, projectTree.value?.project).rename || busy.value) return;
    modal.showModal(ModalType.INPUT_DIALOG, {
      title: '重命名文件',
      tips: '文件名称',
      defaultValue: doc.file_name,
      okText: '保存',
      onOK: async (name) => {
        await updateDocument(doc.file_key, { file_name: name });
        if (activeDoc.value?.file_key === doc.file_key) activeDoc.value.file_name = name;
        notification.show('名称已更新', 'success');
        await refreshTree();
      },
    });
  }

  async function handleDeleteDoc(doc: DocumentSummary) {
    if (!permission.document(doc, projectTree.value?.project).remove || busy.value || saving.value)
      return;
    busy.value = true;
    const current = generation;
    const location = route.fullPath;
    try {
      const accepted = await confirm({
        type: MessageType.WARNING,
        title: '将文件移入回收站',
        content: `将「${doc.file_name}」移入回收站？已保存的正文和附件关联会保留，可在 30 天保留期限内恢复。${activeDocKey.value === doc.file_key && hasUnsavedChanges() ? '本页尚未保存的修改会丢失。' : ''}`,
        confirmText: '移入回收站',
      });
      if (!accepted || disposed || current !== generation || route.fullPath !== location) return;
      const result = await deleteDocument(doc.file_key);
      if (!result.success) throw new Error('移入回收站失败，请刷新后重试');
      teams.invalidateProjects();
      if (disposed || current !== generation) return;
      notification.show('文件已移入回收站', 'success');
      if (activeDocKey.value === doc.file_key) {
        collaboration.close();
        const destination = desktopLocation(
          doc.project_key,
          doc.folder_key,
          projectTree.value?.project.team_key
        );
        editorReady.value = false;
        activeDoc.value = null;
        attachments.value = [];
        generation++;
        attachmentGeneration++;
        if (window.voexTabs) window.voexTabs.closeDocument();
        else if (isElectron) window.close();
        else await router.push(destination);
      } else await refreshTree();
    } catch (cause) {
      notification.show(errorMessage(cause), 'error', 0);
    } finally {
      busy.value = false;
    }
  }

  async function loadAttachments() {
    const key = activeDocKey.value;
    const current = ++attachmentGeneration;
    if (!key) return;
    try {
      const files = await listFiles(key);
      if (key === activeDocKey.value && current === attachmentGeneration) attachments.value = files;
    } catch (cause) {
      if (key === activeDocKey.value && current === attachmentGeneration)
        notification.show(errorMessage(cause, '附件加载失败'), 'error', 0);
    }
  }

  function handleDownload(file: FileInfo) {
    const key = activeDocKey.value;
    if (!key) return;
    downloadStore.enqueue(file, { kind: 'document', fileKey: key });
  }

  async function handlePreview(file: FileInfo) {
    if (!activeDocKey.value) return;
    try {
      await previewer.open(activeDocKey.value, file);
    } catch (cause) {
      notification.show(errorMessage(cause), 'error', 0);
    }
  }

  async function handleDeleteAttachment(file: FileInfo) {
    const key = activeDocKey.value;
    if (!key || !canWrite.value || busy.value) return;
    busy.value = true;
    try {
      const accepted = await confirm({
        type: MessageType.ERROR,
        title: '删除附件',
        content: `删除附件「${file.name}」？此操作无法撤销。`,
        confirmText: '删除',
      });
      if (!accepted) return;
      await deleteAttachment(key, file.hash);
      if (activeDocKey.value === key) await loadAttachments();
    } catch (cause) {
      notification.show(errorMessage(cause), 'error', 0);
    } finally {
      busy.value = false;
    }
  }

  async function uploadAttachments(files: FileList | File[]): Promise<FileInfo[]> {
    const key = activeDocKey.value;
    if (!key || !canWrite.value) return [];
    const uploaded = await uploadStore.uploadFiles(files, key);
    if (key !== activeDocKey.value) return [];
    await loadAttachments();
    if (key !== activeDocKey.value) return [];
    return uploaded.map(
      (file) => attachments.value.find((attachment) => attachment.hash === file.hash) ?? file
    );
  }

  async function triggerFileUpload(accept: string = FILE_ACCEPT.ALL): Promise<FileInfo[]> {
    const key = activeDocKey.value;
    if (!key || !canWrite.value) return [];
    const files = await originalGetImportFiles(accept);
    if (!files.length || key !== activeDocKey.value) return [];
    if (accept === FILE_ACCEPT.IMAGE) {
      const extensions = FILE_ACCEPT.IMAGE.split(',');
      const mimeTypes = ['image/webp', 'image/jpeg', 'image/png', 'image/gif'];
      if (
        files.some(
          (file) =>
            !extensions.includes(getFileExtension(file.name)) || !mimeTypes.includes(file.type)
        )
      )
        throw new Error('插入图片仅支持 webp、jpg、jpeg、png、gif 格式');
    }
    return uploadAttachments(files);
  }

  function loadImage(
    hash: string,
    signal: AbortSignal,
    documentKey = activeDocKey.value
  ): Promise<Blob> {
    return downloadFile(documentKey, hash, { signal });
  }

  async function handleDrop(event: DragEvent) {
    isDragging.value = false;
    if (event.dataTransfer?.files) await uploadAttachments(event.dataTransfer.files);
  }

  watch(() => route.params.file_key, loadDocument, { immediate: true });
  watch(
    [activeDoc, loadError, loading],
    () => {
      document.title = `${loading.value ? '正在加载文件' : loadError.value ? '文件不可用' : (activeDoc.value?.file_name ?? '文件')} · Voex`;
    },
    { deep: true, immediate: true }
  );
  onBeforeUnmount(() => {
    disposed = true;
    controller?.abort();
    generation++;
    attachmentGeneration++;
    window.removeEventListener('beforeunload', beforeUnload);
  });

  return {
    projectTree,
    activeDoc,
    activeDocKey,
    editorContent,
    attachments,
    uploadingFiles,
    loading,
    loadError,
    creating,
    saving,
    saveError,
    saveConflict,
    collaborationBinding: collaboration.binding,
    collaborationManaged: collaboration.managed,
    collaborationConnected: computed(
      () =>
        collaboration.state.value === 'ready' &&
        collaboration.synchronized.value &&
        !collaboration.error.value
    ),
    collaborationStatus: collaboration.status,
    collaborationUsers: collaboration.users,
    ensureSaved,
    busy,
    aiBusy,
    prepareAIDocument,
    applyDocumentReview,
    dirty,
    canWrite,
    canShare,
    currentContent,
    retrySave,
    reloadAfterSaveError,
    editorReady,
    isDragging,
    editorRef,
    handleCreateDoc,
    handleDeleteDoc,
    handleRenameDoc,
    handleEditorReady,
    handleEditorChange,
    handleDownload,
    handlePreview,
    handleDeleteAttachment,
    triggerFileUpload,
    importImages: uploadAttachments,
    loadImage,
    handleDrop,
    loadAttachments,
    loadDocument,
    formatTime,
  };
}
