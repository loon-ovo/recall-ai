<script setup lang="ts">
import { ref, watch, reactive, onMounted } from 'vue'
import { useUiStore } from '@/stores/ui'
import { settingsApi, type AiProviderCfg } from '@/services/api'

const ui = useUiStore()

/* ---------- 3 个 AI 服务配置（顺序：硅基流动 → DeepSeek → 嵌入 AI） ---------- */
interface ProviderUi {
  name: string
  desc: string
  icon: string
  color: string
  enabled: boolean
  apiKey: string          // 用户输入的 key（保存时发送，未填则不改）
  apiKeyMasked: string    // 后端返回的脱敏 key
  baseUrl: string
  model: string
  modelOptions: string[]
  modelHint: string
  helpUrl: string
  showKey: boolean
  testing: boolean
  lastTest: { ok: boolean; msg: string } | null
}

const providers = reactive<Record<'deepseek' | 'silicon' | 'embed', ProviderUi>>({
  silicon: blank('硅基流动 SiliconFlow', '推荐 / 默认主对话：错题解析 / 知识点归纳 / 变式题 / 批改', '🧊',
    'from-[#22d3ee] to-[#6366f1]',
    true,
    'https://cloud.siliconflow.cn/account/ak',
    [
      // ★ 官方实测存在的模型（用硅基 API 测过，确认可用，避免「点测试连接→400 模型不存在」）
      //   视觉模型（看图专用）—— 上传 / 截图题目时强烈推荐
      'Qwen/Qwen2.5-VL-72B-Instruct',
      'Qwen/Qwen2.5-VL-32B-Instruct',
      'Qwen/Qwen2-VL-72B-Instruct',
      'deepseek-ai/DeepSeek-VL2',
      // Qwen3 系列
      'Qwen/Qwen3-30B-A3B-Instruct-2507',
      'Qwen/Qwen3-14B',
      'Qwen/Qwen3-32B',
      // Qwen2.5 文本系列
      'Qwen/Qwen2.5-72B-Instruct',
      'Qwen/Qwen2.5-32B-Instruct',
      'Qwen/Qwen2.5-14B-Instruct',
      'Qwen/Qwen2.5-7B-Instruct',
      // 推理 / 蒸馏小尺寸
      'deepseek-ai/DeepSeek-V3',
      'deepseek-ai/DeepSeek-R1',
      'deepseek-ai/DeepSeek-R1-0528-Qwen3-8B',
      'THUDM/glm-4-9b-chat',
      '01-ai/Yi-1.5-34B-Chat-16K',
    ],
    '★ 上传 / 截图题目时，强烈推荐用 VL 系列（Qwen2.5-VL-72B / 32B）—— AI 会直接看图识别题目，不再受 OCR 噪声影响',
  ),
  deepseek: blank('DeepSeek', '备用对话：不配也能用，配了当 fallback。', '🐋',
    'from-[#5b5bff] to-[#8a8aff]',
    true,
    'https://platform.deepseek.com/api_keys',
    ['deepseek-chat', 'deepseek-reasoner'],
    '推荐 deepseek-chat (V3)，支持 64K 上下文；reasoner (R1) 适合推理题',
  ),
  embed: blank('嵌入 AI（云端 OCR/视觉）', '可选；不配时前端自动用浏览器端 tesseract.js', '🔍',
    'from-[#a18cd1] to-[#fbc2eb]',
    false,
    'https://help.aliyun.com/document_detail/155970.html',
    ['aliyun-ocr', 'baidu-ocr', 'tencent-ocr'],
    '留空 = 使用浏览器端 tesseract.js，无需任何 Key',
  ),
})

function blank(
  name: string, desc: string, icon: string, color: string,
  enabled: boolean, helpUrl: string, modelOptions: string[], modelHint: string,
): ProviderUi {
  return {
    name, desc, icon, color, enabled, helpUrl, modelOptions, modelHint,
    apiKey: '',
    apiKeyMasked: '',
    baseUrl: '',
    model: '',
    showKey: false,
    testing: false,
    lastTest: null,
  }
}

