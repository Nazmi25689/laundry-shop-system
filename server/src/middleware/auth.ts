import type { NextFunction, Request, Response } from 'express';
import type { AppConfig } from '../config.js';
import type { DbClient } from '../db/client.js';
import type { SessionData, StaffRole, StaffUserRow } from '../types.js';
import { Errors } from '../errors.js';
import { generateSessionId } from '../utils/crypto.js';

export const SESSION_COOKIE_NAME = 'laundry_sid';

export class SessionStore {
  private readonly sessions = new Map<string, SessionData>();

  public create(tenantId: string, staffId: string, role: StaffRole): SessionData {
    const sessionId = generateSessionId();
    const data: SessionData = {
      sessionId,
      tenantId,
      staffId,
      role,
      createdAt: Date.now(),
    };
    this.sessions.set(sessionId, data);
    return data;
  }

  public get(sessionId: string): SessionData | undefined {
    return this.sessions.get(sessionId);
  }

  public delete(sessionId: string): void {
    this.sessions.delete(sessionId);
  }
}

export interface AuthedRequest extends Request {
  staff?: {
    tenantId: string;
    staffId: string;
    username: string;
    displayName: string;
    role: StaffRole;
    sessionId: string;
  };
}

export function createAuthMiddleware(db: DbClient, sessionStore: SessionStore, config: AppConfig) {
  return async function requireStaff(req: AuthedRequest, _res: Response, next: NextFunction) {
    try {
      const sid = req.cookies?.[SESSION_COOKIE_NAME];
      const session = typeof sid === 'string' && sid ? sessionStore.get(sid) : undefined;

      // Single-owner mode (self-run family shop): seamlessly act as default shop owner without login gate
      if (!session && config.singleOwnerMode) {
        const ownerRes = await db.query<StaffUserRow>(
          `SELECT tenant_id, id, username, display_name, role, is_active
           FROM staff_users
           WHERE tenant_id = $1 AND role = 'MANAGER' AND is_active = TRUE
           ORDER BY created_at ASC
           LIMIT 1`,
          [config.defaultTenantId],
        );
        const owner = ownerRes.rows[0];
        if (!owner) {
          throw Errors.unauthenticated('默认店主账号未初始化');
        }
        req.staff = {
          tenantId: owner.tenant_id,
          staffId: owner.id,
          username: owner.username,
          displayName: owner.display_name,
          role: owner.role,
          sessionId: 'single-owner',
        };
        return next();
      }

      if (!sid || typeof sid !== 'string' || !session) {
        throw Errors.unauthenticated();
      }

      // Check CSRF on mutating requests when Origin header is present
      if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
        const origin = req.headers.origin;
        const host = req.headers.host;
        if (origin && host) {
          try {
            const originHost = new URL(origin).host;
            if (originHost !== host && !/^localhost(:\d+)?$/.test(originHost) && !/^127\.0\.0\.1(:\d+)?$/.test(originHost)) {
              throw Errors.forbidden('非法跨站请求来源');
            }
          } catch (err) {
            if (err instanceof Error && err.name === 'AppError') throw err;
            throw Errors.forbidden('非法请求来源');
          }
        }
      }

      // Always verify staff is still active in DB
      const res = await db.query<StaffUserRow>(
        `SELECT tenant_id, id, username, display_name, role, is_active
         FROM staff_users
         WHERE tenant_id = $1 AND id = $2`,
        [session.tenantId, session.staffId],
      );
      const user = res.rows[0];
      if (!user || !user.is_active) {
        sessionStore.delete(sid);
        throw Errors.unauthenticated('账号已停用或不存在，请重新登录');
      }

      req.staff = {
        tenantId: user.tenant_id,
        staffId: user.id,
        username: user.username,
        displayName: user.display_name,
        role: user.role,
        sessionId: sid,
      };
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requireManager(req: AuthedRequest, _res: Response, next: NextFunction) {
  if (!req.staff) {
    return next(Errors.unauthenticated());
  }
  if (req.staff.role !== 'MANAGER') {
    return next(Errors.forbidden('该操作仅限店长执行'));
  }
  return next();
}
