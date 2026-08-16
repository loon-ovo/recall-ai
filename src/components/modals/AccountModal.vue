<script setup lang="ts">
import { ref, reactive, watch, onMounted } from 'vue'
import { useUiStore } from '@/stores/ui'

const ui = useUiStore()
const emit = defineEmits<{ (e: 'close'): void }>()

/* ---------- 用户资料（localStorage 持久化，无后端接口） ---------- */
const STORAGE_KEY = 'recall.account'
interface Profile {
  nickname: string
  phone: string
  email: string
  city: string
  bio: string
  phoneBound: boolean
  twoFactor: boolean
  thirdParty: { github: boolean; wechat: boolean; google: boolean }
}

const defaultProfile = (): Profile => ({
  nickname: '林同学',
  phone: '138 0000 0000',
  email: 'student@lin-class.cn',
  city: '北京',
  bio: '',
  phoneBound: true,
  twoFactor: false,
  thirdParty: { github: false, wechat: true, google: false },
})

const profile = reactive<Profile>(defaultProfile())

function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) Object.assign(profile, JSON.parse(raw))
  } catch {
    /* ignore */
  }
}
function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(profile))
  } catch {
    /* ignore */
  }
  ui.toast('已保存修改 ✨')
}
onMounted(load)

/* ---------- 表单展开 / 收起 ---------- */
type SectionKey = 'base' | 'phone' | 'city' | 'security'
const open = reactive<Record<SectionKey, boolean>>({
  base: true,
  phone: true,
  city: false,
  security: false,
})
function toggle(k: SectionKey) {
  open[k] = !open[k]
}

/* ---------- 模拟输入弹窗（直接 prompt，不依赖 InputModal） ---------- */
function editNickname() {
  const v = prompt('修改昵称（1-16 字）', profile.nickname)
  if (v === null) return
  const next = v.trim().slice(0, 16)
  if (!next) return ui.toast('昵称不能为空')
  profile.nickname = next
  save()
}

function changePhone() {
  const v = prompt('新手机号（11 位数字）', profile.phone.replace(/\s/g, ''))
  if (v === null) return
  const next = v.trim().replace(/\s/g, '')
  if (!/^\d{11}$/.test(next)) return ui.toast('请输入 11 位手机号')
  profile.phone = next.replace(/^(\d{3})(\d{4})(\d{4})$/, '$1 $2 $3')
  ui.toast('手机号已更换 ✅')
}

function unbindPhone() {
  if (!confirm('确认解绑手机号？解绑后部分功能将不可用')) return
  profile.phone = ''
  profile.phoneBound = false
  ui.toast('已解绑')
}

function boundPhone() {
  const v = prompt('绑定手机号', '')
  if (v === null) return
  const next = v.trim().replace(/\s/g, '')
  if (!/^\d{11}$/.test(next)) return ui.toast('手机号格式不正确')
  profile.phone = next.replace(/^(\d{3})(\d{4})(\d{4})$/, '$1 $2 $3')
  profile.phoneBound = true
  ui.toast('已绑定 ✅')
}

function editEmail() {
  const v = prompt('绑定邮箱', profile.email)
  if (v === null) return
  const next = v.trim()
  if (next && !/^\S+@\S+\.\S+$/.test(next)) return ui.toast('邮箱格式不正确')
  if (next) profile.email = next
}

function editCity() {
  const v = prompt('所在城市', profile.city)
  if (v === null) return
  const next = v.trim().slice(0, 20)
  if (next) profile.city = next
}

function editBio() {
  const v = prompt('个人简介（最多 60 字）', profile.bio)
  if (v === null) return
  profile.bio = v.slice(0, 60)
}

function toggle2FA() {
  profile.twoFactor = !profile.twoFactor
  save()
  ui.toast(profile.twoFactor ? '已开启两步验证 🔐' : '已关闭两步验证')
}

function toggle3rd(name: keyof Profile['thirdParty']) {
  profile.thirdParty[name] = !profile.thirdParty[name]
  save()
  ui.toast(
    profile.thirdParty[name] ? `已绑定 ${name}` : `已解绑 ${name}`,
  )
}

