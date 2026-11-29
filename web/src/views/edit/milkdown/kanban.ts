import { editorViewCtx } from '@milkdown/kit/core';
import type { Ctx } from '@milkdown/kit/ctx';
import { NodeSelection } from '@milkdown/kit/prose/state';
import { closeHistory } from '@milkdown/kit/prose/history';
import { $view } from '@milkdown/kit/utils';
import { h, render } from 'vue';
import {
  boardEntries,
  compareEntries,
  createKanbanSchema,
  KANBAN_ENTRY,
  type KanbanEntry,
} from '@voex/editor-schema/kanban';
import { randomUUID } from '@/utils/id';
import { inCardText } from './card-list-model';
import KanbanBoard from './KanbanBoard.vue';

export interface BoardEdit {
  id?: string;
  lane: string | null;
  before?: string;
  text: string;
  original?: string;
  remove?: boolean;
}

export function createKanbanExtension(readonly: () => boolean) {
  const schema = createKanbanSchema();
  const refreshers = new Set<() => void>();
  const boardView = $view(schema.board, () => (initial, view, getPos) => {
    let board = initial;
    const dom = view.dom.ownerDocument.createElement('div');
    dom.contentEditable = 'false';
    dom.className = 'milkdown-kanban';
    function apply(edit: BoardEdit): string | null {
      const pos = getPos();
      if (readonly() || !view.editable || view.isDestroyed || pos === undefined)
        return '当前看板不可编辑';
      const current = view.state.doc.nodeAt(pos);
      if (!current || current.type !== board.type) return '看板已移除';
      const rows = boardEntries(current);
      const positions = new Map<string, number>();
      current.forEach((child, offset) => positions.set(child.attrs.id, pos + 1 + offset));
      const source = edit.id ? rows.find((row) => row.id === edit.id) : undefined;
      const at = source && positions.get(source.id);
      if (edit.id && !source) return '这项内容已被移除';
      if (
        source &&
        edit.original !== undefined &&
        source.text !== edit.original &&
        (edit.remove || (edit.text !== edit.original && edit.text !== source.text))
      )
        return '内容已由其他人修改，请取消后重新打开';
      const tr = closeHistory(view.state.tr);
      if (source && edit.remove && at !== undefined) {
        if (source.lane === null && rows.some((row) => row.lane === source.id))
          return '请先移走列中的卡片';
        tr.delete(at, at + 1);
      } else {
        const text = edit.text.trim();
        if (!text) return '请输入内容';
        if (
          edit.lane !== null &&
          (edit.before !== undefined || !source) &&
          !rows.some((row) => row.id === edit.lane && row.lane === null)
        )
          return '目标列已移除';
        if (source && (source.lane === null) !== (edit.lane === null)) return '项目类型不一致';
        let order = source?.order ?? 0;
        if (edit.before !== undefined || !source) {
          const siblings = rows
            .filter((row) => row.lane === edit.lane && row.id !== source?.id)
            .sort(compareEntries);
          const index = edit.before
            ? siblings.findIndex((row) => row.id === edit.before)
            : siblings.length;
          if (index < 0) return '目标位置已改变，请重新选择';
          const left = siblings[index - 1]?.order,
            right = siblings[index]?.order;
          order =
            left === undefined
              ? (right ?? 0) - 1024
              : right === undefined
                ? left + 1024
                : (left + right) / 2;
          if (
            !Number.isFinite(order) ||
            (left !== undefined && order <= left) ||
            (right !== undefined && order >= right)
          ) {
            siblings.forEach((row, i) =>
              tr.setNodeAttribute(positions.get(row.id)!, 'order', i * 1024)
            );
            order = index * 1024 - 512;
          }
        }
        if (source && at !== undefined) {
          if (edit.original !== undefined && text !== edit.original && text !== source.text)
            tr.setNodeAttribute(at, 'text', text);
          if (edit.before !== undefined) {
            if (source.lane !== edit.lane) tr.setNodeAttribute(at, 'lane', edit.lane);
            if (source.order !== order) tr.setNodeAttribute(at, 'order', order);
          }
        } else {
          const entry: KanbanEntry = { id: randomUUID(), lane: edit.lane, text, order };
          tr.insert(
            pos + 1 + current.content.size,
            view.state.schema.nodes[KANBAN_ENTRY]!.create(entry)
          );
        }
      }
      if (tr.docChanged) {
        view.dispatch(tr);
        view.dispatch(closeHistory(view.state.tr));
      }
      return null;
    }
    const refresh = () =>
      render(
        h(KanbanBoard, {
          entries: boardEntries(board),
          readonly: readonly() || !view.editable,
          apply,
        }),
        dom
      );
    refreshers.add(refresh);
    refresh();
    return {
      dom,
      update(next) {
        if (next.type !== board.type) return false;
        board = next;
        refresh();
        return true;
      },
      // Keep native dragging on cards; the editor's block handle already moves the board.
      selectNode: () => dom.classList.add('ProseMirror-selectednode'),
      deselectNode: () => dom.classList.remove('ProseMirror-selectednode'),
      stopEvent: (event) => event.target !== dom,
      ignoreMutation: () => true,
      destroy() {
        refreshers.delete(refresh);
        render(null, dom);
      },
    };
  });
  return {
    plugins: [...schema.plugins, boardView],
    readonlyChanged: () => refreshers.forEach((refresh) => refresh()),
    insert(ctx: Ctx) {
      const view = ctx.get(editorViewCtx);
      if (
        readonly() ||
        !view.editable ||
        inCardText(view.state.selection) ||
        view.state.selection.$from.parent.type.spec.code
      )
        return;
      const entry = view.state.schema.nodes[KANBAN_ENTRY]!;
      const columns = ['待办', '进行中', '已完成'].map((text, i) =>
        entry.create({ id: randomUUID(), lane: null, text, order: i * 1024 })
      );
      const board = schema.board.type(ctx).create({}, columns);
      const tr = view.state.tr.replaceSelectionWith(board, false);
      tr.doc.descendants((node, pos) => {
        if (node === board) tr.setSelection(NodeSelection.create(tr.doc, pos));
        return node !== board;
      });
      view.dispatch(tr.scrollIntoView());
      view.focus();
    },
  };
}
