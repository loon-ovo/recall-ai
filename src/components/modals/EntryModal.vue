<script setup lang="ts">
import { ref, computed, watch, onBeforeUnmount, onMounted } from 'vue'
import { notesApi, chatApi } from '@/services/api'
import { useNotesStore } from '@/stores/notes'
import { useUiStore } from '@/stores/ui'
import { localOcr, warmupOcr } from '@/services/localOcr'
import type { RecognizeResult } from '@/types'

const props = defineProps<{
  open: boolean
  /** 启动模式：'photo' | 'screenshot' | 'text' | 'chat' | null(=四宫格) */
  startMethod?: string | null
  /** ★ 预选学科/分类：用户在侧栏点某分类的 "+" 时传入，
   *  EntryModal 会把 result.subject 直接预填好。空字符串=不预填。 */
  initialSubject?: string
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'created'): void
}>()

const ui = useUiStore()
const notesStore = useNotesStore()

/* 可选：让用户在 step=2 直接选择学科/手动填写知识点+错因，无需先点 AI 识别 */
const subjectOptions = computed(() => {
  const subs = notesStore.categories.filter((c) => c.kind === 'subject')
  return [{ name: '', label: '（未分类）' }, ...subs.map((c) => ({ name: c.name, label: c.name }))]
})

const methods = [
  { key: 'photo', label: '拍照', icon: '📷', desc: '调摄像头拍纸题' },
  { key: 'screenshot', label: '截图', icon: '✂️', desc: 'Ctrl+V 粘贴最快' },
  { key: 'text', label: '文本', icon: '📝', desc: '直接粘贴题目文字' },
  { key: 'chat', label: '对话', icon: '💬', desc: '对 AI 口述，自动转写' },
]

const step = ref(1)
const method = ref('text')
const raw = ref('')
const recognizing = ref(false)
const saving = ref(false)
const ocrText = ref('')
const imageDataUrl = ref('')
const ocrBusy = ref(false)
const result = ref<RecognizeResult>({ subject: '', knowledgePoint: '', errorReason: '' })
// ★ 后端返回：识别文本 / 是否需要补全选项 / 后端 OCR 错误原因
const recognizeText = ref('')
const needsOptions = ref(false)
const optionsText = ref('')  // 用户在 step=3 里手动粘贴 / 修正 ABCD
const chatLog = ref<{ role: 'user' | 'ai'; content: string }[]>([])
const chatBusy = ref(false)
const fileInput = ref<HTMLInputElement | null>(null)

// ========== 摄像头 / 截屏 共享状态 ==========
const cameraStream = ref<MediaStream | null>(null)
const cameraVideo = ref<HTMLVideoElement | null>(null)
const showCamera = ref(false)
const cameraStarting = ref(false)
const cameraError = ref('')
const cameraFacing = ref<'user' | 'environment'>('environment')
const screenCapturing = ref(false)

// ========== 截图模式：用户自己按 Ctrl+V 粘贴进来 ==========
// 这里**不**自动监听全局 paste；只在当前弹窗处于「截图模式且 step=2」时
// 才挂监听，防止误捕获其他位置的剪贴板内容
async function onScreenshotPaste(e: ClipboardEvent) {
  if (method.value !== 'screenshot') return
  if (step.value !== 2) return
  const items = e.clipboardData?.items
  if (!items || items.length === 0) return
  for (const it of items) {
    if (it.kind === 'file' && it.type.startsWith('image/')) {
      e.preventDefault()
      const file = it.getAsFile()
      if (!file) return
      if (file.size > 8 * 1024 * 1024) {
        ui.toast('粘贴的图片超过 8MB，请压缩后再试')
        return
      }
      const fakeName = 'paste-' + Date.now() + '.' + (file.type.split('/')[1] || 'png')
      const namedFile = new File([file], fakeName, { type: file.type })
      await runOcr(namedFile, 'Ctrl+V 剪贴板图片')
      return
    }
  }
}

let pasteBound = false
function bindPasteIfNeeded(shouldBind: boolean) {
  if (shouldBind && !pasteBound) {
    window.addEventListener('paste', onScreenshotPaste as any)
    pasteBound = true
  } else if (!shouldBind && pasteBound) {
    window.removeEventListener('paste', onScreenshotPaste as any)
    pasteBound = false
  }
}
watch(
  () => [props.open, method.value, step.value] as const,
  ([o, m, s]) => bindPasteIfNeeded(Boolean(o) && m === 'screenshot' && s === 2),
  { immediate: true },
)
onBeforeUnmount(() => bindPasteIfNeeded(false))

// 操作系统识别 + 截图快捷键
const screenshotShortcut = ref('Win + Shift + S')
;(function detectOS() {
  if (typeof navigator === 'undefined') return
  const p = navigator.platform?.toLowerCase() || ''
  const ua = navigator.userAgent?.toLowerCase() || ''
  if (p.includes('mac') || ua.includes('mac')) {
    screenshotShortcut.value = 'Cmd + Shift + 4'
  } else if (p.includes('win') || ua.includes('win')) {
    screenshotShortcut.value = 'Win + Shift + S'
  } else {
    screenshotShortcut.value = '系统截图工具'
  }
})()

