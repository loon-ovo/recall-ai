import axios from 'axios'
import type {
  Note,
  NoteFilter,
  Category,
  RecognizeResult,
  ReviewPlan,
  DashboardStat,
  ChatMessage,
  GradeResult,
} from '@/types'

const api = axios.create({
  baseURL: '/api',
  timeout: 30000,
})

/* ---------- snake_case ⇄ camelCase 转换，抹平前后端字段差异 ---------- */
const toSnake = (s: string) => s.replace(/[A-Z]/g, (m) => '_' + m.toLowerCase())
const toCamel = (s: string) => s.replace(/_([a-z])/g, (_, c) => c.toUpperCase())

function snakeify(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(snakeify)
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[toSnake(k)] = snakeify(v)
    }
    return out
  }
  return value
}

function camelize(value: unknown): unknown {
  // 跳过二进制/不可遍历的特殊对象：Blob / ArrayBuffer / FormData / File / Date / 原始类型
  if (
    value === null ||
    value === undefined ||
    typeof value !== 'object' ||
    value instanceof Blob ||
    value instanceof ArrayBuffer ||
    value instanceof FormData ||
    value instanceof File ||
    value instanceof Date ||
    value instanceof RegExp
  ) {
    return value
  }
  if (Array.isArray(value)) return value.map(camelize)
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    let key = toCamel(k)
if (key === 'master' && (v === 0 || v === 1 || v === '0' || v === '1')) {
        out[key] = String(v) as '0' | '1'
      } else if (key === 'fav' && (v === 0 || v === 1 || v === '0' || v === '1')) {
        out[key] = String(v) as '0' | '1'
      } else {
        out[key] = camelize(v)
      }
  }
  return out
}

api.interceptors.request.use((cfg) => {
  if (cfg.data instanceof FormData) return cfg // 文件上传不做字段转换
  if (cfg.data && typeof cfg.data === 'object') cfg.data = snakeify(cfg.data)
  if (cfg.params && typeof cfg.params === 'object')
    cfg.params = snakeify(cfg.params)
  return cfg
})

api.interceptors.response.use((res) => {
  res.data = camelize(res.data)
  return res
})

export interface CreateNotePayload {
  question: string
  source: string
  subject: string
  knowledgePoint: string
  errorReason: string
  analysis?: string
  options?: string[]
  categoryId?: number | null
}

export const notesApi = {
  list: (filter?: NoteFilter) =>
    api.get<Note[]>('/notes', { params: filter }).then((r) => r.data),
  get: (id: number) => api.get<Note>(`/notes/${id}`).then((r) => r.data),
  create: (payload: CreateNotePayload) =>
    api.post<Note>('/notes', payload).then((r) => r.data),
  update: (id: number, payload: Partial<CreateNotePayload>) =>
    api.put<Note>(`/notes/${id}`, payload).then((r) => r.data),
  remove: (id: number) => api.delete(`/notes/${id}`).then((r) => r.data),
  /** 一键清空所有未分类（subject 为空）的错题 */
  clearUncategorized: () =>
    api.delete<{ ok: boolean; deletedNotes: number }>('/notes').then((r) => r.data),
  setMaster: (id: number, master: '0' | '1') =>
    api.patch<Note>(`/notes/${id}/master`, { master }).then((r) => r.data),
  setFav: (id: number, fav: '0' | '1') =>
    api.patch<Note>(`/notes/${id}/fav`, { fav }).then((r) => r.data),
  recognize: (payload: { text?: string; method?: string }) =>
    api.post<RecognizeResult>('/recognize', payload).then((r) => r.data),
  recognizeOcr: (file: File) => {
    const fd = new FormData()
    fd.append('file', file)
    return api
      .post<RecognizeResult & { text: string }>('/recognize/ocr', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      })
      .then((r) => r.data)
  },
  variant: (id: number) =>
    api.post<{ question: string }>(`/notes/${id}/variant`).then((r) => r.data),
  grade: (id: number, userAnswer: string) =>
    api
      .post<GradeResult>(`/notes/${id}/grade`, { userAnswer })
      .then((r) => r.data),
  /**
   * 生成 / 重新生成 AI 解析，写回 note.analysis。
   * - 用户保存错题后 NoteCard 展开「AI 解析」面板就能看到完整讲解；
   * - 老笔记 analysis 为空时点「🤖 生成 AI 解析」按钮也会调这个。
   */
  analyze: (id: number) =>
    api.post<Note>(`/notes/${id}/analyze`).then((r) => r.data),
}

