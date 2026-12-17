<script setup>
// 聊天主页面：统一管理对话列表、当前对话、消息、输入、loading、错误等状态
import { ref, onMounted, watch } from 'vue'
import {
  createConversation,
  getConversations,
  getConversationDetail,
  sendMessage,
  deleteConversation,
} from '../api/chat.js'
import ChatSidebar from '../components/chat/ChatSidebar.vue'
import ChatWindow from '../components/chat/ChatWindow.vue'

// 对话列表（按最近更新时间倒序，由后端排序）
const conversationList = ref([])
// 当前对话 ID
const currentConversationId = ref(null)
// 当前对话基本信息
const currentConversation = ref(null)
// 当前对话消息（时间正序）
const messages = ref([])
// 输入内容（成功发送后清空，失败时保留方便重新发送）
const inputContent = ref('')
// 列表加载中 / 发送中
const loading = ref(false)
const sending = ref(false)
// 发送或加载失败提示
const error = ref('')

// 最近请求序号：防止快速切换对话时，旧请求返回后覆盖当前会话数据
let requestSeq = 0

// 窄屏下侧边栏抽屉是否展开（仅布局状态）
const sidebarOpen = ref(false)

// 刷新后恢复最近一次选中的对话
const STORAGE_KEY = 'bank-ticket-ai:current-conversation'

// 从对话列表中查找指定对话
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
  sidebarOpen.value = false
  currentConversation.value = null
  messages.value = []
  error.value = ''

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

// 新建对话并进入空白聊天页
async function handleCreateConversation() {
  try {
    const response = await createConversation()
    const conversation = response.data.data
    conversationList.value.unshift(conversation)
    await selectConversation(conversation.id)
  } catch (err) {
    console.error('新建对话失败：', err)
    error.value = '新建对话失败，请稍后重试'
  }
}

// 删除对话（若删除的是当前对话，自动切换到其他已有对话）
async function handleDeleteConversation(id) {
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
      const next = conversationList.value[0]
      if (next) await selectConversation(next.id)
    }
  } catch (err) {
    console.error('删除对话失败：', err)
    error.value = '删除对话失败，请稍后重试'
  }
}

// 发送消息：乐观展示用户消息 -> 请求 -> 追加 AI 回复；失败时移除乐观消息并提示
async function handleSendMessage(content) {
  const conversationId = currentConversationId.value
  if (!conversationId || sending.value) return

  const seq = requestSeq
  sending.value = true
  error.value = ''

  // 乐观展示用户消息；请求失败时移除，避免刷新后同一条消息重复显示
  const optimisticId = Date.now()
  const optimisticUserMessage = { id: optimisticId, role: 'user', content }
  messages.value.push(optimisticUserMessage)

  try {
    const response = await sendMessage(conversationId, content)
    if (seq !== requestSeq) return

    const { userMessage, assistantMessage } = response.data.data

    // 用服务端返回的真实消息替换乐观消息
    const index = messages.value.findIndex((m) => m.id === optimisticId)
    if (index >= 0) messages.value[index] = userMessage
    messages.value.push(assistantMessage)

    // 同步左侧列表：首次发送时用首条消息生成标题，并更新更新时间
    const listItem = findListItem(conversationId)
    if (listItem) {
      if (listItem.title === '新建对话') {
        listItem.title = makeTitle(content)
      }
      listItem.updatedAt = new Date().toISOString()
    }
    if (currentConversation.value && listItem) {
      currentConversation.value = {
        ...currentConversation.value,
        title: listItem.title,
      }
    }
    // 发送成功后清空输入框
    inputContent.value = ''
  } catch (err) {
    if (seq !== requestSeq) return
    console.error('发送消息失败：', err)
    // 用户消息已保留在服务端，移除乐观展示，方便重新发送
    messages.value = messages.value.filter((m) => m.id !== optimisticId)
    error.value = err.response?.data?.message || '发送失败，请稍后重试'
  } finally {
    sending.value = false
  }
}

// 持久化最近选中的对话 ID（刷新后恢复）
watch(currentConversationId, (id) => {
  if (id) localStorage.setItem(STORAGE_KEY, String(id))
  else localStorage.removeItem(STORAGE_KEY)
})

// 页面加载：获取对话列表，并恢复最近一次选中的有效对话
onMounted(async () => {
  await loadConversations()

  const savedId = localStorage.getItem(STORAGE_KEY)
  if (!savedId) return
  const exists = conversationList.value.some(
    (item) => String(item.id) === savedId
  )
  if (exists) await selectConversation(Number(savedId))
})
</script>

<template>
  <div class="chat-layout">
    <ChatSidebar
      :class="{ 'is-open': sidebarOpen }"
      :conversations="conversationList"
      :active-id="currentConversationId"
      @create="handleCreateConversation"
      @select="selectConversation"
      @delete="handleDeleteConversation"
    />

    <ChatWindow
      v-model="inputContent"
      :conversation="currentConversation"
      :messages="messages"
      :sending="sending"
      :error="error"
      @send="handleSendMessage"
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
