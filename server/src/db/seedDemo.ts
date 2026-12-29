import { loadConfig, type AppConfig } from '../config.js';
import { createDbClient, type DbClient } from './client.js';
import { runMigrations, seedDefaultStaff } from './migrate.js';
import { computeCreateFingerprint, computePickupCodeMac, generateUuid } from '../utils/crypto.js';
import { formatStoreDate } from '../utils/time.js';
import { fileURLToPath } from 'node:url';

function shiftDays(base: Date, days: number): Date {
  return new Date(base.getTime() + days * 24 * 60 * 60 * 1000);
}

interface DemoSeedSpec {
  orderNo: string;
  pickupCode: string;
  customerName: string;
  phone: string;
  amountFen: number;
  receivedAt: Date;
  expectedPickupDate: string;
  status: 'RECEIVED' | 'WASHING' | 'READY' | 'ON_HOLD';
  readyAt: Date | null;
  note: string | null;
  items: Array<{
    garmentType: string;
    color: string;
    serviceType: string;
    existingDamage: string | null;
    accessories: string | null;
    note: string | null;
    rackNo: string | null;
    status: 'RECEIVED' | 'WASHING' | 'READY';
    issueKind: 'MISSING' | 'DAMAGED' | null;
    issueNote: string | null;
  }>;
}

