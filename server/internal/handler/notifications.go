package handler

import (
	"github.com/gin-gonic/gin"
	"net/http"
	"strconv"
	"voex-server/internal/shared"
)

func noticeID(value string) uint64 {
	id, err := strconv.ParseUint(value, 10, 64)
	if err != nil || id == 0 {
		shared.Fail(http.StatusBadRequest, "通知标识无效")
	}
	return id
}

func (h *Handler) RegisterNotificationRoutes(protected *gin.RouterGroup) {
	inbox := protected.Group("/notifications")
	inbox.GET("", func(c *gin.Context) {
		var before uint64
		if value, ok := c.GetQuery("before"); ok {
			before = noticeID(value)
		}
		c.JSON(http.StatusOK, h.Service.Notifications(c.Request.Context(), before))
	})
	inbox.GET("/unread", func(c *gin.Context) {
		c.JSON(
			http.StatusOK,
			shared.Row{"unread": h.Service.NotificationCount(c.Request.Context())},
		)
	})
	inbox.POST("/:id/read", func(c *gin.Context) {
		h.Service.MarkNotificationsRead(c.Request.Context(), noticeID(c.Param("id")), false)
		c.JSON(http.StatusOK, shared.Row{"success": true})
	})
	inbox.POST("/read-through/:id", func(c *gin.Context) {
		h.Service.MarkNotificationsRead(c.Request.Context(), noticeID(c.Param("id")), true)
		c.JSON(http.StatusOK, shared.Row{"success": true})
	})
}
