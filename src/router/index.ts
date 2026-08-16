import { createRouter, createWebHistory } from 'vue-router'
import NoteListView from '../views/NoteListView.vue'
import AIChatView from '../views/AIChatView.vue'
import DashboardView from '../views/DashboardView.vue'
import HelpView from '../views/HelpView.vue'
import ReviewView from '../views/ReviewView.vue'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', redirect: '/notes' },
    { path: '/notes', name: 'notes', component: NoteListView, meta: { title: '错题集' } },
    { path: '/review', name: 'review', component: ReviewView, meta: { title: '复习' } },
    { path: '/chat', name: 'chat', component: AIChatView, meta: { title: 'AI 答疑' } },
    { path: '/dashboard', name: 'dashboard', component: DashboardView, meta: { title: '数据看板' } },
    { path: '/help', name: 'help', component: HelpView, meta: { title: '帮助' } },
    { path: '/:pathMatch(.*)*', redirect: '/notes' },
  ],
})

export default router