// 选 method 时的回调 —— 不再自动读取剪贴板；改由 step=2 + method=screenshot 时
// 挂 window paste 监听，用户自己按 Ctrl+V 才会触发（更符合用户预期）
async function choose(m: string) {
  method.value = m
  step.value = 2
  if (m === 'photo') {
    setTimeout(() => startCamera(), 120)
  } else {
    stopCamera()
  }
}

// 选 startMethod 时的 watch 回调也要走 choose 的逻辑
watch(
  () => [props.open, props.startMethod, props.initialSubject] as const,
  ([v, sm, initSub]) => {
    if (v) {
      reset(false)
      // ★ 预选学科：从侧栏"+ 录入到本分类"进来时直接把 result.subject 填好
      if (initSub && typeof initSub === 'string') {
        result.value = { ...result.value, subject: initSub }
      }
      if (sm && sm !== 'all') {
        method.value = sm
        step.value = 2
        if (sm === 'photo') {
          setTimeout(() => startCamera(), 120)
        }
      }
    } else {
      stopCamera()
    }
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  stopCamera()
})

// 空闲时预热浏览器端 OCR，让用户首次截图时模型已加载
onMounted(() => {
  warmupOcr()
})

function closeModal() {
  stopCamera()
  reset(true)
  emit('close')
}

function back() {
  step.value = 1
  stopCamera()
}
function reset(close: boolean) {
  step.value = 1
  method.value = 'text'
  raw.value = ''
  ocrText.value = ''
  imageDataUrl.value = ''
  result.value = { subject: '', knowledgePoint: '', errorReason: '' }
  recognizeText.value = ''
  needsOptions.value = false
  optionsText.value = ''
  chatLog.value = []
  chatBusy.value = false
  cameraError.value = ''
  if (close) stopCamera()
}

// ========== 摄像头 ==========
async function startCamera() {
  cameraError.value = ''
  if (!navigator.mediaDevices?.getUserMedia) {
    cameraError.value = '当前浏览器不支持调用摄像头，请改用「上传照片」'
    ui.toast(cameraError.value)
    return
  }
  // 先关掉旧的
  stopCamera()
  cameraStarting.value = true
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: cameraFacing.value,
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
      audio: false,
    })
    cameraStream.value = stream
    showCamera.value = true
    cameraStarting.value = false
    // 等 DOM 渲染出 video 元素后绑定 srcObject 并播放
    await new Promise<void>((r) => requestAnimationFrame(() => r()))
    if (cameraVideo.value) {
      cameraVideo.value.srcObject = stream
      cameraVideo.value.muted = true
      cameraVideo.value.playsInline = true
      try {
        await cameraVideo.value.play()
      } catch {
        /* play 可能 reject，自动播放会被阻止，用户手动点击即可 */
      }
    }
  } catch (e: any) {
    cameraStarting.value = false
    showCamera.value = false
    const msg =
      e?.name === 'NotAllowedError'
        ? '摄像头权限被拒绝，请在浏览器地址栏允许摄像头访问'
        : e?.name === 'NotFoundError'
          ? '没找到摄像头设备'
          : e?.message || '摄像头打开失败'
    cameraError.value = msg
    ui.toast(msg)
  }
}

function stopCamera() {
  if (cameraStream.value) {
    cameraStream.value.getTracks().forEach((t) => t.stop())
    cameraStream.value = null
  }
  if (cameraVideo.value) {
    cameraVideo.value.srcObject = null
  }
  showCamera.value = false
}

async function snapPhoto() {
  const v = cameraVideo.value
  if (!v || !v.videoWidth) {
    ui.toast('摄像头还没准备好，请稍等…')
    return
  }
  const canvas = document.createElement('canvas')
  canvas.width = v.videoWidth
  canvas.height = v.videoHeight
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    ui.toast('画布初始化失败')
    return
  }
  ctx.drawImage(v, 0, 0)
  const blob: Blob = await new Promise((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('canvas toBlob 失败'))),
      'image/jpeg',
      0.92,
    ),
  )
  const f = new File([blob], `camera-${Date.now()}.jpg`, { type: 'image/jpeg' })
  // 拿到图了再关摄像头
  stopCamera()
  await runOcr(f, '摄像头拍照')
}

async function switchCamera() {
  cameraFacing.value = cameraFacing.value === 'environment' ? 'user' : 'environment'
  await startCamera()
}

