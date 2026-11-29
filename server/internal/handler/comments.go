package handler

import (
	"net/http"

	"github.com/gin-gonic/gin"
	"voex-server/internal/service"
	"voex-server/internal/shared"
	"voex-server/internal/transport"
)

func (h *Handler) RegisterCommentRoutes(protected *gin.RouterGroup) {
	group := protected.Group("/document/:fileKey/comments")
	group.GET("", func(c *gin.Context) {
		c.JSON(
			http.StatusOK,
			shared.Row{"items": h.Service.DocumentComments(c.Request.Context(), commentFileKey(c))},
		)
	})
	group.GET("/members", func(c *gin.Context) {
		query := shared.Characters(c.Query("q"), "成员名称", 0, 64)
		c.JSON(
			http.StatusOK,
			shared.Row{
				"items": h.Service.CommentMembers(c.Request.Context(), commentFileKey(c), query),
			},
		)
	})
	group.POST("", func(c *gin.Context) {
		body := transport.BodyRequestLimit(c.Request, 64<<10)
		c.JSON(
			http.StatusOK,
			h.Service.PostComment(
				c.Request.Context(),
				commentFileKey(c),
				"",
				service.ParseCommentMessage(body),
				service.ParseCommentAnchor(body["anchor"]),
			),
		)
	})
	group.POST("/:threadId/replies", func(c *gin.Context) {
		c.JSON(
			http.StatusOK,
			h.Service.PostComment(
				c.Request.Context(),
				commentFileKey(c),
				service.CommentID(c.Param("threadId")),
				service.ParseCommentMessage(transport.BodyRequestLimit(c.Request, 64<<10)),
				nil,
			),
		)
	})
	group.PATCH("/:threadId", func(c *gin.Context) {
		resolved, ok := transport.Body(c)["resolved"].(bool)
		if !ok {
			shared.Fail(http.StatusBadRequest, "请选择有效的评论状态")
		}
		c.JSON(
			http.StatusOK,
			h.Service.SetCommentResolved(
				c.Request.Context(),
				commentFileKey(c),
				service.CommentID(c.Param("threadId")),
				resolved,
			),
		)
	})
}

func commentFileKey(c *gin.Context) string { return shared.Key(c.Param("fileKey"), "文档标识") }
