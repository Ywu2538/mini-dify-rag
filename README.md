# Mini-Dify / RAGFlow — SuperUnknown 项目实战独立模板仓

> 本仓库采用**极速 2 分支模板模型**（与 `SuperUnknown` / `SuperUnknownCourses` / `FoundMyJob` 完全解耦）：
> - **`main`（默认分支）**：干净的全项目起点骨架，点右上角 **Use this template**（无需勾选 `Include all branches`）**1～2 秒即可生成你的个人仓库，且 GitHub Actions 默认自动开启**。
> - **`solution`（参考答案分支）**：仅留在官方仓用于 CI 自证（12/12 绿灯）与复盘对照 Diff，不随模板复制到学员仓库。
> - GitHub 主仓：`https://github.com/Ywu2538/mini-dify-rag`（内置 `.github/workflows/course-check.yml`）
> - Gitee 国内镜像：`https://gitee.com/superunknown-projects/mini-dify-rag`（内置 Gitee Go `.workflow/course-check.yml`，国内直连免翻墙）

## 快速开始（单仓库一路攒满 12/12 绿灯）

1. **GitHub 路线**：点击 **Use this template → Create a new repository**（直接创建，无需勾选 `Include all branches`）；  
   **Gitee 国内路线**：点击右上角 **Fork** 到个人空间，并在仓库「流水线 / Gitee Go」开启 `.workflow/course-check.yml`。
2. 克隆你的个人仓库并切出第 1 个模块的功能分支：
   ```bash
   git clone https://github.com/<你的用户名>/mini-dify-rag.git && cd mini-dify-rag
   git checkout -b feat/product-spec
   ```
3. 写入个人归属校验码 `.su-verify` 并做起点提交：
   ```bash
   printf '%s\n' 'SU-XXXXXX' > .su-verify
   git add .su-verify && git commit -m "chore(product-spec): bind .su-verify ownership token"
   ```
4. 每完成一步，运行该步黑盒校验（`PASS` 后提交原子 Commit）：
   ```bash
   node checks/verify.mjs <module-id> --step=1
   ```
5. 跑通整模块并推送触发 GitHub Actions / Gitee Go 自动判题：
   ```bash
   node checks/verify.mjs <module-id>
   git push -u origin HEAD
   ```
6. 后续模块在同一个仓库里继续开发，最终攒出一个完整、可运行、可直接写入 FoundMyJob 简历的企业级 RAG 作品仓。

## AI Agent 辅助开发说明

根目录内置教学版 [`AGENTS.md`](./AGENTS.md)。使用 Cursor / Claude Code / Codex / Antigravity 时，只需复制课程页中的限定范围指令，Agent 会遵守单步边界且不篡改 `checks/`。
