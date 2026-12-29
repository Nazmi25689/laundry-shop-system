import { Router } from 'express';
import type { AppConfig } from '../config.js';
import type { AuthedRequest } from '../middleware/auth.js';
import type { OrderService } from '../services/orderService.js';
import { Errors } from '../errors.js';
import {
  generateAiNoteTags,
  type AiNoteTagInputItem,
  type ExternalAiFetcher,
} from '../domain/aiNoteTags.js';
import { generateAiVoiceOrder } from '../domain/aiVoiceOrder.js';
import { generateAiBillingAnswer } from '../domain/aiBillingQuery.js';
import { formatStoreDate } from '../utils/time.js';

export function createStaffAiRouter(
  config: AppConfig,
  customAiFetcher?: ExternalAiFetcher,
  orderService?: OrderService,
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

  router.post('/ai/voice-order', async (req, res, next) => {
    try {
      const rawText = req.body?.text;
      if (typeof rawText !== 'string' || !rawText.trim() || rawText.trim().length > 1000) {
        throw Errors.invalidInput('请先说出或输入开单内容（不超过 1000 字）');
      }

      const rawBrands = req.body?.known_brands;
      const knownBrands = Array.isArray(rawBrands)
        ? rawBrands
            .filter((x): x is string => typeof x === 'string')
            .map((x) => x.trim().slice(0, 32))
            .filter(Boolean)
            .slice(0, 50)
        : [];

      const rawToday = typeof req.body?.today === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.body.today)
        ? req.body.today
        : formatStoreDate(config.nowProvider());

      const result = await generateAiVoiceOrder(rawText.trim(), knownBrands, rawToday, config);
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post('/ai/billing-query', async (req: AuthedRequest, res, next) => {
    try {
      if (!orderService) {
        throw Errors.invalidInput('账单查询服务未就绪');
      }
      const rawQuestion = req.body?.question;
      if (typeof rawQuestion !== 'string' || !rawQuestion.trim() || rawQuestion.trim().length > 300) {
        throw Errors.invalidInput('请输入想查询的账单问题（不超过 300 字）');
      }
      const rawToday =
        typeof req.body?.today === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.body.today)
          ? req.body.today
          : formatStoreDate(config.nowProvider());

      const records = await orderService.getBillingQueryData(req.staff!.tenantId);
      const result = await generateAiBillingAnswer(rawQuestion.trim(), records, rawToday, config);
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
