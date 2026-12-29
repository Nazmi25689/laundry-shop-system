import type { DbClient } from '../db/client.js';
import type { StaffUserRow } from '../types.js';
import { Errors } from '../errors.js';
import { verifyPassword } from '../utils/crypto.js';
import type { SessionStore } from '../middleware/auth.js';

export class AuthService {
  constructor(
    private readonly db: DbClient,
    private readonly sessionStore: SessionStore,
  ) {}

  public async login(tenantId: string, username: unknown, password: unknown) {
    if (typeof username !== 'string' || typeof password !== 'string') {
      throw Errors.invalidInput('请输入用户名和密码');
    }
    const cleanUser = username.trim();
    if (!cleanUser || !password) {
      throw Errors.invalidInput('用户名和密码不能为空');
    }

    const res = await this.db.query<StaffUserRow>(
      `SELECT tenant_id, id, username, display_name, password_hash, role, is_active
       FROM staff_users
       WHERE tenant_id = $1 AND username = $2`,
      [tenantId, cleanUser],
    );
    const user = res.rows[0];
    if (!user || !user.is_active || !verifyPassword(password, user.password_hash)) {
      throw Errors.unauthenticated('用户名或密码错误');
    }

    const session = this.sessionStore.create(user.tenant_id, user.id, user.role);
    return {
      sessionId: session.sessionId,
      staff: {
        id: user.id,
        username: user.username,
        display_name: user.display_name,
        role: user.role,
      },
    };
  }

  public logout(sessionId: string): void {
    this.sessionStore.delete(sessionId);
  }
}
