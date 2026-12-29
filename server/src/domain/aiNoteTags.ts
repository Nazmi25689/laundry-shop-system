import type { AppConfig } from '../config.js';

export interface AiNoteTagInputItem {
  temp_item_no: number;
  garment_type: string;
}

export interface AiItemSuggestion {
  temp_item_no: number;
  tags: string[];
  existing_damage: string[];
  accessories: string[];
  evidence_snippets: string[];
}

export interface AiNeedConfirmation {
  topic: string;
  question: string;
  evidence_snippet: string;
}

export interface AiNoteTagResult {
  source: 'deterministic_rules' | 'llm' | 'fallback_manual';
  suggestions: AiItemSuggestion[];
  needs_confirmation: AiNeedConfirmation[];
  raw_text: string;
  warning?: string;
}

export interface RawAiDraftPayload {
  suggestions?: Array<Record<string, unknown>>;
  needs_confirmation?: Array<Record<string, unknown>>;
  [key: string]: unknown;
}

const STAIN_KEYWORDS = ['油点', '油渍', '污渍', '泛黄', '发黄', '染色', '串色', '墨水', '血渍', '咖啡渍', '酒渍', '领口脏', '袖口脏', '脏'];
const DAMAGE_KEYWORDS = ['少一颗扣子', '缺扣', '少扣', '掉扣', '破洞', '破损', '开线', '脱线', '勾丝', '起球', '磨损', '拉链坏', '裂口', '刮伤', '破'];
const ACCESSORY_KEYWORDS = ['腰带', '毛领', '帽子', '胸针', '扣饰', '肩带', '内胆', '防尘袋', '衣架'];
const NEGATION_RE = /(?:没|没有|无|未|不)(?:有)?(?:发现|见)?(?:破损|破洞|破|污渍|油点|油渍|问题|缺扣|损坏)/;
const CUSTOMER_TOOK_RE = /(?:他|她|顾客|客户|本人|自己)?(?:已经|已)?(?:带走|拿走|留家里|未送来|没带来)/;

