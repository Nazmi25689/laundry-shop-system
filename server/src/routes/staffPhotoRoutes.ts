import { Router } from 'express';
import type { PhotoService } from '../services/photoService.js';
import type { AuthedRequest } from '../middleware/auth.js';

export function createStaffPhotoRouter(photoService: PhotoService) {
  const router = Router();

  router.post('/orders/:id/items/:itemId/photos', async (req: AuthedRequest, res, next) => {
    try {
      const result = await photoService.uploadPhoto(
        req.staff!.tenantId,
        req.staff!.staffId,
        String(req.params.id),
        String(req.params.itemId),
        req.body || {},
      );
      res.setHeader('Cache-Control', 'no-store');
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.get('/orders/:id/items/:itemId/photos/:photoId/file', async (req: AuthedRequest, res, next) => {
    try {
      const { mimeType, buffer } = await photoService.getPhotoFile(
        req.staff!.tenantId,
        String(req.params.id),
        String(req.params.itemId),
        String(req.params.photoId),
      );
      res.setHeader('Content-Type', mimeType);
      res.setHeader('Cache-Control', 'private, no-store');
      res.status(200).send(buffer);
    } catch (err) {
      next(err);
    }
  });

  router.delete('/orders/:id/items/:itemId/photos/:photoId', async (req: AuthedRequest, res, next) => {
    try {
      await photoService.deletePhoto(
        req.staff!.tenantId,
        String(req.params.id),
        String(req.params.itemId),
        String(req.params.photoId),
      );
      res.status(200).json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
