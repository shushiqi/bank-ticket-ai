/*
 * 统一 Axios 实例
 * 所有 API 模块复用同一个实例，不在页面中重复创建
 */
import axios from 'axios'

const request = axios.create({
  baseURL: '/api',
  timeout: 60000,
})

export default request