function changePassword() {
  const old = prompt('输入旧密码')
  if (old === null) return
  if (!old) return ui.toast('请输入旧密码')
  const ne = prompt('输入新密码（至少 6 位）')
  if (ne === null) return
  if (ne.length < 6) return ui.toast('新密码至少 6 位')
  ui.toast('密码已修改（演示）')
}

function logout() {
  if (!confirm('确认退出登录？')) return
  // 1. 清掉本地资料缓存
  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    /* ignore */
  }
  // 2. 切换登录态 → AppTopbar 头像会变回默认 U
  ui.setLoggedIn(false)
  ui.toast('已退出登录')
  // 3. 关闭个人账户弹窗
  emit('close')
}

/* ---------- 关闭按钮 ---------- */
function close() {
  // 仅关闭，不重复保存（避免"已保存修改"toast 闪两次）
  // 任何修改都已经通过 editXxx/changePhone 等函数实时 save() 过了
  emit('close')
}

watch(
  () => ui.accountOpen,
  (v) => {
    if (v) load()
  },
)
</script>

<template>
  <div
    v-if="ui.accountOpen"
    class="fixed inset-0 z-[60] flex items-center justify-center bg-black/45 p-4"
    @click.self="emit('close')"
  >
    <div class="flex max-h-[90vh] w-[820px] max-w-full flex-col overflow-hidden rounded-2xl bg-white shadow-card">
      <!-- 头部：头像 + 名字 + 三个图标 -->
      <header class="flex items-center gap-4 border-b border-line bg-page/60 px-6 py-4">
        <div class="flex h-16 w-16 items-center justify-center rounded-full bg-gradient-to-br from-[#e9eaff] to-[#c9d0ff] text-2xl">
          👤
        </div>
        <div class="flex-1">
          <div class="flex items-baseline gap-2">
            <h2 class="text-xl font-bold text-ink">{{ profile.nickname }}</h2>
            <span class="text-xs text-soft">已登录</span>
          </div>
          <p class="mt-1 text-xs text-soft">Personal Account · 个人账户</p>
        </div>
        <div class="flex items-center gap-1 text-soft">
          <button
            class="rounded-full p-2 transition hover:bg-brand-soft hover:text-ink-2"
            title="通知"
            @click="ui.toast('暂无新通知')"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
              <path d="M18 8A6 6 0 1 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
              <path d="M13.7 21a2 2 0 0 1-3.4 0" />
            </svg>
          </button>
          <button
            class="rounded-full p-2 transition hover:bg-brand-soft hover:text-ink-2"
            title="消息"
            @click="ui.toast('暂无新消息')"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
              <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
            </svg>
          </button>
          <button
            class="rounded-full p-2 transition hover:bg-brand-soft hover:text-ink-2"
            title="偏好设置"
            @click="ui.toggleSettings(); emit('close')"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
            </svg>
          </button>
          <button
            class="rounded-full p-2 transition hover:bg-brand-soft hover:text-ink-2"
            title="关闭"
            @click="close"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          </button>
        </div>
      </header>

      <!-- 内容（4 卡片网格） -->
      <div class="grid flex-1 grid-cols-2 gap-4 overflow-y-auto p-6">
        <!-- 基本资料 -->
        <section class="rounded-xl border border-line bg-white p-4">
          <button
            type="button"
            class="flex w-full items-center justify-between text-left"
            @click="toggle('base')"
          >
            <h3 class="text-sm font-semibold text-ink">基本资料</h3>
            <span class="text-xs text-soft">{{ open.base ? '收起 ▴' : '展开 ▾' }}</span>
          </button>
          <div v-if="open.base" class="mt-3 space-y-3">
            <div class="flex items-center justify-between">
              <div>
                <p class="text-xs text-soft">昵称</p>
                <p class="mt-0.5 text-sm text-ink">{{ profile.nickname }}</p>
              </div>
              <button
                class="rounded-md border border-line px-2.5 py-1 text-xs text-ink-2 transition hover:bg-brand-soft hover:border-brand"
                @click="editNickname"
              >
                修改
              </button>
            </div>
            <div class="border-t border-line/60 pt-3">
              <p class="text-xs text-soft">用户 ID</p>
              <div class="mt-0.5 flex items-center gap-2">
                <p class="text-sm text-ink-2 font-mono">rec_lin_{{ profile.phone.slice(-4) || '0000' }}</p>
                <button
                  class="text-xs text-brand"
                  @click="navigator.clipboard?.writeText('rec_lin_xxxx'); ui.toast('已复制')"
                >
                  复制
                </button>
              </div>
            </div>
          </div>
        </section>

        <!-- 手机号 -->
        <section class="rounded-xl border border-line bg-white p-4">
          <button
            type="button"
            class="flex w-full items-center justify-between text-left"
            @click="toggle('phone')"
          >
            <h3 class="text-sm font-semibold text-ink">手机号</h3>
            <span class="text-xs text-soft">{{ open.phone ? '收起 ▴' : '展开 ▾' }}</span>
          </button>
          <div v-if="open.phone" class="mt-3 space-y-3">
            <div class="flex items-center justify-between">
              <div>
                <p class="text-xs text-soft">手机号</p>
                <p class="mt-0.5 text-sm text-ink">
                  {{ profile.phoneBound ? profile.phone : '未绑定' }}
                </p>
              </div>
              <div class="flex gap-2">
                <button
                  v-if="profile.phoneBound"
                  class="rounded-md border border-line px-2.5 py-1 text-xs text-ink-2 transition hover:bg-brand-soft hover:border-brand"
                  @click="changePhone"
                >
                  更换
                </button>
                <button
                  class="rounded-md border border-line px-2.5 py-1 text-xs transition hover:bg-danger/10 hover:border-danger hover:text-danger"
                  :class="profile.phoneBound ? 'text-soft' : 'border-brand bg-brand-soft text-brand hover:bg-brand hover:text-white'"
                  @click="profile.phoneBound ? unbindPhone() : boundPhone()"
                >
                  {{ profile.phoneBound ? '解绑' : '绑定' }}
                </button>
              </div>
            </div>
            <div class="flex items-center justify-between border-t border-line/60 pt-3">
              <div>
                <p class="text-xs text-soft">邮箱</p>
                <p class="mt-0.5 text-sm text-ink">{{ profile.email || '未绑定' }}</p>
              </div>
              <button
                class="rounded-md border border-line px-2.5 py-1 text-xs text-ink-2 transition hover:bg-brand-soft hover:border-brand"
                @click="editEmail"
              >
                修改
              </button>
            </div>
          </div>
        </section>

        <!-- 所在城市 -->
        <section class="rounded-xl border border-line bg-white p-4">
          <button
            type="button"
            class="flex w-full items-center justify-between text-left"
            @click="toggle('city')"
          >
            <h3 class="text-sm font-semibold text-ink">所在城市</h3>
            <span class="text-xs text-soft">{{ open.city ? '收起 ▴' : '展开 ▾' }}</span>
          </button>
          <div v-if="open.city" class="mt-3 space-y-3">
            <div class="flex items-center justify-between">
              <div>
                <p class="text-xs text-soft">城市</p>
                <p class="mt-0.5 text-sm text-ink">{{ profile.city || '未填写' }}</p>
              </div>
              <button
                class="rounded-md border border-line px-2.5 py-1 text-xs text-ink-2 transition hover:bg-brand-soft hover:border-brand"
                @click="editCity"
              >
                修改
              </button>
            </div>
            <div class="flex items-start justify-between border-t border-line/60 pt-3">
              <div class="flex-1 pr-2">
                <p class="text-xs text-soft">个人简介</p>
                <p class="mt-0.5 break-words text-sm text-ink">
                  {{ profile.bio || '（暂无）' }}
                </p>
              </div>
              <button
                class="rounded-md border border-line px-2.5 py-1 text-xs text-ink-2 transition hover:bg-brand-soft hover:border-brand"
                @click="editBio"
              >
                修改
              </button>
            </div>
          </div>
        </section>

        <!-- 账号安全 -->
        <section class="rounded-xl border border-line bg-white p-4">
          <button
            type="button"
            class="flex w-full items-center justify-between text-left"
            @click="toggle('security')"
          >
            <h3 class="text-sm font-semibold text-ink">账号安全</h3>
            <span class="text-xs text-soft">{{ open.security ? '收起 ▴' : '展开 ▾' }}</span>
          </button>
          <div v-if="open.security" class="mt-3 space-y-3 text-sm">
            <!-- 修改密码 -->
            <div class="flex items-center justify-between">
              <div>
                <p class="text-ink">修改密码</p>
                <p class="mt-0.5 text-xs text-soft">定期更换密码能提升账号安全</p>
              </div>
              <button
                class="rounded-md border border-line px-2.5 py-1 text-xs text-ink-2 transition hover:bg-brand-soft hover:border-brand"
                @click="changePassword"
              >
                立即设置
              </button>
            </div>

            <!-- 两步验证 -->
            <div class="flex items-center justify-between border-t border-line/60 pt-3">
              <div>
                <p class="text-ink">两步验证</p>
                <p class="mt-0.5 text-xs text-soft">{{ profile.twoFactor ? '已开启' : '未开启' }}</p>
              </div>
              <button
                class="rounded-md px-2.5 py-1 text-xs transition"
                :class="
                  profile.twoFactor
                    ? 'border border-line text-soft hover:bg-danger/10 hover:border-danger hover:text-danger'
                    : 'bg-brand text-white hover:brightness-110'
                "
                @click="toggle2FA"
              >
                {{ profile.twoFactor ? '关闭' : '立即开启' }}
              </button>
            </div>

            <!-- 第三方绑定 -->
            <div class="border-t border-line/60 pt-3">
              <p class="text-ink">第三方绑定</p>
              <div class="mt-2 space-y-2">
                <div class="flex items-center justify-between">
                  <span class="text-xs text-ink-2">🐙 GitHub</span>
                  <button
                    class="rounded-md border border-line px-2.5 py-0.5 text-xs transition"
                    :class="
                      profile.thirdParty.github
                        ? 'text-soft hover:border-danger hover:text-danger'
                        : 'border-brand bg-brand-soft text-brand hover:bg-brand hover:text-white'
                    "
                    @click="toggle3rd('github')"
                  >
                    {{ profile.thirdParty.github ? '解绑' : '绑定' }}
                  </button>
                </div>
                <div class="flex items-center justify-between">
                  <span class="text-xs text-ink-2">💬 微信</span>
                  <button
                    class="rounded-md border border-line px-2.5 py-0.5 text-xs transition"
                    :class="
                      profile.thirdParty.wechat
                        ? 'text-soft hover:border-danger hover:text-danger'
                        : 'border-brand bg-brand-soft text-brand hover:bg-brand hover:text-white'
                    "
                    @click="toggle3rd('wechat')"
                  >
                    {{ profile.thirdParty.wechat ? '解绑' : '绑定' }}
                  </button>
                </div>
                <div class="flex items-center justify-between">
                  <span class="text-xs text-ink-2">🔵 Google</span>
                  <button
                    class="rounded-md border border-line px-2.5 py-0.5 text-xs transition"
                    :class="
                      profile.thirdParty.google
                        ? 'text-soft hover:border-danger hover:text-danger'
                        : 'border-brand bg-brand-soft text-brand hover:bg-brand hover:text-white'
                    "
                    @click="toggle3rd('google')"
                  >
                    {{ profile.thirdParty.google ? '解绑' : '绑定' }}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>

      <!-- 底部：保存修改 / 退出登录 -->
      <footer class="flex items-center justify-between gap-2 border-t border-line bg-page/60 px-6 py-3">
        <button
          class="rounded-lg px-4 py-1.5 text-sm text-soft transition hover:bg-danger/10 hover:text-danger"
          @click="logout"
        >
          退出登录
        </button>
        <div class="flex gap-2">
          <button
            class="rounded-lg border border-line px-4 py-1.5 text-sm text-ink-2 transition hover:bg-brand-soft hover:border-brand"
            @click="ui.toast('已查看账户详情（演示）')"
          >
            查看详情
          </button>
          <button
            class="rounded-lg bg-brand px-5 py-1.5 text-sm font-semibold text-white shadow-[0_4px_10px_rgba(91,91,255,.25)] transition hover:brightness-110"
            @click="save"
          >
            立即设置 / 保存修改
          </button>
        </div>
      </footer>
    </div>
  </div>
</template>
