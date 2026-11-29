# 短信验证登录接入可行性分析

本文基于当前仓库源码整理，结论：**技术上可行，但不是“只加一个登录接口”级别的改动**。现有账号密码登录、会话/JWT 体系可以复用，但需要新增手机号唯一性、验证码生命周期、短信服务商抽象、迁移策略和前端交互。若目标是生产级短信登录，主要工作量在安全、迁移和第三方服务合规，而不是 Go/Vue 代码本身。

## 1. 当前认证架构

- 后端入口：`internal/app/app.go` → `internal/router/router.go` → `internal/handler/auth.go` → `internal/service/auth.go` → `internal/repository/auth.go`。
- 认证方式：`account + password`，密码使用 Argon2id。
- 会话模型：登录成功后创建 `auth_sessions` 记录，签发 15 分钟 Access JWT，并通过 HttpOnly Cookie 保存 14 天 Refresh Token。
- 受保护请求同时校验 JWT 和数据库会话；删除会话后旧 JWT 立即失效。
- 用户表 `users` 已有 `phone varchar(32)` 字段，但：
  - 可为空；
  - 不唯一；
  - 不记录是否已验证；
  - 仅作为资料字段，不参与登录。
- 前端已有 `LoginPage` / `RegisterPage` / `LoginForm`，登录 API 在 `web/src/service/api/auth-api.ts`。

## 2. 可复用能力

| 能力 | 现有实现 | 可复用程度 |
| --- | --- | --- |
| 会话/JWT 签发 | `service.createSession` / `issueAccess` | 高，短信登录验证通过后可直接复用 |
| 事务 | `service.tx` / `repository.Transaction` | 高 |
| 限流 | `security.Limiter` | 中，内存级，适合单实例；多实例需 Redis |
| HTTP 客户端 | Go 标准库 `net/http` | 高，可调用短信服务商 REST API |
| 配置加载 | `config.Env` / `.env` | 高，新增 `SMS_*` 环境变量即可 |
| 前端会话状态 | `auth-session.ts` | 高，登录成功后的 `acceptSession` 可复用 |
| 数据库初始化 | `database.Initialize` 只创建缺失表 | 低，无法为已有表新增列 |

## 3. 主要缺口

1. **没有验证码数据模型**：需要新增验证码/挑战表，记录手机号、用途、过期时间、尝试次数、消费状态、IP 等。
2. **手机号不是登录标识**：`users.phone` 可空且不唯一；若直接作为登录键，需要唯一索引和迁移。
3. **账号与密码强约束**：注册要求 `account` 8–64 字符、`password` 10–128 字符；短信登录用户不一定有密码。需要决定是自动生成账号/密码，还是允许手机号账号与空密码。
4. **没有短信服务商集成**：需要 provider 抽象、配置、错误处理、重试与超时。
5. **没有数据库迁移机制**：`schema.sql` 仅 `CREATE TABLE IF NOT EXISTS`，现有库不会自动新增列/索引。需要手工 SQL 或引入迁移工具。
6. **没有测试**：当前仓库无 Go/Vue 测试，新增认证路径风险较高。

## 4. 产品策略选项

### 选项 A：短信验证码作为唯一登录方式

- 用户输入手机号 + 验证码，验证通过后直接登录/注册。
- 优点：体验统一。
- 缺点：需处理自动注册、昵称生成、账号生成；放弃密码找回等传统流程；风险最高。

### 选项 B：密码登录与短信登录并存（推荐）

- 登录页提供“密码登录 / 短信登录”切换。
- 已有账号可通过手机号绑定后用短信登录；未绑定手机号的账号仍用密码。
- 新用户可选择注册账号或手机号快捷注册。
- 优点：渐进式、兼容现有用户。
- 缺点：前端和后端分支更多。

### 选项 C：短信仅用于手机号验证，不直接登录

- 短信验证码用于绑定/验证手机号，登录仍使用账号密码。
- 优点：改动最小、风险最低。
- 缺点：不满足“短信验证登录”目标。

## 5. 推荐数据模型

### 5.1 用户表调整

```sql
ALTER TABLE users
  ADD COLUMN phone_verified tinyint(1) NOT NULL DEFAULT 0,
  ADD UNIQUE KEY uq_users_phone (phone);
```

注意：现有重复手机号需要先清理；空手机号在 MySQL 唯一索引中允许多个空字符串，通常可接受，但若希望“未绑定”不占唯一键，可使用 `NULL` 而非空字符串。当前 schema 使用空字符串，迁移前需评估。

### 5.2 验证码表

```sql
CREATE TABLE sms_verification_codes (
  id char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  phone varchar(32) NOT NULL,
  purpose enum('login','register','bind_phone') NOT NULL,
  code_hash char(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  expires_at datetime NOT NULL,
  consumed_at datetime DEFAULT NULL,
  attempt_count int unsigned NOT NULL DEFAULT 0,
  request_ip varchar(64) NOT NULL DEFAULT '',
  created_at datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_sms_phone_purpose (phone, purpose, created_at),
  KEY idx_sms_expiry (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
```

可选增加 `sms_send_logs` 用于审计和风控。

## 6. 后端接口设计

建议新增公开路由：

```text
POST /api/auth/sms/send     {phone, purpose} -> {success:true, retryAfter?}
POST /api/auth/sms/login    {phone, code} -> {accessToken, expiresIn, user}
POST /api/auth/sms/register {phone, code, name?} -> {accessToken, expiresIn, user}
```

或合并为：

```text
POST /api/auth/sms/verify {phone, code, purpose} -> Session
```

建议保持与现有 `writeSession` 一致的响应结构，以便前端复用。

服务层关键流程：

