
import { ChatOpenAI } from "@langchain/openai";
import { ChatPromptTemplate } from "@langchain/core/prompts";
import { z } from "zod";
import * as aiLog from "./aiLogService.js";

// 1. 定义 AI 输出的数据结构
const TicketAnalysisSchema = z.object({
  category: z.string().describe("工单问题分类"),

  priority: z
    .enum(["高", "中", "低"])
    .describe("工单处理优先级"),

  emotion: z
    .enum(["焦急", "愤怒", "平静", "满意", "其他"])
    .describe("客户情绪"),

  summary: z.string().describe("工单问题摘要"),

  system: z.string().describe("涉及的银行业务系统"),

  department: z.string().describe("建议处理部门"),

  suggestions: z
    .array(z.string())
    .describe("建议人工核查的事项"),
});

// 2. 创建 Xing4.1 模型（聊天功能复用同一个模型实例）
export const model = new ChatOpenAI({
  apiKey: process.env.XING_API_KEY,
  model: process.env.XING_MODEL,
  temperature: 0.2,

  configuration: {
    baseURL: process.env.XING_BASE_URL,
  },
});

// 3. 创建 Prompt 模板
const prompt = ChatPromptTemplate.fromMessages([
  [
    "system",
    `你是一名银行业务工单分析助手。

请根据客户提交的工单，分析问题并输出结构化结果。

分析要求：
1. 根据工单内容判断问题分类。
2. 根据问题影响判断处理优先级。
3. 判断客户当前情绪。
4. 提炼工单核心问题。
5. 识别涉及的银行业务系统。
6. 推荐适合处理的业务部门。
7. 给出具体的人工核查建议。

注意：
- 只能根据工单内容分析，不要编造事实。
- 不要擅自认定资金损失或交易失败原因。
- 不要执行退款、转账或账户操作。
- 涉及资金安全时，应建议人工核查。
- 如果信息不足，不要猜测具体原因。`,
  ],
  [
    "human",
    "请分析以下银行业务工单：\n{ticket}",
  ],
]);

// 4. 为模型添加结构化输出能力
const structuredModel = model.withStructuredOutput(
  TicketAnalysisSchema,
  {
    method: "jsonSchema",
    strict: true,
  }
);

// 5. 组合 Prompt 和模型（chain.invoke 等价于先 prompt.invoke 再 structuredModel.invoke，
//    此处拆分两步，以便记录实际发送给模型的消息结构）
export async function analyzeTicket(ticket, { runId } = {}) {
  // 外部传入 runId 时由调用方（路由）负责 Run 生命周期；否则本服务自建自管
  const ownRun = !runId;
  const activeRunId = runId || aiLog.startRun({ requestType: "ticket_analysis", input: ticket });

  aiLog.logEvent(activeRunId, {
    eventType: "request",
    eventName: "request.received",
    content: { contentLength: ticket.length },
  });
  aiLog.logEvent(activeRunId, {
    eventType: "request",
    eventName: "request.validated",
    content: { contentLength: ticket.length },
  });

  try {
    // 1. 构建 Prompt：记录实际提交给模型的消息结构（System + Human 工单）
    const promptMessages = await prompt.invoke({ ticket });
    aiLog.logEvent(activeRunId, {
      eventType: "prompt",
      eventName: "prompt.built",
      content: {
        messageCount: promptMessages.length,
        messages: aiLog.serializeMessages(promptMessages),
      },
    });

    // 2. 调用 Xing4.1 结构化输出
    aiLog.logEvent(activeRunId, {
      eventType: "model",
      eventName: "model.started",
      content: { model: aiLog.getModelName() },
    });

    const modelStartedAt = Date.now();
    let result;
    try {
      result = await structuredModel.invoke(promptMessages);
    } catch (error) {
      aiLog.logEvent(activeRunId, {
        eventType: "model",
        eventName: "model.error",
        content: {
          error: error?.message || String(error),
          elapsedMs: Date.now() - modelStartedAt,
        },
      });
      throw error;
    }

    aiLog.logEvent(activeRunId, {
      eventType: "model",
      eventName: "model.completed",
      content: { elapsedMs: Date.now() - modelStartedAt },
    });

    // 3. 服务端结构化校验（Zod）
    let parsed;
    try {
      parsed = TicketAnalysisSchema.parse(result);
      aiLog.logEvent(activeRunId, {
        eventType: "result",
        eventName: "structured.parse",
        content: { success: true },
      });
    } catch (error) {
      aiLog.logEvent(activeRunId, {
        eventType: "result",
        eventName: "structured.parse",
        content: {
          success: false,
          error: error?.message || String(error),
        },
      });
      throw error;
    }

    if (ownRun) {
      aiLog.completeRun(activeRunId, { output: parsed });
    }

    return parsed;
  } catch (error) {
    if (ownRun) {
      aiLog.failRun(activeRunId, error);
    }
    throw error;
  }
}
