/*
 * 聊天接口封装
 * 返回字段与后端响应保持一致（success / data / message），错误向上抛出，不吞掉
 */
import request from './request.js'

// 新建对话
export function createConversation() {
  return request.post('/chat/conversations')
}

// 对话列表（按最近更新时间倒序）
export function getConversations() {
  return request.get('/chat/conversations')
}

// 对话详情（含全部历史消息，按时间正序）
export function getConversationDetail(id) {
  return request.get(`/chat/conversations/${id}`)
}

// 发送消息，返回用户消息与 AI 回复
export function sendMessage(id, content) {
  return request.post(`/chat/conversations/${id}/messages`, { content })
}

// 删除对话（含关联消息）
export function deleteConversation(id) {
  return request.delete(`/chat/conversations/${id}`)
}
