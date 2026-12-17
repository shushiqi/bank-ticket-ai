/*
 * 聊天 API 路由
 * 职责：接收请求、参数校验、返回 HTTP 响应；SQL 与模型调用分别在 Repository / Service
 */

import express from "express";
import { sendChatMessage } from "../services/chatService.js";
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

// 4. 发送消息（校验 -> 保存用户消息 -> 调用 Xing4.1 -> 保存 AI 回复）
router.post("/conversations/:id/messages", async (req, res) => {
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

    const data = await sendChatMessage(id, content.trim());

    res.json({
      success: true,
      data,
    });
  } catch (error) {
    console.error("发送消息失败：", error);
    res.status(500).json({
      success: false,
      message: "AI 回复失败，请稍后重试",
    });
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
