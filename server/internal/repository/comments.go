package repository

import (
	"gorm.io/gorm"
	"voex-server/internal/dbschema"
	"voex-server/internal/shared"
)

// CommentPeople is used exclusively by the document member picker.
func CommentPeople(db *gorm.DB, doc shared.Row, actorID, search string) []shared.Row {
	ut, tm, tt, da := dbschema.Users, dbschema.TeamMembers, dbschema.Teams, dbschema.DocumentAccess
	team := db.Table(tt.Name).
		Select(tt.Columns.ID).
		Where(tt.Columns.TEAM_KEY+" = ?", doc["team_key"])
	teamMembers := db.Table(tm.Name).
		Select(tm.Columns.USER_ID).
		Where(tm.Columns.TEAM_ID+" IN (?)", team)
	direct := db.Table(da.Name).
		Select(da.Columns.USER_ID).
		Where(da.Columns.DOCUMENT_ID+" = ?", doc["id"])
	query := db.Table(ut.Name).
		Select(dbschema.List(ut.Columns.ID, ut.Columns.NAME, ut.Columns.AVATOR)).
		Where("("+ut.Columns.ID+" IN (?) OR "+ut.Columns.ID+" IN (?))", teamMembers, direct)
	// The sharing contract reserves the direct-grant list for project editors.
	// A single-document editor can discover visible authors and their own teammates,
	// without exposing the full external-access roster in search.
	permissions, _ := doc["permissions"].(shared.Row)
	if !shared.Bool(permissions["manage"]) {
		threads := db.Table(dbschema.DocumentCommentThreads).
			Select("id").
			Where("document_id = ?", doc["id"])
		participants := db.Table(dbschema.DocumentCommentMessages).
			Select("author_id").
			Where("thread_id IN (?)", threads)
		query = query.Where(
			"(("+ut.Columns.ID+" IN (?) AND ? IN (?)) OR "+ut.Columns.ID+
				" IN (?) OR "+ut.Columns.ID+" = ? OR "+ut.Columns.ID+" = ?)",
			teamMembers,
			actorID,
			teamMembers,
			participants,
			doc["creator_id"],
			actorID,
		)
	}
	if search != "" {
		query = query.Where("LOCATE(?, "+ut.Columns.NAME+") > 0", search)
	}
	query = query.Order(ut.Columns.NAME + " ASC, " + ut.Columns.ID + " ASC").Limit(20)
	return Rows(query)
}

// Every candidate is a concrete id on the current request. The primary-key lookup and
// the two indexed membership checks never traverse a team roster or previous discussions.
func CommentRecipients(db *gorm.DB, doc shared.Row, ids []string) []shared.Row {
	if len(ids) == 0 {
		return nil
	}
	team := db.Table(dbschema.Teams.Name).Select("id").Where("team_key = ?", doc["team_key"])
	member := db.Table(dbschema.TeamMembers.Name+" AS tm").Select("1").
		Where("tm.team_id = (?) AND tm.user_id = u.id", team)
	granted := db.Table(dbschema.DocumentAccess.Name+" AS da").Select("1").
		Where("da.document_id = ? AND da.user_id = u.id", doc["id"])
	return Rows(db.Table(dbschema.Users.Name+" AS u").Select("u.id").
		Where("u.id IN ?", ids).
		Where("(EXISTS (?) OR EXISTS (?))", member, granted))
}

func CommentThread(db *gorm.DB, docID any, thread string) shared.Row {
	return One(
		db.Table(dbschema.DocumentCommentThreads).
			Where("document_id = ? AND id = ?", docID, thread),
	)
}

func CommentRequest(db *gorm.DB, author, request string) shared.Row {
	return One(
		db.Table(dbschema.DocumentCommentMessages).
			Where("author_id = ? AND request_id = ?", author, request),
	)
}

func AddCommentThread(db *gorm.DB, row shared.Row) {
	Must(db.Table(dbschema.DocumentCommentThreads).Create(map[string]any(row)))
}
func AddCommentMessage(db *gorm.DB, row shared.Row) {
	Must(db.Table(dbschema.DocumentCommentMessages).Create(map[string]any(row)))
}
func SetCommentResolved(db *gorm.DB, id string, resolved bool) {
	Must(db.Table(dbschema.DocumentCommentThreads).Where("id = ?", id).Update("resolved", resolved))
}

// Scope both queries by document, without one lookup per thread or a giant IN list.
func CommentRows(db *gorm.DB, docID any, thread string) ([]shared.Row, []shared.Row) {
	threads := db.Table(dbschema.DocumentCommentThreads).Where("document_id = ?", docID)
	if thread != "" {
		threads = threads.Where("id = ?", thread)
	}
	items := Rows(threads.Session(&gorm.Session{}).Order("created_at ASC, id ASC"))
	if len(items) == 0 {
		return items, nil
	}
	ut := dbschema.Users
	messages := db.Table(dbschema.DocumentCommentMessages+" AS m").
		Select("m.id, m.thread_id, m.body, m.mention_ids, m.created_at, m.author_id,"+
			" u.name AS author_name, u.avator AS author_avator").
		Joins("JOIN "+ut.Name+" AS u ON u.id = m.author_id").
		Where("m.thread_id IN (?)", threads.Session(&gorm.Session{}).Select("id")).
		Order("m.thread_id, m.created_at, m.id")
	return items, Rows(messages)
}
