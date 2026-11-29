import type { Creator } from '@/service/auth-session';
import type { ApiError } from './index';
import http from './https';

export interface CommentAnchor {
  quote: string;
  from: string;
  to: string;
  start: number;
  end: number;
  epoch?: number;
}

export interface CommentMessage {
  id: string;
  author: Creator;
  body: string;
  mention_ids: string[];
  created_at: string;
}

export interface CommentThread {
  id: string;
  anchor: CommentAnchor;
  resolved: boolean;
  author: Creator;
  messages: CommentMessage[];
  created_at: string;
}

export interface CommentInput {
  request_id: string;
  body: string;
  mention_ids: string[];
}

function base(fileKey: string) {
  return `/document/${encodeURIComponent(fileKey)}/comments`;
}

export function getComments(fileKey: string, signal?: AbortSignal) {
  return http.get<ApiError, { items: CommentThread[] }>(base(fileKey), { signal });
}
export function findCommentMembers(fileKey: string, q: string, signal: AbortSignal) {
  return http.get<ApiError, { items: Creator[] }>(`${base(fileKey)}/members`, {
    params: { q },
    signal,
  });
}
export function createComment(fileKey: string, anchor: CommentAnchor, input: CommentInput) {
  return http.post<ApiError, CommentThread>(base(fileKey), { ...input, anchor });
}
export function replyToComment(fileKey: string, id: string, input: CommentInput) {
  return http.post<ApiError, CommentThread>(
    `${base(fileKey)}/${encodeURIComponent(id)}/replies`,
    input
  );
}
export function setCommentResolved(fileKey: string, id: string, resolved: boolean) {
  return http.patch<ApiError, CommentThread>(`${base(fileKey)}/${encodeURIComponent(id)}`, {
    resolved,
  });
}
