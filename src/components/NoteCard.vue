<script setup lang="ts">
import { ref, computed, onMounted, onBeforeUnmount } from 'vue'
import type { Note, MasterStatus } from '@/types'
import { notesApi } from '@/services/api'
import { useUiStore } from '@/stores/ui'
import { useNotesStore } from '@/stores/notes'
import MasterToggle from './MasterToggle.vue'
import EditNoteModal from './modals/EditNoteModal.vue'

const props = defineProps<{ note: Note }>()
const emit = defineEmits<{ (e: 'removed'): void }>()
const ui = useUiStore()
const store = useNotesStore()

const showAnalysis = ref(false)
const showVariant = ref(false)
const editOpen = ref(false)
const variantQ = ref('')
const variantAnswer = ref('')
const variantResult = ref<{
  status: string
  score: number
  scoreMax: number
  feedback: string
  suggestions: string[]
  keyPoints: string[]
  reference: string
} | null>(null)
const grading = ref(false)
const analyzing = ref(false)

/* ---------- 学科快速修改：点学科标签弹出下拉，选完即存 ---------- */
const subjectDropdownOpen = ref(false)
const subjectUpdating = ref(false)
const subjectOptions = computed(() => {
  // 全部学科 + 「（未分类）」占位
  const subs = store.categories.filter((c) => c.kind === 'subject')
  return [{ name: '', label: '（未分类）' }, ...subs.map((c) => ({ name: c.name, label: c.name }))]
})
async function pickSubject(newName: string) {
  if (newName === props.note.subject) {
    subjectDropdownOpen.value = false
    return
  }
  subjectUpdating.value = true
  try {
    const updated = await notesApi.update(props.note.id, { subject: newName } as any)
    Object.assign(props.note, updated)
    await store.refresh()  // 让侧栏学科计数和未分类计数都跟上
    ui.toast(newName ? `已改为「${newName}」` : '已改为「未分类」')
  } catch {
    ui.toast('改学科失败')
  } finally {
    subjectUpdating.value = false
    subjectDropdownOpen.value = false
  }
}
function onDocClick(e: MouseEvent) {
  // 点学科下拉外部区域时收起
  if (!subjectDropdownOpen.value) return
  const t = e.target as HTMLElement
  if (t.closest('[data-subject-dropdown]')) return
  subjectDropdownOpen.value = false
}
onMounted(() => document.addEventListener('click', onDocClick))
onBeforeUnmount(() => document.removeEventListener('click', onDocClick))

/* ---------- 给选择题补选项：调后端 recognize 从题干重新挖 ABCD ---------- */
const enrichingOpts = ref(false)
async function enrichOptions() {
  if (!props.note.question) return
  enrichingOpts.value = true
  try {
    const r = await notesApi.recognize({ text: props.note.question })
    const opts = r.options || []
    if (opts.length === 0) {
      ui.toast('未能从这道题里识别出选项（可能不是选择题）')
      return
    }
    const updated = await notesApi.update(props.note.id, {
      options: opts,
      subject: r.subject || props.note.subject,
      knowledgePoint: r.knowledgePoint || props.note.knowledgePoint,
      errorReason: r.errorReason || props.note.errorReason,
    } as any)
    Object.assign(props.note, updated)
    ui.toast(`已补全 ${opts.length} 个选项 ✨`)
  } catch {
    ui.toast('补选项失败，请重试')
  } finally {
    enrichingOpts.value = false
  }
}

/* ---------- 知识点 / 错因 / 来源的快速 inline 编辑弹窗（复用 EditNoteModal） ---------- */
// 字段名 → focus 用的字段
const quickEditOpen = ref(false)
const quickEditField = ref<'source' | 'knowledgePoint' | 'errorReason'>('knowledgePoint')
function openQuickEdit(field: 'source' | 'knowledgePoint' | 'errorReason') {
  quickEditField.value = field
  editOpen.value = true
}

