import { Router } from 'express';
import { requireAuth, type AuthenticatedRequest } from '../auth/middleware.js';
import { exportBackup, exportMarkdown, importNotes, TransferError } from './service.js';

const router = Router();
router.use(requireAuth);
router.use((_req,res,next)=>{res.setHeader('Cache-Control','no-store');next();});
function failure(error:unknown,res:import('express').Response,next:import('express').NextFunction) {
  if(error instanceof TransferError)return res.status(error.status).json({message:error.message});
  return next(error);
}
router.get('/backup',async(req,res,next)=>{
  try{return res.json(await exportBackup((req as AuthenticatedRequest).user.id));}
  catch(error){return failure(error,res,next);}
});
router.get('/markdown',async(req,res,next)=>{
  try{return res.json(await exportMarkdown((req as AuthenticatedRequest).user.id));}
  catch(error){return failure(error,res,next);}
});
router.post('/import',async(req,res,next)=>{
  try{return res.status(201).json(await importNotes((req as AuthenticatedRequest).user.id,req.body));}
  catch(error){return failure(error,res,next);}
});
export const transferRouter=router;
