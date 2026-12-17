<script setup>
// 右侧聊天窗口：消息展示 + 输入区域（Enter 发送，Shift+Enter 换行）
import { ref, watch, nextTick } from 'vue'
import { ElMessage } from 'element-plus'
import { Menu } from '@element-plus/icons-vue'
import ChatMessage from './ChatMessage.vue'

const props = defineProps({
  conversation: { type: Object, default: null },
  messages: { type: Array, default: () => [] },
  sending: { type: Boolean, default: false },
  error: { type: String, default: '' },
})

const emit = defineEmits(['send', 'toggle-sidebar'])

// 输入内容（defineModel 与父组件 v-model 绑定）
const inputContent = defineModel({ default: '' })

const messageListRef = ref(null)

// 提交消息（空内容禁止发送，请求期间禁止重复发送）
function submit() {
  if (props.sending) return
  if (!inputContent.value.trim()) {
    ElMessage.warning('请输入消息内容')
    return
  }
  emit('send', inputContent.value.trim())
}

// Enter 发送，Shift + Enter 换行（兼容中文输入法组合键）
function handleKeydown(event) {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault()
    submit()
  }
}

// 新消息或发送中状态变化时自动滚动到底部
watch(
  () => [props.messages.length, props.sending],
  () => {
    nextTick(() => {
      const list = messageListRef.value
      if (list) list.scrollTop = list.scrollHeight
    })
  }
)
</script>

<template>
  <section class="chat-window">
    <header class="chat-header">
      <el-button
        class="menu-toggle"
        text
        @click="emit('toggle-sidebar')"
      >
        <el-icon><Menu /></el-icon>
      </el-button>
      <span class="header-title">{{ conversation ? conversation.title : '银行工单智能助手' }}</span>
    </header>

    <div ref="messageListRef" class="message-list">
      <template v-if="messages.length > 0">
        <ChatMessage
          v-for="item in messages"
          :key="item.id"
          :message="item"
        />
      </template>

      <div v-else class="welcome">
        <h3>你好，我是银行业务工单智能助手</h3>
        <p>可以帮你理解工单、分析问题并提供核查建议。例如：</p>
        <ul>
          <li>粘贴一段客户工单，让我帮你分析问题分类和优先级</li>
          <li>追问“涉及哪些系统”“应该先查哪个”</li>
        </ul>
      </div>
    </div>

    <footer class="input-area">
      <el-input
        v-model="inputContent"
        type="textarea"
        :autosize="{ minRows: 2, maxRows: 6 }"
        :maxlength="2000"
        show-word-limit
        resize="none"
        placeholder="给助手发送消息…（Enter 发送，Shift + Enter 换行）"
        @keydown="handleKeydown"
      />
      <el-button
        type="primary"
        :loading="sending"
        :disabled="sending"
        @click="submit"
      >
        发送
      </el-button>
    </footer>

    <p v-if="error" class="error-text">{{ error }}</p>
  </section>
</template>

<style scoped>
.chat-window {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-width: 0;
  background: #fff;
}

.chat-header {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 14px 24px;
  font-size: 15px;
  font-weight: 600;
  color: #1f2329;
  border-bottom: 1px solid #f0f0f1;
}

.header-title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 菜单按钮仅窄屏显示 */
.menu-toggle {
  display: none;
}

.message-list {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 20px 24px;
}

.welcome {
  max-width: 480px;
  margin: 60px auto;
  text-align: center;
  color: #6b6375;
}

.welcome h3 {
  margin: 0 0 8px;
  color: #1f2329;
}

.welcome ul {
  margin: 12px 0 0;
  padding-left: 20px;
  line-height: 1.9;
}

.input-area {
  display: flex;
  align-items: flex-end;
  gap: 12px;
  padding: 12px 24px 16px;
}

.input-area .el-button {
  flex-shrink: 0;
}

.error-text {
  margin: 0 24px 12px;
  color: #f56c6c;
  font-size: 13px;
  word-break: break-word;
}

/* 窄屏：压缩内边距，菜单按钮显示，消息气泡放宽 */
@media (max-width: 768px) {
  .chat-header {
    padding: 12px 16px;
  }

  .menu-toggle {
    display: inline-flex;
  }

  .message-list {
    padding: 16px;
  }

  .input-area {
    padding: 10px 16px 12px;
  }

  .error-text {
    margin: 0 16px 10px;
  }
}

/* 中等屏幕：适度压缩 */
@media (max-width: 1024px) {
  .message-list {
    padding: 16px 20px;
  }

  .input-area {
    padding: 10px 20px 12px;
  }
}
</style>
