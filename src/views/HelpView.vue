<script setup lang="ts">
import { ref } from 'vue'
import { useUiStore } from '@/stores/ui'

const ui = useUiStore()

const quicks = [
  { icon: '🚀', title: '快速入门', desc: '5 分钟了解 Recall 的核心用法' },
  { icon: '📷', title: '错题录入指南', desc: '拍照 / 截图 / 文本 / 对话四种方式' },
  { icon: '🤖', title: 'AI 复习使用', desc: 'SM-2 计划与变式题批改' },
  { icon: '📤', title: '导出与同步', desc: 'PDF / Markdown 多端同步' },
]
const steps = [
  { t: '录入错题', d: '拍照或粘贴题目，AI 自动识别学科、知识点与错因' },
  { t: '智能解析', d: '一键生成分步解析、错因归纳与相似练习' },
  { t: '制定计划', d: '基于 SM-2 算法生成每日 / 周度 / 考前复习' },
  { t: '导出复盘', d: '导出 PDF / Markdown，沉淀个人错题库' },
]
const faqs = [
  { q: '如何上传错题图片？', a: '在「错题集」点击「＋ 录入错题」，选择「拍照」或「截图」，系统通过 PaddleOCR-VL 自动识别文字并归档。' },
  { q: 'AI 识别不准确怎么办？', a: '录入后可手动修改识别出的学科、知识点与错因，确认归档即可覆盖。' },
  { q: '复习计划如何生成？', a: '点击「开始复习」，系统依据 SM-2 记忆曲线，按掌握状态自动安排间隔与题量。' },
  { q: '导出错题本失败如何处理？', a: '检查后端服务是否运行，PDF 由 ReportLab 生成、Markdown 为纯文本，可重试或联系支持。' },
]
const openFaq = ref<number | null>(null)
function toggleFaq(i: number) {
  openFaq.value = openFaq.value === i ? null : i
}
function submitFeedback() {
  ui.toast('已提交反馈，感谢支持 ✨')
}
</script>

<template>
  <div class="mx-auto max-w-[960px]">
    <div class="mb-6 rounded-2xl bg-gradient-to-br from-[#7d7dff] to-[#9b8cff] p-6 text-white shadow-card">
      <h1 class="text-2xl font-bold">帮助中心</h1>
      <p class="mt-1 text-sm text-white/85">有问题？先搜搜看，或浏览下方指南。</p>
      <div class="mt-4 flex gap-2">
        <input placeholder="搜索帮助内容…" class="flex-1 rounded-xl border border-white/30 bg-white/15 px-3 py-2 text-sm text-white placeholder-white/70 outline-none" />
        <button class="rounded-xl bg-white px-5 py-2 text-sm font-semibold text-brand" @click="ui.toast('正在搜索…')">搜索</button>
      </div>
    </div>

    <!-- 快捷入口 -->
    <div class="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
      <div v-for="q in quicks" :key="q.title" class="rounded-2xl border border-line bg-white p-4 text-center shadow-card-2 transition hover:-translate-y-0.5 hover:shadow-card">
        <div class="text-3xl">{{ q.icon }}</div>
        <div class="mt-2 text-sm font-bold text-ink">{{ q.title }}</div>
        <div class="mt-1 text-xs text-soft">{{ q.desc }}</div>
      </div>
    </div>

    <div class="grid grid-cols-1 gap-6 md:grid-cols-2">
      <!-- 新手教程 -->
      <div class="rounded-2xl border border-line bg-white p-5 shadow-card">
        <h3 class="mb-4 text-base font-bold text-ink">新手教程</h3>
        <div class="space-y-3">
          <div v-for="(s, i) in steps" :key="i" class="flex items-start gap-3">
            <span class="flex h-7 w-7 flex-none items-center justify-center rounded-full bg-brand text-sm font-bold text-white">{{ i + 1 }}</span>
            <div>
              <div class="text-sm font-medium text-ink">{{ s.t }}</div>
              <div class="text-xs text-soft">{{ s.d }}</div>
            </div>
            <span v-if="i < steps.length - 1" class="ml-3 mt-3 hidden h-4 w-4 text-brand md:block">→</span>
          </div>
        </div>
      </div>

      <!-- FAQ -->
      <div class="rounded-2xl border border-line bg-white p-5 shadow-card">
        <h3 class="mb-4 text-base font-bold text-ink">常见问题</h3>
        <div v-for="(f, i) in faqs" :key="i" class="mb-2 rounded-lg border border-line">
          <button class="flex w-full items-center justify-between px-3 py-2.5 text-left text-sm text-ink-2" @click="toggleFaq(i)">
            {{ f.q }}
            <span class="text-brand">{{ openFaq === i ? '−' : '+' }}</span>
          </button>
          <p v-if="openFaq === i" class="px-3 pb-3 text-xs leading-relaxed text-soft">{{ f.a }}</p>
        </div>
      </div>
    </div>

    <!-- 联系支持 -->
    <div class="mt-6 rounded-2xl border border-line bg-white p-5 shadow-card">
      <h3 class="mb-3 text-base font-bold text-ink">🤝 联系支持</h3>
      <div class="flex flex-col gap-2 sm:flex-row">
        <input placeholder="请描述你遇到的问题或建议…" class="flex-1 rounded-lg border border-line px-3 py-2 text-sm outline-none focus:border-brand" />
        <button class="rounded-lg bg-brand px-5 py-2 text-sm font-semibold text-white" @click="submitFeedback">提交反馈</button>
        <button class="rounded-lg border border-line px-4 py-2 text-sm text-ink-2 hover:bg-brand-soft" @click="ui.toast('查看反馈状态…')">查看状态</button>
      </div>
    </div>
  </div>
</template>
