import type { AppConfig } from '../config.js';
import { formatStoreDate } from '../utils/time.js';

export interface AiVoiceOrderItemDraft {
  garment_type: string;
  quantity: number;
  brand: string;
  service_type: '干洗' | '水洗' | '精洗' | '熨烫';
  note: string;
}

export interface AiVoiceOrderResult {
  source: 'llm' | 'deterministic_rules' | 'fallback_manual';
  customer_name: string | null;
  phone: string | null;
  phone_tail: string | null;
  amount_yuan: string | null;
  expected_pickup_date: string | null;
  items: AiVoiceOrderItemDraft[];
  missing_fields: string[];
  raw_text: string;
  warning?: string;
}

const VALID_SERVICES = new Set(['干洗', '水洗', '精洗', '熨烫']);

const GARMENT_SYNONYMS: Array<{ keyword: string; canonical: string }> = [
  { keyword: '长款羽绒服', canonical: '羽绒服' },
  { keyword: '短款羽绒服', canonical: '羽绒服' },
  { keyword: '羽绒服', canonical: '羽绒服' },
  { keyword: '羽绒衣', canonical: '羽绒服' },
  { keyword: '冲锋衣', canonical: '外套' },
  { keyword: '皮夹克', canonical: '外套' },
  { keyword: '皮衣', canonical: '外套' },
  { keyword: '夹克', canonical: '外套' },
  { keyword: '风衣', canonical: '外套' },
  { keyword: '棉服', canonical: '外套' },
  { keyword: '棉袄', canonical: '外套' },
  { keyword: '卫衣', canonical: '外套' },
  { keyword: '外套', canonical: '外套' },
  { keyword: '上衣', canonical: '外套' },
  { keyword: '羊绒大衣', canonical: '大衣' },
  { keyword: '毛呢大衣', canonical: '大衣' },
  { keyword: '呢子大衣', canonical: '大衣' },
  { keyword: '大衣', canonical: '大衣' },
  { keyword: '西装', canonical: '西装' },
  { keyword: '西服', canonical: '西装' },
  { keyword: '衬衫', canonical: '衬衫' },
  { keyword: '衬衣', canonical: '衬衫' },
  { keyword: '羊绒衫', canonical: '毛衣' },
  { keyword: '针织衫', canonical: '毛衣' },
  { keyword: '羊毛衫', canonical: '毛衣' },
  { keyword: '毛衣', canonical: '毛衣' },
  { keyword: '牛仔裤', canonical: '裤子' },
  { keyword: '西裤', canonical: '裤子' },
  { keyword: '休闲裤', canonical: '裤子' },
  { keyword: '裤子', canonical: '裤子' },
  { keyword: '连衣裙', canonical: '裙子' },
  { keyword: '半身裙', canonical: '裙子' },
  { keyword: '百褶裙', canonical: '裙子' },
  { keyword: '裙子', canonical: '裙子' },
  { keyword: '围巾', canonical: '围巾' },
  { keyword: '丝巾', canonical: '围巾' },
  { keyword: '四件套', canonical: '床品' },
  { keyword: '羽绒被', canonical: '床品' },
  { keyword: '被罩', canonical: '床品' },
  { keyword: '被套', canonical: '床品' },
  { keyword: '床单', canonical: '床品' },
  { keyword: '被子', canonical: '床品' },
  { keyword: '毛毯', canonical: '床品' },
  { keyword: '窗帘', canonical: '床品' },
  { keyword: '床品', canonical: '床品' },
  { keyword: '运动鞋', canonical: '洗鞋' },
  { keyword: '小白鞋', canonical: '洗鞋' },
  { keyword: '雪地靴', canonical: '洗鞋' },
  { keyword: '球鞋', canonical: '洗鞋' },
  { keyword: '皮鞋', canonical: '洗鞋' },
  { keyword: '靴子', canonical: '洗鞋' },
  { keyword: '洗鞋', canonical: '洗鞋' },
  { keyword: '鞋子', canonical: '洗鞋' },
  { keyword: '鞋', canonical: '洗鞋' },
];

const BUILTIN_BRANDS = [
  '波司登',
  '优衣库',
  '耐克',
  '阿迪达斯',
  '始祖鸟',
  '哥伦比亚',
  '北面',
  '加拿大鹅',
  '盟可睐',
  '雅戈尔',
  '报喜鸟',
  '鄂尔多斯',
  '巴宝莉',
  '海澜之家',
  '太平鸟',
  '迪卡侬',
  '无印良品',
  '李宁',
  '安踏',
  '斐乐',
  '拉夫劳伦',
  '朗姿',
  '江南布衣',
  '雪中飞',
  '鸭鸭',
  'Nike',
  'Adidas',
  'Uniqlo',
  'Zara',
  'Lululemon',
];

