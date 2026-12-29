import type { AppConfig } from '../config.js';
import { formatStoreDate } from '../utils/time.js';

export interface BillingQueryOrderRecord {
  id: string;
  order_no: string;
  customer_name: string;
  phone: string;
  phone_tail: string;
  amount_fen: number;
  status: string;
  received_at: string;
  received_date: string;
  expected_pickup_date: string;
  picked_up_at: string | null;
  overdue_days: number;
  items: Array<{
    garment_type: string;
    brand: string | null;
    service_type: string | null;
  }>;
}

export interface AiBillingQueryMetric {
  label: string;
  value: string;
  tone?: 'blue' | 'emerald' | 'orange' | 'neutral';
}

export interface AiBillingQueryMatchedOrder {
  id: string;
  order_no: string;
  customer_name: string;
  phone: string;
  phone_tail: string;
  amount_fen: number;
  status: string;
  item_count: number;
  received_date: string;
  expected_pickup_date: string;
}

export interface AiBillingQueryResult {
  source: 'llm' | 'deterministic_rules';
  question: string;
  range_label: string;
  answer: string;
  metrics: AiBillingQueryMetric[];
  matched_orders: AiBillingQueryMatchedOrder[];
}

function formatFen(fen: number): string {
  const safe = Math.max(0, Math.trunc(fen));
  return `${Math.floor(safe / 100)}.${String(safe % 100).padStart(2, '0')}`;
}

