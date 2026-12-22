/*
 * 聊天业务逻辑（Service）
 * 组织对话上下文（Conversation Memory），调用 Xing4.1 模型，持久化消息
 */

import { model } from "./ticketService.js";
import {
  getRecentMessages,
  saveMessage,
  updateConversationTitle,
  touchConversation,
} from "../repositories/chatRepository.js";
import {
  SystemMessage,
  HumanMessage,
  AIMessage,
} from "@langchain/core/messages";
import * as aiLog from "./aiLogService.js";

// 判断是否为取消类错误（AbortError：用户取消生成或客户端断开连接）
function isAbortError(error) {
  return error?.name === "AbortError" || error?.name === "CancelRunError";
}

// 统一系统提示词（始终位于消息列表第一条）
export const CHAT_SYSTEM_PROMPT = `你是银行业务工单智能助手，负责协助客服和运营人员理解工单、分析问题并提供核查建议。

行为要求：
1. 使用中文回答。
2. 表达清晰、专业、简洁。
3. 必须结合当前对话上下文回答追问。
4. 不得将推测说成事实。
5. 不得凭空编造银行业务制度或内部处理流程。
6. 涉及资金异常时，必须建议人工核查。
7. 不得执行退款、转账、冲正、账户修改等高风险操作。
8. 用户询问工单分析时，可以给出问题分类、优先级、情绪、摘要、涉及系统、建议部门和核查事项。
9. 不要每次都强制输出固定 JSON，聊天回答应自然、易读。
10. 如果问题缺少必要信息，应明确指出缺少什么。
11. 对于没有可靠依据的内容，明确说明无法确认，不要猜测。`;

// 首次发送消息后生成的标题最大长度
const MAX_TITLE_LENGTH = 30;

// 将历史消息映射为 LangChain 消息类型（user -> HumanMessage，assistant -> AIMessage）
function mapHistoryMessages(history) {
  return history.map((item) =>
    item.role === "user"
      ? new HumanMessage(item.content)
      : new AIMessage(item.content)
  );
}

// 组装调用模型的完整消息列表：System Prompt + 历史消息（时间正序）+ 当前用户消息
export function buildChatMessages(history, userContent) {
  return [
    new SystemMessage(CHAT_SYSTEM_PROMPT),
    ...mapHistoryMessages(history),
    new HumanMessage(userContent),
  ];
}

// 从模型回复中提取纯文本（content 可能是字符串或内容块数组）
function extractText(content) {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .filter((block) => block && block.type === "text")
      .map((block) => block.text)
      .join("");
  }
  return "";
}

// 统计历史消息的角色分布（user / assistant 各多少条）
function countRoles(messages) {
  const distribution = {};
  for (const item of messages) {
    distribution[item.role] = (distribution[item.role] || 0) + 1;
  }
  return distribution;
}

// 根据首条用户消息生成简短标题
function makeTitle(content) {
  const title = content.trim().replace(/\s+/g, " ");
  return title.length > MAX_TITLE_LENGTH
    ? title.slice(0, MAX_TITLE_LENGTH)
    : title;
}

