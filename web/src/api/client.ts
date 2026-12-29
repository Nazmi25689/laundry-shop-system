export interface ApiErrorPayload {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: Record<string, unknown>;

  constructor(status: number, code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface StaffProfile {
  id: string;
  username: string;
  display_name: string;
  role: 'MANAGER' | 'CLERK';
}

export interface OrderPhotoMeta {
  id: string;
  mime_type: string;
  size_bytes: number;
  garment_detail: string;
  watermark_text: string;
  taken_at: string;
  created_at: string;
  file_url: string;
}

export interface OrderItemDetail {
  id: string;
  item_no: number;
  garment_type: string;
  note: string | null;
  color: string | null;
  service_type: string | null;
  existing_damage: string | null;
  accessories: string | null;
  tag_no: string | null;
  rack_no: string | null;
  status: 'RECEIVED' | 'WASHING' | 'READY' | 'PICKED_UP' | 'EXCEPTION_CLOSED';
  issue_kind: 'DAMAGED' | 'MISSING' | null;
  issue_note: string | null;
  photos?: OrderPhotoMeta[];
}

export interface OrderAllowedActions {
  start_wash_item_ids: string[];
  mark_ready_item_ids: string[];
  rewash_item_ids: string[];
  move_rack_item_ids: string[];
  can_pickup: boolean;
}

export interface OrderSummary {
  id: string;
  order_no: string;
  customer_name: string;
  phone: string;
  amount_fen: number;
  amount_label: string;
  status: 'RECEIVED' | 'WASHING' | 'READY' | 'PICKED_UP' | 'ON_HOLD' | 'EXCEPTION_CLOSED';
  version: number;
  received_at: string;
  expected_pickup_date: string;
  ready_at: string | null;
  picked_up_at: string | null;
  overdue_days: number;
  item_count: number;
  ready_count: number;
  deliverable_count: number;
  exception_closed_count: number;
  rack_nos: string[];
  allowed_actions: OrderAllowedActions;
}

export interface OrderTimelineGroup {
  order_version: number;
  action: string;
  actor_id: string;
  actor_name: string;
  occurred_at: string;
  from_order_status: string | null;
  to_order_status: string;
  reason: string | null;
  resolution_kind: string | null;
  item_nos: number[];
  entries: Array<{
    item_id: string;
    item_no: number;
    from_status: string | null;
    to_status: string;
    from_rack_no: string | null;
    to_rack_no: string | null;
    from_issue: string | null;
    to_issue: string | null;
  }>;
}

export interface OrderDetail extends OrderSummary {
  note: string | null;
  storage_terms: string | null;
  agreement_note: string | null;
  dispute_terms: string | null;
  picked_up_by: string | null;
  can_pickup: boolean;
  items: OrderItemDetail[];
  timeline: OrderTimelineGroup[];
  raw_log_count: number;
}

export interface PickupPreview {
  order_id: string;
  order_no: string;
  customer_name: string;
  phone_last4: string;
  status: string;
  version: number;
  can_pickup: boolean;
  overdue_days: number;
  exception_closed_count: number;
  deliverable_items: Array<{
    id: string;
    item_no: number;
    garment_type: string;
    color: string | null;
    rack_no: string | null;
    existing_damage: string | null;
    accessories: string | null;
    status: string;
    issue_kind: string | null;
  }>;
}

export interface PublicOrderLookupResult {
  order_no: string;
  status: 'RECEIVED' | 'WASHING' | 'READY' | 'PICKED_UP' | 'ON_HOLD' | 'EXCEPTION_CLOSED';
  status_label: string;
  item_count: number;
  ready_count: number;
  deliverable_count: number;
  exception_closed_count: number;
  expected_pickup_date: string;
  can_pickup: boolean;
  picked_up_at: string | null;
  items: Array<{
    item_no: number;
    garment_type: string;
    status: string;
    status_label: string;
  }>;
}

export interface AiNoteTagResponse {
  source: 'deterministic_rules' | 'llm' | 'fallback_manual';
  suggestions: Array<{
    temp_item_no: number;
    tags: string[];
    existing_damage: string[];
    accessories: string[];
    evidence_snippets: string[];
  }>;
  needs_confirmation: Array<{
    topic: string;
    question: string;
    evidence_snippet: string;
  }>;
  raw_text: string;
  warning?: string;
}

async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(init.headers || {}),
      },
      ...init,
    });
  } catch {
    throw new ApiClientError(0, 'NETWORK_ERROR', '网络连接中断，当前操作尚未提交成功，请恢复网络后重试');
  }

  let data: unknown = null;
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    data = await res.json();
  }

  if (!res.ok) {
    const errObj = (data as { error?: ApiErrorPayload } | null)?.error;
    throw new ApiClientError(
      res.status,
      errObj?.code || 'UNKNOWN_ERROR',
      errObj?.message || `请求失败 (${res.status})`,
      errObj?.details,
    );
  }

  return data as T;
}

