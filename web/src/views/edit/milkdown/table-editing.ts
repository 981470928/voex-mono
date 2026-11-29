import { commandsCtx, editorViewOptionsCtx } from '@milkdown/kit/core';
import type { Ctx } from '@milkdown/kit/ctx';
import {
  addColAfterCommand,
  addColBeforeCommand,
  addRowAfterCommand,
  addRowBeforeCommand,
  goToNextTableCellCommand,
} from '@milkdown/kit/preset/gfm';
import { TextSelection } from '@milkdown/kit/prose/state';
import {
  deleteColumn,
  deleteRow,
  isInTable,
  selectedRect,
  selectionCell,
} from '@milkdown/kit/prose/tables';
import type { EditorView } from '@milkdown/kit/prose/view';
import { shallowRef } from 'vue';
import type { ContextMenuOption } from '@/plugins/context-menu';

export function createTableEditing(readonly: () => boolean) {
  const menu = shallowRef<{
    cell: HTMLElement;
    popup: {
      x: number;
      y: number;
      items: ContextMenuOption[];
      onSelect: (item: ContextMenuOption) => void;
    };
  } | null>(null);

  function closeFor(table: HTMLElement) {
    if (menu.value && table.contains(menu.value.cell)) menu.value = null;
  }

  function configure(ctx: Ctx) {
    const commands = ctx.get(commandsCtx);

    function openMenu(view: EditorView, cell: HTMLElement, x: number, y: number) {
      if (
        readonly() ||
        !view.editable ||
        !cell.parentElement?.parentElement?.matches('tbody.content-dom')
      )
        return false;
      const pos = view.posAtDOM(cell, 0);
      const { state } = view;
      // Preserve the caret when the keyboard opens the menu in the current cell.
      if (!(
        state.selection instanceof TextSelection &&
        state.selection.empty &&
        isInTable(state) &&
        selectionCell(state).pos === pos - 1
      )) {
        view.dispatch(state.tr.setSelection(TextSelection.near(state.doc.resolve(pos))));
      }
      view.focus();
      const rect = selectedRect(view.state);
      // GFM requires a header and at least one body row. Deleting the last column would delete the table.
      const actions = [
        {
          value: 'row-before',
          label: '在上方插入行',
          disabled: rect.top === 0,
          run: () => commands.call(addRowBeforeCommand.key),
        },
        {
          value: 'row-after',
          label: '在下方插入行',
          run: () => commands.call(addRowAfterCommand.key),
        },
        {
          value: 'col-before',
          label: '在左侧插入列',
          run: () => commands.call(addColBeforeCommand.key),
        },
        {
          value: 'col-after',
          label: '在右侧插入列',
          run: () => commands.call(addColAfterCommand.key),
        },
        {
          value: 'delete-row',
          label: '删除当前行',
          danger: true,
          disabled: rect.top === 0 || rect.map.height <= 2,
          run: () => deleteRow(view.state, view.dispatch),
        },
        {
          value: 'delete-col',
          label: '删除当前列',
          danger: true,
          disabled: rect.map.width === 1,
          run: () => deleteColumn(view.state, view.dispatch),
        },
      ];
      menu.value = {
        cell,
        popup: {
          x,
          y,
          items: actions,
          onSelect: ({ value }) => {
            if (
              readonly() ||
              view.isDestroyed ||
              !view.editable ||
              !isInTable(view.state) ||
              view.nodeDOM(selectionCell(view.state).pos) !== cell
            )
              return;
            const action = actions.find((item) => item.value === value);
            if (action && !action.disabled) action.run();
            view.focus();
          },
        },
      };
      return true;
    }

    ctx.update(editorViewOptionsCtx, (previous) => ({
      ...previous,
      handleDOMEvents: {
        ...previous.handleDOMEvents,
        contextmenu(view, event) {
          const cell =
            event.target instanceof Element ? event.target.closest<HTMLElement>('th, td') : null;
          if (cell && openMenu(view, cell, event.clientX, event.clientY)) {
            event.preventDefault();
            return true;
          }
          return previous.handleDOMEvents?.contextmenu?.(view, event) ?? false;
        },
      },
      handleKeyDown(view, event) {
        if (
          !event.isComposing &&
          !view.composing &&
          !readonly() &&
          view.editable &&
          isInTable(view.state)
        ) {
          if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
            const cell = view.nodeDOM(selectionCell(view.state).pos);
            if (cell instanceof HTMLElement) {
              const bounds = cell.getBoundingClientRect();
              return openMenu(view, cell, bounds.left, bounds.bottom);
            }
          }
          if (
            event.key === 'Tab' &&
            !event.shiftKey &&
            !event.altKey &&
            !event.metaKey &&
            !event.ctrlKey &&
            view.state.selection instanceof TextSelection
          ) {
            const rect = selectedRect(view.state);
            if (
              rect.right === rect.map.width &&
              rect.bottom === rect.map.height &&
              commands.call(addRowAfterCommand.key)
            ) {
              commands.call(goToNextTableCellCommand.key);
              return true;
            }
          }
        }
        return previous.handleKeyDown?.(view, event) ?? false;
      },
    }));
  }

  return { menu, closeFor, configure };
}
