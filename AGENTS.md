# AGENTS.md — SuperUnknown 项目实战教学协作规范

本仓库是 **SuperUnknown 项目实战课程 #1（迷你版 Dify / RAGFlow）** 的独立项目模板仓，供学员配合 Cursor / Claude Code / Codex / Antigravity 等 AI Agent 逐步完成工程开发与自动化验收。

## 强制协作红线（任何 AI Agent 必须严格遵守）

1. **严禁越步一把梭**
   - 每次只协助学员完成其明确指定的**当前模块与当前 Step**（例如 `database-design step 1`）。
   - 未经明确要求，禁止一次性写完整个模块、后续模块或其他无关文件。
2. **严禁篡改验收脚本与工作流**
   - 绝对禁止修改 `checks/` 目录、`.github/workflows/course-check.yml`、`.workflow/course-check.yml` 或 `course-pipeline.yaml` 来“凑绿灯”。
   - CI 会校验 `checks/verify.mjs` 的 SHA-256 指纹，任何修改都会触发安全拦截。
3. **严守企业级安全与工程红线**
   - **多租户隔离**：所有知识库读写与检索必须按服务端认证上下文的 `userId` + `kbId` 过滤，绝不信任前端传入的 `userId`。
   - **XSS 防护**：前端渲染知识库原文与模型输出严禁使用 `dangerouslySetInnerHTML`、`innerHTML` 或 `v-html`。
   - **幂等与事务**：SQL 迁移必须使用 `IF NOT EXISTS`；文档入库按 `(userId, kbId, contentSha256)` 去重并在单事务内原子写入分块。
   - **零密钥入库**：所有密钥走环境变量，测试与 CI 默认使用 `MOCK_LLM=true` 离线确定性模式。
4. **交付后必须引导学员 Review 与验证**
   - 每次修改完成后，简明列出关键 `git diff` 审阅要点与 1 条核心设计取舍。
   - 引导学员运行当前步骤对应的黑盒校验命令（`node checks/verify.mjs <module> --step=<k>`），终端 `PASS` 且人工审阅通过后再执行本步原子 `git commit`。
