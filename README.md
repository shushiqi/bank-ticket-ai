# Bank Ticket AI

一个基于 Vue 3 和 LangChain.js 开发的银行业务工单智能助手，接入中国电信 Xing4.1 模型，主要用于尝试大模型在银行业务场景中的应用。

## 主要功能

- **工单分析**：输入工单内容，AI 自动分析问题类型、优先级、客户情绪，并给出处理建议。
- **工单管理**：支持工单保存、查询、删除和重新分析。
- **AI 聊天**：支持多轮对话，可以新建、切换和删除聊天记录。
- **上下文记忆**：保存聊天历史，让 AI 能结合之前的对话继续回答。
- **流式输出**：AI 回复逐步显示，支持手动停止生成。

## 技术栈

- 前端：Vue 3、Element Plus、Vite
- 后端：Node.js、Express
- AI框架：LangChain.js
- 数据库：SQLite

## 项目运行

需要先准备 Node.js 24+，并配置 ai 的 API Key。

### 1. 启动后端

```bash
cd server
npm install
```

在 `server` 目录下创建 `.env` 文件：

```env
PORT=3000
XING_API_KEY=你的API_KEY
XING_BASE_URL=你的ai url
XING_MODEL=你的ai模型
```

启动：

```bash
npm run dev
```

### 2. 启动前端

另开一个终端：

```bash
cd web
npm install
npm run dev
```

启动后访问终端显示的本地地址即可。

## 项目结构

```text
bank-ticket-ai
├── server    # 后端服务
└── web       # 前端项目
```

