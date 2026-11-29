package service

import (
	"context"

	"gorm.io/gorm"
	"voex-server/internal/identity"
	"voex-server/internal/shared"
)

func noticeTeam(team shared.Row) shared.Row {
	detail := "普通团队"
	if shared.String(team["kind"]) == "personal" {
		detail = "个人团队"
	}
	return shared.Row{
		"kind":   "team",
		"key":    team["team_key"],
		"label":  team["name"],
		"detail": detail,
	}
}

// Save the entity labels already known in this request. A user can still read
// the reason for a revocation after the resource is no longer accessible.
func notifyTeamPermission(
	db *gorm.DB,
	ctx context.Context,
	recipient string,
	team shared.Row,
	message string,
	accessible bool,
) {
	teamKey := shared.String(team["team_key"])
	link := shared.Row{"kind": "link", "target": "teams", "label": "查看我的团队"}
	if accessible {
		link["team_key"], link["label"] = teamKey, "查看团队"
	}
	writeNotice(db, recipient, message+" {{link}}", shared.Row{
		"actor": noticePerson(identity.User(ctx)),
		"team":  noticeTeam(team),
		"link":  link,
	})
}

func notifyDocumentPermission(
	db *gorm.DB,
	ctx context.Context,
	recipient string,
	doc shared.Row,
	message string,
	accessible bool,
) {
	link := shared.Row{"kind": "link", "target": "recent", "label": "查看最近文档"}
	if accessible {
		link = shared.Row{
			"kind":     "link",
			"target":   "document",
			"file_key": doc["file_key"],
			"label":    "查看文档",
		}
	}
	writeNotice(db, recipient, message+" {{link}}", shared.Row{
		"actor":    noticePerson(identity.User(ctx)),
		"document": shared.Row{"kind": "text", "label": doc["file_name"]},
		"link":     link,
	})
}

func notifyProjectPermission(
	db *gorm.DB,
	ctx context.Context,
	recipient string,
	project shared.Row,
	writable bool,
) {
	message := "{{actor}} 已收回你在 {{project}} 的项目编辑权限，你仍可阅读。 {{link}}"
	if writable {
		message = "{{actor}} 已授予你在 {{project}} 的项目编辑权限。 {{link}}"
	}
	key := shared.String(project["project_key"])
	writeNotice(db, recipient, message, shared.Row{
		"actor": noticePerson(identity.User(ctx)),
		"project": shared.Row{
			"kind":   "project",
			"key":    key,
			"label":  project["name"],
			"detail": "创建于 " + shared.Timestamp(project["created_at"]),
		},
		"link": shared.Row{
			"kind":        "link",
			"target":      "project",
			"team_key":    project["team_key"],
			"project_key": key,
			"label":       "查看项目",
		},
	})
}
