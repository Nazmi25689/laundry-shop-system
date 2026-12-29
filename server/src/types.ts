export type StaffRole = 'MANAGER' | 'CLERK';

export type OrderStatus =
  | 'RECEIVED'
  | 'WASHING'
  | 'READY'
  | 'PICKED_UP'
  | 'ON_HOLD'
  | 'EXCEPTION_CLOSED';

export type ItemStatus =
  | 'RECEIVED'
  | 'WASHING'
  | 'READY'
  | 'PICKED_UP'
  | 'EXCEPTION_CLOSED';

export type IssueKind = 'DAMAGED' | 'MISSING';

export type TransitionAction = 'START_WASH' | 'MARK_READY' | 'REWASH' | 'MOVE_RACK';

export type ResolveIssueAction = 'RESUME' | 'CLOSE_EXCEPTION';

export type LogAction =
  | 'RECEIVE'
  | 'START_WASH'
  | 'MARK_READY'
  | 'REWASH'
  | 'MOVE_RACK'
  | 'REPORT_ISSUE'
  | 'RESUME'
  | 'CLOSE_EXCEPTION'
  | 'PICKUP'
  | 'REISSUE_CODE';

export type OrderView = 'today' | 'all' | 'ready' | 'overdue' | 'completed';

export interface StaffUserRow {
  tenant_id: string;
  id: string;
  username: string;
  display_name: string;
  password_hash: string;
  role: StaffRole;
  is_active: boolean;
  created_at: Date | string;
}

export interface OrderRow {
  tenant_id: string;
  id: string;
  order_no: string;
  customer_id: string;
  customer_name: string;
  created_by: string;
  received_at: Date | string;
  amount_fen: number;
  expected_pickup_date: Date | string;
  note: string | null;
  status: OrderStatus;
  version: number;
  ready_at: Date | string | null;
  picked_up_at: Date | string | null;
  picked_up_by: string | null;
  pickup_code_mac: Buffer | Uint8Array | null;
  create_request_id: string;
  create_fingerprint: Buffer | Uint8Array;
  storage_terms: string | null;
  agreement_note: string | null;
  dispute_terms: string | null;
}

export interface OrderItemRow {
  tenant_id: string;
  id: string;
  order_id: string;
  item_no: number;
  garment_type: string;
  brand: string | null;
  note: string | null;
  color: string | null;
  service_type: string | null;
  existing_damage: string | null;
  accessories: string | null;
  tag_no: string | null;
  rack_no: string | null;
  status: ItemStatus;
  issue_kind: IssueKind | null;
  issue_note: string | null;
}

export interface OrderStatusLogRow {
  tenant_id: string;
  id: string;
  order_id: string;
  item_id: string;
  actor_id: string;
  occurred_at: Date | string;
  action: LogAction;
  order_version: number;
  from_status: ItemStatus | null;
  to_status: ItemStatus;
  from_issue: IssueKind | null;
  to_issue: IssueKind | null;
  from_order_status: OrderStatus | null;
  to_order_status: OrderStatus;
  reason: string | null;
  from_rack_no: string | null;
  to_rack_no: string | null;
  resolution_kind: string | null;
  actor_display_name?: string;
  item_no?: number;
}

export interface OrderItemPhotoRow {
  tenant_id: string;
  id: string;
  order_id: string;
  item_id: string;
  storage_key: string;
  mime_type: 'image/jpeg' | 'image/png' | 'image/webp';
  size_bytes: number;
  garment_detail: string;
  watermark_text: string;
  taken_at: Date | string;
  created_by: string;
  created_at: Date | string;
}

export interface SessionData {
  sessionId: string;
  tenantId: string;
  staffId: string;
  role: StaffRole;
  createdAt: number;
}
