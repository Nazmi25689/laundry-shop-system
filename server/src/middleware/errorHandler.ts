import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../errors.js';

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof AppError) {
    res.status(err.status).json({
      error: {
        code: err.code,
        message: err.message,
        ...(err.details ? { details: err.details } : {}),
      },
    });
    return;
  }

  // Handle Express JSON body syntax errors cleanly
  if (err instanceof SyntaxError && 'status' in err && (err as { status?: number }).status === 400) {
    res.status(400).json({
      error: {
        code: 'INVALID_INPUT',
        message: '请求体 JSON 格式不正确',
      },
    });
    return;
  }

  // Do not leak sensitive details in generic 500
  res.status(500).json({
    error: {
      code: 'INTERNAL_ERROR',
      message: '服务内部异常，请稍后重试',
    },
  });
}
