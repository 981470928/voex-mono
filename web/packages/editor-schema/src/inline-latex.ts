import { remarkStringifyOptionsCtx } from '@milkdown/kit/core';
import type { Ctx } from '@milkdown/kit/ctx';
import { mathFromMarkdown, mathToMarkdown } from 'mdast-util-math';
import type { Construct, State } from 'micromark-util-types';
import { $node, $remark } from '@milkdown/kit/utils';

declare module 'micromark-util-types' {
  interface TokenTypeMap {
    mathText: 'mathText';
    mathTextSequence: 'mathTextSequence';
    mathTextData: 'mathTextData';
  }
}

export const INLINE_LATEX = 'voex_inline_latex';

export function validInlineLatex(code: unknown): code is string {
  return (
    typeof code === 'string' && code === code.trim() && /^(?:\\[^\r\n]|[^\\$\x60\r\n])+$/.test(code)
  );
}

// Match one pair of dollars within one line. An escaped dollar belongs to TeX;
// double-dollar block delimiters and currency separated by spaces stay untouched.
const inlineMathSyntax: Construct = {
  previous(code) {
    return (
      code !== 36 ||
      this.events.at(-1)?.[1].type === 'mathText' ||
      this.events.at(-1)?.[1].type === 'characterEscape'
    );
  },
  tokenize(effects, ok, nok) {
    let escaped = false;
    let canClose = false;
    const space = (code: number) => code < 0 || /\s/u.test(String.fromCodePoint(code));
    const content: State = (code) => {
      if (code === null || code <= -3 || (code === 96 && !escaped)) return nok(code);
      if (code === 36 && !escaped) {
        if (!canClose) return nok(code);
        effects.exit('mathTextData');
        effects.enter('mathTextSequence');
        effects.consume(code);
        effects.exit('mathTextSequence');
        effects.exit('mathText');
        return ok;
      }
      escaped = code === 92 && !escaped;
      canClose = !space(code);
      effects.consume(code);
      return content;
    };
    const first: State = (code) => {
      if (code === null || code === 36 || space(code)) return nok(code);
      effects.enter('mathTextData');
      return content(code);
    };
    return (code) => {
      effects.enter('mathText');
      effects.enter('mathTextSequence');
      effects.consume(code);
      effects.exit('mathTextSequence');
      return first;
    };
  },
};

export function configureInlineLatex(ctx: Ctx) {
  ctx.update(remarkStringifyOptionsCtx, (options) => ({
    ...options,
    handlers: {
      ...options.handlers,
      text(node, parent, state, info) {
        // Milkdown emits some trailing-space text verbatim; literal dollars must survive a reload.
        if (!node.value.includes('$') && options.handlers?.text)
          return options.handlers.text(node, parent, state, info);
        return state.safe(node.value, { ...info, encode: [] });
      },
    },
  }));
}

export const inlineLatexRemark = $remark(
  'voex-inline-latex',
  () =>
    function () {
      const data = this.data();
      (data.micromarkExtensions ??= []).push({ text: { 36: inlineMathSyntax } });
      (data.fromMarkdownExtensions ??= []).push(mathFromMarkdown());
      const output = mathToMarkdown();
      output.handlers!.inlineMath = (node, _parent, state) => {
        if (state.stack.includes('tableCell') && /(?<!\\)(?:\\\\)*\|/.test(node.value)) {
          // A literal pipe splits a GFM cell before inline tokens are parsed.
          const encoded = Array.from(
            node.value as string,
            (ch) => '&#' + ch.codePointAt(0) + ';'
          ).join('');
          return (
            '<span data-voex-rich="1"><span data-voex-inline-latex="1">' +
            encoded +
            '</span></span>'
          );
        }
        return '$' + node.value + '$';
      };
      (data.toMarkdownExtensions ??= []).push(output);
    }
);

export const inlineLatexNode = $node(INLINE_LATEX, () => ({
  inline: true,
  group: 'inline',
  atom: true,
  attrs: {
    code: {
      validate(value: unknown) {
        if (!validInlineLatex(value)) throw new RangeError('行内公式源码无效');
      },
    },
  },
  leafText: (node) => '$' + node.attrs.code + '$',
  parseDOM: [
    {
      tag: 'span[data-voex-inline-latex]',
      getAttrs: (dom) => {
        const code = dom.getAttribute('data-voex-inline-latex');
        return validInlineLatex(code) ? { code } : false;
      },
    },
  ],
  toDOM: (node) => [
    'span',
    { 'data-voex-inline-latex': node.attrs.code },
    '$' + node.attrs.code + '$',
  ],
  parseMarkdown: {
    match: (node) => node.type === 'inlineMath',
    runner: (state, node, type) => state.addNode(type, { code: node.value }),
  },
  toMarkdown: {
    match: (node) => node.type.name === INLINE_LATEX,
    runner: (state, node) => state.addNode('inlineMath', undefined, node.attrs.code),
  },
}));
