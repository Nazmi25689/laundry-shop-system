import { Router } from 'express';
import type { AppConfig } from '../config.js';
import type { OrderService } from '../services/orderService.js';
import type { RateLimiter } from '../utils/rateLimit.js';

export function createPublicRouter(
  orderService: OrderService,
  config: AppConfig,
  lookupLimiter: RateLimiter,
) {
  const router = Router();

  router.post('/orders/lookup', async (req, res, next) => {
    try {
      const ip = req.ip || 'unknown';
      const target = String(req.body?.order_no || req.body?.phone || 'any').trim().toUpperCase();
      const key = `lookup:${ip}:${target}`;
      lookupLimiter.check(key);

      try {
        const result = await orderService.publicLookup(config.defaultTenantId, req.body || {});
        lookupLimiter.reset(key);
        res.setHeader('Cache-Control', 'no-store');
        res.status(200).json(result);
      } catch (err) {
        if (err instanceof Error && 'code' in err && (err as { code?: string }).code === 'LOOKUP_FAILED') {
          lookupLimiter.recordFailure(key);
        }
        throw err;
      }
    } catch (err) {
      next(err);
    }
  });

  return router;
}
