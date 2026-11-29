import type { Node as ProseNode } from '@milkdown/kit/prose/model';
import { Plugin, PluginKey, TextSelection, type EditorState } from '@milkdown/kit/prose/state';
import { Decoration, DecorationSet, type EditorView } from '@milkdown/kit/prose/view';
import { $prose } from '@milkdown/kit/utils';
import {
  absolutePositionToRelativePosition,
  relativePositionToAbsolutePosition,
  ySyncPluginKey,
  type ProsemirrorBinding,
} from 'y-prosemirror';
import { decodeRelativePosition, encodeRelativePosition } from 'yjs';
import type { CommentAnchor, CommentThread } from '@/service/api/comment-api';

const highlights = new PluginKey<DecorationSet>('voex-comment-highlights');
const bindingOf = (state: EditorState) =>
  ySyncPluginKey.getState(state)?.binding as ProsemirrorBinding | undefined;

export function captureComment(view: EditorView, epoch?: number): CommentAnchor {
  const selection = view.state.selection;
  if (
    !(selection instanceof TextSelection) ||
    !selection.$from.sameParent(selection.$to) ||
    !selection.$from.parent.isTextblock
  )
    throw new Error('请在同一段落内选择要评论的文字。');
  const start = selection.empty ? selection.$from.start() : selection.from;
  const end = selection.empty ? selection.$from.end() : selection.to;
  const quote = view.state.doc.textBetween(start, end, '\n', '\uFFFC');
  if (!quote.trim()) throw new Error('请先选择要评论的文字，或将光标放在一个有文字的段落内。');
  if (Array.from(quote).length > 500) throw new Error('请选择不超过 500 字的原文。');
  const binding = bindingOf(view.state);
  if (epoch !== undefined && !binding) throw new Error('协同锚点尚未就绪，请稍后再试。');
  const encode = (pos: number) => {
    if (!binding) return '';
    const relative = absolutePositionToRelativePosition(pos, binding.type, binding.mapping);
    return btoa(String.fromCharCode(...encodeRelativePosition(relative)));
  };
  return { start, end, quote, from: encode(start), to: encode(end), epoch };
}

function legacyRange(doc: ProseNode, anchor: CommentAnchor) {
  const { start, end, quote } = anchor;
  if (!quote) return null;
  if (
    Number.isInteger(start) &&
    Number.isInteger(end) &&
    start >= 0 &&
    end > start &&
    end <= doc.content.size &&
    doc.textBetween(start, end, '\n', '\uFFFC') === quote
  )
    return { from: start, to: end };
  let found: { from: number; to: number } | null = null;
  let count = 0;
  doc.descendants((node, pos) => {
    if (count > 1) return false;
    if (!node.isTextblock) return true;
    // Atom offsets may differ from their string representation. Quote fallback
    // is only valid in ordinary text and only when there is one occurrence.
    let textOnly = true;
    node.forEach((child) => {
      if (!child.isText) textOnly = false;
    });
    if (!textOnly) return false;
    const content = node.textContent;
    const index = content.indexOf(quote);
    if (index >= 0) {
      count += content.indexOf(quote, index + 1) >= 0 ? 2 : 1;
      found = { from: pos + 1 + index, to: pos + 1 + index + quote.length };
    }
    return false;
  });
  return count === 1 ? found : null;
}

function locate(
  state: EditorState,
  anchor: CommentAnchor,
  epoch?: number
): { from: number; to: number } | null {
  if (!anchor.from && !anchor.to) return legacyRange(state.doc, anchor);
  const binding = bindingOf(state);
  if (!binding || (anchor.epoch !== undefined && anchor.epoch !== epoch)) return null;
  try {
    const decode = (value: string) =>
      relativePositionToAbsolutePosition(
        binding.doc,
        binding.type,
        decodeRelativePosition(Uint8Array.from(atob(value), (byte) => byte.charCodeAt(0))),
        binding.mapping
      );
    const from = decode(anchor.from);
    const to = decode(anchor.to);
    return from !== null && to !== null && from >= 0 && from < to && to <= state.doc.content.size
      ? { from, to }
      : null;
  } catch {
    return null;
  }
}

export function commentHighlightPlugin(open: (id: string) => void) {
  return $prose(
    () =>
      new Plugin<DecorationSet>({
        key: highlights,
        state: {
          init: () => DecorationSet.empty,
          apply(tr, previous) {
            return tr.getMeta(highlights) ?? previous.map(tr.mapping, tr.doc);
          },
        },
        props: {
          decorations: (state) => highlights.getState(state),
          handleClick(view, _pos, event) {
            if (!(event.target instanceof Element) || !view.state.selection.empty) return false;
            const id =
              event.target.closest<HTMLElement>('[data-comment-thread]')?.dataset.commentThread;
            if (id) open(id);
            return false;
          },
        },
      })
  );
}

export function updateCommentHighlights(
  view: EditorView,
  threads: CommentThread[],
  active: string,
  epoch?: number
) {
  const decorations: Decoration[] = [];
  for (const thread of threads) {
    if (thread.resolved && thread.id !== active) continue;
    const range = locate(view.state, thread.anchor, epoch);
    if (range)
      decorations.push(
        Decoration.inline(range.from, range.to, {
          class:
            thread.id === active ? 'milkdown-comment milkdown-comment--active' : 'milkdown-comment',
          'data-comment-thread': thread.id,
        })
      );
  }
  view.dispatch(
    view.state.tr
      .setMeta(highlights, DecorationSet.create(view.state.doc, decorations))
      .setMeta('addToHistory', false)
  );
}

export function revealComment(view: EditorView, thread: CommentThread, epoch?: number) {
  const range = locate(view.state, thread.anchor, epoch);
  if (!range) return false;
  const dom = view.domAtPos(range.from).node;
  const element = dom instanceof Element ? dom : dom.parentElement;
  element?.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
  return true;
}