export const api = {
  login(username: string, password: string) {
    return apiFetch<{ staff: StaffProfile }>('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
  },
  me() {
    return apiFetch<{ staff: StaffProfile }>('/api/v1/auth/me', { method: 'GET' });
  },
  logout() {
    return apiFetch<{ ok: boolean }>('/api/v1/auth/logout', { method: 'POST' });
  },
  createOrder(payload: Record<string, unknown>) {
    return apiFetch<{
      id: string;
      order_no: string;
      customer_name: string;
      phone: string;
      amount_fen: number;
      expected_pickup_date: string;
      status: string;
      version: number;
      pickup_code: string;
      items: OrderItemDetail[];
    }>('/api/v1/staff/orders', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  listOrders(view: 'today' | 'ready' | 'overdue', carryOver = false) {
    const qs = new URLSearchParams({ view });
    if (view === 'today' && carryOver) qs.set('carry_over', 'true');
    return apiFetch<{
      view: string;
      carry_over: boolean;
      total: number;
      orders: OrderSummary[];
    }>(`/api/v1/staff/orders?${qs.toString()}`);
  },
  searchOrders(body: { keyword?: string; phone?: string; order_no?: string }) {
    return apiFetch<{
      customer_profile: { name: string; phone: string } | null;
      total: number;
      orders: OrderSummary[];
    }>('/api/v1/staff/orders/search', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },
  getOrderDetail(orderId: string) {
    return apiFetch<OrderDetail>(`/api/v1/staff/orders/${orderId}`);
  },
  transitionItems(
    orderId: string,
    payload: {
      action: 'START_WASH' | 'MARK_READY' | 'REWASH' | 'MOVE_RACK';
      item_ids: string[];
      version: number;
      rack_no?: string;
      reason?: string;
    },
  ) {
    return apiFetch<{ id: string; status: string; version: number }>(
      `/api/v1/staff/orders/${orderId}/transitions`,
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },
  reportIssue(
    orderId: string,
    payload: { item_id: string; issue_kind: 'DAMAGED' | 'MISSING'; reason: string; version: number },
  ) {
    return apiFetch<{ id: string; status: string; version: number }>(
      `/api/v1/staff/orders/${orderId}/issues`,
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },
  resolveIssue(
    orderId: string,
    payload: {
      item_id: string;
      action: 'RESUME' | 'CLOSE_EXCEPTION';
      reason: string;
      resolution_kind?: string;
      version: number;
    },
  ) {
    return apiFetch<{ id: string; status: string; version: number }>(
      `/api/v1/staff/orders/${orderId}/issues/resolve`,
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },
  previewPickup(pickupCode: string) {
    return apiFetch<PickupPreview>('/api/v1/staff/pickups/preview', {
      method: 'POST',
      body: JSON.stringify({ pickup_code: pickupCode }),
    });
  },
  confirmPickup(
    orderId: string,
    payload: { pickup_code: string; version: number; item_ids: string[] },
  ) {
    return apiFetch<{
      id: string;
      order_no: string;
      status: string;
      version: number;
      picked_up_count: number;
      picked_up_at: string;
    }>(`/api/v1/staff/orders/${orderId}/pickup`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  confirmPickupDirect(
    orderId: string,
    payload: { version: number; item_ids: string[] },
  ) {
    return apiFetch<{
      id: string;
      order_no: string;
      status: string;
      version: number;
      picked_up_count: number;
      picked_up_at: string;
    }>(`/api/v1/staff/orders/${orderId}/pickup-direct`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  reissuePickupCode(orderId: string, payload: { reason: string; version: number }) {
    return apiFetch<{ id: string; order_no: string; version: number; pickup_code: string }>(
      `/api/v1/staff/orders/${orderId}/pickup-code/reissue`,
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },
  uploadItemPhoto(
    orderId: string,
    itemId: string,
    payload: {
      image_base64: string;
      garment_detail: string;
      watermark_text: string;
      taken_at: string;
    },
  ) {
    return apiFetch<OrderPhotoMeta>(
      `/api/v1/staff/orders/${orderId}/items/${itemId}/photos`,
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },
  deleteItemPhoto(orderId: string, itemId: string, photoId: string) {
    return apiFetch<{ ok: boolean }>(
      `/api/v1/staff/orders/${orderId}/items/${itemId}/photos/${photoId}`,
      { method: 'DELETE' },
    );
  },
  aiNoteTags(items: Array<{ temp_item_no: number; garment_type: string }>, text: string) {
    return apiFetch<AiNoteTagResponse>('/api/v1/staff/ai/note-tags', {
      method: 'POST',
      body: JSON.stringify({ items, text }),
    });
  },
  publicLookup(payload: {
    order_no?: string;
    phone_last4?: string;
    phone?: string;
    pickup_code?: string;
  }) {
    return apiFetch<PublicOrderLookupResult>('/api/v1/public/orders/lookup', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
};