// ========== 屏幕截图 ==========
async function captureScreen() {
  cameraError.value = ''
  const md = (navigator as any).mediaDevices
  if (!md?.getDisplayMedia) {
    ui.toast('当前浏览器不支持屏幕捕获，请用「粘贴剪贴板」或「上传图片」')
    return
  }
  screenCapturing.value = true
  let stream: MediaStream | null = null
  let track: MediaStreamTrack | null = null
  try {
    stream = await md.getDisplayMedia({ video: { frameRate: 30 }, audio: false })
    track = stream!.getVideoTracks()[0]
    if (!track) throw new Error('未获取到视频轨道')

    const video = document.createElement('video')
    video.muted = true
    video.playsInline = true
    video.srcObject = stream

    // 等 metadata 拿到宽高（最关键）
    await new Promise<void>((resolve, reject) => {
      const ok = () => {
        cleanup()
        resolve()
      }
      const bad = () => {
        cleanup()
        reject(new Error('屏幕流加载失败'))
      }
      const t = setTimeout(() => {
        cleanup()
        resolve() // 超时也算成功，后面会再判 videoWidth
      }, 4000)
      function cleanup() {
        video.removeEventListener('loadedmetadata', ok)
        video.removeEventListener('error', bad)
        clearTimeout(t)
      }
      video.addEventListener('loadedmetadata', ok)
      video.addEventListener('error', bad)
      video.play().catch(() => {})
    })

    // 让画面切实渲染一帧
    await new Promise<void>((r) =>
      requestAnimationFrame(() => requestAnimationFrame(() => r())),
    )

    if (!video.videoWidth || !video.videoHeight) {
      throw new Error('未抓到画面')
    }

    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(video, 0, 0)
    video.srcObject = null

    const blob: Blob = await new Promise((resolve, reject) =>
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('toBlob 失败'))),
        'image/png',
      ),
    )
    const f = new File([blob], `screen-${Date.now()}.png`, { type: 'image/png' })
    // 成功后再停 track
    track.stop()
    track = null
    stream = null
    screenCapturing.value = false
    await runOcr(f, '屏幕截图')
  } catch (e: any) {
    if (track) track.stop()
    if (stream) stream.getTracks().forEach((t) => t.stop())
    screenCapturing.value = false
    if (e?.name === 'NotAllowedError') {
      ui.toast('已取消屏幕共享')
    } else {
      ui.toast('屏幕截图失败：' + (e?.message || '未知错误'))
    }
  }
}

// ========== OCR 通用入口 ==========
function readAsDataUrl(f: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader()
    fr.onload = () => resolve(fr.result as string)
    fr.onerror = reject
    fr.readAsDataURL(f)
  })
}

/**
 * 真正的 OCR 入口：
 *   浏览器端 tesseract.js 为主（识别准确 + 无需后端依赖）
 *   失败 → 让用户手填
 *   后端 PaddleOCR 用作可选的二次校验（成功则采用）
 */
async function runOcr(file: File, from: string) {
  if (!file) {
    ui.toast('没有获取到图片')
    return
  }
  imageDataUrl.value = await readAsDataUrl(file)
  ocrBusy.value = true
  try {
    // 1) 浏览器端 tesseract.js —— 用户场景主路径
    ui.toast('正在用浏览器端识别…')
    let ocrOk = false
    try {
      const local = await Promise.race([
        localOcr(file),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('浏览器端 OCR 超时（20 秒）')), 20_000),
        ),
      ])
      if (local.text && local.text.trim().length > 1) {
        ocrText.value = local.text
        raw.value = local.text
        step.value = 2
        ui.toast(`已识别（浏览器端 ${Math.round(local.confidence)}%）✨ 请核对文字后「确认归档」`)
        ocrOk = true
      }
    } catch (e: any) {
      ui.toast('浏览器端识别失败（' + (e?.message || e) + '），请手动录入题目')
      step.value = 2
    }

    // 2) 后端 PaddleOCR —— 如果浏览器端没识别到字，可选再试一次（后端常不可用，宽容失败）
    if (!ocrOk) {
      try {
        const r = await notesApi.recognizeOcr(file)
        const backendData = r as RecognizeResult & { text: string; reason?: string }
        const backendText = (backendData.text || '').trim()
        if (backendText) {
          ocrText.value = backendText
          raw.value = backendText
          step.value = 2
          ui.toast('已识别（后端 PaddleOCR）✨')
          ocrOk = true
        }
      } catch {
        /* 后端 OCR 不可用是正常的，保持手动输入 */
      }
    }

    // 3) 浏览器端识别后的 AI 结构化（学科/知识点）—— 调真硅基
    if (ocrOk && ocrText.value) {
      try {
        const rec = await notesApi.recognize({ text: ocrText.value, method: method.value })
        const r = rec as any
        result.value = {
          subject: r.subject || '',
          knowledgePoint: r.knowledgePoint || '',
          errorReason: r.errorReason || '',
          options: r.options || [],
        }
        recognizeText.value = r.text || ocrText.value
        needsOptions.value = !!r.needsOptions && !(r.options || []).length
        optionsText.value = (r.options || []).join('\n')
      } catch {
        /* AI 不可用也不影响 OCR 文字入框 */
      }
    }
  } finally {
    ocrBusy.value = false
  }
}

function onFileChange(e: Event) {
  const f = (e.target as HTMLInputElement).files?.[0]
  if (f) runOcr(f, '上传图片')
}