function splitClauses(text: string): string[] {
  return text
    .split(/[。！？!?\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function splitSubClauses(clause: string): string[] {
  return clause
    .split(/[，,、；;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function findMentionedItem(text: string, items: AiNoteTagInputItem[]): AiNoteTagInputItem | null {
  for (const item of items) {
    const gt = item.garment_type.trim();
    if (!gt) continue;
    if (text.includes(gt)) return item;
    // Also match trailing 2 chars for e.g. "黑色外套" -> "外套", "米色围巾" -> "围巾"
    if (gt.length >= 2 && text.includes(gt.slice(-2))) return item;
  }
  return null;
}

function extractLocationPrefix(subClause: string, keyword: string): string {
  const locMatch = subClause.match(/(左袖|右袖|袖口|领口|前胸|后背|下摆|口袋|裤脚|膝盖|肩部)/);
  if (locMatch && !keyword.includes(locMatch[1])) {
    return `${locMatch[1]}${keyword}`;
  }
  return keyword;
}

/**
 * Deterministic Chinese note parser (works offline, zero cost, handles negation & ambiguous accessories).
 */
export function parseNoteTagsDeterministically(
  items: AiNoteTagInputItem[],
  text: string,
): AiNoteTagResult {
  const suggestionMap = new Map<number, AiItemSuggestion>();
  for (const item of items) {
    suggestionMap.set(item.temp_item_no, {
      temp_item_no: item.temp_item_no,
      tags: [],
      existing_damage: [],
      accessories: [],
      evidence_snippets: [],
    });
  }

  const needsConfirmation: AiNeedConfirmation[] = [];
  const sentences = splitClauses(text);

  for (const sentence of sentences) {
    let sentenceItem = findMentionedItem(sentence, items);
    const subClauses = splitSubClauses(sentence);

    for (const sub of subClauses) {
      const explicitItem = findMentionedItem(sub, items);
      if (explicitItem) {
        sentenceItem = explicitItem;
      }

      // 1. Check accessories first (especially "customer took away" with ambiguous owner!)
      const matchedAcc = ACCESSORY_KEYWORDS.find((k) => sub.includes(k));
      if (matchedAcc) {
        const customerTook = CUSTOMER_TOOK_RE.test(sub);
        if (!explicitItem && items.length > 1) {
          needsConfirmation.push({
            topic: '附件归属',
            question: customerTook
              ? `「${matchedAcc}」已由顾客带走，请确认归属哪一件衣物（不列为待归还附件）`
              : `请确认「${matchedAcc}」归属哪一件衣物，以及是否随衣送洗`,
            evidence_snippet: sub,
          });
          continue;
        }
        const target = explicitItem || (items.length === 1 ? items[0] : null);
        if (target) {
          const entry = suggestionMap.get(target.temp_item_no)!;
          const accLabel = customerTook ? `${matchedAcc}（顾客已带走）` : `${matchedAcc}（随衣）`;
          if (!entry.accessories.includes(accLabel)) entry.accessories.push(accLabel);
          if (!entry.evidence_snippets.includes(sub)) entry.evidence_snippets.push(sub);
        }
        continue;
      }

      // 2. Respect negation (e.g. "围巾没破" must NOT flag damage!)
      if (NEGATION_RE.test(sub)) {
        continue;
      }

      // 3. Extract stain & existing damage tags
      const foundStains = STAIN_KEYWORDS.filter((k) => sub.includes(k));
      const foundDamages = DAMAGE_KEYWORDS.filter((k) => sub.includes(k));

      if (foundStains.length === 0 && foundDamages.length === 0) {
        continue;
      }

      const target = explicitItem || sentenceItem || (items.length === 1 ? items[0] : null);
      if (!target) {
        needsConfirmation.push({
          topic: '备注归属',
          question: `请确认「${sub}」属于哪一件衣物`,
          evidence_snippet: sub,
        });
        continue;
      }

      const entry = suggestionMap.get(target.temp_item_no)!;
      for (const s of foundStains) {
        const label = extractLocationPrefix(sub, s);
        if (!entry.tags.includes(label)) entry.tags.push(label);
      }
      for (const d of foundDamages) {
        const label = d.includes('原有') ? d : `原有${d}`;
        if (!entry.existing_damage.includes(label)) entry.existing_damage.push(label);
      }
      if (!entry.evidence_snippets.includes(sub)) {
        entry.evidence_snippets.push(sub);
      }
    }
  }

  return {
    source: 'deterministic_rules',
    suggestions: Array.from(suggestionMap.values()).filter(
      (s) => s.tags.length > 0 || s.existing_damage.length > 0 || s.accessories.length > 0,
    ),
    needs_confirmation: needsConfirmation,
    raw_text: text,
  };
}

/**
 * Strict whitelist sanitizer: drops invalid temp_item_no and strips any forbidden fields
 * (amount_fen, status, expected_pickup_date, pickup_code, etc.) from external AI outputs.
 */
export function sanitizeAiDraft(
  raw: RawAiDraftPayload,
  allowedItems: AiNoteTagInputItem[],
  rawText: string,
  source: 'llm' | 'deterministic_rules',
): AiNoteTagResult {
  const validNos = new Set(allowedItems.map((i) => i.temp_item_no));
  const suggestions: AiItemSuggestion[] = [];

  if (Array.isArray(raw.suggestions)) {
    for (const s of raw.suggestions) {
      if (!s || typeof s !== 'object') continue;
      const itemNo = Number(s.temp_item_no);
      if (!Number.isInteger(itemNo) || !validNos.has(itemNo)) continue;

      const toStrArr = (v: unknown): string[] =>
        Array.isArray(v)
          ? v
              .filter((x): x is string => typeof x === 'string')
              .map((x) => x.trim().slice(0, 60))
              .filter(Boolean)
              .slice(0, 10)
          : [];

      suggestions.push({
        temp_item_no: itemNo,
        tags: toStrArr(s.tags),
        existing_damage: toStrArr(s.existing_damage),
        accessories: toStrArr(s.accessories),
        evidence_snippets: toStrArr(s.evidence_snippets),
      });
    }
  }

  const needsConfirmation: AiNeedConfirmation[] = [];
  if (Array.isArray(raw.needs_confirmation)) {
    for (const c of raw.needs_confirmation) {
      if (!c || typeof c !== 'object') continue;
      const topic = typeof c.topic === 'string' ? c.topic.trim().slice(0, 40) : '';
      const question = typeof c.question === 'string' ? c.question.trim().slice(0, 160) : '';
      const snippet = typeof c.evidence_snippet === 'string' ? c.evidence_snippet.trim().slice(0, 120) : '';
      if (topic && question) {
        needsConfirmation.push({ topic, question, evidence_snippet: snippet });
      }
    }
  }

  return {
    source,
    suggestions,
    needs_confirmation: needsConfirmation,
    raw_text: rawText,
  };
}

export type ExternalAiFetcher = (
  items: AiNoteTagInputItem[],
  text: string,
  config: AppConfig,
) => Promise<RawAiDraftPayload>;

export async function generateAiNoteTags(
  items: AiNoteTagInputItem[],
  text: string,
  config: AppConfig,
  customFetcher?: ExternalAiFetcher,
): Promise<AiNoteTagResult> {
  if (customFetcher) {
    try {
      const raw = await customFetcher(items, text, config);
      return sanitizeAiDraft(raw, items, text, 'llm');
    } catch {
      return {
        source: 'fallback_manual',
        suggestions: [],
        needs_confirmation: [],
        raw_text: text,
        warning: 'AI 暂不可用，已保留原文，请手工勾选或填写备注',
      };
    }
  }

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
          temperature: 0.1,
          response_format: { type: 'json_object' },
          messages: [
            {
              role: 'system',
              content:
                '你是干洗店收衣备注归类助手。只返回 JSON：{suggestions:[{temp_item_no,tags,existing_damage,accessories,evidence_snippets}],needs_confirmation:[{topic,question,evidence_snippet}]}。严禁编造件号，严格尊重否定词，归属不明的附件放进 needs_confirmation。不要返回金额或日期。',
            },
            {
              role: 'user',
              content: JSON.stringify({ items, text }),
            },
          ],
        }),
      });
      clearTimeout(timer);
      if (!res.ok) throw new Error(`AI HTTP ${res.status}`);
      const body = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
      const content = body.choices?.[0]?.message?.content;
      if (!content) throw new Error('Empty AI response');
      const parsed = JSON.parse(content) as RawAiDraftPayload;
      return sanitizeAiDraft(parsed, items, text, 'llm');
    } catch {
      return {
        source: 'fallback_manual',
        suggestions: [],
        needs_confirmation: [],
        raw_text: text,
        warning: 'AI 服务响应超时或不可用，已保留原文，请手工完成备注',
      };
    }
  }

  return parseNoteTagsDeterministically(items, text);
}
