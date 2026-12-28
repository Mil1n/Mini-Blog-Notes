import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const main = async () => {
  if(process.env.NODE_ENV==='production') throw new Error('Demo seed is for local development only');
  const password = await bcrypt.hash('password', 12);
  const user = await prisma.user.upsert({
    where: { email: 'demo@example.com' },
    update: {},
    create: { email: 'demo@example.com', username: 'demo', password },
  });

  const examples = [
      { title: 'Welcome note', content: '# Hello\nThis is a seeded markdown note.', tags: JSON.stringify(['welcome', 'markdown']), category: 'general', pinned: true, favorite: true, draft: false, authorId: user.id },
      { title: 'Draft idea', content: 'Turn this into a longer post later.', tags: JSON.stringify(['idea']), category: 'drafts', pinned: false, favorite: false, draft: true, authorId: user.id },
    ];
  // Idempotent demo initialization: never erase notes, history or trash.
  for(const record of examples) if(!(await prisma.note.findFirst({where:{authorId:user.id,title:record.title}}))) await prisma.note.create({data:record});
};

main().finally(async () => prisma.$disconnect());
