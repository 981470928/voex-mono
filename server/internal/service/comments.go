package service

import (
	"context"
	"encoding/json"
	"net/http"
	"slices"
	"strings"

	"gorm.io/gorm"
	"voex-server/internal/identity"
	"voex-server/internal/repository"
	"voex-server/internal/shared"
)

func commentJSON(v any) string { b, err := json.Marshal(v); shared.Must(err); return string(b) }
func readCommentJSON(value any, out any) {
	d := json.NewDecoder(strings.NewReader(shared.String(value)))
	d.UseNumber()
	shared.Must(d.Decode(out))
}

func commentThreads(db *gorm.DB, docID any, id string) []shared.Row {
	threads, messages := repository.CommentRows(db, docID, id)
	items := make([]shared.Row, 0, len(threads))
	byID := make(map[string]shared.Row, len(threads))
	for _, row := range threads {
		var anchor shared.Row
		readCommentJSON(row["anchor"], &anchor)
		tid := shared.String(row["id"])
		item := shared.Row{
			"id":         tid,
			"anchor":     anchor,
			"resolved":   shared.Bool(row["resolved"]),
			"created_at": shared.Timestamp(row["created_at"]),
			"messages":   []shared.Row{},
		}
		byID[tid] = item
		items = append(items, item)
	}
	for _, row := range messages {
		author := shared.Row{
			"id":     row["author_id"],
			"name":   row["author_name"],
			"avator": row["author_avator"],
		}
		var mentions []string
		readCommentJSON(row["mention_ids"], &mentions)
		message := shared.Row{
			"id":          row["id"],
			"author":      author,
			"body":        row["body"],
			"mention_ids": mentions,
			"created_at":  shared.Timestamp(row["created_at"]),
		}
		item := byID[shared.String(row["thread_id"])]
		if shared.String(row["id"]) == shared.String(row["thread_id"]) {
			item["author"] = author
		}
		item["messages"] = append(item["messages"].([]shared.Row), message)
	}
	return items
}

func (s *Service) DocumentComments(ctx context.Context, key string) []shared.Row {
	return s.tx(ctx, false, func(db *gorm.DB) any {
		doc := s.FindDocument(db, ctx, key, "read", false)
		return commentThreads(db, doc["id"], "")
	}).([]shared.Row)
}

func (s *Service) CommentMembers(ctx context.Context, key, query string) []shared.Row {
	return s.tx(ctx, false, func(db *gorm.DB) any {
		doc := s.FindDocument(db, ctx, key, "write", false)
		actorID := shared.String(identity.User(ctx)["id"])
		return repository.CommentPeople(db, doc, actorID, strings.TrimSpace(query))
	}).([]shared.Row)
}

func requireCommentThread(db *gorm.DB, docID any, id string) shared.Row {
	thread := repository.CommentThread(db, docID, id)
	if thread == nil {
		shared.Fail(http.StatusNotFound, "评论不存在或不可访问")
	}
	return thread
}

// The primary recipient is already on the loaded document or thread. The query checks
// access only for concrete ids; the member-picker query is never used to find recipients.
func commentNotice(
	db *gorm.DB,
	actor, doc shared.Row,
	thread, primary, action string,
	mentions []string,
) {
	recipients := slices.Clone(mentions)
	if primary != "" && !slices.Contains(recipients, primary) {
		recipients = append(recipients, primary)
	}
	if len(recipients) == 0 {
		return
	}
	readers := map[string]bool{}
	for _, person := range repository.CommentRecipients(db, doc, recipients) {
		readers[shared.String(person["id"])] = true
	}
	for _, id := range mentions {
		if !readers[id] {
			shared.Fail(http.StatusBadRequest, "被提及的成员已无法访问这篇文档，请重新选择")
		}
	}
	entities := shared.Row{
		"actor": noticePerson(actor),
		"link": shared.Row{
			"kind":       "link",
			"target":     "document",
			"file_key":   doc["file_key"],
			"comment_id": thread,
			"label":      doc["file_name"],
		},
	}
	actorID := shared.String(actor["id"])
	for _, id := range recipients {
		if id == actorID || !readers[id] {
			continue
		}
		template := action
		if slices.Contains(mentions, id) {
			template = "{{actor}} 在 {{link}} 的评论中提到了你"
		}
		writeNotice(db, id, template, entities)
	}
}

