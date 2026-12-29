import { createRouter, createWebHistory } from 'vue-router';
import HomeTilesView from '../views/HomeTilesView.vue';
import StaffLayout from '../views/StaffLayout.vue';
import QueueView from '../views/QueueView.vue';
import IntakeView from '../views/IntakeView.vue';
import PickupView from '../views/PickupView.vue';
import SearchView from '../views/SearchView.vue';

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', component: HomeTilesView },
    {
      path: '/staff',
      component: StaffLayout,
      children: [
        { path: '', redirect: '/' },
        { path: 'queue', component: QueueView },
        { path: 'intake', component: IntakeView },
        { path: 'pickup', component: PickupView },
        { path: 'search', component: SearchView },
      ],
    },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
});
