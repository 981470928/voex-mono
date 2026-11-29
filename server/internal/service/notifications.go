package service

import (
	"context"
	"encoding/json"
	"gorm.io/gorm"
	"voex-server/internal/identity"
	"voex-server/internal/repository"
	"voex-server/internal/shared"
)

// Notification snapshots include public display fields only. Producers call this
// inside the business transaction with a recipient already known to that request.
func writeNotice(db *gorm.DB, recipientID, template string, entities shared.Row) {
	if recipientID == "" {
		return
	}
	repository.InsertNotification(db, recipientID, template, entities)
}

func noticePerson(user shared.Row) shared.Row {
	label := shared.String(user["name"])
	if label == "" {
		label = "成员"
	}
	return shared.Row{
		"kind":   "user",
		"label":  label,
		"key":    shared.String(user["id"]),
		"avatar": shared.String(user["avator"]),
	}
}

func (s *Service) NotificationCount(ctx context.Context) int64 {
	return repository.UnreadNotifications(
		s.db.WithContext(ctx),
		shared.String(identity.User(ctx)["id"]),
	)
}

func (s *Service) Notifications(ctx context.Context, before uint64) shared.Row {
	const pageSize = 30
	user := shared.String(identity.User(ctx)["id"])
	return s.tx(ctx, false, func(db *gorm.DB) any {
		rows := repository.Notifications(db, user, before, pageSize+1)
		next := ""
		if len(rows) > pageSize {
			rows = rows[:pageSize]
			next = shared.String(rows[pageSize-1]["id"])
		}
		for _, row := range rows {
			var entities shared.Row
			shared.Must(json.Unmarshal([]byte(shared.String(row["entities"])), &entities))
			row["entities"] = entities
			row["id"] = shared.String(row["id"])
			row["created_at"] = shared.Timestamp(row["created_at"])
			row["read"] = row["read_at"] != nil
			delete(row, "read_at")
		}
		unread := repository.UnreadNotifications(db, user)
		return shared.Row{"items": rows, "next": next, "unread": unread}
	}).(shared.Row)
}

func (s *Service) MarkNotificationsRead(ctx context.Context, id uint64, through bool) {
	repository.ReadNotifications(
		s.db.WithContext(ctx),
		shared.String(identity.User(ctx)["id"]),
		id,
		through,
	)
}
