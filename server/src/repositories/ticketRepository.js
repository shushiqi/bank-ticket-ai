/*
 * 工单数据访问层（Repository）
 * 所有 SQLite 操作集中在此，Express 路由不直接写 SQL
 * 全部使用参数化 SQL（prepare + run/all），避免 SQL 注入
 */

import { db } from "../db/database.js";

// 统一时间格式（ISO 字符串）
function now() {
  return new Date().toISOString();
}

// 数据库行 -> 工单详情对象
function toDetail(row) {
  if (!row) return null;

  let suggestions = [];
  try {
    suggestions = JSON.parse(row.suggestions || "[]");
  } catch {
    suggestions = [];
  }

  return {
    id: row.id,
    content: row.content,
    category: row.category,
    priority: row.priority,
    emotion: row.emotion,
    summary: row.summary,
    system: row.system,
    department: row.department,
    suggestions,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// 数据库行 -> 工单列表项
function toListItem(row) {
  return {
    id: row.id,
    summary: row.summary,
    category: row.category,
    priority: row.priority,
    emotion: row.emotion,
    createdAt: row.created_at,
  };
}

// 保存工单（AI 分析成功后调用），返回保存后的完整工单
export function saveTicket(content, analysis) {
  const createdAt = now();
  const result = db
    .prepare(
      `INSERT INTO tickets
        (content, category, priority, emotion, summary, system, department, suggestions, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      content,
      analysis.category,
      analysis.priority,
      analysis.emotion,
      analysis.summary,
      analysis.system,
      analysis.department,
      JSON.stringify(analysis.suggestions || []),
      createdAt,
      createdAt
    );

  return getTicketById(Number(result.lastInsertRowid));
}

// 工单列表（按创建时间倒序）
export function listTickets() {
  const rows = db
    .prepare(
      `SELECT id, summary, category, priority, emotion, created_at
       FROM tickets
       ORDER BY created_at DESC, id DESC`
    )
    .all();

  return rows.map(toListItem);
}

// 根据工单 ID 查询详情，不存在返回 null
export function getTicketById(id) {
  const row = db.prepare("SELECT * FROM tickets WHERE id = ?").get(id);
  return toDetail(row);
}

// 根据工单 ID 删除，成功返回 true，不存在返回 false
export function deleteTicket(id) {
  const result = db.prepare("DELETE FROM tickets WHERE id = ?").run(id);
  return result.changes > 0;
}

// 更新工单分析结果（重新分析），工单不存在返回 null
export function updateTicketAnalysis(id, analysis) {
  const result = db
    .prepare(
      `UPDATE tickets
       SET category = ?, priority = ?, emotion = ?, summary = ?,
           system = ?, department = ?, suggestions = ?, updated_at = ?
       WHERE id = ?`
    )
    .run(
      analysis.category,
      analysis.priority,
      analysis.emotion,
      analysis.summary,
      analysis.system,
      analysis.department,
      JSON.stringify(analysis.suggestions || []),
      now(),
      id
    );

  if (result.changes === 0) return null;
  return getTicketById(id);
}
