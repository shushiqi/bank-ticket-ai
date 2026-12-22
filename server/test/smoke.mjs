/*
 * 端到端冒烟测试：真实调用 Xing4.1（聊天 SSE + 工单分析），验证 AI 执行日志完整落库
 * 前置：服务已启动在 http://localhost:3000
 * 运行：node test/smoke.mjs
 */

const BASE = "http://localhost:3000";
const assert = (await import("node:assert/strict")).default;

// 解析 SSE 流：返回 { events: [{event, data}], text }
async function readSse(url, options = {}) {
  const response = await fetch(url, options);
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8");

  let buffer = "";
  const events = [];
  let tokenText = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const parts = buffer.split("\n\n");
    buffer = parts.pop();

    for (const part of parts) {
      const lines = part.split("\n");
      const event = lines.find((l) => l.startsWith("event: "))?.slice(7);
      const data = lines.find((l) => l.startsWith("data: "))?.slice(6);
      if (event && data) {
        events.push({ event, data: JSON.parse(data) });
        if (event === "token") tokenText += data.content;
      }
    }
  }

  return { events, tokenText };
}

// 1. 新建对话
const conv = await (
  await fetch(`${BASE}/api/chat/conversations`, { method: "POST" })
).json();
console.log("✔ 新建对话:", conv.data.id);
const conversationId = conv.data.id;

// 2. 发送聊天消息（SSE 流式），内容包含手机号验证脱敏
const chatContent = "我的银行卡号是6222021234567890123，转账失败怎么办？";
const sse = await readSse(`${BASE}/api/chat/conversations/${conversationId}/messages`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ content: chatContent }),
});

assert.equal(sse.events.at(-1).event, "done", "SSE 应以 done 事件结束");
assert.ok(sse.tokenText.length > 0, "应收到流式 token");
console.log(`✔ SSE 聊天完成：收到 ${sse.events.filter((e) => e.event === "token").length} 个 token 块，最终 done 事件正常`);

// 3. 查询日志列表，找到刚才的聊天 Run
const list = await (
  await fetch(`${BASE}/api/ai-logs?requestType=chat&page=1&pageSize=10`)
).json();
assert.equal(list.data.total >= 1, true);
const chatRun = list.data.list.find((r) => r.conversationId === String(conversationId));
assert.ok(chatRun, "应能找到本次聊天的 Run");
console.log(`✔ 找到聊天 Run: ${chatRun.id}，状态: ${chatRun.status}`);

// 4. 查看 Run 详情：验证事件时间线
const detail = await (
  await fetch(`${BASE}/api/ai-logs/${chatRun.id}`)
).json();

const eventNames = detail.data.events.map((e) => e.eventName);
console.log("  事件时间线:", eventNames.join(" -> "));

for (const name of [
  "request.received",
  "request.validated",
  "memory.loaded",
  "context.built",
  "prompt.built",
  "model.started",
  "model.completed",
  "message.saved",
]) {
  assert.ok(eventNames.includes(name), `缺少事件 ${name}`);
}

// 取某个 withStep 事件的 completed 阶段记录（withStep 会写 started + completed 两条同名事件）
const completedEvent = (events, name) =>
  events.filter((e) => e.eventName === name && e.content?.phase === "completed").pop();

// prompt.built / model.* / structured.parse 为直接记录的单条事件；withStep 事件带 phase
const promptEvent = detail.data.events.find((e) => e.eventName === "prompt.built");
assert.equal(promptEvent.content.messages.length, 2, "首条消息应为 System + Human 共 2 条");
assert.equal(promptEvent.content.messages[1].type, "human");
assert.ok(
  promptEvent.content.messages[1].content.includes("6222***********0123"),
  "Prompt 中的银行卡号应已脱敏"
);
console.log("✔ 聊天 Run 事件时间线完整，Prompt 记录了实际发送给模型的消息结构（银行卡号已脱敏）");

const memoryEvent = completedEvent(detail.data.events, "memory.loaded");
assert.equal(memoryEvent.content.messageCount, 0, "首次对话历史应为空");
assert.ok(detail.data.events.some((e) => e.eventName === "memory.empty"), "应记录 memory.empty 事件");
console.log("✔ 历史上下文记录正确（首次对话 memory.empty）");

// 5. 多轮对话第二轮：验证历史上下文数量
const sse2 = await readSse(`${BASE}/api/chat/conversations/${conversationId}/messages`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ content: "刚才的问题还需要人工处理吗？" }),
});
assert.equal(sse2.events.at(-1).event, "done");

const list2 = await (
  await fetch(`${BASE}/api/ai-logs?requestType=chat&page=1&pageSize=10`)
).json();
const secondRun = list2.data.list.find((r) => r.conversationId === String(conversationId));
const secondDetail = await (await fetch(`${BASE}/api/ai-logs/${secondRun.id}`)).json();
const memory2 = completedEvent(secondDetail.data.events, "memory.loaded");
assert.equal(memory2.content.messageCount, 2, "第二轮应加载 2 条历史消息");
assert.equal(memory2.content.roleDistribution.user, 1);
assert.equal(memory2.content.roleDistribution.assistant, 1);
console.log("✔ 第二轮对话正确记录历史上下文数量（2 条，user/assistant 各 1）");

