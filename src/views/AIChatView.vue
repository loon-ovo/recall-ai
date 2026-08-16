<script setup lang="ts">
import { ref, nextTick, onMounted, onBeforeUnmount, watch, computed } from 'vue'
import { chatApi } from '@/services/api'
import { useUiStore } from '@/stores/ui'
import { useNotesStore } from '@/stores/notes'
import { localOcr } from '@/services/localOcr'

const ui = useUiStore()
const notesStore = useNotesStore()

interface Conv {
  id: number
  title: string
  messages: { role: 'user' | 'ai'; content: string; image?: string; _retry?: string; ocrText?: string }[]
}

const CONV_STORAGE_KEY = 'recall:aiConversations:v1'

/** 从 localStorage 读历史对话，读不到就用默认示例 */
function loadConversations(): Conv[] {
  try {
    if (typeof localStorage === 'undefined') return seedConversations()
    const raw = localStorage.getItem(CONV_STORAGE_KEY)
    if (!raw) return seedConversations()
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed) || parsed.length === 0) return seedConversations()
    return parsed.filter((c: any) => c && c.id && c.title && Array.isArray(c.messages))
  } catch {
    return seedConversations()
  }
}

function defaultConversations(): Conv[] {
  return [
    {
      id: 1,
      title: '二次函数最值怎么求？',
      messages: [
        { role: 'ai', content: '你好！我是你的 AI 学习助手，可以帮你解析错题、分析知识点、提供学习建议。有什么可以帮到你的吗？' },
        { role: 'user', content: '二次函数最值怎么求？' },
        {
          role: 'ai',
          content: '把函数式化为顶点式 y=a(x-h)²+k。顶点在区间内时最值在顶点取；顶点在区间外时最值在端点取，比较端点值即可。',
        },
      ],
    },
    { id: 2, title: '虚拟语气用法', messages: [{ role: 'ai', content: '你好，关于虚拟语气，想了解哪一类？' }] },
    { id: 3, title: '匀加速运动公式推导', messages: [{ role: 'ai', content: '你好，我们可以从 v=v₀+at 与 s=v₀t+½at² 推导起。' }] },
    { id: 4, title: '古诗鉴赏技巧', messages: [{ role: 'ai', content: '你好，古诗鉴赏常用手法有借景抒情、托物言志等。' }] },
  ]
}
const seedConversations = defaultConversations

const conversations = ref<Conv[]>(loadConversations())

/** 把 conversations 同步到 localStorage（含图片：刷新/重开后图片也不会丢）。 */
function persistConversations(list: Conv[]) {
  if (typeof localStorage === 'undefined') return
  // 先尝试完整持久化（含 image）
  const full = list.map((c) => ({
    id: c.id,
    title: c.title,
    messages: c.messages.map((m) => {
      const out: any = { role: m.role, content: m.content }
      if (m._retry) out._retry = m._retry
      if (m.image) out.image = m.image
      if ((m as any).ocrText) out.ocrText = (m as any).ocrText
      return out
    }),
  }))
  const json = JSON.stringify(full)
  try {
    localStorage.setItem(CONV_STORAGE_KEY, json)
    return
  } catch (e: any) {
    // ★ quota 超限 —— 按"近期图片优先"逐步丢弃
    // 一张 base64 可能 200KB~2MB，localStorage 上限 5~10MB，
    // 实测 5-6 张图就会爆；所以用"倒序保留"策略，最多保留 4 张带图的消息。
    const MAX_KEEP_IMAGES = 4
    const collected: { convIdx: number; msgIdx: number; img: string }[] = []
    list.forEach((c, ci) => {
      c.messages.forEach((mm, mi) => {
        if ((mm as any).image) collected.push({ convIdx: ci, msgIdx: mi, img: (mm as any).image })
      })
    })
    // 时间顺序：先 push 早的后 push 晚的；倒序保留末尾 MAX_KEEP_IMAGES 张
    const dropSet = new Set(collected.slice(0, Math.max(0, collected.length - MAX_KEEP_IMAGES)).map((x) => x.convIdx + ':' + x.msgIdx))
    const slim = full.map((c, ci) => ({
      id: c.id,
      title: c.title,
      messages: c.messages.map((mm: any, mi: number) => {
        if (dropSet.has(ci + ':' + mi)) {
          const { image: _drop, ...rest } = mm
          return rest
        }
        return mm
      }),
    }))
    try {
      localStorage.setItem(CONV_STORAGE_KEY, JSON.stringify(slim))
    } catch {
      // 还是塞不下 → 最极端兜底：彻底剥离所有图片
      const bare = slim.map((c) => ({
        id: c.id,
        title: c.title,
        messages: c.messages.map((mm: any) => {
          const { image: _d, ocrText: _o, ...rest } = mm
          return rest
        }),
      }))
      try {
        localStorage.setItem(CONV_STORAGE_KEY, JSON.stringify(bare))
      } catch { /* localStorage 不可用时静默忽略 */ }
    }
  }
}

