import type { AppConfig } from '../config.js';
import type { DbClient, DbExecutor } from '../db/client.js';
import type { BillingQueryOrderRecord } from '../domain/aiBillingQuery.js';
import type {
  IssueKind,
  OrderItemPhotoRow,
  OrderItemRow,
  OrderRow,
  OrderStatus,
  OrderStatusLogRow,
  OrderView,
  ResolveIssueAction,
  StaffRole,
  TransitionAction,
} from '../types.js';
import { Errors } from '../errors.js';
import {
  computeCreateFingerprint,
  computePickupCodeMac,
  generateOrderNo,
  generatePickupCode,
  generateUuid,
  isValidUuid,
  safeEqualBuffers,
} from '../utils/crypto.js';
import { getPhoneLast4, isValidPhoneLast4, isValidPickupCode, normalizePhone } from '../utils/phone.js';
import {
  calculateOverdueDays,
  formatStoreDate,
  getStoreDayBoundsUtc,
  isValidIsoDate,
} from '../utils/time.js';
import {
  aggregateOrderStatus,
  computeOrderAllowedActions,
  TERMINAL_ITEM_STATUSES,
  TERMINAL_ORDER_STATUSES,
  validateItemTransition,
} from '../domain/stateMachine.js';

const FORBIDDEN_ORDER_FIELDS = new Set([
  'tenant_id',
  'status',
  'version',
  'created_by',
  'received_at',
  'ready_at',
  'picked_up_at',
  'picked_up_by',
  'pickup_code_mac',
  'role',
]);

const ALLOWED_CREATE_FIELDS = new Set([
  'customer_name',
  'phone',
  'items',
  'amount_fen',
  'expected_pickup_date',
  'note',
  'create_request_id',
  'storage_terms',
  'agreement_note',
  'dispute_terms',
]);

export interface CreateOrderItemInput {
  garment_type: string;
  quantity: number;
  brand?: string | null;
  note?: string | null;
  color?: string | null;
  service_type?: string | null;
  existing_damage?: string | null;
  accessories?: string | null;
  tag_no?: string | null;
}

function getPhoneTail4(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  return digits.slice(-4).padStart(4, '0');
}

function cleanOptionalText(val: unknown, maxLen: number, fieldLabel: string): string | null {
  if (val === undefined || val === null) return null;
  if (typeof val !== 'string') {
    throw Errors.invalidInput(`${fieldLabel}必须是文本`);
  }
  const trimmed = val.trim();
  if (!trimmed) return null;
  if (trimmed.length > maxLen) {
    throw Errors.invalidInput(`${fieldLabel}不能超过 ${maxLen} 个字符`);
  }
  return trimmed;
}

