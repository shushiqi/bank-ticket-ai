/*
 * 聊天数据访问层（Repository）
 * conversations / messages 两张表的所有 SQLite 操作集中在此
 * 全部使用参数化 SQL（prepare + run/all），避免 SQL 注入
 */

import { db } from "../db/database.js";

// 模型上下文最多携带的最近消息条数（10 轮完整对话）
export const MAX_CONTEXT_MESSAGES = 20;

// 统一时间格式（ISO 字符串）
function now() {
  return new Date().toISOString();
}

// 数据库行 -> 对话对象
function toConversation(row) {
  if (!row) return null;

  return {
    id: row.id,
    title: row.title,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    messageCount: row.message_count ?? 0,
  };
}

// 数据库行 -> 消息对象
function toMessage(row) {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    role: row.role,
    content: row.content,
    createdAt: row.created_at,
  };
}

// 新建对话，默认标题“新建对话”，返回新建后的对话
export function createConversation(title = "新建对话") {
  const createdAt = now();
  const result = db
    .prepare(
      `INSERT INTO conversations (title, created_at, updated_at)
       VALUES (?, ?, ?)`
    )
    .run(title, createdAt, createdAt);

  return getConversationById(Number(result.lastInsertRowid));
}

// 对话列表（按最近更新时间倒序，不含消息内容；附带各对话的消息数量用于前端判断空白对话）
export function listConversations() {
  const rows = db
    .prepare(
      `SELECT c.id, c.title, c.created_at, c.updated_at,
              (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) AS message_count
       FROM conversations c
       ORDER BY c.updated_at DESC, c.id DESC`
    )
    .all();

  return rows.map(toConversation);
}

// 根据对话 ID 查询，不存在返回 null
export function getConversationById(id) {
  const row = db
    .prepare(
      `SELECT id, title, created_at, updated_at
       FROM conversations WHERE id = ?`
    )
    .get(id);

  return toConversation(row);
}

// 对话的全部消息（按创建时间正序）
export function getMessagesByConversation(conversationId) {
  const rows = db
    .prepare(
      `SELECT id, conversation_id, role, content, created_at
       FROM messages
       WHERE conversation_id = ?
       ORDER BY created_at ASC, id ASC`
    )
    .all(conversationId);

  return rows.map(toMessage);
}

// 当前对话最近的历史消息（按时间正序，最多 limit 条）
export function getRecentMessages(conversationId, limit = MAX_CONTEXT_MESSAGES) {
  const rows = db
    .prepare(
      `SELECT id, conversation_id, role, content, created_at
       FROM messages
       WHERE conversation_id = ?
       ORDER BY created_at DESC, id DESC
       LIMIT ?`
    )
    .all(conversationId, limit);

  return rows.reverse().map(toMessage);
}

// 保存消息（role: user / assistant），返回保存后的消息
export function saveMessage(conversationId, role, content) {
  const createdAt = now();
  const result = db
    .prepare(
      `INSERT INTO messages (conversation_id, role, content, created_at)
       VALUES (?, ?, ?, ?)`
    )
    .run(conversationId, role, content, createdAt);

  const row = db
    .prepare(
      `SELECT id, conversation_id, role, content, created_at
       FROM messages WHERE id = ?`
    )
    .get(Number(result.lastInsertRowid));

  return toMessage(row);
}

// 更新对话标题（仅首次发送消息时调用一次）
export function updateConversationTitle(id, title) {
  db.prepare("UPDATE conversations SET title = ? WHERE id = ?").run(title, id);
}

// 更新对话的最近更新时间
export function touchConversation(id) {
  db.prepare("UPDATE conversations SET updated_at = ? WHERE id = ?").run(
    now(),
    id
  );
}

// 删除对话及其全部消息（事务保证一致性），成功返回 true，不存在返回 false
export function deleteConversation(id) {
  db.exec("BEGIN");
  try {
    db.prepare("DELETE FROM messages WHERE conversation_id = ?").run(id);
    const result = db.prepare("DELETE FROM conversations WHERE id = ?").run(id);
    db.exec("COMMIT");
    return result.changes > 0;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
