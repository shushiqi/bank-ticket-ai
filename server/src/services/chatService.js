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

// 根据首条用户消息生成简短标题
function makeTitle(content) {
  const title = content.trim().replace(/\s+/g, " ");
  return title.length > MAX_TITLE_LENGTH
    ? title.slice(0, MAX_TITLE_LENGTH)
    : title;
}

// 发送消息：读取历史 -> 保存用户消息 -> 调用模型 -> 保存 AI 回复
export async function sendChatMessage(conversationId, content) {
  // 1. 先读取历史消息（不包含本次尚未保存的用户消息）
  const history = getRecentMessages(conversationId);

  // 2. 保存用户消息（模型调用失败时保留，供后续重试）
  const userMessage = saveMessage(conversationId, "user", content);

  // 3. 首次发送消息时，用首条消息生成标题（后续不再覆盖）
  if (history.length === 0) {
    updateConversationTitle(conversationId, makeTitle(content));
  }

  // 4. 组装上下文并调用 Xing4.1
  const messages = buildChatMessages(history, content);
  const reply = await model.invoke(messages);

  const text = extractText(reply?.content).trim();
  if (!text) {
    throw new Error("模型返回内容为空");
  }

  // 5. 保存 AI 回复并更新对话更新时间
  const assistantMessage = saveMessage(conversationId, "assistant", text);
  touchConversation(conversationId);

  return { userMessage, assistantMessage };
}

// 流式发送消息：读取历史 -> 保存用户消息 -> 模型流式生成（实时回调）-> 保存完整 AI 回复
// onToken: 每收到一个文本块回调；signal: AbortSignal，客户端取消时中断模型流
export async function streamChatMessage(conversationId, content, { onToken, signal } = {}) {
  // 1. 先读取历史消息（不包含本次尚未保存的用户消息）
  const history = getRecentMessages(conversationId);

  // 2. 保存用户消息（模型调用失败或取消时保留，供后续重试）
  const userMessage = saveMessage(conversationId, "user", content);

  // 3. 首次发送消息时，用首条消息生成标题（后续不再覆盖）
  if (history.length === 0) {
    updateConversationTitle(conversationId, makeTitle(content));
  }

  // 4. 组装上下文并流式调用 Xing4.1（signal 支持官方 AbortSignal 取消）
  const messages = buildChatMessages(history, content);
  const stream = await model.stream(messages, { signal });

  // 5. 逐块提取文本，实时推送前端，并累计完整回复
  let fullText = "";
  for await (const chunk of stream) {
    const text = extractText(chunk?.content);
    if (text) {
      fullText += text;
      if (typeof onToken === "function") onToken(text);
    }
  }

  // 6. 正常完成后才保存完整 AI 回复（异常/取消时不保存部分内容）
  const replyText = fullText.trim();
  if (!replyText) {
    throw new Error("模型返回内容为空");
  }

  const assistantMessage = saveMessage(conversationId, "assistant", replyText);
  touchConversation(conversationId);

  return { userMessage, assistantMessage };
}