const COLOR_WORDS = [
  '黑色',
  '白色',
  '米色',
  '米白',
  '藏青',
  '深蓝',
  '浅蓝',
  '蓝色',
  '深灰',
  '浅灰',
  '灰色',
  '棕色',
  '驼色',
  '卡其色',
  '卡其',
  '红色',
  '酒红',
  '粉色',
  '绿色',
  '军绿',
  '紫色',
  '黄色',
];

const REMARK_HINTS = [
  '油点',
  '油渍',
  '污渍',
  '发黄',
  '泛黄',
  '染色',
  '串色',
  '墨水',
  '血渍',
  '咖啡',
  '酒渍',
  '脏',
  '缺扣',
  '少扣',
  '掉扣',
  '扣子',
  '破洞',
  '破损',
  '开线',
  '脱线',
  '勾丝',
  '起球',
  '磨损',
  '拉链',
  '刮伤',
  '腰带',
  '毛领',
  '帽子',
  '胸针',
  '内胆',
  '加急',
  '轻洗',
  '手洗',
  '不要烘',
  '别烘干',
  '左袖',
  '右袖',
  '袖口',
  '领口',
  '前胸',
  '后背',
  '下摆',
  '口袋',
  '裤脚',
];

const CN_DIGIT_MAP: Record<string, number> = {
  零: 0,
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
};

function parseChineseInt(raw: string): number | null {
  const s = raw.trim();
  if (!s) return null;
  if (/^\d+$/.test(s)) return Number.parseInt(s, 10);
  if (s === '十') return 10;
  if (s in CN_DIGIT_MAP) return CN_DIGIT_MAP[s];
  // e.g. 十五, 二十, 三十五, 一百二, 一百五十, 两百
  let total = 0;
  let rest = s;
  const hundredMatch = rest.match(/^([一二两三四五六七八九])百(.*)$/);
  if (hundredMatch) {
    total += CN_DIGIT_MAP[hundredMatch[1]] * 100;
    rest = hundredMatch[2];
    if (!rest) return total;
    if (rest.length === 1 && rest in CN_DIGIT_MAP) {
      // Colloquial "一百二" -> 120
      return total + CN_DIGIT_MAP[rest] * 10;
    }
    if (rest.startsWith('零')) rest = rest.slice(1);
  }
  const tenMatch = rest.match(/^([一二两三四五六七八九])?十([一二三四五六七八九])?$/);
  if (tenMatch) {
    const tens = tenMatch[1] ? CN_DIGIT_MAP[tenMatch[1]] : 1;
    const ones = tenMatch[2] ? CN_DIGIT_MAP[tenMatch[2]] : 0;
    return total + tens * 10 + ones;
  }
  if (rest.length === 1 && rest in CN_DIGIT_MAP) {
    return total + CN_DIGIT_MAP[rest];
  }
  return null;
}

