/*
 * AI 执行日志服务（Service）
 * 统一管理 AI 执行过程日志：Run 生命周期、事件记录、步骤计时、敏感信息脱敏
 *
 * 设计原则：
 * 1. 日志服务自身任何异常都不得影响正常 AI 业务（聊天 / 工单分析）。
 * 2. 每个 Run 只能有一个最终状态（success / error / cancelled），重复结束被忽略。
 * 3. 业务异常原样向上抛出，日志异常内部消化，两者互不覆盖。
 * 4. 不记录任何凭证类信息（API Key、Authorization、Cookie、密码、令牌）。
 */

import { randomUUID } from "node:crypto";
import * as repo from "../repositories/aiLogRepository.js";

// Run 终态常量
export const RUN_STATUS = {
  RUNNING: "running",
  SUCCESS: "success",
  ERROR: "error",
  CANCELLED: "cancelled",
};

// 日志模式：debug（默认，记录完整输入输出便于学习调试）/ production（只记录摘要）
export const LOG_MODE = process.env.AI_LOG_MODE === "production" ? "production" : "debug";

// ---------------------------------------------------------------------------
// 敏感信息脱敏
// ---------------------------------------------------------------------------

// 手机号：保留前 3 后 4
function maskPhone(match) {
  return `${match.slice(0, 3)}****${match.slice(7)}`;
}

// 身份证号：保留前 6 后 4
function maskIdCard(match) {
  return `${match.slice(0, 6)}********${match.slice(14)}`;
}

// 银行卡号：保留前 4 后 4
function maskBankCard(match) {
  return match.length >= 8
    ? `${match.slice(0, 4)}${"*".repeat(match.length - 8)}${match.slice(-4)}`
    : "*".repeat(match.length);
}

// 凭证类信息一律抹除（防御性，即使业务层意外带入也不落库）
function maskCredential(match) {
  return "***";
}

// 文本脱敏规则（顺序执行：身份证先处理，避免被银行卡规则误匹配）
const TEXT_RULES = [
  [/(?<!\d)[1-9]\d{5}(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[\dXx](?!\d)/g, maskIdCard],
  [/(?<!\d)[3-6]\d{14,18}(?!\d)/g, maskBankCard],
  [/(?<!\d)1[3-9]\d{9}(?!\d)/g, maskPhone],
  [/[Bb]earer\s+[A-Za-z0-9\-._~+/]+=*/g, maskCredential],
  [/sk-[A-Za-z0-9]{16,}/g, maskCredential],
];

// 对字符串做脱敏
function maskText(text) {
  if (typeof text !== "string") return text;

  let result = text;
  for (const [pattern, mask] of TEXT_RULES) {
    result = result.replace(pattern, mask);
  }
  return result;
}

// 递归脱敏任意 JSON 值（对象 / 数组 / 字符串）
export function maskValue(value) {
  if (typeof value === "string") return maskText(value);
  if (Array.isArray(value)) return value.map(maskValue);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, maskValue(v)])
    );
  }
  return value;
}

// 生产模式下 input/output 只保留长度与摘要预览，不落全文
function toSummary(value) {
  if (typeof value === "string") {
    return {
      mode: "redacted",
      length: value.length,
      preview: value.slice(0, 100),
    };
  }
  return { mode: "redacted", length: JSON.stringify(value ?? null).length };
}

// 按当前模式处理 input/output
function sanitizePayload(value) {
  return LOG_MODE === "production" ? toSummary(value) : value;
}

// SQLite TEXT 列只接受字符串：对象统一序列化为 JSON 字符串
function toStorable(value) {
  if (value === undefined || value === null) return null;
  return typeof value === "string" ? value : JSON.stringify(value);
}

// ---------------------------------------------------------------------------
// 基础工具
// ---------------------------------------------------------------------------

// 实际使用的模型名（从配置读取，绝不包含 API Key）
export function getModelName() {
  return process.env.XING_MODEL || "unknown";
}

// LangChain 消息 -> 可读结构（记录实际提交给模型的消息，而不是只记录"构建成功"）
export function serializeMessages(messages) {
  if (!Array.isArray(messages)) return messages;

  return messages.map((message) => {
    let content = message.content;
    if (content !== undefined && content !== null && typeof content !== "string") {
      content = JSON.stringify(content);
    }
    return {
      type: message.type || message.constructor?.name || "unknown",
      content,
    };
  });
}

// ---------------------------------------------------------------------------
// Run 生命周期
// ---------------------------------------------------------------------------

