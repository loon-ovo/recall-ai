<script setup lang="ts">
import type { MasterStatus } from '@/types'

const props = defineProps<{ modelValue: MasterStatus }>()
const emit = defineEmits<{ (e: 'update:modelValue', v: MasterStatus): void }>()

function set(v: MasterStatus) {
  emit('update:modelValue', v)
}
</script>

<template>
  <div class="inline-flex overflow-hidden rounded-full border border-line text-xs">
    <button
      type="button"
      class="px-2.5 py-1 transition"
      :class="modelValue === '1' ? 'bg-ok font-semibold text-white' : 'text-ink-2 hover:bg-ok/10'"
      @click="set('1')"
    >
      ✓ 已掌握
    </button>
    <button
      type="button"
      class="px-2.5 py-1 transition"
      :class="modelValue === '0' ? 'bg-warn font-semibold text-white' : 'text-ink-2 hover:bg-warn/10'"
      @click="set('0')"
    >
      ✗ 未掌握
    </button>
  </div>
</template>
