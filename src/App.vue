<script setup lang="ts">
import { onMounted } from 'vue'
import AppTopbar from './components/AppTopbar.vue'
import ToastHost from './components/ToastHost.vue'
import ContextMenu from './components/ContextMenu.vue'
import SettingsPanel from './components/SettingsPanel.vue'
import OnboardingModal from './components/OnboardingModal.vue'
import EntryModal from './components/modals/EntryModal.vue'
import AccountModal from './components/modals/AccountModal.vue'
import LoginModal from './components/modals/LoginModal.vue'
import { useUiStore } from './stores/ui'
import { useNotesStore } from './stores/notes'

const ui = useUiStore()
const notesStore = useNotesStore()

// 注意：这里**不再**自动监听 paste 事件弹录入窗。
// 截图粘贴改成「用户在录入错题弹窗的截图模式里，自己按 Ctrl+V」才触发。
// AI 答疑页（/chat）有自己独立的 paste 监听（AIChatView.vue）。

onMounted(() => {
  window.addEventListener('click', () => ui.closeContextMenu())
})
</script>

<template>
  <div class="min-h-screen bg-page">
    <AppTopbar />
    <main class="mx-auto w-full max-w-[1280px] px-4 py-5">
      <router-view v-slot="{ Component }">
        <component :is="Component" />
      </router-view>
    </main>
    <ToastHost />
    <ContextMenu />
    <SettingsPanel />
    <OnboardingModal />
    <AccountModal @close="ui.closeAccount()" />
    <LoginModal @close="ui.closeLoginModal()" />

    <!-- 全局录入弹窗：从任何视图都能唤起（顶部"/+录入"、+ 按钮） -->
    <!-- :key 用 entryOpen 计数，每次重新挂载 → 绝不会残留任何旧状态 -->
    <EntryModal
      :key="ui.entryOpen ? `open-${ui.entryKey}` : 'closed'"
      :open="ui.entryOpen"
      :start-method="ui.entryStart"
      :initial-subject="ui.entrySubject"
      @close="ui.closeEntry()"
      @created="notesStore.refresh()"
    />
  </div>
</template>
