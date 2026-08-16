<script setup lang="ts">
import { ref, computed, watch, onMounted } from 'vue'
import { planApi, notesApi } from '@/services/api'
import { useUiStore } from '@/stores/ui'
import { useNotesStore } from '@/stores/notes'
import type { Note, ReviewPlanItem, GradeResult } from '@/types'

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{ (e: 'close'): void }>()
const ui = useUiStore()
const notesStore = useNotesStore()

/* ---------- 顶部 tab：每日 / 周度 / 考前 ---------- */
type PlanType = 'daily' | 'weekly' | 'exam'
const tabs: { key: PlanType; label: string }[] = [
  { key: 'daily', label: '每日复习' },
  { key: 'weekly', label: '周度复习' },
  { key: 'exam', label: '考前复习' },
]

const activeTab = ref<PlanType>('daily')

/* ---------- 模式：list / quiz / done ---------- */
type Phase = 'list' | 'quiz' | 'done'
type QuizStep = 'answer' | 'graded' | 'reviewed'
const phase = ref<Phase>('list')
const quizStep = ref<QuizStep>('answer')

/* ---------- 数据 ---------- */
const planNote = ref<string>('')
const items = ref<ReviewPlanItem[]>([])
// ★ 用户手动选择的题目 noteId 集合（每日 tab 下使用）；默认全选
const selectedIds = ref<Set<number>>(new Set())
const loading = ref(false)

/**
 * 把当前 items 同步到 selectedIds：
 * - 默认全选（手动作业模式第一选择 = 推荐列表全部）
 * - 如果已有手动选择过的 id 但已不在 items（例如复习过后被 splice）→ 清掉
 */
