# 多语言与多框架扩展目录（黑盒契约对齐）

本仓库默认 `main` 与 `be-ts/*` / `fe-react/*` 分支采用 **Node 22+ ESM (TypeScript 兼容) + React** 跑通全链路。
以下技术栈共享同一份 [`docs/openapi.yaml`](../docs/openapi.yaml)、[`docs/sse-protocol.md`](../docs/sse-protocol.md) 与 [`db/001_init.sql`](../db/001_init.sql)，扩展时只需按分支前缀落盘即可复用同一套黑盒 CI 验收：

| 目录 / 分支前缀 | 目标技术栈 | 状态 |
| --- | --- | --- |
| `be-ts/*` | TypeScript / Node 22+ | 已就绪（本仓主参考） |
| `be-java/*` | JDK 21 + Spring Boot 3.5 | 已就绪（`stacks/java/`，共用 OpenAPI/SSE 契约与黑盒校验） |
| `be-py/*` | Python 3.12 + FastAPI | 扩展槽位 |
| `be-go/*` | Go 1.23 + Gin + pgx | 扩展槽位 |
| `fe-react/*` | React 19 + TypeScript | 已就绪（本仓主参考） |
| `fe-vue/*` | Vue 3.5 + TypeScript | 扩展槽位 |
