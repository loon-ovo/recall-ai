<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref, computed, watch } from 'vue'
import { useRouter } from 'vue-router'
import { dashboardApi } from '@/services/api'
import { useNotesStore } from '@/stores/notes'
import type { DashboardStat } from '@/types'
import ReportExportModal from '@/components/modals/ReportExportModal.vue'

const router = useRouter()
const store = useNotesStore()
const stat = ref<DashboardStat | null>(null)
const loadError = ref('')
const range = ref<'week' | 'month' | 'term' | 'all'>('week')
// ★ 导出报表 → 学情报表（与错题本是两份不同导出），不再误跳到 ExportModal
const exportOpen = ref(false)
const loading = ref(false)
let pollTimer: number | null = null

const palette = ['#5b5bff', '#19c37d', '#f5a623', '#ff6e6e', '#22d3ee', '#a18cd1', '#7d7dff', '#ff9f7f', '#9aa0b4']

// 初始留一个骨架 stat，避免空数据时 dashboard 一直转圈
const FALLBACK_STAT: DashboardStat = {
  total: 0,
  reviewedToday: 0,
  reviewGoal: 5,
  unmastered: 0,
  accuracy: 0,
  range: 'week',
  trend: [],
  subjectDist: [],
  knowledgeMastery: [],
  timeline: [],
  advice: ['正在连接后端…若一直停留请打开 http://127.0.0.1:8000/api/dashboard 验证。'],
}

onMounted(async () => {
  // ★ 并行加载：stats 不依赖 notes/categories；让 dashboard 能立刻开始渲染，
  //   不要让用户每次进看板都要等列表加载完才看到数据。
  const refreshPromise = store.refresh().catch(() => {/* 静默忽略：侧栏失败不影响看板 */})
  load()
  await refreshPromise

  // ★ 监听 notesStore.revision —— 录入 / 复习 / 编辑 / 删除错题后立即重拉 stats
  watch(
    () => store.revision,
    () => load(),
  )
  // 每 60 秒轮询兜底（防止后端数据被别人改动，前端没收到事件）
  pollTimer = window.setInterval(load, 60_000)
  // 标签页重新可见时也立即拉一次
  document.addEventListener('visibilitychange', onVisibility)
})
onBeforeUnmount(() => {
  if (pollTimer) {
    window.clearInterval(pollTimer)
    pollTimer = null
  }
  document.removeEventListener('visibilitychange', onVisibility)
})

function onVisibility() {
  if (document.visibilityState === 'visible') load()
}

async function load() {
  loading.value = true
  try {
    const data = await dashboardApi.stats({ range: range.value })
    stat.value = data
    loadError.value = ''
  } catch (e: any) {
    // ★ 不再把 stat 清成 null，避免整个看板回到「加载数据看板中…」的 loading 占位
    //   让用户仍能看到上一次的 KPI / 趋势，并提示后端连接问题
    loadError.value = `连接后端失败：${e?.message || '请确认后端 :8000 端口已启动'}`
    if (!stat.value) stat.value = { ...FALLBACK_STAT, range: range.value }
  } finally {
    loading.value = false
  }
}

watch(range, () => load())

function goReview() {
  router.push({ name: 'notes' })
}

const kpis = computed(() => {
  const s = stat.value
  if (!s) return []
  return [
    { label: '总错题数', value: s.total, trend: '↑', color: '#5b5bff' },
    { label: '今日已复习', value: `${s.reviewedToday}/${s.reviewGoal}`, trend: '↑', color: '#19c37d' },
    { label: '未掌握', value: s.unmastered, trend: '↓', color: '#ff6e6e' },
    { label: '平均正确率', value: s.accuracy + '%', trend: '↑', color: '#22d3ee' },
  ]
})

