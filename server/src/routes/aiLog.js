/*
 * AI 执行日志 API 路由
 * 职责：参数校验、分页/筛选、HTTP 响应；SQL 与日志业务分别在 Repository / Service
 * 只操作 ai_runs / ai_run_events 两张日志表，不影响聊天与工单业务数据
 */

import express from "express";
import * as aiLogService from "../services/aiLogService.js";

const router = express.Router();

// 合法的筛选枚举（防止任意值进入查询）
const REQUEST_TYPES = new Set(["chat", "ticket_analysis", "rag"]);
const RUN_STATUSES = new Set(["running", "success", "error", "cancelled"]);

// 校验分页参数：page >= 1，pageSize 在 1~100 之间，非法返回 400
function parsePagination(query) {
  const page = Number.parseInt(query.page ?? "1", 10);
  const pageSize = Number.parseInt(query.pageSize ?? "20", 10);

  if (
    !Number.isInteger(page) ||
    page < 1 ||
    !Number.isInteger(pageSize) ||
    pageSize < 1 ||
    pageSize > 100
  ) {
    return null;
  }

  return { page, pageSize };
}

// 校验日期参数（合法 ISO 字符串），非法返回 null
function parseDate(raw) {
  if (!raw) return null;
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

// 校验日志 ID（UUID 格式），非法返回 null
function isUuid(value) {
  return (
    typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
  );
}

// 1. 查询日志列表（分页 + 筛选，按开始时间倒序；列表只返回摘要，不含事件详情）
router.get("/", (req, res) => {
  try {
    const pagination = parsePagination(req.query);
    if (!pagination) {
      return res.status(400).json({
        success: false,
        message: "分页参数非法：page 需 >= 1，pageSize 需在 1~100 之间",
      });
    }

    const { requestType, status, conversationId, startDate, endDate } = req.query;

    if (requestType && !REQUEST_TYPES.has(requestType)) {
      return res.status(400).json({
        success: false,
        message: "requestType 非法，可选值：chat / ticket_analysis / rag",
      });
    }

    if (status && !RUN_STATUSES.has(status)) {
      return res.status(400).json({
        success: false,
        message: "status 非法，可选值：running / success / error / cancelled",
      });
    }

    const start = parseDate(startDate);
    if (startDate && !start) {
      return res.status(400).json({
        success: false,
        message: "startDate 非法，需为合法日期字符串",
      });
    }

    const end = parseDate(endDate);
    if (endDate && !end) {
      return res.status(400).json({
        success: false,
        message: "endDate 非法，需为合法日期字符串",
      });
    }

    const result = aiLogService.listRuns({
      page: pagination.page,
      pageSize: pagination.pageSize,
      requestType: requestType || null,
      status: status || null,
      conversationId: conversationId || null,
      startDate: start,
      endDate: end,
    });

    res.json({
      success: true,
      data: {
        list: result.list,
        total: result.total,
        page: result.page,
        pageSize: result.pageSize,
      },
    });
  } catch (error) {
    console.error("查询 AI 日志列表失败：", error);
    res.status(500).json({
      success: false,
      message: "查询 AI 日志列表失败",
    });
  }
});

// 2. 查询单次执行详情（Run 基本信息 + 完整事件时间线，按实际执行顺序）
router.get("/:id", (req, res) => {
  try {
    const { id } = req.params;

    if (!isUuid(id)) {
      return res.status(400).json({
        success: false,
        message: "日志 ID 非法",
      });
    }

    const detail = aiLogService.getRunDetail(id);
    if (!detail) {
      return res.status(404).json({
        success: false,
        message: "日志不存在",
      });
    }

    res.json({
      success: true,
      data: detail,
    });
  } catch (error) {
    console.error("查询 AI 日志详情失败：", error);
    res.status(500).json({
      success: false,
      message: "查询 AI 日志详情失败",
    });
  }
});

// 3. 删除单条执行记录（级联删除其全部事件）
router.delete("/:id", (req, res) => {
  try {
    const { id } = req.params;

    if (!isUuid(id)) {
      return res.status(400).json({
        success: false,
        message: "日志 ID 非法",
      });
    }

    const deleted = aiLogService.deleteRun(id);
    if (!deleted) {
      return res.status(404).json({
        success: false,
        message: "日志不存在",
      });
    }

    res.json({
      success: true,
      message: "删除成功",
    });
  } catch (error) {
    console.error("删除 AI 日志失败：", error);
    res.status(500).json({
      success: false,
      message: "删除 AI 日志失败",
    });
  }
});

// 4. 清空全部 AI 执行日志（只清日志表；需 ?confirm=yes 确认，防止误操作）
router.delete("/", (req, res) => {
  try {
    if (req.query.confirm !== "yes") {
      return res.status(400).json({
        success: false,
        message: "清空日志为高危操作，请携带 ?confirm=yes 确认",
      });
    }

    aiLogService.deleteAllRuns();

    res.json({
      success: true,
      message: "已清空全部 AI 执行日志",
    });
  } catch (error) {
    console.error("清空 AI 日志失败：", error);
    res.status(500).json({
      success: false,
      message: "清空 AI 日志失败",
    });
  }
});

export default router;
