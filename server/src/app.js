/*
 * Express 应用入口
 * 职责：中间件注册（CORS / JSON 解析）、健康检查、业务路由挂载、服务启动
 */

import "dotenv/config";
import express from "express";
import cors from "cors";
import ticketRouter from "./routes/ticket.js";
import chatRouter from "./routes/chat.js";
import aiLogRouter from "./routes/aiLog.js";
import { db } from "./db/database.js";

// 1. 创建 Express 应用
const app = express();

// 2. CORS 配置：
// - 生产环境（NODE_ENV=production）必须配置 FRONTEND_URL（逗号分隔可多个），未配置时不开放跨域
// - 本地开发未配置 FRONTEND_URL 时保持宽松，便于前后端分离调试
const frontendUrl = process.env.FRONTEND_URL;
const isProduction = process.env.NODE_ENV === "production";

if (isProduction && !frontendUrl) {
  console.warn(
    "[启动警告] 生产环境未配置 FRONTEND_URL，CORS 将不开放跨域访问。请在后端环境变量中配置前端域名。"
  );
  app.use(cors({ origin: false }));
} else if (frontendUrl) {
  const allowedOrigins = frontendUrl
    .split(",")
    .map((url) => url.trim())
    .filter(Boolean);
  app.use(cors({ origin: allowedOrigins }));
} else {
  app.use(cors());
}

app.use(express.json());

// 3. 健康检查（轻量：只检查数据库连通性，不调用模型 API，不含敏感信息）
app.get("/api/health", (req, res) => {
  let databaseOk = false;
  try {
    db.prepare("SELECT 1").get();
    databaseOk = true;
  } catch (error) {
    console.error("健康检查数据库异常：", error?.message || error);
  }

  const status = databaseOk ? "ok" : "degraded";
  res.status(databaseOk ? 200 : 503).json({
    success: databaseOk,
    data: {
      status,
      environment: process.env.NODE_ENV || "development",
      database: databaseOk ? "ok" : "error",
    },
  });
});

// 4. 注册业务路由
app.use("/api/tickets", ticketRouter);
app.use("/api/chat", chatRouter);
app.use("/api/ai-logs", aiLogRouter);

// 5. 获取端口（本地默认 3000；Render 等平台注入 PORT）
const PORT = process.env.PORT || 3000;

// 6. 启动服务（显式绑定 0.0.0.0，确保平台内网可访问）
app.listen(PORT, "0.0.0.0", () => {
  console.log(
    `服务已启动：http://0.0.0.0:${PORT}（环境：${process.env.NODE_ENV || "development"}）`
  );
});
