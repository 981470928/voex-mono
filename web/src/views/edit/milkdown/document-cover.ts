import type { Node as ProseNode } from '@milkdown/kit/prose/model';
import type { EditorView } from '@milkdown/kit/prose/view';
import { fetchRemoteImage } from '@/service/api/upload-api';
import { editorMinimapIgnoreSelectors } from './editor-minimap';
import { imageAttachmentHash } from './image-import';

const coverWidth = 360;
const coverHeight = 480;
// Unreadable images become this transparent pixel so the cover is still
// produced; a later background tick can replace it once the image loads.
const blankImage = 'data:image/png;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const editorControls = [
  ...editorMinimapIgnoreSelectors,
  '.ProseMirror-yjs-cursor',
  '.cm-cursorLayer',
  '.cm-selectionLayer',
].join(',');

function hasContent(node: ProseNode): boolean {
  if (node.isText) return !!node.text?.trim();
  if (node.isLeaf) return node.type.name !== 'hardbreak';
  for (let i = 0; i < node.childCount; i++) {
    if (hasContent(node.child(i))) return true;
  }
  return false;
}

export async function renderDocumentCover(
  view: EditorView,
  documentKey: string,
  signal: AbortSignal
): Promise<Blob | null> {
  if (!hasContent(view.state.doc)) return null;
  const root = view.dom;
  const { domToCanvas } = await import('modern-screenshot');
  await root.ownerDocument.fonts.ready;
  signal.throwIfAborted();

  const bounds = root.getBoundingClientRect();
  if (!bounds.width || !root.isConnected) throw new Error('正文尚未显示，请稍后重试');
  const height = (bounds.width * coverHeight) / coverWidth;
  const bottom = bounds.top + height;
  const visibleBlocks = new Set<Node>();
  const excluded = new Set<Node>();
  let end = view.state.doc.content.size;
  for (let index = 0; index < root.childNodes.length; index++) {
    const child = root.childNodes[index]!;
    if (child instanceof Element && !child.getClientRects().length) continue;
    if (child instanceof Element && child.getBoundingClientRect().top >= bottom) {
      end = view.posAtDOM(root, index);
      break;
    }
    visibleBlocks.add(child);
  }
  // An attachment referenced from another document can have different read permissions.
  view.state.doc.nodesBetween(0, end, (node, pos) => {
    const src = node.attrs.src;
    if (
      typeof src !== 'string' ||
      !imageAttachmentHash(src) ||
      src.startsWith('/api/download/' + encodeURIComponent(documentKey) + '/')
    )
      return;
    const element = view.nodeDOM(pos);
    if (element instanceof Element) {
      if (element.matches('img')) excluded.add(element);
      else {
        const image = element.querySelector('img');
        if (image) excluded.add(image);
      }
    }
  });

  const background = getComputedStyle(root.closest('.milkdown-editor') ?? root).backgroundColor;
  const snapshot = await domToCanvas(root, {
    width: bounds.width,
    height,
    backgroundColor: background,
    style: { margin: '0', overflow: 'hidden' },
    filter: (node) => {
      signal.throwIfAborted();
      return (
        (node.parentNode !== root || visibleBlocks.has(node)) &&
        !excluded.has(node) &&
        !(node instanceof HTMLImageElement && (node.hidden || !node.getClientRects().length)) &&
        !(node instanceof Element && node.matches(editorControls))
      );
    },
    fetch: {
      requestInit: { signal },
      async placeholderImage(element) {
        // A displayed external image may still disallow a browser CORS read.
        // The editor already has a permission-checked image proxy for this case.
        try {
          signal.throwIfAborted();
          const src =
            element instanceof HTMLImageElement
              ? element.currentSrc || element.src
              : element?.href?.baseVal;
          const url = src ? new URL(src, root.baseURI) : undefined;
          if (!url || !['http:', 'https:'].includes(url.protocol) || url.origin === location.origin)
            return blankImage;
          const blob = await fetchRemoteImage(documentKey, url.href, signal);
          return await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(blob);
          });
        } catch (cause) {
          if (signal.aborted) throw cause;
          // A failed read keeps a blank spot so the rest of the cover is still
          // produced; a later tick can refresh it once the image is readable.
        }
        return blankImage;
      },
    },
  });
  signal.throwIfAborted();
  const canvas = document.createElement('canvas');
  canvas.width = coverWidth;
  canvas.height = coverHeight;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('无法生成文档封面');
  context.imageSmoothingQuality = 'high';
  context.drawImage(snapshot, 0, 0, coverWidth, coverHeight);
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('文档封面编码失败'))),
      'image/jpeg',
      0.84
    )
  );
}
