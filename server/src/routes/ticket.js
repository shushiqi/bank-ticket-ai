
import express from "express";
import { analyzeTicket } from "../services/ticketService.js";
import * as aiLog from "../services/aiLogService.js";
import {
  saveTicket,
  listTickets,
  getTicketById,
  deleteTicket,
  updateTicketAnalysis,
} from "../repositories/ticketRepository.js";

const router = express.Router();

// 校验工单 ID 参数（合法正整数），非法返回 null
function parseId(raw) {
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
}

// 1. 分析工单并保存结果（保持原有接口兼容；全程记录 AI 执行日志）
router.post("/analyze", async (req, res) => {
  let runId = null;

  try {
    const { ticket } = req.body;
console.log("收到的工单内容：", ticket);
console.log("工单内容长度：", ticket.length);
    if (
      typeof ticket !== "string" ||
      !ticket.trim()
    ) {
      return res.status(400).json({
        success: false,
        message: "请输入工单内容",
      });
    }

    const trimmed = ticket.trim();

    // 创建 AI 执行日志 Run（requestType: ticket_analysis）
    runId = aiLog.startRun({
      requestType: "ticket_analysis",
      input: trimmed,
    });

    const analysis = await analyzeTicket(trimmed, { runId });

    // AI 分析成功后持久化到 SQLite
    const saved = saveTicket(trimmed, analysis);
    aiLog.logEvent(runId, {
      eventType: "persistence",
      eventName: "ticket.saved",
      content: { ticketId: saved.id },
    });
    aiLog.completeRun(runId, {
      output: analysis,
      metadata: { ticketId: saved.id },
    });

    res.json({
      success: true,
      data: analysis,
    });
  } catch (error) {
    console.error("工单分析失败：", error);

    if (runId) {
      aiLog.failRun(runId, error);
    }

    res.status(500).json({
      success: false,
      message: "工单分析失败，请稍后重试",
    });
  }
});

// 2. 工单列表（按创建时间倒序）
router.get("/", (req, res) => {
  try {
    res.json({
      success: true,
      data: listTickets(),
    });
  } catch (error) {
    console.error("查询工单列表失败：", error);
    res.status(500).json({
      success: false,
      message: "查询工单列表失败",
    });
  }
});

// 3. 工单详情
router.get("/:id", (req, res) => {
  try {
    const id = parseId(req.params.id);
    const ticket = id ? getTicketById(id) : null;

    if (!ticket) {
      return res.status(404).json({
        success: false,
        message: "工单不存在",
      });
    }

    res.json({
      success: true,
      data: ticket,
    });
  } catch (error) {
    console.error("查询工单详情失败：", error);
    res.status(500).json({
      success: false,
      message: "查询工单详情失败",
    });
  }
});

// 4. 删除工单
router.delete("/:id", (req, res) => {
  try {
    const id = parseId(req.params.id);

    if (!id || !deleteTicket(id)) {
      return res.status(404).json({
        success: false,
        message: "工单不存在",
      });
    }

    res.json({
      success: true,
      message: "删除成功",
    });
  } catch (error) {
    console.error("删除工单失败：", error);
    res.status(500).json({
      success: false,
      message: "删除工单失败",
    });
  }
});

// 5. 重新分析工单（根据历史原文重新调用模型，更新原分析结果；独立 Run 记录本次执行）
router.post("/:id/reanalyze", async (req, res) => {
  let runId = null;

  try {
    const id = parseId(req.params.id);
    const existing = id ? getTicketById(id) : null;

    if (!existing) {
      return res.status(404).json({
        success: false,
        message: "工单不存在",
      });
    }

    // 创建本次重新分析的 AI 执行日志 Run
    runId = aiLog.startRun({
      requestType: "ticket_analysis",
      input: existing.content,
      metadata: { ticketId: id, reanalyze: true },
    });

    const analysis = await analyzeTicket(existing.content, { runId });
    const updated = updateTicketAnalysis(id, analysis);

    aiLog.logEvent(runId, {
      eventType: "persistence",
      eventName: "ticket.saved",
      content: { ticketId: updated.id, reanalyze: true },
    });
    aiLog.completeRun(runId, {
      output: analysis,
      metadata: { ticketId: updated.id, reanalyze: true },
    });

    res.json({
      success: true,
      data: updated,
    });
  } catch (error) {
    console.error("工单重新分析失败：", error);

    if (runId) {
      aiLog.failRun(runId, error);
    }

    res.status(500).json({
      success: false,
      message: "工单重新分析失败，请稍后重试",
    });
  }
});

export default router;
