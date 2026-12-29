import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createDbClient, type DbClient } from '../src/db/client.js';
import { runMigrations, seedDefaultStaff } from '../src/db/migrate.js';
import { generateUuid, hashPassword } from '../src/utils/crypto.js';
import type { ExternalAiFetcher } from '../src/domain/aiNoteTags.js';

const TENANT_A = '11111111-1111-4111-8111-111111111111';
const TENANT_B = '99999999-9999-4999-8999-999999999999';

// Minimal valid 1x1 PNG DataURL for photo upload tests
const TINY_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=';

interface TestHarness {
  db: DbClient;
  app: ReturnType<typeof createApp>['app'];
  setNow: (iso: string) => void;
  photoDir: string;
  cleanup: () => Promise<void>;
}

async function setupHarness(options: {
  initialNow?: string;
  customAiFetcher?: ExternalAiFetcher;
  tenantId?: string;
  db?: DbClient;
  photoDir?: string;
  singleOwnerMode?: boolean;
} = {}): Promise<TestHarness> {
  let currentNow = new Date(options.initialNow || '2026-12-29T02:00:00.000Z'); // 10:00 Shanghai
  const photoDir =
    options.photoDir || fs.mkdtempSync(path.join(os.tmpdir(), 'laundry-photos-test-'));
  const ownsDb = !options.db;
  const db = options.db || (await createDbClient({ pgliteDataDir: 'memory://' }));

  if (ownsDb) {
    await runMigrations(db);
  }
  const tenantId = options.tenantId || TENANT_A;
  await seedDefaultStaff(db, tenantId);

  const config = loadConfig({
    defaultTenantId: tenantId,
    photoStorageDir: photoDir,
    hmacSecret: 'test-hmac-secret-for-unit-tests-only',
    singleOwnerMode: options.singleOwnerMode ?? false,
    nowProvider: () => new Date(currentNow.getTime()),
  });

  const { app } = createApp({
    db,
    config,
    customAiFetcher: options.customAiFetcher,
    rateLimitMax: 100,
  });

  return {
    db,
    app,
    photoDir,
    setNow: (iso: string) => {
      currentNow = new Date(iso);
    },
    cleanup: async () => {
      if (ownsDb) {
        await db.close();
      }
      if (!options.photoDir) {
        fs.rmSync(photoDir, { recursive: true, force: true });
      }
    },
  };
}

async function loginAs(app: TestHarness['app'], username: string, password: string) {
  const agent = request.agent(app);
  const res = await agent.post('/api/v1/auth/login').send({ username, password });
  expect(res.status).toBe(200);
  return agent;
}

