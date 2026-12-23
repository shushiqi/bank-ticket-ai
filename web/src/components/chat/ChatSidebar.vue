<script setup>
// 左侧对话历史侧边栏：新建、切换、删除（删除前确认）
import { ElMessageBox } from 'element-plus'
import { Delete } from '@element-plus/icons-vue'

const props = defineProps({
  conversations: { type: Array, default: () => [] },
  demoConversations: { type: Array, default: () => [] },
  activeId: { type: Number, default: null },
  creating: { type: Boolean, default: false },
})

const emit = defineEmits(['create', 'select', 'delete'])

// 删除确认（示例会话不可删除，不触发删除）
function handleDelete(conversation) {
  if (conversation.isDemo) return
  ElMessageBox.confirm(`确定删除对话“${conversation.title}”吗？删除后不可恢复。`, '删除对话', {
    confirmButtonText: '删除',
    cancelButtonText: '取消',
    type: 'warning',
  })
    .then(() => emit('delete', conversation.id))
    .catch(() => {})
}
</script>

<template>
  <aside class="chat-sidebar">
    <div class="sidebar-header">
      <span class="app-name">银行工单智能助手</span>
    </div>

    <el-button
      class="new-btn"
      type="primary"
      :loading="creating"
      :disabled="creating"
      @click="emit('create')"
    >
      新建对话
    </el-button>

    <div class="conversation-list">
      <!-- 真实历史会话 -->
      <template v-if="conversations.length > 0">
        <div class="group-label">历史对话</div>
        <div
          v-for="item in conversations"
          :key="item.id"
          class="conversation-item"
          :class="{ active: String(item.id) === String(activeId) }"
          @click="emit('select', item.id)"
        >
          <span class="title">{{ item.title }}</span>
          <el-icon class="delete-icon" @click.stop="handleDelete(item)">
            <Delete />
          </el-icon>
        </div>
      </template>

      <!-- 示例会话（前端静态数据，不可删除） -->
      <div class="demo-group">
        <div class="group-label">示例会话</div>
        <div
          v-for="item in demoConversations"
          :key="item.id"
          class="conversation-item demo-item"
          :class="{ active: String(item.id) === String(activeId) }"
          @click="emit('select', item.id)"
        >
          <span class="title">{{ item.title }}</span>
          <span class="demo-tag">示例</span>
        </div>
      </div>

      <div v-if="conversations.length === 0 && demoConversations.length === 0" class="empty-tip">
        暂无历史对话
      </div>
    </div>

    <div class="sidebar-footer">v1.0</div>
  </aside>
</template>

<style scoped>
.chat-sidebar {
  width: 260px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  background: #f7f7f8;
  border-right: 1px solid #e5e4e7;
}

.sidebar-header {
  padding: 16px 16px 12px;
}

.app-name {
  font-size: 16px;
  font-weight: 600;
  color: #1f2329;
}

.new-btn {
  margin: 0 16px 12px;
  width: calc(100% - 32px);
}

.conversation-list {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 0 8px;
}

.conversation-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border-radius: 8px;
  cursor: pointer;
}

.conversation-item:hover {
  background: #ececee;
}

.conversation-item.active {
  background: #e3e3e6;
}

.title {
  flex: 1;
  font-size: 14px;
  color: #1f2329;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.delete-icon {
  color: #9b9ba0;
  flex-shrink: 0;
}

.delete-icon:hover {
  color: #f56c6c;
}

.empty-tip {
  padding: 16px 10px;
  font-size: 13px;
  color: #9b9ba0;
  text-align: center;
}

/* 分组标题与示例会话组 */
.group-label {
  padding: 12px 10px 4px;
  font-size: 12px;
  color: #9b9ba0;
}

.demo-group {
  margin-top: 4px;
}

.demo-item {
  cursor: default;
}

.demo-tag {
  flex-shrink: 0;
  font-size: 11px;
  color: #8a6d3b;
  background: #f5ebd6;
  border: 1px solid #e8d9b0;
  border-radius: 4px;
  padding: 1px 6px;
}

.sidebar-footer {
  padding: 12px 16px;
  font-size: 12px;
  color: #b3b3b8;
  border-top: 1px solid #e5e4e7;
}

/* 桌面：收起时完全隐藏，聊天区自动占满剩余空间 */
@media (min-width: 769px) {
  .chat-sidebar.is-collapsed {
    display: none;
  }
}

/* 中等屏幕：缩窄侧边栏 */
@media (max-width: 1024px) {
  .chat-sidebar {
    width: 220px;
  }
}

/* 窄屏：侧边栏改为抽屉，默认隐藏，.is-open 时滑出 */
@media (max-width: 768px) {
  .chat-sidebar {
    position: fixed;
    top: 0;
    bottom: 0;
    left: 0;
    z-index: 100;
    transform: translateX(-100%);
    transition: transform 0.2s ease;
  }

  .chat-sidebar.is-open {
    transform: none;
    box-shadow: 4px 0 16px rgba(0, 0, 0, 0.12);
  }
}
</style>
