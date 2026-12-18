<script setup>
// 单条聊天消息展示（纯文本，支持换行；生成中的 AI 消息末尾显示光标）
defineProps({
  message: { type: Object, required: true },
  generating: { type: Boolean, default: false },
})
</script>

<template>
  <div class="chat-message" :class="message.role">
    <div class="bubble">
      {{ message.content }}
      <span v-if="generating" class="cursor" />
    </div>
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
  white-space: pre-wrap;
  word-break: break-word;
}

.chat-message.user .bubble {
  background: #2563eb;
  color: #fff;
}

.chat-message.assistant .bubble {
  background: #f2f3f5;
  color: #1f2329;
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