// 折线图坐标
const chart = computed(() => {
  const s = stat.value
  if (!s) return { added: '', reviewed: '', w: 0, h: 0, pad: 0, labels: [] as string[], xLabels: [] as { idx: number; label: string }[], monthMarkers: [] as { idx: number; label: string }[] }
  const w = 520
  // 当标签多时整体增高，给旋转 -45° 留出下方空间
  const h = s.trend.length > 7 ? 210 : 180
  const padX = 30
  const padTop = 30
  const padBottom = s.trend.length > 7 ? 60 : 30
  const max = Math.max(...s.trend.map((t) => Math.max(t.added, t.reviewed)), 1)
  const n = s.trend.length
  const x = (i: number) => padX + (i * (w - padX * 2)) / Math.max(n - 1, 1)
  const y = (v: number) => padTop + (h - padTop - padBottom) - (v / max) * (h - padTop - padBottom)
  const added = s.trend.map((t, i) => `${x(i)},${y(t.added)}`).join(' ')
  const reviewed = s.trend.map((t, i) => `${x(i)},${y(t.reviewed)}`).join(' ')

  /**
   * ★ x 轴抽稀：标签数据点过多时（如每月 30 个、每学期 90 个、全部可能几百个），
   *   全部排开会出现「7-18-19-20-21-22…30-08-02…-16」严重重叠。
   *   策略：
   *     - ≤ 7 个：原样（周视图正好 7 个）
   *     - ≤ 31 个：每 5 个显示一个 + 最后一项
   *     - ≤ 92 个：每 10 个显示一个 + 月初切换 + 最后一项
   *     - > 92 个：每 15 个显示一个 + 月初切换 + 最后一项
   *   显示时旋转 -45°，避免文字长度造成重叠。
   */
  const labels = s.trend.map((t) => t.label)
  const N = labels.length
  let step = 1
  if (N > 92) step = 15
  else if (N > 31) step = 10
  else if (N > 7) step = 5

  const xLabels: { idx: number; label: string }[] = []
  const seenIdx = new Set<number>()
  // 抽稀 + 头/尾必显示
  for (let i = 0; i < N; i += step) {
    if (!seenIdx.has(i)) {
      xLabels.push({ idx: i, label: labels[i] })
      seenIdx.add(i)
    }
  }
  if (!seenIdx.has(N - 1)) {
    xLabels.push({ idx: N - 1, label: labels[N - 1] })
  }

  // 月初切换：每月第一个出现的标签再加粗显示
  const monthMarkers: { idx: number; label: string }[] = []
  if (N > 31) {
    // 注意：labels 是 M-D 格式，没法直接 parse 成月；改用后台 trend 的真实日期来识别月初
    //   —— 后端其实没把日期 ISO 暴露出来，前端用 label 的月份差异判断
    let lastMonth = ''
    s.trend.forEach((t, i) => {
      // t.label 形如 "7-18" / "08-02"；提取第一段
      const m = t.label.split('-')[0]
      if (m !== lastMonth) {
        monthMarkers.push({ idx: i, label: m + '月' })
        lastMonth = m
      }
    })
  }

  return { added, reviewed, w, h, padX, padTop, padBottom, max, x, y, labels, xLabels, monthMarkers }
})

// 甜甜圈
const donut = computed(() => {
  const s = stat.value
  if (!s) return []
  const total = s.subjectDist.reduce((a, b) => a + b.count, 0) || 1
  let acc = 0
  const r = 60
  const c = 2 * Math.PI * r
  return s.subjectDist.map((d, i) => {
    const ratio = d.count / total
    const seg = { subject: d.subject, count: d.count, ratio, color: palette[i % palette.length], offset: acc * c, len: ratio * c }
    acc += ratio
    return seg
  })
})

function rangeLabel(r: 'week' | 'month' | 'term' | 'all') {
  return r === 'week' ? '本周' : r === 'month' ? '本月' : r === 'term' ? '学期' : '全部'
}
</script>

