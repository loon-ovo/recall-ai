<script setup lang="ts">
import { onMounted, computed, ref } from 'vue'
import { useNotesStore } from '@/stores/notes'
import { useUiStore } from '@/stores/ui'
import CategorySidebar from '@/components/CategorySidebar.vue'
import NoteCard from '@/components/NoteCard.vue'
import ReviewModal from '@/components/modals/ReviewModal.vue'
import ExportModal from '@/components/modals/ExportModal.vue'

const store = useNotesStore()
const ui = useUiStore()

const exportOpen = ref(false)

onMounted(() => store.refresh())

// 学科筛选选项：所有学科分类 + 全部 + 未分类
const subjectOptions = computed(() => {
  const list = [
    { label: '全部', value: 'all' },
    { label: '未分类', value: '__none__' },
    ...store.categories
      .filter((c) => c.kind === 'subject')
      .map((c) => ({ label: c.name, value: c.name })),
  ]
  return list
})

// ★ groups 必须用 computed：之前是普通 const 数组，setup() 时 categories
//   还是空（onMounted 才异步 load），subjectOptions.value 被拍成快照，
//   之后 categories 再加载也来不及。所以"学科"那行永远只有 全部/未分类。
const groups = computed(() => [
  {
    key: 'master' as const,
    label: '掌握度',
    options: [
      { label: '全部', value: 'all' },
      { label: '未掌握', value: '0' },
      { label: '已掌握', value: '1' },
    ],
  },
  {
    key: 'subject' as const,
    label: '学科',
    options: subjectOptions.value,
  },
  {
    key: 'source' as const,
    label: '来源',
    options: [
      { label: '全部', value: 'all' },
      { label: '拍照录入', value: '拍照录入' },
      { label: '截图录入', value: '截图录入' },
      { label: '手动录入', value: '手动录入' },
      { label: '对话录入', value: '对话录入' },
    ],
  },
])

const currentMaster = computed(() => store.masterFilter)
const currentSubject = computed(() => store.subjectFilter)
const currentSource = computed(() => store.sourceFilter)
const weekOn = computed(() => store.weekFilter === '1')
const favOn = computed(() => store.favFilter === '1')

const isDefault = computed(
  () =>
    currentMaster.value === 'all' &&
    currentSubject.value === 'all' &&
    currentSource.value === 'all' &&
    !weekOn.value &&
    !favOn.value,
)

function resetFilter() {
  store.resetFilter()
}
function setMaster(v: 'all' | '0' | '1') {
  store.setMasterFilter(v)
}
function setSubject(v: 'all' | string) {
  store.setSubjectFilter(v)
}
function setSource(v: 'all' | string) {
  store.setSourceFilter(v)
}
function openEntryAll() {
  ui.openEntry()
}
</script>

