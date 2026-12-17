/*
 * @Author: error: error: git config user.name & please set dead value or install git && error: git config user.email & please set dead value or install git & please set dead value or install git
 * @Date: 2026-12-16 21:30:02
 * @LastEditors: error: error: git config user.name & please set dead value or install git && error: git config user.email & please set dead value or install git & please set dead value or install git
 * @LastEditTime: 2026-12-16 21:31:28
 * @FilePath: \workingspace\bank-ticket-ai\web\src\api\ticket.js
 * @Description: 这是默认设置,请设置`customMade`, 打开koroFileHeader查看配置 进行设置: https://github.com/OBKoro1/koro1FileHeader/wiki/%E9%85%8D%E7%BD%AE
 */

import axios from 'axios'

// 创建 Axios 实例
const request = axios.create({
  baseURL: '/api',
  timeout: 60000,
})

// 分析银行工单
export function analyzeTicket(ticket) {
  return request.post('/tickets/analyze', {
    ticket,
  })
}
