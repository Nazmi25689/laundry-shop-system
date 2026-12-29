import { createRouter, createWebHashHistory, createWebHistory } from 'vue-router';
import HomeTilesView from '../views/HomeTilesView.vue';
import StaffLayout from '../views/StaffLayout.vue';
import QueueView from '../views/QueueView.vue';
import IntakeView from '../views/IntakeView.vue';
import PickupView from '../views/PickupView.vue';
import BillsView from '../views/BillsView.vue';
import SearchView from '../views/SearchView.vue';

const isFileProtocol = typeof window !== 'undefined' && window.location.protocol === 'file:';

export const router = createRouter({
  history: isFileProtocol ? createWebHashHistory() : createWebHistory(),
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
        { path: 'bills', component: BillsView },
        { path: 'search', component: SearchView },
      ],
    },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
});