watch(
  conversations,
  (val) => persistConversations(val),
  { deep: true },
)

const activeId = ref<number>(conversations.value[0]?.id ?? 1)
const input = ref('')
const sending = ref(false)
const fileEl = ref<HTMLInputElement | null>(null)
const ocrBusy = ref(false)
const attachment = ref<{ name: string; size: number; dataUrl: string } | null>(null)
// 浏览器端 OCR 识别出的题目正文 —— 单独保存，不写进可见的输入框
// 用户气泡里只显示图片 + [图片提问] 标识，避免「图片 + 题目文字」重复出现
// 发给后端时把它作为内部上下文附带，AI 仍能读到题目
const ocrText = ref('')
const textareaEl = ref<HTMLTextAreaElement | null>(null)

// ★ 错题上下文：直接接入真实错题本（按最近录入/复习排序，取前 8 道）
//   取代原先硬编码的示例 chip，解决「带上下文实际没带」的断点
const noteCandidates = computed(() => {
  const list = [...notesStore.notes]
  // 优先把「未掌握 / 复习次数少」的题排在前面，更可能是薄弱点
  list.sort((a, b) => (a.reviewCount ?? 0) - (b.reviewCount ?? 0) || (a.id - b.id))
  return list.slice(0, 8)
})
const chipOn = ref<Set<number>>(new Set())

/* ============================================================
 *  ★ 题目图片常驻显示
 *  最新一次「带图片的用户消息」会自动 pin 到聊天区顶部（sticky），
 *  让 AI 长回复滚动后，用户依然能看到自己的原图。
 *  点击缩略图 → 弹出灯箱查看大图。
 * ============================================================ */
const lightboxOpen = ref(false)
const lightboxSrc = ref('')
const lightboxTitle = ref('')

/** 当前对话中，最新一条带 image 的用户消息（题目原图） */
const pinnedQuestion = computed(() => {
  const conv = conversations.value.find((c) => c.id === activeId.value)
  if (!conv) return null
  for (let i = conv.messages.length - 1; i >= 0; i--) {
    const m = conv.messages[i]
    if (m.role === 'user' && m.image) {
      return { image: m.image, content: m.content, ocrText: (m as any).ocrText as string | undefined }
    }
  }
  return null
})
function openLightbox(image: string, title: string) {
  lightboxSrc.value = image
  lightboxTitle.value = title
  lightboxOpen.value = true
}
function closeLightbox() {
  lightboxOpen.value = false
}

