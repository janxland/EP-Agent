# 全部测试入库 SQLite — 实现报告

## 改动范围

### Backend (`minimax/backend/main.py`)

**新增 SQLite 数据库**：
- 自动创建 `backend/data/minimax.db`（WAL 模式）
- 两张表：`chat_messages`（id, role, content, created_at）和 `runs`（id, capability, label, status, started_at, completed_at）
- 在 `lifespan` 启动时自动 `init_db()`

**新增 7 个 REST API 端点**（`/api/` 前缀）：

| 方法 | 路径 | 功能 |
|------|------|------|
| GET | `/api/chat/messages` | 获取所有聊天消息 |
| POST | `/api/chat/messages` | 保存一条消息 |
| DELETE | `/api/chat/messages` | 清空所有消息 |
| GET | `/api/runs` | 获取所有运行记录 |
| POST | `/api/runs` | 保存一条运行记录 |
| PUT | `/api/runs/{id}` | 更新运行状态/完成时间 |
| DELETE | `/api/runs` | 清空所有运行记录 |

### Frontend (`minimax/frontend`)

**新文件 `src/shared/api/domains/persistence.ts`**：
封装所有持久化 API 调用（`loadMessages`, `saveMessage`, `loadRuns`, `saveRun`, `updateRun`, `clearMessages`, `clearRuns`）

**改造 `src/state/console-store.ts`**：
- 新增 `ready` 状态和 `hydrate()` 方法（页面启动时从后端加载数据）
- `addChatMessage` / `clearChat` / `addRun` / `finishRun` 在更新本地状态前先异步写入 SQLite
- 所有持久化采用 Fire & Forget 模式，不影响 UI 响应速度

**改造 `src/features/text/text-playground.tsx`**：
- 组件挂载时调用 `hydrate()` 恢复历史数据
- 刷新页面后聊天记录和运行记录自动保留

## 数据流

```
用户发送消息
  → store.addRun() → POST /api/runs (SQLite) + 本地状态更新
  → streamTextChat() → SSE 流式输出
  → store.addMessage() → POST /api/chat/messages (SQLite) + 本地状态更新
  → store.finishRun() → PUT /api/runs/{id} (SQLite) + 本地状态更新

页面刷新
  → useEffect → store.hydrate()
  → GET /api/chat/messages + GET /api/runs (从 SQLite 恢复)
  → 渲染历史数据
```

## 验证

- `tsc --noEmit` — TypeScript 编译通过，零错误
- Python AST 语法检查通过 ✅
