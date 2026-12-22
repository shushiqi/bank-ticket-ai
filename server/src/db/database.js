/*
 * SQLite 数据库连接与表结构初始化
 * 数据库文件：server/data/tickets.db（首次启动自动创建）
 */

import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// 确保数据目录存在
const dataDir = path.join(__dirname, "..", "..", "data");
fs.mkdirSync(dataDir, { recursive: true });

// 打开数据库（文件不存在时自动创建；DB_PATH 仅供测试隔离使用，生产环境固定使用默认文件）
export const db = new DatabaseSync(process.env.DB_PATH || path.join(dataDir, "tickets.db"));

// 初始化数据表（已存在则跳过）
db.exec(`
  CREATE TABLE IF NOT EXISTS tickets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    content TEXT NOT NULL,
    category TEXT,
    priority TEXT,
    emotion TEXT,
    summary TEXT,
    system TEXT,
    department TEXT,
    suggestions TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`);

// 聊天对话表（已存在则跳过，支持重复启动）
db.exec(`
  CREATE TABLE IF NOT EXISTS conversations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    conversation_id INTEGER NOT NULL,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_messages_conversation_id
    ON messages (conversation_id);
`);

// AI 执行日志表（已存在则跳过，幂等初始化，重复启动不会破坏数据）
db.exec(`
  CREATE TABLE IF NOT EXISTS ai_runs (
    id TEXT PRIMARY KEY,
    conversation_id TEXT,
    request_type TEXT NOT NULL DEFAULT 'chat'
      CHECK (request_type IN ('chat', 'ticket_analysis', 'rag')),
    model_name TEXT,
    status TEXT NOT NULL DEFAULT 'running'
      CHECK (status IN ('running', 'success', 'error', 'cancelled')),
    input TEXT,
    output TEXT,
    error_message TEXT,
    started_at TEXT NOT NULL,
    finished_at TEXT,
    duration_ms INTEGER,
    metadata TEXT
  );

  CREATE TABLE IF NOT EXISTS ai_run_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id TEXT NOT NULL,
    event_type TEXT NOT NULL,
    event_name TEXT NOT NULL,
    content TEXT,
    duration_ms INTEGER,
    created_at TEXT NOT NULL,
    FOREIGN KEY (run_id) REFERENCES ai_runs (id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_ai_runs_conversation_id
    ON ai_runs (conversation_id);
  CREATE INDEX IF NOT EXISTS idx_ai_runs_request_type
    ON ai_runs (request_type);
  CREATE INDEX IF NOT EXISTS idx_ai_runs_status
    ON ai_runs (status);
  CREATE INDEX IF NOT EXISTS idx_ai_runs_started_at
    ON ai_runs (started_at);
  CREATE INDEX IF NOT EXISTS idx_ai_run_events_run_id
    ON ai_run_events (run_id);
  CREATE INDEX IF NOT EXISTS idx_ai_run_events_created_at
    ON ai_run_events (created_at);
`);

// 启用外键约束（删除 Run 时级联删除 Events；同时 Repository 中也做了显式级联删除，双保险）
db.exec("PRAGMA foreign_keys = ON;");
