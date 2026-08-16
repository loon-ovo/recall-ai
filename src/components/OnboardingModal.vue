<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { useUiStore } from '@/stores/ui'
import { settingsApi } from '@/services/api'

const ui = useUiStore()

const visible = ref(false)
const aiConfigured = ref(false)
const checking = ref(false)

async function checkAi() {
  checking.value = true
  try {
    const s = await settingsApi.get()
    aiConfigured.value = !!(s?.silicon?.apiKeyMasked || s?.deepseek?.apiKeyMasked)
  } catch {
    aiConfigured.value = false
  } finally {
    checking.value = false
  }
}

function finish() {
  try {
    localStorage.setItem('recall.onboarded', '1')
  } catch {
    /* ignore */
  }
  visible.value = false
}

onMounted(async () => {
  // 已经引导过 → 不打扰
  if (localStorage.getItem('recall.onboarded') === '1') return
  await checkAi()
  // 只在「AI 尚未配置」时强制引导；已配置则直接进产品
  if (!aiConfigured.value) visible.value = true
})
</script>

<template>
  <Teleport to="body">
    <div
      v-if="visible"
      class="fixed inset-0 z-[55] flex items-center justify-center bg-black/40 px-4 backdrop-blur-sm"
    >
      <div class="w-full max-w-[460px] overflow-hidden rounded-2xl bg-white shadow-card">
        <!-- 头部 -->
        <div class="bg-gradient-to-br from-[#7d7dff] to-[#9b8cff] px-6 py-5 text-white">
          <p class="text-[11px] font-medium text-white/80">欢迎使用 Recall · AI 错题本</p>
          <h2 class="mt-1 text-lg font-extrabold">两步快速上手 ✨</h2>
          <p class="mt-1 text-xs text-white/85">配置好 AI，再录入你的第一道错题，就能开始智能复习。</p>
        </div>

        <div class="space-y-3 px-6 py-5">
          <!-- 第 1 步：配置 AI -->
          <div
            class="rounded-xl border p-4"
            :class="aiConfigured ? 'border-emerald-200 bg-emerald-50' : 'border-line bg-page'"
          >
            <div class="flex items-center gap-2">
              <span
                class="flex h-6 w-6 flex-none items-center justify-center rounded-full text-xs font-bold"
                :class="aiConfigured ? 'bg-emerald-500 text-white' : 'bg-brand text-white'"
              >1</span>
              <p class="text-sm font-bold text-ink">配置 AI 服务</p>
              <span
                v-if="aiConfigured"
                class="ml-auto rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-700"
              >已配置 ✓</span>
            </div>
            <p class="mt-2 text-xs leading-relaxed text-soft">
              识别题目、生成解析、AI 答疑都依赖 AI。推荐用
              <b>硅基流动 SiliconFlow</b>（注册即送额度）或 DeepSeek，填入 API Key 即可。
            </p>
            <div class="mt-3 flex items-center gap-2">
              <button
                class="rounded-lg bg-brand px-3 py-1.5 text-xs font-semibold text-white"
                @click="ui.toggleSettings()"
              >⚙ 去配置</button>
              <button
                v-if="!aiConfigured"
                class="rounded-lg border border-line px-3 py-1.5 text-xs text-ink-2 hover:bg-brand-soft"
                :disabled="checking"
                @click="checkAi()"
              >{{ checking ? '检测中…' : '我已配好，重新检测' }}</button>
            </div>
          </div>

          <!-- 第 2 步：录入错题 -->
          <div class="rounded-xl border border-line bg-page p-4">
            <div class="flex items-center gap-2">
              <span class="flex h-6 w-6 flex-none items-center justify-center rounded-full bg-brand text-xs font-bold text-white">2</span>
              <p class="text-sm font-bold text-ink">录入第一道错题</p>
            </div>
            <p class="mt-2 text-xs leading-relaxed text-soft">
              支持拍照 / 截图 / 粘贴 / 文本录入，AI 会自动识别题目、知识点与错因。
            </p>
            <div class="mt-3">
              <button
                class="rounded-lg bg-brand px-3 py-1.5 text-xs font-semibold text-white"
                @click="ui.openEntry()"
              >＋ 去录入</button>
            </div>
          </div>
        </div>

        <!-- 底部 -->
        <div class="flex items-center justify-between border-t border-line px-6 py-3">
          <button class="text-xs text-soft hover:text-ink" @click="finish">跳过引导</button>
          <button
            class="rounded-lg bg-ink px-4 py-1.5 text-xs font-semibold text-white disabled:opacity-40"
            :disabled="!aiConfigured"
            :title="aiConfigured ? '' : '请先完成第 1 步配置 AI'"
            @click="finish"
          >开始使用 →</button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
