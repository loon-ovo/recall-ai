import { defineStore } from 'pinia'
import { ref } from 'vue'

export interface ToastItem {
  id: number
  msg: string
}

export interface ContextMenuItem {
  label: string
  danger?: boolean
  action: () => void
}

interface ContextMenuState {
  x: number
  y: number
  items: ContextMenuItem[]
}

export const useUiStore = defineStore('ui', () => {
  const settingsOpen = ref(false)
  const toasts = ref<ToastItem[]>([])
  const ctx = ref<ContextMenuState | null>(null)
  // 全局录入弹窗（任何视图都能唤起）
  const entryOpen = ref(false)
  const entryStart = ref<string | null>(null)
  // 每次 open 都自增，作为 EntryModal 的 :key，强制每次重新挂载以彻底清空旧状态
  const entryKey = ref(0)
  // ★ 预选学科/分类：用户在侧栏 hover 某分类点 "+" 时会把该分类名带过来，
  //   EntryModal 打开后 result.subject 直接预填好，保存即归位。
  //   '' 表示不预填（按"未分类"开始）。
  const entrySubject = ref<string>('')
  // 全局复习弹窗（任何视图都能唤起，/review 页也共用它）
  const reviewOpen = ref(false)
  // 个人账户弹窗
  const accountOpen = ref(false)
  // 登录状态（默认登录态开启，首次刷新读 localStorage）
  const loggedIn = ref(localStorage.getItem('recall.loggedIn') !== '0')
  // 登录弹窗（未登录态下点击右上角头像会弹出）
  const loginModalOpen = ref(false)
  let toastSeq = 0

  function toast(msg: string) {
    const id = ++toastSeq
    toasts.value.push({ id, msg })
    setTimeout(() => {
      toasts.value = toasts.value.filter((t) => t.id !== id)
    }, 1900)
  }

  function toggleSettings() {
    settingsOpen.value = !settingsOpen.value
  }
  function closeSettings() {
    settingsOpen.value = false
  }

  function openAccount() {
    accountOpen.value = true
  }
  function closeAccount() {
    accountOpen.value = false
  }

  function openReview() {
    reviewOpen.value = true
  }
  function closeReview() {
    reviewOpen.value = false
  }

  function setLoggedIn(v: boolean) {
    loggedIn.value = v
    try {
      if (v) localStorage.removeItem('recall.loggedIn')
      else localStorage.setItem('recall.loggedIn', '0')
    } catch {
      /* ignore */
    }
  }
  function openLoginModal() {
    loginModalOpen.value = true
  }
  function closeLoginModal() {
    loginModalOpen.value = false
  }

  function openContextMenu(x: number, y: number, items: ContextMenuItem[]) {
    ctx.value = { x, y, items }
  }
  function closeContextMenu() {
    ctx.value = null
  }

  function openEntry(startMethod?: string, subject?: string) {
    // 完全重置：清掉 entryStart，避免上次的截图标志还在
    entryStart.value = startMethod ?? null
    entrySubject.value = subject ?? ''
    entryOpen.value = true
    entryKey.value++  // 触发 EntryModal 重新挂载 → 内部 ref 全部回到初值
  }
  /**
   * "在某分类里录入错题"便捷入口：调用后 EntryModal 会预填该分类名为学科。
   * 点侧栏的任意分类项右侧的悬浮 "+" 就会调它。
   */
  function openEntryInSubject(name: string) {
    openEntry(undefined, name)
  }
  function closeEntry() {
    entryOpen.value = false
    // entryStart / entrySubject 都留作下一次复用，不强制清空
  }

  return {
    settingsOpen,
    toasts,
    toast,
    ctx,
    toggleSettings,
    closeSettings,
    openContextMenu,
    closeContextMenu,
    entryOpen,
    entryStart,
    entryKey,
    entrySubject,
    openEntry,
    openEntryInSubject,
    closeEntry,
    reviewOpen,
    openReview,
    closeReview,
    accountOpen,
    openAccount,
    closeAccount,
    loggedIn,
    setLoggedIn,
    loginModalOpen,
    openLoginModal,
    closeLoginModal,
  }
})
