/*
 * AI 执行日志系统测试（node:test，零新增依赖）
 * 覆盖：数据库初始化、Repository、Service 生命周期、脱敏、级联删除、业务数据隔离
 * 测试使用独立临时数据库（DB_PATH），不污染 server/data/tickets.db
 */

import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";

// 必须在导入业务模块之前设置测试数据库路径
const TEST_DB = path.join(os.tmpdir(), `bank-ticket-ai-log-test-${process.pid}-${Date.now()}.db`);
process.env.DB_PATH = TEST_DB;

const { db } = await import("../src/db/database.js");
const repo = await import("../src/repositories/aiLogRepository.js");
const aiLog = await import("../src/services/aiLogService.js");
const ticketRepo = await import("../src/repositories/ticketRepository.js");
const chatRepo = await import("../src/repositories/chatRepository.js");

// 一条合法的工单分析结果（供 saveTicket 使用）
const SAMPLE_ANALYSIS = {
  category: "账户问题",
  priority: "中",
  emotion: "平静",
  summary: "测试摘要",
  system: "核心系统",
  department: "客服部",
  suggestions: ["建议一"],
};

// ---------------------------------------------------------------------------
// 数据库测试
// ---------------------------------------------------------------------------

test("数据库初始化：首次启动自动创建日志表", () => {
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
    .all()
    .map((row) => row.name);

  assert.ok(tables.includes("ai_runs"), "缺少 ai_runs 表");
  assert.ok(tables.includes("ai_run_events"), "缺少 ai_run_events 表");
});

test("数据库初始化：重复执行建表语句幂等（不报错、不破坏数据）", () => {
  // 与 database.js 相同的 DDL 再次执行，模拟服务重复启动
  db.exec(`
    CREATE TABLE IF NOT EXISTS ai_runs (
      id TEXT PRIMARY KEY,
      conversation_id TEXT,
      request_type TEXT NOT NULL DEFAULT 'chat',
      model_name TEXT,
      status TEXT NOT NULL DEFAULT 'running',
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
      created_at TEXT NOT NULL
    );
  `);

  const runId = repo.createRun({
    id: "idem-run-1",
    requestType: "chat",
    input: "幂等测试",
  });
  assert.equal(runId, "idem-run-1");

  // 重复建表后数据仍在
  assert.ok(repo.getRunById("idem-run-1"));
});

test("Run 与 Event 正确关联（事件按发生顺序返回）", () => {
  const runId = repo.createRun({ id: "assoc-run-1", requestType: "chat", input: "问题" });

  repo.createEvent({ runId, eventType: "request", eventName: "request.received", content: { a: 1 } });
  repo.createEvent({ runId, eventType: "model", eventName: "model.started", content: { b: 2 } });

  const events = repo.getEventsByRunId(runId);
  assert.equal(events.length, 2);
  assert.deepEqual(events[0].content, { a: 1 });
  assert.deepEqual(events[1].content, { b: 2 });
  assert.equal(events[0].runId, runId);
});

test("删除 Run 后 Event 级联删除", () => {
  const runId = repo.createRun({ id: "cascade-run-1", requestType: "rag" });
  repo.createEvent({ runId, eventType: "model", eventName: "model.started", content: {} });
  repo.createEvent({ runId, eventType: "model", eventName: "model.completed", content: {} });

  assert.equal(repo.deleteRun(runId), true);
  assert.equal(repo.getRunById(runId), null);
  assert.deepEqual(repo.getEventsByRunId(runId), []);
});

test("清空日志不影响 tickets / conversations / messages 等业务数据", () => {
  const conversation = chatRepo.createConversation();
  chatRepo.saveMessage(conversation.id, "user", "你好");

  const ticket = ticketRepo.saveTicket("工单原文", SAMPLE_ANALYSIS);

  repo.createRun({ id: "cleanup-run-1", requestType: "chat", input: "问题" });
  repo.createEvent({ runId: "cleanup-run-1", eventType: "request", eventName: "request.received", content: {} });

  repo.deleteAllRuns();
  assert.deepEqual(repo.listRuns({ page: 1, pageSize: 10 }).list, []);

  // 业务数据完好
  assert.ok(ticketRepo.getTicketById(ticket.id));
  assert.ok(chatRepo.getConversationById(conversation.id));
  assert.equal(chatRepo.getMessagesByConversation(conversation.id).length, 1);
});

