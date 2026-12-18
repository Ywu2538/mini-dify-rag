# Chat & Upload State Machine

## 1. 流式对话四态转换
- `idle` --(submit question)--> `streaming`：创建新 `AbortController`，禁用重复发送并切换按钮为红色「停止生成」。
- `streaming` --(click stop / AbortError)--> `aborted`：触发 `abort()`，**保留已流式输出的全部部分文本**，不弹出错误提示。
- `streaming` --(SSE done)--> `idle`：结束流式光标，解锁回答中的 `[1][2]` 引用角标点击联动。
- `streaming` --(network failure / HTTP 5xx)--> `error`：保留用户输入内容并展示「重试」按钮。

## 2. 文档上传状态机
- `ready` -> `validating`（校验 `<= 10MB` 与 `.md/.txt`）-> `uploading` -> `indexed` / `deduplicated` / `failed`。