1. 校验手机号格式（复用/扩展 `phonePattern`）。
2. 检查发送频率：同一手机号 N 分钟内最多 M 次；同一 IP 限制。
3. 生成 6 位数字验证码，使用加密随机数。
4. 存储 `SHA-256(code + pepper)`，不存明文。
5. 调用短信服务商发送。
6. 验证时：
   - 查找未消费且未过期的最新验证码；
   - 原子递增尝试次数；
   - 超过尝试次数则作废；
   - 使用常量时间比较哈希；
   - 成功后标记 `consumed_at`；
   - 查找或创建用户；
   - 调用现有 `createSession`。

## 7. 短信服务商抽象

建议定义接口：

```go
type SMSProvider interface {
    SendVerification(ctx context.Context, phone, code string) error
}
```

实现：

- `MockProvider`：开发/测试环境打印或记录验证码。
- `AliyunProvider` / `TencentProvider` / `TwilioProvider`：通过 HTTP 调用 REST API。

配置示例：

```env
SMS_PROVIDER=mock
SMS_ACCESS_KEY=...
SMS_ACCESS_SECRET=...
SMS_SIGN_NAME=...
SMS_TEMPLATE_CODE=...
SMS_CODE_TTL=300
SMS_CODE_LENGTH=6
SMS_SEND_LIMIT_PHONE=5
SMS_SEND_LIMIT_IP=20
```

国内短信服务通常需要企业资质、签名和模板审核；这是上线的主要外部阻塞，不是代码阻塞。

## 8. 安全与限流

- 验证码有效期建议 5 分钟。
- 单个验证码最多 5 次尝试；失败后作废并要求重新发送。
- 发送频率：
  - 同一手机号：60 秒内 1 次，10 分钟内 5 次，24 小时内 20 次。
  - 同一 IP：10 分钟内 20 次。
- 验证接口：
  - 同一手机号：10 分钟内 10 次。
  - 同一 IP：10 分钟内 50 次。
- 验证码必须哈希存储；日志不得打印验证码。
- 接口响应避免泄露“手机号是否存在”；发送成功返回统一消息。
- 自动注册时，需生成唯一 `account`（可使用手机号）和随机密码哈希，或允许 `password_hash` 为空。推荐新增 `auth_method` 字段，区分 `password` / `sms`，SMS 用户的密码哈希为随机不可用值。
- 手机号应规范化为 E.164；当前 `phonePattern` 允许空格、括号等，发送前需转换。

## 9. 前端改造

- `LoginForm.vue`：增加登录方式切换（密码 / 短信），短信模式显示手机号输入、验证码输入、发送按钮与倒计时。
- `RegisterPage.vue`：可选手机号注册流程。
- `auth-api.ts`：新增 `sendSms`、`smsLogin`、`smsRegister`。
- `utils/auth.ts`：手机号校验与验证码格式校验。
- 需要处理：
  - 发送按钮冷却；
  - 验证码输入自动聚焦；
  - 错误提示；
  - 与现有 `expectedUser` 重新登录逻辑兼容。

## 10. 迁移与部署

当前数据库初始化只创建缺失表，不执行列/索引迁移。接入短信登录需要：

1. 在部署文档中提供手工 SQL 迁移脚本。
2. 或引入轻量迁移机制（例如启动时执行 `migrations/*.sql`，记录已执行版本）。
3. 对已有重复手机号提供清理脚本。
4. 在 `database.Check` 中增加新表/列检查（可选）。

如果继续使用现有初始化方式，必须明确：新字段不会自动添加到已有数据库。

## 11. 工作量估算

| 阶段 | 内容 | 估算 |
| --- | --- | --- |
| 需求与策略 | 确认自动注册、账号生成、provider 选型 | 2–3 天 |
| 数据库 | 迁移脚本、唯一手机号、验证码表 | 2–3 天 |
| 后端核心 | provider 抽象、发送/验证、用户查找/创建、限流 | 5–7 天 |
| 前端 | 登录切换、验证码交互、注册流程 | 3–5 天 |
| 安全与审计 | 防刷、日志、监控、告警 | 3–5 天 |
| 测试与联调 | 单元/集成/E2E、provider 沙箱 | 5–7 天 |
| 合规与上线 | 短信签名/模板审核、成本评估 | 视 provider 而定 |

合计：约 3–5 周工程时间，外加短信服务商审核周期。

## 12. 主要风险

1. **国内短信合规**：需要企业资质、签名与模板审核，个人/开源项目可能无法直接开通。
2. **账号体系冲突**：`account` 强制 8–64 字符，手机号可作为账号，但国际号码长度和字符集需要谨慎处理。
3. **迁移风险**：现有 `phone` 字段可空且不唯一，直接加唯一索引可能失败。
4. **安全风险**：验证码低熵，若无限流或日志泄露，极易被暴力破解。
5. **多实例限流**：当前 `security.Limiter` 仅进程内内存，多实例部署下限流失效。
6. **运维成本**：短信费用、失败重试、provider SLA。

## 13. 推荐路线

1. 先确认产品策略：推荐选项 B（密码 + 短信并存），并决定是否允许手机号快捷注册。
2. 先做最小可行版本：
   - 新增验证码表；
   - MockProvider；
   - `POST /auth/sms/send` 与 `POST /auth/sms/login`；
   - 前端短信登录 tab；
   - 基础限流与验证码哈希。
3. 验证通过后再接入真实 provider，并补齐迁移脚本、审计、监控。
4. 保留密码登录作为兜底，避免短信服务故障导致全体用户无法登录。

## 14. 结论

这个项目**可以接入短信验证登录**，并且现有认证框架（会话、JWT、限流、前端会话状态）有较高复用价值。但要达到生产可用，必须补足手机号唯一性、验证码生命周期、短信 provider、迁移脚本和风控。建议先以 Mock provider 做最小可行版本，再逐步接入真实短信服务。