<template>
  <div class="flex gap-5">
    <CategorySidebar />

    <section class="min-w-0 flex-1">
      <h2 class="mb-4 text-xl font-bold text-ink">我的错题集</h2>

      <div class="mb-3 flex flex-wrap items-center gap-2.5 rounded-xl border border-line bg-white p-3 shadow-card-2">
        <button class="rounded-lg border border-line px-3 py-1.5 text-sm text-ink-2 hover:bg-brand-soft" @click="exportOpen = true">⬇ 导出</button>
        <button class="rounded-lg bg-brand px-3 py-1.5 text-sm font-semibold text-white shadow-[0_4px_10px_rgba(91,91,255,.25)]" @click="openEntryAll">＋ 录入错题</button>
        <button class="rounded-lg border border-line px-3 py-1.5 text-sm text-ink-2 hover:bg-brand-soft" @click="ui.openReview()">▶ 开始复习</button>
        <input
          :value="store.keyword"
          placeholder="🔍 搜索题目、知识点、标签…"
          class="min-w-[200px] flex-1 rounded-lg border border-line px-3 py-1.5 text-sm outline-none focus:border-brand"
          @input="store.setKeyword(($event.target as HTMLInputElement).value)"
        />
      </div>

      <!-- 多维筛选区 -->
      <div class="mb-3 space-y-2 rounded-xl border border-line bg-white p-3">
        <div class="flex flex-wrap items-center gap-2">
          <span class="w-14 text-xs text-soft">掌握度</span>
          <button
            v-for="o in groups[0].options"
            :key="o.value"
            class="rounded-full border px-3 py-1 text-xs transition"
            :class="
              currentMaster === o.value
                ? 'border-brand bg-brand text-white shadow-[0_2px_6px_rgba(91,91,255,.3)]'
                : 'border-line text-ink-2 hover:bg-brand-soft'
            "
            @click="setMaster(o.value as 'all' | '0' | '1')"
          >
            {{ o.label }}
          </button>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <span class="w-14 text-xs text-soft">学科</span>
          <button
            v-for="o in groups[1].options"
            :key="o.value"
            class="rounded-full border px-3 py-1 text-xs transition"
            :class="
              currentSubject === o.value
                ? 'border-brand bg-brand text-white shadow-[0_2px_6px_rgba(91,91,255,.3)]'
                : 'border-line text-ink-2 hover:bg-brand-soft'
            "
            :title="o.value === '__none__' ? '还没被分类的错题' : (o.label || '')"
            @click="setSubject(o.value)"
          >
            {{ o.label }}
          </button>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <span class="w-14 text-xs text-soft">来源</span>
          <button
            v-for="o in groups[2].options"
            :key="o.value"
            class="rounded-full border px-3 py-1 text-xs transition"
            :class="
              currentSource === o.value
                ? 'border-brand bg-brand text-white shadow-[0_2px_6px_rgba(91,91,255,.3)]'
                : 'border-line text-ink-2 hover:bg-brand-soft'
            "
            @click="setSource(o.value)"
          >
            {{ o.label }}
          </button>
        </div>

        <div class="flex flex-wrap items-center gap-2 pt-1">
          <span class="w-14 text-xs text-soft">快速</span>
          <button
            class="rounded-full border px-3 py-1 text-xs transition"
            :class="
              weekOn
                ? 'border-brand bg-brand text-white shadow-[0_2px_6px_rgba(91,91,255,.3)]'
                : 'border-line text-ink-2 hover:bg-brand-soft'
            "
            @click="store.toggleWeek()"
          >
            📅 本周新增
          </button>
          <button
            class="rounded-full border px-3 py-1 text-xs transition"
            :class="
              favOn
                ? 'border-brand bg-brand text-white shadow-[0_2px_6px_rgba(91,91,255,.3)]'
                : 'border-line text-ink-2 hover:bg-brand-soft'
            "
            @click="store.toggleFav()"
          >
            ⭐ 收藏
          </button>
          <button
            v-if="!isDefault"
            class="rounded-full border border-rose-200 bg-rose-50 px-3 py-1 text-xs text-rose-500 transition hover:bg-rose-100"
            @click="resetFilter"
          >
            ✕ 清空筛选
          </button>

          <span class="ml-auto text-xs text-soft">
            共 <span class="font-semibold text-ink">{{ store.notes.length }}</span> 道错题
          </span>
        </div>
      </div>

      <div v-if="store.loading" class="py-10 text-center text-sm text-soft">加载中…</div>
      <div v-else-if="store.notes.length === 0" class="py-10 text-center text-sm text-soft">
        <template v-if="!isDefault">
          没有匹配的错题。试试清空筛选或换个关键词？
        </template>
        <template v-else>
          该分类下暂无错题，点击「＋ 录入错题」开始吧。
        </template>
      </div>
      <div v-else class="grid grid-cols-1 gap-3 xl:grid-cols-2">
        <NoteCard v-for="n in store.notes" :key="n.id" :note="n" @removed="store.loadNotes()" />
      </div>

      <div class="py-4 text-center text-sm text-soft">↓ 加载更多错题卡片</div>
    </section>

    <ReviewModal :open="ui.reviewOpen" @close="ui.closeReview()" />
    <ExportModal :open="exportOpen" @close="exportOpen = false" />
  </div>
</template>