export const categoriesApi = {
  list: () => api.get<Category[]>('/categories').then((r) => r.data),
  create: (name: string, kind: 'subject' | 'custom' = 'custom') =>
    api.post<Category>('/categories', { name, kind }).then((r) => r.data),
  rename: (id: number, name: string, kind?: 'subject' | 'custom') =>
    api.patch<Category>(`/categories/${id}`, { name, kind }).then((r) => r.data),
  remove: (id: number) =>
    api
      .delete<{ ok: boolean; kind: string; deletedNotes: number }>(
        `/categories/${id}`,
      )
      .then((r) => r.data),
}

export const chatApi = {
  /**
   * 发送 AI 对话。
   * - `image` 传入 base64 dataURL 时，后端会用多模态模型直接看图（不依赖 OCR）；
   *   旧模型不支持 vision 时自动降级为「OCR 文本」回退。
   * - `context` 是从「错题上下文」芯片带入的题目列表，可选。
   */
  send: (payload: { message: string; context?: string[]; image?: string }) =>
    api
      .post<{ reply: string }>('/chat', payload, { timeout: 90_000 })
      .then((r) => r.data),
}

export const planApi = {
  generate: (type: 'daily' | 'weekly' | 'exam') =>
    api.get<ReviewPlan>('/plan', { params: { type } }).then((r) => r.data),
  submitReview: (noteId: number, quality: number) =>
    api
      .post<Note>(`/plan/note/${noteId}/review`, { quality })
      .then((r) => r.data),
}

export const dashboardApi = {
  stats: (params?: { range?: 'week' | 'month' | 'term' | 'all' }) =>
    api.get<DashboardStat>('/dashboard', { params }).then((r) => r.data),
}

export const exportApi = {
  pdf: (ids?: number[]) =>
    api
      .post('/export/pdf', { ids }, { responseType: 'blob' })
      .then((r) => r.data),
  markdown: (ids?: number[]) =>
    api.post('/export/markdown', { ids }, { responseType: 'blob' }).then((r) => r.data),
  /**
   * 学情报表导出（仅 Dashboard / 看板的「导出报表」按钮使用，
   * 与错题本 PDF 是两份**不同**内容：包含 KPI、学科分布、趋势、知识点掌握度、复习建议）
   */
  reportPdf: (range: 'week' | 'month' | 'term' | 'all' = 'week') =>
    api
      .get('/export/report/pdf', {
        params: { range },
        responseType: 'blob',
      })
      .then((r) => r.data),
  reportMarkdown: (range: 'week' | 'month' | 'term' | 'all' = 'week') =>
    api
      .get('/export/report/markdown', {
        params: { range },
        responseType: 'blob',
      })
      .then((r) => r.data),
}

export interface AiProviderCfg {
  apiKey?: string
  baseUrl?: string
  model?: string
  apiKeyMasked?: string  // 后端返回的脱敏 key
}
export interface AiSettings {
  deepseek: AiProviderCfg
  silicon: AiProviderCfg
  embed: AiProviderCfg
}

export const settingsApi = {
  get: () => api.get<AiSettings>('/settings/ai').then((r) => r.data),
  update: (payload: Partial<AiSettings>) =>
    api.put<AiSettings>('/settings/ai', payload).then((r) => r.data),
  test: (provider: 'deepseek' | 'silicon' | 'embed') =>
    api
      .post<{ ok: boolean; message: string; model: string }>(`/settings/ai/test/${provider}`)
      .then((r) => r.data),
}

export type { ChatMessage }
