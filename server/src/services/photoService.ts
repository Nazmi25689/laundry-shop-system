import fs from 'node:fs';
import path from 'node:path';
import type { AppConfig } from '../config.js';
import type { DbClient } from '../db/client.js';
import type { OrderItemPhotoRow, OrderRow } from '../types.js';
import { Errors } from '../errors.js';
import { generateUuid, isValidUuid } from '../utils/crypto.js';
import { TERMINAL_ORDER_STATUSES } from '../domain/stateMachine.js';

const MAX_PHOTO_BYTES = 5 * 1024 * 1024; // 5MB
const ALLOWED_MIMES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

function parseBase64Image(raw: unknown): { mimeType: 'image/jpeg' | 'image/png' | 'image/webp'; buffer: Buffer } {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw Errors.invalidInput('请提供拍照图片数据');
  }
  const match = raw.trim().match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) {
    throw Errors.invalidInput('图片格式仅支持 JPEG、PNG 或 WebP（DataURL Base64）');
  }
  const mimeType = match[1] as 'image/jpeg' | 'image/png' | 'image/webp';
  const base64Body = match[2].replace(/\s+/g, '');
  const buffer = Buffer.from(base64Body, 'base64');
  if (buffer.length === 0) {
    throw Errors.invalidInput('图片内容为空');
  }
  if (buffer.length > MAX_PHOTO_BYTES) {
    throw Errors.invalidInput('单张照片不能超过 5MB');
  }
  return { mimeType, buffer };
}

export class PhotoService {
  constructor(
    private readonly db: DbClient,
    private readonly config: AppConfig,
  ) {}

  public async uploadPhoto(
    tenantId: string,
    actorId: string,
    orderId: string,
    itemId: string,
    rawBody: Record<string, unknown>,
  ) {
    if (!isValidUuid(orderId) || !isValidUuid(itemId)) {
      throw Errors.notFound('找不到对应的订单或衣物');
    }

    const { mimeType, buffer } = parseBase64Image(rawBody.image_base64);

    const garmentDetail =
      typeof rawBody.garment_detail === 'string' ? rawBody.garment_detail.trim() : '';
    if (!garmentDetail || garmentDetail.length > 500) {
      throw Errors.invalidInput('衣物详情必填且不超过 500 字');
    }

    const watermarkText =
      typeof rawBody.watermark_text === 'string' ? rawBody.watermark_text.trim() : '';
    if (!watermarkText || watermarkText.length > 800) {
      throw Errors.invalidInput('水印文案快照必填且不超过 800 字');
    }

    const takenAt =
      typeof rawBody.taken_at === 'string' && !Number.isNaN(Date.parse(rawBody.taken_at))
        ? new Date(rawBody.taken_at)
        : this.config.nowProvider();

    // Verify order & item exist in same tenant and order is not terminal
    const orderRes = await this.db.query<Pick<OrderRow, 'id' | 'status'>>(
      `SELECT id, status FROM orders WHERE tenant_id = $1 AND id = $2`,
      [tenantId, orderId],
    );
    const order = orderRes.rows[0];
    if (!order) throw Errors.notFound('找不到订单');
    if (TERMINAL_ORDER_STATUSES.has(order.status)) {
      throw Errors.invalidTransition('已结束订单不能继续上传存证照片');
    }

    const itemRes = await this.db.query<{ id: string }>(
      `SELECT id FROM order_items WHERE tenant_id = $1 AND order_id = $2 AND id = $3`,
      [tenantId, orderId, itemId],
    );
    if (itemRes.rows.length === 0) {
      throw Errors.notFound('找不到该订单下的衣物');
    }

    const photoId = generateUuid();
    const ext = ALLOWED_MIMES[mimeType];
    const relKey = path.join(tenantId, `${photoId}.${ext}`);
    const absPath = path.join(this.config.photoStorageDir, relKey);
    fs.mkdirSync(path.dirname(absPath), { recursive: true });
    fs.writeFileSync(absPath, buffer);

    try {
      const now = this.config.nowProvider();
      await this.db.query(
        `INSERT INTO order_item_photos (
           tenant_id, id, order_id, item_id, storage_key, mime_type, size_bytes,
           garment_detail, watermark_text, taken_at, created_by, created_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
        [
          tenantId,
          photoId,
          orderId,
          itemId,
          relKey,
          mimeType,
          buffer.length,
          garmentDetail,
          watermarkText,
          takenAt,
          actorId,
          now,
        ],
      );

      return {
        id: photoId,
        order_id: orderId,
        item_id: itemId,
        mime_type: mimeType,
        size_bytes: buffer.length,
        garment_detail: garmentDetail,
        watermark_text: watermarkText,
        taken_at: takenAt.toISOString(),
        created_at: now.toISOString(),
        file_url: `/api/v1/staff/orders/${orderId}/items/${itemId}/photos/${photoId}/file`,
      };
    } catch (err) {
      try {
        fs.unlinkSync(absPath);
      } catch {
        // ignore cleanup error
      }
      throw err;
    }
  }

  public async getPhotoFile(
    tenantId: string,
    orderId: string,
    itemId: string,
    photoId: string,
  ): Promise<{ mimeType: string; buffer: Buffer }> {
    if (!isValidUuid(orderId) || !isValidUuid(itemId) || !isValidUuid(photoId)) {
      throw Errors.notFound('找不到照片');
    }

    const res = await this.db.query<Pick<OrderItemPhotoRow, 'storage_key' | 'mime_type'>>(
      `SELECT storage_key, mime_type
       FROM order_item_photos
       WHERE tenant_id = $1 AND order_id = $2 AND item_id = $3 AND id = $4`,
      [tenantId, orderId, itemId, photoId],
    );
    const row = res.rows[0];
    if (!row) {
      throw Errors.notFound('找不到照片');
    }

    const absPath = path.resolve(this.config.photoStorageDir, row.storage_key);
    const rootResolved = path.resolve(this.config.photoStorageDir);
    if (!absPath.startsWith(rootResolved) || !fs.existsSync(absPath)) {
      throw Errors.notFound('照片文件不存在');
    }

    return {
      mimeType: row.mime_type,
      buffer: fs.readFileSync(absPath),
    };
  }

  public async deletePhoto(
    tenantId: string,
    orderId: string,
    itemId: string,
    photoId: string,
  ): Promise<void> {
    if (!isValidUuid(orderId) || !isValidUuid(itemId) || !isValidUuid(photoId)) {
      throw Errors.notFound('找不到照片');
    }

    const orderRes = await this.db.query<Pick<OrderRow, 'status'>>(
      `SELECT status FROM orders WHERE tenant_id = $1 AND id = $2`,
      [tenantId, orderId],
    );
    const order = orderRes.rows[0];
    if (!order) throw Errors.notFound('找不到订单');
    if (TERMINAL_ORDER_STATUSES.has(order.status)) {
      throw Errors.invalidTransition('已结束订单的存证照片不可删除');
    }

    const res = await this.db.query<Pick<OrderItemPhotoRow, 'storage_key'>>(
      `DELETE FROM order_item_photos
       WHERE tenant_id = $1 AND order_id = $2 AND item_id = $3 AND id = $4
       RETURNING storage_key`,
      [tenantId, orderId, itemId, photoId],
    );
    const deleted = res.rows[0];
    if (!deleted) {
      throw Errors.notFound('找不到照片');
    }

    const absPath = path.resolve(this.config.photoStorageDir, deleted.storage_key);
    if (fs.existsSync(absPath)) {
      try {
        fs.unlinkSync(absPath);
      } catch {
        // ignore file unlink failure
      }
    }
  }
}
