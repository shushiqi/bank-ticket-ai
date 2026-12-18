<script setup>
// 右侧聊天窗口：消息展示 + 输入区域（Enter 发送，Shift+Enter 换行）
// 空白对话时输入框居中偏上，有消息后回到底部
import { ref, computed, watch, nextTick } from 'vue'
import { ElMessage } from 'element-plus'
import { Fold, Expand } from '@element-plus/icons-vue'
import ChatMessage from './ChatMessage.vue'

const props = defineProps({
  conversation: { type: Object, default: null },
  messages: { type: Array, default: () => [] },
  generating: { type: Boolean, default: false },
  error: { type: String, default: '' },
  sidebarOpen: { type: Boolean, default: true },
})

const emit = defineEmits(['send', 'stop', 'toggle-sidebar'])

// 输入内容（defineModel 与父组件 v-model 绑定）
const inputContent = defineModel({ default: '' })

const messageListRef = ref(null)
// 用户是否处于底部附近（决定新内容是否自动滚动到底部）
const nearBottom = ref(true)

// 空白状态：无选中对话，或当前对话还没有任何消息
const isEmpty = computed(
  () => !props.conversation || props.messages.length === 0
)

// 提交消息（空内容禁止发送，生成期间禁止重复发送）
function submit() {
  if (props.generating) return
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

// 滚动位置变化时更新“是否贴近底部”（用户上翻查看历史时不强制拉回）
function handleMessagesScroll() {
  const list = messageListRef.value
  if (!list) return
  nearBottom.value = list.scrollHeight - list.scrollTop - list.clientHeight < 60
}

// 新消息到达时，仅当用户处于底部附近才自动滚动到底部
watch(
  () => props.messages.length,
  () => {
    nextTick(() => {
      const list = messageListRef.value
      if (list && nearBottom.value) list.scrollTop = list.scrollHeight
    })
  }
)
</script>

<template>
  <section class="chat-window">
    <header class="chat-header">
      <el-button
        class="sidebar-toggle"
        text
        :title="sidebarOpen ? '收起侧边栏' : '展开侧边栏'"
        @click="emit('toggle-sidebar')"
      >
        <el-icon>
          <Fold v-if="sidebarOpen" />
          <Expand v-else />
        </el-icon>
      </el-button>
      <span class="header-title">
        {{ conversation ? conversation.title : '银行工单智能助手' }}
      </span>
    </header>

    <!-- 有消息：消息列表 + 底部输入框 -->
    <template v-if="!isEmpty">
      <div ref="messageListRef" class="message-list" @scroll="handleMessagesScroll">
        <ChatMessage
          v-for="(item, index) in messages"
          :key="item.id"
          :message="item"
          :generating="generating && index === messages.length - 1 && item.role === 'assistant'"
        />
      </div>

      <footer class="input-area">
        <div class="composer">
          <el-input
            v-model="inputContent"
            class="composer-input"
            type="textarea"
            :autosize="{ minRows: 1, maxRows: 6 }"
            :maxlength="2000"
            show-word-limit
            resize="none"
            placeholder="给助手发送消息…（Enter 发送，Shift + Enter 换行）"
            @keydown="handleKeydown"
          />
          <el-button
            v-if="!generating"
            class="composer-send"
            type="primary"
            :disabled="generating"
            @click="submit"
          >
            发送
          </el-button>
          <el-button
            v-else
            class="composer-send"
            type="danger"
            @click="emit('stop')"
          >
            停止生成
          </el-button>
        </div>
      </footer>
    </template>

    <!-- 空白对话：欢迎语在上方，输入框在剩余区域垂直居中（略微高于整屏中心） -->
    <div v-else class="empty-stage">
      <div class="welcome">
        <h3>你好，我是银行业务工单智能助手</h3>
        <p>可以帮你理解工单、分析问题并提供核查建议。</p>
      </div>

      <div class="composer-slot">
        <div class="composer composer-center">
          <!-- 空白态使用 rows 固定行数（autosize 会写入内联高度，阻止 CSS 拉伸） -->
          <el-input
            v-model="inputContent"
            class="composer-input"
            type="textarea"
            rows="2"
            :maxlength="2000"
            show-word-limit
            resize="none"
            placeholder="给助手发送消息…（Enter 发送，Shift + Enter 换行）"
            @keydown="handleKeydown"
          />
          <el-button
            v-if="!generating"
            class="composer-send"
            type="primary"
            :disabled="generating"
            @click="submit"
          >
            发送
          </el-button>
          <el-button
            v-else
            class="composer-send"
            type="danger"
            @click="emit('stop')"
          >
            停止生成
          </el-button>
        </div>
      </div>
    </div>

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

/* 侧边栏显隐按钮：始终可见，悬停有背景反馈 */
.sidebar-toggle {
  display: inline-flex;
  width: 32px;
  height: 32px;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  border-radius: 8px;
  color: #4b4b52;
}

.sidebar-toggle:hover {
  background: #f0f0f2;
}

.header-title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 有消息：消息列表独立滚动 */
.message-list {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 20px 24px;
}

/* 空白对话：欢迎语固定在上方，输入框在剩余区域垂直居中 */
.empty-stage {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  padding: 24px;
  overflow: hidden;
}

.welcome {
  flex: none;
  margin: 1vh 0 0;
  max-width: 480px;
  text-align: center;
  color: #6b6375;
}

.welcome h3 {
  margin: 0 0 8px;
  color: #1f2329;
}

.welcome p {
  margin: 0;
  line-height: 1.8;
}

/* 输入框所在的居中区域：占据剩余空间，底部留白使输入框中心略高于整屏中心 */
.composer-slot {
  flex: 1;
  min-height: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding-bottom: 14vh;
}

/* 输入框容器：圆角边框、柔和配色、聚焦时轻微高亮 */
.composer {
  display: flex;
  align-items: flex-end;
  gap: 8px;
  width: 100%;
  max-width: 800px;
  border: 1px solid #e6e6e9;
  border-radius: 20px;
  background: #fff;
  padding: 10px 10px 10px 16px;
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}

.composer:hover {
  border-color: #d8d8de;
}

.composer:focus-within {
  border-color: #b6c9f2;
  box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.08);
}

