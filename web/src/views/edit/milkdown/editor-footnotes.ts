import { editorViewCtx } from '@milkdown/kit/core';
import type { Ctx } from '@milkdown/kit/ctx';
import type { Node as ProseNode } from '@milkdown/kit/prose/model';
import { Plugin, Selection, TextSelection } from '@milkdown/kit/prose/state';
import { Decoration, DecorationSet, type NodeViewConstructor } from '@milkdown/kit/prose/view';
import { $prose } from '@milkdown/kit/utils';
import { randomUUID } from '@/utils/id';
import { inCardText } from './card-list-model';

const reference = 'footnote_reference';
const definition = 'footnote_definition';

// Markdown identifiers are case-insensitive and collapse consecutive whitespace.
function identifier(node: ProseNode): string {
  return String(node.attrs.label).trim().replace(/\s+/gu, ' ').toLowerCase().toUpperCase();
}

interface Footnote {
  number?: number;
  referencePos?: number;
  definitionPos?: number;
}
function indexFootnotes(doc: ProseNode) {
  const notes = new Map<string, Footnote>();
  const positions: { node: ProseNode; pos: number; note: Footnote }[] = [];
  let number = 0;
  doc.descendants((node, pos) => {
    if (node.type.name !== reference && node.type.name !== definition) return;
    const key = identifier(node);
    const note = notes.get(key) ?? {};
    notes.set(key, note);
    if (node.type.name === reference) {
      note.number ??= ++number;
      note.referencePos ??= pos;
    } else {
      note.definitionPos ??= pos;
    }
    positions.push({ node, pos, note });
  });
  const decorations = positions.map(({ node, pos, note }) =>
    Decoration.node(pos, pos + node.nodeSize, {
      'data-footnote-number': String(note.number ?? node.attrs.label),
      'data-footnote-linked': String(
        note.referencePos !== undefined && note.definitionPos !== undefined
      ),
    })
  );
  return { notes, decorations: DecorationSet.create(doc, decorations) };
}

// All consumers of a given document snapshot share the same index, including selection-only updates.
const indices = new WeakMap<ProseNode, ReturnType<typeof indexFootnotes>>();
function footnotes(doc: ProseNode) {
  let index = indices.get(doc);
  if (!index) {
    index = indexFootnotes(doc);
    indices.set(doc, index);
  }
  return index;
}

export function canInsertFootnote(ctx: Ctx): boolean {
  const view = ctx.get(editorViewCtx);
  if (!view.editable || view.isDestroyed) return false;
  const { selection, schema } = view.state;
  if (!(selection instanceof TextSelection) || inCardText(selection)) return false;
  const { $to } = selection;
  for (let depth = $to.depth; depth > 0; depth--) {
    if ($to.node(depth).type.name === definition) return false;
  }
  const type = schema.nodes[reference];
  return !!type && $to.parent.canReplaceWith($to.index(), $to.index(), type);
}

export function insertFootnote(ctx: Ctx, collaborative: boolean) {
  if (!canInsertFootnote(ctx)) return;
  const view = ctx.get(editorViewCtx);
  const { schema, doc, selection, tr } = view.state;
  const notes = footnotes(doc).notes;
  let next = 1;
  while (notes.has(String(next))) next++;
  // Concurrent authors may both see the same next number. The stored ID is stable,
  // while visible numbers follow reference order in the merged document.
  const label = collaborative ? `fn-${randomUUID()}` : String(next);
  const paragraph = schema.nodes.paragraph!.create();
  tr.insert(selection.to, schema.nodes[reference]!.create({ label }));
  const last = tr.doc.lastChild;
  const end = tr.doc.content.size - (last?.eq(paragraph) ? last.nodeSize : 0);
  tr.insert(end, schema.nodes[definition]!.create({ label }, paragraph));
  tr.setSelection(TextSelection.create(tr.doc, end + 2));
  view.dispatch(tr.scrollIntoView());
  view.focus();
}

export const footnoteNavigation = $prose(() => {
  let lastReference: (() => number | undefined) | undefined;

  const nodeView: NodeViewConstructor = (initial, view, getPos) => {
    const isReference = initial.type.name === reference;
    const document = view.dom.ownerDocument;
    const dom = document.createElement(isReference ? 'sup' : 'dl');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'milkdown-footnote__jump';
    button.contentEditable = 'false';
    dom.className = isReference ? 'milkdown-footnote__reference' : 'milkdown-footnote__definition';
    dom.dataset.type = initial.type.name;
    const contentDOM = isReference ? undefined : document.createElement('dd');
    if (contentDOM) {
      const term = document.createElement('dt');
      term.contentEditable = 'false';
      term.append(button);
      dom.append(term, contentDOM);
    } else {
      dom.append(button);
    }
    let node = initial;
    const update = (next: ProseNode) => {
      if (next.type !== initial.type) return false;
      node = next;
      dom.dataset.label = node.attrs.label;
      const note = footnotes(view.state.doc).notes.get(identifier(node));
      const number = note?.number ?? node.attrs.label;
      button.disabled = isReference
        ? note?.definitionPos === undefined
        : note?.referencePos === undefined;
      button.textContent = isReference ? `[${number}]` : `[${number}] ↩`;
      const action = isReference ? '查看脚注' : '返回脚注引用';
      button.title = button.disabled
        ? `脚注 ${number} 缺少${isReference ? '说明' : '引用'}`
        : `${action} ${number}`;
      button.setAttribute('aria-label', button.title);
      return true;
    };
    update(initial);
    button.onmousedown = (event) => event.preventDefault();
    button.onclick = () => {
      const { doc } = view.state;
      const key = identifier(node);
      const note = footnotes(doc).notes.get(key);
      let target = isReference ? note?.definitionPos : note?.referencePos;
      if (isReference) lastReference = getPos;
      else {
        const previous = lastReference?.();
        const original = previous === undefined ? null : doc.nodeAt(previous);
        if (original?.type.name === reference && identifier(original) === key) target = previous;
      }
      if (target === undefined) return;
      const element = view.nodeDOM(target);
      if (!(element instanceof HTMLElement)) return;
      if (view.editable) {
        const selection = isReference
          ? Selection.findFrom(doc.resolve(target + 1), 1, true)
          : TextSelection.create(doc, target + 1);
        // An imported definition may contain only non-text blocks.
        if (selection && (!isReference || selection.from < target + doc.nodeAt(target)!.nodeSize)) {
          view.dispatch(view.state.tr.setSelection(selection).scrollIntoView());
          view.focus();
          return;
        }
      }
      const control = element.querySelector<HTMLButtonElement>('.milkdown-footnote__jump');
      control?.focus({ preventScroll: true });
      element.scrollIntoView({ block: 'nearest' });
    };
    return {
      dom,
      contentDOM,
      update,
      stopEvent: (event) => event.target instanceof Node && button.contains(event.target),
      ignoreMutation: (mutation) =>
        mutation.type !== 'selection' && (!contentDOM || !contentDOM.contains(mutation.target)),
    };
  };
  return new Plugin({
    props: {
      decorations: (state) => footnotes(state.doc).decorations,
      nodeViews: { [reference]: nodeView, [definition]: nodeView },
    },
  });
});