async function pasteFromClipboard() {
  try {
    if (!navigator.clipboard?.read) {
      ui.toast('当前浏览器不支持读取剪贴板，请用截图按钮或上传')
      return
    }
    const items = await navigator.clipboard.read()
    for (const it of items) {
      for (const type of it.types) {
        if (type.startsWith('image/')) {
          const blob = await it.getType(type)
          const f = new File([blob], `clipboard.${type.split('/')[1] || 'png'}`, { type })
          await runOcr(f, '剪贴板图片')
          return
        }
      }
    }
    ui.toast('剪贴板中没有图片，请先用截图工具截屏再点击这里')
  } catch {
    ui.toast('读取剪贴板被拒绝，请授权或改用「上传图片」')
  }
}

function triggerUpload() {
  fileInput.value?.click()
}

/**
 * 移除已选图片（screenshot / photo 通用）
 * 清掉预览 + OCR 结果，但保留 method 状态，让用户能继续选新的图片
 */
function clearImage() {
  imageDataUrl.value = ''
  ocrText.value = ''
  raw.value = ''
}

async function recognize() {
  if (method.value === 'photo' || method.value === 'screenshot') {
    if (imageDataUrl.value && step.value !== 3) {
      ui.toast('请重新上传 / 粘贴 / 截屏 图片')
      return
    }
    step.value = 3
    return
  }
  if (!raw.value.trim()) {
    ui.toast('请先录入题目内容')
    return
  }
  recognizing.value = true
  try {
    const r = (await notesApi.recognize({ text: raw.value, method: method.value })) as any
    result.value = {
      subject: r.subject || '',
      knowledgePoint: r.knowledgePoint || '',
      errorReason: r.errorReason || '',
      options: r.options || [],
    }
    recognizeText.value = r.text || raw.value
    needsOptions.value = !!r.needsOptions && !(r.options || []).length
    optionsText.value = (r.options || []).join('\n')
    step.value = 3
  } catch {
    ui.toast('AI 识别失败，请手动填写')
  } finally {
    recognizing.value = false
  }
}

/**
 * 保存成功后异步调一次 analyze，把 AI 解析写回 note.analysis，
 * 这样用户回到列表展开「AI 解析」面板就能直接看到讲解，不会再是空白。
 * 失败也不影响主流程（toast 静默），用户后续还能在 NoteCard 点「🤖 生成 AI 解析」手动补。
 */
async function _kickAnalyze(noteId: number, question: string) {
  if (!question || question === '（未填题目）' || question === '（图片错题，未识别出文字）') {
    return
  }
  try {
    await notesApi.analyze(noteId)
  } catch {
    /* 静默失败 —— analyze 不阻塞主流程，用户可手动重试 */
  }
}

/**
 * 直接录入错题 —— 不走 AI 识别流程，把当前 raw / ocrText 作为题目保存
 * 来源（拍照/截图/文本/对话）按 method 推断
 */
async function saveDirectly() {
  const question = (raw.value || ocrText.value || '').trim()
  if (!question) {
    // 拍照/截图模式：可能 OCR 没识别出来，但用户也可能想直接拍张照片存档
    if ((method.value === 'photo' || method.value === 'screenshot') && imageDataUrl.value) {
      // 没有 OCR 文字也允许保存（标题用默认）
    } else {
      ui.toast('题目内容为空，请先录入题目')
      return
    }
  }
  saving.value = true
  try {
    const created = await notesApi.create({
      question: question || '（图片错题，未识别出文字）',
      source:
        method.value === 'photo'
          ? '拍照录入'
          : method.value === 'screenshot'
            ? '截图录入'
            : method.value === 'chat'
              ? '对话录入'
              : '手动录入',
      subject: result.value.subject || '未分类', // 用户可手动选；默认未分类避免侧栏计数错位
      knowledgePoint: result.value.knowledgePoint || '',
      errorReason: result.value.errorReason || '',
      analysis: '',
    })
    ui.toast('已录入并归档 ✨')
    // 异步生成 AI 解析，不阻塞弹窗关闭
    _kickAnalyze(created.id, question)
    emit('created')
    stopCamera()
    reset(false)
    emit('close')
  } catch {
    ui.toast('录入失败')
  } finally {
    saving.value = false
  }
}

async function confirm() {
  try {
    const opts = optionsText.value
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0)
    const created = await notesApi.create({
      question: raw.value || ocrText.value || '（未填题目）',
      source:
        method.value === 'photo'
          ? '拍照录入'
          : method.value === 'screenshot'
            ? '截图录入'
            : method.value === 'chat'
              ? '对话录入'
              : '手动录入',
      subject: result.value.subject || '未分类',
      knowledgePoint: result.value.knowledgePoint || '',
      errorReason: result.value.errorReason || '',
      analysis: '',
      options: opts.length ? opts : result.value.options || [],
    })
    ui.toast('已录入并归档 ✨')
    // 异步生成 AI 解析，不阻塞弹窗关闭
    _kickAnalyze(created.id, created.question)
    emit('created')
    stopCamera()
    reset(false)
    emit('close')
  } catch {
    ui.toast('录入失败')
  }
}

