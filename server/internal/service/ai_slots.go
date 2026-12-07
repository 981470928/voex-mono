package service

import (
	"net/http"
	"sync"
	"sync/atomic"

	"voex-server/internal/shared"
)

// One in-flight request per user session keeps a conversation ordered, while a
// small per-user total lets parallel tabs and conversations proceed without
// draining a saved API key without bound.
// 每个会话同时只保留一个在途请求以保证对话有序；账号级总并发上限很小，
// 既允许多标签页、多会话并行，也避免无限制地消耗账号保存的密钥。
const aiConcurrentPerUser = 3

// Per-user counters stay resident: deleting one on zero would race with a
// concurrent LoadOrStore and briefly undercount the limit.
// 计数器按用户常驻：归零即删除会与并发的 LoadOrStore 竞争，短暂少计并发数。
type aiSlots struct {
	sessions sync.Map
	users    sync.Map
}

// acquire reserves the session slot and counts it against the per-user total.
// It panics with 429 through shared.Fail when either limit is reached, after
// releasing any partial state, so callers defer only the returned function.
// acquire 占用会话槽位并计入账号总数；任一超限时先撤销已占状态再以 429 panic，
// 调用方只需 defer 返回的释放函数。
func (slots *aiSlots) acquire(user, session, active, tooMany string) func() {
	key := user + "\x00" + session
	if _, loaded := slots.sessions.LoadOrStore(key, true); loaded {
		shared.Fail(http.StatusTooManyRequests, active)
	}
	counter, _ := slots.users.LoadOrStore(user, new(atomic.Int32))
	count := counter.(*atomic.Int32)
	if count.Add(1) > aiConcurrentPerUser {
		slots.sessions.Delete(key)
		count.Add(-1)
		shared.Fail(http.StatusTooManyRequests, tooMany)
	}
	return func() {
		slots.sessions.Delete(key)
		count.Add(-1)
	}
}
