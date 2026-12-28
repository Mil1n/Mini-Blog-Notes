import { Router } from 'express';
import { z } from 'zod';
import { requireAuth,type AuthenticatedRequest } from '../auth/middleware.js';
import { listTrash,listVersions,restoreDeleted,restoreVersion } from './service.js';

const router=Router();router.use(requireAuth);
const idSchema=z.string().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/);
const pageSchema=z.object({limit:z.string().regex(/^\d{1,3}$/).transform(Number).optional(),cursor:idSchema.optional()});
const restoreSchema=z.object({expectedUpdatedAt:z.string().datetime()});
const owner=(req:unknown)=>(req as AuthenticatedRequest).user.id;

// Literal trash routes precede parameterized history routes.
router.get('/trash',async(req,res,next)=>{try{
  const {limit,cursor}=pageSchema.parse(req.query);const result=await listTrash(owner(req),limit,cursor);
  if(result.status==='badCursor')return res.status(400).json({message:'Invalid trash cursor; refresh the list.'});
  return res.json({items:result.items,nextCursor:result.nextCursor});
}catch(error){return next(error);}});
router.post('/trash/:id/restore',async(req,res,next)=>{try{
  const id=idSchema.parse(req.params.id),{expectedUpdatedAt}=restoreSchema.parse(req.body);
  const result=await restoreDeleted(owner(req),id,expectedUpdatedAt);
  if(result.status==='missing')return res.status(404).json({message:'Deleted note not found'});
  if(result.status==='conflict')return res.status(409).json({message:'Note changed; refresh the trash before restoring.'});
  return res.json({...result.note,folderFallback:result.folderFallback});
}catch(error){return next(error);}});
router.get('/:id',async(req,res,next)=>{try{
  const id=idSchema.parse(req.params.id),{limit,cursor}=pageSchema.parse(req.query);
  const result=await listVersions(owner(req),id,limit,cursor);
  if(result.status==='missing')return res.status(404).json({message:'Note not found'});
  if(result.status==='badCursor')return res.status(400).json({message:'Invalid history cursor; refresh the list.'});
  return res.json({items:result.items,nextCursor:result.nextCursor,noteUpdatedAt:result.noteUpdatedAt});
}catch(error){return next(error);}});
router.post('/:id/:versionId/restore',async(req,res,next)=>{try{
  const id=idSchema.parse(req.params.id),versionId=idSchema.parse(req.params.versionId),{expectedUpdatedAt}=restoreSchema.parse(req.body);
  const result=await restoreVersion(owner(req),id,versionId,expectedUpdatedAt);
  if(result.status==='missing')return res.status(404).json({message:'Note or version not found'});
  if(result.status==='conflict')return res.status(409).json({message:'Note changed; refresh its history before restoring.'});
  return res.json({...result.note,folderFallback:result.folderFallback});
}catch(error){return next(error);}});
export const historyRouter=router;
