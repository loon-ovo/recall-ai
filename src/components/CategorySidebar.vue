<script setup lang="ts">
import { ref } from 'vue'
import { useNotesStore } from '@/stores/notes'
import { useUiStore } from '@/stores/ui'
import { categoriesApi, notesApi } from '@/services/api'
import type { Category } from '@/types'
import InputModal from './modals/InputModal.vue'

const store = useNotesStore()
const ui = useUiStore()

const emoji: Record<string, string> = {
  全部错题: '📚',
  数学: '📘',
  物理: '📗',
  英语: '📙',
  语文: '📕',
  化学: '🧪',
  生物: '🧬',
  历史: '🏛️',
  地理: '🌍',
  政治: '⚖️',
}

function icon(name: string) {
  return emoji[name] || '📂'
}

// 给学科一个显眼的小标记，方便区分（学科是橙色，普通分类是浅灰）
function kindBadgeClass(kind: string) {
  return kind === 'subject'
    ? 'bg-orange-100 text-orange-600 ring-1 ring-orange-200'
    : 'bg-slate-100 text-slate-400 ring-1 ring-slate-200'
}
function kindLabel(kind: string) {
  return kind === 'subject' ? '学科' : '分组'
}

function onContextMenu(e: MouseEvent, cat: Category) {
  e.preventDefault()
  ui.openContextMenu(e.clientX, e.clientY, [
    { label: '✏️ 重命名分类', action: () => openRename(cat) },
    { label: '🗑 删除分类', danger: true, action: () => openRemove(cat) },
  ])
}

// 重命名分类
const renameTarget = ref<Category | null>(null)
const renameOpen = ref(false)
function openRename(cat: Category) {
  renameTarget.value = cat
  renameOpen.value = true
}
async function doRename(name: string) {
  const target = renameTarget.value
  if (!target) return
  await categoriesApi.rename(target.id, name)
  await store.loadCategories()
  renameOpen.value = false
  renameTarget.value = null
  ui.toast('已重命名为：' + name)
}

// 删除分类 —— 简单的取消/确认弹窗
const removeTarget = ref<Category | null>(null)
const removeOpen = ref(false)
function openRemove(cat: Category) {
  removeTarget.value = cat
  removeOpen.value = true
}
function cancelRemove() {
  removeOpen.value = false
  removeTarget.value = null
}
async function confirmRemove() {
  const target = removeTarget.value
  if (!target) return
  try {
    const resp = await categoriesApi.remove(target.id)
    if (store.activeSubject === target.name) store.setSubject('all')
    await store.loadCategories()
    await store.refresh()  // 让错题数 / 看板都跟上
    if (target.kind === 'subject' && resp.deletedNotes > 0) {
      ui.toast(
        '已删除学科 ' +
          target.name +
          '，同时清理掉 ' +
          resp.deletedNotes +
          ' 道错题',
      )
    } else if (target.kind === 'subject') {
      ui.toast('已删除学科：' + target.name)
    } else {
      ui.toast('已删除分类：' + target.name)
    }
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : '删除失败'
    ui.toast('删除失败：' + msg)
  } finally {
    removeOpen.value = false
    removeTarget.value = null
  }
}

// 清空所有"未分类"错题 —— 「未分类」是虚拟项没有 ID，所以走专门接口
const clearUncatOpen = ref(false)
async function confirmClearUncategorized() {
  try {
    const r = await notesApi.clearUncategorized()
    ui.toast('已清理 ' + r.deletedNotes + ' 道未分类错题 🧹')
    await store.refresh()
  } catch (e: any) {
    ui.toast('清理失败：' + (e?.response?.data?.detail || e?.message || e))
  } finally {
    clearUncatOpen.value = false
  }
}

// 新建分类（统一走「学科」kind：带橙色 [学科] 标签，可用于错题录入、筛选、级联清理）
const addOpen = ref(false)
const addKind = ref<'custom' | 'subject'>('subject')
function openAdd() {
  // ★ 按用户反馈：只保留一个按钮，统一叫「＋ 新建分类」，行为是建「学科」类
  addKind.value = 'subject'
  addOpen.value = true
}
async function doAdd(name: string) {
  // 重复检查
  const dup = store.categories.find((c) => c.name === name)
  if (dup) {
    ui.toast('分类已存在')
    return
  }
  try {
    await categoriesApi.create(name, addKind.value)
    await store.loadCategories()
    addOpen.value = false
    ui.toast('已新建分类：' + name)
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : '新建失败'
    ui.toast(msg.includes('分类已存在') ? '分类已存在' : '新建失败')
  }
}
</script>

