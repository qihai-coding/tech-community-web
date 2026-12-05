<template>
  <div class="layout">
    <aside class="sidebar">
      <slot name="sidebar">
        <nav class="nav">
          <!-- 仅普通用户可见：首页 -->
          <template v-if="!isUserAdmin">
            <RouterLink to="/home" class="nav-item" active-class="active">📱 首页</RouterLink>
            <RouterLink to="/profile" class="nav-item" active-class="active">👤 个人资料</RouterLink>
          </template>

          <!-- 仅管理员可见：统计分析模块 -->
          <template v-if="isUserAdmin">
            <div class="nav-section-title">数据中心</div>
            <RouterLink to="/cumulative-stats" class="nav-item" active-class="active">
              🌐 全站累计
            </RouterLink>
            <RouterLink to="/daily-metrics" class="nav-item" active-class="active">
              📅 每日指标
            </RouterLink>
            <RouterLink to="/realtime-metrics" class="nav-item" active-class="active">
              ⚡ 实时监控
            </RouterLink>
            <div class="nav-divider"></div>
            <div class="nav-section-title">统计分析</div>
            <RouterLink to="/user-stats" class="nav-item" active-class="active">
              👥 用户统计
            </RouterLink>
            <RouterLink to="/api-stats" class="nav-item" active-class="active">
              📊 API统计
            </RouterLink>
            <div class="nav-divider"></div>
            <div class="nav-section-title">地理分布</div>
            <RouterLink to="/location-distribution" class="nav-item" active-class="active">
              🌏 地区分布
            </RouterLink>
          </template>

          <!-- 仅普通用户可见：社交互动、在线编程、资源分享 -->
          <template v-if="!isUserAdmin">
            <!-- 社交功能 -->
            <div class="nav-divider"></div>
            <div class="nav-section-title">社交互动</div>
            <RouterLink to="/chatroom" class="nav-item" active-class="active">💬 聊天室</RouterLink>
            <RouterLink to="/danmaku-chat" class="nav-item" active-class="active">
              🎬 弹幕聊天室
            </RouterLink>
            <RouterLink to="/messages" class="nav-item" active-class="active">
              ✉️ 私信
              <el-badge v-if="unreadCount > 0" :value="unreadCount" type="danger" />
            </RouterLink>

            <!-- 在线编程 -->
            <div class="nav-divider"></div>
            <div class="nav-section-title">在线编程</div>
            <RouterLink to="/code-editor" class="nav-item" active-class="active">
              💻 代码编辑器
            </RouterLink>
            <RouterLink to="/code-square" class="nav-item" active-class="active">
              🎯 代码广场
            </RouterLink>
            <RouterLink to="/code-history" class="nav-item" active-class="active">
              📚 代码历史
            </RouterLink>

            <!-- 资源中心 -->
            <div class="nav-divider"></div>
            <div class="nav-section-title">资源分享</div>
            <RouterLink to="/resources" class="nav-item" active-class="active">
              📦 资源中心
            </RouterLink>
            <RouterLink to="/articles" class="nav-item" active-class="active">
              📝 技术文章
            </RouterLink>
          </template>

          <!-- 所有用户可见：历史记录 -->
          <div class="nav-divider"></div>
          <div class="nav-section-title">历史记录</div>
          <RouterLink to="/login-history" class="nav-item" active-class="active">
            🔐 登录历史
          </RouterLink>
          <RouterLink to="/operation-history" class="nav-item" active-class="active">
            📋 操作历史
          </RouterLink>
          <RouterLink to="/profile-history" class="nav-item" active-class="active">
            📝 资料修改
          </RouterLink>
        </nav>
      </slot>
    </aside>
    <div class="main">
      <header class="header">
        <slot name="header">
          <div class="header-left">
            <h1 class="app-name">技术交流社区</h1>
          </div>
          <div class="header-right">
            <div v-if="user" ref="anchorEl" class="user-wrapper">
              <button
                class="user-info"
                :title="displayName"
                aria-haspopup="menu"
                :aria-expanded="menuOpen ? 'true' : 'false'"
                @click="toggleMenu"
              >
                <img
                  v-if="showAvatar && user.avatar"
                  :src="avatarSrc"
                  alt="avatar"
                  class="avatar"
                  @error="onAvatarError"
                />
                <div v-else class="avatar-fallback">{{ avatarInitial }}</div>
                <span class="user-name">{{ displayName }}</span>
              </button>
              <UserMenu
                :show="menuOpen"
                :user="user"
                @close="menuOpen = false"
                @logout="onLogout"
              />
            </div>
          </div>
        </slot>
      </header>
      <main class="content">
        <router-view v-slot="{ Component, route }">
          <transition name="fade" mode="out-in">
            <keep-alive :include="cachedViews" :max="10">
              <component :is="Component" :key="route.path" />
            </keep-alive>
          </transition>
        </router-view>
      </main>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, computed, onBeforeUnmount, watch } from 'vue'
