package repository

import (
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"voex-server/internal/dbschema"
)

const documentCoverHash = "(SELECT c.source_hash FROM " + dbschema.DocumentCovers +
	" c WHERE c.document_id = documents.id) AS cover_hash"

func DocumentCover(db *gorm.DB, documentID any) []byte {
	var result struct{ Image []byte }
	Must(db.Table(dbschema.DocumentCovers).Select("image").
		Where("document_id = ?", documentID).Limit(1).Scan(&result))
	return result.Image
}

func SetDocumentCover(db *gorm.DB, documentID any, hash string, image []byte) {
	if len(image) == 0 {
		Must(db.Exec("DELETE FROM "+dbschema.DocumentCovers+" WHERE document_id = ?", documentID))
		return
	}
	Must(db.Table(dbschema.DocumentCovers).Clauses(clause.OnConflict{
		Columns:   []clause.Column{{Name: "document_id"}},
		DoUpdates: clause.AssignmentColumns([]string{"source_hash", "image"}),
	}).Create(map[string]any{"document_id": documentID, "source_hash": hash, "image": image}))
}
