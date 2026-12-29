import type { ItemStatus, OrderItemRow, OrderStatus, TransitionAction } from '../types.js';
import { Errors } from '../errors.js';

export const TERMINAL_ORDER_STATUSES: ReadonlySet<OrderStatus> = new Set([
  'PICKED_UP',
  'EXCEPTION_CLOSED',
]);

export const TERMINAL_ITEM_STATUSES: ReadonlySet<ItemStatus> = new Set([
  'PICKED_UP',
  'EXCEPTION_CLOSED',
]);

export interface ItemTransitionResult {
  nextStatus: ItemStatus;
  nextRackNo: string | null;
}

/**
 * Validate a single item transition deterministically.
 */
export function validateItemTransition(
  item: OrderItemRow,
  action: TransitionAction,
  options: { rackNo?: string | null; reason?: string | null },
): ItemTransitionResult {
  if (item.issue_kind !== null) {
    throw Errors.orderOnHold(`第 ${item.item_no} 件处于异常挂起状态，请先由店长处理`);
  }
  if (TERMINAL_ITEM_STATUSES.has(item.status)) {
    throw Errors.invalidTransition(`第 ${item.item_no} 件已结束，不能执行该操作`);
  }

  const trimmedRack = typeof options.rackNo === 'string' ? options.rackNo.trim() : '';
  const trimmedReason = typeof options.reason === 'string' ? options.reason.trim() : '';

  switch (action) {
    case 'START_WASH': {
      if (trimmedRack || trimmedReason) {
        throw Errors.invalidInput('标记已洗动作不能附带货架号或原因');
      }
      if (item.status !== 'RECEIVED') {
        throw Errors.invalidTransition(`第 ${item.item_no} 件当前不是已收衣状态，不能标记已洗`);
      }
      return { nextStatus: 'WASHING', nextRackNo: null };
    }

    case 'MARK_READY': {
      if (trimmedReason) {
        throw Errors.invalidInput('标记待取动作不能附带原因');
      }
      if (item.status !== 'RECEIVED' && item.status !== 'WASHING') {
        throw Errors.invalidTransition(`第 ${item.item_no} 件当前状态不能标记待取`);
      }
      return {
        nextStatus: 'READY',
        nextRackNo: trimmedRack.length > 0 ? trimmedRack : null,
      };
    }

    case 'REWASH': {
      if (trimmedRack) {
        throw Errors.invalidInput('返洗动作不能指定货架号');
      }
      if (!trimmedReason) {
        throw Errors.invalidInput('返洗必须填写原因');
      }
      if (item.status !== 'READY') {
        throw Errors.invalidTransition(`第 ${item.item_no} 件当前不是待取状态，不能发起返洗`);
      }
      return { nextStatus: 'WASHING', nextRackNo: null };
    }

    case 'MOVE_RACK': {
      if (trimmedReason) {
        throw Errors.invalidInput('移库动作请填写新货架号，不要在原因字段传值');
      }
      if (!trimmedRack) {
        throw Errors.invalidInput('移库必须填写新的挂放位置');
      }
      if (item.status !== 'READY') {
        throw Errors.invalidTransition(`第 ${item.item_no} 件当前不是待取状态，不能移库`);
      }
      if ((item.rack_no || '').trim() === trimmedRack) {
        throw Errors.invalidInput(`第 ${item.item_no} 件当前已在 ${trimmedRack}，请填写不同的位置`);
      }
      return { nextStatus: 'READY', nextRackNo: trimmedRack };
    }

    default:
      throw Errors.invalidInput('不支持的状态变更动作');
  }
}

export interface AggregatedOrderSummary {
  status: OrderStatus;
  deliverableCount: number;
  readyCount: number;
  pickedUpCount: number;
  exceptionClosedCount: number;
  onHoldCount: number;
  canPickup: boolean;
}

/**
 * Deterministic order status aggregation (1A: whole-order pickup).
 */
export function aggregateOrderStatus(items: Pick<OrderItemRow, 'status' | 'issue_kind'>[]): AggregatedOrderSummary {
  const onHoldCount = items.filter((i) => i.issue_kind !== null).length;
  const exceptionClosedCount = items.filter((i) => i.status === 'EXCEPTION_CLOSED').length;
  const deliverable = items.filter((i) => i.status !== 'EXCEPTION_CLOSED');
  const readyCount = deliverable.filter((i) => i.status === 'READY' && i.issue_kind === null).length;
  const pickedUpCount = deliverable.filter((i) => i.status === 'PICKED_UP').length;

  let status: OrderStatus;
  if (onHoldCount > 0) {
    status = 'ON_HOLD';
  } else if (deliverable.length === 0) {
    status = 'EXCEPTION_CLOSED';
  } else if (pickedUpCount === deliverable.length) {
    status = 'PICKED_UP';
  } else if (deliverable.some((i) => i.status === 'RECEIVED')) {
    status = 'RECEIVED';
  } else if (deliverable.some((i) => i.status === 'WASHING')) {
    status = 'WASHING';
  } else {
    status = 'READY';
  }

  const canPickup = status === 'READY' && deliverable.length > 0 && readyCount === deliverable.length;

  return {
    status,
    deliverableCount: deliverable.length,
    readyCount,
    pickedUpCount,
    exceptionClosedCount,
    onHoldCount,
    canPickup,
  };
}

/**
 * Compute currently legal quick actions for an order (for staff UI rendering).
 */
export function computeOrderAllowedActions(items: OrderItemRow[]): {
  start_wash_item_ids: string[];
  mark_ready_item_ids: string[];
  rewash_item_ids: string[];
  move_rack_item_ids: string[];
  can_pickup: boolean;
} {
  const active = items.filter((i) => i.issue_kind === null && !TERMINAL_ITEM_STATUSES.has(i.status));
  const summary = aggregateOrderStatus(items);
  return {
    start_wash_item_ids: active.filter((i) => i.status === 'RECEIVED').map((i) => i.id),
    mark_ready_item_ids: active
      .filter((i) => i.status === 'RECEIVED' || i.status === 'WASHING')
      .map((i) => i.id),
    rewash_item_ids: active.filter((i) => i.status === 'READY').map((i) => i.id),
    move_rack_item_ids: active.filter((i) => i.status === 'READY').map((i) => i.id),
    can_pickup: summary.canPickup,
  };
}
