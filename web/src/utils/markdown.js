/*
 * Markdown 渲染工具（统一入口，组件不重复实现转换逻辑）
 * markdown-it 负责 Markdown -> HTML；DOMPurify 负责 HTML 安全过滤（防 XSS）。
 * 流式输出期间 Markdown 可能不完整（如只输出到 **工单分类），
 * markdown-it 对不完整语法会按普通文本渲染，不会抛错，天然兼容流式。
 */

import MarkdownIt from 'markdown-it'
import DOMPurify from 'dompurify'

// 配置：开启常用语法（标题/列表/表格/代码块/引用等），链接安全校验
const md = new MarkdownIt({
  html: false, // 不透传原始 HTML（安全优先，模型输出中的 HTML 全部转义）
  linkify: true,
  breaks: false,
  typographer: false,
})

// 外部链接统一加安全属性（防 tabnabbing）；仅在 DOMPurify 完成初始化时注册
if (typeof DOMPurify.addHook === 'function') {
  DOMPurify.addHook('afterSanitizeAttributes', (node) => {
    if (node.tagName === 'A' && node.getAttribute('href')) {
      node.setAttribute('target', '_blank')
      node.setAttribute('rel', 'noopener noreferrer')
    }
  })
}

// Markdown 文本 -> 安全 HTML（model 输出必须经过此函数，不允许直接 v-html 原文）
export function renderMarkdown(text) {
  if (!text) return ''
  const html = md.render(String(text))
  return DOMPurify.sanitize(html)
}
