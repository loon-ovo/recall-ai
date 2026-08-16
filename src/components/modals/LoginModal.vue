<script setup lang="ts">
import { ref, reactive, onMounted } from 'vue'
import { useUiStore } from '@/stores/ui'

const ui = useUiStore()
const emit = defineEmits<{ (e: 'close'): void }>()

/* ---------- 登录方式：手机号 / 扫码 ---------- */
type LoginTab = 'phone' | 'qrcode'
const tab = ref<LoginTab>('phone')

/* ---------- 表单 ---------- */
const form = reactive({
  phone: '',
  code: '',
  agreed: false,
})
const agreedOpen = ref(false) // 协议弹窗

let countdown = 0
let timer: number | null = null
const codeBtnText = ref('获取验证码')

async function sendCode() {
  if (!form.phone || !/^\d{11}$/.test(form.phone)) {
    ui.toast('请输入 11 位手机号')
    return
  }
  if (countdown > 0) return
  // 演示：直接发；真实场景接后端 /sms/send
  ui.toast(`验证码已发送到 ${form.phone.replace(/^(\d{3})\d{4}(\d{4})$/, '$1****$2')}`)
  countdown = 60
  codeBtnText.value = `${countdown}s 后重发`
  timer = window.setInterval(() => {
    countdown--
    if (countdown <= 0) {
      codeBtnText.value = '获取验证码'
      if (timer) clearInterval(timer)
      timer = null
      return
    }
    codeBtnText.value = `${countdown}s 后重发`
  }, 1000)
}

onMounted(() => {
  return () => {
    if (timer) clearInterval(timer)
  }
})

function thirdPartyLogin(name: string) {
  ui.toast(`${name} 登录（演示）`)
  doLogin()
}

function doLogin() {
  if (!form.agreed) {
    ui.toast('请先勾选同意用户协议')
    return
  }
  if (tab.value === 'phone') {
    if (!form.phone || !/^\d{11}$/.test(form.phone)) {
      ui.toast('请输入正确的手机号')
      return
    }
    if (!form.code || form.code.length < 4) {
      ui.toast('请输入 4-6 位验证码')
      return
    }
  }
  // 演示模式：直接通过
  ui.setLoggedIn(true)
  ui.toast('登录成功 🎉')
  emit('close')
}

function close() {
  emit('close')
}
</script>

