export type MasterStatus = '0' | '1' // 0 = 未掌握, 1 = 已掌握

// 来源类型和数据库 seed 一致
export type NoteSource =
  | '拍照录入'
  | '截图录入'
  | '手动录入'
  | '对话录入'

export interface Category {
  id: number
  name: string
  /** 'subject' = 学科（数学/物理/…），删除时会级联清理该学科错题
   *  'custom'  = 普通自定义分类，删除时只移走分类，错题保留 */
  kind: 'subject' | 'custom'
  count: number
  locked?: boolean
}

export interface Note {
  id: number
  question: string
  source: string
  subject: string
  knowledgePoint: string
  errorReason: string
  analysis: string
  options: string[]
  master: MasterStatus
  fav: MasterStatus  // 0 未收藏 / 1 已收藏，独立于 master
  reviewCount: number
  lastReviewAt?: string | null
  nextReviewDays?: number
  createdAt: string
  embedding?: number[]
}

export interface NoteFilter {
  subject?: string
  keyword?: string
  master?: 'all' | '0' | '1'
  /** 录入来源 */
  source?: string
  /** 1: 只看本周新增 */
  week?: '0' | '1'
  /** 1: 只看已掌握 / 收藏 */
  fav?: '0' | '1'
}

export interface RecognizeResult {
  subject: string
  knowledgePoint: string
  errorReason: string
  options?: string[]
}

export interface ChatMessage {
  id: string
  role: 'user' | 'ai'
  content: string
}

export interface ReviewPlanItem {
  noteId: number
  title: string
  reason: string
  subject: string
  interval: number
}

export interface ReviewPlan {
  type: 'daily' | 'weekly' | 'exam'
  note?: string
  items: ReviewPlanItem[]
}

export interface DashboardStat {
  total: number
  reviewedToday: number
  reviewGoal: number
  unmastered: number
  accuracy: number
  range?: 'week' | 'month' | 'term' | 'all'
  trend: { label: string; added: number; reviewed: number }[]
  subjectDist: { subject: string; count: number; ratio: number }[]
  knowledgeMastery: { point: string; ratio: number; total?: number }[]
  timeline: { time: string; title: string; subject?: string; status: 'ok' | 'doing' | 'bad' }[]
  advice: string[]
}

export interface GradeResult {
  status: 'correct' | 'partial' | 'wrong' | 'empty'
  score: number
  scoreMax: number
  feedback: string
  suggestions: string[]
  keyPoints: string[]
  reference: string
  noteId: number
}