function shiftIsoDate(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

function isSettled(status: string): boolean {
  return status === 'PICKED_UP' || status === 'EXCEPTION_CLOSED';
}

function toMatchedOrder(o: BillingQueryOrderRecord): AiBillingQueryMatchedOrder {
  return {
    id: o.id,
    order_no: o.order_no,
    customer_name: o.customer_name,
    phone: o.phone,
    phone_tail: o.phone_tail,
    amount_fen: o.amount_fen,
    status: o.status,
    item_count: o.items.length,
    received_date: o.received_date,
    expected_pickup_date: o.expected_pickup_date,
  };
}

function filterByTimeRange(
  orders: BillingQueryOrderRecord[],
  question: string,
  todayStr: string,
): { rangeLabel: string; scoped: BillingQueryOrderRecord[] } {
  if (/昨天|昨日/.test(question)) {
    const yesterday = shiftIsoDate(todayStr, -1);
    return {
      rangeLabel: `昨天（${yesterday}）`,
      scoped: orders.filter((o) => o.received_date === yesterday),
    };
  }
  if (/今天|今日|当天/.test(question)) {
    return {
      rangeLabel: `今日（${todayStr}）`,
      scoped: orders.filter((o) => o.received_date === todayStr),
    };
  }
  if (/近\s*7\s*天|近七天|最近一周|这周|本周/.test(question)) {
    const start = shiftIsoDate(todayStr, -6);
    return {
      rangeLabel: `近 7 天（${start} 至 ${todayStr}）`,
      scoped: orders.filter((o) => o.received_date >= start && o.received_date <= todayStr),
    };
  }
  if (/本月|这个月|当月/.test(question)) {
    const monthPrefix = todayStr.slice(0, 7);
    return {
      rangeLabel: `本月（${monthPrefix}）`,
      scoped: orders.filter((o) => o.received_date.startsWith(monthPrefix)),
    };
  }
  const exactDate = question.match(/(20\d{2})[-年/.](\d{1,2})[-月/.](\d{1,2})/);
  if (exactDate) {
    const dStr = `${exactDate[1]}-${exactDate[2].padStart(2, '0')}-${exactDate[3].padStart(2, '0')}`;
    return {
      rangeLabel: dStr,
      scoped: orders.filter((o) => o.received_date === dStr),
    };
  }
  return { rangeLabel: '全部历史', scoped: orders };
}

export function answerBillingQueryDeterministically(
  question: string,
  allOrders: BillingQueryOrderRecord[],
  todayStr: string = formatStoreDate(new Date()),
): AiBillingQueryResult {
  const q = question.trim();
  const { rangeLabel, scoped } = filterByTimeRange(allOrders, q, todayStr);

  // 1. Check customer / phone tail lookup
  const tailMatch = q.match(/(?:尾号|后四位|后4位)\s*[:：]?\s*(\d{4})/) || q.match(/\b(\d{4})\b/);
  const fullPhoneMatch = q.match(/1[3-9]\d{9}/);
  const customerMatches = scoped.filter((o) => {
    if (fullPhoneMatch && o.phone.includes(fullPhoneMatch[0])) return true;
    if (tailMatch && o.phone_tail === tailMatch[1]) return true;
    const shortName = o.customer_name.replace(/（.*?）|\(.*?\)/g, '').trim();
    if (shortName.length >= 2 && q.includes(shortName)) return true;
    return false;
  });

  if (customerMatches.length > 0 && (tailMatch || fullPhoneMatch || customerMatches.length < scoped.length)) {
    const totalFen = customerMatches.reduce((s, o) => s + o.amount_fen, 0);
    const open = customerMatches.filter((o) => !isSettled(o.status));
    const settled = customerMatches.filter((o) => isSettled(o.status));
    const openFen = open.reduce((s, o) => s + o.amount_fen, 0);
    const settledFen = settled.reduce((s, o) => s + o.amount_fen, 0);
    const totalItems = customerMatches.reduce((s, o) => s + o.items.length, 0);
    const sample = customerMatches[0];
    return {
      source: 'deterministic_rules',
      question: q,
      range_label: rangeLabel,
      answer: `${rangeLabel}查到「${sample.customer_name}（尾号 ${sample.phone_tail}）」共 ${customerMatches.length} 单（${totalItems} 件衣物），累计应收 ¥${formatFen(totalFen)}；其中已结单 ${settled.length} 单（¥${formatFen(settledFen)}），未结单 ${open.length} 单（¥${formatFen(openFen)}）。`,
      metrics: [
        { label: '累计应收', value: `¥${formatFen(totalFen)}`, tone: 'blue' },
        { label: '总单数 / 件数', value: `${customerMatches.length} 单 · ${totalItems} 件`, tone: 'neutral' },
        { label: '已结单', value: `${settled.length} 单 · ¥${formatFen(settledFen)}`, tone: 'emerald' },
        { label: '未结单', value: `${open.length} 单 · ¥${formatFen(openFen)}`, tone: 'orange' },
      ],
      matched_orders: customerMatches.slice(0, 12).map(toMatchedOrder),
    };
  }

  // 2. Check overdue / past expected pickup date
  if (/超期|逾期|超预计|没来取|滞留/.test(q)) {
    const overdueList = scoped.filter(
      (o) => !isSettled(o.status) && (o.overdue_days > 0 || o.expected_pickup_date < todayStr),
    );
    const overdueFen = overdueList.reduce((s, o) => s + o.amount_fen, 0);
    const overdueItems = overdueList.reduce((s, o) => s + o.items.length, 0);
    return {
      source: 'deterministic_rules',
      question: q,
      range_label: rangeLabel,
      answer:
        overdueList.length === 0
          ? `${rangeLabel}目前没有超过预计取衣日的未结单衣物，很干净！`
          : `${rangeLabel}共有 ${overdueList.length} 单（${overdueItems} 件衣物）已超过预计取衣日且尚未结单，涉及金额 ¥${formatFen(overdueFen)}，下方可直接点开联系顾客。`,
      metrics: [
        { label: '超期未结单', value: `${overdueList.length} 单`, tone: 'orange' },
        { label: '涉及衣物', value: `${overdueItems} 件`, tone: 'neutral' },
        { label: '涉及金额', value: `¥${formatFen(overdueFen)}`, tone: 'orange' },
      ],
      matched_orders: overdueList.slice(0, 15).map(toMatchedOrder),
    };
  }

  // 3. Check highest / most expensive order
  if (/最贵|最高|最大单|金额最高/.test(q)) {
    if (scoped.length === 0) {
      return {
        source: 'deterministic_rules',
        question: q,
        range_label: rangeLabel,
        answer: `${rangeLabel}暂无订单记录。`,
        metrics: [],
        matched_orders: [],
      };
    }
    const sorted = [...scoped].sort((a, b) => b.amount_fen - a.amount_fen);
    const top = sorted[0];
    return {
      source: 'deterministic_rules',
      question: q,
      range_label: rangeLabel,
      answer: `${rangeLabel}金额最高的一单是「${top.customer_name}（尾号 ${top.phone_tail}）」，共 ${top.items.length} 件衣物，应收 ¥${formatFen(top.amount_fen)}（${isSettled(top.status) ? '已结单' : '未结单'}）。`,
      metrics: [
        { label: '最高单金额', value: `¥${formatFen(top.amount_fen)}`, tone: 'blue' },
        { label: '客户尾号', value: `${top.customer_name} · ${top.phone_tail}`, tone: 'neutral' },
      ],
      matched_orders: sorted.slice(0, 5).map(toMatchedOrder),
    };
  }

  // 4. Check top garments / brands / specific brand or garment count
  if (/品牌|品类|什么衣服|哪种衣服|最多|排行/.test(q)) {
    const garmentMap = new Map<string, number>();
    const brandMap = new Map<string, number>();
    let totalItems = 0;

    for (const o of scoped) {
      for (const it of o.items) {
        totalItems++;
        garmentMap.set(it.garment_type, (garmentMap.get(it.garment_type) || 0) + 1);
        if (it.brand && it.brand.trim()) {
          const b = it.brand.trim();
          brandMap.set(b, (brandMap.get(b) || 0) + 1);
        }
      }
    }

    const topGarments = Array.from(garmentMap.entries()).sort((a, b) => b[1] - a[1]);
    const topBrands = Array.from(brandMap.entries()).sort((a, b) => b[1] - a[1]);

    const gText =
      topGarments.length > 0
        ? topGarments
            .slice(0, 3)
            .map(([n, c]) => `${n}（${c}件）`)
            .join('、')
        : '暂无';
    const bText =
      topBrands.length > 0
        ? topBrands
            .slice(0, 3)
            .map(([n, c]) => `${n}（${c}件）`)
            .join('、')
        : '暂未录入品牌记录';

    return {
      source: 'deterministic_rules',
      question: q,
      range_label: rangeLabel,
      answer: `${rangeLabel}共收衣 ${totalItems} 件。洗得最多的品类是：${gText}；常见品牌排行：${bText}。`,
      metrics: [
        { label: '衣物总件数', value: `${totalItems} 件`, tone: 'blue' },
        ...(topGarments[0]
          ? [{ label: '第一品类', value: `${topGarments[0][0]} · ${topGarments[0][1]} 件`, tone: 'emerald' as const }]
          : []),
        ...(topBrands[0]
          ? [{ label: '第一品牌', value: `${topBrands[0][0]} · ${topBrands[0][1]} 件`, tone: 'orange' as const }]
          : []),
      ],
      matched_orders: [],
    };
  }

  // 5. Check unsettled-only or settled-only focus
  const openList = scoped.filter((o) => !isSettled(o.status));
  const settledList = scoped.filter((o) => isSettled(o.status));
  const totalFen = scoped.reduce((s, o) => s + o.amount_fen, 0);
  const openFen = openList.reduce((s, o) => s + o.amount_fen, 0);
  const settledFen = settledList.reduce((s, o) => s + o.amount_fen, 0);
  const totalItems = scoped.reduce((s, o) => s + o.items.length, 0);
  const avgFen = scoped.length > 0 ? Math.round(totalFen / scoped.length) : 0;

  if (/未结单|没结单|未取|还没取|欠/.test(q) && !/已结单|总|一共|收了多少|营收|营业额/.test(q)) {
    const openItems = openList.reduce((s, o) => s + o.items.length, 0);
    return {
      source: 'deterministic_rules',
      question: q,
      range_label: rangeLabel,
      answer: `${rangeLabel}目前还有 ${openList.length} 单未结单（共 ${openItems} 件衣物），待收金额 ¥${formatFen(openFen)}。`,
      metrics: [
        { label: '未结单数', value: `${openList.length} 单 · ${openItems} 件`, tone: 'orange' },
        { label: '未结金额', value: `¥${formatFen(openFen)}`, tone: 'orange' },
        { label: '同期已结金额', value: `¥${formatFen(settledFen)}`, tone: 'emerald' },
      ],
      matched_orders: openList.slice(0, 12).map(toMatchedOrder),
    };
  }

  if (/已结单|已取|结了多少|实收/.test(q) && !/未结单|总|一共|营收|营业额/.test(q)) {
    const settledItems = settledList.reduce((s, o) => s + o.items.length, 0);
    return {
      source: 'deterministic_rules',
      question: q,
      range_label: rangeLabel,
      answer: `${rangeLabel}已结单共 ${settledList.length} 单（${settledItems} 件衣物），已结金额 ¥${formatFen(settledFen)}。`,
      metrics: [
        { label: '已结单数', value: `${settledList.length} 单 · ${settledItems} 件`, tone: 'emerald' },
        { label: '已结金额', value: `¥${formatFen(settledFen)}`, tone: 'emerald' },
        { label: '同期未结金额', value: `¥${formatFen(openFen)}`, tone: 'orange' },
      ],
      matched_orders: settledList.slice(0, 12).map(toMatchedOrder),
    };
  }

  // 6. Default comprehensive revenue summary
  return {
    source: 'deterministic_rules',
    question: q,
    range_label: rangeLabel,
    answer:
      scoped.length === 0
        ? `${rangeLabel}暂时还没有账单记录。`
        : `${rangeLabel}共收衣 ${scoped.length} 单（${totalItems} 件），总应收 ¥${formatFen(totalFen)}，单均 ¥${formatFen(avgFen)}；其中已结单 ${settledList.length} 单（¥${formatFen(settledFen)}），未结单 ${openList.length} 单（¥${formatFen(openFen)}）。`,
    metrics: [
      { label: '总应收', value: `¥${formatFen(totalFen)}`, tone: 'blue' },
      { label: '总单数 / 件数', value: `${scoped.length} 单 · ${totalItems} 件`, tone: 'neutral' },
      { label: '已结单', value: `¥${formatFen(settledFen)}（${settledList.length}单）`, tone: 'emerald' },
      { label: '未结单', value: `¥${formatFen(openFen)}（${openList.length}单）`, tone: 'orange' },
    ],
    matched_orders: scoped.slice(0, 8).map(toMatchedOrder),
  };
}

export async function generateAiBillingAnswer(
  question: string,
  allOrders: BillingQueryOrderRecord[],
  todayStr: string,
  config: AppConfig,
): Promise<AiBillingQueryResult> {
  const deterministic = answerBillingQueryDeterministically(question, allOrders, todayStr);

  if (config.aiApiUrl && config.aiApiKey && config.aiModel) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      const res = await fetch(config.aiApiUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.aiApiKey}`,
        },
        signal: controller.signal,
        body: JSON.stringify({
          model: config.aiModel,
          temperature: 0.2,
          messages: [
            {
              role: 'system',
              content:
                '你是干洗店账单查询助手。只能基于下面提供的精确统计数据用简洁大白话回答老板的问题（不超过80字），严禁修改或编造任何金额和数量。',
            },
            {
              role: 'user',
              content: JSON.stringify({
                question,
                verified_facts: {
                  range_label: deterministic.range_label,
                  metrics: deterministic.metrics,
                  fallback_answer: deterministic.answer,
                },
              }),
            },
          ],
        }),
      });
      clearTimeout(timer);
      if (!res.ok) throw new Error(`AI HTTP ${res.status}`);
      const body = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
      const content = body.choices?.[0]?.message?.content?.trim();
      if (content) {
        return {
          ...deterministic,
          source: 'llm',
          answer: content,
        };
      }
    } catch {
      // fall back cleanly to deterministic answer
    }
  }

  return deterministic;
}
