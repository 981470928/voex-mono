import { editorViewCtx, editorViewOptionsCtx } from '@milkdown/kit/core';
import type { NodeType } from '@milkdown/kit/prose/model';
import type { Transaction } from '@milkdown/kit/prose/state';
import type { Ctx } from '@milkdown/kit/ctx';
import { NodeSelection, TextSelection, Plugin } from '@milkdown/kit/prose/state';
import type { NodeView } from '@milkdown/kit/prose/view';
import { InputRule } from '@milkdown/kit/prose/inputrules';
import {
  INLINE_LATEX,
  configureInlineLatex,
  inlineLatexNode,
  inlineLatexRemark,
  validInlineLatex,
} from '@voex/editor-schema/inline-latex';
import { $inputRule, $prose, $view } from '@milkdown/kit/utils';
import { renderLatex } from './latex-renderer';

import {
  LATEX_NODE_ID,
  DEFAULT_LATEX,
  createLatexSchema,
  readLatexAttrs,
  type LatexAttrs,
} from '@voex/editor-schema/latex';
export {
  LATEX_NODE_ID,
  DEFAULT_LATEX,
  HEX_COLOR,
  readLatexAttrs,
  type LatexAttrs,
} from '@voex/editor-schema/latex';

const pendingInlineLatex = /(?<![\\$])(?:\\\\)*\$((?:\\[^\r\n\ufffc]|[^\\$\x60\r\n\ufffc])*)$/;

function finishInlineLatex(tr: Transaction, beforeClose: number, end: number, type: NodeType) {
  const $end = tr.doc.resolve(beforeClose);
  if (!$end.parent.inlineContent || $end.parent.type.spec.code) return null;
  const prefix = $end.parent.textBetween(0, $end.parentOffset, '\ufffc', '\ufffc');
  const code = pendingInlineLatex.exec(prefix)?.[1];
  if (!validInlineLatex(code)) return null;
  const from = beforeClose - code.length - 1;
  const $from = tr.doc.resolve(from);
  const codeMark = tr.doc.type.schema.marks.inlineCode;
  if (
    !$from.parent.canReplaceWith($from.index(), $from.index(), type) ||
    (codeMark && tr.doc.rangeHasMark(from, end, codeMark))
  )
    return null;
  const marks = $from.marks();
  return tr.replaceWith(from, end, type.create({ code }, null, marks)).setStoredMarks(marks);
}

interface LatexOptions {
  readonly: () => boolean;
  onEdit: (position: number, inline?: boolean) => void;
}

