<script setup>
// 单条聊天消息展示：用户消息纯文本，AI 消息 Markdown 渲染（经安全过滤）
// 生成中的 AI 消息末尾显示光标
import { computed } from 'vue'
import { renderMarkdown } from '../../utils/markdown.js'

const props = defineProps({
  message: { type: Object, required: true },
  generating: { type: Boolean, default: false },
})

// AI 消息的 Markdown HTML（流式期间内容不完整也能安全渲染；用户消息不走此逻辑）
const renderedContent = computed(() =>
  props.message.role === 'assistant' ? renderMarkdown(props.message.content) : ''
)
</script>

<template>
  <div class="chat-message" :class="message.role">
    <!-- 用户消息：沿用纯文本展示；AI 消息：Markdown 渲染（v-html 内容为 DOMPurify 过滤后的安全 HTML） -->
    <div
      v-if="message.role === 'assistant'"
      class="bubble md-content"
      v-html="renderedContent"
    />
    <div v-else class="bubble">{{ message.content }}</div>
    <span v-if="generating && message.role === 'assistant'" class="cursor" />
  </div>
</template>

<style scoped>
.chat-message {
  display: flex;
  margin-bottom: 16px;
}

.chat-message.user {
  justify-content: flex-end;
}

.bubble {
  max-width: 70%;
  padding: 10px 14px;
  border-radius: 12px;
  line-height: 1.6;
  word-break: break-word;
}

/* 用户消息保持纯文本换行；AI 消息由 Markdown 排版控制段落 */
.chat-message.user .bubble {
  white-space: pre-wrap;
  background: #2563eb;
  color: #fff;
}

.chat-message.assistant .bubble {
  background: #f2f3f5;
  color: #1f2329;
}

/* ---------- Markdown 排版（参考 ChatGPT 风格） ---------- */
.md-content :deep(p) {
  margin: 0 0 8px;
}

.md-content :deep(p:last-child) {
  margin-bottom: 0;
}

.md-content :deep(h1),
.md-content :deep(h2),
.md-content :deep(h3),
.md-content :deep(h4) {
  margin: 14px 0 8px;
  font-weight: 600;
  line-height: 1.4;
}

.md-content :deep(h1) { font-size: 18px; }
.md-content :deep(h2) { font-size: 16px; }
.md-content :deep(h3) { font-size: 15px; }
.md-content :deep(h4) { font-size: 14px; }

.md-content :deep(strong) {
  font-weight: 600;
}

.md-content :deep(ul),
.md-content :deep(ol) {
  margin: 0 0 8px;
  padding-left: 22px;
}

.md-content :deep(li) {
  margin: 2px 0;
}

.md-content :deep(blockquote) {
  margin: 8px 0;
  padding: 2px 12px;
  border-left: 3px solid #d3d4d8;
  color: #6b6375;
}

.md-content :deep(hr) {
  margin: 12px 0;
  border: none;
  border-top: 1px solid #e0e0e4;
}

/* 行内代码 */
.md-content :deep(code) {
  padding: 2px 5px;
  border-radius: 4px;
  background: #eceef1;
  font-family: ui-monospace, Consolas, monospace;
  font-size: 13px;
}

/* 代码块：独立背景区域，横向滚动防溢出 */
.md-content :deep(pre) {
  margin: 8px 0;
  padding: 10px 12px;
  border-radius: 8px;
  background: #eceef1;
  overflow-x: auto;
}

.md-content :deep(pre code) {
  padding: 0;
  background: transparent;
}

/* 表格：容器内横向滚动，不撑破聊天窗口 */
.md-content :deep(table) {
  display: block;
  max-width: 100%;
  overflow-x: auto;
  border-collapse: collapse;
  margin: 8px 0;
}

.md-content :deep(th),
.md-content :deep(td) {
  padding: 6px 12px;
  border: 1px solid #e0e0e4;
  text-align: left;
}

.md-content :deep(th) {
  background: #e9eaee;
  font-weight: 600;
}

/* 生成中的 AI 消息末尾光标 */
.cursor {
  display: inline-block;
  width: 8px;
  height: 16px;
  margin-left: 2px;
  vertical-align: text-bottom;
  background: #4b4b52;
  animation: cursor-blink 1s step-end infinite;
}

@keyframes cursor-blink {
  50% {
    opacity: 0;
  }
}

/* 窄屏：气泡放宽，避免过窄换行 */
@media (max-width: 768px) {
  .bubble {
    max-width: 85%;
  }
}
</style>
