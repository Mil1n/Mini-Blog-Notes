"""Verify additive migration from the original schema on a temporary SQLite database."""
import os,sqlite3,subprocess,tempfile,time
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
OLD='''generator client {
 provider = "prisma-client-js"
}
datasource db {
 provider = "sqlite"
 url = env("DATABASE_URL")
}
model User {
 id String @id @default(cuid())
 email String @unique
 username String @unique
 password String
 notes Note[]
 createdAt DateTime @default(now())
}
model Note {
 id String @id @default(cuid())
 title String
 content String
 tags String
 category String
 pinned Boolean @default(false)
 favorite Boolean @default(false)
 draft Boolean @default(false)
 authorId String
 author User @relation(fields: [authorId], references: [id])
 createdAt DateTime @default(now())
 updatedAt DateTime @updatedAt
}
'''
def push(schema,env):
    subprocess.run([str(ROOT/'node_modules/.bin/prisma'),'db','push','--schema',str(schema),'--skip-generate'],env=env,check=True)
if __name__=='__main__':
    with tempfile.TemporaryDirectory(prefix='knowledge-migrate-') as tmp:
        schema=Path(tmp)/'old.prisma';schema.write_text(OLD)
        path=Path(tmp)/'fixture.db';env={**os.environ,'DATABASE_URL':f'file:{path}'}
        push(schema,env)
        with sqlite3.connect(path) as db:
            now=int(time.time()*1000)
            db.execute('INSERT INTO User(id,email,username,password,createdAt) VALUES(?,?,?,?,?)',('fixture-user','fixture@example.test','fixture','not-a-real-password',now))
            db.execute('INSERT INTO Note(id,title,content,tags,category,pinned,favorite,draft,authorId,createdAt,updatedAt) VALUES(?,?,?,?,?,?,?,?,?,?,?)',('fixture-note','Legacy title','Legacy text','["test"]','legacy',1,1,1,'fixture-user',now,now))
        push(ROOT/'backend/prisma/schema.prisma',env)
        with sqlite3.connect(path) as db:
            assert db.execute('SELECT title,content,tags,category,pinned,favorite,draft,authorId,folderId,deletedAt FROM Note').fetchone()==('Legacy title','Legacy text','["test"]','legacy',1,1,1,'fixture-user',None,None)
            assert db.execute('SELECT email,username FROM User').fetchone()==('fixture@example.test','fixture')
            assert db.execute('SELECT count(*) FROM Folder').fetchone()==(0,)
            assert db.execute('SELECT count(*) FROM NoteVersion').fetchone()==(0,)
        print('Existing account and note preserved; new tables initialized')
