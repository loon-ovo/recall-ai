<script setup lang="ts">
import { useUiStore } from '@/stores/ui'
const ui = useUiStore()
</script>

<template>
  <div
    v-if="ui.ctx"
    class="fixed z-[70] min-w-[150px] rounded-xl border border-line bg-white py-1.5 shadow-card"
    :style="{ left: ui.ctx.x + 'px', top: ui.ctx.y + 'px' }"
    @click.stop
  >
    <button
      v-for="(it, i) in ui.ctx.items"
      :key="i"
      class="flex w-full items-center gap-2 px-3 py-2 text-left text-sm transition hover:bg-brand-soft"
      :class="it.danger ? 'text-danger' : 'text-ink-2'"
      @click="it.action(); ui.closeContextMenu()"
    >
      {{ it.label }}
    </button>
  </div>
</template>