describe('Dry Cleaning Shop System — Phase 1 Acceptance Tests (T01–T19)', () => {
  let harness: TestHarness;

  beforeEach(async () => {
    harness = await setupHarness();
  });

  afterEach(async () => {
    await harness.cleanup();
  });

  it('T01 + T17 + T18: Full happy path (2 items intake -> wash -> ready -> lookup -> pickup) & integer fen', async () => {
    const clerk = await loginAs(harness.app, 'clerk', 'clerk123456');

    const createRes = await clerk.post('/api/v1/staff/orders').send({
      customer_name: '顾客甲（演示）',
      phone: '138-0013-8001',
      amount_fen: 3990,
      expected_pickup_date: '2027-01-10',
      create_request_id: generateUuid(),
      items: [
        {
          garment_type: '黑色外套',
          quantity: 1,
          color: '黑色',
          service_type: '干洗',
          existing_damage: '原来少一颗扣子',
          accessories: '腰带顾客已带走',
          note: '左袖油点',
        },
        {
          garment_type: '米色围巾',
          quantity: 1,
          color: '米色',
          service_type: '干洗',
        },
      ],
    });

    expect(createRes.status).toBe(201);
    expect(createRes.headers['cache-control']).toContain('no-store');
    expect(createRes.body.amount_fen).toBe(3990);
    expect(createRes.body.amount_label).toBe('receivable');
    expect(createRes.body.pickup_code).toMatch(/^\d{6}$/);
    expect(createRes.body.items).toHaveLength(2);

    const orderId = createRes.body.id as string;
    const orderNo = createRes.body.order_no as string;
    const pickupCode = createRes.body.pickup_code as string;
    const itemIds = createRes.body.items.map((i: { id: string }) => i.id);

    // Batch START_WASH
    const washRes = await clerk.post(`/api/v1/staff/orders/${orderId}/transitions`).send({
      action: 'START_WASH',
      item_ids: itemIds,
      version: 1,
    });
    expect(washRes.status).toBe(200);
    expect(washRes.body.status).toBe('WASHING');
    expect(washRes.body.version).toBe(2);

    // Batch MARK_READY with rack_no
    const readyRes = await clerk.post(`/api/v1/staff/orders/${orderId}/transitions`).send({
      action: 'MARK_READY',
      item_ids: itemIds,
      version: 2,
      rack_no: 'A-12',
    });
    expect(readyRes.status).toBe(200);
    expect(readyRes.body.status).toBe('READY');
    expect(readyRes.body.version).toBe(3);

    // Customer lookup (no login)
    const lookupRes = await request(harness.app).post('/api/v1/public/orders/lookup').send({
      order_no: orderNo,
      phone_last4: '8001',
    });
    expect(lookupRes.status).toBe(200);
    expect(lookupRes.body.can_pickup).toBe(true);
    expect(lookupRes.body.status).toBe('READY');
    expect(lookupRes.body.customer_name).toBeUndefined();
    expect(lookupRes.body.phone).toBeUndefined();
    expect(lookupRes.body.amount_fen).toBeUndefined();
    expect(lookupRes.body.pickup_code).toBeUndefined();

    // Pickup preview shows rack & customer-kept accessory reminder
    const previewRes = await clerk
      .post('/api/v1/staff/pickups/preview')
      .send({ pickup_code: pickupCode });
    expect(previewRes.status).toBe(200);
    expect(previewRes.body.can_pickup).toBe(true);
    expect(previewRes.body.deliverable_items[0].rack_no).toBe('A-12');
    expect(previewRes.body.deliverable_items[0].accessories).toContain('顾客已带走');

    // Pickup execution
    const pickupRes = await clerk.post(`/api/v1/staff/orders/${orderId}/pickup`).send({
      pickup_code: pickupCode,
      version: 3,
      item_ids: itemIds,
    });
    expect(pickupRes.status).toBe(200);
    expect(pickupRes.body.status).toBe('PICKED_UP');
    expect(pickupRes.body.picked_up_count).toBe(2);
    expect(pickupRes.body.picked_up_by).toBeTruthy();
    expect(pickupRes.body.picked_up_at).toBeTruthy();

    // Verify 4 steps merged, 8 raw log rows, and no pickup_code leaked in detail
    const detailRes = await clerk.get(`/api/v1/staff/orders/${orderId}`);
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.raw_log_count).toBe(8);
    expect(detailRes.body.timeline).toHaveLength(4);
    expect(detailRes.body.pickup_code).toBeUndefined();
    expect(detailRes.body.pickup_code_mac).toBeUndefined();

    // Old pickup code invalidated
    const previewAfter = await clerk
      .post('/api/v1/staff/pickups/preview')
      .send({ pickup_code: pickupCode });
    expect(previewAfter.status).toBe(422);
    expect(previewAfter.body.error.code).toBe('INVALID_PICKUP_CODE');
  });

  it('T02: Allows flexible RECEIVED -> MARK_READY while rejecting duplicate MARK_READY and PICKUP via transitions', async () => {
    const clerk = await loginAs(harness.app, 'clerk', 'clerk123456');
    const created = await clerk.post('/api/v1/staff/orders').send({
      customer_name: '测试甲',
      phone: '13800138002',
      amount_fen: 2000,
      expected_pickup_date: '2027-01-05',
      create_request_id: generateUuid(),
      items: [{ garment_type: '羽绒服', quantity: 1 }],
    });
    const orderId = created.body.id;
    const itemId = created.body.items[0].id;

    // Flexible flow: RECEIVED -> MARK_READY directly is allowed
    const directReadyRes = await clerk.post(`/api/v1/staff/orders/${orderId}/transitions`).send({
      action: 'MARK_READY',
      item_ids: [itemId],
      version: 1,
      rack_no: 'A-01',
    });
    expect(directReadyRes.status).toBe(200);
    expect(directReadyRes.body.status).toBe('READY');

    // Duplicate READY -> MARK_READY must be rejected
    const dupReadyRes = await clerk.post(`/api/v1/staff/orders/${orderId}/transitions`).send({
      action: 'MARK_READY',
      item_ids: [itemId],
      version: 2,
    });
    expect(dupReadyRes.status).toBe(409);
    expect(dupReadyRes.body.error.code).toBe('INVALID_TRANSITION');

    // PICKUP via transitions must still be rejected
    const fakePickupRes = await clerk.post(`/api/v1/staff/orders/${orderId}/transitions`).send({
      action: 'PICKUP',
      item_ids: [itemId],
      version: 2,
    });
    expect(fakePickupRes.status).toBe(400);
    expect(fakePickupRes.body.error.code).toBe('INVALID_INPUT');

    const detail = await clerk.get(`/api/v1/staff/orders/${orderId}`);
    expect(detail.body.status).toBe('READY');
    expect(detail.body.version).toBe(2);
    expect(detail.body.raw_log_count).toBe(2);
  });

  it('T03: Mixed progress rejects whole-order pickup & rejects partial-invalid batch atomically', async () => {
    const clerk = await loginAs(harness.app, 'clerk', 'clerk123456');
    const created = await clerk.post('/api/v1/staff/orders').send({
      customer_name: '测试乙',
      phone: '13800138003',
      amount_fen: 3000,
      expected_pickup_date: '2027-01-05',
      create_request_id: generateUuid(),
      items: [
        { garment_type: '西装', quantity: 1 },
        { garment_type: '衬衫', quantity: 1 },
      ],
    });
    const orderId = created.body.id;
    const [item1, item2] = created.body.items.map((i: { id: string }) => i.id);

    // Start wash item1 only -> try batch START_WASH on both -> must fail atomically
    await clerk.post(`/api/v1/staff/orders/${orderId}/transitions`).send({
      action: 'START_WASH',
      item_ids: [item1],
      version: 1,
    });
    const badBatch = await clerk.post(`/api/v1/staff/orders/${orderId}/transitions`).send({
      action: 'START_WASH',
      item_ids: [item1, item2],
      version: 2,
    });
    expect(badBatch.status).toBe(409);
    expect(badBatch.body.error.code).toBe('INVALID_TRANSITION');

    // Verify item2 is still RECEIVED (no partial success)
    let detail = await clerk.get(`/api/v1/staff/orders/${orderId}`);
    expect(detail.body.items[1].status).toBe('RECEIVED');

    // Start wash item2, mark only item1 READY
    await clerk.post(`/api/v1/staff/orders/${orderId}/transitions`).send({
      action: 'START_WASH',
      item_ids: [item2],
      version: 2,
    });
    await clerk.post(`/api/v1/staff/orders/${orderId}/transitions`).send({
      action: 'MARK_READY',
      item_ids: [item1],
      version: 3,
      rack_no: 'B-01',
    });

    // Customer sees mixed progress & cannot pickup
    const lookup = await request(harness.app).post('/api/v1/public/orders/lookup').send({
      order_no: created.body.order_no,
      phone_last4: '8003',
    });
    expect(lookup.status).toBe(200);
    expect(lookup.body.can_pickup).toBe(false);
    expect(lookup.body.ready_count).toBe(1);
    expect(lookup.body.items[0].status).toBe('READY');
    expect(lookup.body.items[1].status).toBe('WASHING');

    // Pickup attempt rejected
    const pickupFail = await clerk.post(`/api/v1/staff/orders/${orderId}/pickup`).send({
      pickup_code: created.body.pickup_code,
      version: 4,
      item_ids: [item1, item2],
    });
    expect(pickupFail.status).toBe(409);
    expect(pickupFail.body.error.code).toBe('INVALID_TRANSITION');
  });

  it('T04: Duplicate pickup returns ALREADY_PICKED_UP & concurrent pickups succeed exactly once', async () => {
    const clerk = await loginAs(harness.app, 'clerk', 'clerk123456');
    const boss = await loginAs(harness.app, 'boss', 'boss123456');

    const created = await clerk.post('/api/v1/staff/orders').send({
      customer_name: '测试丙',
      phone: '13800138004',
      amount_fen: 1800,
      expected_pickup_date: '2027-01-05',
      create_request_id: generateUuid(),
      items: [{ garment_type: '毛衣', quantity: 1 }],
    });
    const orderId = created.body.id;
    const itemId = created.body.items[0].id;
    const code = created.body.pickup_code;

    await clerk.post(`/api/v1/staff/orders/${orderId}/transitions`).send({
      action: 'START_WASH',
      item_ids: [itemId],
      version: 1,
    });
    await clerk.post(`/api/v1/staff/orders/${orderId}/transitions`).send({
      action: 'MARK_READY',
      item_ids: [itemId],
      version: 2,
    });

    // Two staff submit pickup concurrently
    const [r1, r2] = await Promise.all([
      clerk.post(`/api/v1/staff/orders/${orderId}/pickup`).send({
        pickup_code: code,
        version: 3,
        item_ids: [itemId],
      }),
      boss.post(`/api/v1/staff/orders/${orderId}/pickup`).send({
        pickup_code: code,
        version: 3,
        item_ids: [itemId],
      }),
    ]);

    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([200, 409]);
    const failed = r1.status === 409 ? r1 : r2;
    expect(failed.body.error.code).toBe('ALREADY_PICKED_UP');
    expect(failed.body.error.details.picked_up_at).toBeTruthy();

    // Sequential retry also returns ALREADY_PICKED_UP without mutating logs
    const retry = await clerk.post(`/api/v1/staff/orders/${orderId}/pickup`).send({
      pickup_code: code,
      version: 3,
      item_ids: [itemId],
    });
    expect(retry.status).toBe(409);
    expect(retry.body.error.code).toBe('ALREADY_PICKED_UP');

    const detail = await clerk.get(`/api/v1/staff/orders/${orderId}`);
    expect(detail.body.raw_log_count).toBe(4);
  });

  it('T05 + T06: Uniform lookup failures, rejected weak combos, and 3 valid combos on same phone', async () => {
    const clerk = await loginAs(harness.app, 'clerk', 'clerk123456');

    const o1 = await clerk.post('/api/v1/staff/orders').send({
      customer_name: '王阿姨（演示）',
      phone: '13900139005',
      amount_fen: 2500,
      expected_pickup_date: '2027-01-05',
      create_request_id: generateUuid(),
      items: [{ garment_type: '风衣', quantity: 1 }],
    });
    const o2 = await clerk.post('/api/v1/staff/orders').send({
      customer_name: '王叔叔（演示）',
      phone: '13900139005',
      amount_fen: 1500,
      expected_pickup_date: '2027-01-06',
      create_request_id: generateUuid(),
      items: [{ garment_type: '羊毛衫', quantity: 1 }],
    });

    // Staff phone search finds both orders and profile
    const staffSearch = await clerk
      .post('/api/v1/staff/orders/search')
      .send({ phone: '13900139005' });
    expect(staffSearch.status).toBe(200);
    expect(staffSearch.body.total).toBe(2);
    expect(staffSearch.body.customer_profile.name).toBe('王阿姨（演示）');

    // Invalid weak combos rejected
    const weak1 = await request(harness.app)
      .post('/api/v1/public/orders/lookup')
      .send({ phone: '13900139005' });
    const weak2 = await request(harness.app)
      .post('/api/v1/public/orders/lookup')
      .send({ phone: '13900139005', phone_last4: '9005' });
    expect(weak1.status).toBe(400);
    expect(weak2.status).toBe(400);

    // 3 failure scenarios return identical status, code, and message
    const fail1 = await request(harness.app)
      .post('/api/v1/public/orders/lookup')
      .send({ order_no: o1.body.order_no, phone_last4: '0000' });
    const fail2 = await request(harness.app)
      .post('/api/v1/public/orders/lookup')
      .send({ order_no: 'NONEXISTENT1', phone_last4: '9005' });
    const fail3 = await request(harness.app)
      .post('/api/v1/public/orders/lookup')
      .send({ phone: '13900139005', pickup_code: '000000' });

    expect(fail1.status).toBe(404);
    expect(fail2.status).toBe(404);
    expect(fail3.status).toBe(404);
    expect(fail1.body).toEqual(fail2.body);
    expect(fail2.body).toEqual(fail3.body);
    expect(fail1.body.error.code).toBe('LOOKUP_FAILED');

    // 3 valid combinations each return only the matched single order
    const ok1 = await request(harness.app)
      .post('/api/v1/public/orders/lookup')
      .send({ order_no: o1.body.order_no, phone_last4: '9005' });
    const ok2 = await request(harness.app)
      .post('/api/v1/public/orders/lookup')
      .send({ order_no: o1.body.order_no, pickup_code: o1.body.pickup_code });
    const ok3 = await request(harness.app)
      .post('/api/v1/public/orders/lookup')
      .send({ phone: '13900139005', pickup_code: o2.body.pickup_code });

    expect(ok1.status).toBe(200);
    expect(ok1.body.order_no).toBe(o1.body.order_no);
    expect(ok2.status).toBe(200);
    expect(ok2.body.order_no).toBe(o1.body.order_no);
    expect(ok3.status).toBe(200);
    expect(ok3.body.order_no).toBe(o2.body.order_no);

    // Complete pickup on o2 -> order_no + last4 still works, pickup_code no longer works
    const id2 = o2.body.id;
    const itemId2 = o2.body.items[0].id;
    await clerk.post(`/api/v1/staff/orders/${id2}/transitions`).send({ action: 'START_WASH', item_ids: [itemId2], version: 1 });
    await clerk.post(`/api/v1/staff/orders/${id2}/transitions`).send({ action: 'MARK_READY', item_ids: [itemId2], version: 2 });
    await clerk.post(`/api/v1/staff/orders/${id2}/pickup`).send({ pickup_code: o2.body.pickup_code, version: 3, item_ids: [itemId2] });

    const afterLast4 = await request(harness.app)
      .post('/api/v1/public/orders/lookup')
      .send({ order_no: o2.body.order_no, phone_last4: '9005' });
    expect(afterLast4.status).toBe(200);
    expect(afterLast4.body.status).toBe('PICKED_UP');
    expect(afterLast4.body.picked_up_at).toBeTruthy();

    const afterCode = await request(harness.app)
      .post('/api/v1/public/orders/lookup')
      .send({ order_no: o2.body.order_no, pickup_code: o2.body.pickup_code });
    expect(afterCode.status).toBe(404);
    expect(afterCode.body.error.code).toBe('LOOKUP_FAILED');
  });

  it('T07: Exception report, clerk forbidden resolve, manager RESUME and CLOSE_EXCEPTION', async () => {
    const clerk = await loginAs(harness.app, 'clerk', 'clerk123456');
    const boss = await loginAs(harness.app, 'boss', 'boss123456');

    const created = await clerk.post('/api/v1/staff/orders').send({
      customer_name: '异常单测试',
      phone: '13800138007',
      amount_fen: 4000,
      expected_pickup_date: '2027-01-05',
      create_request_id: generateUuid(),
      items: [
        { garment_type: '大衣', quantity: 1 },
        { garment_type: '裤子', quantity: 1 },
      ],
    });
    const orderId = created.body.id;
    const [item1, item2] = created.body.items.map((i: { id: string }) => i.id);

    await clerk.post(`/api/v1/staff/orders/${orderId}/transitions`).send({
      action: 'START_WASH',
      item_ids: [item1, item2],
      version: 1,
    });

    // Clerk reports item1 MISSING -> order ON_HOLD
    const issueRes = await clerk.post(`/api/v1/staff/orders/${orderId}/issues`).send({
      item_id: item1,
      issue_kind: 'MISSING',
      reason: '洗护区暂未找到',
      version: 2,
    });
    expect(issueRes.status).toBe(200);
    expect(issueRes.body.status).toBe('ON_HOLD');

    // Customer lookup shows "请联系门店" without exposing internal issue_note
    const lookupHold = await request(harness.app).post('/api/v1/public/orders/lookup').send({
      order_no: created.body.order_no,
      phone_last4: '8007',
    });
    expect(lookupHold.body.status).toBe('ON_HOLD');
    expect(lookupHold.body.status_label).toBe('请联系门店');
    expect(JSON.stringify(lookupHold.body)).not.toContain('洗护区暂未找到');

    // Clerk forbidden from resolving
    const clerkResolve = await clerk.post(`/api/v1/staff/orders/${orderId}/issues/resolve`).send({
      item_id: item1,
      action: 'RESUME',
      reason: '找到了',
      version: 3,
    });
    expect(clerkResolve.status).toBe(403);

    // Manager resumes item1 -> restores WASHING
    const resumeRes = await boss.post(`/api/v1/staff/orders/${orderId}/issues/resolve`).send({
      item_id: item1,
      action: 'RESUME',
      reason: '在烘干篮找到，恢复洗涤进度',
      version: 3,
    });
    expect(resumeRes.status).toBe(200);
    expect(resumeRes.body.status).toBe('WASHING');
    expect(resumeRes.body.item.status).toBe('WASHING');

    // Report item1 DAMAGED and manager CLOSE_EXCEPTION; item2 READY -> pickup only counts 1 item
    await clerk.post(`/api/v1/staff/orders/${orderId}/issues`).send({
      item_id: item1,
      issue_kind: 'DAMAGED',
      reason: '烫伤需协商处理',
      version: 4,
    });
    const closeItem1 = await boss.post(`/api/v1/staff/orders/${orderId}/issues/resolve`).send({
      item_id: item1,
      action: 'CLOSE_EXCEPTION',
      resolution_kind: '损伤已线下协商处理',
      reason: '店主当面沟通结案',
      version: 5,
    });
    expect(closeItem1.status).toBe(200);
    expect(closeItem1.body.exception_closed_count).toBe(1);
    expect(closeItem1.body.deliverable_count).toBe(1);

    await clerk.post(`/api/v1/staff/orders/${orderId}/transitions`).send({
      action: 'MARK_READY',
      item_ids: [item2],
      version: 6,
      rack_no: 'C-02',
    });
    const pick = await clerk.post(`/api/v1/staff/orders/${orderId}/pickup`).send({
      pickup_code: created.body.pickup_code,
      version: 7,
      item_ids: [item2],
    });
    expect(pick.status).toBe(200);
    expect(pick.body.picked_up_count).toBe(1);

    // Separate single-item order where all items close as exception -> picked_up_at stays null
    const oSingle = await clerk.post('/api/v1/staff/orders').send({
      customer_name: '全结案测试',
      phone: '13800138077',
      amount_fen: 1000,
      expected_pickup_date: '2027-01-05',
      create_request_id: generateUuid(),
      items: [{ garment_type: '帽子', quantity: 1 }],
    });
    const sId = oSingle.body.id;
    const sItemId = oSingle.body.items[0].id;
    await clerk.post(`/api/v1/staff/orders/${sId}/issues`).send({
      item_id: sItemId,
      issue_kind: 'MISSING',
      reason: '确认遗失',
      version: 1,
    });
    const allClosed = await boss.post(`/api/v1/staff/orders/${sId}/issues/resolve`).send({
      item_id: sItemId,
      action: 'CLOSE_EXCEPTION',
      resolution_kind: '确认丢失',
      reason: '线下协商结案',
      version: 2,
    });
    expect(allClosed.status).toBe(200);
    expect(allClosed.body.status).toBe('EXCEPTION_CLOSED');
    expect(allClosed.body.picked_up_at).toBeNull();
  });

  it('T08: Overdue calendar boundary (max(expected, ready_date) + 1 day) & carry_over view', async () => {
    const clerk = await loginAs(harness.app, 'clerk', 'clerk123456');

    // Day 1: 2026-12-29 10:00 Shanghai, expected 2026-12-30
    harness.setNow('2026-12-29T02:00:00.000Z');
    const created = await clerk.post('/api/v1/staff/orders').send({
      customer_name: '逾期边界测试',
      phone: '13800138008',
      amount_fen: 2800,
      expected_pickup_date: '2026-12-30',
      create_request_id: generateUuid(),
      items: [{ garment_type: '夹克', quantity: 1 }],
    });
    const orderId = created.body.id;
    const itemId = created.body.items[0].id;

    await clerk.post(`/api/v1/staff/orders/${orderId}/transitions`).send({
      action: 'START_WASH',
      item_ids: [itemId],
      version: 1,
    });

    // Day 3: 2026-12-31 10:00 Shanghai — past expected date, still WASHING -> appears in carry_over, NOT overdue
    harness.setNow('2026-12-31T02:00:00.000Z');
    const carryRes = await clerk.get('/api/v1/staff/orders?view=today&carry_over=true');
    expect(carryRes.body.orders.some((o: { id: string }) => o.id === orderId)).toBe(true);
    const overdueWhileWashing = await clerk.get('/api/v1/staff/orders?view=overdue');
    expect(overdueWhileWashing.body.orders).toHaveLength(0);

    // Mark READY on 2026-12-31 -> ready same day is NOT overdue yet (base = max(12-30, 12-31) = 12-31)
    await clerk.post(`/api/v1/staff/orders/${orderId}/transitions`).send({
      action: 'MARK_READY',
      item_ids: [itemId],
      version: 2,
      rack_no: 'D-01',
    });
    const overdueSameDay = await clerk.get('/api/v1/staff/orders?view=overdue');
    expect(overdueSameDay.body.orders).toHaveLength(0);

    // Next calendar day: 2027-01-01 00:05 Shanghai (2026-12-31T16:05:00Z) -> overdue_days = 1!
    harness.setNow('2026-12-31T16:05:00.000Z');
    const overdueNextDay = await clerk.get('/api/v1/staff/orders?view=overdue');
    expect(overdueNextDay.body.orders).toHaveLength(1);
    expect(overdueNextDay.body.orders[0].overdue_days).toBe(1);

    // Pickup -> removed from ready & overdue
    await clerk.post(`/api/v1/staff/orders/${orderId}/pickup`).send({
      pickup_code: created.body.pickup_code,
      version: 3,
      item_ids: [itemId],
    });
    const afterPickup = await clerk.get('/api/v1/staff/orders?view=overdue');
    expect(afterPickup.body.orders).toHaveLength(0);
  });

  it('T09 + T16: Validation, idempotent duplicate create (no code re-issue), and rollback atomicity', async () => {
    const clerk = await loginAs(harness.app, 'clerk', 'clerk123456');

    const badAmount = await clerk.post('/api/v1/staff/orders').send({
      customer_name: '坏数据',
      phone: '13800138009',
      amount_fen: -100,
      expected_pickup_date: '2027-01-05',
      create_request_id: generateUuid(),
      items: [{ garment_type: '裤子', quantity: 1 }],
    });
    expect(badAmount.status).toBe(400);

    const decimalAmount = await clerk.post('/api/v1/staff/orders').send({
      customer_name: '坏数据',
      phone: '13800138009',
      amount_fen: 39.9,
      expected_pickup_date: '2027-01-05',
      create_request_id: generateUuid(),
      items: [{ garment_type: '裤子', quantity: 1 }],
    });
    expect(decimalAmount.status).toBe(400);

    const zeroQty = await clerk.post('/api/v1/staff/orders').send({
      customer_name: '坏数据',
      phone: '13800138009',
      amount_fen: 1000,
      expected_pickup_date: '2027-01-05',
      create_request_id: generateUuid(),
      items: [{ garment_type: '裤子', quantity: 0 }],
    });
    expect(zeroQty.status).toBe(400);

    // Duplicate create_request_id returns 409 DUPLICATE_CREATE with original order_id & NO pickup_code
    const reqId = generateUuid();
    const payload = {
      customer_name: '重试测试',
      phone: '13800138009',
      amount_fen: 2000,
      expected_pickup_date: '2027-01-05',
      create_request_id: reqId,
      items: [{ garment_type: '毛衣', quantity: 2 }],
    };
    const first = await clerk.post('/api/v1/staff/orders').send(payload);
    expect(first.status).toBe(201);
    expect(first.body.items).toHaveLength(2);

    const dup = await clerk.post('/api/v1/staff/orders').send(payload);
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('DUPLICATE_CREATE');
    expect(dup.body.error.details.order_id).toBe(first.body.id);
    expect(dup.body.error.details.pickup_code).toBeUndefined();

    // Transaction rollback atomicity: force log insert failure via temp DB trigger -> zero partial order left
    await harness.db.exec(`
      CREATE OR REPLACE FUNCTION fail_log_once() RETURNS trigger AS $$
      BEGIN
        RAISE EXCEPTION 'simulated log write failure';
      END;
      $$ LANGUAGE plpgsql;
      CREATE TRIGGER trg_fail_log BEFORE INSERT ON order_status_logs
      FOR EACH ROW EXECUTE FUNCTION fail_log_once();
    `);
    const beforeCount = await harness.db.query<{ c: string }>('SELECT COUNT(*)::text AS c FROM orders');
    const failedCreate = await clerk.post('/api/v1/staff/orders').send({
      customer_name: '事务回滚测试',
      phone: '13800138999',
      amount_fen: 1500,
      expected_pickup_date: '2027-01-05',
      create_request_id: generateUuid(),
      items: [{ garment_type: '围巾', quantity: 1 }],
    });
    expect(failedCreate.status).toBe(500);
    await harness.db.exec('DROP TRIGGER trg_fail_log ON order_status_logs; DROP FUNCTION fail_log_once();');
    const afterCount = await harness.db.query<{ c: string }>('SELECT COUNT(*)::text AS c FROM orders');
    expect(afterCount.rows[0].c).toBe(beforeCount.rows[0].c);
  });

  it('T10: Strict multi-tenant isolation across API and PostgreSQL composite foreign keys', async () => {
    // Seed Tenant B staff in same DB and spin up Tenant B app instance
    await harness.db.query(
      `INSERT INTO staff_users (tenant_id, id, username, display_name, password_hash, role, is_active)
       VALUES ($1, '33333333-3333-4333-8333-333333333301', 'boss_b', 'B店店长', $2, 'MANAGER', TRUE)`,
      [TENANT_B, hashPassword('bossb123456')],
    );
    const harnessB = await setupHarness({
      db: harness.db,
      tenantId: TENANT_B,
      photoDir: harness.photoDir,
    });

    const bossA = await loginAs(harness.app, 'boss', 'boss123456');
    const bossB = await loginAs(harnessB.app, 'boss_b', 'bossb123456');

    // Attempt to spoof tenant_id in body -> rejected
    const spoof = await bossA.post('/api/v1/staff/orders').send({
      tenant_id: TENANT_B,
      customer_name: '伪造测试',
      phone: '13800138010',
      amount_fen: 1000,
      expected_pickup_date: '2027-01-05',
      create_request_id: generateUuid(),
      items: [{ garment_type: '衬衫', quantity: 1 }],
    });
    expect(spoof.status).toBe(400);

    // Create order in Tenant A
    const orderA = await bossA.post('/api/v1/staff/orders').send({
      customer_name: 'A店客户',
      phone: '13800138010',
      amount_fen: 2200,
      expected_pickup_date: '2027-01-05',
      create_request_id: generateUuid(),
      items: [{ garment_type: '风衣', quantity: 1 }],
    });
    expect(orderA.status).toBe(201);

    // Tenant B cannot read, preview, or mutate Tenant A's order
    const crossDetail = await bossB.get(`/api/v1/staff/orders/${orderA.body.id}`);
    expect(crossDetail.status).toBe(404);

    const crossPreview = await bossB
      .post('/api/v1/staff/pickups/preview')
      .send({ pickup_code: orderA.body.pickup_code });
    expect(crossPreview.status).toBe(422);

    const crossTrans = await bossB
      .post(`/api/v1/staff/orders/${orderA.body.id}/transitions`)
      .send({ action: 'START_WASH', item_ids: [orderA.body.items[0].id], version: 1 });
    expect(crossTrans.status).toBe(404);

    // Direct PostgreSQL composite FK rejects cross-tenant item insertion
    await expect(
      harness.db.query(
        `INSERT INTO order_items (tenant_id, id, order_id, item_no, garment_type, status)
         VALUES ($1, $2, $3, 99, '跨店非法件', 'RECEIVED')`,
        [TENANT_B, generateUuid(), orderA.body.id],
      ),
    ).rejects.toThrow();
  });

  it('T11: Wrong code, incomplete item_ids, stale version, and concurrent issue vs pickup', async () => {
    const clerk = await loginAs(harness.app, 'clerk', 'clerk123456');
    const created = await clerk.post('/api/v1/staff/orders').send({
      customer_name: '并发冲突测试',
      phone: '13800138011',
      amount_fen: 3000,
      expected_pickup_date: '2027-01-05',
      create_request_id: generateUuid(),
      items: [
        { garment_type: '西装', quantity: 1 },
        { garment_type: '领带', quantity: 1 },
      ],
    });
    const orderId = created.body.id;
    const [i1, i2] = created.body.items.map((i: { id: string }) => i.id);
    const code = created.body.pickup_code;

    await clerk.post(`/api/v1/staff/orders/${orderId}/transitions`).send({ action: 'START_WASH', item_ids: [i1, i2], version: 1 });
    await clerk.post(`/api/v1/staff/orders/${orderId}/transitions`).send({ action: 'MARK_READY', item_ids: [i1, i2], version: 2 });

    // Wrong pickup code -> 422
    const wrongCode = await clerk.post(`/api/v1/staff/orders/${orderId}/pickup`).send({
      pickup_code: code === '123456' ? '654321' : '123456',
      version: 3,
      item_ids: [i1, i2],
    });
    expect(wrongCode.status).toBe(422);

    // Missing one item -> 400
    const missingItem = await clerk.post(`/api/v1/staff/orders/${orderId}/pickup`).send({
      pickup_code: code,
      version: 3,
      item_ids: [i1],
    });
    expect(missingItem.status).toBe(400);

    // Stale version -> 409 VERSION_CONFLICT
    const staleVer = await clerk.post(`/api/v1/staff/orders/${orderId}/pickup`).send({
      pickup_code: code,
      version: 2,
      item_ids: [i1, i2],
    });
    expect(staleVer.status).toBe(409);
    expect(staleVer.body.error.code).toBe('VERSION_CONFLICT');

    // Concurrent REPORT_ISSUE vs PICKUP -> exactly one succeeds
    const [rIssue, rPickup] = await Promise.all([
      clerk.post(`/api/v1/staff/orders/${orderId}/issues`).send({
        item_id: i1,
        issue_kind: 'DAMAGED',
        reason: '交付前发现破损',
        version: 3,
      }),
      clerk.post(`/api/v1/staff/orders/${orderId}/pickup`).send({
        pickup_code: code,
        version: 3,
        item_ids: [i1, i2],
      }),
    ]);
    expect([rIssue.status, rPickup.status].sort()).toEqual([200, 409]);
  });

  it('T12: AI note-tags (4A) respects negation, flags ambiguous accessory, sanitizes rogue LLM, degrades safely', async () => {
    const clerk = await loginAs(harness.app, 'clerk', 'clerk123456');

    // Deterministic built-in rules on spec's exact example
    const res = await clerk.post('/api/v1/staff/ai/note-tags').send({
      items: [
        { temp_item_no: 1, garment_type: '黑色外套' },
        { temp_item_no: 2, garment_type: '米色围巾' },
      ],
      text: '外套左袖油点，原来少一颗扣子。围巾没破，腰带他带走了。',
    });
    expect(res.status).toBe(200);
    const coat = res.body.suggestions.find((s: { temp_item_no: number }) => s.temp_item_no === 1);
    const scarf = res.body.suggestions.find((s: { temp_item_no: number }) => s.temp_item_no === 2);
    expect(coat.tags).toContain('左袖油点');
    expect(coat.existing_damage.some((d: string) => d.includes('扣'))).toBe(true);
    expect(scarf).toBeUndefined(); // "围巾没破" must NOT flag damage
    expect(res.body.needs_confirmation.length).toBeGreaterThanOrEqual(1);
    expect(res.body.needs_confirmation[0].question).toContain('腰带');

    // Malicious LLM output with invalid temp_item_no & forbidden amount_fen -> stripped cleanly
    const rogueHarness = await setupHarness({
      customAiFetcher: async () => ({
        amount_fen: 999999,
        status: 'PICKED_UP',
        suggestions: [
          { temp_item_no: 1, tags: ['油渍'], amount_fen: 1 },
          { temp_item_no: 99, tags: ['伪造件号'] },
        ],
      }),
    });
    const rogueClerk = await loginAs(rogueHarness.app, 'clerk', 'clerk123456');
    const rogueRes = await rogueClerk.post('/api/v1/staff/ai/note-tags').send({
      items: [{ temp_item_no: 1, garment_type: '外套' }],
      text: '有油渍',
    });
    expect(rogueRes.status).toBe(200);
    expect(rogueRes.body.amount_fen).toBeUndefined();
    expect(rogueRes.body.status).toBeUndefined();
    expect(rogueRes.body.suggestions).toHaveLength(1);
    expect(rogueRes.body.suggestions[0].temp_item_no).toBe(1);
    expect(rogueRes.body.suggestions[0].amount_fen).toBeUndefined();
    await rogueHarness.cleanup();

    // Unavailable AI degrades safely to fallback_manual
    const failHarness = await setupHarness({
      customAiFetcher: async () => {
        throw new Error('upstream 503');
      },
    });
    const failClerk = await loginAs(failHarness.app, 'clerk', 'clerk123456');
    const failRes = await failClerk.post('/api/v1/staff/ai/note-tags').send({
      items: [{ temp_item_no: 1, garment_type: '外套' }],
      text: '领口有点脏',
    });
    expect(failRes.status).toBe(200);
    expect(failRes.body.source).toBe('fallback_manual');
    expect(failRes.body.raw_text).toBe('领口有点脏');
    await failHarness.cleanup();
  });

  it('T13 + T14: Pre-pickup REWASH resets ready_at & rack; overdue MOVE_RACK preserves ready_at & overdue_days', async () => {
    const clerk = await loginAs(harness.app, 'clerk', 'clerk123456');

    harness.setNow('2026-12-29T02:00:00.000Z');
    const created = await clerk.post('/api/v1/staff/orders').send({
      customer_name: '返洗移库测试',
      phone: '13800138013',
      amount_fen: 3990,
      expected_pickup_date: '2026-12-29',
      create_request_id: generateUuid(),
      items: [
        { garment_type: '外套', quantity: 1 },
        { garment_type: '围巾', quantity: 1 },
      ],
    });
    const orderId = created.body.id;
    const [coatId, scarfId] = created.body.items.map((i: { id: string }) => i.id);

    await clerk.post(`/api/v1/staff/orders/${orderId}/transitions`).send({ action: 'START_WASH', item_ids: [coatId, scarfId], version: 1 });
    await clerk.post(`/api/v1/staff/orders/${orderId}/transitions`).send({ action: 'MARK_READY', item_ids: [coatId], version: 2, rack_no: 'A-12' });
    await clerk.post(`/api/v1/staff/orders/${orderId}/transitions`).send({ action: 'MARK_READY', item_ids: [scarfId], version: 3, rack_no: 'B-03' });

    // Capture preview before rewash
    const stalePreview = await clerk
      .post('/api/v1/staff/pickups/preview')
      .send({ pickup_code: created.body.pickup_code });
    expect(stalePreview.body.version).toBe(4);

    // Rewash ONLY coat
    const rewash = await clerk.post(`/api/v1/staff/orders/${orderId}/transitions`).send({
      action: 'REWASH',
      item_ids: [coatId],
      version: 4,
      reason: '左袖油点仍有残留',
    });
    expect(rewash.status).toBe(200);
    expect(rewash.body.status).toBe('WASHING');
    expect(rewash.body.ready_at).toBeNull();
    expect(rewash.body.items[0].rack_no).toBeNull();
    expect(rewash.body.items[1].rack_no).toBe('B-03');

    // Old preview version cannot pickup
    const stalePickup = await clerk.post(`/api/v1/staff/orders/${orderId}/pickup`).send({
      pickup_code: created.body.pickup_code,
      version: 4,
      item_ids: [coatId, scarfId],
    });
    expect(stalePickup.status).toBe(409);

    // Mark coat READY again on 2026-12-30 -> new ready_at on Dec 30
    harness.setNow('2026-12-30T03:00:00.000Z');
    const readyAgain = await clerk.post(`/api/v1/staff/orders/${orderId}/transitions`).send({
      action: 'MARK_READY',
      item_ids: [coatId],
      version: 5,
      rack_no: 'A-12',
    });
    expect(readyAgain.status).toBe(200);
    expect(readyAgain.body.status).toBe('READY');
    const readyAtBeforeMove = readyAgain.body.ready_at;

    // Move to 2027-01-02 (3 days after Dec 30) -> MOVE_RACK A-12 -> K-05 preserves ready_at & overdue_days
    harness.setNow('2027-01-02T03:00:00.000Z');
    const moveRes = await clerk.post(`/api/v1/staff/orders/${orderId}/transitions`).send({
      action: 'MOVE_RACK',
      item_ids: [coatId],
      version: 6,
      rack_no: 'K-05',
    });
    expect(moveRes.status).toBe(200);
    expect(moveRes.body.status).toBe('READY');
    expect(moveRes.body.ready_at).toBe(readyAtBeforeMove);
    expect(moveRes.body.overdue_days).toBe(3);

    const previewAfterMove = await clerk
      .post('/api/v1/staff/pickups/preview')
      .send({ pickup_code: created.body.pickup_code });
    expect(previewAfterMove.body.deliverable_items[0].rack_no).toBe('K-05');
    expect(previewAfterMove.body.can_pickup).toBe(true);
  });

  it('T15: Manager-only pickup code reissue invalidates old code & new code works', async () => {
    const clerk = await loginAs(harness.app, 'clerk', 'clerk123456');
    const boss = await loginAs(harness.app, 'boss', 'boss123456');

    const created = await clerk.post('/api/v1/staff/orders').send({
      customer_name: '换码测试',
      phone: '13800138015',
      amount_fen: 1900,
      expected_pickup_date: '2027-01-05',
      create_request_id: generateUuid(),
      items: [{ garment_type: '裙子', quantity: 1 }],
    });
    const orderId = created.body.id;
    const itemId = created.body.items[0].id;
    const oldCode = created.body.pickup_code;

    await clerk.post(`/api/v1/staff/orders/${orderId}/transitions`).send({ action: 'START_WASH', item_ids: [itemId], version: 1 });
    await clerk.post(`/api/v1/staff/orders/${orderId}/transitions`).send({ action: 'MARK_READY', item_ids: [itemId], version: 2 });

    // Clerk forbidden from reissuing
    const clerkReissue = await clerk.post(`/api/v1/staff/orders/${orderId}/pickup-code/reissue`).send({
      reason: '顾客丢了小票',
      version: 3,
    });
    expect(clerkReissue.status).toBe(403);

    // Manager reissues
    const bossReissue = await boss.post(`/api/v1/staff/orders/${orderId}/pickup-code/reissue`).send({
      reason: '顾客当面核实手机号后申请换码',
      version: 3,
    });
    expect(bossReissue.status).toBe(200);
    const newCode = bossReissue.body.pickup_code;
    expect(newCode).toMatch(/^\d{6}$/);
    expect(newCode).not.toBe(oldCode);

    // Old code fails, new code succeeds
    const oldFail = await clerk.post(`/api/v1/staff/orders/${orderId}/pickup`).send({
      pickup_code: oldCode,
      version: 4,
      item_ids: [itemId],
    });
    expect(oldFail.status).toBe(422);

    const newOk = await clerk.post(`/api/v1/staff/orders/${orderId}/pickup`).send({
      pickup_code: newCode,
      version: 4,
      item_ids: [itemId],
    });
    expect(newOk.status).toBe(200);
  });

  it('T19: Watermarked photo archival (upload, staff-only read, cross-tenant block, public privacy, terminal lock)', async () => {
    const clerk = await loginAs(harness.app, 'clerk', 'clerk123456');

    const created = await clerk.post('/api/v1/staff/orders').send({
      customer_name: '张三（演示）',
      phone: '13800138019',
      amount_fen: 4500,
      expected_pickup_date: '2027-01-05',
      create_request_id: generateUuid(),
      items: [{ garment_type: '白色羽绒服', quantity: 1 }],
    });
    const orderId = created.body.id;
    const itemId = created.body.items[0].id;

    // Upload watermarked photo (contains time, customer name, phone, voice-transcribed garment detail)
    const uploadRes = await clerk
      .post(`/api/v1/staff/orders/${orderId}/items/${itemId}/photos`)
      .send({
        image_base64: TINY_PNG_DATA_URL,
        garment_detail: '白色羽绒服，右袖口有轻微油渍，帽子毛领随衣',
        watermark_text:
          '2026-12-29 10:00 | 张三（演示） | 13800138019 | 白色羽绒服，右袖口有轻微油渍，帽子毛领随衣',
        taken_at: '2026-12-29T02:00:00.000Z',
      });
    expect(uploadRes.status).toBe(201);
    const photoId = uploadRes.body.id;
    const fileUrl = uploadRes.body.file_url as string;

    // Staff detail includes photo metadata
    const detailRes = await clerk.get(`/api/v1/staff/orders/${orderId}`);
    expect(detailRes.body.items[0].photos).toHaveLength(1);
    expect(detailRes.body.items[0].photos[0].watermark_text).toContain('13800138019');

    // Authenticated staff can fetch photo binary with private, no-store header
    const fileRes = await clerk.get(fileUrl);
    expect(fileRes.status).toBe(200);
    expect(fileRes.headers['content-type']).toContain('image/png');
    expect(fileRes.headers['cache-control']).toContain('private');
    expect(fileRes.headers['cache-control']).toContain('no-store');
    expect(fileRes.body.length).toBeGreaterThan(20);

    // Unauthenticated request to photo file MUST be blocked (401)
    const unauthFile = await request(harness.app).get(fileUrl);
    expect(unauthFile.status).toBe(401);

    // Public customer lookup MUST NEVER expose photos or watermark text
    const pubLookup = await request(harness.app).post('/api/v1/public/orders/lookup').send({
      order_no: created.body.order_no,
      phone_last4: '8019',
    });
    expect(pubLookup.status).toBe(200);
    expect(pubLookup.body.items[0].photos).toBeUndefined();
    expect(JSON.stringify(pubLookup.body)).not.toContain(photoId);
    expect(JSON.stringify(pubLookup.body)).not.toContain('13800138019');

    // Cross-tenant staff cannot access the photo
    await harness.db.query(
      `INSERT INTO staff_users (tenant_id, id, username, display_name, password_hash, role, is_active)
       VALUES ($1, '44444444-4444-4444-8444-444444444401', 'boss_b2', 'B店长', $2, 'MANAGER', TRUE)`,
      [TENANT_B, hashPassword('bossb123456')],
    );
    const harnessB = await setupHarness({
      db: harness.db,
      tenantId: TENANT_B,
      photoDir: harness.photoDir,
    });
    const bossB = await loginAs(harnessB.app, 'boss_b2', 'bossb123456');
    const crossFile = await bossB.get(fileUrl);
    expect(crossFile.status).toBe(404);

    // Upload a 2nd photo & delete it while order is active
    const upload2 = await clerk
      .post(`/api/v1/staff/orders/${orderId}/items/${itemId}/photos`)
      .send({
        image_base64: TINY_PNG_DATA_URL,
        garment_detail: '误拍照片',
        watermark_text: '2026-12-29 10:01 | 张三（演示） | 13800138019 | 误拍照片',
      });
    expect(upload2.status).toBe(201);
    const del2 = await clerk.delete(
      `/api/v1/staff/orders/${orderId}/items/${itemId}/photos/${upload2.body.id}`,
    );
    expect(del2.status).toBe(200);

    // Complete order pickup -> terminal order locks photo deletion & further uploads
    await clerk.post(`/api/v1/staff/orders/${orderId}/transitions`).send({ action: 'START_WASH', item_ids: [itemId], version: 1 });
    await clerk.post(`/api/v1/staff/orders/${orderId}/transitions`).send({ action: 'MARK_READY', item_ids: [itemId], version: 2 });
    await clerk.post(`/api/v1/staff/orders/${orderId}/pickup`).send({ pickup_code: created.body.pickup_code, version: 3, item_ids: [itemId] });

    const delLocked = await clerk.delete(
      `/api/v1/staff/orders/${orderId}/items/${itemId}/photos/${photoId}`,
    );
    expect(delLocked.status).toBe(409);

    const uploadLocked = await clerk
      .post(`/api/v1/staff/orders/${orderId}/items/${itemId}/photos`)
      .send({
        image_base64: TINY_PNG_DATA_URL,
        garment_detail: '取走后补传',
        watermark_text: 'test',
      });
    expect(uploadLocked.status).toBe(409);
  });

  it('T20: Single-owner no-login mode, brand/tag_no, phone-tail sort, and 2-state direct settle', async () => {
    const ownerHarness = await setupHarness({ singleOwnerMode: true });

    // No login needed in single-owner mode; create two orders to verify phone-tail ascending sort
    const created = await request(ownerHarness.app).post('/api/v1/staff/orders').send({
      customer_name: '李奶奶（自营演示）',
      phone: '13800138200',
      amount_fen: 2600,
      expected_pickup_date: '2027-01-05',
      create_request_id: generateUuid(),
      items: [{ garment_type: '羽绒服', brand: '波司登', tag_no: '8200', quantity: 1 }],
    });
    expect(created.status).toBe(201);
    expect(created.body.items[0].brand).toBe('波司登');
    expect(created.body.items[0].tag_no).toBe('8200');
    const orderId = created.body.id;
    const itemId = created.body.items[0].id;

    const createdLowerTail = await request(ownerHarness.app).post('/api/v1/staff/orders').send({
      customer_name: '王伯伯（自营演示）',
      phone: '13800130012',
      amount_fen: 1800,
      expected_pickup_date: '2027-01-05',
      create_request_id: generateUuid(),
      items: [{ garment_type: '外套', brand: '优衣库', tag_no: '0012', quantity: 1 }],
    });
    expect(createdLowerTail.status).toBe(201);

    // view=all sorts unsettled orders ascending by 4-digit phone tail
    const allRes = await request(ownerHarness.app).get('/api/v1/staff/orders?view=all');
    expect(allRes.status).toBe(200);
    expect(allRes.body.orders.map((o: { phone_tail: string }) => o.phone_tail)).toEqual(['0012', '8200']);

    // Fuzzy search by partial name or tail phone
    const byName = await request(ownerHarness.app)
      .post('/api/v1/staff/orders/search')
      .send({ keyword: '李奶奶' });
    expect(byName.status).toBe(200);
    expect(byName.body.total).toBe(1);

    const byTail = await request(ownerHarness.app)
      .post('/api/v1/staff/orders/search')
      .send({ keyword: '8200' });
    expect(byTail.status).toBe(200);
    expect(byTail.body.total).toBe(1);

    // 2-state flow: direct settlement directly from RECEIVED -> PICKED_UP
    const directOk = await request(ownerHarness.app)
      .post(`/api/v1/staff/orders/${orderId}/pickup-direct`)
      .send({ version: 1, item_ids: [itemId] });
    expect(directOk.status).toBe(200);
    expect(directOk.body.status).toBe('PICKED_UP');
    expect(directOk.body.picked_up_count).toBe(1);

    // Settled order moves to completed view and leaves unsettled all view
    const completedRes = await request(ownerHarness.app).get('/api/v1/staff/orders?view=completed');
    expect(completedRes.status).toBe(200);
    expect(completedRes.body.orders.some((o: { id: string }) => o.id === orderId)).toBe(true);

    // Duplicate direct pickup still blocked as ALREADY_PICKED_UP
    const dupDirect = await request(ownerHarness.app)
      .post(`/api/v1/staff/orders/${orderId}/pickup-direct`)
      .send({ version: 2, item_ids: [itemId] });
    expect(dupDirect.status).toBe(409);
    expect(dupDirect.body.error.code).toBe('ALREADY_PICKED_UP');

    await ownerHarness.cleanup();
  });

  it('T21: One-sentence voice order parser extracts customer, phone, items, brand, wash method, note, amount, and date', async () => {
    const ownerHarness = await setupHarness({ singleOwnerMode: true });

    const res = await request(ownerHarness.app)
      .post('/api/v1/staff/ai/voice-order')
      .send({
        text: '张阿姨 13800138103，两件波司登黑色羽绒服水洗，左袖油点，一件耐克外套干洗，一共80块，后天取',
        known_brands: ['波司登', '耐克', '鄂尔多斯'],
        today: '2026-12-29',
      });

    expect(res.status).toBe(200);
    expect(res.body.customer_name).toBe('张阿姨');
    expect(res.body.phone).toBe('13800138103');
    expect(res.body.phone_tail).toBe('8103');
    expect(res.body.amount_yuan).toBe('80');
    expect(res.body.expected_pickup_date).toBe('2026-12-31');
    expect(res.body.items).toHaveLength(2);
    expect(res.body.items[0]).toMatchObject({
      garment_type: '羽绒服',
      quantity: 2,
      brand: '波司登',
      service_type: '水洗',
    });
    expect(res.body.items[0].note).toContain('油点');
    expect(res.body.items[1]).toMatchObject({
      garment_type: '外套',
      quantity: 1,
      brand: '耐克',
      service_type: '干洗',
    });
    expect(res.body.missing_fields).toEqual([]);

    await ownerHarness.cleanup();
  });

  it('T22: Billing stats endpoint aggregates total, settled, open amounts in exact integer fen', async () => {
    const ownerHarness = await setupHarness({ singleOwnerMode: true });

    const o1 = await request(ownerHarness.app).post('/api/v1/staff/orders').send({
      customer_name: '账单甲',
      phone: '13800138901',
      amount_fen: 5000,
      expected_pickup_date: '2027-01-05',
      create_request_id: generateUuid(),
      items: [{ garment_type: '羽绒服', brand: '波司登', quantity: 2 }],
    });
    const o2 = await request(ownerHarness.app).post('/api/v1/staff/orders').send({
      customer_name: '账单乙',
      phone: '13800138902',
      amount_fen: 3000,
      expected_pickup_date: '2027-01-05',
      create_request_id: generateUuid(),
      items: [{ garment_type: '大衣', brand: '优衣库', quantity: 1 }],
    });
    expect(o1.status).toBe(201);
    expect(o2.status).toBe(201);

    // Settle o2 directly
    const settleRes = await request(ownerHarness.app)
      .post(`/api/v1/staff/orders/${o2.body.id}/pickup-direct`)
      .send({ version: 1, item_ids: [o2.body.items[0].id] });
    expect(settleRes.status).toBe(200);

    const statsRes = await request(ownerHarness.app).get('/api/v1/staff/stats/billing?range=all');
    expect(statsRes.status).toBe(200);
    expect(statsRes.body.summary).toMatchObject({
      total_orders: 2,
      total_items: 3,
      total_amount_fen: 8000,
      settled_orders: 1,
      settled_amount_fen: 3000,
      open_orders: 1,
      open_amount_fen: 5000,
      avg_order_fen: 4000,
    });
    expect(statsRes.body.daily.length).toBeGreaterThanOrEqual(1);
    expect(statsRes.body.top_garments[0]).toMatchObject({ name: '羽绒服', count: 2 });
    expect(statsRes.body.top_brands.some((b: { name: string }) => b.name === '波司登')).toBe(true);

    // T23: AI billing query on exact real DB data
    const aiRev = await request(ownerHarness.app)
      .post('/api/v1/staff/ai/billing-query')
      .send({ question: '一共收了多少钱？还有多少未结单？' });
    expect(aiRev.status).toBe(200);
    expect(aiRev.body.answer).toContain('80.00');
    expect(aiRev.body.answer).toContain('50.00');

    const aiCust = await request(ownerHarness.app)
      .post('/api/v1/staff/ai/billing-query')
      .send({ question: '查一下尾号 8901 的账单' });
    expect(aiCust.status).toBe(200);
    expect(aiCust.body.answer).toContain('账单甲');
    expect(aiCust.body.matched_orders).toHaveLength(1);

    const aiTop = await request(ownerHarness.app)
      .post('/api/v1/staff/ai/billing-query')
      .send({ question: '洗得最多的是什么衣服和品牌？' });
    expect(aiTop.status).toBe(200);
    expect(aiTop.body.answer).toContain('羽绒服');
    expect(aiTop.body.answer).toContain('波司登');

    await ownerHarness.cleanup();
  });
});