import { useRouter, RouterLink, useRoute } from 'vue-router'

import { pollingConfig } from '@/config'
import { STORAGE_KEYS } from '@/config/storage-keys'
import UserMenu from '@/shared/ui/UserMenu.vue'
import type { User } from '@/types'
import { logout, getUnreadMessageCount } from '@/utils/api'
import { isAdmin } from '@/utils/auth'

const router = useRouter()
const route = useRoute()
const user = ref<User | null>(null)
const showAvatar = ref(true)
const menuOpen = ref(false)
const anchorEl = ref<HTMLElement | null>(null)
const unreadCount = ref(0)

// 需要缓存的页面组件
const cachedViews = ref([
  'HomeView',
  'ArticleListView',
  'ResourceListView',
  'ProfileView',
  'CumulativeStatsView',
  'ChatRoomView',
  'DanmakuChatView'
])

// 检查用户是否为管理员
const isUserAdmin = computed(() => isAdmin(user.value))

let unreadTimer: number | null = null

// 监听路由变化，进入私信相关页面时刷新未读数
watch(
  () => route.path,
  newPath => {
    if (newPath.startsWith('/messages')) {
      loadUnreadCount()
    }
  }
)

// 加载未读消息数
async function loadUnreadCount() {
  try {
    const count = await getUnreadMessageCount()
    unreadCount.value = count
  } catch (error) {
    // 静默失败
    console.error('获取未读消息数失败:', error)
  }
}

// 启动未读消息轮询
function startUnreadPolling() {
  loadUnreadCount()
  unreadTimer = window.setInterval(() => {
    loadUnreadCount()
  }, pollingConfig.unreadMessages)
}

// 停止轮询
function stopUnreadPolling() {
  if (unreadTimer) {
    clearInterval(unreadTimer)
    unreadTimer = null
  }
}

onMounted(async () => {
  try {
    const raw =
      localStorage.getItem(STORAGE_KEYS.USER_INFO) || sessionStorage.getItem(STORAGE_KEYS.USER_INFO)
    if (raw) {
      user.value = JSON.parse(raw)
    }

    // 启动未读消息轮询
    startUnreadPolling()
  } catch (e) {
    if (import.meta.env.DEV) console.warn('读取用户信息失败', e)
  }

  // 监听手动刷新未读数事件
  window.addEventListener('refresh-unread-count', loadUnreadCount)

  // 监听用户更新事件（登录、更新资料、更新头像后触发）
  window.addEventListener('user:updated', userUpdateHandler as EventListener)
})

async function onLogout() {
  // 触发登出事件，让 main.js 处理 WebSocket 断开
  window.dispatchEvent(new Event('user:logout'))
  await logout()
  router.push('/login')
}

function onAvatarError() {
  showAvatar.value = false
}

const displayName = computed(() => user.value?.username || user.value?.email || '')
const avatarSrc = computed(() => {
  const u = user.value as any
  if (!u?.avatar) return ''
  const v = u.avatar_version || u.updatedAt || 0
  const sep = u.avatar.includes('?') ? '&' : '?'
  return `${u.avatar}${v ? `${sep}v=${v}` : ''}`
})
const avatarInitial = computed(() =>
  displayName.value ? displayName.value.charAt(0).toUpperCase() : '?'
)

function toggleMenu() {
  menuOpen.value = !menuOpen.value
}

function handleClickOutside(event: MouseEvent) {
  if (!menuOpen.value) return
  const target = event.target as Node
  if (anchorEl.value && !anchorEl.value.contains(target)) {
    menuOpen.value = false
  }
}

// 用户更新事件处理器（需要在 onMounted 外部定义以便正确清理）
const userUpdateHandler = (e: Event) => {
  const detail = (e as CustomEvent).detail as User
  if (detail) {
    user.value = detail
    showAvatar.value = true
  }
}

