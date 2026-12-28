import { Router } from 'express';
import { requireAuth, type AuthenticatedRequest } from '../auth/middleware.js';
import { getGraph } from './service.js';

const router = Router();
router.use(requireAuth);
router.get('/', async (req, res, next) => {
  try {
    const authorId = (req as AuthenticatedRequest).user?.id;
    if (typeof authorId !== 'string' || !authorId) return res.status(401).json({ message: 'Invalid author' });
    res.setHeader('Cache-Control', 'private, no-store');
    return res.json(await getGraph(authorId));
  } catch (error) { return next(error); }
});
export const graphRouter = router;
