import { createRouter, createWebHistory } from 'vue-router';
import { authState, refreshAuth } from '../stores/auth';
import LoginView from '../views/LoginView.vue';
import StaffLayout from '../views/StaffLayout.vue';
import QueueView from '../views/QueueView.vue';
import IntakeView from '../views/IntakeView.vue';
import PickupView from '../views/PickupView.vue';
import SearchView from '../views/SearchView.vue';
import PublicTrackView from '../views/PublicTrackView.vue';

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', redirect: '/staff/queue' },
    { path: '/login', component: LoginView },
    { path: '/track', component: PublicTrackView },
    {
      path: '/staff',
      component: StaffLayout,
      meta: { requiresStaff: true },
      children: [
        { path: '', redirect: '/staff/queue' },
        { path: 'queue', component: QueueView },
        { path: 'intake', component: IntakeView },
        { path: 'pickup', component: PickupView },
        { path: 'search', component: SearchView },
      ],
    },
    { path: '/:pathMatch(.*)*', redirect: '/track' },
  ],
});

router.beforeEach(async (to) => {
  if (to.meta.requiresStaff) {
    if (!authState.checked) {
      await refreshAuth();
    }
    if (!authState.staff) {
      return '/login';
    }
  }
  return true;
});