// ---------------------------------------------------------------------------
// 日志服务测试
// ---------------------------------------------------------------------------

test("startRun 创建成功并返回 runId，敏感信息自动脱敏", () => {
  const runId = aiLog.startRun({
    requestType: "chat",
    conversationId: "conv-1",
    input: "我的手机号是13812345678，身份证110101199003071234",
  });

  assert.ok(runId);

  const run = repo.getRunById(runId);
  assert.equal(run.requestType, "chat");
  assert.equal(run.conversationId, "conv-1");
  assert.equal(run.status, "running");
  assert.ok(run.input.includes("138****5678"), "手机号未脱敏");
  assert.ok(run.input.includes("110101********1234"), "身份证未脱敏");
});

test("logEvent 写入成功且 content 为结构化 JSON", () => {
  const runId = aiLog.startRun({ requestType: "chat", input: "问题" });

  aiLog.logEvent(runId, {
    eventType: "memory",
    eventName: "memory.loaded",
    content: { messageCount: 3, roleDistribution: { user: 2, assistant: 1 } },
  });

  const events = repo.getEventsByRunId(runId);
  assert.equal(events.length, 1);
  assert.deepEqual(events[0].content, { messageCount: 3, roleDistribution: { user: 2, assistant: 1 } });
});

test("completeRun：状态、输出与耗时正确", () => {
  const runId = aiLog.startRun({ requestType: "chat", input: "问题" });

  const ok = aiLog.completeRun(runId, { output: "回答内容", metadata: { messageId: 9 } });
  assert.equal(ok, true);

  const run = repo.getRunById(runId);
  assert.equal(run.status, "success");
  assert.equal(run.output, "回答内容");
  assert.equal(run.metadata.messageId, 9);
  assert.ok(run.finishedAt, "缺少 finished_at");
  assert.ok(Number.isFinite(run.durationMs), "缺少 duration_ms");
});

test("failRun：状态与异常信息正确", () => {
  const runId = aiLog.startRun({ requestType: "ticket_analysis", input: "工单" });

  const ok = aiLog.failRun(runId, new Error("模型超时"));
  assert.equal(ok, true);

  const run = repo.getRunById(runId);
  assert.equal(run.status, "error");
  assert.equal(run.errorMessage, "模型超时");
});

test("cancelRun：状态正确", () => {
  const runId = aiLog.startRun({ requestType: "chat", input: "问题" });

  const ok = aiLog.cancelRun(runId, "用户取消生成");
  assert.equal(ok, true);

  const run = repo.getRunById(runId);
  assert.equal(run.status, "cancelled");
  assert.equal(run.errorMessage, "用户取消生成");
});

test("已结束的 Run 不能重复结束（状态不被覆盖）", () => {
  const runId = aiLog.startRun({ requestType: "chat", input: "问题" });

  assert.equal(aiLog.completeRun(runId, { output: "第一次" }), true);
  assert.equal(aiLog.completeRun(runId, { output: "第二次" }), false);
  assert.equal(aiLog.failRun(runId, new Error("不应覆盖")), false);
  assert.equal(aiLog.cancelRun(runId), false);

  const run = repo.getRunById(runId);
  assert.equal(run.status, "success");
  assert.equal(run.output, "第一次");
});

test("withStep：成功时记录开始/完成/耗时并原样返回结果", async () => {
  const runId = aiLog.startRun({ requestType: "rag" });

  const result = await aiLog.withStep(
    runId,
    { eventType: "memory", eventName: "memory.loaded" },
    async () => 42
  );

  assert.equal(result, 42);

  const events = repo.getEventsByRunId(runId);
  assert.equal(events.length, 2);
  assert.equal(events[0].content.phase, "started");
  assert.equal(events[1].content.phase, "completed");
  assert.ok(events[1].durationMs >= 0);
});

test("withStep：失败时记录异常并原样抛出（不吞业务异常）", async () => {
  const runId = aiLog.startRun({ requestType: "rag" });

  await assert.rejects(
    () =>
      aiLog.withStep(
        runId,
        { eventType: "model", eventName: "model.started" },
        async () => {
          throw new Error("业务异常");
        }
      ),
    /业务异常/
  );

  const events = repo.getEventsByRunId(runId);
  assert.equal(events[1].content.phase, "failed");
  assert.equal(events[1].content.error, "业务异常");
});

