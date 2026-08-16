import { defineStore } from 'pinia'
import { ref } from 'vue'
import { notesApi, categoriesApi } from '@/services/api'
import type { Note, Category } from '@/types'

export const useNotesStore = defineStore('notes', () => {
  const notes = ref<Note[]>([])
  /** 全部错题总数（忽略筛选） */
  const totalCount = ref(0)
  /** 学科为空的错题数（侧栏"未分类"） */
  const uncategorizedCount = ref(0)
  const categories = ref<Category[]>([])
  const activeSubject = ref<string>('all') // 'all' or subject name
  /** 筛选栏的学科维度：'all' 或学科名 或 '__none__'（未分类） */
  const subjectFilter = ref<'all' | string>('all')
  const keyword = ref('')
  const masterFilter = ref<'all' | '0' | '1'>('all')
  /** 'all' | '拍照录入' | '截图录入' | '手动录入' | '对话录入' */
  const sourceFilter = ref<'all' | string>('all')
  /** '0' 关闭；'1' 只看本周新增 */
  const weekFilter = ref<'0' | '1'>('0')
  /** '0' 关闭；'1' 只看已掌握（收藏） */
  const favFilter = ref<'0' | '1'>('0')
  const loading = ref(false)
  /**
   * 任何会改变数据的操作（新增 / 复习打分 / 编辑 / 删除 / 刷新分类）都 +1。
   * DashboardView 等"需要实时反映数据变化的视图"通过 watch(revision) 立即重拉 stats。
   * —— 取代之前只能依赖 20s 轮询的延迟。
   */
  const revision = ref(0)
  function bumpRevision() { revision.value++ }

  async function loadCategories() {
    try {
      categories.value = await categoriesApi.list()
      bumpRevision()
    } catch {
      categories.value = []
    }
  }

  async function loadNotes() {
    loading.value = true
    try {
      // 学科筛选优先级：侧栏 activeSubject 选中非 all 时用 activeSubject；
      // 否则走筛选栏 subjectFilter；后者支持 '__none__'（未分类）和具体学科
      let subj: string | undefined
      if (activeSubject.value !== 'all') {
        subj = activeSubject.value
      } else if (subjectFilter.value !== 'all') {
        subj = subjectFilter.value
      }
      const list = await notesApi.list({
        subject: subj === '__none__' ? '' : subj,
        keyword: keyword.value || undefined,
        master: masterFilter.value,
        source: sourceFilter.value === 'all' ? undefined : sourceFilter.value,
        week: weekFilter.value,
        fav: favFilter.value,
      })
      // '__none__' 在客户端再过滤一次（后端 subject='' 不等于"完全无 subject"）
      const result = subj === '__none__'
        ? list.filter((n) => !n.subject)
        : list
      notes.value = result
      // 每次拉取都顺手刷新"真实总数"，去掉任何筛选影响
      const all = await notesApi.list({})
      totalCount.value = all.length
      // 未分类计数：subject 为空字符串 / null / undefined 都算
      uncategorizedCount.value = all.filter((n) => !n.subject).length
      // ★ 数据变了 → revision +1，DashboardView 监听它会立即重拉 stats
      bumpRevision()
    } catch {
      notes.value = []
    } finally {
      loading.value = false
    }
  }

  function setSubject(subject: string) {
    activeSubject.value = subject
    // 切换侧栏分类时同步清掉筛选栏的学科维度，避免双重叠加
    subjectFilter.value = 'all'
    loadNotes()
  }

  function setSubjectFilter(v: 'all' | string) {
    subjectFilter.value = v
    loadNotes()
  }

  function setKeyword(kw: string) {
    keyword.value = kw
    loadNotes()
  }

  function setMasterFilter(mf: 'all' | '0' | '1') {
    masterFilter.value = mf
    // 收藏与掌握度是独立维度，互不影响
    loadNotes()
  }

  function setSourceFilter(src: 'all' | string) {
    sourceFilter.value = src
    loadNotes()
  }

  function toggleWeek() {
    weekFilter.value = weekFilter.value === '1' ? '0' : '1'
    loadNotes()
  }

  function toggleFav() {
    // 收藏 vs 掌握度 是两个独立维度：可收藏未掌握题，也可掌握不收藏
    favFilter.value = favFilter.value === '1' ? '0' : '1'
    loadNotes()
  }

  function resetFilter() {
    sourceFilter.value = 'all'
    weekFilter.value = '0'
    favFilter.value = '0'
    masterFilter.value = 'all'
    subjectFilter.value = 'all'
    loadNotes()
  }

  async function refresh() {
    await Promise.all([loadCategories(), loadNotes()])
  }

  return {
    notes,
    totalCount,
    uncategorizedCount,
    categories,
    activeSubject,
    subjectFilter,
    keyword,
    masterFilter,
    sourceFilter,
    weekFilter,
    favFilter,
    loading,
    revision,
    bumpRevision,
    loadCategories,
    loadNotes,
    setSubject,
    setSubjectFilter,
    setKeyword,
    setMasterFilter,
    setSourceFilter,
    toggleWeek,
    toggleFav,
    resetFilter,
    refresh,
  }
})
