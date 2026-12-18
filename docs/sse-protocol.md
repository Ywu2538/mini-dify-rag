# SSE Event Frame Protocol

## 响应头与断连止损
- `Content-Type: text/event-stream; charset=utf-8`
- `Cache-Control: no-cache`
- 后端必须监听客户端断连（`req.on('close')` / `AbortSignal`）并立即中止上游模型流式调用。
- 跨租户访问在建流前由鉴权中间件拦截，直接返回 `403` 或 `404`。

## 严格事件帧顺序（每帧以 `\n\n` 结束）
```text
event: citations
data: [{"num":1,"doc":"rag-architecture.md","charStart":142,"charEnd":298,"rrf":0.0328}]

event: delta
data: {"text":"系统并行执行向量召回与全文检索并用 RRF 融合排序 [1]。"}

event: done
data: {"latencyMs":38,"abstained":false}
```

## 低分诚实拒答帧
当最高融合分 `RRF < 0.015` 或知识库为空时，首帧 `citations` 必须为空数组 `[]`，`delta` 明确告知知识库无可靠依据，禁止编造角标。