/**
 * 对话模式：用户每发一条消息 → 调 chatApi → 把 AI 真实回复显示在 chatLog。
 * 之前是写死「（示例）已收到…」占位，点了录入错题后 AI 永远不返回内容。
 */
async function sendChat() {
  const v = raw.value.trim()
  if (!v) return
  if (chatBusy.value) return
  chatLog.value.push({ role: 'user', content: v })
  raw.value = ''
  // 立刻追加一条 ai 消息占位（loading 状态），收到回复后替换
  const loadingIdx = chatLog.value.length
  chatLog.value.push({ role: 'ai', content: '🤖 正在为你解析…' })
  chatBusy.value = true
  try {
    const r = await chatApi.send({
      message: v,
      context: chatLog.value
        .filter((m) => m.role === 'user' || m.role === 'ai')
        .slice(-6) // 携带最近 6 轮上下文，让 AI 知道前面对话
        .map((m) => `${m.role === 'user' ? '我' : 'AI'}：${m.content}`),
    })
    chatLog.value[loadingIdx] = { role: 'ai', content: r.reply || '（AI 没有返回内容）' }
  } catch {
    chatLog.value[loadingIdx] = {
      role: 'ai',
      content: '⚠️ 调用失败：可能未配置 API Key，或网络异常。',
    }
  } finally {
    chatBusy.value = false
  }
}

/* ---------- 识别按钮文案 / 提示：把 OCR 与 AI 结构化的分工讲清楚 ---------- */
const recognizeBtnLabel = computed(() => {
  if (recognizing.value) return 'AI 识别中…'
  // 拍照/截图：图片要先 OCR 提取文字，再喂给 AI 结构化
  if (method.value === 'photo' || method.value === 'screenshot')
    return imageDataUrl.value ? '🔍 OCR + AI 识别' : '🧠 AI 结构化识别'
  if (method.value === 'chat') return '整理并识别'
  return '🧠 AI 结构化识别'
})
const recognizeTitle = computed(() => {
  if (method.value === 'photo' || method.value === 'screenshot') {
    return '流程：浏览器端 tesseract.js 识别图片文字 → 硅基流动 AI 判断学科 / 知识点 / 错因'
  }
  return '流程：把题目文字发给硅基流动 AI，由 AI 判断学科 / 知识点 / 错因'
})
const recognizeFlowHint = computed(() => {
  if (method.value === 'photo' || method.value === 'screenshot')
    return '图片会先经过 OCR 把题目文字抠出来，再交给 AI 判断学科 / 知识点 / 错因。两者失败都不会卡住，可手动改。'
  if (method.value === 'chat')
    return '对话模式下会先把你的口述文字整理为完整题目，再交给 AI 判断。'
  return '直接把题目文字发给 AI，让 AI 给出学科 / 知识点 / 错因。'
})
</script>

