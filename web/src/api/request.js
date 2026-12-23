/*
 * 统一 Axios 实例与 API 基础地址
 * 所有 API 模块复用同一个实例，不在页面中重复创建
 * API 基础地址：优先使用 VITE_API_BASE_URL（生产环境指向 Render 后端），
 * 未配置时回退到 /api（本地开发由 Vite 代理转发到 http://localhost:3000）
 */
import axios from 'axios'

export const API_BASE = import.meta.env.VITE_API_BASE_URL || '/api'

const request = axios.create({
  baseURL: API_BASE,
  timeout: 60000,
})

export default request
