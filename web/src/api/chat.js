/*
 * 聊天接口封装
 * 返回字段与后端响应保持一致（success / data / message），错误向上抛出，不吞掉
 */
import request, { API_BASE } from './request.js'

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

// 发送消息（旧普通接口，保留兼容；页面已改用 sendMessageStream 流式接口）
export function sendMessage(id, content) {
  return request.post(`/chat/conversations/${id}/messages`, { content })
}

// 发送消息（SSE 流式）：通过 ReadableStream 逐段读取 SSE 事件
// signal: AbortSignal（取消生成）；onToken/onDone/onError 为各事件回调
export async function sendMessageStream({ conversationId, content, signal, onToken, onDone, onError }) {
  let response
  try {
    response = await fetch(`${API_BASE}/chat/conversations/${conversationId}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content }),
      signal,
    })
  } catch (err) {
    // 用户主动取消不视为错误
    if (err && err.name === 'AbortError') return
    onError?.('网络请求失败，请稍后重试')
    return
  }

  if (!response.ok || !response.body) {
    onError?.(`请求失败（${response.status}）`)
    return
  }

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  // 解析单个 SSE 事件块（event 行 + data 行，data 为 JSON）
  const parseEvent = (eventText) => {
    let event = 'message'
    let data = ''
    for (const line of eventText.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim()
      else if (line.startsWith('data:')) data += line.slice(5).trim()
    }
    if (!data) return

    let payload
    try {
      payload = JSON.parse(data)
    } catch {
      onError?.('响应数据格式错误')
      return
    }

    if (event === 'token') onToken?.(payload.content)
    else if (event === 'done') onDone?.(payload)
    else if (event === 'error') onError?.(payload.message || '生成失败')
  }

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break

      // 追加到缓冲区，按空行分隔出完整事件（不完整部分留给下一次读取）
      buffer += decoder.decode(value, { stream: true })
      let separatorIndex
      while ((separatorIndex = buffer.indexOf('\n\n')) >= 0) {
        const eventText = buffer.slice(0, separatorIndex)
        buffer = buffer.slice(separatorIndex + 2)
        parseEvent(eventText)
      }
    }

    // 处理流结束时缓冲区与解码器的剩余内容
    const tail = decoder.decode() + buffer
    if (tail.trim()) parseEvent(tail)
  } catch (err) {
    // 用户主动取消不视为错误
    if (err && err.name === 'AbortError') return
    onError?.('读取响应失败，请稍后重试')
  }
}

// 删除对话（含关联消息）
export function deleteConversation(id) {
  return request.delete(`/chat/conversations/${id}`)
}