test("runId 为 null 时所有日志调用安全跳过（不抛错）", () => {
  assert.doesNotThrow(() => aiLog.logEvent(null, { eventType: "request", eventName: "request.received" }));
  assert.doesNotThrow(() => aiLog.completeRun(null, { output: "x" }));
  assert.doesNotThrow(() => aiLog.failRun(null, new Error("x")));
  assert.doesNotThrow(() => aiLog.cancelRun(null));
  assert.doesNotThrow(() => aiLog.withStep(null, { eventType: "m", eventName: "e" }, async () => "ok"));
});

test("脱敏：手机号 / 身份证 / 银行卡 / 凭证", () => {
  const masked = aiLog.maskValue({
    phone: "13812345678",
    idCard: "110101199003071234",
    bankCard: "6222021234567890123",
    auth: "Bearer abc.def.ghi",
    apiKey: "sk-abcdefghijklmnopqrst",
    nested: { card: "6228481234567890" },
  });

  assert.equal(masked.phone, "138****5678");
  assert.equal(masked.idCard, "110101********1234");
  assert.equal(masked.bankCard, "6222***********0123");
  assert.equal(masked.auth, "***");
  assert.equal(masked.apiKey, "***");
  assert.equal(masked.nested.card, "6228********7890");
});

// ---------------------------------------------------------------------------
// Repository 查询测试
// ---------------------------------------------------------------------------

test("listRuns：分页与筛选正常", () => {
  repo.deleteAllRuns(); // 清理此前测试数据，保证统计基数确定

  repo.createRun({ id: "list-1", requestType: "chat", conversationId: "conv-1", input: "a" });
  repo.updateRun("list-1", { status: "success" });

  repo.createRun({ id: "list-2", requestType: "ticket_analysis", input: "b" });
  repo.updateRun("list-2", { status: "error", errorMessage: "失败" });

  repo.createRun({ id: "list-3", requestType: "chat", conversationId: "conv-1", input: "c" });
  repo.updateRun("list-3", { status: "cancelled" });

  // 分页
  const page1 = repo.listRuns({ page: 1, pageSize: 2 });
  assert.equal(page1.list.length, 2);
  assert.equal(page1.total, 3);
  assert.equal(page1.page, 1);
  assert.equal(page1.pageSize, 2);

  const page2 = repo.listRuns({ page: 2, pageSize: 2 });
  assert.equal(page2.list.length, 1);

  // 类型筛选
  assert.equal(repo.listRuns({ page: 1, pageSize: 10, requestType: "chat" }).total, 2);
  assert.equal(repo.listRuns({ page: 1, pageSize: 10, requestType: "ticket_analysis" }).total, 1);

  // 状态筛选
  assert.equal(repo.listRuns({ page: 1, pageSize: 10, status: "error" }).total, 1);

  // 会话筛选
  assert.equal(repo.listRuns({ page: 1, pageSize: 10, conversationId: "conv-1" }).total, 2);
});

test("getRunDetail：返回 Run 基本信息与完整事件时间线", () => {
  const runId = repo.createRun({ id: "detail-1", requestType: "chat", input: "问题" });
  repo.createEvent({ runId, eventType: "request", eventName: "request.received", content: { step: 1 } });
  repo.createEvent({ runId, eventType: "model", eventName: "model.completed", content: { step: 2 } });

  const detail = repo.getRunDetail(runId);
  assert.equal(detail.id, runId);
  assert.equal(detail.events.length, 2);
  assert.deepEqual(detail.events.map((e) => e.eventName), ["request.received", "model.completed"]);

  assert.equal(repo.getRunDetail("not-exist"), null);
});

// ---------------------------------------------------------------------------
// 日志服务容错测试（必须放在最后：关闭数据库后不再访问）
// ---------------------------------------------------------------------------

test("日志写入异常不影响业务（数据库不可用时调用不抛出）", () => {
  // 模拟日志基础设施故障：关闭数据库连接
  if (typeof db.close === "function") {
    db.close();
  }

  assert.doesNotThrow(() => aiLog.startRun({ input: "问题" }));
  assert.doesNotThrow(() => aiLog.logEvent("any-run", { eventType: "model", eventName: "model.started" }));
  assert.doesNotThrow(() => aiLog.completeRun("any-run", { output: "x" }));
  assert.doesNotThrow(() => aiLog.failRun("any-run", new Error("x")));
  assert.doesNotThrow(() => aiLog.cancelRun("any-run"));
});
