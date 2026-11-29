package repository

import (
	"encoding/json"
	"gorm.io/gorm"
	"voex-server/internal/shared"
)

const notificationTable = "user_notifications"

func InsertNotification(db *gorm.DB, recipient, template string, entities shared.Row) {
	encoded, err := json.Marshal(entities)
	shared.Must(err)
	Must(db.Table(notificationTable).Create(map[string]any{
		"recipient_id": recipient, "template": template, "entities": string(encoded),
	}))
}

func UnreadNotifications(db *gorm.DB, user string) int64 {
	var count int64
	Must(
		db.Table(notificationTable).
			Where("recipient_id = ? AND read_at IS NULL", user).
			Count(&count),
	)
	return count
}

func Notifications(db *gorm.DB, user string, before uint64, limit int) []shared.Row {
	query := db.Table(notificationTable).
		Select("id, template, entities, created_at, read_at").
		Where("recipient_id = ?", user)
	if before != 0 {
		query = query.Where("id < ?", before)
	}
	return Rows(query.Order("id DESC").Limit(limit))
}

func ReadNotifications(db *gorm.DB, user string, id uint64, through bool) {
	query := db.Table(notificationTable).Where("recipient_id = ? AND read_at IS NULL", user)
	if through {
		query = query.Where("id <= ?", id)
	} else {
		query = query.Where("id = ?", id)
	}
	Must(query.Update("read_at", gorm.Expr("CURRENT_TIMESTAMP(6)")))
}
