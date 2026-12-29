import { reactive } from 'vue';
import { api, type StaffProfile } from '../api/client';

export const authState = reactive<{
  staff: StaffProfile | null;
  checked: boolean;
}>({
  staff: null,
  checked: false,
});

export async function refreshAuth(): Promise<StaffProfile | null> {
  try {
    const res = await api.me();
    authState.staff = res.staff;
  } catch {
    authState.staff = null;
  } finally {
    authState.checked = true;
  }
  return authState.staff;
}

export async function loginStaff(username: string, password: string): Promise<StaffProfile> {
  const res = await api.login(username, password);
  authState.staff = res.staff;
  authState.checked = true;
  return res.staff;
}

export async function logoutStaff(): Promise<void> {
  try {
    await api.logout();
  } finally {
    authState.staff = null;
    authState.checked = true;
  }
}