function toIso(value: Date | string | null): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export class OrderService {
  constructor(
    private readonly db: DbClient,
    private readonly config: AppConfig,
  ) {}

  private now(): Date {
    return this.config.nowProvider();
  }

  public async createOrder(
    tenantId: string,
    actorId: string,
    rawBody: Record<string, unknown>,
  ) {
    if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
      throw Errors.invalidInput('请求体不能为空');
    }

    for (const key of Object.keys(rawBody)) {
      if (FORBIDDEN_ORDER_FIELDS.has(key) || !ALLOWED_CREATE_FIELDS.has(key)) {
        throw Errors.invalidInput(`不允许提交字段: ${key}`);
      }
    }

    const customerName =
      typeof rawBody.customer_name === 'string' ? rawBody.customer_name.trim() : '';
    if (!customerName || customerName.length > 64) {
      throw Errors.invalidInput('顾客姓名必填且不超过 64 字');
    }

    const phone = normalizePhone(rawBody.phone);
    if (!phone) {
      throw Errors.invalidInput('请输入有效的完整手机号');
    }

    const amountFen = rawBody.amount_fen;
    if (
      typeof amountFen !== 'number' ||
      !Number.isInteger(amountFen) ||
      amountFen < 0 ||
      amountFen > 100_000_000
    ) {
      throw Errors.invalidInput('应收金额必须是非负整数分');
    }

    const expectedPickupDate =
      typeof rawBody.expected_pickup_date === 'string'
        ? rawBody.expected_pickup_date.trim()
        : '';
    if (!isValidIsoDate(expectedPickupDate)) {
      throw Errors.invalidInput('预计取衣日期格式必须为 YYYY-MM-DD');
    }
    const now = this.now();
    const todayStr = formatStoreDate(now);
    if (expectedPickupDate < todayStr) {
      throw Errors.invalidInput('预计取衣日期不得早于收衣当天');
    }

    const createRequestId = rawBody.create_request_id;
    if (!isValidUuid(createRequestId)) {
      throw Errors.invalidInput('create_request_id 必须是合法的 UUID');
    }

    if (!Array.isArray(rawBody.items) || rawBody.items.length === 0) {
      throw Errors.invalidInput('至少需要登记一件衣物');
    }
    if (rawBody.items.length > 50) {
      throw Errors.invalidInput('单次最多提交 50 行衣物明细');
    }

    const normalizedItems: CreateOrderItemInput[] = [];
    let totalPieces = 0;

    for (let idx = 0; idx < rawBody.items.length; idx++) {
      const row = rawBody.items[idx] as Record<string, unknown>;
      if (!row || typeof row !== 'object' || Array.isArray(row)) {
        throw Errors.invalidInput(`第 ${idx + 1} 行衣物格式错误`);
      }
      const garmentType =
        typeof row.garment_type === 'string' ? row.garment_type.trim() : '';
      if (!garmentType || garmentType.length > 64) {
        throw Errors.invalidInput(`第 ${idx + 1} 行衣物类型必填且不超过 64 字`);
      }
      const qty = row.quantity;
      if (typeof qty !== 'number' || !Number.isInteger(qty) || qty < 1 || qty > 50) {
        throw Errors.invalidInput('件数必须是正整数');
      }
      const tagNo = cleanOptionalText(row.tag_no, 64, '实物标签号');
      if (tagNo && qty !== 1) {
        throw Errors.invalidInput('填写实物标签号时，该行数量只能为 1');
      }
      totalPieces += qty;
      if (totalPieces > 200) {
        throw Errors.invalidInput('单笔订单总件数不能超过 200 件');
      }
      normalizedItems.push({
        garment_type: garmentType,
        quantity: qty,
        brand: cleanOptionalText(row.brand, 64, '品牌'),
        note: cleanOptionalText(row.note, 500, '衣物备注'),
        color: cleanOptionalText(row.color, 32, '颜色'),
        service_type: cleanOptionalText(row.service_type, 32, '服务类型'),
        existing_damage: cleanOptionalText(row.existing_damage, 500, '原有破损'),
        accessories: cleanOptionalText(row.accessories, 200, '附件'),
        tag_no: tagNo,
      });
    }

    const note = cleanOptionalText(rawBody.note, 1000, '整单备注');
    const storageTerms = cleanOptionalText(rawBody.storage_terms, 1000, '保管条款');
    const agreementNote = cleanOptionalText(rawBody.agreement_note, 1000, '双方约定');
    const disputeTerms = cleanOptionalText(rawBody.dispute_terms, 1000, '争议条款');

    const fingerprint = computeCreateFingerprint(this.config.hmacSecret, {
      customer_name: customerName,
      phone,
      amount_fen: amountFen,
      expected_pickup_date: expectedPickupDate,
      note,
      storage_terms: storageTerms,
      agreement_note: agreementNote,
      dispute_terms: disputeTerms,
      items: normalizedItems,
    });

    return this.db.withTransaction(async (tx) => {
      // Idempotency check
      const dupRes = await tx.query<Pick<OrderRow, 'id' | 'order_no' | 'created_by' | 'create_fingerprint'>>(
        `SELECT id, order_no, created_by, create_fingerprint
         FROM orders
         WHERE tenant_id = $1 AND create_request_id = $2`,
        [tenantId, createRequestId],
      );
      if (dupRes.rows.length > 0) {
        const existing = dupRes.rows[0];
        if (
          existing.created_by === actorId &&
          safeEqualBuffers(existing.create_fingerprint, fingerprint)
        ) {
          throw Errors.duplicateCreate('已有相同创建请求，请查看原单', {
            order_id: existing.id,
            order_no: existing.order_no,
          });
        }
        throw Errors.duplicateCreate('重复的创建请求号，内容不一致');
      }

      // Upsert customer
      const custRes = await tx.query<{ id: string }>(
        `SELECT id FROM customers WHERE tenant_id = $1 AND phone = $2`,
        [tenantId, phone],
      );
      let customerId: string;
      if (custRes.rows.length > 0) {
        customerId = custRes.rows[0].id;
      } else {
        customerId = generateUuid();
        await tx.query(
          `INSERT INTO customers (tenant_id, id, name, phone, created_at)
           VALUES ($1, $2, $3, $4, $5)`,
          [tenantId, customerId, customerName, phone, now],
        );
      }

      // Allocate unique order_no and pickup_code_mac
      const orderNo = await this.allocateUniqueOrderNo(tx, tenantId);
      const { pickupCode, pickupCodeMac } = await this.allocateUniquePickupCode(tx, tenantId);

      const orderId = generateUuid();
      await tx.query(
        `INSERT INTO orders (
           tenant_id, id, order_no, customer_id, customer_name, created_by,
           received_at, amount_fen, expected_pickup_date, note, status, version,
           ready_at, picked_up_at, picked_up_by, pickup_code_mac,
           create_request_id, create_fingerprint,
           storage_terms, agreement_note, dispute_terms
         ) VALUES (
           $1, $2, $3, $4, $5, $6,
           $7, $8, $9, $10, 'RECEIVED', 1,
           NULL, NULL, NULL, $11,
           $12, $13,
           $14, $15, $16
         )`,
        [
          tenantId,
          orderId,
          orderNo,
          customerId,
          customerName,
          actorId,
          now,
          amountFen,
          expectedPickupDate,
          note,
          pickupCodeMac,
          createRequestId,
          fingerprint,
          storageTerms,
          agreementNote,
          disputeTerms,
        ],
      );

      // Expand items and insert initial RECEIVE logs
      const createdItems: OrderItemRow[] = [];
      let itemNo = 1;
      for (const spec of normalizedItems) {
        for (let q = 0; q < spec.quantity; q++) {
          const itemId = generateUuid();
          await tx.query(
            `INSERT INTO order_items (
               tenant_id, id, order_id, item_no, garment_type, brand, note,
               color, service_type, existing_damage, accessories, tag_no,
               rack_no, status, issue_kind, issue_note
             ) VALUES (
               $1, $2, $3, $4, $5, $6, $7,
               $8, $9, $10, $11, $12,
               NULL, 'RECEIVED', NULL, NULL
             )`,
            [
              tenantId,
              itemId,
              orderId,
              itemNo,
              spec.garment_type,
              spec.brand ?? null,
              spec.note ?? null,
              spec.color ?? null,
              spec.service_type ?? null,
              spec.existing_damage ?? null,
              spec.accessories ?? null,
              spec.tag_no ?? null,
            ],
          );

          await tx.query(
            `INSERT INTO order_status_logs (
               tenant_id, id, order_id, item_id, actor_id, occurred_at,
               action, order_version, from_status, to_status,
               from_issue, to_issue, from_order_status, to_order_status,
               reason, from_rack_no, to_rack_no, resolution_kind
             ) VALUES (
               $1, $2, $3, $4, $5, $6,
               'RECEIVE', 1, NULL, 'RECEIVED',
               NULL, NULL, NULL, 'RECEIVED',
               NULL, NULL, NULL, NULL
             )`,
            [tenantId, generateUuid(), orderId, itemId, actorId, now],
          );

          createdItems.push({
            tenant_id: tenantId,
            id: itemId,
            order_id: orderId,
            item_no: itemNo,
            garment_type: spec.garment_type,
            brand: spec.brand ?? null,
            note: spec.note ?? null,
            color: spec.color ?? null,
            service_type: spec.service_type ?? null,
            existing_damage: spec.existing_damage ?? null,
            accessories: spec.accessories ?? null,
            tag_no: spec.tag_no ?? null,
            rack_no: null,
            status: 'RECEIVED',
            issue_kind: null,
            issue_note: null,
          });
          itemNo++;
        }
      }

      return {
        id: orderId,
        order_no: orderNo,
        customer_name: customerName,
        phone,
        amount_fen: amountFen,
        amount_label: 'receivable',
        expected_pickup_date: expectedPickupDate,
        received_at: now.toISOString(),
        status: 'RECEIVED' as OrderStatus,
        version: 1,
        pickup_code: pickupCode,
        items: createdItems.map((i) => ({
          id: i.id,
          item_no: i.item_no,
          garment_type: i.garment_type,
          brand: i.brand,
          color: i.color,
          service_type: i.service_type,
          existing_damage: i.existing_damage,
          accessories: i.accessories,
          tag_no: i.tag_no,
          note: i.note,
          rack_no: i.rack_no,
          status: i.status,
          issue_kind: i.issue_kind,
          issue_note: i.issue_note,
        })),
      };
    });
  }

  public async listOrders(
    tenantId: string,
    params: { view: OrderView; carryOver: boolean; limit: number; offset: number },
  ) {
    const now = this.now();
    const todayStr = formatStoreDate(now);
    const { startUtc, endUtc } = getStoreDayBoundsUtc(todayStr);

    let rows: Array<OrderRow & { phone: string }> = [];

    if (params.view === 'today') {
      if (params.carryOver) {
        const res = await this.db.query<OrderRow & { phone: string }>(
          `SELECT o.*, c.phone
           FROM orders o
           JOIN customers c ON c.tenant_id = o.tenant_id AND c.id = o.customer_id
           WHERE o.tenant_id = $1
             AND o.received_at < $2
             AND o.status IN ('RECEIVED', 'WASHING', 'ON_HOLD')
           ORDER BY o.received_at ASC`,
          [tenantId, startUtc],
        );
        rows = res.rows;
      } else {
        const res = await this.db.query<OrderRow & { phone: string }>(
          `SELECT o.*, c.phone
           FROM orders o
           JOIN customers c ON c.tenant_id = o.tenant_id AND c.id = o.customer_id
           WHERE o.tenant_id = $1
             AND o.received_at >= $2
             AND o.received_at < $3
           ORDER BY o.received_at DESC`,
          [tenantId, startUtc, endUtc],
        );
        rows = [...res.rows].sort((a, b) => {
          const aDone = a.status === 'PICKED_UP' || a.status === 'EXCEPTION_CLOSED' ? 1 : 0;
          const bDone = b.status === 'PICKED_UP' || b.status === 'EXCEPTION_CLOSED' ? 1 : 0;
          if (aDone !== bDone) return aDone - bDone;
          return getPhoneTail4(a.phone).localeCompare(getPhoneTail4(b.phone));
        });
      }
    } else if (params.view === 'all') {
      const res = await this.db.query<OrderRow & { phone: string }>(
        `SELECT o.*, c.phone
         FROM orders o
         JOIN customers c ON c.tenant_id = o.tenant_id AND c.id = o.customer_id
         WHERE o.tenant_id = $1
           AND o.status NOT IN ('PICKED_UP', 'EXCEPTION_CLOSED')
         ORDER BY o.received_at DESC`,
        [tenantId],
      );
      rows = [...res.rows].sort((a, b) =>
        getPhoneTail4(a.phone).localeCompare(getPhoneTail4(b.phone)),
      );
    } else if (params.view === 'ready' || params.view === 'overdue') {
      const res = await this.db.query<OrderRow & { phone: string }>(
        `SELECT o.*, c.phone
         FROM orders o
         JOIN customers c ON c.tenant_id = o.tenant_id AND c.id = o.customer_id
         WHERE o.tenant_id = $1
           AND o.status = 'READY'
         ORDER BY o.ready_at ASC, o.received_at ASC`,
        [tenantId],
      );
      if (params.view === 'overdue') {
        rows = res.rows.filter(
          (r) => calculateOverdueDays(r.status, r.expected_pickup_date, r.ready_at, now) >= 1,
        );
      } else {
        // Put overdue orders first inside the ready list so staff notice them immediately
        rows = [...res.rows].sort((a, b) => {
          const oa = calculateOverdueDays(a.status, a.expected_pickup_date, a.ready_at, now);
          const ob = calculateOverdueDays(b.status, b.expected_pickup_date, b.ready_at, now);
          if (oa !== ob) return ob - oa;
          return 0;
        });
      }
    } else if (params.view === 'completed') {
      const res = await this.db.query<OrderRow & { phone: string }>(
        `SELECT o.*, c.phone
         FROM orders o
         JOIN customers c ON c.tenant_id = o.tenant_id AND c.id = o.customer_id
         WHERE o.tenant_id = $1
           AND o.status IN ('PICKED_UP', 'EXCEPTION_CLOSED')
         ORDER BY COALESCE(o.picked_up_at, o.received_at) DESC`,
        [tenantId],
      );
      rows = res.rows;
    }

    const total = rows.length;
    const sliced = rows.slice(params.offset, params.offset + params.limit);
    const summaries = await this.hydrateOrderSummaries(tenantId, sliced, now);

    return {
      view: params.view,
      carry_over: params.carryOver,
      total,
      next_cursor: params.offset + sliced.length < total ? String(params.offset + sliced.length) : null,
      orders: summaries,
    };
  }

  public async getBillingStats(
    tenantId: string,
    range: 'today' | 'week' | 'month' | 'all',
  ) {
    const now = this.now();
    const todayStr = formatStoreDate(now);
    const { startUtc: todayStartUtc, endUtc: todayEndUtc } = getStoreDayBoundsUtc(todayStr);

    let rows: Array<OrderRow & { phone: string }> = [];

    if (range === 'all') {
      const res = await this.db.query<OrderRow & { phone: string }>(
        `SELECT o.*, c.phone
         FROM orders o
         JOIN customers c ON c.tenant_id = o.tenant_id AND c.id = o.customer_id
         WHERE o.tenant_id = $1
         ORDER BY o.received_at DESC`,
        [tenantId],
      );
      rows = res.rows;
    } else {
      let startUtc = todayStartUtc;
      if (range === 'week') {
        const [y, m, d] = todayStr.split('-').map(Number);
        const dt = new Date(Date.UTC(y, m - 1, d - 6));
        const startDateStr = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
        startUtc = getStoreDayBoundsUtc(startDateStr).startUtc;
      } else if (range === 'month') {
        const monthStartStr = `${todayStr.slice(0, 7)}-01`;
        startUtc = getStoreDayBoundsUtc(monthStartStr).startUtc;
      }
      const res = await this.db.query<OrderRow & { phone: string }>(
        `SELECT o.*, c.phone
         FROM orders o
         JOIN customers c ON c.tenant_id = o.tenant_id AND c.id = o.customer_id
         WHERE o.tenant_id = $1
           AND o.received_at >= $2
           AND o.received_at < $3
         ORDER BY o.received_at DESC`,
        [tenantId, startUtc, todayEndUtc],
      );
      rows = res.rows;
    }

    const orderIds = rows.map((r) => r.id);
    const itemsRes =
      orderIds.length > 0
        ? await this.db.query<OrderItemRow>(
            `SELECT * FROM order_items
             WHERE tenant_id = $1 AND order_id = ANY($2::uuid[])`,
            [tenantId, orderIds],
          )
        : { rows: [] as OrderItemRow[] };

    const itemsByOrder = new Map<string, OrderItemRow[]>();
    const garmentCounts = new Map<string, number>();
    const brandCounts = new Map<string, number>();

    for (const item of itemsRes.rows) {
      const arr = itemsByOrder.get(item.order_id) || [];
      arr.push(item);
      itemsByOrder.set(item.order_id, arr);

      garmentCounts.set(item.garment_type, (garmentCounts.get(item.garment_type) || 0) + 1);
      if (item.brand && item.brand.trim()) {
        const b = item.brand.trim();
        brandCounts.set(b, (brandCounts.get(b) || 0) + 1);
      }
    }

    let totalAmountFen = 0;
    let settledOrders = 0;
    let settledAmountFen = 0;
    let openOrders = 0;
    let openAmountFen = 0;
    let totalItems = 0;

    const dailyMap = new Map<
      string,
      {
        date: string;
        order_count: number;
        item_count: number;
        total_amount_fen: number;
        settled_amount_fen: number;
        open_amount_fen: number;
      }
    >();

    for (const o of rows) {
      const isDone = o.status === 'PICKED_UP' || o.status === 'EXCEPTION_CLOSED';
      const itemCount = (itemsByOrder.get(o.id) || []).length;
      const amt = Number(o.amount_fen) || 0;
      totalAmountFen += amt;
      totalItems += itemCount;

      if (isDone) {
        settledOrders++;
        settledAmountFen += amt;
      } else {
        openOrders++;
        openAmountFen += amt;
      }

      const dateKey = formatStoreDate(o.received_at);
      const dayEntry = dailyMap.get(dateKey) || {
        date: dateKey,
        order_count: 0,
        item_count: 0,
        total_amount_fen: 0,
        settled_amount_fen: 0,
        open_amount_fen: 0,
      };
      dayEntry.order_count += 1;
      dayEntry.item_count += itemCount;
      dayEntry.total_amount_fen += amt;
      if (isDone) dayEntry.settled_amount_fen += amt;
      else dayEntry.open_amount_fen += amt;
      dailyMap.set(dateKey, dayEntry);
    }

    const daily = Array.from(dailyMap.values()).sort((a, b) => b.date.localeCompare(a.date));
    const topGarments = Array.from(garmentCounts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 8);
    const topBrands = Array.from(brandCounts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 8);

    const summaries = await this.hydrateOrderSummaries(tenantId, rows.slice(0, 100), now);

    return {
      range,
      summary: {
        total_orders: rows.length,
        total_items: totalItems,
        total_amount_fen: totalAmountFen,
        settled_orders: settledOrders,
        settled_amount_fen: settledAmountFen,
        open_orders: openOrders,
        open_amount_fen: openAmountFen,
        avg_order_fen: rows.length > 0 ? Math.round(totalAmountFen / rows.length) : 0,
      },
      daily,
      top_garments: topGarments,
      top_brands: topBrands,
      orders: summaries,
    };
  }

  public async getBillingQueryData(tenantId: string): Promise<BillingQueryOrderRecord[]> {
    const now = this.now();
    const res = await this.db.query<OrderRow & { phone: string }>(
      `SELECT o.*, c.phone
       FROM orders o
       JOIN customers c ON c.tenant_id = o.tenant_id AND c.id = o.customer_id
       WHERE o.tenant_id = $1
       ORDER BY o.received_at DESC`,
      [tenantId],
    );
    const rows = res.rows;
    if (rows.length === 0) return [];

    const orderIds = rows.map((r) => r.id);
    const itemsRes = await this.db.query<OrderItemRow>(
      `SELECT * FROM order_items
       WHERE tenant_id = $1 AND order_id = ANY($2::uuid[])
       ORDER BY item_no ASC`,
      [tenantId, orderIds],
    );
    const itemsByOrder = new Map<string, OrderItemRow[]>();
    for (const item of itemsRes.rows) {
      const arr = itemsByOrder.get(item.order_id) || [];
      arr.push(item);
      itemsByOrder.set(item.order_id, arr);
    }

    return rows.map((o) => {
      const items = itemsByOrder.get(o.id) || [];
      return {
        id: o.id,
        order_no: o.order_no,
        customer_name: o.customer_name,
        phone: o.phone,
        phone_tail: getPhoneTail4(o.phone),
        amount_fen: Number(o.amount_fen) || 0,
        status: o.status,
        received_at: toIso(o.received_at) || '',
        received_date: formatStoreDate(o.received_at),
        expected_pickup_date: formatStoreDate(o.expected_pickup_date),
        picked_up_at: toIso(o.picked_up_at),
        overdue_days: calculateOverdueDays(o.status, o.expected_pickup_date, o.ready_at, now),
        items: items.map((i) => ({
          garment_type: i.garment_type,
          brand: i.brand ?? null,
          service_type: i.service_type ?? null,
        })),
      };
    });
  }

  public async searchOrders(
    tenantId: string,
    rawBody: Record<string, unknown>,
  ) {
    const hasKeyword = rawBody.keyword !== undefined && rawBody.keyword !== null && String(rawBody.keyword).trim() !== '';
    const hasPhone = rawBody.phone !== undefined && rawBody.phone !== null && String(rawBody.phone).trim() !== '';
    const hasOrderNo = rawBody.order_no !== undefined && rawBody.order_no !== null && String(rawBody.order_no).trim() !== '';

    const limit = Math.min(Math.max(Number(rawBody.limit) || 20, 1), 100);
    const offset = Math.max(Number(rawBody.offset) || 0, 0);
    const now = this.now();

    if (hasKeyword) {
      const kw = String(rawBody.keyword).trim();
      const pattern = `%${kw}%`;
      const res = await this.db.query<OrderRow & { phone: string }>(
        `SELECT o.*, c.phone
         FROM orders o
         JOIN customers c ON c.tenant_id = o.tenant_id AND c.id = o.customer_id
         WHERE o.tenant_id = $1
           AND (
             o.customer_name ILIKE $2
             OR c.name ILIKE $2
             OR c.phone ILIKE $2
             OR o.order_no ILIKE $2
           )
         ORDER BY o.received_at DESC`,
        [tenantId, pattern],
      );
      const total = res.rows.length;
      const sliced = res.rows.slice(offset, offset + limit);
      const summaries = await this.hydrateOrderSummaries(tenantId, sliced, now);
      return {
        customer_profile: null,
        total,
        orders: summaries,
      };
    }

    if (hasPhone === hasOrderNo) {
      throw Errors.invalidInput('请提供搜索关键词、完整手机号或订单号');
    }

    if (hasPhone) {
      const phone = normalizePhone(rawBody.phone);
      if (!phone) {
        throw Errors.invalidInput('请输入有效的完整手机号');
      }
      const custRes = await this.db.query<{ id: string; name: string; phone: string }>(
        `SELECT id, name, phone FROM customers WHERE tenant_id = $1 AND phone = $2`,
        [tenantId, phone],
      );
      const customer = custRes.rows[0] || null;
      if (!customer) {
        return { customer_profile: null, total: 0, orders: [] };
      }

      const ordersRes = await this.db.query<OrderRow & { phone: string }>(
        `SELECT o.*, c.phone
         FROM orders o
         JOIN customers c ON c.tenant_id = o.tenant_id AND c.id = o.customer_id
         WHERE o.tenant_id = $1 AND o.customer_id = $2
         ORDER BY o.received_at DESC`,
        [tenantId, customer.id],
      );
      const total = ordersRes.rows.length;
      const sliced = ordersRes.rows.slice(offset, offset + limit);
      const summaries = await this.hydrateOrderSummaries(tenantId, sliced, now);
      return {
        customer_profile: { name: customer.name, phone: customer.phone },
        total,
        orders: summaries,
      };
    }

    const orderNo = String(rawBody.order_no).trim().toUpperCase();
    const res = await this.db.query<OrderRow & { phone: string }>(
      `SELECT o.*, c.phone
       FROM orders o
       JOIN customers c ON c.tenant_id = o.tenant_id AND c.id = o.customer_id
       WHERE o.tenant_id = $1 AND o.order_no = $2`,
      [tenantId, orderNo],
    );
    const summaries = await this.hydrateOrderSummaries(tenantId, res.rows, now);
    return {
      customer_profile: null,
      total: summaries.length,
      orders: summaries,
    };
  }

  public async getOrderDetail(tenantId: string, orderId: string) {
    if (!isValidUuid(orderId)) {
      throw Errors.notFound();
    }
    const orderRes = await this.db.query<OrderRow & { phone: string }>(
      `SELECT o.*, c.phone
       FROM orders o
       JOIN customers c ON c.tenant_id = o.tenant_id AND c.id = o.customer_id
       WHERE o.tenant_id = $1 AND o.id = $2`,
      [tenantId, orderId],
    );
    const order = orderRes.rows[0];
    if (!order) {
      throw Errors.notFound();
    }

    const [itemsRes, logsRes, photosRes] = await Promise.all([
      this.db.query<OrderItemRow>(
        `SELECT * FROM order_items
         WHERE tenant_id = $1 AND order_id = $2
         ORDER BY item_no ASC`,
        [tenantId, orderId],
      ),
      this.db.query<OrderStatusLogRow>(
        `SELECT l.*, s.display_name AS actor_display_name, i.item_no
         FROM order_status_logs l
         JOIN staff_users s ON s.tenant_id = l.tenant_id AND s.id = l.actor_id
         JOIN order_items i ON i.tenant_id = l.tenant_id AND i.order_id = l.order_id AND i.id = l.item_id
         WHERE l.tenant_id = $1 AND l.order_id = $2
         ORDER BY l.order_version ASC, i.item_no ASC`,
        [tenantId, orderId],
      ),
      this.db.query<OrderItemPhotoRow>(
        `SELECT * FROM order_item_photos
         WHERE tenant_id = $1 AND order_id = $2
         ORDER BY created_at ASC`,
        [tenantId, orderId],
      ),
    ]);

    const items = itemsRes.rows;
    const photosByItem = new Map<string, OrderItemPhotoRow[]>();
    for (const p of photosRes.rows) {
      const list = photosByItem.get(p.item_id) || [];
      list.push(p);
      photosByItem.set(p.item_id, list);
    }

    const now = this.now();
    const agg = aggregateOrderStatus(items);
    const overdueDays = calculateOverdueDays(order.status, order.expected_pickup_date, order.ready_at, now);

    // Group logs by order_version into timeline entries
    const timelineMap = new Map<
      number,
      {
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
    >();

    for (const log of logsRes.rows) {
      let group = timelineMap.get(log.order_version);
      if (!group) {
        group = {
          order_version: log.order_version,
          action: log.action,
          actor_id: log.actor_id,
          actor_name: log.actor_display_name || '',
          occurred_at: toIso(log.occurred_at)!,
          from_order_status: log.from_order_status,
          to_order_status: log.to_order_status,
          reason: log.reason,
          resolution_kind: log.resolution_kind,
          item_nos: [],
          entries: [],
        };
        timelineMap.set(log.order_version, group);
      }
      group.item_nos.push(log.item_no ?? 0);
      group.entries.push({
        item_id: log.item_id,
        item_no: log.item_no ?? 0,
        from_status: log.from_status,
        to_status: log.to_status,
        from_rack_no: log.from_rack_no,
        to_rack_no: log.to_rack_no,
        from_issue: log.from_issue,
        to_issue: log.to_issue,
      });
    }

    return {
      id: order.id,
      order_no: order.order_no,
      customer_name: order.customer_name,
      phone: order.phone,
      amount_fen: order.amount_fen,
      amount_label: 'receivable',
      expected_pickup_date: formatStoreDate(order.expected_pickup_date),
      received_at: toIso(order.received_at),
      ready_at: toIso(order.ready_at),
      picked_up_at: toIso(order.picked_up_at),
      picked_up_by: order.picked_up_by,
      note: order.note,
      storage_terms: order.storage_terms,
      agreement_note: order.agreement_note,
      dispute_terms: order.dispute_terms,
      status: order.status,
      version: order.version,
      overdue_days: overdueDays,
      ready_count: agg.readyCount,
      deliverable_count: agg.deliverableCount,
      exception_closed_count: agg.exceptionClosedCount,
      can_pickup: agg.canPickup,
      allowed_actions: computeOrderAllowedActions(items),
      items: items.map((i) => ({
        id: i.id,
        item_no: i.item_no,
        garment_type: i.garment_type,
        brand: i.brand ?? null,
        note: i.note,
        color: i.color,
        service_type: i.service_type,
        existing_damage: i.existing_damage,
        accessories: i.accessories,
        tag_no: i.tag_no,
        rack_no: i.rack_no,
        status: i.status,
        issue_kind: i.issue_kind,
        issue_note: i.issue_note,
        photos: (photosByItem.get(i.id) || []).map((p) => ({
          id: p.id,
          mime_type: p.mime_type,
          size_bytes: p.size_bytes,
          garment_detail: p.garment_detail,
          watermark_text: p.watermark_text,
          taken_at: toIso(p.taken_at),
          created_at: toIso(p.created_at),
          file_url: `/api/v1/staff/orders/${order.id}/items/${i.id}/photos/${p.id}/file`,
        })),
      })),
      timeline: Array.from(timelineMap.values()),
      raw_log_count: logsRes.rows.length,
    };
  }

  public async transitionItems(
    tenantId: string,
    actorId: string,
    orderId: string,
    rawBody: Record<string, unknown>,
  ) {
    if (!isValidUuid(orderId)) throw Errors.notFound();

    const action = rawBody.action as TransitionAction;
    if (!['START_WASH', 'MARK_READY', 'REWASH', 'MOVE_RACK'].includes(action)) {
      throw Errors.invalidInput('不允许的状态变更动作（核销请使用专用取衣接口）');
    }

    const version = rawBody.version;
    if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
      throw Errors.invalidInput('version 必须是正整数');
    }

    const itemIds = rawBody.item_ids;
    if (!Array.isArray(itemIds) || itemIds.length === 0) {
      throw Errors.invalidInput('请选择至少一件衣物');
    }
    const uniqueIds = new Set<string>();
    for (const id of itemIds) {
      if (!isValidUuid(id)) throw Errors.invalidInput('item_ids 包含非法 ID');
      if (uniqueIds.has(id)) throw Errors.invalidInput('item_ids 不能包含重复 ID');
      uniqueIds.add(id);
    }

    const rackNo = cleanOptionalText(rawBody.rack_no, 32, '货架号');
    const reason = cleanOptionalText(rawBody.reason, 500, '原因');

    const now = this.now();

    return this.db.withTransaction(async (tx) => {
      const orderRes = await tx.query<OrderRow>(
        `SELECT * FROM orders WHERE tenant_id = $1 AND id = $2 FOR UPDATE`,
        [tenantId, orderId],
      );
      const order = orderRes.rows[0];
      if (!order) throw Errors.notFound();
      if (order.version !== version) throw Errors.versionConflict();

      const itemsRes = await tx.query<OrderItemRow>(
        `SELECT * FROM order_items WHERE tenant_id = $1 AND order_id = $2 ORDER BY item_no ASC`,
        [tenantId, orderId],
      );
      const allItems = itemsRes.rows;
      const itemMap = new Map(allItems.map((i) => [i.id, i]));

      // Validate ALL selected items first (atomic all-or-nothing)
      const planned = new Map<string, { item: OrderItemRow; nextStatus: OrderItemRow['status']; nextRackNo: string | null }>();
      for (const id of uniqueIds) {
        const item = itemMap.get(id);
        if (!item) {
          throw Errors.invalidInput('包含不属于本订单的衣物 ID');
        }
        const res = validateItemTransition(item, action, { rackNo, reason });
        planned.set(id, { item, nextStatus: res.nextStatus, nextRackNo: res.nextRackNo });
      }

      const nextItemsSnapshot = allItems.map((item) => {
        const p = planned.get(item.id);
        return p ? { ...item, status: p.nextStatus, rack_no: p.nextRackNo } : item;
      });
      const agg = aggregateOrderStatus(nextItemsSnapshot);
      const nextVersion = order.version + 1;

      // Determine ready_at
      let nextReadyAt: Date | string | null;
      if (agg.status === 'READY') {
        nextReadyAt = order.status === 'READY' && order.ready_at ? order.ready_at : now;
      } else {
        nextReadyAt = null;
      }

      // Apply updates
      for (const p of planned.values()) {
        await tx.query(
          `UPDATE order_items
           SET status = $1, rack_no = $2
           WHERE tenant_id = $3 AND id = $4`,
          [p.nextStatus, p.nextRackNo, tenantId, p.item.id],
        );
      }

      await tx.query(
        `UPDATE orders
         SET status = $1, version = $2, ready_at = $3
         WHERE tenant_id = $4 AND id = $5`,
        [agg.status, nextVersion, nextReadyAt, tenantId, orderId],
      );

      for (const p of planned.values()) {
        await tx.query(
          `INSERT INTO order_status_logs (
             tenant_id, id, order_id, item_id, actor_id, occurred_at,
             action, order_version, from_status, to_status,
             from_issue, to_issue, from_order_status, to_order_status,
             reason, from_rack_no, to_rack_no, resolution_kind
           ) VALUES (
             $1, $2, $3, $4, $5, $6,
             $7, $8, $9, $10,
             $11, $12, $13, $14,
             $15, $16, $17, NULL
           )`,
          [
            tenantId,
            generateUuid(),
            orderId,
            p.item.id,
            actorId,
            now,
            action,
            nextVersion,
            p.item.status,
            p.nextStatus,
            p.item.issue_kind,
            p.item.issue_kind,
            order.status,
            agg.status,
            reason,
            p.item.rack_no,
            p.nextRackNo,
          ],
        );
      }

      return {
        id: orderId,
        status: agg.status,
        version: nextVersion,
        ready_at: toIso(nextReadyAt),
        ready_count: agg.readyCount,
        deliverable_count: agg.deliverableCount,
        overdue_days: calculateOverdueDays(agg.status, order.expected_pickup_date, nextReadyAt, now),
        items: nextItemsSnapshot.map((i) => ({
          id: i.id,
          item_no: i.item_no,
          status: i.status,
          rack_no: i.rack_no,
          issue_kind: i.issue_kind,
        })),
      };
    });
  }

  public async reportIssue(
    tenantId: string,
    actorId: string,
    orderId: string,
    rawBody: Record<string, unknown>,
  ) {
    if (!isValidUuid(orderId)) throw Errors.notFound();
    const itemId = rawBody.item_id;
    if (!isValidUuid(itemId)) throw Errors.invalidInput('item_id 不合法');

    const issueKind = rawBody.issue_kind as IssueKind;
    if (issueKind !== 'DAMAGED' && issueKind !== 'MISSING') {
      throw Errors.invalidInput('异常类型仅支持 DAMAGED 或 MISSING');
    }

    const reason = cleanOptionalText(rawBody.reason, 500, '异常说明');
    if (!reason) throw Errors.invalidInput('报异常必须填写原因说明');

    const version = rawBody.version;
    if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
      throw Errors.invalidInput('version 必须是正整数');
    }

    const now = this.now();

    return this.db.withTransaction(async (tx) => {
      const orderRes = await tx.query<OrderRow>(
        `SELECT * FROM orders WHERE tenant_id = $1 AND id = $2 FOR UPDATE`,
        [tenantId, orderId],
      );
      const order = orderRes.rows[0];
      if (!order) throw Errors.notFound();
      if (order.version !== version) throw Errors.versionConflict();

      const itemsRes = await tx.query<OrderItemRow>(
        `SELECT * FROM order_items WHERE tenant_id = $1 AND order_id = $2 ORDER BY item_no ASC`,
        [tenantId, orderId],
      );
      const allItems = itemsRes.rows;
      const target = allItems.find((i) => i.id === itemId);
      if (!target) throw Errors.invalidInput('衣物不属于本订单');
      if (TERMINAL_ITEM_STATUSES.has(target.status)) {
        throw Errors.invalidTransition('已结束的衣物不能报异常');
      }
      if (target.issue_kind !== null) {
        throw Errors.orderOnHold('该衣物已在异常挂起中');
      }

      const nextVersion = order.version + 1;
      await tx.query(
        `UPDATE order_items
         SET issue_kind = $1, issue_note = $2
         WHERE tenant_id = $3 AND id = $4`,
        [issueKind, reason, tenantId, itemId],
      );
      await tx.query(
        `UPDATE orders
         SET status = 'ON_HOLD', version = $1, ready_at = NULL
         WHERE tenant_id = $2 AND id = $3`,
        [nextVersion, tenantId, orderId],
      );
      await tx.query(
        `INSERT INTO order_status_logs (
           tenant_id, id, order_id, item_id, actor_id, occurred_at,
           action, order_version, from_status, to_status,
           from_issue, to_issue, from_order_status, to_order_status,
           reason, from_rack_no, to_rack_no, resolution_kind
         ) VALUES (
           $1, $2, $3, $4, $5, $6,
           'REPORT_ISSUE', $7, $8, $8,
           NULL, $9, $10, 'ON_HOLD',
           $11, $12, $12, NULL
         )`,
        [
          tenantId,
          generateUuid(),
          orderId,
          itemId,
          actorId,
          now,
          nextVersion,
          target.status,
          issueKind,
          order.status,
          reason,
          target.rack_no,
        ],
      );

      return {
        id: orderId,
        status: 'ON_HOLD' as OrderStatus,
        version: nextVersion,
        item: {
          id: target.id,
          item_no: target.item_no,
          status: target.status,
          issue_kind: issueKind,
          issue_note: reason,
        },
      };
    });
  }

  public async resolveIssue(
    tenantId: string,
    actorId: string,
    actorRole: StaffRole,
    orderId: string,
    rawBody: Record<string, unknown>,
  ) {
    if (actorRole !== 'MANAGER') {
      throw Errors.forbidden('解除或异常结案仅限店长操作');
    }
    if (!isValidUuid(orderId)) throw Errors.notFound();

    const itemId = rawBody.item_id;
    if (!isValidUuid(itemId)) throw Errors.invalidInput('item_id 不合法');

    const action = rawBody.action as ResolveIssueAction;
    if (action !== 'RESUME' && action !== 'CLOSE_EXCEPTION') {
      throw Errors.invalidInput('action 仅支持 RESUME 或 CLOSE_EXCEPTION');
    }

    const reason = cleanOptionalText(rawBody.reason, 500, '处理说明');
    if (!reason) throw Errors.invalidInput('处理异常必须填写原因说明');

    const resolutionKind = cleanOptionalText(rawBody.resolution_kind, 64, '结案结果类型');
    if (action === 'CLOSE_EXCEPTION' && !resolutionKind) {
      throw Errors.invalidInput('异常结案必须填写处理类型（如：确认丢失、损伤已处理）');
    }

    const version = rawBody.version;
    if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
      throw Errors.invalidInput('version 必须是正整数');
    }

    const now = this.now();

    return this.db.withTransaction(async (tx) => {
      const orderRes = await tx.query<OrderRow>(
        `SELECT * FROM orders WHERE tenant_id = $1 AND id = $2 FOR UPDATE`,
        [tenantId, orderId],
      );
      const order = orderRes.rows[0];
      if (!order) throw Errors.notFound();
      if (order.version !== version) throw Errors.versionConflict();

      const itemsRes = await tx.query<OrderItemRow>(
        `SELECT * FROM order_items WHERE tenant_id = $1 AND order_id = $2 ORDER BY item_no ASC`,
        [tenantId, orderId],
      );
      const allItems = itemsRes.rows;
      const target = allItems.find((i) => i.id === itemId);
      if (!target) throw Errors.invalidInput('衣物不属于本订单');
      if (target.issue_kind === null) {
        throw Errors.invalidTransition('该衣物当前未处于异常挂起状态');
      }

      const nextItemStatus = action === 'CLOSE_EXCEPTION' ? 'EXCEPTION_CLOSED' : target.status;
      const nextRackNo = action === 'CLOSE_EXCEPTION' ? null : target.rack_no;

      const nextItemsSnapshot = allItems.map((i) =>
        i.id === itemId
          ? { ...i, status: nextItemStatus, issue_kind: null, issue_note: null, rack_no: nextRackNo }
          : i,
      );
      const agg = aggregateOrderStatus(nextItemsSnapshot);
      const nextVersion = order.version + 1;

      const nextReadyAt = agg.status === 'READY' ? now : null;
      const clearCode = agg.status === 'EXCEPTION_CLOSED';

      await tx.query(
        `UPDATE order_items
         SET status = $1, issue_kind = NULL, issue_note = NULL, rack_no = $2
         WHERE tenant_id = $3 AND id = $4`,
        [nextItemStatus, nextRackNo, tenantId, itemId],
      );

      if (clearCode) {
        await tx.query(
          `UPDATE orders
           SET status = $1, version = $2, ready_at = NULL, pickup_code_mac = NULL
           WHERE tenant_id = $3 AND id = $4`,
          [agg.status, nextVersion, tenantId, orderId],
        );
      } else {
        await tx.query(
          `UPDATE orders
           SET status = $1, version = $2, ready_at = $3
           WHERE tenant_id = $4 AND id = $5`,
          [agg.status, nextVersion, nextReadyAt, tenantId, orderId],
        );
      }

      await tx.query(
        `INSERT INTO order_status_logs (
           tenant_id, id, order_id, item_id, actor_id, occurred_at,
           action, order_version, from_status, to_status,
           from_issue, to_issue, from_order_status, to_order_status,
           reason, from_rack_no, to_rack_no, resolution_kind
         ) VALUES (
           $1, $2, $3, $4, $5, $6,
           $7, $8, $9, $10,
           $11, NULL, $12, $13,
           $14, $15, $16, $17
         )`,
        [
          tenantId,
          generateUuid(),
          orderId,
          itemId,
          actorId,
          now,
          action,
          nextVersion,
          target.status,
          nextItemStatus,
          target.issue_kind,
          order.status,
          agg.status,
          reason,
          target.rack_no,
          nextRackNo,
          action === 'CLOSE_EXCEPTION' ? resolutionKind : null,
        ],
      );

      return {
        id: orderId,
        status: agg.status,
        version: nextVersion,
        ready_at: toIso(nextReadyAt),
        picked_up_at: toIso(order.picked_up_at),
        deliverable_count: agg.deliverableCount,
        exception_closed_count: agg.exceptionClosedCount,
        item: {
          id: target.id,
          item_no: target.item_no,
          status: nextItemStatus,
          issue_kind: null,
          rack_no: nextRackNo,
        },
      };
    });
  }

  public async previewPickup(tenantId: string, rawCode: unknown) {
    if (!isValidPickupCode(rawCode)) {
      throw Errors.invalidPickupCode();
    }
    const code = rawCode.trim();
    const mac = computePickupCodeMac(this.config.hmacSecret, tenantId, code);

    const res = await this.db.query<OrderRow & { phone: string }>(
      `SELECT o.*, c.phone
       FROM orders o
       JOIN customers c ON c.tenant_id = o.tenant_id AND c.id = o.customer_id
       WHERE o.tenant_id = $1 AND o.pickup_code_mac = $2`,
      [tenantId, mac],
    );
    const order = res.rows[0];
    if (!order) {
      throw Errors.invalidPickupCode();
    }

    const itemsRes = await this.db.query<OrderItemRow>(
      `SELECT * FROM order_items
       WHERE tenant_id = $1 AND order_id = $2
       ORDER BY item_no ASC`,
      [tenantId, order.id],
    );
    const items = itemsRes.rows;
    const agg = aggregateOrderStatus(items);
    const now = this.now();

    return {
      order_id: order.id,
      order_no: order.order_no,
      customer_name: order.customer_name,
      phone_last4: getPhoneLast4(order.phone),
      status: order.status,
      version: order.version,
      can_pickup: agg.canPickup,
      overdue_days: calculateOverdueDays(order.status, order.expected_pickup_date, order.ready_at, now),
      exception_closed_count: agg.exceptionClosedCount,
      deliverable_items: items
        .filter((i) => i.status !== 'EXCEPTION_CLOSED')
        .map((i) => ({
          id: i.id,
          item_no: i.item_no,
          garment_type: i.garment_type,
          color: i.color,
          rack_no: i.rack_no,
          existing_damage: i.existing_damage,
          accessories: i.accessories,
          status: i.status,
          issue_kind: i.issue_kind,
        })),
    };
  }

  public async pickupOrder(
    tenantId: string,
    actorId: string,
    orderId: string,
    rawBody: Record<string, unknown>,
    options: { requirePickupCode?: boolean } = { requirePickupCode: true },
  ) {
    if (!isValidUuid(orderId)) throw Errors.notFound();

    const requireCode = options.requirePickupCode !== false;
    let mac: Buffer | null = null;
    if (requireCode) {
      const rawCode = rawBody.pickup_code;
      if (!isValidPickupCode(rawCode)) {
        throw Errors.invalidPickupCode();
      }
      mac = computePickupCodeMac(this.config.hmacSecret, tenantId, rawCode.trim());
    }

    const version = rawBody.version;
    if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
      throw Errors.invalidInput('version 必须是正整数');
    }
    const itemIds = rawBody.item_ids;
    const submittedIds = new Set<string>();
    if (requireCode || itemIds !== undefined) {
      if (!Array.isArray(itemIds) || itemIds.length === 0) {
        throw Errors.invalidInput('请核对并提交全部应交衣物');
      }
      for (const id of itemIds) {
        if (!isValidUuid(id)) throw Errors.invalidInput('item_ids 包含非法 ID');
        if (submittedIds.has(id)) throw Errors.invalidInput('item_ids 不能重复');
        submittedIds.add(id);
      }
    }

    const now = this.now();

    return this.db.withTransaction(async (tx) => {
      const orderRes = await tx.query<OrderRow>(
        `SELECT * FROM orders WHERE tenant_id = $1 AND id = $2 FOR UPDATE`,
        [tenantId, orderId],
      );
      const order = orderRes.rows[0];
      if (!order) throw Errors.notFound();

      // Spec 5.1: recognize ALREADY_PICKED_UP BEFORE version check
      if (order.status === 'PICKED_UP') {
        throw Errors.alreadyPickedUp(toIso(order.picked_up_at) || '');
      }
      if (order.status === 'EXCEPTION_CLOSED') {
        throw Errors.invalidTransition('该订单已全部异常结案，无可交付衣物');
      }
      if (order.version !== version) {
        throw Errors.versionConflict();
      }

      const itemsRes = await tx.query<OrderItemRow>(
        `SELECT * FROM order_items WHERE tenant_id = $1 AND order_id = $2 ORDER BY item_no ASC`,
        [tenantId, orderId],
      );
      const allItems = itemsRes.rows;
      if (requireCode && (order.status === 'ON_HOLD' || allItems.some((i) => i.issue_kind !== null))) {
        throw Errors.orderOnHold();
      }

      const deliverable = allItems.filter((i) => i.status !== 'EXCEPTION_CLOSED');
      if (deliverable.length === 0) {
        throw Errors.invalidTransition('无可交付衣物');
      }
      if (requireCode && deliverable.some((i) => i.status !== 'READY')) {
        throw Errors.invalidTransition('尚有衣物未洗好备齐，不能整单核销');
      }

      if (
        (requireCode || submittedIds.size > 0) &&
        (submittedIds.size !== deliverable.length ||
          deliverable.some((i) => !submittedIds.has(i.id)))
      ) {
        throw Errors.invalidInput('核销件号必须与当前全部应交衣物完全一致');
      }

      if (requireCode && !safeEqualBuffers(order.pickup_code_mac, mac)) {
        throw Errors.invalidPickupCode();
      }

      const nextVersion = order.version + 1;
      for (const item of deliverable) {
        await tx.query(
          `UPDATE order_items
           SET status = 'PICKED_UP', rack_no = NULL, issue_kind = NULL, issue_note = NULL
           WHERE tenant_id = $1 AND id = $2`,
          [tenantId, item.id],
        );
      }

      await tx.query(
        `UPDATE orders
         SET status = 'PICKED_UP',
             version = $1,
             picked_up_at = $2,
             picked_up_by = $3,
             pickup_code_mac = NULL
         WHERE tenant_id = $4 AND id = $5`,
        [nextVersion, now, actorId, tenantId, orderId],
      );

      for (const item of deliverable) {
        await tx.query(
          `INSERT INTO order_status_logs (
             tenant_id, id, order_id, item_id, actor_id, occurred_at,
             action, order_version, from_status, to_status,
             from_issue, to_issue, from_order_status, to_order_status,
             reason, from_rack_no, to_rack_no, resolution_kind
           ) VALUES (
             $1, $2, $3, $4, $5, $6,
             'PICKUP', $7, $8, 'PICKED_UP',
             $9, NULL, $10, 'PICKED_UP',
             NULL, $11, NULL, NULL
           )`,
          [
            tenantId,
            generateUuid(),
            orderId,
            item.id,
            actorId,
            now,
            nextVersion,
            item.status,
            item.issue_kind,
            order.status,
            item.rack_no,
          ],
        );
      }

      return {
        id: orderId,
        order_no: order.order_no,
        status: 'PICKED_UP' as OrderStatus,
        version: nextVersion,
        picked_up_count: deliverable.length,
        picked_up_by: actorId,
        picked_up_at: now.toISOString(),
      };
    });
  }

  public async reissuePickupCode(
    tenantId: string,
    actorId: string,
    actorRole: StaffRole,
    orderId: string,
    rawBody: Record<string, unknown>,
  ) {
    if (actorRole !== 'MANAGER') {
      throw Errors.forbidden('重发取衣码仅限店长操作');
    }
    if (!isValidUuid(orderId)) throw Errors.notFound();

    const reason = cleanOptionalText(rawBody.reason, 500, '换码原因');
    if (!reason) throw Errors.invalidInput('换码必须填写核实原因');

    const version = rawBody.version;
    if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
      throw Errors.invalidInput('version 必须是正整数');
    }

    const now = this.now();

    return this.db.withTransaction(async (tx) => {
      const orderRes = await tx.query<OrderRow>(
        `SELECT * FROM orders WHERE tenant_id = $1 AND id = $2 FOR UPDATE`,
        [tenantId, orderId],
      );
      const order = orderRes.rows[0];
      if (!order) throw Errors.notFound();
      if (TERMINAL_ORDER_STATUSES.has(order.status)) {
        throw Errors.invalidTransition('已结束订单不能重发取衣码');
      }
      if (order.version !== version) throw Errors.versionConflict();

      const itemsRes = await tx.query<OrderItemRow>(
        `SELECT * FROM order_items WHERE tenant_id = $1 AND order_id = $2 ORDER BY item_no ASC`,
        [tenantId, orderId],
      );
      const activeItems = itemsRes.rows.filter((i) => !TERMINAL_ITEM_STATUSES.has(i.status));
      if (activeItems.length === 0) {
        throw Errors.invalidTransition('无可交付衣物，不能换码');
      }

      const { pickupCode, pickupCodeMac } = await this.allocateUniquePickupCode(
        tx,
        tenantId,
        order.pickup_code_mac,
      );

      const nextVersion = order.version + 1;
      await tx.query(
        `UPDATE orders
         SET pickup_code_mac = $1, version = $2
         WHERE tenant_id = $3 AND id = $4`,
        [pickupCodeMac, nextVersion, tenantId, orderId],
      );

      for (const item of activeItems) {
        await tx.query(
          `INSERT INTO order_status_logs (
             tenant_id, id, order_id, item_id, actor_id, occurred_at,
             action, order_version, from_status, to_status,
             from_issue, to_issue, from_order_status, to_order_status,
             reason, from_rack_no, to_rack_no, resolution_kind
           ) VALUES (
             $1, $2, $3, $4, $5, $6,
             'REISSUE_CODE', $7, $8, $8,
             $9, $9, $10, $10,
             $11, $12, $12, NULL
           )`,
          [
            tenantId,
            generateUuid(),
            orderId,
            item.id,
            actorId,
            now,
            nextVersion,
            item.status,
            item.issue_kind,
            order.status,
            reason,
            item.rack_no,
          ],
        );
      }

      return {
        id: orderId,
        order_no: order.order_no,
        version: nextVersion,
        pickup_code: pickupCode,
      };
    });
  }

  public async publicLookup(tenantId: string, rawBody: Record<string, unknown>) {
    if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
      throw Errors.invalidInput('查询参数不能为空');
    }

    const keys = Object.keys(rawBody).filter((k) => {
      const v = rawBody[k];
      return v !== undefined && v !== null && String(v).trim() !== '';
    });

    const allowedKeys = new Set(['order_no', 'phone_last4', 'phone', 'pickup_code']);
    if (keys.some((k) => !allowedKeys.has(k))) {
      throw Errors.invalidInput('包含不支持的查询字段');
    }

    const hasOrderNo = keys.includes('order_no');
    const hasLast4 = keys.includes('phone_last4');
    const hasPhone = keys.includes('phone');
    const hasCode = keys.includes('pickup_code');

    const isMode1 = keys.length === 2 && hasOrderNo && hasLast4;
    const isMode2 = keys.length === 2 && hasOrderNo && hasCode;
    const isMode3 = keys.length === 2 && hasPhone && hasCode;

    if (!isMode1 && !isMode2 && !isMode3) {
      throw Errors.invalidInput(
        '仅支持「订单号+手机尾号」「订单号+取衣码」「完整手机号+取衣码」三种组合',
      );
    }

    let order: (OrderRow & { phone: string }) | undefined;

    if (isMode1) {
      const orderNo = String(rawBody.order_no).trim().toUpperCase();
      if (!isValidPhoneLast4(rawBody.phone_last4)) {
        throw Errors.lookupFailed();
      }
      const last4 = String(rawBody.phone_last4).trim();
      const res = await this.db.query<OrderRow & { phone: string }>(
        `SELECT o.*, c.phone
         FROM orders o
         JOIN customers c ON c.tenant_id = o.tenant_id AND c.id = o.customer_id
         WHERE o.tenant_id = $1 AND o.order_no = $2`,
        [tenantId, orderNo],
      );
      const found = res.rows[0];
      if (!found || getPhoneLast4(found.phone) !== last4) {
        throw Errors.lookupFailed();
      }
      order = found;
    } else if (isMode2) {
      const orderNo = String(rawBody.order_no).trim().toUpperCase();
      if (!isValidPickupCode(rawBody.pickup_code)) {
        throw Errors.lookupFailed();
      }
      const mac = computePickupCodeMac(
        this.config.hmacSecret,
        tenantId,
        String(rawBody.pickup_code).trim(),
      );
      const res = await this.db.query<OrderRow & { phone: string }>(
        `SELECT o.*, c.phone
         FROM orders o
         JOIN customers c ON c.tenant_id = o.tenant_id AND c.id = o.customer_id
         WHERE o.tenant_id = $1 AND o.order_no = $2 AND o.pickup_code_mac = $3`,
        [tenantId, orderNo, mac],
      );
      order = res.rows[0];
      if (!order) throw Errors.lookupFailed();
    } else if (isMode3) {
      const phone = normalizePhone(rawBody.phone);
      if (!phone || !isValidPickupCode(rawBody.pickup_code)) {
        throw Errors.lookupFailed();
      }
      const mac = computePickupCodeMac(
        this.config.hmacSecret,
        tenantId,
        String(rawBody.pickup_code).trim(),
      );
      const res = await this.db.query<OrderRow & { phone: string }>(
        `SELECT o.*, c.phone
         FROM orders o
         JOIN customers c ON c.tenant_id = o.tenant_id AND c.id = o.customer_id
         WHERE o.tenant_id = $1 AND c.phone = $2 AND o.pickup_code_mac = $3`,
        [tenantId, phone, mac],
      );
      order = res.rows[0];
      if (!order) throw Errors.lookupFailed();
    }

    if (!order) throw Errors.lookupFailed();

    const itemsRes = await this.db.query<OrderItemRow>(
      `SELECT item_no, garment_type, status, issue_kind
       FROM order_items
       WHERE tenant_id = $1 AND order_id = $2
       ORDER BY item_no ASC`,
      [tenantId, order.id],
    );
    const items = itemsRes.rows;
    const agg = aggregateOrderStatus(items);

    const statusLabelMap: Record<OrderStatus, string> = {
      RECEIVED: '已收衣',
      WASHING: '已洗待整',
      READY: '待取',
      PICKED_UP: '已完成',
      ON_HOLD: '请联系门店',
      EXCEPTION_CLOSED: '已单独处理',
    };

    return {
      order_no: order.order_no,
      status: order.status,
      status_label: statusLabelMap[order.status],
      item_count: items.length,
      ready_count: agg.readyCount,
      deliverable_count: agg.deliverableCount,
      exception_closed_count: agg.exceptionClosedCount,
      expected_pickup_date: formatStoreDate(order.expected_pickup_date),
      can_pickup: agg.canPickup,
      picked_up_at: toIso(order.picked_up_at),
      items: items.map((i) => ({
        item_no: i.item_no,
        garment_type: i.garment_type,
        status: i.issue_kind ? 'ON_HOLD' : i.status,
        status_label: i.issue_kind
          ? '请联系门店'
          : i.status === 'EXCEPTION_CLOSED'
            ? '已单独处理'
            : i.status === 'READY'
              ? '待取'
              : i.status === 'WASHING'
                ? '已洗待整'
                : i.status === 'PICKED_UP'
                  ? '已取走'
                  : '已收衣',
      })),
    };
  }

  private async hydrateOrderSummaries(
    tenantId: string,
    orders: Array<OrderRow & { phone: string }>,
    now: Date,
  ) {
    if (orders.length === 0) return [];
    const orderIds = orders.map((o) => o.id);
    const itemsRes = await this.db.query<OrderItemRow>(
      `SELECT * FROM order_items
       WHERE tenant_id = $1 AND order_id = ANY($2::uuid[])
       ORDER BY item_no ASC`,
      [tenantId, orderIds],
    );
    const byOrder = new Map<string, OrderItemRow[]>();
    for (const item of itemsRes.rows) {
      const arr = byOrder.get(item.order_id) || [];
      arr.push(item);
      byOrder.set(item.order_id, arr);
    }

    return orders.map((o) => {
      const items = byOrder.get(o.id) || [];
      const agg = aggregateOrderStatus(items);
      const racks = Array.from(new Set(items.map((i) => i.rack_no).filter(Boolean))) as string[];
      const tags = Array.from(new Set(items.map((i) => i.tag_no).filter(Boolean))) as string[];
      return {
        id: o.id,
        order_no: o.order_no,
        customer_name: o.customer_name,
        phone: o.phone,
        phone_tail: getPhoneTail4(o.phone),
        amount_fen: o.amount_fen,
        amount_label: 'receivable',
        status: o.status,
        version: o.version,
        received_at: toIso(o.received_at),
        expected_pickup_date: formatStoreDate(o.expected_pickup_date),
        ready_at: toIso(o.ready_at),
        picked_up_at: toIso(o.picked_up_at),
        overdue_days: calculateOverdueDays(o.status, o.expected_pickup_date, o.ready_at, now),
        item_count: items.length,
        ready_count: agg.readyCount,
        deliverable_count: agg.deliverableCount,
        exception_closed_count: agg.exceptionClosedCount,
        rack_nos: racks,
        tag_nos: tags,
        allowed_actions: computeOrderAllowedActions(items),
      };
    });
  }

  private async allocateUniqueOrderNo(tx: DbExecutor, tenantId: string): Promise<string> {
    for (let attempt = 0; attempt < 20; attempt++) {
      const candidate = generateOrderNo();
      const exists = await tx.query<{ id: string }>(
        `SELECT id FROM orders WHERE tenant_id = $1 AND order_no = $2`,
        [tenantId, candidate],
      );
      if (exists.rows.length === 0) return candidate;
    }
    throw Errors.invalidInput('订单号生成冲突，请重试');
  }

  private async allocateUniquePickupCode(
    tx: DbExecutor,
    tenantId: string,
    avoidMac: Buffer | Uint8Array | null = null,
  ): Promise<{ pickupCode: string; pickupCodeMac: Buffer }> {
    for (let attempt = 0; attempt < 30; attempt++) {
      const code = generatePickupCode();
      const mac = computePickupCodeMac(this.config.hmacSecret, tenantId, code);
      if (avoidMac && safeEqualBuffers(avoidMac, mac)) continue;
      const exists = await tx.query<{ id: string }>(
        `SELECT id FROM orders WHERE tenant_id = $1 AND pickup_code_mac = $2`,
        [tenantId, mac],
      );
      if (exists.rows.length === 0) {
        return { pickupCode: code, pickupCodeMac: mac };
      }
    }
    throw Errors.invalidInput('取衣码生成冲突，请重试');
  }
}
