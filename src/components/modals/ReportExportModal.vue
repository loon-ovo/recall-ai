<script setup lang="ts">
/**
 * 学情报表导出弹窗（Dashboard 上「导出报表」按钮专用）
 *
 * 与「导出错题本」ExportModal 是两份**不同**的导出：
 *   - 错题本 = 题目/学科/知识点/错因/AI 解析的清单
 *   - 学情报表 = KPI / 学科分布 / 趋势 / 知识点掌握度 / 复习建议
 *
 * range：本周 / 本月 / 学期 / 全部
 */
import { ref } from 'vue'
import { exportApi } from '@/services/api'
import { useUiStore } from '@/stores/ui'

const props = defineProps<{ open: boolean; initialRange?: 'week' | 'month' | 'term' | 'all' }>()
const emit = defineEmits<{ (e: 'close'): void }>()
const ui = useUiStore()

type Range = 'week' | 'month' | 'term' | 'all'
const ranges: { key: Range; label: string; desc: string }[] = [
  { key: 'week', label: '本周', desc: '过去 7 天' },
  { key: 'month', label: '本月', desc: '过去 30 天' },
  { key: 'term', label: '本学期', desc: '过去 90 天' },
  { key: 'all', label: '全部', desc: '所有时间' },
]
const range = ref<Range>(props.initialRange || 'week')
const busy = ref(false)

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

async function exportPdf() {
  if (busy.value) return
  busy.value = true
  try {
    const blob = await exportApi.reportPdf(range.value)
    const map = { week: '周度', month: '月度', term: '学期', all: '全部' }
    download(blob, `recall-${map[range.value]}学情报表.pdf`)
    ui.toast('学情报表已导出 📊')
    emit('close')
  } catch (e: any) {
    ui.toast('导出失败：' + (e?.message || '请稍后重试'))
  } finally {
    busy.value = false
  }
}
async function exportMd() {
  if (busy.value) return
  busy.value = true
  try {
    const blob = await exportApi.reportMarkdown(range.value)
    const map = { week: '周度', month: '月度', term: '学期', all: '全部' }
    download(blob, `recall-${map[range.value]}学情报表.md`)
    ui.toast('学情报表已导出 📝')
    emit('close')
  } catch (e: any) {
    ui.toast('导出失败：' + (e?.message || '请稍后重试'))
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      class="fixed inset-0 z-[65] flex items-center justify-center bg-black/30 p-4"
      @click.self="emit('close')"
    >
      <div class="w-[460px] max-w-full rounded-2xl bg-white p-5 shadow-card">
        <div class="mb-4 flex items-center justify-between">
          <h3 class="flex items-center gap-2 text-lg font-bold text-ink">
            <span class="rounded-md bg-brand-soft p-1.5 text-brand">📊</span>
            导出学情报表
          </h3>
          <button
            class="rounded-full p-1 text-ink-2 hover:bg-brand-soft"
            @click="emit('close')"
          >✕</button>
        </div>
        <p class="mb-4 text-sm text-ink-2">
          包含 KPI 总览、学科错题分布、知识点掌握度、新增 / 复习趋势、复习建议。
        </p>

        <!-- 时间区间 -->
        <div class="mb-4">
          <div class="mb-1.5 text-xs text-soft">时间区间</div>
          <div class="grid grid-cols-4 gap-2">
            <button
              v-for="r in ranges"
              :key="r.key"
              class="rounded-lg border px-2 py-2 text-center text-xs transition"
              :class="
                range === r.key
                  ? 'border-brand bg-brand-soft text-brand font-semibold'
                  : 'border-line text-ink-2 hover:border-brand/40 hover:bg-brand-soft/50'
              "
              @click="range = r.key"
            >
              <div>{{ r.label }}</div>
              <div class="mt-0.5 text-[10px] text-soft">{{ r.desc }}</div>
            </button>
          </div>
        </div>

        <div class="flex gap-3">
          <button
            class="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-brand px-4 py-2.5 text-sm font-semibold text-white shadow-[0_4px_10px_rgba(91,91,255,.25)] disabled:opacity-50"
            :disabled="busy"
            @click="exportPdf"
          >
            <span>📄</span>
            <span>{{ busy ? '导出中…' : '导出 PDF' }}</span>
          </button>
          <button
            class="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-line px-4 py-2.5 text-sm text-ink-2 transition hover:border-brand hover:bg-brand-soft disabled:opacity-50"
            :disabled="busy"
            @click="exportMd"
          >
            <span>📝</span>
            <span>{{ busy ? '导出中…' : '导出 Markdown' }}</span>
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
