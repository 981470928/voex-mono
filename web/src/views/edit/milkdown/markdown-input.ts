import { parserCtx } from '@milkdown/kit/core';
import { InputRule } from '@milkdown/kit/prose/inputrules';
import type { EditorState } from '@milkdown/kit/prose/state';
import { linkSchema, sanitizeLinkHref } from '@milkdown/kit/preset/commonmark';
import { $inputRule } from '@milkdown/kit/utils';
import { isFileReference } from './editor-file-references';

// A pending backtick span is still plain text until its closing delimiter is typed.
export function insideMarkdownCode(state: EditorState, from: number, to: number): boolean {
  const { $from } = state.selection;
  const code = state.schema.marks.inlineCode;
  if (
    $from.parent.type.spec.code ||
    (code &&
      (code.isInSet(state.storedMarks ?? $from.marks()) || state.doc.rangeHasMark(from, to, code)))
  )
    return true;

  const prefix = state.doc.resolve(from).nodeBefore?.text ?? '';
  let openTicks = 0;
  for (const [, escapes, ticks] of prefix.matchAll(/(\\*)(`+)/g)) {
    if (!openTicks) openTicks = ticks!.length - (escapes!.length % 2);
    else if (ticks!.length === openTicks) openTicks = 0;
  }
  return openTicks > 0;
}

function linkInputRule(pattern: RegExp, bare: boolean) {
  return $inputRule(
    (ctx) =>
      new InputRule(
        pattern,
        (state, match, start, end) => {
          const source = match[0];
          const type = linkSchema.type(ctx);
          const { $from } = state.selection;
          if (
            insideMarkdownCode(state, start, end) ||
            !$from.parent.type.allowsMarkType(type) ||
            state.doc.rangeHasMark(start, end, type)
          )
            return null;

          // Let the editor's Markdown parser resolve URL escaping, optional titles and GFM punctuation.
          const parsed = ctx.get(parserCtx)(source.trimEnd())?.firstChild;
          const first = parsed?.firstChild;
          const link = first && type.isInSet(first.marks);
          if (
            !parsed ||
            !first ||
            !link ||
            !sanitizeLinkHref(link.attrs.href) ||
            isFileReference(link.attrs.href)
          )
            return null;
          if (!bare && !parsed.children.every((node) => link.isInSet(node.marks))) return null;

          // Input rules run before the final keystroke, or after the entire IME commit.
          const tr = state.tr.insertText(source.slice($from.pos - start), $from.pos, end);
          const label = bare ? first.textContent : parsed.textContent;
          if (bare) {
            if (!label || !source.startsWith(label)) return null;
            tr.addMark(start, start + label.length, link);
          } else if (
            source.startsWith(label, 1) &&
            [']', '>'].includes(source[1 + label.length] ?? '')
          ) {
            // Keep the original label nodes and their rich-text styles.
            tr.delete(start + 1 + label.length, start + source.length).delete(start, start + 1);
            tr.addMark(start, start + label.length, link);
          } else {
            tr.replaceWith(start, start + source.length, parsed.content);
          }
          return tr.removeStoredMark(type);
        },
        { inCodeMark: false }
      )
  );
}

export const markdownLinkInputRules = [
  linkInputRule(
    /(?<![!\\])\[(?:\\.|[^[\]\\\n\uFFFC])+\]\((?:(?!\]\()[^\n\uFFFC])*\)$|(?<!\\)<[^<>\s\uFFFC]+>$/,
    false
  ),
  linkInputRule(
    /(?<!\S)(?:(?:https?:\/\/|www\.)[^\s\uFFFC]+|[^\s<>()@\uFFFC]+@[^\s<>()@\uFFFC]+\.[^\s<>()@\uFFFC]+)[ \u3000]$/i,
    true
  ),
];