function activeConv() {
  return conversations.value.find((c) => c.id === activeId.value)!
}
function switchConv(id: number) {
  activeId.value = id
}
function newChat() {
  const id =
    conversations.value.length > 0
      ? Math.max(...conversations.value.map((c) => c.id)) + 1
      : 1
  conversations.value.unshift({ id, title: '新对话', messages: [{ role: 'ai', content: '你好！有什么可以帮到你的吗？' }] })
  activeId.value = id
}
/** 删一个对话（用 ✕ 按钮） */
function deleteConv(id: number) {
  conversations.value = conversations.value.filter((c) => c.id !== id)
  if (activeId.value === id) {
    if (conversations.value.length > 0) {
      activeId.value = conversations.value[0].id
    } else {
      // 删光了就建一个新的，避免空白页
      const id = Date.now()
      conversations.value.push({ id, title: '新对话', messages: [{ role: 'ai', content: '你好！有什么可以帮到你的吗？' }] })
      activeId.value = id
    }
  }
}
function toggleChip(id: number) {
  if (chipOn.value.has(id)) chipOn.value.delete(id)
  else chipOn.value.add(id)
  chipOn.value = new Set(chipOn.value)
}
function bringIn() {
  const ids = [...chipOn.value]
  if (!ids.length) {
    ui.toast('请先选择错题上下文')
    return
  }
  const picked = notesStore.notes.filter((n) => ids.includes(n.id))
  const ctxLines = picked
    .map((n, i) => {
      const head = `【错题${i + 1}】${n.subject || '未分类'}\n题目：${n.question || '(无)'}` +
        (n.knowledgePoint ? `\n知识点：${n.knowledgePoint}` : '') +
        (n.analysis ? `\n解析：${n.analysis}` : '') +
        (n.errorReason ? `\n错因：${n.errorReason}` : '')
      return head
    })
    .join('\n\n')
  const prefix = input.value.trim() ? input.value.trim() + '\n\n' : ''
  input.value = prefix + '以下是我真实的错题，请结合它们帮我解答：\n\n' + ctxLines
  ui.toast('已带入 ' + picked.length + ' 道真实错题作为上下文')
}
function pickImage() {
  fileEl.value?.click()
}
async function onPickImage(e: Event) {
  const target = e.target as HTMLInputElement
  const file = target.files?.[0]
  target.value = '' // 允许重复选同一文件
  if (!file) return
  if (!file.type.startsWith('image/')) {
    ui.toast('请选择图片文件')
    return
  }
  if (file.size > 8 * 1024 * 1024) {
    ui.toast('图片超过 8MB，请压缩后再试')
    return
  }
  await processImage(file)
}
function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}
function removeAttachment() {
  attachment.value = null
  ocrText.value = ''
}
function formatSize(b: number): string {
  if (b < 1024) return b + ' B'
  if (b < 1024 * 1024) return (b / 1024).toFixed(1) + ' KB'
  return (b / (1024 * 1024)).toFixed(1) + ' MB'
}
async function send() {
  const v = input.value.trim()
  if ((!v && !attachment.value) || sending.value) return
  const conv = activeConv()
  // 用户气泡：图片提问时只显示 [图片提问] 标识，不显示 OCR 识别出来的题目正文
  // （题目已经在图片里看得到，再在文字框里贴一遍只是重复）
  const userMsg: any = { role: 'user', content: v || '（图片提问）' }
  if (attachment.value) {
    userMsg.image = attachment.value.dataUrl
    // 始终把 [图片提问] 标识写进气泡，便于用户/AI 识别这条是图片消息
    userMsg.content = v ? '[图片提问]\n' + v : '[图片提问]'
    // 内部携带 OCR 文字（不在用户可见气泡里展示，但发送时拼到后端）
    if (!v && ocrText.value) {
      userMsg.ocrText = ocrText.value
    }
  }
  conv.messages.push(userMsg)
  if (conv.title === '新对话') {
    const titleFromImg = v ? v.slice(0, 12) : '图片提问 ' + new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
    conv.title = titleFromImg
  }
  input.value = ''
  const attachSnapshot = attachment.value
  attachment.value = null
  const ocrSnapshot = ocrText.value
  ocrText.value = ''
  sending.value = true
  // ★ 滚动到底部时，如果当前 pin 了题目图，让用户还能看到刚发出的消息 + AI 回复
  await nextTick()
  scrollToBottom(true)
  try {
    // ★ 把图片（base64 dataURL）+ 文字 + OCR 一起打包发后端；
    //   后端会判断模型是否支持 vision，支持则多模态识别（最优）；
    //   不支持时回退到 OCR 文本（兜底）。
    let sendText = v || '请帮我看看这张图里的题目'
    // 图片消息：把 OCR 识别出的题目拼到 message 里，让 AI 能看到题目
    if (attachSnapshot && ocrSnapshot) {
      sendText = sendText + '\n\n[图片识别]\n' + ocrSnapshot
    }
    const r = await chatApi.send({
      message: sendText,
      image: attachSnapshot?.dataUrl,
    })
    conv.messages.push({ role: 'ai', content: r.reply })
    await nextTick()
    // 用户消息 + AI 回复都在底部时，温和滚动；如果用户已上滑就不强拉
    scrollToBottom(false)
  } catch (e: any) {
    let msg = '未知错误'
    if (e?.code === 'ECONNABORTED') msg = '请求超时（最长 90 秒），可重试'
    else if (e?.response?.data?.detail) msg = `服务异常：${e.response.data.detail}`
    else if (e?.response?.data?.reply) msg = e.response.data.reply
    else if (e?.message) msg = `请求失败：${e.message}`
    conv.messages.push({
      role: 'ai',
      content: `（${msg}）请稍后再试，或点击这里👉发送重试`,
      _retry: v,
    } as any)
    ui.toast(msg)
  } finally {
    sending.value = false
  }
}
function quickAction(prefix: string) {
  input.value = prefix
  ui.toast('已触发：' + prefix)
}
async function retry(text: string) {
  input.value = text
  await send()
}