func existingCommentRequest(
	db *gorm.DB,
	docID any,
	thread string,
	msg CommentMessage,
	anchor shared.Row,
	saved shared.Row,
) shared.Row {
	tid := shared.String(saved["thread_id"])
	existing := repository.CommentThread(db, docID, tid)
	isRoot := shared.String(saved["id"]) == tid
	var previous []string
	readCommentJSON(saved["mention_ids"], &previous)
	mismatch := existing == nil || (thread == "") != isRoot || (thread != "" && thread != tid) ||
		shared.String(saved["body"]) != msg.Body ||
		!slices.Equal(previous, msg.Mentions)
	if !mismatch && isRoot {
		var original shared.Row
		readCommentJSON(existing["anchor"], &original)
		mismatch = commentJSON(original) != commentJSON(anchor)
	}
	if mismatch {
		shared.Fail(http.StatusConflict, "该请求标识已用于其他评论，请重新提交")
	}
	return commentThreads(db, docID, tid)[0]
}

func (s *Service) PostComment(
	ctx context.Context,
	key, threadID string,
	msg CommentMessage,
	anchor shared.Row,
) shared.Row {
	return s.tx(ctx, true, func(db *gorm.DB) any {
		doc := s.FindDocument(db, ctx, key, "write", false)
		actor := identity.User(ctx)
		uid := shared.String(actor["id"])
		if saved := repository.CommentRequest(db, uid, msg.RequestID); saved != nil {
			return existingCommentRequest(db, doc["id"], threadID, msg, anchor, saved)
		}
		messageID := shared.UUID()
		primary := shared.String(doc["creator_id"])
		template := "{{actor}} 评论了你的文档 {{link}}"
		if threadID == "" {
			threadID = messageID
			repository.AddCommentThread(db, shared.Row{
				"id": threadID, "document_id": doc["id"],
				"author_id": uid, "anchor": commentJSON(anchor),
			})
		} else {
			thread := requireCommentThread(db, doc["id"], threadID)
			if shared.Bool(thread["resolved"]) {
				shared.Fail(http.StatusConflict, "评论已解决，请先重新打开再回复")
			}
			primary = shared.String(thread["author_id"])
			template = "{{actor}} 在 {{link}} 回复了你的评论"
		}
		repository.AddCommentMessage(db, shared.Row{
			"id": messageID, "thread_id": threadID,
			"request_id": msg.RequestID, "author_id": uid,
			"body": msg.Body, "mention_ids": commentJSON(msg.Mentions),
		})
		commentNotice(db, actor, doc, threadID, primary, template, msg.Mentions)
		return commentThreads(db, doc["id"], threadID)[0]
	}).(shared.Row)
}

func (s *Service) SetCommentResolved(
	ctx context.Context,
	key, threadID string,
	resolved bool,
) shared.Row {
	return s.tx(ctx, true, func(db *gorm.DB) any {
		doc := s.FindDocument(db, ctx, key, "write", false)
		thread := requireCommentThread(db, doc["id"], threadID)
		if shared.Bool(thread["resolved"]) != resolved {
			repository.SetCommentResolved(db, threadID, resolved)
			template := "{{actor}} 重新打开了你在 {{link}} 的评论"
			if resolved {
				template = "{{actor}} 已解决你在 {{link}} 的评论"
			}
			primary := shared.String(thread["author_id"])
			commentNotice(db, identity.User(ctx), doc, threadID, primary, template, nil)
		}
		return commentThreads(db, doc["id"], threadID)[0]
	}).(shared.Row)
}