const loading = ref(false)
const saving = ref(false)

const DEFAULTS: Record<string, { baseUrl: string; model: string }> = {
  deepseek: { baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat' },
  silicon: { baseUrl: 'https://api.siliconflow.cn/v1', model: 'Qwen/Qwen2.5-VL-32B-Instruct' },
  embed: { baseUrl: '', model: '' },
}

/** 用户输入的模型名看起来是错别字 → 给出最接近的有效名 + 解释 */
function suggestModelName(bad: string): string | null {
  const m = bad.trim()
  if (!m) return null
  const lower = m.toLowerCase()
  // 常见笔误：Qwen 没有 3.5 系列；3.5 / 3-0 / 4B 这种命名是 Qwen2.5 的尺寸后缀
  if (
    lower.includes('qwen3.5') ||
    lower.includes('qwen3-0') ||
    (lower.includes('qwen3') && /\b4b\b/.test(lower))
  ) {
    return '硅基流动目前没有 Qwen3-4B（也没有 3.5 系列）。Qwen3 推荐：Qwen/Qwen3-30B-A3B-Instruct-2507（速度/质量平衡）或 Qwen/Qwen3-14B（更快）'
  }
  return null
}

async function loadFromBackend() {
  loading.value = true
  try {
    const s = await settingsApi.get()
    for (const k of ['deepseek', 'silicon', 'embed'] as const) {
      const p = providers[k]
      const cfg: AiProviderCfg = (s as any)[k] || {}
      p.baseUrl = cfg.baseUrl || DEFAULTS[k].baseUrl
      p.model = cfg.model || DEFAULTS[k].model
      p.apiKeyMasked = cfg.apiKeyMasked || ''
      p.apiKey = '' // 用户重新输入才会更新
    }
  } catch (e) {
    ui.toast('读取 AI 设置失败：' + (e as any)?.message)
  } finally {
    loading.value = false
  }
}

async function saveAll() {
  saving.value = true
  try {
    const payload: any = {}
    for (const k of ['deepseek', 'silicon', 'embed'] as const) {
      const p = providers[k]
      payload[k] = {
        apiKey: p.apiKey || undefined,
        baseUrl: p.baseUrl || undefined,
        model: p.model || undefined,
      }
    }
    const updated = await settingsApi.update(payload)
    // 同步后端返回的 masked
    for (const k of ['deepseek', 'silicon', 'embed'] as const) {
      providers[k].apiKeyMasked = (updated as any)[k]?.apiKeyMasked || ''
      providers[k].apiKey = '' // 清空输入框
    }
    ui.toast('已保存所有 AI 服务配置 ✨')
  } catch (e: any) {
    ui.toast('保存失败：' + (e?.response?.data?.detail || e?.message))
  } finally {
    saving.value = false
  }
}

async function testOne(k: 'deepseek' | 'silicon' | 'embed') {
  const p = providers[k]
  if (!p.apiKey && !p.apiKeyMasked) {
    p.lastTest = { ok: false, msg: '请先填入 API Key，再点保存，最后点测试' }
    return
  }
  p.testing = true
  try {
    // 用户在面板里改过的 baseUrl/model/apiKey 都要先落到后端，
    // 否则状态栏返回的还是旧配置（model 不一致就是这个原因）
    const changed: Record<string, unknown> = {}
    if (p.apiKey) changed.apiKey = p.apiKey
    if (p.baseUrl && p.baseUrl !== DEFAULTS[k].baseUrl) changed.baseUrl = p.baseUrl
    if (p.model && p.model !== DEFAULTS[k].model) changed.model = p.model
    if (Object.keys(changed).length) {
      await settingsApi.update({ [k]: changed } as any)
    }
    const r = await settingsApi.test(k)
    // 测完用后端当前真正生效的 model 来回填输入框（避免前后端漂移）
    if (r.model) p.model = r.model
    // 模型名无效（404 / model not exist）→ 提示用户用最接近的有效名
    let msg = r.ok ? `连接成功 ✅  正在用模型：${r.model}` : r.message
    if (!r.ok) {
      const sugg = suggestModelName(p.model)
      if (sugg) msg += `\n💡 提示：${sugg}`
    }
    p.lastTest = { ok: r.ok, msg }
    if (r.ok) ui.toast(`${p.name} 连接正常`)
    else ui.toast(`${p.name} 连接失败`)
  } catch (e: any) {
    p.lastTest = { ok: false, msg: e?.response?.data?.detail || e?.message || '请求失败' }
  } finally {
    p.testing = false
  }
}

function copyText(t: string) {
  if (!t) return
  navigator.clipboard?.writeText(t).then(() => ui.toast('已复制到剪贴板'))
}

watch(
  () => ui.settingsOpen,
  (open) => {
    if (open) {
      document.body.style.overflow = 'hidden'
      loadFromBackend()
    } else {
      document.body.style.overflow = ''
    }
  },
)

onMounted(() => {
  if (ui.settingsOpen) loadFromBackend()
})
</script>

<template>
  <!-- 遮罩 -->
  <div
    v-if="ui.settingsOpen"
    class="fixed inset-0 z-[60] bg-black/20"
    @click="ui.closeSettings()"
  ></div>

  <!-- 面板 -->
  <div
    v-if="ui.settingsOpen"
    class="fixed right-0 top-0 z-[61] flex h-full w-[420px] max-w-[94vw] flex-col border-l border-line bg-white shadow-card"
  >
    <div class="flex items-center justify-between border-b border-line px-4 py-3">
      <h3 class="text-base font-bold text-ink">⚙ AI 服务配置</h3>
      <button class="rounded-full p-1 text-ink-2 hover:bg-brand-soft" @click="ui.closeSettings()">✕</button>
    </div>

    <div v-if="loading" class="flex-1 flex items-center justify-center text-sm text-soft">
      正在读取配置…
    </div>
    <div v-else class="flex-1 space-y-4 overflow-y-auto px-4 py-4">
      <!-- 账户（统一入口，保留账户系统） -->
      <section class="flex items-center gap-3 rounded-xl border border-line p-3">
        <span
          class="flex h-10 w-10 flex-none items-center justify-center rounded-full text-sm font-bold"
          :class="ui.loggedIn ? 'bg-gradient-to-br from-[#c9d0ff] to-[#e9eaff] text-[#5b5bff]' : 'bg-gradient-to-br from-[#a18cd1] to-[#fbc2eb] text-white'"
        >{{ ui.loggedIn ? 'L' : 'U' }}</span>
        <div class="flex-1">
          <div class="text-sm font-bold text-ink">{{ ui.loggedIn ? '已登录' : '未登录' }}</div>
          <div class="text-[11px] text-soft">管理昵称、绑定信息与学习档案</div>
        </div>
        <button
          class="rounded-lg border border-line px-3 py-1.5 text-xs text-ink-2 hover:bg-brand-soft"
          @click="ui.openAccount()"
        >打开账户</button>
      </section>

      <p class="rounded-lg bg-brand-soft px-3 py-2 text-xs text-ink-2">
        💡 配置保存到 <code>recall-backend/recall_settings.json</code>，
        <b>无需重启后端</b>即生效。系统<b>优先走硅基流动</b>，DeepSeek / 嵌入 AI 作为可选备用。
      </p>

      <section
        v-for="(p, k) in providers" :key="k"
        class="rounded-xl border border-line p-3"
      >
        <div class="mb-3 flex items-center gap-2">
          <div
            class="flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-br text-white text-base"
            :class="p.color"
          >{{ p.icon }}</div>
          <div class="flex-1">
            <div class="text-sm font-bold text-ink">{{ p.name }}</div>
            <div class="text-[11px] text-soft">{{ p.desc }}</div>
          </div>
        </div>

        <div class="mb-2 flex items-center justify-between text-sm">
          <span class="text-ink-2">启用服务</span>
          <button
            class="relative h-5 w-9 rounded-full transition"
            :class="p.enabled ? 'bg-brand' : 'bg-line'"
            @click="p.enabled = !p.enabled"
          >
            <span
              class="absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all"
              :class="p.enabled ? 'left-4' : 'left-0.5'"
            ></span>
          </button>
        </div>

        <!-- Base URL -->
        <label class="mb-1 block text-xs text-soft">API Base URL</label>
        <input
          v-model="p.baseUrl"
          :placeholder="DEFAULTS[k].baseUrl || '（留空走默认）'"
          class="mb-2 w-full rounded-lg border border-line px-2 py-1.5 font-mono text-xs outline-none focus:border-brand"
        />

        <!-- Model -->
        <label class="mb-1 block text-xs text-soft">模型名称</label>
        <div class="mb-1 flex gap-1">
          <input
            v-model="p.model"
            :placeholder="DEFAULTS[k].model"
            class="flex-1 rounded-lg border border-line px-2 py-1.5 font-mono text-xs outline-none focus:border-brand"
          />
        </div>

        <!-- API Key -->
        <label class="mb-1 block text-xs text-soft">
          API Key
          <span v-if="p.apiKeyMasked" class="ml-1 text-emerald-600">（已配置：{{ p.apiKeyMasked }}）</span>
        </label>
        <div class="mb-2 flex gap-2">
          <input
            v-model="p.apiKey"
            :type="p.showKey ? 'text' : 'password'"
            :placeholder="p.apiKeyMasked ? '重新输入以覆盖' : 'sk-... 留空表示不修改'"
            class="w-full rounded-lg border border-line px-2 py-1.5 font-mono text-xs outline-none focus:border-brand"
          />
          <button
            type="button"
            class="rounded-lg border border-line px-2 text-xs text-ink-2 hover:bg-brand-soft"
            :title="p.showKey ? '隐藏' : '显示'"
            @click="p.showKey = !p.showKey"
          >{{ p.showKey ? '🙈' : '👁' }}</button>
          <button
            v-if="p.apiKey"
            type="button"
            class="rounded-lg border border-line px-2 text-xs text-brand hover:bg-brand-soft"
            @click="copyText(p.apiKey)"
          >复制</button>
        </div>

        <!-- 操作行 -->
        <div class="flex items-center gap-2">
          <button
            class="flex-1 rounded-lg border border-line py-1.5 text-xs text-ink-2 hover:bg-brand-soft disabled:opacity-50"
            :disabled="p.testing"
            @click="testOne(k as any)"
          >
            {{ p.testing ? '测试中…' : '测试连接' }}
          </button>
          <a
            :href="p.helpUrl"
            target="_blank"
            class="rounded-lg border border-line px-2 py-1.5 text-xs text-ink-2 hover:bg-brand-soft"
            title="如何获取 API Key"
          >🔗 申请</a>
        </div>
        <p
          v-if="p.lastTest"
          class="mt-2 rounded-lg px-2 py-1 text-[11px]"
          :class="p.lastTest.ok ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-600'"
        >
          {{ p.lastTest.msg }}
        </p>
      </section>
    </div>

    <!-- 底部保存栏 -->
    <div class="flex items-center gap-2 border-t border-line bg-page px-4 py-3">
      <button
        class="flex-1 rounded-lg bg-brand py-2 text-sm font-semibold text-white shadow-[0_4px_10px_rgba(91,91,255,.25)] disabled:opacity-50"
        :disabled="saving"
        @click="saveAll"
      >
        {{ saving ? '保存中…' : '💾 保存所有配置' }}
      </button>
    </div>
  </div>
</template>
