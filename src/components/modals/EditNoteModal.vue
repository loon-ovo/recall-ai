<script setup lang="ts">
/**
 * 错题编辑弹窗（替代 NoteCard 里的 prompt 编辑）
 * 字段：题目 / 学科 / 知识点 / 错因 / 来源 / ABCD 选项
 * 学科用下拉，选「未分类」代表清空 subject
 */
import { ref, watch, onBeforeUnmount, computed } from 'vue'
import type { Note, Category } from '@/types'
import { useNotesStore } from '@/stores/notes'
import { notesApi } from '@/services/api'
import { useUiStore } from '@/stores/ui'

const props = defineProps<{
  open: boolean
  note: Note | null
}>()
const emit = defineEmits<{
  (e: 'close'): void
  (e: 'saved', updated: Note): void
}>()

const store = useNotesStore()
const ui = useUiStore()

const question = ref('')
const subject = ref('')
const knowledgePoint = ref('')
const errorReason = ref('')
const source = ref<'拍照录入' | '截图录入' | '手动录入' | '对话录入'>('手动录入')
const optionsText = ref('')  // 一行一项，A./B./C./D. 开头
const saving = ref(false)

const subjectOptions = computed(() => {
  const subs = store.categories.filter((c) => c.kind === 'subject')
  return [
    { label: '（未分类）', value: '' },
    ...subs.map((c) => ({ label: c.name, value: c.name })),
  ]
})

watch(
  () => [props.open, props.note?.id] as const,
  ([o, _]) => {
    if (o && props.note) {
      question.value = props.note.question || ''
      subject.value = props.note.subject || ''
      knowledgePoint.value = props.note.knowledgePoint || ''
      errorReason.value = props.note.errorReason || ''
      source.value = (['拍照录入', '截图录入', '手动录入', '对话录入'] as const).find(
        (s) => s === props.note!.source,
      ) || '手动录入'
      optionsText.value = (props.note.options || []).join('\n')
    }
  },
  { immediate: true },
)

onBeforeUnmount(() => {})

function close() {
  emit('close')
}

function parseOptions(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
}

async function save() {
  if (!props.note) return
  if (!question.value.trim()) {
    ui.toast('题目不能为空')
    return
  }
  saving.value = true
  try {
    const updated = await notesApi.update(props.note.id, {
      question: question.value.trim(),
      subject: subject.value || '',  // 空字符串 → 后端归一为"未分类"
      knowledgePoint: knowledgePoint.value.trim(),
      errorReason: errorReason.value.trim(),
      source: source.value,
      options: parseOptions(optionsText.value),
    } as any)
    ui.toast('已保存修改 ✨')
    emit('saved', updated)
    close()
  } catch (e: any) {
    ui.toast('保存失败：' + (e?.response?.data?.detail || e?.message))
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      class="fixed inset-0 z-[70] flex items-center justify-center bg-black/40 p-4"
      @click.self="close"
    >
      <div class="max-h-[92vh] w-[560px] max-w-full overflow-y-auto rounded-2xl bg-white p-5 shadow-card">
        <div class="mb-4 flex items-center justify-between">
          <h3 class="text-base font-bold text-ink">✏️ 编辑错题</h3>
          <button class="rounded-full p-1 text-ink-2 hover:bg-brand-soft" @click="close">✕</button>
        </div>

        <div class="space-y-3">
          <div>
            <label class="mb-1 block text-xs text-soft">题目内容</label>
            <textarea
              v-model="question"
              rows="4"
              class="w-full rounded-lg border border-line bg-page/50 p-2 text-sm outline-none focus:border-brand"
              placeholder="题目内容"
            ></textarea>
          </div>

          <div class="grid grid-cols-2 gap-3">
            <div>
              <label class="mb-1 block text-xs text-soft">学科（可改分类）</label>
              <select
                v-model="subject"
                class="w-full rounded-lg border border-line bg-white px-2 py-1.5 text-sm outline-none focus:border-brand"
              >
                <option v-for="o in subjectOptions" :key="o.value" :value="o.value">{{ o.label }}</option>
              </select>
            </div>
            <div>
              <label class="mb-1 block text-xs text-soft">来源</label>
              <select
                v-model="source"
                class="w-full rounded-lg border border-line bg-white px-2 py-1.5 text-sm outline-none focus:border-brand"
              >
                <option value="拍照录入">拍照录入</option>
                <option value="截图录入">截图录入</option>
                <option value="手动录入">手动录入</option>
                <option value="对话录入">对话录入</option>
              </select>
            </div>
          </div>

          <div>
            <label class="mb-1 block text-xs text-soft">知识点</label>
            <input
              v-model="knowledgePoint"
              class="w-full rounded-lg border border-line bg-page/50 px-2 py-1.5 text-sm outline-none focus:border-brand"
              placeholder="例如：三角函数 / 氧化还原"
            />
          </div>

          <div>
            <label class="mb-1 block text-xs text-soft">错因</label>
            <input
              v-model="errorReason"
              class="w-full rounded-lg border border-line bg-page/50 px-2 py-1.5 text-sm outline-none focus:border-brand"
              placeholder="例如：周期公式记错"
            />
          </div>

          <div>
            <label class="mb-1 block text-xs text-soft">选择题选项（一行一项；非选择题留空）</label>
            <textarea
              v-model="optionsText"
              rows="4"
              class="w-full rounded-lg border border-line bg-page/50 p-2 font-mono text-sm outline-none focus:border-brand"
              placeholder="A. 选项A&#10;B. 选项B&#10;C. 选项C&#10;D. 选项D"
            ></textarea>
          </div>
        </div>

        <div class="mt-5 flex justify-end gap-2">
          <button
            class="rounded-lg border border-line px-4 py-1.5 text-sm text-ink-2 hover:bg-page"
            @click="close"
          >取消</button>
          <button
            class="rounded-lg bg-brand px-4 py-1.5 text-sm font-semibold text-white shadow-[0_4px_10px_rgba(91,91,255,.25)] disabled:opacity-50 hover:bg-brand/90"
            :disabled="saving"
            @click="save"
          >
            {{ saving ? '保存中…' : '保存' }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>