<template>
  <div
    v-if="open"
    class="fixed inset-0 z-[65] flex items-center justify-center bg-black/40 p-4"
    @click.self="closeModal"
  >
    <div class="max-h-[92vh] w-[640px] max-w-full overflow-y-auto rounded-2xl bg-white p-5 shadow-card">
      <div class="mb-4 flex items-center justify-between">
        <h3 class="text-lg font-bold text-ink">＋ 录入错题</h3>
        <button class="rounded-full p-1 text-ink-2 hover:bg-brand-soft" @click="closeModal">✕</button>
      </div>

      <!-- 步骤1：选择方式 -->
      <div v-if="step === 1">
        <p class="mb-3 text-sm text-ink-2">选择录入方式</p>
        <div class="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <button
            v-for="m in methods"
            :key="m.key"
            class="flex flex-col items-center gap-1 rounded-xl border border-line py-4 text-sm text-ink-2 transition hover:border-brand hover:bg-brand-soft"
            @click="choose(m.key)"
          >
            <span class="text-2xl">{{ m.icon }}</span>
            <span class="font-medium">{{ m.label }}</span>
            <span class="px-2 text-[11px] leading-snug text-soft">{{ m.desc }}</span>
          </button>
        </div>
      </div>

      <!-- 步骤2：录入内容 -->
      <div v-else-if="step === 2">
        <div class="mb-3 flex items-center gap-2 text-sm text-ink-2">
          <button class="text-brand" @click="back">← 返回</button>
          <span>当前方式：{{ methods.find((m) => m.key === method)?.label }}</span>
        </div>

        <!-- 拍照：摄像头实时预览 + 快门 -->
        <div v-if="method === 'photo'" class="space-y-3">
          <div v-if="showCamera" class="overflow-hidden rounded-xl border-2 border-line bg-black">
            <video
              ref="cameraVideo"
              class="block max-h-[60vh] min-h-[280px] w-full object-contain"
              playsinline
              autoplay
              muted
            ></video>
            <div class="flex items-center justify-around bg-gray-900/85 px-3 py-3">
              <button
                class="rounded-full bg-white/15 px-3 py-1.5 text-xs text-white hover:bg-white/25"
                @click="switchCamera"
              >
                🔄 切换
              </button>
              <button
                class="flex h-16 w-16 items-center justify-center rounded-full border-4 border-white bg-white/30 text-2xl text-white shadow-lg transition active:scale-95 hover:bg-white/45"
                @click="snapPhoto"
                title="拍照"
              >
                📸
              </button>
              <button
                class="rounded-full bg-white/15 px-3 py-1.5 text-xs text-white hover:bg-white/25"
                @click="stopCamera"
              >
                取消
              </button>
            </div>
          </div>

          <!-- 启动摄像头的初始界面 -->
          <div
            v-else-if="!imageDataUrl"
            class="flex flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed border-line bg-page py-10 text-sm text-soft"
          >
            <span class="text-4xl">📷</span>
            <span>需要授权使用摄像头</span>
            <button
              class="rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white shadow-[0_4px_10px_rgba(91,91,255,.25)] disabled:opacity-50"
              :disabled="cameraStarting"
              @click="startCamera"
            >
              {{ cameraStarting ? '正在启动摄像头…' : '🎬 启动摄像头拍照' }}
            </button>
            <button class="text-xs text-brand hover:underline" @click="triggerUpload">
              或选择本地照片上传
            </button>
            <span v-if="cameraError" class="text-xs text-rose-500">{{ cameraError }}</span>
          </div>

          <!-- 拍照完成后的预览 -->
          <div v-else class="relative">
            <img
              :src="imageDataUrl"
              alt="拍照预览"
              class="max-h-[60vh] w-full rounded-xl border border-line object-contain"
            />
            <button
              class="absolute right-2 top-2 rounded-full bg-black/60 px-3 py-1 text-xs text-white shadow hover:bg-black/80"
              @click="
                () => {
                  imageDataUrl = ''
                  raw = ''
                  ocrText = ''
                  window.setTimeout(() => startCamera(), 100)
                }
              "
            >
              重拍
            </button>
          </div>

          <div v-if="ocrBusy" class="text-center text-xs text-brand">
            🔍 OCR 识别中…(首次会下载约 17 MB 中文模型,可稍等)
          </div>
          <div v-else-if="ocrText" class="text-center text-xs text-emerald-600">
            ✅ 已识别 {{ ocrText.length }} 个字：{{ ocrText.slice(0, 60) }}{{ ocrText.length > 60 ? '…' : '' }}
          </div>
          <div v-else-if="imageDataUrl" class="text-center text-xs text-soft">
            (未识别出文字，请在下方手动填写题目)
          </div>

          <input ref="fileInput" type="file" accept="image/*" class="hidden" @change="onFileChange" />

          <label class="block text-xs text-soft">识别文字（可手动调整）</label>
          <textarea
            v-model="raw"
            rows="4"
            placeholder="OCR 识别结果会出现在这里，也可以手动粘贴题目"
            class="w-full rounded-xl border border-line p-3 text-sm outline-none focus:border-brand"
          ></textarea>
        </div>

        <!-- 截图：屏幕捕获 / 剪贴板 / 上传 -->
        <div v-else-if="method === 'screenshot'" class="space-y-3">
          <!-- 截图模式：3 步教程卡片（强调主动粘贴，不会自动捕获） -->
          <div class="rounded-xl border border-brand/40 bg-brand-soft/40 p-3 text-xs text-ink-2">
            <div class="mb-2 flex items-center gap-2 font-semibold text-brand">
              <span>📌 操作流程：3 步搞定（无需共享屏幕）</span>
            </div>
            <div class="grid grid-cols-3 gap-2">
              <div class="flex flex-col items-center gap-1 rounded-lg bg-white px-2 py-2 text-center">
                <span class="text-base">1️⃣</span>
                <span class="text-[11px] leading-snug text-soft">
                  按 <kbd class="rounded bg-page px-1.5 py-0.5 font-mono">{{ screenshotShortcut }}</kbd>
                </span>
                <span class="text-[11px] text-soft">系统截图</span>
              </div>
              <div class="flex flex-col items-center gap-1 rounded-lg bg-white px-2 py-2 text-center">
                <span class="text-base">2️⃣</span>
                <span class="text-[11px] leading-snug text-soft">
                  框选错题区域
                </span>
                <span class="text-[11px] text-soft">图片入剪贴板</span>
              </div>
              <div class="flex flex-col items-center gap-1 rounded-lg bg-white px-2 py-2 text-center">
                <span class="text-base">3️⃣</span>
                <span class="text-[11px] leading-snug text-soft">
                  按 <kbd class="rounded bg-page px-1.5 py-0.5 font-mono">Ctrl + V</kbd>
                </span>
                <span class="text-[11px] text-soft">在本页粘贴</span>
              </div>
            </div>
          </div>

          <div
            class="relative flex min-h-[160px] flex-col items-center justify-center gap-2 overflow-hidden rounded-xl border-2 border-dashed border-line bg-page text-sm text-soft"
          >
            <template v-if="!imageDataUrl">
              <span class="text-2xl">✂️</span>
              <span class="px-6 text-center leading-relaxed">
                已截屏？在<strong class="text-ink">本页面</strong>按
                <kbd class="rounded bg-white px-1.5 py-0.5 font-mono">Ctrl + V</kbd>
                粘贴进来，或点击下方按钮
              </span>
              <span class="text-[11px] text-soft">（注意：本弹窗不会自动捕获剪贴板，按上面提示主动粘贴）</span>
              <span
                v-if="screenCapturing"
                class="absolute inset-0 flex items-center justify-center bg-black/55 text-xs font-medium text-white"
              >
                ⏳ 正在启动屏幕共享…
              </span>
            </template>
            <img
              v-else
              :src="imageDataUrl"
              alt="截图预览"
              class="max-h-72 max-w-full rounded object-contain"
            />
            <!-- 已选图片：右上角 ✕ 删除按钮 -->
            <button
              v-if="imageDataUrl"
              type="button"
              class="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full bg-black/60 text-base text-white shadow transition hover:bg-black/80"
              title="移除图片，重选"
              @click="clearImage"
            >✕</button>
          </div>

          <div v-if="ocrBusy" class="text-center text-xs text-brand">🔍 OCR 识别中…（浏览器端 tesseract.js，首次会下载约 17MB 中文模型，可稍等）</div>
          <div v-else-if="ocrText" class="text-center text-xs text-emerald-600">
            ✅ 文字识别完成：{{ ocrText.slice(0, 60) }}{{ ocrText.length > 60 ? '…' : '' }}
          </div>
          <div v-else-if="imageDataUrl" class="text-center text-xs text-soft">
            （未识别出文字，请在下方手动填写题目）
          </div>

          <!-- 三种图片来源（手动触发，不会自动捕获剪贴板） -->
          <div class="flex flex-wrap gap-2">
            <button
              class="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-line px-3 py-2 text-sm text-ink-2 hover:border-brand hover:bg-brand-soft"
              @click="pasteFromClipboard"
              title="点击手动读取剪贴板里的图片（需要授权）"
            >
              📋 点击读取剪贴板
            </button>
            <button
              class="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-line px-3 py-2 text-sm text-ink-2 hover:border-brand hover:bg-brand-soft disabled:opacity-50"
              :disabled="screenCapturing"
              :title="screenCapturing ? '正在捕获…' : '会弹出系统选区选择屏幕 / 窗口 / 标签页'"
              @click="captureScreen"
            >
              🖥️ 屏幕共享截图
            </button>
            <button
              class="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-line px-3 py-2 text-sm text-ink-2 hover:border-brand hover:bg-brand-soft"
              @click="triggerUpload"
              title="从本地选择图片文件"
            >
              📤 上传本地图片
            </button>
          </div>

          <input ref="fileInput" type="file" accept="image/*" class="hidden" @change="onFileChange" />

          <label class="block text-xs text-soft">识别文字（可手动调整）</label>
          <textarea
            v-model="raw"
            rows="4"
            placeholder="OCR 识别结果会出现在这里，也可以手动粘贴题目"
            class="w-full rounded-xl border border-line p-3 text-sm outline-none focus:border-brand"
          ></textarea>
        </div>

        <!-- 文本 -->
        <div v-else-if="method === 'text'">
          <textarea
            v-model="raw"
            rows="6"
            placeholder="输入或粘贴题目内容…"
            class="w-full rounded-xl border border-line p-3 text-sm outline-none focus:border-brand"
          ></textarea>
        </div>

        <!-- 对话 -->
        <div v-else-if="method === 'chat'">
          <div class="mb-2 max-h-44 space-y-1 overflow-y-auto rounded-xl border border-line bg-page p-3">
            <div v-if="chatLog.length === 0" class="text-center text-xs text-soft">
              开始用文字描述你这道错题吧～
            </div>
            <div
              v-for="(c, i) in chatLog"
              :key="i"
              class="text-sm"
              :class="c.role === 'ai' ? 'text-brand' : 'text-ink-2'"
            >
              <span class="mr-1">{{ c.role === 'ai' ? '🤖' : '我' }}</span>
              <span>{{ c.content }}</span>
            </div>
          </div>
          <div class="flex gap-2">
            <input
              v-model="raw"
              placeholder="和 AI 描述你的题目…"
              class="flex-1 rounded-lg border border-line px-3 py-2 text-sm outline-none focus:border-brand disabled:opacity-50"
              :disabled="chatBusy"
              @keyup.enter="sendChat"
            />
            <button
              class="rounded-lg bg-brand px-3 text-sm text-white disabled:opacity-50"
              :disabled="chatBusy"
              @click="sendChat"
            >
              {{ chatBusy ? '发送中…' : '发送' }}
            </button>
          </div>
        </div>

        <!-- 统一的「分类信息」块：所有录入方式（拍照/截图/文本/对话）共享 -->
        <div class="mt-4 rounded-xl border border-line bg-page/50 p-3">
          <p class="mb-2 flex items-center gap-1 text-xs font-semibold text-ink-2">
            <span>📋 分类信息</span>
            <span class="text-soft">（可选，可点上方"AI 识别"自动填充，也可手动填）</span>
          </p>
          <div class="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <div>
              <label class="mb-0.5 block text-[11px] text-soft">学科</label>
              <select
                v-model="result.subject"
                class="w-full rounded-lg border border-line bg-white px-2 py-1.5 text-sm outline-none focus:border-brand"
              >
                <option v-for="opt in subjectOptions" :key="opt.name || '__none__'" :value="opt.name">
                  {{ opt.label }}
                </option>
              </select>
            </div>
            <div class="sm:col-span-1">
              <label class="mb-0.5 block text-[11px] text-soft">知识点</label>
              <input
                v-model="result.knowledgePoint"
                placeholder="如：现在进行时"
                class="w-full rounded-lg border border-line bg-white px-2 py-1.5 text-sm outline-none focus:border-brand"
              />
            </div>
            <div class="sm:col-span-1">
              <label class="mb-0.5 block text-[11px] text-soft">易错点</label>
              <input
                v-model="result.errorReason"
                placeholder="如：第三人称单数漏 -s"
                class="w-full rounded-lg border border-line bg-white px-2 py-1.5 text-sm outline-none focus:border-brand"
              />
            </div>
          </div>
        </div>

        <div class="mt-4 flex flex-wrap justify-end gap-2">
          <button
            class="rounded-lg border border-line px-4 py-1.5 text-sm text-ink-2"
            @click="back"
          >
            上一步
          </button>
          <button
            class="rounded-lg border border-brand bg-brand-soft px-4 py-1.5 text-sm font-semibold text-brand shadow-sm hover:bg-brand hover:text-white disabled:opacity-50"
            :disabled="saving"
            @click="saveDirectly"
            title="不调用 AI 识别，直接把当前内容保存为错题"
          >
            {{
              saving
                ? '保存中…'
                : '📥 录入错题'
            }}
          </button>
          <button
            class="rounded-lg bg-brand px-4 py-1.5 text-sm font-semibold text-white shadow-[0_4px_10px_rgba(91,91,255,.25)] disabled:opacity-50"
            :disabled="recognizing || saving"
            :title="recognizeTitle"
            @click="recognize"
          >
            {{
              recognizing
                ? 'AI 识别中…'
                : recognizeBtnLabel
            }}
          </button>
        </div>
        <!-- 流程说明：OCR 与 AI 的分工 -->
        <p class="mt-2 text-right text-[11px] leading-relaxed text-soft">
          {{ recognizeFlowHint }}
        </p>
      </div>

      <!-- 步骤3：识别结果 -->
      <div v-else>
        <p class="mb-3 text-sm text-ink-2">AI 识别结果（可修改）</p>
        <label class="mb-1 block text-xs text-soft">题目</label>
        <textarea
          v-model="raw"
          rows="3"
          class="mb-3 w-full rounded-lg border border-line px-3 py-1.5 text-sm outline-none focus:border-brand"
        ></textarea>

        <label class="mb-1 block text-xs text-soft">学科</label>
        <input
          v-model="result.subject"
          class="mb-2 w-full rounded-lg border border-line px-3 py-1.5 text-sm outline-none focus:border-brand"
        />

        <label class="mb-1 block text-xs text-soft">知识点</label>
        <input
          v-model="result.knowledgePoint"
          class="mb-2 w-full rounded-lg border border-line px-3 py-1.5 text-sm outline-none focus:border-brand"
        />

        <label class="mb-1 block text-xs text-soft">错因</label>
        <input
          v-model="result.errorReason"
          class="mb-3 w-full rounded-lg border border-line px-3 py-1.5 text-sm outline-none focus:border-brand"
        />

        <!-- 选择题补全提示 + 选项区 -->
        <div
          v-if="needsOptions"
          class="mb-2 rounded-lg border border-amber-300 bg-amber-50/70 px-3 py-2 text-xs leading-relaxed text-amber-700"
        >
          ⚠️ 检测到本题为<strong>选择题</strong>，但 OCR / AI 都未能列出 ABCD 完整选项。
          请在下方框逐行补全（或直接粘贴 A./B./C./D. 选项文字），便于后续复习弹题时展示。
        </div>
        <label class="mb-1 block text-xs text-soft">
          选项（选择题逐行 A. B. C. D.；非选择题留空）
        </label>
        <textarea
          v-model="optionsText"
          rows="4"
          class="mb-4 w-full rounded-lg border border-line bg-page/40 px-3 py-2 font-mono text-sm outline-none focus:border-brand"
          placeholder="A. 选项A&#10;B. 选项B&#10;C. 选项C&#10;D. 选项D"
        ></textarea>

        <div class="flex justify-end gap-2">
          <button
            class="rounded-lg border border-line px-4 py-1.5 text-sm text-ink-2"
            @click="step = 2"
          >
            返回修改
          </button>
          <button
            class="rounded-lg bg-brand px-4 py-1.5 text-sm font-semibold text-white shadow-[0_4px_10px_rgba(91,91,255,.25)]"
            @click="confirm"
          >
            确认归档
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
