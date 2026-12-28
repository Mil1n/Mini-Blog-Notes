import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { ZodError } from 'zod';
import { authRouter } from './modules/auth/router.js';
import { notesRouter } from './modules/notes/router.js';
import { NoteError } from './modules/notes/service.js';
import { foldersRouter } from './modules/folders/router.js';
import { graphRouter } from './modules/graph/router.js';
import { historyRouter } from './modules/history/router.js';
import { transferRouter } from './modules/transfer/router.js';

const app = express();
app.use(cors());
app.use('/api',(_req,res,next)=>{res.set('Cache-Control','no-store');next();});
app.use('/api/transfer', express.json({limit:'2mb'}));
app.use(express.json({limit:'256kb'}));
app.use('/api/auth', authRouter);
app.use('/api/notes', notesRouter);
app.use('/api/folders', foldersRouter);
app.use('/api/graph', graphRouter);
app.use('/api/history',historyRouter);
app.use('/api/transfer',transferRouter);

app.get('/health', (_, res) => res.json({ status: 'ok' }));

app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (error instanceof NoteError) return res.status(error.status).json({message:error.message});
  if (typeof error==='object' && error!==null && 'status' in error && error.status===413) return res.status(413).json({message:'Request is too large'});
  if (error instanceof ZodError) {
    return res.status(400).json({ message: 'Validation error', issues: error.flatten() });
  }
  console.error(error);
  return res.status(500).json({ message: 'Internal server error' });
});

app.listen(process.env.PORT || 4000, () => console.log(`API on ${process.env.PORT || 4000}`));