// 6. 工单分析：验证 ticket_analysis Run
const analyzeResponse = await (
  await fetch(`${BASE}/api/tickets/analyze`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      ticket: "客户李先生（身份证 110101199003071234）反映手机银行无法登录，提示密码错误已重置多次仍失败。",
    }),
  })
).json();
assert.equal(analyzeResponse.success, true);
const ticketId = await (
  await fetch(`${BASE}/api/tickets`)
).json().then((r) => r.data[0].id);
console.log(`✔ 工单分析成功并保存（工单 ID: ${ticketId}）`);

const ticketList = await (
  await fetch(`${BASE}/api/ai-logs?requestType=ticket_analysis&pageSize=10`)
).json();
const ticketRun = ticketList.data.list[0];
assert.equal(ticketRun.status, "success");
assert.ok(ticketRun.input.includes("110101********1234"), "工单原文中的身份证应脱敏");
console.log(`✔ 工单分析 Run: ${ticketRun.id}，输入已脱敏`);

const ticketDetail = await (await fetch(`${BASE}/api/ai-logs/${ticketRun.id}`)).json();
const ticketEvents = ticketDetail.data.events.map((e) => e.eventName);
for (const name of [
  "request.received",
  "prompt.built",
  "model.started",
  "model.completed",
  "structured.parse",
  "ticket.saved",
]) {
  assert.ok(ticketEvents.includes(name), `工单 Run 缺少事件 ${name}`);
}
const structuredEvent = ticketDetail.data.events.find((e) => e.eventName === "structured.parse");
assert.equal(structuredEvent.content.success, true);
console.log("✔ 工单 Run 事件完整：prompt.built -> model -> structured.parse -> ticket.saved");

// 7. 重新分析：产生独立 Run（增量断言，兼容历史遗留数据）
const beforeReanalyze = await (
  await fetch(`${BASE}/api/ai-logs?requestType=ticket_analysis&pageSize=100`)
).json();
await fetch(`${BASE}/api/tickets/${ticketId}/reanalyze`, { method: "POST" });
const reanalyzeList = await (
  await fetch(`${BASE}/api/ai-logs?requestType=ticket_analysis&pageSize=100`)
).json();
assert.equal(
  reanalyzeList.data.total,
  beforeReanalyze.data.total + 1,
  "重新分析应产生独立 Run"
);
const reanalyzeRun = reanalyzeList.data.list[0];
assert.equal(reanalyzeRun.metadata?.reanalyze, true, "重新分析 Run 应带 reanalyze 标记");
console.log("✔ 重新分析产生独立的 Run");

// 8. 筛选与非法参数
const filtered = await (
  await fetch(`${BASE}/api/ai-logs?status=success&pageSize=100`)
).json();
assert.ok(filtered.data.total >= 2);
const badStatus = await fetch(`${BASE}/api/ai-logs?status=bad`);
assert.equal(badStatus.status, 400);
const badPage = await fetch(`${BASE}/api/ai-logs?page=0`);
assert.equal(badPage.status, 400);
const badId = await fetch(`${BASE}/api/ai-logs/not-a-uuid`);
assert.equal(badId.status, 400);
const notFound = await fetch(`${BASE}/api/ai-logs/00000000-0000-0000-0000-000000000000`);
assert.equal(notFound.status, 404);
console.log("✔ 筛选正常；非法 status / page / ID 返回 400，不存在 ID 返回 404");

// 9. 删除单条日志（级联删除事件）
const del = await fetch(`${BASE}/api/ai-logs/${ticketRun.id}`, { method: "DELETE" });
assert.equal(del.status, 200);
const afterDelete = await fetch(`${BASE}/api/ai-logs/${ticketRun.id}`);
assert.equal(afterDelete.status, 404);
console.log("✔ 删除单条日志成功（事件级联删除）");

// 10. 清空日志：需要确认参数，且不影响业务数据
const noConfirm = await fetch(`${BASE}/api/ai-logs`, { method: "DELETE" });
assert.equal(noConfirm.status, 400, "清空日志必须携带 ?confirm=yes");
const clear = await fetch(`${BASE}/api/ai-logs?confirm=yes`, { method: "DELETE" });
assert.equal(clear.status, 200);
const afterClear = await (await fetch(`${BASE}/api/ai-logs`)).json();
assert.equal(afterClear.data.total, 0, "日志应已清空");

// 业务数据完好
const ticketsAfter = await (await fetch(`${BASE}/api/tickets`)).json();
assert.ok(ticketsAfter.data.length >= 1, "工单数据不应被清空");
const convAfter = await (await fetch(`${BASE}/api/chat/conversations/${conversationId}`)).json();
assert.equal(convAfter.success, true);
assert.ok(convAfter.data.messages.length >= 3, "聊天消息不应被清空");
console.log("✔ 清空日志（需 ?confirm=yes），工单与聊天数据完好");

console.log("\n全部冒烟测试通过 ✅");