export async function seedDemoOrders(db: DbClient, config: AppConfig): Promise<number> {
  const tenantId = config.defaultTenantId;
  const bossId = '22222222-2222-4222-8222-222222222201';
  const now = new Date();

    const specs: DemoSeedSpec[] = [
      {
        orderNo: 'DEMO00010001',
        pickupCode: '112233',
        customerName: '林阿姨（演示）',
        phone: '13800138101',
        amountFen: 4200,
        receivedAt: now,
        expectedPickupDate: formatStoreDate(shiftDays(now, 3)),
        status: 'RECEIVED',
        readyAt: null,
        note: '【演示数据】今日新收订单，可演示开洗与补拍水印照',
        items: [
          {
            garmentType: '黑色外套',
            color: '黑色',
            serviceType: '干洗',
            existingDamage: '原来少一颗扣子',
            accessories: '腰带顾客已带走',
            note: '左袖油点',
            rackNo: null,
            status: 'RECEIVED',
            issueKind: null,
            issueNote: null,
          },
          {
            garmentType: '米色围巾',
            color: '米色',
            serviceType: '干洗',
            existingDamage: '已确认无旧损',
            accessories: '无附件',
            note: null,
            rackNo: null,
            status: 'RECEIVED',
            issueKind: null,
            issueNote: null,
          },
        ],
      },
      {
        orderNo: 'DEMO00010002',
        pickupCode: '223344',
        customerName: '陈先生（演示）',
        phone: '13800138102',
        amountFen: 5800,
        receivedAt: now,
        expectedPickupDate: formatStoreDate(shiftDays(now, 2)),
        status: 'WASHING',
        readyAt: null,
        note: '【演示数据】混合进度：1件已洗好上架，1件洗涤中',
        items: [
          {
            garmentType: '西装',
            color: '藏青',
            serviceType: '精洗',
            existingDamage: '已确认无旧损',
            accessories: '无附件',
            note: '肩部轻度灰尘',
            rackNo: null,
            status: 'WASHING',
            issueKind: null,
            issueNote: null,
          },
          {
            garmentType: '衬衫',
            color: '白色',
            serviceType: '水洗',
            existingDamage: '已确认无旧损',
            accessories: '无附件',
            note: '领口发黄重点处理',
            rackNo: 'B-03',
            status: 'READY',
            issueKind: null,
            issueNote: null,
          },
        ],
      },
      {
        orderNo: 'DEMO00010003',
        pickupCode: '102488',
        customerName: '周女士（演示）',
        phone: '13800138103',
        amountFen: 3990,
        receivedAt: shiftDays(now, -1),
        expectedPickupDate: formatStoreDate(shiftDays(now, 1)),
        status: 'READY',
        readyAt: now,
        note: '【演示数据】全部备齐待取，可直接演示顾客查单与验码核销',
        items: [
          {
            garmentType: '大衣',
            color: '驼色',
            serviceType: '干洗',
            existingDamage: '已确认无旧损',
            accessories: '腰带顾客已带走',
            note: '下摆轻污已洗净',
            rackNo: 'A-12',
            status: 'READY',
            issueKind: null,
            issueNote: null,
          },
          {
            garmentType: '毛衣',
            color: '米色',
            serviceType: '精洗',
            existingDamage: '轻微起球',
            accessories: '无附件',
            note: null,
            rackNo: 'A-12',
            status: 'READY',
            issueKind: null,
            issueNote: null,
          },
        ],
      },
      {
        orderNo: 'DEMO00010004',
        pickupCode: '204866',
        customerName: '赵大叔（演示）',
        phone: '13800138104',
        amountFen: 4900,
        receivedAt: shiftDays(now, -6),
        expectedPickupDate: formatStoreDate(shiftDays(now, -3)),
        status: 'READY',
        readyAt: shiftDays(now, -3),
        note: '【演示数据】已逾期 3 天，可演示移库后仍保持可取',
        items: [
          {
            garmentType: '羽绒服',
            color: '深灰',
            serviceType: '水洗',
            existingDamage: '袖口磨损',
            accessories: '帽子毛领随衣',
            note: '超期暂存高架',
            rackNo: 'K-05',
            status: 'READY',
            issueKind: null,
            issueNote: null,
          },
        ],
      },
      {
        orderNo: 'DEMO00010005',
        pickupCode: '305977',
        customerName: '孙小姐（演示）',
        phone: '13800138105',
        amountFen: 3500,
        receivedAt: shiftDays(now, -2),
        expectedPickupDate: formatStoreDate(shiftDays(now, 1)),
        status: 'ON_HOLD',
        readyAt: null,
        note: '【演示数据】往日未完成 + 异常挂起，可演示店长解除或结案',
        items: [
          {
            garmentType: '连衣裙',
            color: '红色',
            serviceType: '精洗',
            existingDamage: '已确认无旧损',
            accessories: '胸针随衣',
            note: null,
            rackNo: null,
            status: 'WASHING',
            issueKind: 'MISSING',
            issueNote: '烘干区暂未核对到胸针，待店长复查',
          },
        ],
      },
    ];

    let inserted = 0;

    for (const spec of specs) {
      const exists = await db.query<{ id: string }>(
        'SELECT id FROM orders WHERE tenant_id = $1 AND order_no = $2',
        [tenantId, spec.orderNo],
      );
      if (exists.rows.length > 0) continue;

      await db.withTransaction(async (tx) => {
        // Upsert customer
        let customerId: string;
        const custRes = await tx.query<{ id: string }>(
          'SELECT id FROM customers WHERE tenant_id = $1 AND phone = $2',
          [tenantId, spec.phone],
        );
        if (custRes.rows.length > 0) {
          customerId = custRes.rows[0].id;
        } else {
          customerId = generateUuid();
          await tx.query(
            `INSERT INTO customers (tenant_id, id, name, phone, created_at)
             VALUES ($1, $2, $3, $4, $5)`,
            [tenantId, customerId, spec.customerName, spec.phone, spec.receivedAt],
          );
        }

        const orderId = generateUuid();
        const mac = computePickupCodeMac(config.hmacSecret, tenantId, spec.pickupCode);
        const reqId = generateUuid();
        const fp = computeCreateFingerprint(config.hmacSecret, { seed: spec.orderNo });

        await tx.query(
          `INSERT INTO orders (
             tenant_id, id, order_no, customer_id, customer_name, created_by,
             received_at, amount_fen, expected_pickup_date, note, status, version,
             ready_at, picked_up_at, picked_up_by, pickup_code_mac,
             create_request_id, create_fingerprint
           ) VALUES (
             $1, $2, $3, $4, $5, $6,
             $7, $8, $9, $10, $11, 1,
             $12, NULL, NULL, $13,
             $14, $15
           )`,
          [
            tenantId,
            orderId,
            spec.orderNo,
            customerId,
            spec.customerName,
            bossId,
            spec.receivedAt,
            spec.amountFen,
            spec.expectedPickupDate,
            spec.note,
            spec.status,
            spec.readyAt,
            mac,
            reqId,
            fp,
          ],
        );

        let itemNo = 1;
        for (const item of spec.items) {
          const itemId = generateUuid();
          await tx.query(
            `INSERT INTO order_items (
               tenant_id, id, order_id, item_no, garment_type, note,
               color, service_type, existing_damage, accessories, tag_no,
               rack_no, status, issue_kind, issue_note
             ) VALUES (
               $1, $2, $3, $4, $5, $6,
               $7, $8, $9, $10, NULL,
               $11, $12, $13, $14
             )`,
            [
              tenantId,
              itemId,
              orderId,
              itemNo,
              item.garmentType,
              item.note,
              item.color,
              item.serviceType,
              item.existingDamage,
              item.accessories,
              item.rackNo,
              item.status,
              item.issueKind,
              item.issueNote,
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
               'RECEIVE', 1, NULL, $7,
               NULL, $8, NULL, $9,
               '演示样本初始化', NULL, $10, NULL
             )`,
            [
              tenantId,
              generateUuid(),
              orderId,
              itemId,
              bossId,
              spec.receivedAt,
              item.status,
              item.issueKind,
              spec.status,
              item.rackNo,
            ],
          );
          itemNo++;
        }
      });

      inserted++;
    }

  console.log(`[seed:demo] 完成：本次新增 ${inserted} 笔标注虚构演示订单（已存在自动跳过）。`);
  console.log('[seed:demo] 快捷演示凭证（均属虚构演示资料）：');
  console.log('  - 店长账号：boss / boss123456（店员：clerk / clerk123456）');
  console.log('  - 待取可核销单：DEMO00010003 | 手机尾号 8103 | 取衣码 102488（架号 A-12）');
  console.log('  - 逾期未取移库单：DEMO00010004 | 手机尾号 8104 | 取衣码 204866（架号 K-05）');
  console.log('  - 异常挂起往日单：DEMO00010005 | 手机尾号 8105 | 顾客查单显示“请联系门店”');
  return inserted;
}

const isCliEntry =
  process.argv[1] && fileURLToPath(import.meta.url).toLowerCase() === process.argv[1].toLowerCase();

if (isCliEntry) {
  (async () => {
    const config = loadConfig();
    const db = await createDbClient({
      databaseUrl: config.databaseUrl,
      pgliteDataDir: config.pgliteDataDir,
    });
    try {
      await runMigrations(db);
      await seedDefaultStaff(db, config.defaultTenantId);
      await seedDemoOrders(db, config);
    } finally {
      await db.close();
    }
  })().catch((err) => {
    console.error('[seed:demo] failed:', err);
    process.exit(1);
  });
}
