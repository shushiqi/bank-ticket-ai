/*
 * 聊天 API 路由
 * 职责：接收请求、参数校验、返回 HTTP 响应；SQL 与模型调用分别在 Repository / Service
 */

import express from "express";
import { streamChatMessage } from "../services/chatService.js";
import {
  createConversation,
  listConversations,
  getConversationById,
  getMessagesByConversation,
  deleteConversation,
} from "../repositories/chatRepository.js";

const router = express.Router();

// 用户消息最大长度（字符）
const MAX_CONTENT_LENGTH = 2000;

// 校验对话 ID 参数（合法正整数），非法返回 null
function parseId(raw) {
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
}

// 1. 新建对话
router.post("/conversations", (req, res) => {
  try {
    const conversation = createConversation("新建对话");

    res.json({
      success: true,
      data: conversation,
    });
  } catch (error) {
    console.error("新建对话失败：", error);
    res.status(500).json({
      success: false,
      message: "新建对话失败",
    });
  }
});

// 2. 对话列表（按最近更新时间倒序）
router.get("/conversations", (req, res) => {
  try {
    res.json({
      success: true,
      data: listConversations(),
    });
  } catch (error) {
    console.error("查询对话列表失败：", error);
    res.status(500).json({
      success: false,
      message: "查询对话列表失败",
    });
  }
});

// 3. 对话详情（含全部历史消息，按时间正序）
router.get("/conversations/:id", (req, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id) {
      return res.status(400).json({
        success: false,
        message: "对话 ID 非法",
      });
    }

    const conversation = getConversationById(id);
    if (!conversation) {
      return res.status(404).json({
        success: false,
        message: "对话不存在",
      });
    }

    res.json({
      success: true,
      data: {
        ...conversation,
        messages: getMessagesByConversation(id),
      },
    });
  } catch (error) {
    console.error("查询对话详情失败：", error);
    res.status(500).json({
      success: false,
      message: "查询对话详情失败",
    });
  }
});

// 4. 发送消息（SSE 流式输出：token 文本块 / done 正常结束 / error 错误）
router.post("/conversations/:id/messages", async (req, res) => {
  // 参数校验（此时响应头尚未发送，仍使用普通 JSON 错误响应）
  const id = parseId(req.params.id);
  if (!id) {
    return res.status(400).json({
      success: false,
      message: "对话 ID 非法",
    });
  }

  const conversation = getConversationById(id);
  if (!conversation) {
    return res.status(404).json({
      success: false,
      message: "对话不存在",
    });
  }

  const { content } = req.body || {};
  if (typeof content !== "string" || !content.trim()) {
    return res.status(400).json({
      success: false,
      message: "消息内容不能为空",
    });
  }

  if (content.length > MAX_CONTENT_LENGTH) {
    return res.status(400).json({
      success: false,
      message: `消息内容不能超过 ${MAX_CONTENT_LENGTH} 个字符`,
    });
  }

  // 设置 SSE 响应头（项目未启用压缩中间件，不会被缓冲）
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders();

  // 统一 SSE 事件写出（响应已关闭时安全跳过）
  const writeEvent = (event, data) => {
    if (!res.destroyed && !res.writableEnded) {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    }
  };

  // 客户端断开连接时中断模型流
  const abortController = new AbortController();
  res.on("close", () => {
    if (!res.writableEnded) abortController.abort();
  });

  try {
    const { assistantMessage } = await streamChatMessage(
      id,
      content.trim(),
      {
        signal: abortController.signal,
        onToken: (text) => writeEvent("token", { content: text }),
      }
    );

    writeEvent("done", { messageId: assistantMessage.id });
    if (!res.writableEnded) res.end();
  } catch (error) {
    // 客户端主动取消：不发送错误事件，直接结束
    if (error?.name === "AbortError") {
      console.log("客户端取消生成");
      if (!res.writableEnded) res.end();
      return;
    }

    console.error("流式生成失败：", error);
    // 响应头已发送，通过 SSE error 事件通知前端（不暴露内部堆栈）
    writeEvent("error", { message: "模型生成失败，请稍后重试" });
    if (!res.writableEnded) res.end();
  }
});

// 5. 删除对话（含关联消息）
router.delete("/conversations/:id", (req, res) => {
  try {
    const id = parseId(req.params.id);

    if (!id || !deleteConversation(id)) {
      return res.status(404).json({
        success: false,
        message: "对话不存在",
      });
    }

    res.json({
      success: true,
      message: "删除成功",
    });
  } catch (error) {
    console.error("删除对话失败：", error);
    res.status(500).json({
      success: false,
      message: "删除对话失败",
    });
  }
});

export default router;