// 发送消息：读取历史 -> 保存用户消息 -> 调用模型 -> 保存 AI 回复
export async function sendChatMessage(conversationId, content) {
  // 0. 创建 AI 执行日志 Run（日志失败不影响业务）
  const runId = aiLog.startRun({
    requestType: "chat",
    conversationId: String(conversationId),
    input: content,
  });
  aiLog.logEvent(runId, {
    eventType: "request",
    eventName: "request.received",
    content: { conversationId, contentLength: content.length },
  });
  aiLog.logEvent(runId, {
    eventType: "request",
    eventName: "request.validated",
    content: { contentLength: content.length },
  });

  try {
    // 1. 先读取历史消息（不包含本次尚未保存的用户消息）
    const history = await aiLog.withStep(
      runId,
      {
        eventType: "memory",
        eventName: "memory.loaded",
        content: (result) => ({
          hasHistory: result.length > 0,
          messageCount: result.length,
          contextMessageCount: result.length,
          roleDistribution: countRoles(result),
        }),
      },
      () => getRecentMessages(conversationId)
    );

    if (history.length === 0) {
      aiLog.logEvent(runId, {
        eventType: "memory",
        eventName: "memory.empty",
        content: {},
      });
    }

    // 2. 保存用户消息（模型调用失败时保留，供后续重试）
    const userMessage = await aiLog.withStep(
      runId,
      {
        eventType: "persistence",
        eventName: "message.saved",
        content: { role: "user" },
      },
      () => saveMessage(conversationId, "user", content)
    );

    // 3. 首次发送消息时，用首条消息生成标题（后续不再覆盖）
    if (history.length === 0) {
      updateConversationTitle(conversationId, makeTitle(content));
    }

    // 4. 组装上下文并调用 Xing4.1
    const messages = buildChatMessages(history, content);
    aiLog.logEvent(runId, {
      eventType: "context",
      eventName: "context.built",
      content: {
        systemMessage: true,
        historyCount: history.length,
        roleDistribution: countRoles(history),
      },
    });
    aiLog.logEvent(runId, {
      eventType: "prompt",
      eventName: "prompt.built",
      content: {
        messageCount: messages.length,
        messages: aiLog.serializeMessages(messages),
      },
    });

    aiLog.logEvent(runId, {
      eventType: "model",
      eventName: "model.started",
      content: { model: aiLog.getModelName(), streaming: false },
    });

    const modelStartedAt = Date.now();
    let result;
    try {
      result = await model.invoke(messages);
    } catch (error) {
      aiLog.logEvent(runId, {
        eventType: "model",
        eventName: "model.error",
        content: {
          error: error?.message || String(error),
          elapsedMs: Date.now() - modelStartedAt,
        },
      });
      throw error;
    }

    const text = extractText(result?.content).trim();
    if (!text) {
      throw new Error("模型返回内容为空");
    }

    aiLog.logEvent(runId, {
      eventType: "model",
      eventName: "model.completed",
      content: {
        elapsedMs: Date.now() - modelStartedAt,
        characterCount: text.length,
        tokenUsage: extractTokenUsage(result),
      },
    });

    // 5. 保存 AI 回复并更新对话更新时间
    const assistantMessage = await aiLog.withStep(
      runId,
      {
        eventType: "persistence",
        eventName: "message.saved",
        content: { role: "assistant" },
      },
      () => {
        const saved = saveMessage(conversationId, "assistant", text);
        touchConversation(conversationId);
        return saved;
      }
    );

    aiLog.completeRun(runId, {
      output: text,
      metadata: {
        userMessageId: userMessage.id,
        assistantMessageId: assistantMessage.id,
      },
    });

    return { userMessage, assistantMessage };
  } catch (error) {
    if (!isAbortError(error)) {
      aiLog.failRun(runId, error);
    }
    throw error;
  }
}

// 从模型响应中提取 Token 用量（仅当 API 实际返回时记录，不伪造）
function extractTokenUsage(message) {
  const usage =
    message?.usage_metadata ||
    message?.response_metadata?.tokenUsage ||
    message?.response_metadata?.usage;

  if (!usage) return null;
  const { input_tokens: inputTokens, output_tokens: outputTokens, total_tokens: totalTokens } = usage;
  return {
    inputTokens: inputTokens ?? null,
    outputTokens: outputTokens ?? null,
    totalTokens: totalTokens ?? null,
  };
}

