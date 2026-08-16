<script setup lang="ts">
import { ref, watch, nextTick } from 'vue'

const props = defineProps<{
  open: boolean
  title?: string
  placeholder?: string
  initialValue?: string
  confirmText?: string
  cancelText?: string
  danger?: boolean
  hint?: string
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'submit', value: string): void
}>()

const input = ref(props.initialValue ?? '')

watch(
  () => props.open,
  async (v) => {
    if (v) {
      input.value = props.initialValue ?? ''
      await nextTick()
      // 自动聚焦输入框
      const el = document.getElementById('input-modal-field') as HTMLInputElement | null
      el?.focus()
      el?.select()
    }
  },
)

function submit() {
  const v = input.value.trim()
  if (!v) return
  emit('submit', v)
}
</script>

<template>
  <div
    v-if="open"
    class="fixed inset-0 z-[70] flex items-center justify-center bg-black/40 p-4"
    @click.self="emit('close')"
  >
    <div class="w-[420px] max-w-full rounded-2xl bg-white p-5 shadow-card">
      <div class="mb-3 flex items-start justify-between gap-2">
        <h3 class="text-base font-bold text-ink">{{ title || '请输入' }}</h3>
        <button class="rounded-full p-1 text-ink-2 hover:bg-brand-soft" @click="emit('close')">✕</button>
      </div>

      <input
        id="input-modal-field"
        v-model="input"
        :placeholder="placeholder"
        class="w-full rounded-lg border border-line px-3 py-2 text-sm outline-none transition focus:border-brand"
        @keyup.enter="submit"
      />
      <p v-if="hint" class="mt-2 text-xs text-soft">{{ hint }}</p>

      <div class="mt-4 flex justify-end gap-2">
        <button
          class="rounded-lg border border-line px-4 py-1.5 text-sm text-ink-2 hover:bg-page"
          @click="emit('close')"
        >
          {{ cancelText || '取消' }}
        </button>
        <button
          class="rounded-lg px-4 py-1.5 text-sm font-semibold text-white shadow-[0_4px_10px_rgba(91,91,255,.25)]"
          :class="danger ? 'bg-rose-500 hover:bg-rose-600' : 'bg-brand hover:brightness-110'"
          @click="submit"
        >
          {{ confirmText || '确定' }}
        </button>
      </div>
    </div>
  </div>
</template>