const meta = computed(() => [
  { label: '来源', value: props.note.source, clickable: true, field: 'source' as const },
  { label: '学科', value: props.note.subject, clickable: true, field: 'subject' as const },
  { label: '知识点', value: props.note.knowledgePoint, clickable: true, field: 'knowledgePoint' as const },
  { label: '错因', value: props.note.errorReason, gray: true, clickable: true, field: 'errorReason' as const },
])

/* ---------- 这道题是不是选择题：题目命中关键词 OR 已有选项都算 ---------- */
const isChoiceQuestion = computed(() => {
  const q = props.note.question || ''
  if (props.note.options && props.note.options.length >= 2) return true
  return /(下列|以下|哪项|哪个|哪一|哪一|下列哪|下列的|正确的是|错误的|正确|不正确|不合|符合)/.test(q)
})

async function onMaster(v: MasterStatus) {
  try {
    const updated = await notesApi.setMaster(props.note.id, v)
    // 用后端返回的最新值同步本地 props，保证 MasterToggle 视觉即时切换
    Object.assign(props.note, updated)
    // ★ 掌握度变化会改变「未掌握数 / 平均正确率」，触发 DashboardView 立即刷新
    store.bumpRevision()
    ui.toast(v === '1' ? '已标记为：已掌握 ✓' : '已标记为：未掌握 ✗')
  } catch {
    ui.toast('操作失败，请稍后重试')
  }
}

async function toggleFav() {
  const next: '0' | '1' = props.note.fav === '1' ? '0' : '1'
  try {
    const updated = await notesApi.setFav(props.note.id, next)
    Object.assign(props.note, updated)
    store.bumpRevision()
    ui.toast(next === '1' ? '已加入收藏 ⭐' : '已取消收藏')
  } catch {
    ui.toast('操作失败')
  }
}

async function remove() {
  if (!confirm('确定删除这道错题？')) return
  try {
    await notesApi.remove(props.note.id)
    ui.toast('已删除')
    // 删除后整页分类与计数都要实时刷新（左边分类数字、总览 KPI 也会跟着更新）
    await store.refresh()
    emit('removed')
  } catch {
    ui.toast('删除失败')
  }
}

function edit() {
  editOpen.value = true
}

async function onEditSaved(updated: Note) {
  Object.assign(props.note, updated)
  await store.refresh()  // 让侧栏计数 / 筛选栏都跟上学科变化
}

async function genVariant() {
  showVariant.value = true
  if (variantQ.value) return
  try {
    const r = await notesApi.variant(props.note.id)
    variantQ.value = r.question
  } catch {
    ui.toast('生成变式题失败')
  }
}

/* 调后端专用批改接口（/api/notes/{id}/grade）—— 用结构化 JSON 而非通用对话，
   之前 NoteCard.grade() 走 chatApi.send() 会让通用 prompt 把选项 A./B./C./D. 当
   "答案标签"嵌进文本里，输出成 "现在进行时 D 动词形式 D 符合句子结构 D 所以…" 的乱码。*/
async function grade() {
  if (!variantAnswer.value.trim()) {
    ui.toast('请先填写你的答案')
    return
  }
  grading.value = true
  variantResult.value = null
  try {
    const r = await notesApi.grade(props.note.id, variantAnswer.value)
    variantResult.value = {
      status: r.status,
      score: r.score,
      scoreMax: r.scoreMax,
      feedback: r.feedback,
      suggestions: r.suggestions || [],
      keyPoints: r.keyPoints || [],
      reference: r.reference || '',
    }
  } catch {
    ui.toast('批改失败')
  } finally {
    grading.value = false
  }
}

/* 一键生成 / 重新生成 AI 解析 —— 老笔记 analysis 为空时这个按钮救场；
   EntryModal 保存错题后也会自动调一次，确保用户展开面板能看到内容。*/
async function genAnalysis() {
  if (analyzing.value) return
  analyzing.value = true
  try {
    const updated = await notesApi.analyze(props.note.id)
    Object.assign(props.note, updated)
    showAnalysis.value = true
    ui.toast('已生成 AI 解析 ✨')
  } catch {
    ui.toast('生成失败，请稍后再试')
  } finally {
    analyzing.value = false
  }
}

