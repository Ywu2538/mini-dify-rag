# Mini-Dify / RAGFlow — SuperUnknown 项目实战独立模板仓

> 本仓库为独立实战项目模板仓（与 `SuperUnknown` / `SuperUnknownCourses` / `FoundMyJob` 代码仓库完全解耦）。
> - GitHub 主仓：`https://github.com/SuperUnknown-Projects/mini-dify-rag`
> - Gitee 镜像（预留）：`https://gitee.com/superunknown-projects/mini-dify-rag`

## 快速开始（按模块渐进实战）

1. 先 Fork 本仓库到你的个人 GitHub（或 Gitee）账号，再克隆到本地：
   ```bash
   git clone <your-fork-url> && cd mini-dify-rag
   ```
2. 在 SuperUnknown 课程页打开目标模块，切到对应的起点分支（如 `shared/database-design-start` 或 `be-ts/rag-ingest-start`）：
   ```bash
   git checkout shared/database-design-start
   ```
3. 写入个人归属校验码 `.su-verify` 并做起点提交：
   ```bash
   printf '%s\n' 'SU-XXXXXX' > .su-verify
   git add .su-verify && git commit -m "chore(database-design): bind .su-verify ownership token"
   ```
4. **每完成一步**，运行该步黑盒校验（`PASS` 再提交本步原子 Commit）：
   ```bash
   node checks/verify.mjs <module-id> --step=1
   node checks/verify.mjs <module-id> --step=2
   node checks/verify.mjs <module-id> --step=3
   ```
5. 全模块跑通后，运行整模块自检并推送触发 GitHub Actions 自动判题：
   ```bash
   node checks/verify.mjs <module-id>
   git push -u origin HEAD
   ```

## 分支结构与多技术栈扩展约定

- `main`：完整参考实现（TypeScript/Node ESM + React + Docker + CI，全部 11 模块全绿）。
- 架构/基建/验收通用分支：`shared/<module>-start` → `shared/<module>-solution`。
- 后端多语言分支（共用同一套 OpenAPI + SSE 黑盒契约）：
  - `be-ts/*`（已就绪）：Node 22+ ESM / TypeScript
  - `be-java/*`（扩展槽位）：JDK 21 + Spring Boot 3
  - `be-py/*`（扩展槽位）：Python 3.12 + FastAPI
  - `be-go/*`（扩展槽位）：Go 1.23 + Gin + pgx
- 前端多框架分支：
  - `fe-react/*`（已就绪）：React 19 + TypeScript
  - `fe-vue/*`（扩展槽位）：Vue 3.5 + TypeScript

## AI Agent 辅助开发说明

根目录内置教学版 [`AGENTS.md`](./AGENTS.md)。使用 Cursor / Claude Code / Codex / Antigravity 时，只需告诉它当前模块与步号（可直接复制课程页里的限定范围指令），Agent 会遵守单步边界且不改动 `checks/` 测试脚本。
