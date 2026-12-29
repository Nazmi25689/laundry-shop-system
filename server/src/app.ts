import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cookieParser from 'cookie-parser';
import type { AppConfig } from './config.js';
import type { DbClient } from './db/client.js';
import { createAuthMiddleware, SessionStore } from './middleware/auth.js';
import { errorHandler } from './middleware/errorHandler.js';
import { AuthService } from './services/authService.js';
import { OrderService } from './services/orderService.js';
import { PhotoService } from './services/photoService.js';
import { createAuthRouter } from './routes/authRoutes.js';
import { createStaffOrderRouter } from './routes/staffOrderRoutes.js';
import { createStaffPhotoRouter } from './routes/staffPhotoRoutes.js';
import { createStaffAiRouter } from './routes/staffAiRoutes.js';
import { createPublicRouter } from './routes/publicRoutes.js';
import { RateLimiter } from './utils/rateLimit.js';
import type { ExternalAiFetcher } from './domain/aiNoteTags.js';

export interface CreateAppOptions {
  db: DbClient;
  config: AppConfig;
  customAiFetcher?: ExternalAiFetcher;
  rateLimitMax?: number;
}

export function createApp(options: CreateAppOptions) {
  const { db, config, customAiFetcher } = options;
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Allow standalone desktop (.exe) and mobile (.apk / Capacitor) apps to sync with this server
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use(express.json({ limit: '8mb' }));
  app.use(cookieParser());

  const sessionStore = new SessionStore();
  const requireStaff = createAuthMiddleware(db, sessionStore, config);

  const authService = new AuthService(db, sessionStore);
  const orderService = new OrderService(db, config);
  const photoService = new PhotoService(db, config);

  const maxAttempts = options.rateLimitMax ?? 20;
  const loginLimiter = new RateLimiter(maxAttempts, 60_000, 60_000);
  const lookupLimiter = new RateLimiter(maxAttempts, 60_000, 60_000);
  const pickupLimiter = new RateLimiter(maxAttempts, 60_000, 60_000);

  app.get('/api/v1/health', (_req, res) => {
    res.status(200).json({ ok: true, driver: db.driver });
  });

  app.use('/api/v1/auth', createAuthRouter(authService, requireStaff, config, loginLimiter));
  app.use('/api/v1/staff', requireStaff, createStaffOrderRouter(orderService, pickupLimiter));
  app.use('/api/v1/staff', requireStaff, createStaffPhotoRouter(photoService));
  app.use('/api/v1/staff', requireStaff, createStaffAiRouter(config, customAiFetcher, orderService));
  app.use('/api/v1/public', createPublicRouter(orderService, config, lookupLimiter));

  // Unmatched API paths always return clean JSON 404
  app.use('/api', (_req, res) => {
    res.status(404).json({
      error: { code: 'NOT_FOUND', message: '接口不存在' },
    });
  });

  // Serve built Vue 3 SPA when web/dist exists (single-port production & demo mode)
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const webDistDir = path.resolve(__dirname, '..', '..', 'web', 'dist');
  const indexHtmlPath = path.join(webDistDir, 'index.html');
  if (fs.existsSync(indexHtmlPath)) {
    app.use(express.static(webDistDir));
    app.get('*', (_req, res) => {
      res.sendFile(indexHtmlPath);
    });
  } else {
    app.use((_req, res) => {
      res.status(404).json({
        error: { code: 'NOT_FOUND', message: '接口不存在' },
      });
    });
  }

  app.use(errorHandler);

  return { app, sessionStore, authService, orderService, photoService };
}
