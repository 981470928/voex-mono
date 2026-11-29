CREATE TABLE IF NOT EXISTS document_comment_threads (
  id char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  document_id int NOT NULL,
  author_id char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  anchor json NOT NULL,
  resolved boolean NOT NULL DEFAULT false,
  created_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  KEY idx_comment_thread_document (document_id, created_at, id),
  CONSTRAINT fk_comment_thread_document FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE,
  CONSTRAINT fk_comment_thread_author FOREIGN KEY (author_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS document_comment_messages (
  id char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  thread_id char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  author_id char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  request_id char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  body text NOT NULL,
  mention_ids json NOT NULL,
  created_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_comment_message_request (author_id, request_id),
  KEY idx_comment_message_thread (thread_id, created_at, id),
  CONSTRAINT fk_comment_message_thread FOREIGN KEY (thread_id) REFERENCES document_comment_threads(id) ON DELETE CASCADE,
  CONSTRAINT fk_comment_message_author FOREIGN KEY (author_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
