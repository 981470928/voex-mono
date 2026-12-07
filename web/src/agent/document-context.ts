import type { AgentDraft } from './draft';
import type { AgentToolRegistry } from './registry';

interface DocumentRead {
  fileKey: string;
  version: number;
  content: string;
  summary: string;
  mode: 'full' | 'summary';
  /** True when the summary was carried from an earlier version after edits. / 编辑后沿用旧版本摘要时为真。 */
  stale: boolean;
}

export class DocumentContext {
  private active?: DocumentRead;
  private version = 0;
  private presentedVersion = 0;

  constructor(
    private readonly draft: AgentDraft,
    registry: AgentToolRegistry
  ) {
    registry.register({
      name: 'read_document',
      description:
        'Load the current file or a draft created in this turn as the active document context; the turn state carries its full text. After edits a new read presents the updated text as a new version. Re-reading unchanged text keeps the current version and summary and restores full text.',
      parameters: {
        type: 'object',
        properties: {
          file_key: {
            type: 'string',
            description:
              'Defaults to the current file. Use the draft ID to read a newly created file.',
          },
        },
        required: [],
        additionalProperties: false,
      },
      execute: (input) => {
        const fileKey =
          typeof input.file_key === 'string' ? input.file_key : this.draft.source.file_key;
        const content = this.draft.read(fileKey);
        const active = this.active;
        // An unchanged re-read stays on the current version so repeated calls never invalidate
        // the document context or its summary.
        // 内容未变化的复读保持当前版本，重复调用不再使文档上下文或摘要失效。
        if (active && active.fileKey === fileKey && active.content === content) {
          if (active.mode === 'summary') active.mode = 'full';
          return {
            file_key: fileKey,
            version: active.version,
            mode: active.mode,
            status: 'already_current',
            detail: 'The turn state already carries the full text of this version.',
          };
        }
        this.active = {
          fileKey,
          content,
          version: ++this.version,
          summary: '',
          mode: 'full',
          stale: false,
        };
        return { file_key: fileKey, version: this.version };
      },
    });
    registry.register({
      name: 'set_document_context',
      description:
        'Save a short internal summary for the presented document version. Choose summary for subsequent requests, or full when exact wording is needed. Omit summary to switch modes on an already summarized version; after edits the carried summary must be replaced with a fresh one to enter summary mode.',
      parameters: {
        type: 'object',
        properties: {
          version: {
            type: 'integer',
            minimum: 1,
            description: 'Version shown in the latest document snapshot.',
          },
          mode: { type: 'string', enum: ['summary', 'full'] },
          summary: {
            type: 'string',
            description:
              'Requested once per fresh read and when replacing a carried-over summary. Summarize the subject, structure and task-relevant facts in at most 800 characters. Write in the user’s language.',
          },
        },
        required: ['version', 'mode'],
        additionalProperties: false,
      },
      execute: (input) => {
        const active = this.current();
        if (!active)
          return {
            status: 'summary_not_updated',
            detail: 'No document is loaded yet. Call read_document first.',
          };
        if (input.version !== this.presentedVersion)
          return {
            status: 'summary_not_updated',
            ...(this.presentedVersion && { presented_version: this.presentedVersion }),
            detail: this.presentedVersion
              ? `Use version ${this.presentedVersion} from the latest document snapshot.`
              : 'No document snapshot has been presented yet; it appears in the next turn state.',
          };
        if (this.presentedVersion !== active.version)
          return {
            status: 'summary_not_updated',
            current_version: active.version,
            detail:
              'The document changed after that version, for example by an edit earlier in this batch. The next turn state presents the updated version and full text; submit a summary for it there instead of re-reading.',
          };
        const summaryText = typeof input.summary === 'string' ? input.summary : undefined;
        const provided = summaryText !== undefined;
        const summary = provided ? summaryText.trim() : active.summary;
        if (!summary || Array.from(summary).length > 800)
          return {
            file_key: active.fileKey,
            version: active.version,
            mode: active.mode,
            status: 'summary_not_updated',
            detail: 'Send a concise summary of 1–800 characters when available.',
          };
        if (active.stale && input.mode !== 'full' && !provided)
          return {
            file_key: active.fileKey,
            version: active.version,
            mode: active.mode,
            status: 'summary_not_updated',
            detail:
              'The carried summary describes an earlier version. Send a fresh summary for this version to switch to summary mode.',
          };
        active.summary = summary;
        if (provided) active.stale = false;
        active.mode = input.mode === 'full' ? 'full' : 'summary';
        return { file_key: active.fileKey, version: active.version, mode: active.mode };
      },
    });
  }

  private current() {
    const active = this.active;
    if (!active) return undefined;
    const content = this.draft.read(active.fileKey);
    if (content !== active.content) {
      // Edits carry the previous summary and mark it stale, so consecutive edits stop
      // re-requesting a fresh summary; a fresh one replaces it on the next mode switch.
      // 编辑后沿用旧摘要并标记过期，连续编辑不再反复索要新摘要；下次切换摘要模式时需新摘要替换。
      this.active = {
        fileKey: active.fileKey,
        version: ++this.version,
        content,
        summary: active.summary,
        mode: 'full',
        stale: active.summary !== '',
      };
    }
    return this.active;
  }

  snapshot(forRequest: boolean) {
    const active = this.current();
    if (!active) return undefined;
    if (forRequest) this.presentedVersion = active.version;
    return {
      file_key: active.fileKey,
      version: active.version,
      ...(active.mode === 'full'
        ? { content: active.content, summary_requested: !active.summary }
        : { summary: active.summary }),
    };
  }
}
