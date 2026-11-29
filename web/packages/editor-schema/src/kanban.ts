import type { Node as ProseNode } from '@milkdown/kit/prose/model';
import type { MarkdownNode } from '@milkdown/kit/transformer';
import { $node, $remark } from '@milkdown/kit/utils';

export const KANBAN = 'voex_kanban';
export const KANBAN_ENTRY = 'voex_kanban_entry';

export interface KanbanEntry {
  id: string;
  lane: string | null;
  text: string;
  order: number;
}

function validEntry(value: unknown): value is KanbanEntry {
  if (!value || typeof value !== 'object') return false;
  const entry = value as Partial<KanbanEntry>;
  return (
    Object.keys(entry).every((key) => ['id', 'lane', 'text', 'order'].includes(key)) &&
    typeof entry.id === 'string' &&
    /^[\w-]+$/.test(entry.id) &&
    (entry.lane === null || (typeof entry.lane === 'string' && /^[\w-]+$/.test(entry.lane))) &&
    typeof entry.text === 'string' &&
    !!entry.text.trim() &&
    Number.isFinite(entry.order)
  );
}

export function boardEntries(node: ProseNode): KanbanEntry[] {
  const entries: KanbanEntry[] = [];
  node.forEach((child) => entries.push(child.attrs as KanbanEntry));
  return entries;
}

export function validEntries(entries: unknown): entries is KanbanEntry[] {
  return (
    Array.isArray(entries) &&
    entries.every(validEntry) &&
    new Set(entries.map((item) => item.id)).size === entries.length
  );
}

export function compareEntries(a: KanbanEntry, b: KanbanEntry) {
  return a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

export function boardLanes(entries: readonly KanbanEntry[]) {
  const sorted = [...entries].sort(compareEntries);
  const lanes = sorted
    .filter((item) => item.lane === null)
    .map((item) => ({
      id: item.id,
      text: item.text,
      cards: [] as KanbanEntry[],
    }));
  const byId = new Map(lanes.map((lane) => [lane.id, lane]));
  // A card moved into a concurrently deleted column remains accessible.
  const unassigned = { id: '', text: '未归列', cards: [] as KanbanEntry[] };
  for (const item of sorted) {
    if (item.lane !== null) (byId.get(item.lane) ?? unassigned).cards.push(item);
  }
  if (unassigned.cards.length) lanes.push(unassigned);
  return lanes;
}

function readEntryElement(el: Element) {
  return {
    id: el.getAttribute('data-kanban-entry'),
    lane: el.getAttribute('data-lane'),
    text: el.textContent,
    order: el.hasAttribute('data-order') ? Number(el.getAttribute('data-order')) : NaN,
  };
}

export function createKanbanSchema() {
  const remark = $remark('voex-remark-kanban', () => () => (tree) => {
    function visit(node: MarkdownNode) {
      if (
        node.type === 'code' &&
        node.lang === 'kanban' &&
        !node.meta &&
        typeof node.value === 'string'
      ) {
        try {
          const board = JSON.parse(node.value);
          if (board?.version === 1 && validEntries(board.entries)) {
            node.type = KANBAN;
            node.entries = board.entries;
          }
        } catch {
          /* Preserve invalid or hand-written fences as code. */
        }
        return;
      }
      node.children?.forEach(visit);
    }
    visit(tree as MarkdownNode);
  });

  const entry = $node(KANBAN_ENTRY, () => ({
    atom: true,
    attrs: {
      id: { default: '', validate: 'string' },
      lane: { default: null, validate: 'string|null' },
      text: { default: '', validate: 'string' },
      order: { default: 0, validate: 'number' },
    },
    leafText: (node) => node.attrs.text,
    parseDOM: [
      {
        tag: 'div[data-kanban-entry]',
        getAttrs: (el) => {
          const attrs = readEntryElement(el);
          return validEntry(attrs) ? attrs : false;
        },
      },
    ],
    toDOM: (node) => [
      'div',
      {
        'data-kanban-entry': node.attrs.id,
        'data-lane': node.attrs.lane,
        'data-order': node.attrs.order,
      },
      node.attrs.text,
    ],
    parseMarkdown: { match: () => false, runner: () => undefined },
    toMarkdown: {
      match: (node) => node.type.name === KANBAN_ENTRY,
      runner: (state, node) => state.addNode('text', undefined, node.attrs.text),
    },
  }));

  const board = $node(KANBAN, () => ({
    group: 'block',
    content: KANBAN_ENTRY + '*',
    atom: true,
    isolating: true,
    parseDOM: [
      {
        tag: 'section[data-voex-kanban]',
        getAttrs: (el) => (validEntries(Array.from(el.children, readEntryElement)) ? {} : false),
      },
    ],
    toDOM: () => ['section', { 'data-voex-kanban': '1' }, 0],
    parseMarkdown: {
      match: (node) => node.type === KANBAN,
      runner: (state, node, type) => {
        if (validEntries(node.entries))
          state.addNode(
            type,
            {},
            node.entries.map((item) => state.schema.nodes[KANBAN_ENTRY]!.create(item))
          );
      },
    },
    toMarkdown: {
      match: (node) => node.type.name === KANBAN,
      runner: (state, node) =>
        state.addNode(
          'code',
          undefined,
          JSON.stringify({ version: 1, entries: boardEntries(node) }, null, 2),
          { lang: 'kanban' }
        ),
    },
  }));
  return { plugins: [...remark, entry, board], board };
}
