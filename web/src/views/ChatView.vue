<script setup>
// 聊天主页面：统一管理对话列表、当前对话、消息、输入、loading、错误等状态
import { ref, onMounted, watch } from 'vue'
import { ElMessage } from 'element-plus'
import {
  createConversation,
  getConversations,
  getConversationDetail,
  deleteConversation,
  sendMessageStream,
} from '../api/chat.js'
import ChatSidebar from '../components/chat/ChatSidebar.vue'
import ChatWindow from '../components/chat/ChatWindow.vue'
import { demoConversations } from '../data/demoConversations.js'

// 真实对话列表（按最近更新时间倒序，由后端排序）
const conversationList = ref([])
// 示例会话（前端静态数据，不参与新建/删除等真实操作）
const demoConversationList = demoConversations
// 当前对话 ID
const currentConversationId = ref(null)
// 当前对话基本信息
const currentConversation = ref(null)
// 当前对话消息（时间正序）
const messages = ref([])
// 输入内容（成功发送后清空，失败时保留方便重新发送）
const inputContent = ref('')
// 列表加载中
const loading = ref(false)
// AI 正在生成（流式输出中）
const generating = ref(false)
// 发送或加载失败提示
const error = ref('')

// 最近请求序号：防止快速切换对话时，旧请求返回后覆盖当前会话数据
let requestSeq = 0

// 新建对话请求状态锁：防止连续点击产生重复创建
const isCreatingConversation = ref(false)

// 当前流式生成的 AbortController（供停止生成使用）
let stopAbortController = null

// 侧边栏显隐状态：桌面端控制侧边栏显隐，窄屏控制抽屉开关；刷新后保留
const SIDEBAR_KEY = 'bank-ticket-ai:sidebar-open'
const savedSidebar = localStorage.getItem(SIDEBAR_KEY)
const sidebarOpen = ref(
  savedSidebar === null ? window.innerWidth > 768 : savedSidebar === 'true'
)

// 刷新后恢复最近一次选中的对话
const STORAGE_KEY = 'bank-ticket-ai:current-conversation'

// 从对话列表（含示例）中查找指定对话
function findConversation(id) {
  return (
    conversationList.value.find((item) => item.id === id) ||
    demoConversationList.find((item) => item.id === id)
  )
}

// 是否为示例会话（以显式 isDemo 标记判断，不依赖 ID 前缀）
function isDemoConversation(id) {
  return !!findConversation(id)?.isDemo
}

// 从对话列表中查找真实对话（供发送/新建等真实操作使用）
function findListItem(id) {
  return conversationList.value.find((item) => item.id === id)
}

// 从首条用户消息生成标题（与后端规则一致：截断到 30 字符）
function makeTitle(content) {
  const title = content.trim().replace(/\s+/g, ' ')
  return title.length > 30 ? title.slice(0, 30) : title
}

// 加载对话列表
async function loadConversations() {
  loading.value = true
  try {
    const response = await getConversations()
    conversationList.value = response.data.data
  } catch (err) {
    console.error('加载对话列表失败：', err)
  } finally {
    loading.value = false
  }
}

// 切换到指定对话
async function selectConversation(id) {
  const seq = ++requestSeq
  currentConversationId.value = id
  // 窄屏下选择对话后收起抽屉；桌面端保持侧边栏显示
  if (window.innerWidth <= 768) sidebarOpen.value = false
  currentConversation.value = null
  messages.value = []
  error.value = ''

  // 示例会话：只从本地静态数据读取，不请求后端
  const demo = demoConversationList.find((item) => item.id === id)
  if (demo) {
    currentConversation.value = { ...demo }
    messages.value = demo.messages
    return
  }

  try {
    const response = await getConversationDetail(id)
    if (seq !== requestSeq) return
    currentConversation.value = response.data.data
    messages.value = response.data.data.messages
  } catch (err) {
    if (seq !== requestSeq) return
    console.error('加载对话详情失败：', err)
    error.value = '加载对话失败，请稍后重试'
  }
}

// 新建真实对话（供“新建对话”按钮与示例会话中发送消息共用）
// 流程：状态锁 -> 全局空白真实对话检查 -> 加锁 -> 创建 -> 释放锁
// 返回新建对话 ID；失败返回 null（输入内容保留，由调用方决定）
async function createRealConversation() {
  if (isCreatingConversation.value) return null

  // 全局检查整个真实对话列表（示例会话不参与判断）
  const hasEmptyConversation = conversationList.value.some(
    (item) => !item.isDemo && (item.messageCount ?? 0) === 0
  )
  if (hasEmptyConversation) {
    ElMessage.warning('当前存在未使用的对话，请先发送消息后再新建对话。')
    return null
  }

  isCreatingConversation.value = true

  try {
    const response = await createConversation()
    const conversation = response.data.data
    conversationList.value.unshift(conversation)
    return conversation.id
  } catch (err) {
    console.error('新建对话失败：', err)
    ElMessage.error('创建对话失败，请稍后重试。')
    return null
  } finally {
    isCreatingConversation.value = false
  }
}

// 新建对话并进入空白聊天页
async function handleCreateConversation() {
  const id = await createRealConversation()
  if (id !== null) await selectConversation(id)
}

// 删除真实对话（若删除的是当前对话，自动切换到其他已有对话；示例会话不可删除）
async function handleDeleteConversation(id) {
  if (isDemoConversation(id)) return

  try {
    await deleteConversation(id)
    conversationList.value = conversationList.value.filter(
      (item) => item.id !== id
    )

    if (currentConversationId.value === id) {
      currentConversationId.value = null
      currentConversation.value = null
      messages.value = []
      error.value = ''
      // 优先切换到其他真实对话；没有真实对话时回落到第一条示例会话
      const next = conversationList.value[0] || demoConversationList[0]
      if (next) await selectConversation(next.id)
    }
  } catch (err) {
    console.error('删除对话失败：', err)
    error.value = '删除对话失败，请稍后重试'
  }
}

