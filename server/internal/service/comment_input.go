package service

import (
	"encoding/base64"
	"encoding/json"
	"net/http"
	"regexp"
	"sort"
	"strings"

	"voex-server/internal/shared"
)

var commentIDPattern = regexp.MustCompile(
	"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$",
)

func CommentID(value any) string {
	id, ok := value.(string)
	if !ok || !commentIDPattern.MatchString(id) {
		shared.Fail(http.StatusBadRequest, "评论或成员标识无效")
	}
	return strings.ToLower(id)
}

type CommentMessage struct {
	RequestID, Body string
	Mentions        []string
}

func ParseCommentMessage(body shared.Row) CommentMessage {
	msg := CommentMessage{
		RequestID: CommentID(body["request_id"]),
		Body:      strings.TrimSpace(shared.Characters(body["body"], "评论内容", 1, 2000)),
		Mentions:  []string{},
	}
	if msg.Body == "" {
		shared.Fail(http.StatusBadRequest, "请输入评论内容")
	}
	if body["mention_ids"] == nil {
		return msg
	}
	list, ok := body["mention_ids"].([]any)
	if !ok || len(list) > 20 {
		shared.Fail(http.StatusBadRequest, "单条评论最多可提及 20 位成员")
	}
	seen := map[string]bool{}
	for _, raw := range list {
		id := CommentID(raw)
		if !seen[id] {
			msg.Mentions = append(msg.Mentions, id)
			seen[id] = true
		}
	}
	sort.Strings(msg.Mentions)
	return msg
}

func ParseCommentAnchor(raw any) shared.Row {
	value, ok := raw.(map[string]any)
	if !ok {
		shared.Fail(http.StatusBadRequest, "请选择需要评论的文字")
	}
	quote := shared.Characters(value["quote"], "所选文字", 1, 500)
	if strings.TrimSpace(quote) == "" {
		shared.Fail(http.StatusBadRequest, "请选择需要评论的文字")
	}
	anchor := shared.Row{"quote": quote, "from": "", "to": ""}
	for _, key := range []string{"from", "to"} {
		if raw, ok := value[key]; ok {
			text := shared.Characters(raw, "协同选区位置", 0, 1024)
			if text != "" {
				b, err := base64.StdEncoding.DecodeString(text)
				if err != nil || len(b) == 0 {
					shared.Fail(http.StatusBadRequest, "协同选区位置无效")
				}
			}
			anchor[key] = text
		}
	}
	for _, key := range []string{"start", "end", "epoch"} {
		if raw, ok := value[key]; ok {
			number, ok := raw.(json.Number)
			n, err := number.Int64()
			if !ok || err != nil || n < 0 || n > 9007199254740991 {
				shared.Fail(http.StatusBadRequest, "评论选区位置无效")
			}
			anchor[key] = n
		}
	}
	hasStart, hasEnd := anchor["start"] != nil, anchor["end"] != nil
	if (anchor["from"] == "") != (anchor["to"] == "") || hasStart != hasEnd ||
		(hasStart && shared.Int64(anchor["start"]) >= shared.Int64(anchor["end"])) ||
		(!hasStart && anchor["from"] == "") {
		shared.Fail(http.StatusBadRequest, "评论选区不完整")
	}
	return anchor
}