// 流式发送消息：读取历史 -> 保存用户消息 -> 模型流式生成（实时回调）-> 保存完整 AI 回复
// onToken: 每收到一个文本块回调；signal: AbortSignal，客户端取消时中断模型流
export async function streamChatMessage(conversationId, content, { onToken, signal } = {}) {
  // 0. 创建 AI 执行日志 Run（日志失败不影响业务）
  const runId = aiLog.startRun({
    requestType: "chat",
    conversationId: String(conversationId),
    input: content,
  });
  aiLog.logEvent(runId, {
    eventType: "request",
    eventName: "request.received",
    content: { conversationId, contentLength: content.length },
  });
  aiLog.logEvent(runId, {
    eventType: "request",
    eventName: "request.validated",
    content: { contentLength: content.length },
  });

  try {
    // 1. 先读取历史消息（不包含本次尚未保存的用户消息）
    const history = await aiLog.withStep(
      runId,
      {
        eventType: "memory",
        eventName: "memory.loaded",
        content: (result) => ({
          hasHistory: result.length > 0,
          messageCount: result.length,
          contextMessageCount: result.length,
          roleDistribution: countRoles(result),
        }),
      },
      () => getRecentMessages(conversationId)
    );

    if (history.length === 0) {
      aiLog.logEvent(runId, {
        eventType: "memory",
        eventName: "memory.empty",
        content: {},
      });
    }

    // 2. 保存用户消息（模型调用失败或取消时保留，供后续重试）
    const userMessage = await aiLog.withStep(
      runId,
      {
        eventType: "persistence",
        eventName: "message.saved",
        content: { role: "user" },
      },
      () => saveMessage(conversationId, "user", content)
    );

    // 3. 首次发送消息时，用首条消息生成标题（后续不再覆盖）
    if (history.length === 0) {
      updateConversationTitle(conversationId, makeTitle(content));
    }

    // 4. 组装上下文并流式调用 Xing4.1（signal 支持官方 AbortSignal 取消）
    const messages = buildChatMessages(history, content);
    aiLog.logEvent(runId, {
      eventType: "context",
      eventName: "context.built",
      content: {
        systemMessage: true,
        historyCount: history.length,
        roleDistribution: countRoles(history),
      },
    });
    aiLog.logEvent(runId, {
      eventType: "prompt",
      eventName: "prompt.built",
      content: {
        messageCount: messages.length,
        messages: aiLog.serializeMessages(messages),
      },
    });

    // 5. 流式调用模型（不逐 token 写库，只累计文本；结束时一次性记录）
    aiLog.logEvent(runId, {
      eventType: "model",
      eventName: "model.started",
      content: { model: aiLog.getModelName(), streaming: true },
    });

    const modelStartedAt = Date.now();
    let fullText = "";
    let tokenUsage = null;

    try {
      const stream = await model.stream(messages, { signal });

      for await (const chunk of stream) {
        const text = extractText(chunk?.content);
        if (text) {
          fullText += text;
          if (typeof onToken === "function") onToken(text);
        }

        // 仅在模型 API 实际返回 usage 时记录，不伪造
        const usage =
          chunk?.usage_metadata ||
          chunk?.response_metadata?.tokenUsage ||
          chunk?.response_metadata?.usage;
        if (usage) tokenUsage = usage;
      }
    } catch (error) {
      // 取消类错误（用户点停止 / 客户端断开）：记录 cancelled，不记 error
      if (isAbortError(error)) {
        aiLog.logEvent(runId, {
          eventType: "model",
          eventName: "model.cancelled",
          content: {
            elapsedMs: Date.now() - modelStartedAt,
            receivedCharacters: fullText.length,
          },
        });
        aiLog.cancelRun(runId, "用户取消生成或客户端断开连接");
        throw error;
      }

      aiLog.logEvent(runId, {
        eventType: "model",
        eventName: "model.error",
        content: {
          error: error?.message || String(error),
          elapsedMs: Date.now() - modelStartedAt,
        },
      });
      throw error;
    }

    aiLog.logEvent(runId, {
      eventType: "model",
      eventName: "model.completed",
      content: {
        elapsedMs: Date.now() - modelStartedAt,
        characterCount: fullText.length,
        tokenUsage: extractTokenUsage({ usage_metadata: tokenUsage }),
      },
    });

    // 6. 正常完成后才保存完整 AI 回复（异常/取消时不保存部分内容）
    const replyText = fullText.trim();
    if (!replyText) {
      throw new Error("模型返回内容为空");
    }

    const assistantMessage = await aiLog.withStep(
      runId,
      {
        eventType: "persistence",
        eventName: "message.saved",
        content: { role: "assistant" },
      },
      () => {
        const saved = saveMessage(conversationId, "assistant", replyText);
        touchConversation(conversationId);
        return saved;
      }
    );

    aiLog.completeRun(runId, {
      output: replyText,
      metadata: {
        userMessageId: userMessage.id,
        assistantMessageId: assistantMessage.id,
      },
    });

    return { userMessage, assistantMessage };
  } catch (error) {
    // 取消类错误已在内部记录 cancelled，此处只处理其他异常
    if (!isAbortError(error)) {
      aiLog.failRun(runId, error);
    }
    throw error;
  }
}