// 发送消息（SSE 流式）：乐观展示用户消息与生成中的 AI 消息，token 实时追加
async function handleSendMessage(content) {
  let conversationId = currentConversationId.value

  // 示例会话中发送：先自动创建真实会话并切换过去，再走正常发送流程
  // 创建失败时已提示错误并保留输入内容，不会把示例消息写入数据库
  if (conversationId && isDemoConversation(conversationId)) {
    const newId = await createRealConversation()
    if (newId === null) return
    await selectConversation(newId)
    conversationId = newId
  }

  if (!conversationId || generating.value) return

  const seq = requestSeq
  generating.value = true
  error.value = ''
  stopAbortController = new AbortController()

  // 乐观展示用户消息与一条生成中的 AI 消息（所有 token 追加到同一条）
  const optimisticId = Date.now()
  const optimisticUserMessage = { id: optimisticId, role: 'user', content }
  const optimisticAiMessage = { id: optimisticId + 1, role: 'assistant', content: '', generating: true }
  messages.value.push(optimisticUserMessage, optimisticAiMessage)

  // 用户消息即将持久化，立即同步列表消息数（保持空白对话判断与数据库一致）
  const listItem = findListItem(conversationId)
  if (listItem) {
    listItem.messageCount = (listItem.messageCount ?? 0) + 1
  }
  if (currentConversation.value && listItem) {
    currentConversation.value = { ...currentConversation.value, messageCount: listItem.messageCount }
  }

  try {
    await sendMessageStream({
      conversationId,
      content,
      signal: stopAbortController.signal,
      onToken: (text) => {
        if (seq !== requestSeq) return
        // 追加到当前生成中的 AI 消息，不新增消息
        const aiMessage = messages.value[messages.value.length - 1]
        if (aiMessage && aiMessage.role === 'assistant' && aiMessage.generating) {
          aiMessage.content += text
        }
      },
      onDone: (payload) => {
        if (seq !== requestSeq) return

        // 用服务端返回的真实消息 ID 替换乐观的 AI 消息
        const index = messages.value.findIndex((m) => m.id === optimisticAiMessage.id)
        if (index >= 0) {
          messages.value[index] = {
            id: payload.messageId,
            role: 'assistant',
            content: messages.value[index].content,
            generating: false,
          }
        }

        // 同步左侧列表：首次发送生成标题、AI 回复计入消息数
        if (listItem) {
          if (listItem.title === '新建对话') {
            listItem.title = makeTitle(content)
          }
          listItem.messageCount = (listItem.messageCount ?? 0) + 1
          listItem.updatedAt = new Date().toISOString()
        }
        if (currentConversation.value && listItem) {
          currentConversation.value = {
            ...currentConversation.value,
            title: listItem.title,
            messageCount: listItem.messageCount,
          }
        }
        // 生成成功后清空输入框
        inputContent.value = ''
      },
      onError: (message) => {
        if (seq !== requestSeq) return
        console.error('发送消息失败：', message)
        // 用户消息已保留在服务端；移除乐观展示的两条消息，避免刷新后重复显示
        messages.value = messages.value.filter(
          (m) => m.id !== optimisticId && m.id !== optimisticAiMessage.id
        )
        error.value = message
      },
    })
  } finally {
    if (seq === requestSeq) {
      generating.value = false
      stopAbortController = null
    }
  }
}

// 停止生成：中断前端读取并通知后端取消模型流
function handleStopGeneration() {
  stopAbortController?.abort()
}

// 持久化最近选中的真实对话 ID（刷新后恢复；示例会话 ID 不写入，避免请求不存在的会话）
watch(currentConversationId, (id) => {
  if (typeof id === 'number') localStorage.setItem(STORAGE_KEY, String(id))
  else localStorage.removeItem(STORAGE_KEY)
})

// 持久化侧边栏显隐状态（刷新后保留）
watch(sidebarOpen, (open) => {
  localStorage.setItem(SIDEBAR_KEY, String(open))
})

// 页面加载：获取真实对话列表；无真实历史时默认选中第一条示例会话
onMounted(async () => {
  await loadConversations()

  const savedId = localStorage.getItem(STORAGE_KEY)
  if (savedId) {
    const exists = conversationList.value.some(
      (item) => String(item.id) === savedId
    )
    if (exists) await selectConversation(Number(savedId))
    return
  }

  // 没有真实历史时，默认选中第一条示例会话
  if (conversationList.value.length === 0 && demoConversationList.length > 0) {
    await selectConversation(demoConversationList[0].id)
  }
})
</script>

<template>
  <div class="chat-layout">
    <ChatSidebar
      :class="{ 'is-open': sidebarOpen, 'is-collapsed': !sidebarOpen }"
      :conversations="conversationList"
      :demo-conversations="demoConversationList"
      :active-id="currentConversationId"
      :creating="isCreatingConversation"
      @create="handleCreateConversation"
      @select="selectConversation"
      @delete="handleDeleteConversation"
    />

    <ChatWindow
      v-model="inputContent"
      :conversation="currentConversation"
      :messages="messages"
      :generating="generating"
      :error="error"
      :sidebar-open="sidebarOpen"
      @send="handleSendMessage"
      @stop="handleStopGeneration"
      @toggle-sidebar="sidebarOpen = !sidebarOpen"
    />
  </div>
</template>

<style scoped>
.chat-layout {
  flex: 1;
  min-height: 0;
  display: flex;
}
</style>
