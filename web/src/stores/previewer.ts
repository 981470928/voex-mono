import { computed } from 'vue';
import { defineStore } from 'pinia';
import type { FileInfo } from '@/service/api/document-api';
import { downloadFile } from '@/service/api/upload-api';
import { ModalType, useModalStore } from '@/stores/modal';
import { isMobile } from '@/utils/platform';

export function canPreviewAttachment(mime: string, name = '') {
  if (!isMobile) return true;
  const type = mime.split(';', 1)[0]?.trim().toLowerCase();
  if (type && type !== 'application/octet-stream') return type.startsWith('image/');
  return /\.(?:apng|avif|bmp|gif|heic|heif|ico|jfif|jpe?g|jxl|png|svgz?|tiff?|webp)$/i.test(name);
}

export const usePreviewerStore = defineStore('previewer', () => {
  const modal = useModalStore();
  const type = ModalType.FILE_VIEWER_DIALOG;
  const visible = computed(() => modal.showModalList.includes(type));
  const file = computed(() => modal.modalData[type]?.props.file);

  function showFile(value: File) {
    if (!canPreviewAttachment(value.type, value.name)) return;
    const data = { props: { file: value } };
    const previous = modal.modalData[type];
    if (previous && modal.updateModal(type, data, previous)) return;
    modal.showModal(type, data);
  }

  async function open(fileKey: string, fileData: FileInfo) {
    if (!canPreviewAttachment(fileData.mime, fileData.name)) return;
    const blob = await downloadFile(fileKey, fileData.hash);
    if (blob) showFile(new File([blob], fileData.name, { type: fileData.mime || blob.type }));
  }

  function close() {
    modal.hideModal(type);
  }

  return { visible, file, open, showFile, close };
});