export function createLatexExtension(options: LatexOptions) {
  const refreshers = new Set<() => void>();
  const { remarkLatex, latexNode } = createLatexSchema();
  const latexView = $view(latexNode, () => (initialNode, view, getPos): NodeView => {
    let node = initialNode;
    let renderedCode: string | undefined;
    let version = 0;
    let destroyed = false;
    const dom = document.createElement('div');
    dom.className = 'milkdown-latex';
    dom.contentEditable = 'false';
    dom.dataset.type = LATEX_NODE_ID;
    dom.setAttribute('role', 'group');
    const viewport = document.createElement('div');
    viewport.className = 'milkdown-latex__viewport';
    const feedback = document.createElement('span');
    feedback.className = 'milkdown-latex__feedback';
    feedback.setAttribute('role', 'status');
    const edit = document.createElement('button');
    edit.type = 'button';
    edit.className = 'milkdown-latex__edit';
    edit.textContent = '编辑公式';
    edit.onmousedown = (event) => event.preventDefault();
    edit.onclick = () => {
      const position = getPos();
      if (!options.readonly() && position !== undefined) options.onEdit(position);
    };
    dom.append(viewport, feedback, edit);

    function refresh() {
      const attrs = node.attrs as LatexAttrs;
      dom.dataset.latex = JSON.stringify(attrs);
      dom.style.height = `${attrs.height}px`;
      dom.style.fontSize = `${attrs.size}px`;
      dom.style.color = attrs.color;
      dom.setAttribute('aria-label', `LaTeX 公式：${attrs.code}`);
      edit.hidden = options.readonly();
      edit.disabled = options.readonly();
      if (renderedCode === attrs.code) return;
      renderedCode = attrs.code;
      const current = ++version;
      viewport.replaceChildren();
      feedback.hidden = false;
      feedback.textContent = '正在渲染公式…';
      void renderLatex(attrs.code)
        .then((svg) => {
          if (destroyed || current !== version) return;
          viewport.replaceChildren(svg);
          feedback.hidden = true;
        })
        .catch((cause: unknown) => {
          if (destroyed || current !== version) return;
          feedback.textContent = cause instanceof Error ? cause.message : '公式渲染失败';
          renderedCode = undefined;
        });
    }
    refreshers.add(refresh);
    refresh();
    return {
      dom,
      update(nextNode) {
        if (nextNode.type !== node.type) return false;
        node = nextNode;
        refresh();
        return true;
      },
      stopEvent: (event) => event.target instanceof Element && !!event.target.closest('button'),
      ignoreMutation: () => true,
      destroy() {
        destroyed = true;
        version++;
        refreshers.delete(refresh);
        edit.onclick = null;
        edit.onmousedown = null;
      },
    };
  });
  const inlineView = $view(inlineLatexNode, () => (initialNode): NodeView => {
    const dom = document.createElement('span');
    dom.className = 'milkdown-inline-latex';
    dom.contentEditable = 'false';
    dom.setAttribute('role', 'math');
    let current: string | null = null;
    function render(code: string) {
      current = code;
      dom.dataset.voexInlineLatex = code;
      dom.setAttribute('aria-label', '行内公式：' + code);
      dom.title = code;
      dom.textContent = '$' + code + '$';
      void renderLatex(code, false)
        .then((svg) => {
          if (current === code) dom.replaceChildren(svg);
        })
        .catch((error: unknown) => {
          if (current === code && error instanceof Error) dom.title = error.message;
        });
    }
    render(initialNode.attrs.code);
    return {
      dom,
      ignoreMutation: () => true,
      update(node) {
        if (node.type !== initialNode.type) return false;
        if (node.attrs.code !== current) render(node.attrs.code);
        return true;
      },
      destroy() {
        current = null;
      },
    };
  });
  const inlineInput = $inputRule(
    (ctx) =>
      new InputRule(
        /\$$/,
        (state, _match, start, end) =>
          finishInlineLatex(state.tr, start, end, inlineLatexNode.type(ctx)),
        { inCodeMark: false }
      )
  );
  const latexEditing = $prose(
    () =>
      new Plugin({
        appendTransaction(transactions, previous, state) {
          if (!transactions.some((tr) => tr.docChanged)) return null;
          const start = previous.doc.content.findDiffStart(state.doc.content);
          if (start === null) return null;
          const end = previous.doc.content.findDiffEnd(state.doc.content)?.b;
          if (end === undefined || end <= start) return null;
          // Milkdown serializes inline code marks as text. Keep the TeX source when toggling code.
          const replacements: { pos: number; node: typeof state.doc }[] = [];
          state.doc.nodesBetween(start, end, (node, pos) => {
            if (node.type.name === INLINE_LATEX && node.marks.some((mark) => mark.type.spec.code))
              replacements.push({ pos, node });
          });
          if (!replacements.length) return null;
          const tr = state.tr;
          for (const { pos, node } of replacements.reverse())
            tr.replaceWith(
              pos,
              pos + node.nodeSize,
              state.schema.text('$' + node.attrs.code + '$', node.marks)
            );
          return tr;
        },
        props: {
          handleClickOn(_view, _pos, node, nodePos, event, direct) {
            if (
              !direct ||
              node.type.name !== INLINE_LATEX ||
              options.readonly() ||
              event.shiftKey ||
              event.metaKey ||
              event.ctrlKey
            )
              return false;
            options.onEdit(nodePos, true);
            return true;
          },
          handleKeyDown(view, event) {
            const selection = view.state.selection;
            if (
              event.key !== 'Enter' ||
              event.isComposing ||
              options.readonly() ||
              !(selection instanceof NodeSelection) ||
              ![LATEX_NODE_ID, INLINE_LATEX].includes(selection.node.type.name)
            )
              return false;
            options.onEdit(selection.from, selection.node.type.name === INLINE_LATEX);
            return true;
          },
        },
      })
  );
  return {
    plugins: [
      ...remarkLatex,
      latexNode,
      latexView,
      ...inlineLatexRemark,
      inlineLatexNode,
      inlineView,
      inlineInput,
      latexEditing,
    ],
    configure(ctx: Ctx) {
      configureInlineLatex(ctx);
      ctx.update(editorViewOptionsCtx, (previous) => ({
        ...previous,
        handleTextInput(view, from, to, text, defaultTransaction) {
          if (text.length > 1 && text.endsWith('$') && !view.composing && view.editable) {
            const tr = defaultTransaction();
            const end = tr.selection.from;
            const formula =
              end > 0 && finishInlineLatex(tr, end - 1, end, inlineLatexNode.type(ctx));
            if (formula) {
              view.dispatch(formula);
              return true;
            }
          }
          // While a TeX expression is open, Markdown shortcuts must not eat its operators.
          if (
            from === to &&
            !view.composing &&
            view.editable &&
            /[*_~\x60:)\]]/.test(text) &&
            !text.includes('$')
          ) {
            const $from = view.state.doc.resolve(from);
            const prefix = $from.parent.textBetween(0, $from.parentOffset, '\ufffc', '\ufffc');
            const open = pendingInlineLatex.exec(prefix);
            if (
              open &&
              !/^\s/.test(open[1]!) &&
              !$from.parent.type.spec.code &&
              !$from.marks().some((mark) => mark.type.spec.code) &&
              $from.parent.canReplaceWith($from.index(), $from.index(), inlineLatexNode.type(ctx))
            ) {
              view.dispatch(defaultTransaction());
              return true;
            }
          }
          return previous.handleTextInput?.call(this, view, from, to, text, defaultTransaction);
        },
      }));
    },
    readonlyChanged: () => refreshers.forEach((refresh) => refresh()),
    selected(ctx: Ctx): LatexAttrs | null {
      const selection = ctx.get(editorViewCtx).state.selection;
      if (selection instanceof NodeSelection && selection.node.type.name === INLINE_LATEX)
        return { ...DEFAULT_LATEX, code: selection.node.attrs.code };
      return selection instanceof NodeSelection && selection.node.type.name === LATEX_NODE_ID
        ? readLatexAttrs(selection.node.attrs)
        : null;
    },
    select(ctx: Ctx, position: number) {
      const view = ctx.get(editorViewCtx);
      const name = view.state.doc.nodeAt(position)?.type.name;
      if (name !== LATEX_NODE_ID && name !== INLINE_LATEX) return;
      view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, position)));
    },
    insert(ctx: Ctx, attrs: LatexAttrs, editing: boolean, inline: boolean) {
      if (options.readonly() || !readLatexAttrs(attrs))
        throw new Error('当前文档不可编辑或公式参数无效');
      const view = ctx.get(editorViewCtx);
      const { state } = view;
      const selected = state.selection;
      if (inline && !validInlineLatex(attrs.code))
        throw new Error('请输入单行 LaTeX，公式中的美元符号请写为 \\$');
      const type = inline ? inlineLatexNode.type(ctx) : latexNode.type(ctx);
      const nodeAttrs = inline ? { code: attrs.code } : attrs;
      if (editing) {
        if (!(selected instanceof NodeSelection) || selected.node.type !== type)
          throw new Error('原公式已被移除，请关闭弹窗后重试');
        view.dispatch(state.tr.setNodeMarkup(selected.from, undefined, nodeAttrs).scrollIntoView());
        return;
      }
      if (selected.$from.parent.type.spec.code) throw new Error('请将光标移到正文后插入公式');
      const node = type.create(nodeAttrs);
      if (inline) {
        const { $from, $to } = selected;
        if (
          !$from.sameParent($to) ||
          !$from.parent.inlineContent ||
          !$from.parent.canReplaceWith($from.index(), $to.index(), type) ||
          (state.storedMarks ?? $from.marks()).some((mark) => mark.type.spec.code)
        )
          throw new Error('请将光标移到正文文字中后插入行内公式');
        view.dispatch(state.tr.replaceSelectionWith(node, true).scrollIntoView());
        return;
      }
      const insertAfter = selected instanceof NodeSelection && selected.node.isBlock;
      const transaction = insertAfter
        ? state.tr.insert(selected.to, node)
        : state.tr.replaceSelectionWith(node, false);
      if (insertAfter) transaction.setSelection(NodeSelection.create(transaction.doc, selected.to));
      const after = transaction.selection.to;
      if (after === transaction.doc.content.size) {
        const paragraph = state.schema.nodes.paragraph;
        if (paragraph) transaction.insert(after, paragraph.create());
        transaction.setSelection(TextSelection.near(transaction.doc.resolve(after), 1));
      }
      view.dispatch(transaction.scrollIntoView());
    },
  };
}