document.addEventListener('click', handleClickOutside)
onBeforeUnmount(() => {
  document.removeEventListener('click', handleClickOutside)
  window.removeEventListener('refresh-unread-count', loadUnreadCount)
  window.removeEventListener('user:updated', userUpdateHandler as EventListener)
  stopUnreadPolling()
})
</script>

<style scoped>
.layout {
  display: grid;
  grid-template-columns: 240px 1fr;
  min-height: 100vh;
  background: linear-gradient(180deg, var(--color-gray-50), #f7f9fc);
}
.sidebar {
  position: sticky;
  top: 0;
  align-self: start;
  height: 100vh;
  border-right: 1px solid #e5e7eb;
  background: rgba(255, 255, 255, 0.9);
  backdrop-filter: saturate(140%) blur(8px);
  overflow-y: auto;
  overflow-x: hidden;
}

/* 美化滚动条 */
.sidebar::-webkit-scrollbar {
  width: 6px;
}

.sidebar::-webkit-scrollbar-track {
  background: transparent;
}

.sidebar::-webkit-scrollbar-thumb {
  background: #d1d5db;
  border-radius: 3px;
}

.sidebar::-webkit-scrollbar-thumb:hover {
  background: #9ca3af;
}
.nav {
  display: flex;
  flex-direction: column;
  padding: 16px;
  gap: 6px;
}
.nav-divider {
  height: 1px;
  background: #e5e7eb;
  margin: 8px 0;
}
.nav-section-title {
  font-size: 12px;
  font-weight: 600;
  color: #9ca3af;
  padding: 8px 12px 4px;
  text-transform: uppercase;
  letter-spacing: 0.5px;
}
.nav-item {
  position: relative;
  text-decoration: none;
  color: #374151;
  padding: 10px 12px;
  border-radius: 10px;
  transition: all var(--transition-normal, 300ms ease-in-out);
}
.nav-item::before {
  content: '';
  position: absolute;
  left: 6px;
  top: 50%;
  transform: translateY(-50%);
  width: 4px;
  height: 0;
  border-radius: 2px;
  background: linear-gradient(180deg, var(--color-primary), var(--color-primary-dark));
  transition: height var(--transition-normal, 300ms ease-in-out);
}
.nav-item:hover {
  background: #f3f4f6;
}
.nav-item.active {
  background: #eef2ff;
  color: #4338ca;
}
.nav-item.active::before {
  height: 60%;
}
.main {
  display: grid;
  grid-template-rows: auto 1fr;
}
.header {
  position: sticky;
  top: 0;
  z-index: 40;
  height: 64px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 16px;
  border-bottom: 1px solid rgba(229, 231, 235, 0.7);
  background: rgba(255, 255, 255, 0.7);
  backdrop-filter: saturate(140%) blur(10px);
}
.app-name {
  font-size: 18px;
  font-weight: 800;
  background: linear-gradient(90deg, var(--color-primary), var(--color-primary-dark));
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
  letter-spacing: 0.3px;
}
.header-right {
  display: flex;
  align-items: center;
  gap: 10px;
}
.user-wrapper {
  position: relative;
}
.user-info {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px;
  border: 1px solid #e5e7eb;
  border-radius: 9999px;
  background: #fff;
  cursor: pointer;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.03);
}
.user-info:hover {
  border-color: #d1d5db;
  background: #f9fafb;
}
.avatar {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  object-fit: cover;
  border: 1px solid #e5e7eb;
}
.avatar-fallback {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: #e5e7eb;
  color: #374151;
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: 600;
}
.user-name {
  color: #374151;
  max-width: 160px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.logout {
  padding: 6px 10px;
  border: 1px solid #e5e7eb;
  background: #fff;
  border-radius: 8px;
  cursor: pointer;
}
.logout:hover {
  background: #f3f4f6;
}
@media (max-width: 480px) {
  .user-name {
    display: none;
  }
}
.logout {
  padding: 6px 10px;
  border: 1px solid #e5e7eb;
  background: #fff;
  border-radius: 6px;
  cursor: pointer;
}
.content {
  padding: 24px;
}
.content > :deep(.container) {
  max-width: 1080px;
  margin: 0 auto;
}

/* 路由过渡动画 */
.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.15s ease;
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}
</style>
