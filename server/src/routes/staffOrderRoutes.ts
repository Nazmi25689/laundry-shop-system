import { Router } from 'express';
import type { OrderService } from '../services/orderService.js';
import type { AuthedRequest } from '../middleware/auth.js';
import { requireManager } from '../middleware/auth.js';
import type { OrderView } from '../types.js';
import { Errors } from '../errors.js';
import type { RateLimiter } from '../utils/rateLimit.js';

export function createStaffOrderRouter(
  orderService: OrderService,
  pickupLimiter: RateLimiter,
) {
  const router = Router();

  router.post('/orders', async (req: AuthedRequest, res, next) => {
    try {
      const result = await orderService.createOrder(
        req.staff!.tenantId,
        req.staff!.staffId,
        req.body,
      );
      res.setHeader('Cache-Control', 'no-store');
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.get('/orders', async (req: AuthedRequest, res, next) => {
    try {
      const rawView = String(req.query.view || 'today');
      if (
        rawView !== 'today' &&
        rawView !== 'all' &&
        rawView !== 'ready' &&
        rawView !== 'overdue' &&
        rawView !== 'completed'
      ) {
        throw Errors.invalidInput('view 参数仅支持 today、all、ready、overdue 或 completed');
      }
      const carryOver = String(req.query.carry_over || 'false').toLowerCase() === 'true';
      if (carryOver && rawView !== 'today') {
        throw Errors.invalidInput('carry_over 仅支持在 today 视图下使用');
      }
      const limit = Math.min(Math.max(Number(req.query.limit) || 20, 1), 100);
      const offset = Math.max(Number(req.query.cursor) || 0, 0);

      const result = await orderService.listOrders(req.staff!.tenantId, {
        view: rawView as OrderView,
        carryOver,
        limit,
        offset,
      });
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.get('/stats/billing', async (req: AuthedRequest, res, next) => {
    try {
      const rawRange = String(req.query.range || 'today');
      if (rawRange !== 'today' && rawRange !== 'week' && rawRange !== 'month' && rawRange !== 'all') {
        throw Errors.invalidInput('range 参数仅支持 today、week、month 或 all');
      }
      const result = await orderService.getBillingStats(req.staff!.tenantId, rawRange);
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post('/orders/search', async (req: AuthedRequest, res, next) => {
    try {
      const result = await orderService.searchOrders(req.staff!.tenantId, req.body || {});
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.get('/orders/:id', async (req: AuthedRequest, res, next) => {
    try {
      const result = await orderService.getOrderDetail(
        req.staff!.tenantId,
        String(req.params.id),
      );
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post('/orders/:id/transitions', async (req: AuthedRequest, res, next) => {
    try {
      const result = await orderService.transitionItems(
        req.staff!.tenantId,
        req.staff!.staffId,
        String(req.params.id),
        req.body || {},
      );
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post('/orders/:id/issues', async (req: AuthedRequest, res, next) => {
    try {
      const result = await orderService.reportIssue(
        req.staff!.tenantId,
        req.staff!.staffId,
        String(req.params.id),
        req.body || {},
      );
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post('/orders/:id/issues/resolve', requireManager, async (req: AuthedRequest, res, next) => {
    try {
      const result = await orderService.resolveIssue(
        req.staff!.tenantId,
        req.staff!.staffId,
        req.staff!.role,
        String(req.params.id),
        req.body || {},
      );
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post('/pickups/preview', async (req: AuthedRequest, res, next) => {
    try {
      const key = `preview:${req.staff!.tenantId}:${req.staff!.staffId}`;
      pickupLimiter.check(key);
      try {
        const result = await orderService.previewPickup(
          req.staff!.tenantId,
          req.body?.pickup_code,
        );
        pickupLimiter.reset(key);
        res.setHeader('Cache-Control', 'no-store');
        res.status(200).json(result);
      } catch (err) {
        pickupLimiter.recordFailure(key);
        throw err;
      }
    } catch (err) {
      next(err);
    }
  });

  router.post('/orders/:id/pickup', async (req: AuthedRequest, res, next) => {
    try {
      const key = `pickup:${req.staff!.tenantId}:${req.params.id}`;
      pickupLimiter.check(key);
      try {
        const result = await orderService.pickupOrder(
          req.staff!.tenantId,
          req.staff!.staffId,
          String(req.params.id),
          req.body || {},
        );
        pickupLimiter.reset(key);
        res.status(200).json(result);
      } catch (err) {
        if (err instanceof Error && 'code' in err && (err as { code?: string }).code === 'INVALID_PICKUP_CODE') {
          pickupLimiter.recordFailure(key);
        }
        throw err;
      }
    } catch (err) {
      next(err);
    }
  });

  router.post('/orders/:id/pickup-direct', async (req: AuthedRequest, res, next) => {
    try {
      const result = await orderService.pickupOrder(
        req.staff!.tenantId,
        req.staff!.staffId,
        String(req.params.id),
        req.body || {},
        { requirePickupCode: false },
      );
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post('/orders/:id/pickup-code/reissue', requireManager, async (req: AuthedRequest, res, next) => {
    try {
      const result = await orderService.reissuePickupCode(
        req.staff!.tenantId,
        req.staff!.staffId,
        req.staff!.role,
        String(req.params.id),
        req.body || {},
      );
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