<template>
  <aside class="w-[240px] flex-none border-r border-line bg-white px-3 py-4">
    <p class="mb-2 px-2 text-xs font-semibold tracking-wide text-soft">错题分类</p>

    <!-- 全部错题（锁定，不可删） -->
    <button
      class="group flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm transition"
      :class="
        store.activeSubject === 'all'
          ? 'bg-brand font-semibold text-white shadow-[0_4px_10px_rgba(91,91,255,.25)]'
          : 'text-ink-2 hover:bg-brand-soft'
      "
      @click="store.setSubject('all')"
    >
      <span>{{ icon('全部错题') }}</span>
      <span>全部错题</span>
      <span class="ml-auto text-xs opacity-80">{{ store.totalCount }}</span>
    </button>

    <!-- 未分类：subject 为空的错题汇总（独立于"全部错题"） -->
    <button
      v-if="store.uncategorizedCount > 0"
      class="group flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm transition"
      :class="
        store.activeSubject === '__none__'
          ? 'bg-brand font-semibold text-white shadow-[0_4px_10px_rgba(91,91,255,.25)]'
          : 'text-ink-2 hover:bg-brand-soft'
      "
      @click="store.setSubject('__none__')"
    >
      <span>❓</span>
      <span class="truncate">未分类</span>
      <span
        class="rounded px-1.5 py-0.5 text-[10px] font-medium leading-none ring-1 ring-inset"
        :class="
          store.activeSubject === '__none__'
            ? 'bg-white/20 text-white ring-white/30'
            : 'bg-slate-100 text-slate-400 ring-slate-200'
        "
      >临时</span>
      <span
        class="ml-auto text-xs"
        :class="store.activeSubject === '__none__' ? 'opacity-90' : 'opacity-80'"
        >{{ store.uncategorizedCount }}</span
      >
      <!-- 清空所有未分类错题的小按钮（始终可见，不用 hover） -->
      <span
        class="ml-1 flex h-[20px] w-[20px] flex-none cursor-pointer items-center justify-center rounded-md border border-rose-200 bg-rose-50 text-[11px] leading-none text-rose-500 transition hover:bg-rose-500 hover:text-white"
        title="清空所有未分类的错题"
        @click.stop="clearUncatOpen = true"
      >🗑</span>
    </button>

    <!-- 用户/默认分类 -->
    <div
      v-for="cat in store.categories"
      :key="cat.id"
      class="group relative"
    >
      <button
        class="relative flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm transition"
        :class="
          store.activeSubject === cat.name
            ? 'bg-brand font-semibold text-white shadow-[0_4px_10px_rgba(91,91,255,.25)]'
            : 'text-ink-2 hover:bg-brand-soft'
        "
        @click="store.setSubject(cat.name)"
        @contextmenu="onContextMenu($event, cat)"
      >
        <span>{{ icon(cat.name) }}</span>
        <span class="truncate">{{ cat.name }}</span>
        <span
          v-if="cat.kind === 'subject'"
          class="rounded px-1.5 py-0.5 text-[10px] font-medium leading-none ring-1 ring-inset"
          :class="
            store.activeSubject === cat.name
              ? 'bg-white/20 text-white ring-white/30'
              : 'bg-orange-100 text-orange-600 ring-orange-200'
          "
          title="学科 —— 删除时会一并清除该学科的所有错题"
          >学科</span
        >
        <span
          class="ml-auto text-xs"
          :class="store.activeSubject === cat.name ? 'opacity-90' : 'opacity-80'"
          >{{ cat.count }}</span
        >
        <span
          class="absolute right-7 top-1/2 hidden h-[18px] w-[18px] -translate-y-1/2 items-center justify-center rounded-full bg-black/35 text-xs leading-none text-white group-hover:flex"
          :class="store.activeSubject === cat.name ? 'mr-[44px]' : ''"
          title="重命名分类"
          @click.stop="openRename(cat)"
        >
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
            <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
          </svg>
        </span>
        <span
          class="absolute right-1.5 top-1/2 hidden h-[18px] w-[18px] -translate-y-1/2 items-center justify-center rounded-full bg-black/35 text-xs leading-none text-white group-hover:flex"
          :class="store.activeSubject === cat.name ? 'mr-[22px]' : ''"
          title="删除分类"
          @click.stop="openRemove(cat)"
          >✕</span
        >
      </button>
      <!-- ★ 悬浮态右上角「＋」按钮：直接在「本分类」下录入错题 -->
      <button
        type="button"
        class="absolute right-1.5 top-1.5 hidden h-5 w-5 items-center justify-center rounded-md bg-brand text-xs font-bold leading-none text-white shadow transition hover:bg-brand/90 group-hover:flex"
        :title="`直接在本分类「${cat.name}」里录入错题`"
        @click.stop="ui.openEntryInSubject(cat.name)"
      >＋</button>
    </div>

    <div class="mt-2.5 flex w-full">
      <button
        class="flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-line py-2 text-[13px] text-soft transition hover:border-brand hover:text-brand hover:bg-brand-soft"
        @click="openAdd"
      >
        ＋ 新建分类
      </button>
    </div>

    <InputModal
      :open="addOpen"
      title="新建分类"
      placeholder="例如：化学、生物、错题本-A…"
      initial-value=""
      confirm-text="新建"
      hint="新建的分类会作为「学科」出现在筛选栏和录入弹窗中；删除该分类时会一并清除该分类下的所有错题。"
      @close="addOpen = false"
      @submit="doAdd"
    />

    <InputModal
      :open="renameOpen"
      title="重命名分类"
      placeholder="新的分类名"
      :initial-value="renameTarget?.name"
      confirm-text="保存"
      @close="renameOpen = false"
      @submit="doRename"
    />

    <!-- 清空未分类的二次确认 -->
    <Teleport to="body">
      <div
        v-if="clearUncatOpen"
        class="fixed inset-0 z-[70] flex items-center justify-center bg-black/40 p-4"
        @click.self="clearUncatOpen = false"
      >
        <div class="w-[420px] max-w-full rounded-2xl bg-white p-5 shadow-card">
          <div class="mb-2 flex items-center justify-between gap-2">
            <h3 class="text-base font-bold text-ink">
              清空 <span class="text-rose-500">未分类</span> 错题？
            </h3>
            <button
              class="rounded-full p-1 text-ink-2 hover:bg-brand-soft"
              @click="clearUncatOpen = false"
            >✕</button>
          </div>
          <p class="mb-5 text-sm leading-relaxed text-ink-2">
            将<span class="font-semibold text-ink">永久删除</span>
            <span class="font-semibold text-ink">{{ store.uncategorizedCount }}</span>
            道没有分类的错题，删除后无法恢复。
            <br /><br />
            建议：先点开「未分类」看一遍，把要保留的题用「编辑」按钮给它们分好类，剩下的再清空。
          </p>
          <div class="flex justify-end gap-2">
            <button
              class="rounded-lg border border-line px-4 py-1.5 text-sm text-ink-2 hover:bg-page"
              @click="clearUncatOpen = false"
            >取消</button>
            <button
              class="rounded-lg bg-rose-500 px-4 py-1.5 text-sm font-semibold text-white shadow-[0_4px_10px_rgba(244,63,94,.25)] hover:bg-rose-600"
              @click="confirmClearUncategorized"
            >确认清空</button>
          </div>
        </div>
      </div>
    </Teleport>

    <!-- 删除分类：简单取消/确认弹窗（按 kind 区分文案） -->
    <Teleport to="body">
      <div
        v-if="removeOpen"
        class="fixed inset-0 z-[70] flex items-center justify-center bg-black/40 p-4"
        @click.self="cancelRemove"
      >
        <div class="w-[420px] max-w-full rounded-2xl bg-white p-5 shadow-card">
          <div class="mb-2 flex items-center justify-between gap-2">
            <h3 class="text-base font-bold text-ink">
              {{
                removeTarget?.kind === 'subject'
                  ? '删除学科：'
                  : '删除分类：'
              }}<span class="text-rose-500">{{ removeTarget?.name ?? '' }}</span>
            </h3>
            <button
              class="rounded-full p-1 text-ink-2 hover:bg-brand-soft"
              @click="cancelRemove"
            >✕</button>
          </div>
          <p class="mb-5 text-sm leading-relaxed text-ink-2">
            <template v-if="removeTarget?.kind === 'subject'">
              <span class="font-semibold text-rose-600">这是学科分类</span
              >。确认后将
              <span class="font-semibold text-ink">一并清除</span>
              该学科下的
              <span class="font-semibold text-ink">{{ removeTarget?.count ?? 0 }}</span>
              道错题，删除后无法恢复。
            </template>
            <template v-else>
              这是普通分组，删除后
              <span class="font-semibold text-ink">{{ removeTarget?.name ?? '' }}</span>
              下的错题不会消失，会保留在「全部错题」中。
            </template>
          </p>
          <div class="flex justify-end gap-2">
            <button
              class="rounded-lg border border-line px-4 py-1.5 text-sm text-ink-2 hover:bg-page"
              @click="cancelRemove"
            >取消</button>
            <button
              class="rounded-lg bg-rose-500 px-4 py-1.5 text-sm font-semibold text-white shadow-[0_4px_10px_rgba(244,63,94,.25)] hover:bg-rose-600"
              @click="confirmRemove"
            >确认删除</button>
          </div>
        </div>
      </div>
    </Teleport>
  </aside>
</template>
