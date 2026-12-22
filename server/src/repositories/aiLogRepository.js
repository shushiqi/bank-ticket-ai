/*
 * AI 执行日志数据访问层（Repository）
 * 只负责 ai_runs / ai_run_events 两张表的 SQLite 操作，不包含任何 AI 业务逻辑
 * 全部使用参数化 SQL（prepare + run/all/get），杜绝 SQL 注入
 */

import { db } from "../db/database.js";

// 统一时间格式（ISO 8601 字符串）
function now() {
  return new Date().toISOString();
}

// 数据库行 -> Run 摘要（列表用，不含 input/output 全文）
function toRunSummary(row) {
  if (!row) return null;

  let metadata = null;
  try {
    metadata = row.metadata ? JSON.parse(row.metadata) : null;
  } catch {
    metadata = null;
  }

  return {
    id: row.id,
    conversationId: row.conversation_id,
    requestType: row.request_type,
    modelName: row.model_name,
    status: row.status,
    input: row.input,
    output: row.output,
    errorMessage: row.error_message,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    durationMs: row.duration_ms,
    metadata,
  };
}

// 创建一次 AI 执行任务，返回 runId
export function createRun({ id, conversationId, requestType, modelName, input, metadata }) {
  const startedAt = now();
  const result = db
    .prepare(
      `INSERT INTO ai_runs
        (id, conversation_id, request_type, model_name, status, input, started_at, metadata)
       VALUES (?, ?, ?, ?, 'running', ?, ?, ?)`
    )
    .run(
      id,
      conversationId ?? null,
      requestType,
      modelName ?? null,
      input ?? null,
      startedAt,
      metadata ? JSON.stringify(metadata) : null
    );

  return result.lastInsertRowid != null ? id : null;
}

// 更新 Run（仅允许从 running 终态迁移，保证每个 Run 只有一个最终状态）
// 返回 true 表示迁移成功，false 表示 Run 已结束或不存在
export function updateRun(id, { status, output, errorMessage, metadata }) {
  const finishedAt = now();
  const duration = Date.parse(finishedAt) - Date.parse(getStartedAt(id));

  const result = db
    .prepare(
      `UPDATE ai_runs
       SET status = ?, output = ?, error_message = ?, finished_at = ?, duration_ms = ?,
           metadata = ?
       WHERE id = ? AND status = 'running'`
    )
    .run(
      status,
      output ?? null,
      errorMessage ?? null,
      finishedAt,
      Number.isFinite(duration) ? duration : null,
      metadata ? JSON.stringify(metadata) : null,
      id
    );

  return result.changes > 0;
}

// 读取 Run 的 started_at（用于计算耗时；读取失败返回当前时间兜底）
function getStartedAt(id) {
  const row = db.prepare("SELECT started_at FROM ai_runs WHERE id = ?").get(id);
  return row?.started_at || now();
}

// 根据 runId 查询 Run，不存在返回 null
export function getRunById(id) {
  return toRunSummary(db.prepare("SELECT * FROM ai_runs WHERE id = ?").get(id));
}

// 查询 Run 列表（分页 + 筛选 + 按开始时间倒序）
// params: { page, pageSize, requestType, status, conversationId, startDate, endDate }
export function listRuns(params = {}) {
  const { page, pageSize, requestType, status, conversationId, startDate, endDate } = params;

  const where = [];
  const args = [];

  if (requestType) {
    where.push("request_type = ?");
    args.push(requestType);
  }
  if (status) {
    where.push("status = ?");
    args.push(status);
  }
  if (conversationId) {
    where.push("conversation_id = ?");
    args.push(conversationId);
  }
  if (startDate) {
    where.push("started_at >= ?");
    args.push(startDate);
  }
  if (endDate) {
    where.push("started_at <= ?");
    args.push(endDate);
  }

  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";

  const total = db
    .prepare(`SELECT COUNT(*) AS count FROM ai_runs ${whereSql}`)
    .get(...args).count;

  const rows = db
    .prepare(
      `SELECT * FROM ai_runs ${whereSql}
       ORDER BY started_at DESC, rowid DESC
       LIMIT ? OFFSET ?`
    )
    .all(...args, pageSize, (page - 1) * pageSize);

  return {
    list: rows.map(toRunSummary),
    total,
    page,
    pageSize,
  };
}

// 删除 Run（显式级联删除其全部 Events，不依赖外键开关）
export function deleteRun(id) {
  db.prepare("DELETE FROM ai_run_events WHERE run_id = ?").run(id);
  const result = db.prepare("DELETE FROM ai_runs WHERE id = ?").run(id);
  return result.changes > 0;
}

// 清空全部 AI 执行日志（只操作日志两张表，不影响 conversations / messages / tickets）
export function deleteAllRuns() {
  db.prepare("DELETE FROM ai_run_events").run();
  db.prepare("DELETE FROM ai_runs").run();
}

// 记录事件（content 为对象，序列化为 JSON 存储）
export function createEvent({ runId, eventType, eventName, content, durationMs }) {
  const result = db
    .prepare(
      `INSERT INTO ai_run_events
        (run_id, event_type, event_name, content, duration_ms, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(
      runId,
      eventType,
      eventName,
      content === undefined ? null : JSON.stringify(content),
      durationMs ?? null,
      now()
    );

  return result.lastInsertRowid != null ? Number(result.lastInsertRowid) : null;
}

// 查询某次 Run 的全部事件（按发生时间、ID 顺序）
export function getEventsByRunId(runId) {
  const rows = db
    .prepare(
      `SELECT id, run_id, event_type, event_name, content, duration_ms, created_at
       FROM ai_run_events
       WHERE run_id = ?
       ORDER BY created_at ASC, id ASC`
    )
    .all(runId);

  return rows.map((row) => {
    let content = null;
    try {
      content = row.content ? JSON.parse(row.content) : null;
    } catch {
      content = row.content;
    }

    return {
      id: row.id,
      runId: row.run_id,
      eventType: row.event_type,
      eventName: row.event_name,
      content,
      durationMs: row.duration_ms,
      createdAt: row.created_at,
    };
  });
}

// Run 详情 = Run 基本信息 + 完整事件时间线
export function getRunDetail(id) {
  const run = getRunById(id);
  if (!run) return null;

  return { ...run, events: getEventsByRunId(id) };
}
