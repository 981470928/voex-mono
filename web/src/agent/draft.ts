import type { DocumentChange, DocumentSnapshot, ReviewSnapshot } from './types';
import { randomUUID } from '@/utils/id';

/** Isolated working copies. Nothing here receives a live editor or a save function. / 使用隔离的工作副本；此处不接收实时编辑器或保存函数。 */
export class AgentDraft {
  private changes = new Map<string, DocumentChange>();

  constructor(readonly source: DocumentSnapshot) {}

  read(key = this.source.file_key): string {
    const change = this.changes.get(key);
    if (change) return change.after_content;
    if (key === this.source.file_key) return this.source.content;
    throw new Error('Only the current document or a draft created in this turn is available.');
  }

  private current(key: string): DocumentChange {
    const existing = this.changes.get(key);
    if (existing) return existing;
    if (key !== this.source.file_key || !this.source.writable)
      throw new Error('This document is read-only.');
    const change: DocumentChange = {
      kind: 'update',
      file_key: key,
      project_key: this.source.project_key,
      folder_key: this.source.folder_key,
      before_name: this.source.file_name,
      after_name: this.source.file_name,
      before_content: this.source.content,
      after_content: this.source.content,
      revision: this.source.revision,
    };
    this.changes.set(key, change);
    return change;
  }

  write(content: string, key = this.source.file_key) {
    if (new TextEncoder().encode(content).length > 1024 * 1024)
      throw new Error('A document cannot exceed 1 MiB.');
    this.current(key).after_content = content;
    return { status: 'pending_review', file_key: key };
  }

  replace(search: string, replacement: string, key = this.source.file_key) {
    const content = this.read(key);
    const index = content.indexOf(search);
    if (!search || index < 0 || content.indexOf(search, index + 1) >= 0)
      throw new Error(
        'The search fragment must be nonempty and match exactly once. Copy it exactly from the full text in the latest document snapshot and add surrounding context; read_document restores the full text when only a summary is shown.'
      );
    return this.write(
      content.slice(0, index) + replacement + content.slice(index + search.length),
      key
    );
  }

  create(name: string, content: string): { status: string; file_key: string } {
    if (!name.trim() || Array.from(name.trim()).length > 255)
      throw new Error('File names must contain 1–255 characters.');
    if (this.changes.size >= 20) throw new Error('At most 20 files can be changed in one turn.');
    if (new TextEncoder().encode(content).length > 1024 * 1024)
      throw new Error('A document cannot exceed 1 MiB.');
    const key = `draft-${randomUUID()}`;
    this.changes.set(key, {
      kind: 'create',
      file_key: key,
      project_key: this.source.project_key,
      folder_key: this.source.folder_key,
      before_name: '',
      after_name: name.trim(),
      before_content: '',
      after_content: '',
      revision: 0,
    });
    return this.write(content, key);
  }

  rename(name: string, key = this.source.file_key) {
    if (!name.trim() || Array.from(name.trim()).length > 255)
      throw new Error('File names must contain 1–255 characters.');
    this.current(key).after_name = name.trim();
    return { status: 'pending_review', file_key: key };
  }

  snapshot(): ReviewSnapshot | undefined {
    const changes = Array.from(this.changes.values()).filter(
      (change) =>
        change.kind === 'create' ||
        change.before_name !== change.after_name ||
        change.before_content !== change.after_content
    );
    if (!changes.length) return;
    // Copy rather than reference the working draft: every chat button owns its snapshot.
    // 复制工作草稿而非保留引用：每个聊天按钮都持有自己的快照。
    return {
      id: randomUUID(),
      createdAt: Date.now(),
      status: 'pending',
      fileCount: changes.length,
      changes: structuredClone(changes),
    };
  }
}