<template>
  <div
    v-if="ui.loginModalOpen"
    class="fixed inset-0 z-[70] flex items-center justify-center bg-black/45 p-4"
    @click.self="close"
  >
    <div class="flex w-[420px] max-w-full flex-col overflow-hidden rounded-2xl bg-white shadow-card">
      <!-- 头部 -->
      <header class="relative border-b border-line bg-gradient-to-br from-[#a18cd1]/15 to-[#fbc2eb]/15 px-6 py-5">
        <h2 class="text-xl font-bold text-ink">登录 / 注册</h2>
        <p class="mt-1 text-xs text-soft">登录后即可同步你的错题本到云端</p>
        <button
          type="button"
          class="absolute right-4 top-4 rounded-full p-1.5 text-soft transition hover:bg-black/5 hover:text-ink-2"
          title="关闭"
          @click="close"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
            <path d="M18 6L6 18M6 6l12 12" />
          </svg>
        </button>
      </header>

      <!-- Tab 切换 -->
      <div class="flex border-b border-line text-sm">
        <button
          v-for="t in (['phone', 'qrcode'] as LoginTab[])"
          :key="t"
          type="button"
          class="relative flex-1 py-3 transition"
          :class="tab === t ? 'text-brand font-semibold' : 'text-ink-2 hover:bg-page/60'"
          @click="tab = t"
        >
          {{ t === 'phone' ? '📱 手机号登录' : '🔳 扫码登录' }}
          <span
            v-if="tab === t"
            class="absolute bottom-0 left-1/2 h-0.5 w-10 -translate-x-1/2 rounded-full bg-brand"
          ></span>
        </button>
      </div>

      <!-- 内容 -->
      <div class="px-6 py-5">
        <!-- 手机号登录 -->
        <template v-if="tab === 'phone'">
          <div class="space-y-3">
            <label class="block">
              <span class="text-xs text-soft">手机号</span>
              <div class="mt-1 flex items-center rounded-lg border border-line bg-white px-3 transition focus-within:border-brand">
                <span class="select-none border-r border-line pr-2 text-sm text-ink-2">+86</span>
                <input
                  v-model="form.phone"
                  type="tel"
                  maxlength="11"
                  placeholder="请输入 11 位手机号"
                  class="ml-2 flex-1 bg-transparent py-2 text-sm outline-none"
                />
              </div>
            </label>

            <label class="block">
              <span class="text-xs text-soft">验证码</span>
              <div class="mt-1 flex items-center gap-2">
                <input
                  v-model="form.code"
                  type="text"
                  inputmode="numeric"
                  maxlength="6"
                  placeholder="请输入验证码"
                  class="flex-1 rounded-lg border border-line bg-white px-3 py-2 text-sm outline-none transition focus:border-brand"
                />
                <button
                  type="button"
                  class="rounded-lg border px-3 py-2 text-xs transition"
                  :class="
                    countdown > 0
                      ? 'border-line text-soft cursor-not-allowed'
                      : 'border-brand bg-brand-soft text-brand hover:bg-brand hover:text-white'
                  "
                  :disabled="countdown > 0"
                  @click="sendCode"
                >
                  {{ codeBtnText }}
                </button>
              </div>
            </label>
          </div>

          <div class="mt-4 flex items-start gap-2">
            <input
              id="agree"
              v-model="form.agreed"
              type="checkbox"
              class="mt-0.5 h-4 w-4 cursor-pointer accent-brand"
            />
            <label for="agree" class="cursor-pointer text-xs leading-relaxed text-ink-2">
              我已阅读并同意
              <button
                type="button"
                class="text-brand hover:underline"
                @click.stop="agreedOpen = true"
              >
                《用户协议》
              </button>
              <button
                type="button"
                class="text-brand hover:underline"
                @click.stop="agreedOpen = true"
              >
                《隐私政策》
              </button>
              <span class="text-soft">（未注册账号将自动创建）</span>
            </label>
          </div>

          <button
            type="button"
            class="mt-5 w-full rounded-lg bg-brand py-2.5 text-sm font-semibold text-white shadow-[0_4px_10px_rgba(91,91,255,.25)] transition hover:brightness-110 disabled:opacity-50"
            :disabled="!form.agreed"
            @click="doLogin"
          >
            登 录
          </button>
        </template>

        <!-- 扫码登录 -->
        <template v-else>
          <div class="flex items-center gap-5">
            <!-- 二维码占位（演示） -->
            <div class="relative flex h-44 w-44 shrink-0 items-center justify-center rounded-xl border border-line bg-gradient-to-br from-white to-page p-3">
              <div class="grid grid-cols-12 grid-rows-12 gap-px">
                <div
                  v-for="i in 144"
                  :key="i"
                  class="h-2 w-2"
                  :class="[(i * 7 + i % 5 * 3) % 11 > 4 ? 'bg-ink' : 'bg-transparent']"
                ></div>
              </div>
              <!-- 三个定位角 -->
              <span class="absolute left-2 top-2 h-6 w-6 border-4 border-ink"></span>
              <span class="absolute right-2 top-2 h-6 w-6 border-4 border-ink"></span>
              <span class="absolute left-2 bottom-2 h-6 w-6 border-4 border-ink"></span>
              <!-- 中心 logo -->
              <span class="absolute left-1/2 top-1/2 flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-md bg-white shadow">
                <span class="text-base font-extrabold text-brand">R</span>
              </span>
            </div>
            <div class="flex-1">
              <p class="text-sm font-semibold text-ink">使用手机扫码登录</p>
              <ul class="mt-3 space-y-1.5 text-xs text-ink-2">
                <li class="flex items-start gap-1.5">
                  <span class="mt-0.5 text-brand">①</span>
                  <span>打开 <b>Recall</b> App 或 微信</span>
                </li>
                <li class="flex items-start gap-1.5">
                  <span class="mt-0.5 text-brand">②</span>
                  <span>右上角扫一扫，扫这个码</span>
                </li>
                <li class="flex items-start gap-1.5">
                  <span class="mt-0.5 text-brand">③</span>
                  <span>在手机上点击「确认登录」</span>
                </li>
              </ul>
              <p class="mt-3 rounded-md bg-brand-soft px-2 py-1 text-[11px] text-soft">
                ⏳ 等待扫码…（演示模式）
              </p>
            </div>
          </div>
          <button
            type="button"
            class="mt-5 w-full rounded-lg bg-brand-soft py-2.5 text-sm font-semibold text-brand transition hover:bg-brand hover:text-white"
            @click="doLogin"
          >
            🎭 演示环境直接登录
          </button>
        </template>

        <!-- 第三方 -->
        <div class="mt-5 flex items-center gap-3 text-[11px] text-soft">
          <div class="h-px flex-1 bg-line"></div>
          <span>其他登录方式</span>
          <div class="h-px flex-1 bg-line"></div>
        </div>
        <div class="mt-4 flex justify-center gap-5">
          <button
            class="flex flex-col items-center gap-1 text-soft transition hover:text-ink-2"
            title="微信登录"
            @click="thirdPartyLogin('微信')"
          >
            <span class="flex h-10 w-10 items-center justify-center rounded-full bg-[#07c160]/10 text-[#07c160]">💬</span>
            <span class="text-[11px]">微信</span>
          </button>
          <button
            class="flex flex-col items-center gap-1 text-soft transition hover:text-ink-2"
            title="QQ 登录"
            @click="thirdPartyLogin('QQ')"
          >
            <span class="flex h-10 w-10 items-center justify-center rounded-full bg-[#1296db]/10 text-[#1296db]">🐧</span>
            <span class="text-[11px]">QQ</span>
          </button>
          <button
            class="flex flex-col items-center gap-1 text-soft transition hover:text-ink-2"
            title="GitHub 登录"
            @click="thirdPartyLogin('GitHub')"
          >
            <span class="flex h-10 w-10 items-center justify-center rounded-full bg-ink/5 text-ink">🐙</span>
            <span class="text-[11px]">GitHub</span>
          </button>
          <button
            class="flex flex-col items-center gap-1 text-soft transition hover:text-ink-2"
            title="Google 登录"
            @click="thirdPartyLogin('Google')"
          >
            <span class="flex h-10 w-10 items-center justify-center rounded-full bg-[#4285f4]/10 text-[#4285f4]">🔵</span>
            <span class="text-[11px]">Google</span>
          </button>
        </div>
      </div>

      <!-- 底部 -->
      <footer class="border-t border-line bg-page/40 px-6 py-3 text-center text-[11px] text-soft">
        登录即表示同意我们的
        <button
          class="text-brand hover:underline"
          @click="agreedOpen = true"
        >
          服务条款
        </button>
        与
        <button
          class="text-brand hover:underline"
          @click="agreedOpen = true"
        >
          隐私保护
        </button>
      </footer>
    </div>

    <!-- 协议弹窗 -->
    <div
      v-if="agreedOpen"
      class="absolute z-[80] flex h-full w-full items-center justify-center bg-black/40 p-4"
      @click.self="agreedOpen = false"
    >
      <div class="flex max-h-[80vh] w-[480px] max-w-full flex-col overflow-hidden rounded-2xl bg-white shadow-card">
        <header class="flex items-center justify-between border-b border-line px-5 py-3">
          <h3 class="text-sm font-semibold text-ink">用户协议 / 隐私政策</h3>
          <button class="rounded-full p-1 text-soft hover:bg-page" @click="agreedOpen = false">✕</button>
        </header>
        <div class="flex-1 overflow-y-auto px-5 py-4 text-xs leading-relaxed text-ink-2">
          <p class="mb-2"><b>1. 数据存储：</b>你的错题、复习进度、个人资料仅存储在你的本机浏览器（localStorage）中，不会上传到云端（除非你主动开启云同步功能）。</p>
          <p class="mb-2"><b>2. AI 调用：</b>当你使用「智能识别 / 解析 / 变式题 / 批改」时，相关文本会发送到你配置的大模型服务商；请在「设置 → AI 服务」中查看 / 更换 Key。</p>
          <p class="mb-2"><b>3. 账号安全：</b>建议启用两步验证、定期更换密码；退出登录会清除本机缓存。</p>
          <p class="mb-2"><b>4. 敏感信息：</b>不要把涉及隐私的内容（如真名、住址、证件号）录入到错题题干或图片中。</p>
          <p class="mb-2 text-soft">（这是演示版协议，正式版本会在生产部署时由法务审核后替换。）</p>
        </div>
        <footer class="border-t border-line bg-page/40 px-5 py-3 text-right">
          <button class="rounded-lg bg-brand px-4 py-1.5 text-xs font-semibold text-white hover:brightness-110" @click="agreedOpen = false; form.agreed = true">我同意</button>
        </footer>
      </div>
    </div>
  </div>
</template>
