import { Router } from 'express';
import type { AppConfig } from '../config.js';
import type { AuthService } from '../services/authService.js';
import type { AuthedRequest } from '../middleware/auth.js';
import { SESSION_COOKIE_NAME } from '../middleware/auth.js';
import type { RateLimiter } from '../utils/rateLimit.js';

export function createAuthRouter(
  authService: AuthService,
  requireStaff: ReturnType<typeof import('../middleware/auth.js').createAuthMiddleware>,
  config: AppConfig,
  loginLimiter: RateLimiter,
) {
  const router = Router();

  router.post('/login', async (req, res, next) => {
    try {
      const ip = req.ip || 'unknown';
      const usernameKey = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
      const key = `${ip}:${usernameKey}`;
      loginLimiter.check(key);

      try {
        const result = await authService.login(
          config.defaultTenantId,
          req.body?.username,
          req.body?.password,
        );
        loginLimiter.reset(key);
        res.setHeader('Cache-Control', 'no-store');
        res.cookie(SESSION_COOKIE_NAME, result.sessionId, {
          httpOnly: true,
          sameSite: 'lax',
          secure: config.nodeEnv === 'production',
          path: '/',
        });
        res.status(200).json({ staff: result.staff });
      } catch (err) {
        loginLimiter.recordFailure(key);
        throw err;
      }
    } catch (err) {
      next(err);
    }
  });

  router.get('/me', requireStaff, (req: AuthedRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({
      staff: {
        id: req.staff!.staffId,
        username: req.staff!.username,
        display_name: req.staff!.displayName,
        role: req.staff!.role,
      },
    });
  });

  router.post('/logout', requireStaff, (req: AuthedRequest, res) => {
    authService.logout(req.staff!.sessionId);
    res.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
    res.status(200).json({ ok: true });
  });

  return router;
}
