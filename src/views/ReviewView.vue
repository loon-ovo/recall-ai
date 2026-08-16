<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import { useUiStore } from '@/stores/ui'
import { notesApi, dashboardApi, planApi, type ReviewPlan } from '@/services/api'
import type { Note, DashboardStat } from '@/types'

const ui = useUiStore()

const allNotes = ref<Note[]>([])
const stats = ref<DashboardStat | null>(null)
const plan = ref<ReviewPlan | null>(null)
const loading = ref(true)

/** 当前「到期应复习」的题：从未复习过(reviewCount=0) 或 间隔已到期(nextReviewDays<=0) */
const dueNotes = computed(() =>
  allNotes.value.filter((n) => {
    if (n.reviewCount === 0) return true
    if (typeof n.nextReviewDays === 'number' && n.nextReviewDays <= 0) return true
    return false
  }),
)

const reviewedToday = computed(() => stats.value?.reviewedToday ?? 0)
const reviewGoal = computed(() => stats.value?.reviewGoal ?? 5)
const goalProgress = computed(() =>
  reviewGoal.value > 0 ? Math.min(100, Math.round((reviewedToday.value / reviewGoal.value) * 100)) : 0,
)
/** 每日目标可设置（之前写死 5） */
const editableGoal = ref(reviewGoal.value)
async function saveGoal() {
  const v = Math.max(1, Math.min(50, Math.round(editableGoal.value) || 5))
  editableGoal.value = v
  // 后端目前没有独立的目标接口，这里只做本地记忆，避免误改其它数据
  try {
    localStorage.setItem('recall.reviewGoal', String(v))
    ui.toast('已更新每日复习目标：' + v + ' 道')
    if (stats.value) stats.value.reviewGoal = v
  } catch {
    /* ignore */
  }
}

onMounted(async () => {
  loading.value = true
  try {
    const savedGoal = Number(localStorage.getItem('recall.reviewGoal'))
    if (savedGoal >= 1) editableGoal.value = savedGoal
    ;[allNotes.value, stats.value] = await Promise.all([
      notesApi.list({}),
      dashboardApi.stats({ range: 'all' }).catch(() => null),
    ])
    if (stats.value && editableGoal.value) stats.value.reviewGoal = editableGoal.value
    plan.value = await planApi.generate('daily').catch(() => null)
  } catch {
    allNotes.value = []
  } finally {
    loading.value = false
  }
})
</script>

<template>
  <div class="space-y-5">
    <div class="flex items-end justify-between">
      <div>
        <h1 class="text-xl font-extrabold text-ink">📚 今日复习</h1>
        <p class="mt-0.5 text-sm text-soft">基于 SM-2 记忆曲线，按掌握状态自动安排今天的复习任务</p>
      </div>
      <button
        class="rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white shadow-[0_4px_10px_rgba(91,91,255,.25)] transition hover:brightness-105"
        @click="ui.openReview()"
      >
        ▶ 开始复习
      </button>
    </div>

    <!-- 进度卡 -->
    <div class="grid grid-cols-1 gap-4 sm:grid-cols-3">
      <div class="rounded-2xl border border-line bg-white p-4">
        <p class="text-xs text-soft">今日已完成</p>
        <p class="mt-1 text-3xl font-extrabold text-brand">{{ reviewedToday }} <span class="text-base font-normal text-soft">/ {{ reviewGoal }} 目标</span></p>
        <div class="mt-3 h-2 w-full overflow-hidden rounded-full bg-brand-soft">
          <div class="h-full rounded-full bg-brand transition-all" :style="{ width: goalProgress + '%' }"></div>
        </div>
      </div>
      <div class="rounded-2xl border border-line bg-white p-4">
        <p class="text-xs text-soft">待复习</p>
        <p class="mt-1 text-3xl font-extrabold text-ink">{{ dueNotes.length }} <span class="text-base font-normal text-soft">道</span></p>
        <p class="mt-3 text-xs text-soft">含未复习新题与间隔已到期的旧题</p>
      </div>
      <div class="rounded-2xl border border-line bg-white p-4">
        <p class="text-xs text-soft">每日目标</p>
        <div class="mt-2 flex items-center gap-2">
          <input
            v-model.number="editableGoal"
            type="number"
            min="1"
            max="50"
            class="w-20 rounded-lg border border-line px-2 py-1.5 text-sm outline-none focus:border-brand"
          />
          <span class="text-xs text-soft">道 / 天</span>
          <button class="ml-auto rounded-lg border border-line px-2 py-1.5 text-xs text-ink-2 hover:bg-brand-soft" @click="saveGoal">保存</button>
        </div>
        <p class="mt-3 text-xs text-soft">默认 5 道，可按精力调整</p>
      </div>
    </div>

    <!-- 今日推荐复习清单 -->
    <div class="rounded-2xl border border-line bg-white p-4">
      <div class="mb-3 flex items-center justify-between">
        <h2 class="text-base font-bold text-ink">今日推荐复习</h2>
        <button class="text-xs text-brand hover:underline" @click="ui.openReview()">一键开始 →</button>
      </div>

      <div v-if="loading" class="py-8 text-center text-sm text-soft">正在生成复习计划…</div>

      <template v-else>
        <!-- 优先展示后端生成的计划 -->
        <ul v-if="plan && plan.items.length" class="space-y-2">
          <li
            v-for="it in plan.items"
            :key="it.noteId"
            class="flex items-center gap-3 rounded-xl border border-line px-3 py-2.5"
          >
            <span class="flex h-7 w-7 flex-none items-center justify-center rounded-full bg-brand-soft text-brand">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2 4 7v10l8 5 8-5V7z" /></svg>
            </span>
            <div class="min-w-0 flex-1">
              <p class="truncate text-sm font-semibold text-ink">{{ it.title || ('错题 #' + it.noteId) }}</p>
              <p class="text-[11px] text-soft">{{ it.subject }} · {{ it.reason }}</p>
            </div>
          </li>
        </ul>

        <!-- 计划为空时，回退到"到期题"列表 -->
        <ul v-else-if="dueNotes.length" class="space-y-2">
          <li
            v-for="n in dueNotes.slice(0, 12)"
            :key="n.id"
            class="flex items-center gap-3 rounded-xl border border-line px-3 py-2.5"
          >
            <span class="flex h-7 w-7 flex-none items-center justify-center rounded-full bg-brand-soft text-brand">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2 4 7v10l8 5 8-5V7z" /></svg>
            </span>
            <div class="min-w-0 flex-1">
              <p class="truncate text-sm font-semibold text-ink">{{ n.question || ('错题 #' + n.id) }}</p>
              <p class="text-[11px] text-soft">{{ n.subject || '未分类' }} · {{ n.reviewCount === 0 ? '新题待巩固' : '间隔已到期' }}</p>
            </div>
          </li>
        </ul>

        <p v-else class="py-8 text-center text-sm text-soft">🎉 今天没有待复习的题，去 <button class="text-brand underline" @click="ui.openEntry()">录入新错题</button> 或稍后再来。</p>
      </template>
    </div>
  </div>
</template>