<template>
  <div v-if="!stat" class="py-16 text-center text-sm text-soft">加载数据看板中…（首次进入请稍候）</div>
  <div v-else>
    <!-- ★ 后端连接失败时给个友好提示，stat 仍然保留上次数据，不再一直转圈 -->
    <div v-if="loadError" class="mb-3 flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-700">
      <span>⚠️</span><span>{{ loadError }}；以下是上一次的数据。</span>
    </div>
    <div class="mb-4 flex items-center justify-between">
      <h2 class="text-xl font-bold text-ink">
        数据看板
        <span v-if="loading" class="ml-2 text-xs font-normal text-soft">⟳ 刷新中…</span>
      </h2>
      <div class="flex items-center gap-2">
        <div class="flex rounded-full bg-brand-soft p-1">
          <button
            v-for="r in (['week', 'month', 'term', 'all'] as const)"
            :key="r"
            class="rounded-full px-3 py-1 text-xs transition"
            :class="range === r ? 'bg-brand font-semibold text-white' : 'text-ink-2 hover:bg-white'"
            @click="range = r"
          >
            {{ rangeLabel(r) }}
          </button>
        </div>
        <button
          class="flex items-center gap-1.5 rounded-lg bg-brand px-3 py-1.5 text-sm font-semibold text-white shadow-[0_4px_10px_rgba(91,91,255,.25)] transition hover:bg-brand/90"
          @click="exportOpen = true"
          title="导出学情报表（KPI / 学科分布 / 趋势 / 知识点掌握度 / 复习建议）"
        >
          📊 导出报表
        </button>
        <button
          class="rounded-lg border border-line px-3 py-1.5 text-sm text-ink-2 transition hover:border-brand hover:bg-brand-soft disabled:opacity-50"
          :disabled="loading"
          title="重新拉取最新数据"
          @click="load"
        >↻ 刷新</button>
      </div>
    </div>

    <!-- KPI -->
    <div class="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
      <div v-for="k in kpis" :key="k.label" class="relative overflow-hidden rounded-2xl border border-line bg-white p-4 shadow-card">
        <div class="absolute right-3 top-3 h-10 w-10 rounded-full opacity-20" :style="{ background: k.color }"></div>
        <div class="text-xs text-soft">{{ k.label }}</div>
        <div class="mt-1 text-2xl font-bold text-ink">{{ k.value }} <span class="text-sm" :style="{ color: k.color }">{{ k.trend }}</span></div>
      </div>
    </div>

    <div class="grid grid-cols-1 gap-4 lg:grid-cols-3">
      <!-- 趋势 -->
      <div class="rounded-2xl border border-line bg-white p-4 shadow-card lg:col-span-2">
        <div class="mb-2 flex items-center justify-between">
          <h3 class="text-sm font-bold text-ink">错题与复习趋势（{{ rangeLabel(range) }}）</h3>
          <span class="text-[11px] text-soft">根据真实错题 / 复习时间生成</span>
        </div>
        <div v-if="chart.labels.length === 0 || (chart.labels.length > 0 && Math.max(...stat.trend.map(t => Math.max(t.added, t.reviewed))) === 0)" class="flex h-[180px] items-center justify-center text-xs text-soft">
          {{ rangeLabel(range) }} 暂无新增 / 复习数据，去录入或复习一道错题吧～
        </div>
        <svg v-else :viewBox="`0 0 ${chart.w} ${chart.h}`" class="w-full">
          <!-- 横向网格线 -->
          <line
            v-for="i in 4"
            :key="i"
            :x1="chart.padX"
            :x2="chart.w - chart.padX"
            :y1="chart.padTop + ((i - 1) * (chart.h - chart.padTop - chart.padBottom)) / 3"
            :y2="chart.padTop + ((i - 1) * (chart.h - chart.padTop - chart.padBottom)) / 3"
            stroke="#eef0f5"
            stroke-width="1"
          />
          <polyline :points="chart.added" fill="none" stroke="#5b5bff" stroke-width="2.5" />
          <polyline :points="chart.reviewed" fill="none" stroke="#19c37d" stroke-width="2.5" />

          <!-- 月初切换标记（每月第一天处绘制一条加粗的浅色竖线 + 月份标签） -->
          <template v-if="chart.monthMarkers && chart.monthMarkers.length">
            <g v-for="(m, mi) in chart.monthMarkers" :key="'m' + mi">
              <line
                :x1="chart.x(m.idx)"
                :x2="chart.x(m.idx)"
                :y1="chart.padTop"
                :y2="chart.h - chart.padBottom"
                stroke="#dfe3ec"
                stroke-width="1"
                stroke-dasharray="2 2"
              />
              <text
                :x="chart.x(m.idx)"
                :y="chart.padTop - 6"
                font-size="10"
                fill="#9aa0b4"
                text-anchor="middle"
              >{{ m.label }}</text>
            </g>
          </template>

          <!-- ★ x 轴标签：抽稀 + 旋转 -45° 解决「每月 30 个 / 学期 90 个」严重重叠 -->
          <g
            v-for="(l, i) in chart.xLabels"
            :key="'l' + i"
            :transform="`translate(${chart.x(l.idx)}, ${chart.h - chart.padBottom + 6}) rotate(${(chart.labels.length > 7) ? -40 : 0})`"
          >
            <text
              font-size="10"
              fill="#9aa0b4"
              text-anchor="end"
              class="select-none"
            >{{ l.label }}</text>
          </g>
        </svg>
        <div class="mt-2 flex gap-4 text-xs text-ink-2">
          <span><span class="mr-1 inline-block h-2 w-2 rounded-full bg-brand"></span>新增错题</span>
          <span><span class="mr-1 inline-block h-2 w-2 rounded-full bg-ok"></span>复习次数</span>
        </div>
      </div>

      <!-- 学科分布 -->
      <div class="rounded-2xl border border-line bg-white p-4 shadow-card">
        <h3 class="mb-2 text-sm font-bold text-ink">学科错题分布</h3>
        <div v-if="donut.length === 0" class="flex h-32 items-center justify-center text-xs text-soft">暂无错题，先去录入吧～</div>
        <div v-else class="flex items-center gap-3">
          <svg viewBox="0 0 160 160" class="h-32 w-32 flex-none">
            <circle cx="80" cy="80" r="60" fill="none" stroke="#eef0f5" stroke-width="18" />
            <circle
              v-for="(d, i) in donut"
              :key="i"
              cx="80" cy="80" r="60" fill="none"
              :stroke="d.color" stroke-width="18"
              :stroke-dasharray="`${d.len} ${2 * Math.PI * 60 - d.len}`"
              :stroke-dashoffset="-d.offset"
              transform="rotate(-90 80 80)"
            />
            <text x="80" y="74" text-anchor="middle" font-size="12" fill="#9aa0b4">总错题</text>
            <text x="80" y="92" text-anchor="middle" font-size="18" font-weight="700" fill="#1f2330">{{ stat.total }}</text>
          </svg>
          <ul class="min-w-0 flex-1 space-y-1 text-xs">
            <li v-for="(d, i) in donut" :key="i" class="flex items-center gap-1.5 text-ink-2">
              <span class="inline-block h-2 w-2 flex-none rounded-full" :style="{ background: d.color }"></span>
              <span class="truncate">{{ d.subject }}</span>
              <span class="ml-auto text-soft">{{ d.count }} · {{ Math.round(d.ratio * 100) }}%</span>
            </li>
          </ul>
        </div>
      </div>
    </div>

    <!-- 知识点掌握度 + 时间线 -->
    <div class="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
      <div class="rounded-2xl border border-line bg-white p-4 shadow-card">
        <h3 class="mb-3 text-sm font-bold text-ink">知识点掌握度 TOP 6（薄弱优先）</h3>
        <div v-if="stat.knowledgeMastery.length === 0" class="flex h-24 items-center justify-center text-xs text-soft">暂无知识点数据</div>
        <div v-for="k in stat.knowledgeMastery" :key="k.point" class="mb-2.5">
          <div class="mb-1 flex justify-between text-xs text-ink-2">
            <span class="truncate">{{ k.point }}</span>
            <span>{{ k.ratio }}% ({{ k.total }} 题)</span>
          </div>
          <div class="h-2 w-full overflow-hidden rounded-full bg-page">
            <div class="h-full rounded-full" :style="{ width: k.ratio + '%', background: k.ratio < 40 ? 'linear-gradient(90deg,#ff9f7f,#ff6e6e)' : k.ratio < 70 ? 'linear-gradient(90deg,#f5a623,#ffd27f)' : 'linear-gradient(90deg,#19c37d,#5fe0a8)' }"></div>
          </div>
        </div>
      </div>

      <div class="rounded-2xl border border-line bg-white p-4 shadow-card">
        <h3 class="mb-3 text-sm font-bold text-ink">最近复习</h3>
        <ul v-if="stat.timeline.length" class="space-y-2.5">
          <li v-for="(t, i) in stat.timeline" :key="i" class="flex items-center gap-2 text-sm">
            <span class="h-2.5 w-2.5 flex-none rounded-full" :style="{ background: t.status === 'ok' ? '#19c37d' : t.status === 'doing' ? '#5b5bff' : '#ff6e6e' }"></span>
            <span class="text-ink-2">{{ t.title }}</span>
            <span v-if="t.subject" class="rounded bg-brand-soft px-1.5 py-0.5 text-[10px] text-brand">{{ t.subject }}</span>
            <span class="ml-auto text-xs text-soft">{{ t.time }}</span>
          </li>
        </ul>
        <p v-else class="py-6 text-center text-xs text-soft">还没有复习记录，点「▶ 开始复习」开始今日 SM-2 复习</p>
        <div class="mt-4 rounded-xl bg-brand-soft p-3">
          <h4 class="mb-1 text-sm font-bold text-brand">学情建议</h4>
          <ul class="space-y-1 text-xs text-ink-2">
            <li v-for="(a, i) in stat.advice" :key="i">· {{ a }}</li>
          </ul>
          <button class="mt-2 w-full rounded-lg bg-brand py-1.5 text-sm font-semibold text-white" @click="goReview">📅 生成今日复习计划</button>
        </div>
      </div>
    </div>

    <ReportExportModal :open="exportOpen" :initial-range="range" @close="exportOpen = false" />
  </div>
</template>
