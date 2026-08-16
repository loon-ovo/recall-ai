<script setup lang="ts">
import { useUiStore } from '@/stores/ui'
import { useRoute } from 'vue-router'
const ui = useUiStore()
const route = useRoute()

const navs = [
  { to: '/notes', name: 'notes', label: '错题集' },
  { to: '/review', name: 'review', label: '复习' },
  { to: '/chat', name: 'chat', label: 'AI 答疑' },
  { to: '/dashboard', name: 'dashboard', label: '数据看板' },
  { to: '/help', name: 'help', label: '帮助' },
]
</script>

<template>
  <header class="sticky top-0 z-50 border-b border-line bg-white/90 backdrop-blur">
    <div class="mx-auto flex max-w-[1280px] items-center gap-6 px-4 py-3">
      <!-- Logo：紫色胶囊徽章 -->
      <div
        class="flex select-none flex-col rounded-xl bg-gradient-to-br from-[#7d7dff] to-[#9b8cff] px-3 py-1.5 shadow-[0_4px_14px_rgba(125,125,255,.32)]"
      >
        <span class="text-[18px] font-extrabold leading-none text-white">Recall</span>
        <span class="text-[10px] leading-none text-white/90">AI 错题本</span>
      </div>

      <!-- 导航 -->
      <nav class="flex items-center gap-1 text-sm">
        <router-link
          v-for="n in navs"
          :key="n.to"
          :to="n.to"
          class="rounded-lg px-3 py-1.5 transition"
          :class="
            route.name === n.name
              ? 'bg-brand font-semibold text-white shadow-[0_4px_10px_rgba(91,91,255,.25)]'
              : 'text-ink-2 hover:bg-brand-soft'
          "
        >
          {{ n.label }}
        </router-link>
      </nav>

      <!-- 右侧 -->
      <div class="ml-auto flex items-center gap-3">
        <span class="rounded-full border border-line px-2 py-0.5 text-xs text-soft" title="活力主题">⚡</span>

        <button
          class="relative rounded-full p-1.5 text-ink-2 transition hover:bg-brand-soft"
          title="功能设置"
          @click="ui.toggleSettings()"
        >
          <span
            class="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-ok ring-2 ring-white"
          ></span>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
            <circle cx="12" cy="12" r="3" />
            <path
              d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"
            />
          </svg>
        </button>

        <!-- 右上角头像：登录态显示「L」+ 浅紫渐变（林同学）；未登录态显示「U」+ 紫粉渐变（默认） -->
        <button
          v-if="ui.loggedIn"
          type="button"
          class="flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-[#c9d0ff] to-[#e9eaff] text-sm font-bold text-[#5b5bff] transition hover:scale-105 hover:shadow-[0_4px_12px_rgba(91,91,255,.25)]"
          title="个人账户"
          @click="ui.openAccount()"
        >
          L
        </button>
        <button
          v-else
          type="button"
          class="flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-[#a18cd1] to-[#fbc2eb] text-sm font-bold text-white transition hover:scale-105 hover:shadow-[0_4px_12px_rgba(161,140,209,.4)]"
          title="登录"
          @click="ui.openLoginModal()"
        >
          U
        </button>
      </div>
    </div>
  </header>
</template>
