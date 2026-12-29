import { Router } from 'express';
import type { AppConfig } from '../config.js';
import { Errors } from '../errors.js';
import {
  generateAiNoteTags,
  type AiNoteTagInputItem,
  type ExternalAiFetcher,
} from '../domain/aiNoteTags.js';

export function createStaffAiRouter(
  config: AppConfig,
  customAiFetcher?: ExternalAiFetcher,
) {
  const router = Router();

  router.post('/ai/note-tags', async (req, res, next) => {
    try {
      const rawItems = req.body?.items;
      const rawText = req.body?.text;

      if (!Array.isArray(rawItems) || rawItems.length === 0 || rawItems.length > 50) {
        throw Errors.invalidInput('请提供待归类的临时衣物列表（1–50 件）');
      }
      if (typeof rawText !== 'string' || !rawText.trim() || rawText.trim().length > 1000) {
        throw Errors.invalidInput('备注文本必填且不超过 1000 字');
      }

      const items: AiNoteTagInputItem[] = [];
      const seenNos = new Set<number>();
      for (const row of rawItems) {
        if (!row || typeof row !== 'object') {
          throw Errors.invalidInput('衣物列表项格式错误');
        }
        const no = Number((row as Record<string, unknown>).temp_item_no);
        const garmentType = String((row as Record<string, unknown>).garment_type || '').trim();
        if (!Number.isInteger(no) || no < 1 || seenNos.has(no) || !garmentType) {
          throw Errors.invalidInput('每件衣物须提供唯一正整数 temp_item_no 和 garment_type');
        }
        seenNos.add(no);
        items.push({ temp_item_no: no, garment_type: garmentType.slice(0, 64) });
      }

      const result = await generateAiNoteTags(items, rawText.trim(), config, customAiFetcher);
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