/* ============================================================
 *  滚动行为：用户已在阅读历史时，不要强制把视图拉回底部
 * ============================================================ */
const messagesEl = ref<HTMLElement | null>(null)
const stickToBottom = ref(true)
function onMessagesScroll(e: Event) {
  const el = e.target as HTMLElement
  const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80
  stickToBottom.value = nearBottom
}
function scrollToBottom(force: boolean) {
  const el = messagesEl.value
  if (!el) return
  if (force || stickToBottom.value) {
    el.scrollTop = el.scrollHeight
  }
}

// ========== 全局 Ctrl+V / Cmd+V 粘贴图片支持 ==========
// 用户常见路径：Win+Shift+S 截图 → 切到本页面 → Ctrl+V
// 直接走浏览器原生 clipboard API，避免 entry 弹窗再次唤起
async function onPasteImage(e: ClipboardEvent) {
  if (!e.clipboardData) return
  const items = e.clipboardData.items
  if (!items || items.length === 0) return
  for (const it of items) {
    if (it.kind === 'file' && it.type.startsWith('image/')) {
      e.preventDefault() // 防止图片被粘贴成 base64 文本
      const file = it.getAsFile()
      if (!file) return
      if (file.size > 8 * 1024 * 1024) {
        ui.toast('粘贴的图片超过 8MB，请压缩后再试')
        return
      }
      const fakeName = 'paste-' + Date.now() + '.' + (file.type.split('/')[1] || 'png')
      const namedFile = new File([file], fakeName, { type: file.type })
      await processImage(namedFile)
      return
    }
  }
}
function onPasteText(e: ClipboardEvent) {
  // 允许 Ctrl+V 粘文本（默认行为），不阻止
}
async function processImage(file: File) {
  attachment.value = {
    name: file.name,
    size: file.size,
    dataUrl: await fileToDataUrl(file),
  }
  ui.toast('已选择图片：' + file.name + '，开始识别…')
  ocrBusy.value = true
  try {
    const { text } = await localOcr(file)
    const t = (text || '').trim()
    if (!t) {
      ocrText.value = ''
      ui.toast('OCR 未识别到文字，请手动输入')
      textareaEl.value?.focus()
      return
    }
    // 把识别结果存到独立变量，不写进 input.value（避免在用户气泡"文字框"里重复显示题目）
    ocrText.value = t
    // 如果用户已经输入了一些上下文/提问，把它保留在输入框；不重复追加识别文字
    ui.toast('已识别 ' + t.length + ' 个字（将自动作为上下文发给 AI，无需手动粘贴），可继续补充提问')
    await nextTick()
    textareaEl.value?.focus()
  } catch (err: any) {
    ocrText.value = ''
    ui.toast('OCR 失败：' + (err?.message || '未知错误') + '，可手动输入文字')
    textareaEl.value?.focus()
  } finally {
    ocrBusy.value = false
  }
}

onMounted(() => {
  window.addEventListener('paste', onPasteImage as any, true)
  window.addEventListener('paste', onPasteText as any, false)
  // 拉取错题本，让「错题上下文」芯片显示真实错题
  notesStore.loadNotes().catch(() => {})
  // 首次进入对话时滚到底
  nextTick(() => scrollToBottom(true))
})
onBeforeUnmount(() => {
  window.removeEventListener('paste', onPasteImage as any, true)
  window.removeEventListener('paste', onPasteText as any, false)
})
</script>

