<script setup lang="ts">
import { exportApi } from '@/services/api'
import { useUiStore } from '@/stores/ui'

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{ (e: 'close'): void }>()
const ui = useUiStore()

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

async function exportPdf() {
  try {
    const blob = await exportApi.pdf()
    download(blob, 'recall-错题本.pdf')
    ui.toast('已导出 PDF 📄')
    emit('close')
  } catch {
    ui.toast('导出失败')
  }
}
async function exportMd() {
  try {
    const blob = await exportApi.markdown()
    download(blob, 'recall-错题本.md')
    ui.toast('已导出 Markdown 📝')
    emit('close')
  } catch {
    ui.toast('导出失败')
  }
}
</script>

<template>
  <div v-if="open" class="fixed inset-0 z-[65] flex items-center justify-center bg-black/30 p-4" @click.self="emit('close')">
    <div class="w-[420px] max-w-full rounded-2xl bg-white p-5 shadow-card">
      <div class="mb-4 flex items-center justify-between">
        <h3 class="text-lg font-bold text-ink">⬇ 导出错题本</h3>
        <button class="rounded-full p-1 text-ink-2 hover:bg-brand-soft" @click="emit('close')">✕</button>
      </div>
      <p class="mb-4 text-sm text-ink-2">选择导出格式，将包含题目、学科、知识点、错因与 AI 解析。</p>
      <div class="flex gap-3">
        <button class="flex flex-1 flex-col items-center gap-1 rounded-xl border border-line py-4 text-sm text-ink-2 transition hover:border-brand hover:bg-brand-soft" @click="exportPdf">
          <span class="text-2xl">📄</span>PDF
        </button>
        <button class="flex flex-1 flex-col items-center gap-1 rounded-xl border border-line py-4 text-sm text-ink-2 transition hover:border-brand hover:bg-brand-soft" @click="exportMd">
          <span class="text-2xl">📝</span>Markdown
        </button>
      </div>
    </div>
  </div>
</template>
