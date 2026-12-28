import { Router, type Response, type NextFunction } from 'express';
import { Prisma } from '@prisma/client';
import { requireAuth, type AuthenticatedRequest } from '../auth/middleware.js';
import { folderSchema, folderPatchSchema, folderIdSchema } from './schema.js';
import { listFolders, createFolder, updateFolder, deleteFolder, FolderError } from './service.js';

const router = Router();
router.use(requireAuth);

function respondError(error: unknown, res: Response, next: NextFunction) {
  if (error instanceof FolderError) return res.status(error.status).json({message:error.message,code:error.code});
  if (error instanceof Prisma.PrismaClientKnownRequestError &&
      ['P2002','P2003','P2025','P2028','P2034'].includes(error.code)) {
    return res.status(409).json({message:'Структура папок изменилась. Обновите список и повторите действие.',code:'folder_conflict'});
  }
  return next(error);
}
router.get('/', async (req,res,next) => {
  try {
    return res.json(await listFolders((req as unknown as AuthenticatedRequest).user.id));
  } catch (error) {return respondError(error,res,next);}
});
router.post('/', async (req,res,next) => {
  try {
    return res.status(201).json(await createFolder((req as unknown as AuthenticatedRequest).user.id,folderSchema.parse(req.body)));
  } catch (error) {return respondError(error,res,next);}
});
router.patch('/:id', async (req,res,next) => {
  try {
    return res.json(await updateFolder((req as unknown as AuthenticatedRequest).user.id,folderIdSchema.parse(req.params.id),folderPatchSchema.parse(req.body)));
  } catch (error) {return respondError(error,res,next);}
});
router.delete('/:id', async (req,res,next) => {
  try {
    await deleteFolder((req as unknown as AuthenticatedRequest).user.id,folderIdSchema.parse(req.params.id));
    return res.status(204).send();
  } catch (error) {return respondError(error,res,next);}
});
export const foldersRouter = router;