/* 把后端 status 翻译成中文标签 + 颜色 */
function statusLabel(s: string): { text: string; tone: string } {
  switch (s) {
    case 'correct': return { text: '✓ 正确', tone: 'text-emerald-600 bg-emerald-50 border-emerald-300' }
    case 'partial': return { text: '◐ 部分正确', tone: 'text-amber-600 bg-amber-50 border-amber-300' }
    case 'wrong':   return { text: '✗ 错误', tone: 'text-rose-600 bg-rose-50 border-rose-300' }
    case 'empty':   return { text: '○ 未作答', tone: 'text-soft bg-page border-line' }
    default:        return { text: s, tone: 'text-soft bg-page border-line' }
  }
}

// 渲染选项：优先用选项文本里的字母（A./B. 等），否则按顺序 ABCDEFGH
function getOptionKey(idx: number): string {
  const first = (props.note.options[idx] || '').trim()
  const m = first.match(/^([A-Ha-h])[\.、\s]/)
  if (m) return m[1].toUpperCase()
  return String.fromCharCode(65 + idx)
}
function stripOptionKey(opt: string): string {
  return opt.replace(/^\s*[A-Ha-h][\.、\s]\s*/, '').trim()
}
</script>

<template>
  <div class="rounded-2xl border border-line bg-white p-4 shadow-card">
    <div class="flex items-start gap-2">
      <p class="flex-1 whitespace-pre-line text-[15px] font-medium leading-relaxed text-ink">{{ note.question }}</p>
      <button
        type="button"
        class="flex-none rounded-md p-1 text-lg leading-none transition"
        :class="note.fav === '1' ? 'text-amber-500 hover:bg-amber-50' : 'text-soft hover:bg-brand-soft hover:text-amber-500'"
        :title="note.fav === '1' ? '取消收藏' : '加入收藏'"
        @click="toggleFav"
      >
        {{ note.fav === '1' ? '⭐' : '☆' }}
      </button>
    </div>

    <!-- 选择题 ABCD 选项 -->
    <ol v-if="note.options && note.options.length" class="mt-3 space-y-1.5">
      <li
        v-for="(opt, idx) in note.options"
        :key="idx"
        class="flex gap-2 rounded-lg border border-line bg-page/60 px-3 py-1.5 text-sm leading-relaxed text-ink-2"
      >
        <span class="flex-none font-mono text-xs font-semibold text-brand">{{ getOptionKey(idx) }}.</span>
        <span class="whitespace-pre-line">{{ stripOptionKey(opt) }}</span>
      </li>
    </ol>
    <!-- 选择题没识别到选项时：给个显眼的"补充选项"按钮（始终显示，吸顶的 helper） -->
    <div
      v-else-if="isChoiceQuestion"
      class="mt-3 flex items-center gap-2 rounded-lg border-2 border-dashed border-amber-400 bg-amber-50 px-3 py-2 text-xs text-amber-800"
    >
      <span class="text-base">⚠️</span>
      <div class="flex-1">
        <p class="font-semibold">这是选择题，但还没有提取到 ABCD 选项</p>
        <p class="mt-0.5 text-[11px] text-amber-700">点右侧按钮让 AI 重新从题目里挖一遍；或者直接点「✏️ 编辑」手动填</p>
      </div>
      <button
        class="rounded-md bg-amber-500 px-3 py-1 font-semibold text-white shadow-sm transition hover:bg-amber-600 disabled:opacity-50"
        :disabled="enrichingOpts"
        title="调用 AI 重新从题目里挖出 A./B./C./D. 选项"
        @click="enrichOptions"
      >{{ enrichingOpts ? '补全中…' : '📥 立刻补选项' }}</button>
    </div>

    <div class="mt-3 flex flex-wrap gap-2">
      <template v-for="m in meta" :key="m.label">
        <!-- 学科：点击弹下拉（快速换学科），不打开弹窗 -->
        <div v-if="m.field === 'subject'" class="relative" data-subject-dropdown>
          <button
            type="button"
            class="cursor-pointer rounded-md border border-brand/20 bg-brand-soft px-2 py-0.5 text-xs text-brand transition hover:border-brand hover:bg-brand hover:text-white"
            :title="`点击切换学科（当前：${m.value || '未分类'}）`"
            @click.stop="subjectDropdownOpen = !subjectDropdownOpen"
          >
            {{ m.label }} · {{ m.value || '未分类' }}
            <span class="ml-0.5 text-[10px]">▾</span>
          </button>
          <div
            v-if="subjectDropdownOpen"
            class="absolute left-0 top-full z-20 mt-1 max-h-60 min-w-[120px] overflow-y-auto rounded-lg border border-line bg-white py-1 text-xs shadow-card"
            data-subject-dropdown
          >
            <button
              v-for="opt in subjectOptions"
              :key="opt.name || '__none__'"
              type="button"
              class="flex w-full items-center gap-2 px-3 py-1.5 text-left transition hover:bg-brand-soft disabled:opacity-50"
              :class="(m.value || '') === opt.name ? 'font-semibold text-brand' : 'text-ink-2'"
              :disabled="subjectUpdating"
              @click="pickSubject(opt.name)"
            >
              <span>{{ opt.label }}</span>
              <span v-if="(m.value || '') === opt.name" class="ml-auto">✓</span>
            </button>
          </div>
        </div>
        <!-- 来源 / 知识点 / 错因：点击直接打开编辑弹窗，可修改 -->
        <button
          v-else
          type="button"
          class="cursor-pointer rounded-md border px-2 py-0.5 text-xs transition hover:border-brand hover:bg-brand-soft hover:text-brand"
          :class="m.gray ? 'border-line bg-page text-soft' : 'border-brand/20 bg-brand-soft text-brand'"
          :title="`点击修改「${m.label}」（当前：${m.value || '空'}）`"
          @click="openQuickEdit(m.field)"
        >
          {{ m.label }} · {{ m.value || '（点击修改）' }}
        </button>
      </template>
      <span
        v-if="note.fav === '1'"
        class="rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 text-xs text-amber-600"
      >
        ⭐ 已收藏
      </span>
    </div>

    <div v-if="showAnalysis" class="mt-3 rounded-lg bg-brand-soft px-3 py-2 text-sm leading-relaxed text-ink-2">
      <div class="flex items-center justify-between">
        <span>🤖 AI 解析</span>
        <div class="flex items-center gap-2">
          <button
            class="text-xs text-brand hover:underline disabled:opacity-50"
            :disabled="analyzing"
            :title="'重新生成 AI 解析'"
            @click="genAnalysis"
          >{{ analyzing ? '生成中…' : '🔄 重新生成' }}</button>
          <button class="text-xs text-soft hover:text-ink-2" @click="showAnalysis = false">收起 ▴</button>
        </div>
      </div>
      <div v-if="note.analysis" class="mt-1 whitespace-pre-line">{{ note.analysis }}</div>
      <div v-else class="mt-1 text-xs text-soft">（暂无解析，点上方「重新生成」即可获取）</div>
    </div>

    <div v-else-if="!note.analysis" class="mt-3 flex items-center gap-2 rounded-lg border border-dashed border-brand/40 bg-brand-soft/40 px-3 py-2 text-xs text-ink-2">
      <span class="text-base">💡</span>
      <div class="flex-1">
        <p class="font-semibold">这道题还没有 AI 解析</p>
        <p class="mt-0.5 text-[11px] text-soft">点下方按钮让 AI 给你讲一遍考点和易错点</p>
      </div>
      <button
        class="rounded-md bg-brand px-3 py-1 font-semibold text-white shadow-sm transition hover:bg-brand/90 disabled:opacity-50"
        :disabled="analyzing"
        @click="genAnalysis"
      >{{ analyzing ? '生成中…' : '🤖 生成 AI 解析' }}</button>
    </div>

    <div v-if="showVariant" class="mt-3 rounded-lg border border-line bg-page p-3">
      <button
        type="button"
        class="flex w-full items-center justify-between text-left"
        @click="showVariant = false"
      >
        <p class="text-sm font-medium text-ink">🎲 变式题</p>
        <span class="text-xs text-soft">收起 ▴</span>
      </button>
      <p class="mt-1 text-sm text-ink-2">{{ variantQ }}</p>
      <textarea
        v-model="variantAnswer"
        rows="2"
        placeholder="在此作答…"
        class="mt-2 w-full rounded-lg border border-line bg-white p-2 text-sm outline-none focus:border-brand"
      ></textarea>
      <div class="mt-2 flex items-center gap-2">
        <button
          class="rounded-lg bg-brand px-3 py-1 text-xs font-semibold text-white disabled:opacity-50"
          :disabled="grading"
          @click="grade"
        >
          {{ grading ? '批改中…' : '提交批改' }}
        </button>
        <button class="rounded-lg border border-line px-3 py-1 text-xs text-ink-2" @click="showVariant = false">
          收起
        </button>
      </div>
      <!-- 结构化批改结果渲染（status + score + feedback + suggestions + key_points + reference） -->
      <div v-if="variantResult" class="mt-3 space-y-2 rounded-lg bg-white p-3 text-sm leading-relaxed">
        <div class="flex items-center justify-between">
          <span class="rounded-md border px-2 py-0.5 text-xs font-semibold" :class="statusLabel(variantResult.status).tone">
            {{ statusLabel(variantResult.status).text }}
          </span>
          <span class="text-xs text-soft">得分 {{ variantResult.score }} / {{ variantResult.scoreMax }}</span>
        </div>
        <p class="text-ink-2">{{ variantResult.feedback }}</p>
        <div v-if="variantResult.keyPoints.length" class="rounded-md bg-amber-50/60 px-2 py-1.5 text-xs">
            <p class="mb-1 font-semibold text-amber-700">🎯 关键考点</p>
            <ul class="ml-4 list-disc space-y-0.5 text-ink-2">
              <li v-for="(k, i) in variantResult.keyPoints" :key="i">{{ k }}</li>
            </ul>
          </div>
        <div v-if="variantResult.suggestions.length" class="rounded-md bg-brand-soft px-2 py-1.5 text-xs">
          <p class="mb-1 font-semibold text-brand">📝 改进建议</p>
          <ul class="ml-4 list-disc space-y-0.5 text-ink-2">
            <li v-for="(s, i) in variantResult.suggestions" :key="i">{{ s }}</li>
          </ul>
        </div>
        <div v-if="variantResult.reference" class="rounded-md bg-page px-2 py-1.5 text-xs">
          <p class="mb-1 font-semibold text-ink-2">📖 参考解题</p>
          <p class="whitespace-pre-line text-ink-2">{{ variantResult.reference }}</p>
        </div>
      </div>
    </div>

    <div class="mt-3 flex flex-wrap items-center gap-2">
      <button class="rounded-lg px-2 py-1 text-xs text-ink-2 transition hover:bg-brand-soft" @click="showAnalysis = !showAnalysis">
        🤖 {{ showAnalysis ? '收起解析' : 'AI解析' }}
      </button>
      <button class="rounded-lg px-2 py-1 text-xs text-ink-2 transition hover:bg-brand-soft" @click="edit">✏️ 编辑</button>
      <button class="rounded-lg px-2 py-1 text-xs text-danger transition hover:bg-danger/10" @click="remove">🗑 删除</button>
      <button class="rounded-lg px-2 py-1 text-xs text-ink-2 transition hover:bg-brand-soft" @click="genVariant">🎲 变式题</button>
      <MasterToggle :model-value="note.master" @update:model-value="onMaster" />
      <span class="ml-auto rounded-full bg-brand-soft px-2.5 py-1 text-xs text-brand">复习 {{ note.reviewCount }} 次</span>
    </div>

    <!-- 编辑弹窗：可改题目 / 学科 / 知识点 / 错因 / 来源 / ABCD 选项 -->
    <EditNoteModal :open="editOpen" :note="note" @close="editOpen = false" @saved="onEditSaved" />
  </div>
</template>