function syncSelectionFromItems() {
  const inList = new Set(items.value.map((i) => i.noteId))
  // 保留用户之前勾的、仍存在于 items 里的
  const next = new Set<number>()
  for (const id of selectedIds.value) {
    if (inList.has(id)) next.add(id)
  }
  // 不在已选里的 → 默认勾上（全选逻辑）
  for (const id of inList) {
    if (!selectedIds.value.has(id)) next.add(id)
  }
  selectedIds.value = next
}
function selectAll() {
  selectedIds.value = new Set(items.value.map((i) => i.noteId))
}
function deselectAll() {
  selectedIds.value = new Set()
}
function invertSelection() {
  const next = new Set<number>()
  for (const it of items.value) {
    if (!selectedIds.value.has(it.noteId)) next.add(it.noteId)
  }
  selectedIds.value = next
}
function toggleOne(id: number) {
  const next = new Set(selectedIds.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  selectedIds.value = next
}
const selectedCount = computed(() => selectedIds.value.size)
const totalCount = computed(() => items.value.length)
/** 过滤后的「用户要复习」的 items；用于 quiz 模式与 grade 逻辑 */
const selectedItems = computed(() =>
  items.value.filter((i) => selectedIds.value.has(i.noteId)),
)

async function loadPlan(t: PlanType) {
  loading.value = true
  try {
    const r = await planApi.generate(t)
    planNote.value = r.note || ''
    items.value = r.items
    // ★ 每日 tab 切回来时也重置「默认全选」—— 避免用户上一次反选后
    //   这次进来时部分题已经不在候选里（旧 noteId 残留）造成困惑
    syncSelectionFromItems()
  } catch {
    items.value = []
    ui.toast('生成计划失败')
  } finally {
    loading.value = false
  }
}

watch(activeTab, (t) => loadPlan(t))
watch(
  () => props.open,
  (o) => {
    if (o) {
      // ★ 重置三态，但保留 stats —— 用户可能上一次复习完没关弹窗，这次进来会看到上次成绩
      phase.value = 'list'
      quizStep.value = 'answer'
      activeTab.value = 'daily'
      loadPlan('daily')
    }
  },
)
onMounted(() => {
  if (props.open) loadPlan(activeTab.value)
})

/* ---------- 答题流程 ---------- */
const idx = ref(0) // 当前题目下标
const currentItem = computed(() => selectedItems.value[idx.value])
const currentNote = ref<Note | null>(null)
const userAnswer = ref('')
const grading = ref(false)
const gradeResult = ref<GradeResult | null>(null)
const submitting = ref(false)
// ★ stats 跨 tab 切换 / 关闭弹窗后再次打开都保留，
//   让 dashboard 的"今日复习完成 顺畅 X / 一般 Y / 困难 Z"不会变 0/0/0
const stats = ref({ ok: 0, hard: 0, bad: 0 })
/** 累计本次会话的真实节奏：跨 tab 切换、多次进入 quiz 都不清零；
 *  只有在「完成今日复习 / 稍后查看」彻底结束时才由调用方主动 reset。 */
function bumpGrade(q: number) {
  if (q >= 4) stats.value.ok++
  else if (q >= 2) stats.value.hard++
  else stats.value.bad++
}
function resetStats() {
  stats.value = { ok: 0, hard: 0, bad: 0 }
}

const progress = computed(() => {
  if (selectedItems.value.length === 0) return 0
  return Math.round((idx.value / selectedItems.value.length) * 100)
})

const statsTotal = computed(() => stats.value.ok + stats.value.hard + stats.value.bad)

const hasPrev = computed(() => idx.value > 0)
const hasNext = computed(() => idx.value < selectedItems.value.length - 1)

async function startQuiz(fromIdx = 0) {
  if (selectedItems.value.length === 0) {
    ui.toast(items.value.length === 0 ? '今日计划为空,先去录入几道错题吧' : '请至少勾选一道要复习的题目')
    return
  }
  phase.value = 'quiz'
  // ★ stats 跨 tab / 跨计划 / 多次进入都保留累计 —— 之前按 items.length 重置
  //   会让用户「顺畅/良好」的成绩被切 tab 时抹掉，看起来「只有困难在增加」。
  idx.value = Math.min(fromIdx, selectedItems.value.length - 1)
  await loadCurrent()
}
/** 从某一道题直接进入答题：未选中时自动把它勾上，再跳到该题位置 */
function startFromItem(it: ReviewPlanItem) {
  if (!selectedIds.value.has(it.noteId)) {
    const next = new Set(selectedIds.value)
    next.add(it.noteId)
    selectedIds.value = next
  }
  const pos = selectedItems.value.findIndex((s) => s.noteId === it.noteId)
  startQuiz(pos >= 0 ? pos : 0)
}

async function loadCurrent() {
  quizStep.value = 'answer'
  userAnswer.value = ''
  gradeResult.value = null
  const it = currentItem.value
  if (!it) return
  try {
    currentNote.value = await notesApi.get(it.noteId)
  } catch {
    ui.toast('题目加载失败')
  }
}

/* ---------- 第一步:学生提交答案给 AI 批改 ---------- */
async function submitAnswerForGrade() {
  const it = currentItem.value
  if (!it || grading.value) return
  if (!userAnswer.value.trim()) {
    ui.toast('请先在下方输入你的作答,再提交给 AI')
    return
  }
  grading.value = true
  try {
    gradeResult.value = await notesApi.grade(it.noteId, userAnswer.value.trim())
    quizStep.value = 'graded'
  } catch {
    ui.toast('AI 批改失败,请重试')
  } finally {
    grading.value = false
  }
}

/* 跳过作答,直接看参考答案+自评 */
function revealAnswer() {
  quizStep.value = 'reviewed'
}

/* ---------- 自评 (SM-2) ---------- */
const GRADES = [
  { q: 5, label: '轻松', emoji: '😎', color: 'emerald' },
  { q: 4, label: '顺畅', emoji: '🙂', color: 'lime' },
  { q: 3, label: '良好', emoji: '🙂', color: 'sky' },
  { q: 2, label: '一般', emoji: '🤔', color: 'amber' },
  { q: 1, label: '困难', emoji: '😣', color: 'orange' },
  { q: 0, label: '陌生', emoji: '😵', color: 'rose' },
] as const

async function grade(q: number) {
  const it = currentItem.value
  if (!it || submitting.value) return
  submitting.value = true
  try {
    const updated = await planApi.submitReview(it.noteId, q)
    // 把后端返回的最新字段同步回 store 中对应的那条 note
    // （含 reviewCount / master / lastReviewAt / nextReviewDays），让列表 / 卡片 / 看板即时更新
    const foundIdx = notesStore.notes.findIndex((n) => n.id === it.noteId)
    if (foundIdx >= 0 && updated) {
      notesStore.notes[foundIdx] = { ...notesStore.notes[foundIdx], ...updated }
    }
    // ★ 同时刷新当前正在看的题目，复习完再回去不会看到陈旧的「0 次」
    if (currentNote.value && currentNote.value.id === it.noteId && updated) {
      currentNote.value = { ...currentNote.value, ...updated }
    }
    // ★ ★ 同步更新计划列表 items 里这一条 —— 让「今日待复习」标签实时变化。
    //   策略：
    //     a) 把这条 item 的 reason 字段同步为最新复习次数
    //     b) 直接 splice 出去（已复习过的不应该再出现在今日计划里）
    //   splice 后：原来 planIdx+1 那条题会自动顶到 planIdx 位置 —— 这正是
    //   我们要看的「下一题」，所以 idx.value 不需要 ++，原位即可。
    const planIdx = items.value.findIndex((i) => i.noteId === it.noteId)
    const wasLast = planIdx === items.value.length - 1
    if (planIdx >= 0) {
      items.value.splice(planIdx, 1)
    }
    // ★ 同步从「已选」集合里移除: 用户可能手动勾选过这道题
    if (selectedIds.value.has(it.noteId)) {
      const next = new Set(selectedIds.value)
      next.delete(it.noteId)
      selectedIds.value = next
    }
    // ★ ★ 复习完成后立即同步整张错题列表 —— 让列表上「复习 N 次」的角标
    //   立刻刷新到最新值，避免用户切到错题集仍看到陈旧的「0 次」。
    //   只在后台默默跑，不阻塞当前 UX；并通过 revision 让看板也跟着更新。
    notesStore.loadNotes().catch(() => {/* 静默失败：卡片本地 updated 已就够看板 */})
    // 顺手刷新分类侧栏的统计（学科下的 count）以及看板的总览；
    // 每题都刷一次而不是只最后一题，这样中途关闭弹窗 dashboard 也跟得上
    await notesStore.loadCategories()
    bumpGrade(q)
    // ★ 主动 bump revision：即使 loadNotes 没动（其实本次直接修改了 notes[idx]，
    //   没走 loadNotes），DashboardView watch 也能立即感知到 stats 变化。
    notesStore.bumpRevision()
    ui.toast(
      q >= 4 ? '已记住 ✓ 进入下一题' : q >= 2 ? '还需巩固 → 进入下一题' : '建议重学 → 今日重做',
    )
    if (selectedItems.value.length === 0) {
      // ★ 列表彻底清空（最后一道题也已复习完）→ 重新拉一次 plan，
      //   看看有没有新的题刚升到"今天"。然后进入完成页。
      await loadPlan(activeTab.value)
      idx.value = 0
      phase.value = 'done'
      await notesStore.refresh()
      return
    }
    if (wasLast) {
      // 删的是最后一道题，但列表里还有（极少见，可能是 quiz 中新增的）
      // 兜底：也进入完成页
      phase.value = 'done'
      await notesStore.refresh()
      return
    }
    // ★ idx 可能因 selectedItems 缩短而越界，夹回范围内
    if (idx.value >= selectedItems.value.length) {
      idx.value = selectedItems.value.length - 1
    }
    // 还在列表范围内：idx.value 不变，原位的「下一题」自动顶上来
    await loadCurrent()
  } catch {
    ui.toast('评分失败,请稍后再试')
  } finally {
    submitting.value = false
  }
}

function prev() {
  if (hasPrev.value) {
    idx.value--
    loadCurrent()
  }
}
function next() {
  // ★ "下一题 ›" 不评分直接跳：算作"困难/陌生"，并提示用户尽快回到这道题打分
  if (hasNext.value) {
    stats.value.bad++
    idx.value++
    loadCurrent()
  } else {
    phase.value = 'done'
    notesStore.refresh()
  }
}
function skip() {
  // ★ 跳过也计入"困难/陌生"，方便复习完成统计反映真实节奏
  stats.value.bad++
  ui.toast('已跳过,明天再来')
  if (hasNext.value) {
    idx.value++
    loadCurrent()
  } else {
    phase.value = 'done'
  }
}

function gotoList() {
  // ★ 回到列表时重载一次 plan —— 否则刚复习完的题还显示「今日待复习」，
  //   用户感受是「打分没生效」。
  phase.value = 'list'
  loadPlan(activeTab.value)
}

/* 状态→配色映射 */
function gradeColor(s?: GradeResult['status']) {
  switch (s) {
    case 'correct':
      return { bg: 'bg-emerald-50', text: 'text-emerald-600', border: 'border-emerald-200', icon: '🎉', label: '完全正确' }
    case 'partial':
      return { bg: 'bg-amber-50', text: 'text-amber-600', border: 'border-amber-200', icon: '👍', label: '部分正确' }
    case 'wrong':
      return { bg: 'bg-rose-50', text: 'text-rose-500', border: 'border-rose-200', icon: '⚠️', label: '需要订正' }
    default:
      return { bg: 'bg-gray-50', text: 'text-gray-500', border: 'border-gray-200', icon: 'ℹ️', label: '未作答' }
  }
}

/* ---------- 工具:状态 tag ---------- */
function statusTag(it: ReviewPlanItem) {
  if (it.interval >= 16) return { txt: '即将到期', cls: 'bg-amber-50 text-amber-600 border-amber-200' }
  if (it.interval >= 3) return { txt: '待复习', cls: 'bg-rose-50 text-rose-500 border-rose-200' }
  return { txt: '今日待复习', cls: 'bg-brand-soft text-brand border-brand/40' }
}
</script>

<template>
  <div
    v-if="open"
    class="fixed inset-0 z-[65] flex items-center justify-center bg-black/30 p-4"
    @click.self="emit('close')"
  >
    <div class="flex max-h-[90vh] w-[760px] max-w-full flex-col overflow-hidden rounded-2xl bg-white shadow-card">
      <!-- 顶部 -->
      <div class="flex items-center justify-between border-b border-line px-5 py-3.5">
        <h3 class="flex items-center gap-2 text-lg font-bold text-ink">
          <span class="rounded-md bg-brand-soft p-1.5 text-brand">📅</span>
          智能复习计划
        </h3>
        <button
          class="rounded-full p-1.5 text-ink-2 hover:bg-brand-soft"
          @click="emit('close')"
          aria-label="关闭"
        >
          ✕
        </button>
      </div>

      <!-- ============ LIST 模式:浏览计划 ============ -->
      <template v-if="phase === 'list'">
        <div class="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4">
          <!-- tab -->
          <div class="flex gap-2">
            <button
              v-for="t in tabs"
              :key="t.key"
              class="rounded-full px-3 py-1 text-sm transition"
              :class="
                activeTab === t.key
                  ? 'bg-brand font-semibold text-white shadow-[0_2px_6px_rgba(91,91,255,.3)]'
                  : 'border border-line text-ink-2 hover:bg-brand-soft'
              "
              @click="activeTab = t.key"
            >
              {{ t.label }}
            </button>
          </div>

          <!-- SM-2 说明 -->
          <div
            v-if="planNote"
            class="flex gap-2 rounded-lg border-l-4 border-brand bg-brand-soft px-3 py-2 text-xs leading-relaxed text-ink-2"
          >
            <span class="text-base">📘</span>
            <span>{{ planNote }}</span>
          </div>

          <!-- 手动勾选工具栏（每日 tab 独有） -->
          <div v-if="activeTab === 'daily'" class="flex items-center justify-between rounded-lg border border-line bg-gray-50/60 px-3 py-2 text-xs">
            <div class="flex items-center gap-1.5 text-ink-2">
              <span class="font-bold text-ink">{{ selectedCount }}</span>
              <span>/ {{ totalCount }} 道已选</span>
              <span class="text-soft">· 手动勾选要复习的题目</span>
            </div>
            <div class="flex items-center gap-1.5">
              <button
                class="rounded border border-line px-2 py-0.5 transition hover:border-brand hover:bg-brand-soft"
                @click="selectAll"
              >全选</button>
              <button
                class="rounded border border-line px-2 py-0.5 transition hover:border-brand hover:bg-brand-soft"
                @click="deselectAll"
              >全不选</button>
              <button
                class="rounded border border-line px-2 py-0.5 transition hover:border-brand hover:bg-brand-soft"
                @click="invertSelection"
              >反选</button>
            </div>
          </div>

          <!-- 列表 -->
          <div v-if="loading" class="py-12 text-center text-sm text-soft">计划生成中…</div>
          <div
            v-else-if="items.length === 0"
            class="rounded-xl border border-dashed border-line p-8 text-center text-sm text-soft"
          >
            当前没有需要复习的错题,去录几道吧～
          </div>
          <ul v-else class="space-y-2">
            <li
              v-for="(it, i) in items"
              :key="it.noteId + '_' + i"
              :class="[
                'group relative flex cursor-pointer items-start gap-3 rounded-xl border bg-white p-3 transition',
                selectedIds.has(it.noteId)
                  ? 'border-brand/60 bg-brand-soft/40 shadow-[0_2px_8px_rgba(91,91,255,.15)]'
                  : 'border-line hover:border-brand/40 hover:bg-brand-soft/30 opacity-70',
              ]"
              @click="toggleOne(it.noteId)"
            >
              <button
                class="absolute right-3 top-3 z-10 hidden rounded-lg border border-brand bg-white px-2 py-0.5 text-xs font-semibold text-brand shadow-sm group-hover:block"
                @click.stop="startFromItem(it)"
              >开始</button>
              <!-- ★ 复选框：仅每日 tab 显示 -->
              <label
                v-if="activeTab === 'daily'"
                class="mt-0.5 flex h-9 w-9 flex-none cursor-pointer items-center justify-center"
                @click.stop
              >
                <input
                  type="checkbox"
                  class="h-4 w-4 cursor-pointer accent-brand"
                  :checked="selectedIds.has(it.noteId)"
                  @change="toggleOne(it.noteId)"
                />
              </label>
              <span
                v-else
                class="mt-0.5 flex h-9 w-9 flex-none items-center justify-center rounded-xl bg-brand-soft text-brand shadow-[inset_0_-2px_0_rgba(91,91,255,.15)]"
              >
                <span class="text-lg">⏰</span>
              </span>
              <div class="min-w-0 flex-1">
                <div class="line-clamp-1 font-medium text-ink">
                  <span class="text-soft">#{{ i + 1 }}</span>
                  <span class="ml-2">{{ it.title }}</span>
                </div>
                <div class="mt-1 truncate text-xs text-soft">
                  {{ it.subject }} · {{ it.reason }}
                </div>
                <div class="mt-1 text-[10px] text-soft">
                  第 <span class="font-semibold text-ink">{{ Math.min(i + 1, 4) }}</span> 次复习 · 间隔
                  <span class="font-semibold text-ink">{{ it.interval }}</span> 天 · 临近遗忘曲线顶点
                </div>
              </div>
              <span class="rounded-full border px-2 py-0.5 text-xs" :class="statusTag(it).cls">
                {{ statusTag(it).txt }}
              </span>
            </li>
          </ul>
        </div>

        <div class="flex items-center justify-between border-t border-line bg-gray-50/60 px-5 py-3">
          <span class="text-xs text-soft">
            <span v-if="activeTab === 'daily'">
              已勾选 <span class="font-bold text-ink">{{ selectedCount }}</span> / {{ totalCount }} 道
              · 一次做完效率最高
            </span>
            <span v-else>
              本计划共 <span class="font-bold text-ink">{{ items.length }}</span> 题 · 推荐一次性做完
            </span>
          </span>
          <div class="flex gap-2">
            <button
              class="rounded-lg border border-line px-4 py-1.5 text-sm text-ink-2 hover:bg-brand-soft"
              @click="emit('close')"
            >
              关闭
            </button>
            <button
              class="rounded-lg bg-brand px-4 py-1.5 text-sm font-semibold text-white shadow-[0_4px_10px_rgba(91,91,255,.25)] disabled:opacity-50"
              :disabled="activeTab === 'daily' ? selectedCount === 0 : items.length === 0"
              @click="startQuiz(0)"
            >
              ▶ 开始今日复习
            </button>
          </div>
        </div>
      </template>

      <!-- ============ QUIZ 模式:答题 ============ -->
      <template v-else-if="phase === 'quiz'">
        <div class="flex-1 overflow-y-auto px-5 py-4">
          <!-- 顶部进度 -->
          <div class="mb-3 flex items-center justify-between text-xs text-soft">
            <button
              class="rounded-md px-2 py-1 text-ink-2 hover:bg-brand-soft"
              @click="gotoList"
            >
              ← 返回计划
            </button>
            <span>
              <span class="font-bold text-ink">{{ idx + 1 }}</span> / {{ items.length }}
              <span v-if="quizStep === 'graded'" class="ml-2 text-emerald-600"> · AI 已批改</span>
            </span>
          </div>
          <div class="mb-4 h-1.5 overflow-hidden rounded-full bg-brand-soft">
            <div class="h-full rounded-full bg-brand transition-all" :style="{ width: progress + '%' }"></div>
          </div>

          <!-- 题目 -->
          <div v-if="currentNote" class="space-y-4">
            <div class="rounded-xl border border-line bg-gray-50/50 p-4">
              <div class="mb-2 flex flex-wrap gap-2 text-xs">
                <span class="rounded-full bg-brand-soft px-2 py-0.5 text-brand">{{ currentNote.subject }}</span>
                <span class="rounded-full bg-gray-100 px-2 py-0.5 text-ink-2">📌 {{ currentNote.knowledgePoint }}</span>
                <span class="rounded-full bg-gray-100 px-2 py-0.5 text-ink-2">已复习 {{ currentNote.reviewCount }} 次</span>
              </div>
              <div class="whitespace-pre-wrap text-base leading-relaxed text-ink">{{ currentNote.question }}</div>
            </div>

            <!-- ========== 子步骤 1: 写答案并提交 AI 批改 ========== -->
            <div v-if="quizStep === 'answer'" class="space-y-3">
              <label class="block text-xs font-medium text-ink-2">
                ✍️ 在这里写下你的作答(思路 / 关键步骤 / 答案都行),AI 助手会帮你批改
              </label>
              <textarea
                v-model="userAnswer"
                rows="5"
                placeholder="例: 令 f'(x)=0 得 x=1… 取 x=1 时 f(x) 取得极值…"
                class="w-full rounded-xl border border-line bg-white p-3 text-sm leading-relaxed outline-none focus:border-brand"
              ></textarea>
              <div class="flex items-center justify-between gap-2">
                <button
                  class="text-xs text-soft hover:text-brand hover:underline"
                  @click="revealAnswer"
                >
                  跳过批改,直接看参考答案
                </button>
                <button
                  class="flex items-center gap-1.5 rounded-lg bg-brand px-5 py-2 text-sm font-semibold text-white shadow-[0_4px_10px_rgba(91,91,255,.25)] disabled:opacity-50"
                  :disabled="grading"
                  @click="submitAnswerForGrade"
                >
                  <span>📤</span>
                  <span>{{ grading ? 'AI 批改中…' : '提交给 AI 助手批改' }}</span>
                </button>
              </div>
            </div>

            <!-- ========== 子步骤 2: AI 批改结果 ========== -->
            <div v-else-if="quizStep === 'graded' && gradeResult" class="space-y-3">
              <div
                class="rounded-xl border p-3"
                :class="[gradeColor(gradeResult.status).bg, gradeColor(gradeResult.status).border]"
              >
                <div class="mb-1 flex items-center gap-2">
                  <span class="text-xl">{{ gradeColor(gradeResult.status).icon }}</span>
                  <span class="font-bold" :class="gradeColor(gradeResult.status).text">
                    {{ gradeColor(gradeResult.status).label }}
                  </span>
                  <span
                    class="ml-auto rounded-full px-2 py-0.5 text-xs"
                    :class="[gradeColor(gradeResult.status).bg, gradeColor(gradeResult.status).text, 'border', gradeColor(gradeResult.status).border]"
                  >
                    {{ gradeResult.score }} / {{ gradeResult.scoreMax }} 分
                  </span>
                </div>
                <div class="whitespace-pre-wrap text-sm leading-relaxed text-ink">{{ gradeResult.feedback }}</div>
              </div>

              <!-- 关键知识点 + 改进建议 -->
              <div v-if="gradeResult.keyPoints.length || gradeResult.suggestions.length" class="grid gap-2 sm:grid-cols-2">
                <div v-if="gradeResult.keyPoints.length" class="rounded-xl border-l-4 border-sky-400 bg-sky-50/60 p-3 text-xs leading-relaxed">
                  <div class="mb-1 font-semibold text-sky-600">🎯 关键知识点 / 易错点</div>
                  <ul class="list-disc space-y-0.5 pl-4 text-ink-2">
                    <li v-for="(k, i) in gradeResult.keyPoints" :key="i">{{ k }}</li>
                  </ul>
                </div>
                <div v-if="gradeResult.suggestions.length" class="rounded-xl border-l-4 border-violet-400 bg-violet-50/60 p-3 text-xs leading-relaxed">
                  <div class="mb-1 font-semibold text-violet-600">📌 改进建议</div>
                  <ul class="list-disc space-y-0.5 pl-4 text-ink-2">
                    <li v-for="(s, i) in gradeResult.suggestions" :key="i">{{ s }}</li>
                  </ul>
                </div>
              </div>

              <!-- AI 生成的参考解答 -->
              <div v-if="gradeResult.reference && gradeResult.reference !== '(无)'" class="rounded-xl border-l-4 border-emerald-400 bg-emerald-50/60 p-3 text-sm leading-relaxed">
                <div class="mb-1 font-semibold text-emerald-600">📚 AI 参考解答</div>
                <div class="whitespace-pre-wrap text-ink">{{ gradeResult.reference }}</div>
              </div>

              <!-- 我的作答回显(便于对比订正) -->
              <details class="rounded-xl border border-line bg-gray-50/40 p-2 text-xs">
                <summary class="cursor-pointer select-none px-1 py-1 text-soft">📝 我的作答(点击展开)</summary>
                <div class="mt-1 whitespace-pre-wrap border-t border-line/60 px-1 pt-2 text-ink-2">{{ userAnswer || '(未填)' }}</div>
              </details>

              <div class="flex justify-end">
                <button
                  class="rounded-lg bg-brand px-5 py-2 text-sm font-semibold text-white shadow-[0_4px_10px_rgba(91,91,255,.25)]"
                  @click="quizStep = 'reviewed'"
                >
                  继续:查看错题本 + 自我评级 →
                </button>
              </div>
            </div>

            <!-- ========== 子步骤 3: 错题本原文 + SM-2 自评 ========== -->
            <div v-else-if="quizStep === 'reviewed'" class="space-y-3">
              <div class="rounded-xl border-l-4 border-rose-400 bg-rose-50/60 p-3 text-sm leading-relaxed">
                <div class="mb-1 font-semibold text-rose-500">⚠️ 我的错因</div>
                <div class="whitespace-pre-wrap text-ink">{{ currentNote.errorReason || '（未填写）' }}</div>
              </div>
              <div class="rounded-xl border-l-4 border-amber-400 bg-amber-50/60 p-3 text-sm leading-relaxed">
                <div class="mb-1 font-semibold text-amber-600">🔎 错题本原始解析</div>
                <div class="whitespace-pre-wrap text-ink">{{ currentNote.analysis || '（暂无,可参考上方 AI 解答）' }}</div>
              </div>

              <div class="rounded-xl bg-gray-50 px-3 py-2 text-xs text-soft">
                上次复习:{{ currentNote.lastReviewAt || '从未' }} · 下次按 <span class="font-bold text-ink">SM-2 间隔</span> 自动安排
              </div>

              <!-- SM-2 自评 -->
              <div>
                <div class="mb-2 text-xs text-soft">这次作答感觉如何？(用于 SM-2 自适应,自评后自动跳下一题)</div>
                <div class="grid grid-cols-6 gap-1.5">
                  <button
                    v-for="g in GRADES"
                    :key="g.q"
                    class="flex flex-col items-center gap-0.5 rounded-lg border px-1 py-2 text-[11px] transition disabled:opacity-50"
                    :class="[
                      g.q >= 4 ? 'border-emerald-200 hover:bg-emerald-50 text-emerald-600'
                        : g.q >= 2 ? 'border-amber-200 hover:bg-amber-50 text-amber-600'
                          : 'border-rose-200 hover:bg-rose-50 text-rose-500',
                      submitting && 'pointer-events-none',
                    ]"
                    :disabled="submitting"
                    @click="grade(g.q)"
                  >
                    <span class="text-lg">{{ g.emoji }}</span>
                    <span class="font-medium">{{ g.label }}</span>
                  </button>
                </div>
              </div>

              <button
                class="text-xs text-soft hover:text-brand hover:underline"
                @click="quizStep = 'graded'"
              >
                ← 回到 AI 批改结果
              </button>
            </div>
          </div>
          <div v-else class="py-10 text-center text-sm text-soft">题目加载中…</div>
        </div>

        <!-- 底部导航 -->
        <div class="flex items-center justify-between border-t border-line bg-gray-50/60 px-5 py-3">
          <div class="flex gap-2">
            <button
              class="rounded-lg border border-line px-3 py-1.5 text-sm text-ink-2 hover:bg-brand-soft disabled:opacity-40"
              :disabled="!hasPrev"
              @click="prev"
            >
              ‹ 上一题
            </button>
            <button class="rounded-lg border border-line px-3 py-1.5 text-sm text-ink-2 hover:bg-brand-soft" @click="skip">
              跳过
            </button>
          </div>
          <span class="text-xs text-soft">提交答案 · AI 批改 · 自评 三步走</span>
          <button class="rounded-lg border border-line px-3 py-1.5 text-sm text-ink-2 hover:bg-brand-soft" @click="next">
            下一题 ›
          </button>
        </div>
      </template>

      <!-- ============ DONE 模式:复习总结 ============ -->
      <template v-else>
        <div class="flex-1 px-5 py-8 text-center">
          <div class="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-full bg-emerald-50 text-3xl">
            🎉
          </div>
          <h3 class="mb-1 text-lg font-bold text-ink">今日复习完成</h3>
          <p class="mb-5 text-sm text-soft">坚持就是胜利,SM-2 已记下你的表现</p>

          <div class="mx-auto mb-5 grid max-w-xs grid-cols-3 gap-3">
            <div class="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
              <div class="text-2xl font-bold text-emerald-600">{{ stats.ok }}</div>
              <div class="text-xs text-soft">顺畅/轻松</div>
            </div>
            <div class="rounded-xl border border-amber-200 bg-amber-50 p-3">
              <div class="text-2xl font-bold text-amber-600">{{ stats.hard }}</div>
              <div class="text-xs text-soft">一般/良好</div>
            </div>
            <div class="rounded-xl border border-rose-200 bg-rose-50 p-3">
              <div class="text-2xl font-bold text-rose-500">{{ stats.bad }}</div>
              <div class="text-xs text-soft">困难/陌生</div>
            </div>
          </div>

          <div
            v-if="stats.ok + stats.hard + stats.bad === 0"
            class="mx-auto mb-4 max-w-sm rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-700"
          >
            ⚠️ 本次共 {{ statsTotal }} 题，但都未做自评（全部直接跳过），
            SM-2 没有真实数据可学。下次请给每题打分（轻松/困难/陌生）让算法更准。
          </div>

          <div class="mx-auto mb-6 max-w-sm rounded-lg bg-brand-soft px-4 py-3 text-xs leading-relaxed text-ink-2">
            💡 <b>间隔提醒:</b> 顺畅的题目下次复习间隔会延长(1→3→7→16→35 天),
            失败/陌生的题目会重置并在今天/明天再次出现。
          </div>

          <div class="flex justify-center gap-2">
            <button
              class="rounded-lg border border-line px-4 py-1.5 text-sm text-ink-2 hover:bg-brand-soft"
              @click="emit('close')"
            >
              稍后查看
            </button>
            <button
              class="rounded-lg bg-brand px-4 py-1.5 text-sm font-semibold text-white"
              @click="resetStats(); emit('close')"
            >
              完成今日复习
            </button>
          </div>
        </div>
      </template>
    </div>
  </div>
</template>
