package service

import (
	"bytes"
	"context"
	"gorm.io/gorm"
	"image/jpeg"
	"net/http"
	"voex-server/internal/repository"
	"voex-server/internal/shared"
)

func (s *Service) DocumentCover(ctx context.Context, key string) []byte {
	return s.tx(ctx, false, func(db *gorm.DB) any {
		doc := s.FindDocument(db, ctx, key, "read", false)
		return repository.DocumentCover(db, doc["id"])
	}).([]byte)
}

func (s *Service) UpdateDocumentCover(
	ctx context.Context, key string, revision int64, data []byte,
) string {
	hash := ""
	if len(data) > 0 {
		hash = shared.Digest(string(data))
		config, err := jpeg.DecodeConfig(bytes.NewReader(data))
		if err != nil || config.Width > 360 || config.Height > 480 ||
			config.Width*4 != config.Height*3 {
			shared.Fail(http.StatusBadRequest, "封面必须为宽高比 3:4、最大 360 × 480 像素的 JPEG 图片")
		}
	}
	return s.tx(ctx, true, func(db *gorm.DB) any {
		doc := s.FindDocument(db, ctx, key, "write", false)
		if shared.Int64(doc["revision"]) != revision {
			shared.Fail(http.StatusConflict, "文档版本已变化，封面将在下次刷新")
		}
		if shared.String(doc["cover_hash"]) == hash {
			return hash
		}
		if len(data) > 0 {
			img, err := jpeg.Decode(bytes.NewReader(data))
			if err != nil {
				shared.Fail(http.StatusBadRequest, "封面图片无效")
			}
			var clean bytes.Buffer
			shared.Must(jpeg.Encode(&clean, img, &jpeg.Options{Quality: 88}))
			data = clean.Bytes()
		}
		repository.SetDocumentCover(db, doc["id"], hash, data)
		return hash
	}).(string)
}
