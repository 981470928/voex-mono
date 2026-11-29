package handler

import (
	"io"
	"net/http"
	"strconv"

	"github.com/gin-gonic/gin"
	"voex-server/internal/shared"
)

func (h *Handler) RegisterDocumentCoverRoutes(protected *gin.RouterGroup) {
	path := "/document/:fileKey/cover"
	protected.GET(path, func(c *gin.Context) {
		data := h.Service.DocumentCover(c.Request.Context(), shared.Key(c.Param("fileKey"), "文档标识"))
		if len(data) == 0 {
			c.Status(http.StatusNoContent)
			return
		}
		c.Data(http.StatusOK, "image/jpeg", data)
	})
	protected.PUT(path, h.updateDocumentCover)
	protected.DELETE(path, h.updateDocumentCover)
}

func (h *Handler) updateDocumentCover(c *gin.Context) {
	key := shared.Key(c.Param("fileKey"), "文档标识")
	revision, err := strconv.ParseInt(c.Query("revision"), 10, 64)
	if err != nil || revision < 1 {
		shared.Fail(http.StatusBadRequest, "文档版本无效")
	}
	var data []byte
	if c.Request.Method == http.MethodPut {
		if c.ContentType() != "image/jpeg" {
			shared.Fail(http.StatusUnsupportedMediaType, "封面类型必须为 JPEG")
		}
		const maximum = 256 << 10
		data, err = io.ReadAll(io.LimitReader(c.Request.Body, maximum+1))
		if err != nil || len(data) == 0 {
			shared.Fail(http.StatusBadRequest, "封面图片读取失败")
		}
		if len(data) > maximum {
			shared.Fail(http.StatusRequestEntityTooLarge, "封面超过 256 KiB")
		}
	}
	hash := h.Service.UpdateDocumentCover(c.Request.Context(), key, revision, data)
	c.JSON(http.StatusOK, shared.Row{"cover_hash": hash})
}