function addDaysToStoreDate(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function parseExpectedDate(text: string, todayStr: string): string | null {
  const isoMatch = text.match(/(20\d{2})[-年/.](\d{1,2})[-月/.](\d{1,2})/);
  if (isoMatch) {
    const y = isoMatch[1];
    const m = isoMatch[2].padStart(2, '0');
    const d = isoMatch[3].padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  if (/大后天/.test(text)) return addDaysToStoreDate(todayStr, 3);
  if (/后天/.test(text)) return addDaysToStoreDate(todayStr, 2);
  if (/明天/.test(text)) return addDaysToStoreDate(todayStr, 1);
  if (/今天取|当天取/.test(text)) return todayStr;

  const daysAfter = text.match(/(\d+|[一二两三四五六七八九十])天(?:后|以后|之后)/);
  if (daysAfter) {
    const n = parseChineseInt(daysAfter[1]);
    if (n !== null && n >= 0 && n <= 60) {
      return addDaysToStoreDate(todayStr, n);
    }
  }

  const weekdayMatch = text.match(/(下)?(?:周|星期)([一二三四五六日天])/);
  if (weekdayMatch) {
    const isNextWeek = Boolean(weekdayMatch[1]);
    const dayMap: Record<string, number> = { 日: 0, 天: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6 };
    const targetDow = dayMap[weekdayMatch[2]];
    const [y, m, d] = todayStr.split('-').map(Number);
    const todayDow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    let delta = (targetDow - todayDow + 7) % 7;
    if (delta === 0) delta = 7;
    if (isNextWeek && delta < 7) delta += 7;
    return addDaysToStoreDate(todayStr, delta);
  }
  return null;
}

function parseAmountYuan(text: string): string | null {
  // Numeric amount: 一共80块, 应收39.90元, 收50块钱, 总共120, 费用45元
  const numWithPrefix = text.match(
    /(?:一共|总共|合计|应收|收款|实收|总共收|共收|收费|价格|算|收)\s*(\d+(?:\.\d{1,2})?)\s*(?:块钱|块|元)?/,
  );
  if (numWithPrefix) {
    return numWithPrefix[1];
  }
  const numWithUnit = text.match(/(\d+(?:\.\d{1,2})?)\s*(?:块钱|块|元)/);
  if (numWithUnit) {
    return numWithUnit[1];
  }
  // Chinese numeral amount: 一共八十块 / 收五十元
  const cnAmount = text.match(
    /(?:一共|总共|合计|应收|收)?\s*([一二两三四五六七八九十百零]{1,6})\s*(?:块钱|块|元)/,
  );
  if (cnAmount) {
    const parsed = parseChineseInt(cnAmount[1]);
    if (parsed !== null && parsed > 0 && parsed <= 100000) {
      return String(parsed);
    }
  }
  return null;
}

function parsePhoneAndTail(text: string): { phone: string | null; phoneTail: string | null } {
  // Full 11-digit mobile (allow spaces/dashes between digits)
  const fullPhoneMatch = text.match(/1[3-9]\d[\s-]?\d{4}[\s-]?\d{4}/);
  if (fullPhoneMatch) {
    const digits = fullPhoneMatch[0].replace(/\D/g, '');
    if (digits.length === 11) {
      return { phone: digits, phoneTail: digits.slice(-4) };
    }
  }
  const tailMatch = text.match(/(?:手机)?(?:尾号|后四位|后4位|标号)\s*[:：]?\s*(\d{4})/);
  if (tailMatch) {
    return { phone: null, phoneTail: tailMatch[1] };
  }
  return { phone: null, phoneTail: null };
}

function parseCustomerName(text: string): string | null {
  const explicit = text.match(/(?:顾客|客户|取衣人|姓名|叫)\s*[:：]?\s*([\u4e00-\u9fa5]{2,4})/);
  if (explicit) return explicit[1];

  const honorific = text.match(
    /([\u4e00-\u9fa5]{1,2}(?:阿姨|大叔|奶奶|爷爷|先生|女士|小姐|老板|师傅|大姐|大哥|同志))/,
  );
  if (honorific) return honorific[1];

  return null;
}

function detectServiceType(clause: string): '干洗' | '水洗' | '精洗' | '熨烫' {
  if (/精洗|高端洗|精细洗/.test(clause)) return '精洗';
  if (/水洗|机洗|手洗/.test(clause)) return '水洗';
  if (/单烫|熨烫|只烫|烫一下/.test(clause)) return '熨烫';
  return '干洗';
}

function detectBrand(clause: string, allBrands: string[]): string {
  const lower = clause.toLowerCase();
  for (const b of allBrands) {
    if (b && lower.includes(b.toLowerCase())) {
      return b;
    }
  }
  const explicitBrand = clause.match(/品牌(?:是|为)?[:：]?\s*([\u4e00-\u9fa5A-Za-z0-9]{2,12})/);
  if (explicitBrand) return explicitBrand[1];
  return '';
}

function extractRemarkNote(
  clause: string,
  garmentKeyword: string,
  brand: string,
): string {
  const parts: string[] = [];
  for (const c of COLOR_WORDS) {
    if (clause.includes(c) && !parts.includes(c)) {
      parts.push(c);
    }
  }

  // Pull sub-phrases containing stain/damage/accessory/location hints
  const subParts = clause
    .split(/[，,、；;\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  for (const sub of subParts) {
    if (REMARK_HINTS.some((h) => sub.includes(h))) {
      let cleaned = sub
        .replace(/(?:第?[一二两三四五六七八九十\d]+[件条双套床个])/, '')
        .replace(garmentKeyword, '')
        .replace(brand, '')
        .replace(/(?:干洗|水洗|精洗|熨烫|单烫)/g, '')
        .replace(/^(?:的|有|是|带|加)/, '')
        .trim();
      if (cleaned && !parts.includes(cleaned)) {
        parts.push(cleaned);
      }
    }
  }

  return parts.join('，');
}

function buildMissingFields(draft: {
  customer_name: string | null;
  phone: string | null;
  amount_yuan: string | null;
  items: AiVoiceOrderItemDraft[];
}): string[] {
  const missing: string[] = [];
  if (!draft.customer_name) missing.push('取衣人姓名');
  if (!draft.phone) missing.push('完整手机号');
  if (draft.items.length === 0) missing.push('衣物明细');
  if (!draft.amount_yuan) missing.push('整单应收金额');
  return missing;
}

/**
 * Deterministic Chinese voice-order parser (works 100% offline, instant, zero API cost).
 */
export function parseVoiceOrderDeterministically(
  rawText: string,
  knownBrands: string[] = [],
  todayStr: string = formatStoreDate(new Date()),
): AiVoiceOrderResult {
  const text = rawText.trim();
  const mergedBrands = Array.from(
    new Set([...knownBrands.map((b) => b.trim()).filter(Boolean), ...BUILTIN_BRANDS]),
  ).sort((a, b) => b.length - a.length);

  const customerName = parseCustomerName(text);
  const { phone, phoneTail } = parsePhoneAndTail(text);
  const amountYuan = parseAmountYuan(text);
  const expectedDate = parseExpectedDate(text, todayStr);

  // Strip out customer/phone/amount/date boilerplate before scanning garment clauses
  const cleanedForItems = text
    .replace(/1[3-9]\d[\s-]?\d{4}[\s-]?\d{4}/g, '，')
    .replace(/(?:手机)?(?:尾号|后四位|后4位)\s*[:：]?\s*\d{4}/g, '，')
    .replace(/(?:一共|总共|合计|应收|收款|实收|共收|收费)\s*(?:\d+(?:\.\d{1,2})?|[一二两三四五六七八九十百零]{1,6})\s*(?:块钱|块|元)?/g, '，')
    .replace(/(?:\d+(?:\.\d{1,2})?)\s*(?:块钱|块|元)/g, '，');

  // Split into segments whenever a new item quantifier appears or at sentence boundaries
  const rawSegments = cleanedForItems
    .split(/[。！？!?\n；;]+/)
    .flatMap((seg) =>
      seg
        .replace(/(?=(?:还有|另外|再加|外加)?(?:第?[一二两三四五六七八九十\d]+[件条双套床]))/g, '||')
        .split('||'),
    )
    .map((s) => s.trim())
    .filter(Boolean);

  const items: AiVoiceOrderItemDraft[] = [];

  for (const seg of rawSegments) {
    const matchedGarment = GARMENT_SYNONYMS.find((g) => seg.includes(g.keyword));
    if (!matchedGarment) {
      // If previous item exists and this trailing clause is purely a remark (e.g. "左袖油点"), attach to previous item!
      if (items.length > 0 && REMARK_HINTS.some((h) => seg.includes(h))) {
        const extra = extractRemarkNote(seg, '', '');
        if (extra) {
          const prev = items[items.length - 1];
          prev.note = [prev.note, extra].filter(Boolean).join('，');
        }
      }
      continue;
    }

    const qtyMatch = seg.match(/([一二两三四五六七八九十\d]+)\s*[件条双套床个]/);
    const parsedQty = qtyMatch ? parseChineseInt(qtyMatch[1]) : 1;
    const quantity = parsedQty && parsedQty >= 1 && parsedQty <= 20 ? parsedQty : 1;

    const brand = detectBrand(seg, mergedBrands);
    const serviceType = detectServiceType(seg);
    const note = extractRemarkNote(seg, matchedGarment.keyword, brand);

    items.push({
      garment_type: matchedGarment.canonical,
      quantity,
      brand,
      service_type: serviceType,
      note,
    });
  }

  return {
    source: 'deterministic_rules',
    customer_name: customerName,
    phone,
    phone_tail: phoneTail,
    amount_yuan: amountYuan,
    expected_pickup_date: expectedDate,
    items,
    missing_fields: buildMissingFields({
      customer_name: customerName,
      phone,
      amount_yuan: amountYuan,
      items,
    }),
    raw_text: text,
  };
}

function sanitizeVoiceOrderDraft(
  raw: Record<string, unknown>,
  rawText: string,
  fallback: AiVoiceOrderResult,
): AiVoiceOrderResult {
  const cleanStr = (v: unknown, maxLen: number): string | null => {
    if (typeof v !== 'string') return null;
    const s = v.trim().slice(0, maxLen);
    return s || null;
  };

  const customerName = cleanStr(raw.customer_name, 32) ?? fallback.customer_name;
  let phone = cleanStr(raw.phone, 20);
  if (phone) {
    const digits = phone.replace(/\D/g, '');
    phone = digits.length === 11 ? digits : null;
  }
  phone = phone ?? fallback.phone;

  let phoneTail = cleanStr(raw.phone_tail, 8);
  if (phoneTail) {
    const d = phoneTail.replace(/\D/g, '').slice(-4);
    phoneTail = d.length === 4 ? d : null;
  }
  phoneTail = phoneTail ?? (phone ? phone.slice(-4) : fallback.phone_tail);

  let amountYuan = cleanStr(raw.amount_yuan, 16);
  if (amountYuan && !/^\d+(?:\.\d{1,2})?$/.test(amountYuan)) {
    amountYuan = null;
  }
  amountYuan = amountYuan ?? fallback.amount_yuan;

  let expectedDate = cleanStr(raw.expected_pickup_date, 16);
  if (expectedDate && !/^\d{4}-\d{2}-\d{2}$/.test(expectedDate)) {
    expectedDate = null;
  }
  expectedDate = expectedDate ?? fallback.expected_pickup_date;

  const items: AiVoiceOrderItemDraft[] = [];
  if (Array.isArray(raw.items)) {
    for (const row of raw.items.slice(0, 30)) {
      if (!row || typeof row !== 'object') continue;
      const obj = row as Record<string, unknown>;
      const gt = cleanStr(obj.garment_type, 32);
      if (!gt) continue;
      const mapped = GARMENT_SYNONYMS.find((g) => gt.includes(g.keyword))?.canonical || gt;
      const qtyRaw = Number(obj.quantity);
      const quantity = Number.isInteger(qtyRaw) && qtyRaw >= 1 && qtyRaw <= 20 ? qtyRaw : 1;
      const srvRaw = cleanStr(obj.service_type, 16) || '干洗';
      const service_type = (VALID_SERVICES.has(srvRaw) ? srvRaw : '干洗') as AiVoiceOrderItemDraft['service_type'];
      const brand = cleanStr(obj.brand, 32) || '';
      const note = cleanStr(obj.note, 200) || '';
      items.push({ garment_type: mapped, quantity, brand, service_type, note });
    }
  }

  const finalItems = items.length > 0 ? items : fallback.items;

  return {
    source: 'llm',
    customer_name: customerName,
    phone,
    phone_tail: phoneTail,
    amount_yuan: amountYuan,
    expected_pickup_date: expectedDate,
    items: finalItems,
    missing_fields: buildMissingFields({
      customer_name: customerName,
      phone,
      amount_yuan: amountYuan,
      items: finalItems,
    }),
    raw_text: rawText,
  };
}

export async function generateAiVoiceOrder(
  text: string,
  knownBrands: string[],
  todayStr: string,
  config: AppConfig,
): Promise<AiVoiceOrderResult> {
  const deterministic = parseVoiceOrderDeterministically(text, knownBrands, todayStr);

  if (config.aiApiUrl && config.aiApiKey && config.aiModel) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 9000);
      const res = await fetch(config.aiApiUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.aiApiKey}`,
        },
        signal: controller.signal,
        body: JSON.stringify({
          model: config.aiModel,
          temperature: 0.1,
          response_format: { type: 'json_object' },
          messages: [
            {
              role: 'system',
              content:
                `你是干洗店「一句话语音开单」解析助手。今天日期是 ${todayStr}。` +
                '只返回严格 JSON：{"customer_name":string|null,"phone":string|null,"phone_tail":string|null,"amount_yuan":string|null,"expected_pickup_date":"YYYY-MM-DD"|null,"items":[{"garment_type":"外套|羽绒服|西装|大衣|衬衫|毛衣|裤子|裙子|围巾|床品|洗鞋|其他","quantity":number,"brand":string,"service_type":"干洗|水洗|精洗|熨烫","note":string}]}。' +
                '严禁编造未提及的手机号、金额或衣物；颜色、污渍、旧损、附件全部写入该件的 note 字段。',
            },
            {
              role: 'user',
              content: JSON.stringify({ text, known_brands: knownBrands }),
            },
          ],
        }),
      });
      clearTimeout(timer);
      if (!res.ok) throw new Error(`AI HTTP ${res.status}`);
      const body = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
      const content = body.choices?.[0]?.message?.content;
      if (!content) throw new Error('Empty AI response');
      const parsed = JSON.parse(content) as Record<string, unknown>;
      return sanitizeVoiceOrderDraft(parsed, text, deterministic);
    } catch {
      return {
        ...deterministic,
        warning: '云端大模型暂不可用，已使用本地规则即时解析，请核对后填入',
      };
    }
  }

  return deterministic;
}