// 开始一次 AI 执行，返回 runId（日志初始化失败时返回 null，后续记录自动跳过）
export function startRun({
  requestType = "chat",
  conversationId,
  modelName = getModelName(),
  input,
  metadata,
}) {
  try {
    const id = randomUUID();
    repo.createRun({
      id,
      conversationId,
      requestType,
      modelName,
      input: toStorable(maskValue(sanitizePayload(input))),
      metadata: maskValue(metadata),
    });
    return id;
  } catch (error) {
    console.error("[aiLog] startRun 失败（不影响业务）：", error?.message || error);
    return null;
  }
}

// 记录事件（content 必须是结构化对象；runId 为 null 时安全跳过）
export function logEvent(runId, { eventType, eventName, content, durationMs } = {}) {
  if (!runId) return;

  try {
    repo.createEvent({
      runId,
      eventType,
      eventName,
      content: maskValue(content ?? {}),
      durationMs,
    });
  } catch (error) {
    console.error(`[aiLog] 记录事件失败 ${eventType}.${eventName}（不影响业务）：`, error?.message || error);
  }
}

// 结束 Run：成功（幂等，已结束的 Run 不会被重复结束）
export function completeRun(runId, { output, metadata } = {}) {
  if (!runId) return false;

  try {
    const merged = { ...(readMetadata(runId) || {}), ...(metadata || {}) };
    return repo.updateRun(runId, {
      status: RUN_STATUS.SUCCESS,
      output: toStorable(maskValue(sanitizePayload(output))),
      metadata: maskValue(merged),
    });
  } catch (error) {
    console.error("[aiLog] completeRun 失败（不影响业务）：", error?.message || error);
    return false;
  }
}

// 结束 Run：失败（保留原始错误信息；不覆盖已结束 Run 的状态）
export function failRun(runId, error) {
  if (!runId) return false;

  try {
    return repo.updateRun(runId, {
      status: RUN_STATUS.ERROR,
      errorMessage: error?.message || String(error),
    });
  } catch (err) {
    console.error("[aiLog] failRun 失败（不影响业务）：", err?.message || err);
    return false;
  }
}

// 结束 Run：取消（用户取消 / 客户端断开）
export function cancelRun(runId, reason = "客户端取消") {
  if (!runId) return false;

  try {
    return repo.updateRun(runId, {
      status: RUN_STATUS.CANCELLED,
      errorMessage: reason,
    });
  } catch (err) {
    console.error("[aiLog] cancelRun 失败（不影响业务）：", err?.message || err);
    return false;
  }
}

// 读取 Run 现有 metadata（合并扩展信息用；失败返回 null）
function readMetadata(runId) {
  try {
    const run = repo.getRunById(runId);
    return run?.metadata ?? null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// 步骤计时
// ---------------------------------------------------------------------------

// 统一步骤记录：自动记录开始 / 完成 / 失败与耗时
// 不改变原函数返回值，不吞掉业务异常（失败时记录后原样抛出）
// content 可以是静态对象，也可以是 (result) => 对象 的函数（用于记录步骤结果细节）
export async function withStep(runId, step, fn) {
  if (!runId || typeof fn !== "function") {
    return await fn();
  }

  const { eventType, eventName, content = {} } = step;
  const staticContent = typeof content === "function" ? {} : content;
  const startedAt = Date.now();

  logEvent(runId, {
    eventType,
    eventName,
    content: { phase: "started", ...staticContent },
  });

  try {
    const result = await fn();
    const durationMs = Date.now() - startedAt;
    const detail = typeof content === "function" ? content(result) : {};

    logEvent(runId, {
      eventType,
      eventName,
      content: { phase: "completed", durationMs, ...staticContent, ...detail },
      durationMs,
    });

    return result;
  } catch (error) {
    logEvent(runId, {
      eventType,
      eventName,
      content: {
        phase: "failed",
        durationMs: Date.now() - startedAt,
        error: error?.message || String(error),
        ...staticContent,
      },
    });

    throw error;
  }
}

// ---------------------------------------------------------------------------
// 查询（供路由层使用；查询异常向上抛出，由路由统一处理）
// ---------------------------------------------------------------------------

export function listRuns(params = {}) {
  return repo.listRuns(params);
}

export function getRunDetail(runId) {
  return repo.getRunDetail(runId);
}

export function deleteRun(runId) {
  return repo.deleteRun(runId);
}

export function deleteAllRuns() {
  return repo.deleteAllRuns();
}
