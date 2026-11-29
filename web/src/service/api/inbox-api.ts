import http from './https';

export interface NoticeEntity {
  kind: 'text' | 'user' | 'team' | 'project' | 'link';
  label: string;
  key?: string;
  detail?: string;
  avatar?: string;
  target?: 'teams' | 'project' | 'document' | 'recent' | 'inbox';
  team_key?: string;
  tab?: 'requests';
  project_key?: string;
  file_key?: string;
  comment_id?: string;
}
export interface InboxNotice {
  id: string;
  template: string;
  entities: Record<string, NoticeEntity>;
  created_at: string;
  read: boolean;
}
export interface InboxPage {
  items: InboxNotice[];
  next: string;
  unread: number;
}

export function fetchNotices(before?: string, signal?: AbortSignal) {
  return http.get<unknown, InboxPage>('/notifications', { params: { before }, signal });
}
export function fetchUnread(signal?: AbortSignal) {
  return http.get<unknown, { unread: number }>('/notifications/unread', { signal });
}
export function markNoticesRead(id: string, through = false) {
  const path = through ? '/read-through/' + id : '/' + id + '/read';
  return http.post('/notifications' + path);
}
