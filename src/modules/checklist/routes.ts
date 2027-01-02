import type { RouteRecordRaw } from 'vue-router';

export const checklistRoutes: RouteRecordRaw[] = [
  {
    path: '/checklist',
    name: 'checklist',
    component: () => import('./pages/ModuleListPage.vue'),
    meta: { view: 'Daily Checklist', moduleId: 'checklist' },
  },
];