/* 输入框占据容器内除发送按钮外的全部空间，textarea 真正覆盖整个可输入区域 */
.composer-input {
  flex: 1;
  min-width: 0;
  min-height: 0;
  align-self: stretch;
}

/* 拉伸填满外层容器（Element Plus 2.x  textarea 直接挂在 .el-input 下，无 .el-textarea 包装层） */
.composer-input :deep(.el-textarea__inner) {
  flex: 1;
  height: 100%;
  border: none;
  box-shadow: none;
  padding: 0;
  background: transparent;
}

.composer-send {
  flex-shrink: 0;
}

/* 空白态输入框：高度约 100px、居中、最大宽度收窄 */
.composer-center {
  max-width: 680px;
  min-height: 100px;
  padding: 12px 16px 10px;
}

.input-area {
  padding: 12px 24px 16px;
}

.input-area .composer {
  margin: 0 auto;
}

.error-text {
  margin: 0 24px 12px;
  color: #f56c6c;
  font-size: 13px;
  word-break: break-word;
}

/* 中等屏幕：适度压缩 */
@media (max-width: 1024px) {
  .message-list {
    padding: 16px 20px;
  }

  .input-area {
    padding: 10px 20px 12px;
  }

  .error-text {
    margin: 0 20px 10px;
  }
}

/* 窄屏：压缩内边距，输入框左右留白随屏幕缩放 */
@media (max-width: 768px) {
  .chat-header {
    padding: 12px 16px;
  }

  .message-list {
    padding: 16px;
  }

  .empty-stage {
    padding: 16px;
  }

  .welcome {
    margin-top: 4vh;
  }

  .composer {
    max-width: none;
    border-radius: 16px;
  }

  .composer-center {
    min-height: 96px;
  }

  .input-area {
    padding: 10px 16px 12px;
  }

  .error-text {
    margin: 0 16px 10px;
  }
}
</style>
