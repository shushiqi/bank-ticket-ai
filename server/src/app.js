/*
 * @Author: error: error: git config user.name & please set dead value or install git && error: git config user.email & please set dead value or install git & please set dead value or install git
 * @Date: 2026-12-16 21:04:05
 * @LastEditors: error: error: git config user.name & please set dead value or install git && error: git config user.email & please set dead value or install git & please set dead value or install git
 * @LastEditTime: 2026-12-16 21:18:55
 * @FilePath: \workingspace\bank-ticket-ai\server\src\app.js
 * @Description: 这是默认设置,请设置`customMade`, 打开koroFileHeader查看配置 进行设置: https://github.com/OBKoro1/koro1FileHeader/wiki/%E9%85%8D%E7%BD%AE
 */

import "dotenv/config";
import express from "express";
import cors from "cors";
import ticketRouter from "./routes/ticket.js";
import chatRouter from "./routes/chat.js";
import aiLogRouter from "./routes/aiLog.js";

// 1. 创建 Express 应用
const app = express();

// 2. 注册中间件
app.use(cors());
app.use(express.json());

// 3. 注册业务路由
app.use("/api/tickets", ticketRouter);
app.use("/api/chat", chatRouter);
app.use("/api/ai-logs", aiLogRouter);

// 4. 获取端口
const PORT = process.env.PORT || 3000;

// 5. 启动服务
app.listen(PORT, () => {
  console.log(`服务已启动：http://localhost:${PORT}`);
});
