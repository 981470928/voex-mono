import { validInlineLatex } from '@voex/editor-schema/inline-latex';
import { DocumentContext } from './document-context';
import { registerRichEditorTools } from './rich-editor-tools';
import { AgentToolRegistry } from './registry';
import { AgentDraft } from './draft';
import type { AgentTool, ToolSchema } from './types';

const string = (description: string) => ({ type: 'string' as const, description });
const schema = (properties: ToolSchema['properties'], required: string[]): ToolSchema => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
});
const keyProperty = {
  file_key: string(
    'Defaults to the current file. Alternatively use a draft ID created in this turn.'
  ),
};
const key = (input: Record<string, unknown>) =>
  typeof input.file_key === 'string' ? input.file_key : undefined;

// Choose the smallest unused numeric label so generated Markdown stays readable.
// 选择最小的未使用数字标签，让生成的 Markdown 更易读。
function nextFootnoteLabel(markdown: string) {
  const used = new Set<string>();
  for (const match of markdown.matchAll(/\[\^([^\]\s]+)\]/g)) used.add(match[1]!.toUpperCase());
  let label = 1;
  while (used.has(String(label))) label += 1;
  return String(label);
}

// GFM definitions continue on indented lines. / GFM 脚注定义的续行需要缩进。
function footnoteDefinition(label: string, content: string) {
  const lines = content.trim().replace(/\r\n?/g, '\n').split('\n');
  const body = lines.map((line, index) => (index === 0 ? line : `    ${line}`)).join('\n');
  return `[^${label}]: ${body}`;
}

export function registerEditorTools(
  registry: AgentToolRegistry,
  draft: AgentDraft,
  formulaColor = '#333333'
) {
  const tools: AgentTool[] = [
    {
      name: 'replace_text',
      description: 'Replace a unique, exact Markdown fragment in the review draft.',
      parameters: schema(
        {
          ...keyProperty,
          search: string('A complete fragment that matches exactly once.'),
          replacement: string('Replacement Markdown. Use an empty string to delete the match.'),
        },
        ['search', 'replacement']
      ),
      execute: (input) =>
        draft.replace(String(input.search), String(input.replacement), key(input)),
    },
    {
      name: 'append_content',
      description: 'Append Markdown to the end of the review draft.',
      parameters: schema({ ...keyProperty, content: string('Markdown to append.') }, ['content']),
      execute: (input) =>
        draft.write(
          `${draft.read(key(input)).trimEnd()}\n\n${String(input.content)}\n`,
          key(input)
        ),
    },
    {
      name: 'replace_document',
      description:
        'Replace the entire draft only for a requested full rewrite or reformat. Preserve unaffected text and attachment syntax.',
      parameters: schema({ ...keyProperty, content: string('Complete replacement Markdown.') }, [
        'content',
      ]),
      execute: (input) => draft.write(String(input.content), key(input)),
    },
    {
      name: 'insert_special',
      description:
        'Insert an emoji, block LaTeX formula, inline LaTeX formula, footnote or Mermaid diagram directly into the draft. Append when after is omitted. A footnote also appends its definition at the end of the draft.',
      parameters: schema(
        {
          ...keyProperty,
          kind: {
            type: 'string',
            enum: ['emoji', 'latex', 'inline_latex', 'footnote', 'mermaid'],
          },
          content: string(
            'Unicode emoji, raw LaTeX without dollar signs, one-line inline LaTeX, footnote text or Mermaid source without code fences.'
          ),
          after: string(
            'Optional unique Markdown fragment to insert after. Footnote definitions are appended at the end.'
          ),
        },
        ['kind', 'content']
      ),
      execute: (input) => {
        const content = String(input.content);
        if (!content.trim()) throw new Error('The inserted content cannot be empty.');
        const fileKey = key(input);
        const current = draft.read(fileKey);
        let fragment = content;
        let trailing = '';
        if (input.kind === 'latex')
          fragment = `[${JSON.stringify({ color: /^#[\da-f]{3}(?:[\da-f]{3})?$/i.test(formulaColor) ? formulaColor : '#333333', height: 160, size: 32 })}]latex(${JSON.stringify(content)})`;
        else if (input.kind === 'inline_latex') {
          if (!validInlineLatex(content))
            throw new Error(
              'Inline LaTeX must stay on one line without dollar signs, backticks or leading/trailing spaces.'
            );
          fragment = `$${content}$`;
        } else if (input.kind === 'footnote') {
          const label = nextFootnoteLabel(current);
          fragment = `[^${label}]`;
          trailing = `\n\n${footnoteDefinition(label, content)}`;
        } else if (input.kind === 'mermaid') {
          const fence = '`'.repeat(
            Math.max(3, ...Array.from(content.matchAll(/`+/g), (match) => match[0].length + 1))
          );
          fragment = `${fence}mermaid\n${content}\n${fence}`;
        }
        // Inline kinds attach to surrounding text; block kinds stay in their own paragraph.
        // 行内类型紧贴上下文，块级类型独立成段。
        const inlineSeparator =
          input.kind === 'footnote'
            ? ''
            : input.kind === 'latex' || input.kind === 'mermaid'
              ? '\n\n'
              : ' ';
        const appendSeparator = input.kind === 'emoji' ? ' ' : '\n\n';
        const result =
          typeof input.after === 'string' && input.after
            ? draft.replace(
                input.after,
                `${input.after}${inlineSeparator}${fragment}${inlineSeparator}`,
                fileKey
              )
            : draft.write(`${current.trimEnd()}${appendSeparator}${fragment}\n`, fileKey);
        if (!trailing) return result;
        return draft.write(`${draft.read(fileKey).trimEnd()}${trailing}\n`, fileKey);
      },
    },
  ];
  tools.forEach((tool) => registry.register(tool));
  registerRichEditorTools(registry, draft);
  return new DocumentContext(draft, registry);
}

export interface FileCapabilities {
  canCreate: () => boolean;
  canRename: () => boolean;
}

/** Host-owned capabilities are explicitly registered; the core never imports workspace APIs. / 宿主提供的能力必须显式注册；核心不会导入工作区 API。 */
export function registerFileTools(
  registry: AgentToolRegistry,
  draft: AgentDraft,
  host: FileCapabilities
) {
  registry.register({
    name: 'create_file',
    description:
      'Create a review draft in the current folder. Use the returned draft ID for subsequent edits. The file is created when the user applies the review.',
    parameters: schema({ name: string('File name.'), content: string('Initial Markdown.') }, [
      'name',
      'content',
    ]),
    execute: (input) => {
      if (!host.canCreate())
        throw new Error('Permission to create files in this folder is required.');
      const name = String(input.name);
      return { ...draft.create(name, String(input.content)), name };
    },
  });
  registry.register({
    name: 'rename_file',
    description:
      'Rename the current file or a file drafted in this turn. The rename takes effect when the user applies the review.',
    parameters: schema({ ...keyProperty, name: string('New file name.') }, ['name']),
    execute: (input) => {
      if (!host.canRename()) throw new Error('Permission to rename this file is required.');
      const name = String(input.name);
      return { ...draft.rename(name, key(input)), name };
    },
  });
}
