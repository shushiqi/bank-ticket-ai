
<script setup>
import { ref } from 'vue'
import { ElMessage } from 'element-plus'
import { analyzeTicket } from '../api/ticket.js'

// 工单内容
const ticket = ref('')

// 是否正在分析
const loading = ref(false)

// AI 分析结果
const result = ref(null)

// 提交分析
async function handleAnalyze() {
  if (!ticket.value.trim()) {
    ElMessage.warning('请输入工单内容')
    return
  }

  try {
    loading.value = true
    result.value = null

    const response = await analyzeTicket(ticket.value)

    if (response.data.success) {
      result.value = response.data.data
      ElMessage.success('工单分析完成')
    } else {
      ElMessage.error(response.data.message || '分析失败')
    }
  } catch (error) {
    console.error('工单分析失败：', error)
    ElMessage.error(
      error.response?.data?.message || '请求失败，请稍后重试'
    )
  } finally {
    loading.value = false
  }
}

// 清空内容
function handleReset() {
  ticket.value = ''
  result.value = null
}
</script>

<template>
  <div class="page-container">
    <h2>银行业务工单智能分析助手</h2>

    <!-- 工单输入 -->
    <el-card shadow="never">
      <template #header>
        <span>工单内容</span>
      </template>

      <el-input
        v-model="ticket"
        type="textarea"
        :rows="5"
        maxlength="2000"
        show-word-limit
        placeholder="请输入客户提交的银行业务工单..."
      />

      <div class="actions">
        <el-button
          type="primary"
          :loading="loading"
          @click="handleAnalyze"
        >
          智能分析
        </el-button>

        <el-button @click="handleReset">
          清空
        </el-button>
      </div>
    </el-card>

    <!-- AI 分析结果 -->
    <el-card
      v-if="result"
      shadow="never"
      class="result-card"
    >
      <template #header>
        <span>AI 分析结果</span>
      </template>

      <el-row :gutter="20">
        <el-col :span="12">
          <div class="result-item">
            <span class="label">问题分类</span>
            <span>{{ result.category }}</span>
          </div>
        </el-col>

        <el-col :span="12">
          <div class="result-item">
            <span class="label">优先级</span>
            <el-tag
              :type="{
                高: 'danger',
                中: 'warning',
                低: 'success'
              }[result.priority] || 'info'"
            >
              {{ result.priority }}
            </el-tag>
          </div>
        </el-col>

        <el-col :span="12">
          <div class="result-item">
            <span class="label">客户情绪</span>
            {{ result.emotion }}
          </div>
        </el-col>

        <el-col :span="12">
          <div class="result-item">
            <span class="label">涉及系统</span>
            {{ result.system }}
          </div>
        </el-col>

        <el-col :span="24">
          <div class="result-item">
            <span class="label">问题摘要</span>
            {{ result.summary }}
          </div>
        </el-col>

        <el-col :span="24">
          <div class="result-item">
            <span class="label">建议处理部门</span>
            {{ result.department }}
          </div>
        </el-col>
      </el-row>

      <el-divider />

      <h4>建议处理措施</h4>

      <el-timeline>
        <el-timeline-item
          v-for="(item, index) in result.suggestions"
          :key="index"
          :timestamp="`建议 ${index + 1}`"
        >
          {{ item }}
        </el-timeline-item>
      </el-timeline>
    </el-card>
  </div>
</template>

<style scoped>
.page-container {
  max-width: 1000px;
  margin: 30px auto;
  padding: 0 20px;
}

.page-container h2 {
  margin-bottom: 24px;
}

.actions {
  display: flex;
  justify-content: flex-end;
  margin-top: 16px;
}

.result-card {
  margin-top: 24px;
}

.result-item {
  display: flex;
  align-items: flex-start;
  gap: 16px;
  margin-bottom: 22px;
  line-height: 1.6;
}

.label {
  flex-shrink: 0;
  width: 90px;
  color: #909399;
}

.result-card h4 {
  margin-bottom: 20px;
}
</style>
