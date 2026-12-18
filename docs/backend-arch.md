# Backend Layered Architecture & Rate Limiting

## 1. 四层单向依赖架构（禁止跨层反向依赖）
```text
HTTP Router + Auth / RateLimit Middleware   (server/index.mjs)
  └──> Use-Case Services                    (server/routes/documents.mjs, server/routes/chat.mjs)
         ├──> Pure RAG Engine               (server/rag/chunker.mjs, server/rag/rrf.mjs)
         └──> Tenant Repository             (PostgreSQL 17 + pgvector / MemoryStore)
```

- **入口中间件层（Router + Auth + RateLimit）**：解析请求、执行服务端鉴权并注入 `req.userId`、按用户限流并校验基础请求格式；不承载业务算法与 SQL。
- **业务编排层（Services）**：编排多租户归属校验、文档去重与事务入库、低分诚实拒答与 SSE 断连止损推流。
- **纯函数算法层（Pure RAG Engine）**：零 I/O 副作用的 `splitChunks` 与 `mergeRrf`，支持毫秒级单元测试与多后端复用。
- **租户仓储层（Tenant Repository）**：封装原子事务与强制带 `(user_id, kb_id)` 过滤的向量/全文检索查询。

## 2. 鉴权与限流策略
- **多租户鉴权**：`user_id` 只能由服务端认证中间件从会话或 Token 注入到 `req.userId`，严禁读取前端请求体/查询参数透传的 `userId`；跨租户访问返回 `403` 或 `404`。
- **请求限流**：按 `user_id` 维度限流，`/api/kb/{id}/chat` 上限 `30 req/min`、`/api/kb/{id}/documents` 上限 `10 req/min`，超限统一返回 HTTP `429`（`RATE_LIMITED`）。