<template>
  <div class="flex h-[calc(100vh-150px)] gap-4">
    <!-- 左：历史对话 -->
    <aside class="w-[230px] flex-none overflow-y-auto rounded-2xl border border-line bg-white p-3">
      <button class="mb-3 w-full rounded-lg border border-dashed border-line py-2 text-sm text-soft transition hover:border-brand hover:text-brand hover:bg-brand-soft" @click="newChat">＋ 新建对话</button>
      <p class="mb-1 flex items-center px-1 text-xs font-semibold text-soft">
        当前对话
        <span class="ml-auto text-[10px] font-normal text-soft">{{ conversations.length }} 条</span>
      </p>
      <div
        v-for="c in conversations"
        :key="c.id"
        class="group mb-1 flex items-center gap-1 rounded-lg text-sm transition"
        :class="c.id === activeId ? 'bg-brand-soft font-semibold text-brand' : 'text-ink-2 hover:bg-brand-soft'"
      >
        <button
          class="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2.5 py-2 text-left"
          @click="switchConv(c.id)"
        >
          <span class="flex h-6 w-6 flex-none items-center justify-center rounded-full bg-brand-soft text-brand">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="9" r="4" /><path d="M4 21c0-4 4-6.5 8-6.5s8 2.5 8 6.5" /></svg>
          </span>
          <span class="truncate">{{ c.title }}</span>
        </button>
        <button
          class="mr-1 hidden h-6 w-6 flex-none items-center justify-center rounded-md text-xs text-soft transition hover:bg-rose-100 hover:text-rose-500 group-hover:flex"
          title="删除该对话（持久化到 localStorage 的内容也会同步移除）"
          @click.stop="deleteConv(c.id)"
        >✕</button>
      </div>
      <p v-if="conversations.length === 0" class="mt-4 text-center text-xs text-soft">暂无对话，点击「＋ 新建对话」开始</p>
      <p v-else class="mt-3 px-1 text-[10px] text-soft">💾 对话内容自动保存在浏览器（localStorage），刷新/关闭页面不丢失。</p>
    </aside>

    <!-- 中：AI 学习助手 -->
    <section class="w-[280px] flex-none overflow-y-auto rounded-2xl border border-line bg-white p-4">
      <h3 class="mb-3 text-base font-bold text-ink">AI 学习助手</h3>
      <div class="mb-3 flex flex-col gap-2">
        <button class="rounded-lg border border-line py-2 text-sm text-ink-2 transition hover:border-brand hover:bg-brand-soft" @click="quickAction('请讲解这道新题的解题思路')">讲解新题思路</button>
        <button class="rounded-lg border border-line py-2 text-sm text-ink-2 transition hover:border-brand hover:bg-brand-soft" @click="quickAction('请基于这道题生成一道同类变式题')">生成同类题</button>
        <button class="rounded-lg border border-line py-2 text-sm text-ink-2 transition hover:border-brand hover:bg-brand-soft" @click="quickAction('请帮我整理这些错题的知识点')">整理错题点</button>
      </div>

      <div class="mt-auto rounded-xl border border-dashed border-line p-3">
        <p class="mb-2 text-xs font-semibold text-soft">错题上下文（来自你的真实错题本）</p>
        <template v-if="noteCandidates.length">
          <button
            v-for="n in noteCandidates"
            :key="n.id"
            class="mb-1.5 block w-full rounded-full border px-3 py-1.5 text-left text-xs transition"
            :class="chipOn.has(n.id) ? 'border-brand bg-brand-soft font-semibold text-brand' : 'border-line text-ink-2 hover:bg-brand-soft'"
            :title="n.question"
            @click="toggleChip(n.id)"
          >
            <span class="mr-1 text-[10px] text-soft">{{ n.subject || '未分类' }}</span>
            {{ (n.question || '(无题目)').slice(0, 16) }}{{ (n.question || '').length > 16 ? '…' : '' }}
          </button>
          <button class="mt-1 w-full rounded-lg bg-brand py-2 text-sm font-semibold text-white" @click="bringIn">带入对话</button>
        </template>
        <p v-else class="text-xs leading-relaxed text-soft">
          还没有错题。先去
          <button class="text-brand underline" @click="ui.openEntry()">录入几道题</button>
          ，再回来让 AI 结合你的薄弱点讲解。
        </p>
      </div>
    </section>

    <!-- 右：聊天 -->
    <main class="flex min-w-0 flex-1 flex-col rounded-2xl border border-line bg-white">
      <!-- ★ 题目图片常驻条 (sticky) ：最近一次图片提问，无论 AI 回复多长都始终可见 -->
      <div
        v-if="pinnedQuestion"
        class="sticky top-0 z-10 flex items-center gap-3 border-b border-line bg-gradient-to-r from-brand-soft to-white px-4 py-2.5 shadow-sm"
      >
        <span class="flex h-9 w-9 flex-none items-center justify-center rounded-lg bg-brand text-white">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="9" cy="9" r="2" /><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" />
          </svg>
        </span>
        <div class="min-w-0 flex-1">
          <p class="text-xs font-semibold text-ink">📌 当前提问图片</p>
          <p class="truncate text-[11px] text-soft">
            {{ pinnedQuestion.content && pinnedQuestion.content !== '[图片提问]' ? pinnedQuestion.content : '（图片提问）'
            }}{{ pinnedQuestion.ocrText ? ' · OCR: ' + pinnedQuestion.ocrText.slice(0, 30) + (pinnedQuestion.ocrText.length > 30 ? '…' : '') : '' }}
          </p>
        </div>
        <button
          class="group relative h-12 w-12 flex-none overflow-hidden rounded-md border-2 border-brand/40 transition hover:border-brand hover:shadow-md"
          title="点击查看大图"
          @click="openLightbox(pinnedQuestion.image, '当前提问图片')"
        >
          <img :src="pinnedQuestion.image" class="h-full w-full object-cover" alt="题目图片缩略图" />
          <span class="absolute inset-0 flex items-center justify-center bg-black/0 text-white transition group-hover:bg-black/35">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg>
          </span>
        </button>
      </div>

      <div ref="messagesEl" class="flex-1 space-y-4 overflow-y-auto p-4" @scroll="onMessagesScroll">
        <div v-for="(m, i) in activeConv().messages" :key="i" class="flex gap-2" :class="m.role === 'user' ? 'flex-row-reverse' : ''">
          <span
            class="flex h-8 w-8 flex-none items-center justify-center rounded-full"
            :class="m.role === 'ai' ? 'bg-brand text-white' : 'bg-gradient-to-br from-[#a18cd1] to-[#fbc2eb] text-white'"
          >
            <svg v-if="m.role === 'ai'" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="8" width="16" height="11" rx="3" /><path d="M12 8V4M9 2h6" /></svg>
            <svg v-else width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="9" r="4" /><path d="M4 21c0-4 4-6.5 8-6.5s8 2.5 8 6.5" /></svg>
          </span>
          <div
            class="max-w-[78%] rounded-2xl px-3 py-2 text-sm leading-relaxed"
            :class="m.role === 'ai' ? 'bg-brand-soft text-ink-2' : 'bg-brand text-white'"
          >
            <!-- 图片本身：image 字段缺失（被 quota 清理）时显示占位符，避免用户以为"图丢了" -->
            <img
              v-if="m.image"
              :src="m.image"
              class="mb-2 max-h-48 max-w-full cursor-zoom-in rounded-lg border border-white/30 object-contain transition hover:brightness-95"
              alt="题目图片"
              @click="openLightbox(m.image, '题目图片')"
            />
            <div
              v-else-if="m.role === 'user' && (m.content || '').includes('图片提问')"
              class="mb-2 flex items-center gap-2 rounded-lg border border-dashed border-white/40 bg-white/10 px-3 py-4 text-xs text-white/85"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="9" cy="9" r="2" /><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" /></svg>
              <span>这张图片因浏览器存储已满未保存（仅 <b>文字描述已保留</b>），如需重新提问，请点击 📎 上传图。</span>
            </div>
            <span class="whitespace-pre-wrap">{{ m.content }}</span>
            <button
              v-if="m._retry"
              class="ml-2 rounded-md border border-current px-1.5 py-0.5 text-[11px] opacity-70 hover:opacity-100"
              @click="retry(m._retry)"
            >↻ 重试</button>
          </div>
        </div>
        <div v-if="sending" class="flex gap-2">
          <span class="flex h-8 w-8 flex-none items-center justify-center rounded-full bg-brand text-white">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="8" width="16" height="11" rx="3" /><path d="M12 8V4M9 2h6" /></svg>
          </span>
          <div class="rounded-2xl bg-brand-soft px-3 py-2 text-sm text-ink-2">
            <span class="inline-flex gap-1">
              <span class="h-1.5 w-1.5 animate-bounce rounded-full bg-brand" style="animation-delay:0s"></span>
              <span class="h-1.5 w-1.5 animate-bounce rounded-full bg-brand" style="animation-delay:0.15s"></span>
              <span class="h-1.5 w-1.5 animate-bounce rounded-full bg-brand" style="animation-delay:0.3s"></span>
            </span>
          </div>
        </div>
      </div>

      <div class="border-t border-line p-3">
        <!-- 已选图片预览（可移除） -->
        <div v-if="attachment" class="mb-2 flex items-start gap-2 rounded-xl border border-brand/30 bg-brand-soft/50 p-2">
          <img :src="attachment.dataUrl" class="h-16 w-16 flex-none rounded-md border border-line object-cover" alt="附件预览" />
          <div class="min-w-0 flex-1 text-xs">
            <p class="truncate font-semibold text-ink">📎 {{ attachment.name }}</p>
            <p class="text-soft">
              {{ formatSize(attachment.size) }} ·
              <span v-if="ocrBusy">正在识别…</span>
              <span v-else-if="ocrText">已识别 {{ ocrText.length }} 字 · 发送时随附给 AI</span>
              <span v-else-if="attachment">未识别出文字 · 可手动补充提问</span>
              <span v-else>已就绪</span>
            </p>
          </div>
          <button class="rounded-md p-1 text-soft transition hover:bg-white hover:text-ink" title="移除" @click="removeAttachment">✕</button>
        </div>

        <div class="flex items-end gap-2">
          <button
            class="flex h-10 w-10 flex-none items-center justify-center rounded-xl border border-line bg-white text-soft transition hover:border-brand hover:text-brand"
            :class="ocrBusy ? 'cursor-wait opacity-60' : ''"
            :disabled="ocrBusy"
            title="上传本地图片，自动 OCR 识别题目"
            @click="pickImage"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
            </svg>
          </button>
          <input ref="fileEl" type="file" accept="image/*" class="hidden" @change="onPickImage" />
          <textarea
            ref="textareaEl"
            v-model="input"
            rows="1"
            placeholder="输入问题，按回车发送…（也可点 📎 上传 / Ctrl+V 粘贴截图，自动 OCR 识别题目）"
            class="min-h-[40px] flex-1 resize-none rounded-xl border border-line px-3 py-2 text-sm outline-none focus:border-brand"
            @keydown.enter.exact.prevent="send"
          ></textarea>
          <button class="rounded-xl bg-brand px-4 py-2 text-sm font-semibold text-white" :disabled="sending || ocrBusy" @click="send">发送 ➤</button>
        </div>
      </div>
    </main>

    <!-- ★ 图片灯箱：点击缩略图 / 用户气泡里的图片 → 全屏查看大图 -->
    <Teleport to="body">
      <div
        v-if="lightboxOpen"
        class="fixed inset-0 z-[9999] flex items-center justify-center bg-black/70 backdrop-blur-sm"
        @click.self="closeLightbox"
        @keydown.esc="closeLightbox"
        tabindex="-1"
      >
        <div class="relative max-h-[92vh] max-w-[92vw]">
          <p class="mb-2 text-center text-sm text-white/90">{{ lightboxTitle }}</p>
          <img
            :src="lightboxSrc"
            class="max-h-[85vh] max-w-[92vw] rounded-lg object-contain shadow-2xl"
            alt="题目大图"
          />
          <button
            class="absolute -right-3 -top-3 flex h-9 w-9 items-center justify-center rounded-full bg-white text-ink shadow-lg transition hover:bg-rose-100 hover:text-rose-600"
            title="关闭 (Esc)"
            @click="closeLightbox"
          >✕</button>
        </div>
      </div>
    </Teleport>
  </div>
</template>
