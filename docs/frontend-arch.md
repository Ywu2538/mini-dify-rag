# Frontend Architecture

## 1. 组件树与三栏响应式布局
```text
AppShell (h-full grid grid-cols-1 lg:grid-cols-[224px_minmax(0,1fr)_256px])
├── Sidebar (NewChatButton, ThreadList, KbDocList)           # 桌面 224px，移动端收进抽屉
├── ChatCanvas (flex-1 min-h-0 overflow-hidden)              # 内部滚动消息流 + 底部固定 StreamComposer
│   ├── MessageList (min-h-0 flex-1 overflow-y-auto)
│   ├── CitationBadge ([1] [2] 可点击引用角标)
│   └── StreamComposer (shrink-0 固定底部输入区)
└── CitationDrawer ({ docName, fullText, charStart, charEnd, excerpt })
```

## 2. 受控 Props 边界
- `CitationDrawer` 保持纯受控展示组件，仅接收 `{ docName, fullText, charStart, charEnd, excerpt }`，不直接耦合请求逻辑。
- `ChatCanvas` 强制设置 `min-h-0` 与内部 `overflow-y-auto`，避免多轮消息把底部输入框顶出视口。

## 3. 安全渲染与无障碍规范
- **XSS 防护红线**：严禁使用 `dangerouslySetInnerHTML`、`innerHTML` 或 `v-html` 渲染知识库原文与模型回答；引用高亮必须按 `charStart / charEnd` 切分为 `[before, match, after]` 纯文本子节点并用 `<mark>` 包裹。
- **无障碍规范**：所有图标按钮（发送、停止生成、切换侧栏、关闭引用抽屉）必须提供清晰的 `aria-label`。
