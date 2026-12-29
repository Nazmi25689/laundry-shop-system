export type ErrorCode =
  | 'INVALID_INPUT'
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'LOOKUP_FAILED'
  | 'DUPLICATE_CREATE'
  | 'INVALID_TRANSITION'
  | 'ORDER_ON_HOLD'
  | 'VERSION_CONFLICT'
  | 'ALREADY_PICKED_UP'
  | 'INVALID_PICKUP_CODE'
  | 'RATE_LIMITED'
  | 'INTERNAL_ERROR';

export class AppError extends Error {
  public readonly status: number;
  public readonly code: ErrorCode;
  public readonly details?: Record<string, unknown>;

  constructor(
    status: number,
    code: ErrorCode,
    message: string,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const Errors = {
  invalidInput: (message: string, details?: Record<string, unknown>) =>
    new AppError(400, 'INVALID_INPUT', message, details),
  unauthenticated: (message = '请先登录员工账号') =>
    new AppError(401, 'UNAUTHENTICATED', message),
  forbidden: (message = '权限不足，请由店长操作') =>
    new AppError(403, 'FORBIDDEN', message),
  notFound: (message = '找不到订单') =>
    new AppError(404, 'NOT_FOUND', message),
  lookupFailed: () =>
    new AppError(404, 'LOOKUP_FAILED', '未查到匹配订单，请核对信息'),
  duplicateCreate: (message: string, details?: Record<string, unknown>) =>
    new AppError(409, 'DUPLICATE_CREATE', message, details),
  invalidTransition: (message: string, details?: Record<string, unknown>) =>
    new AppError(409, 'INVALID_TRANSITION', message, details),
  orderOnHold: (message = '订单存在待处理异常，请先处理异常') =>
    new AppError(409, 'ORDER_ON_HOLD', message),
  versionConflict: (message = '订单已被他人更新，请刷新后重试') =>
    new AppError(409, 'VERSION_CONFLICT', message),
  alreadyPickedUp: (pickedUpAt: string) =>
    new AppError(409, 'ALREADY_PICKED_UP', '订单已取走，请勿重复核销', {
      picked_up_at: pickedUpAt,
    }),
  invalidPickupCode: (message = '取衣码不正确，请核对后重试') =>
    new AppError(422, 'INVALID_PICKUP_CODE', message),
  rateLimited: (message = '操作过于频繁，请稍后再试') =>
    new AppError(429, 'RATE_LIMITED', message),
};
