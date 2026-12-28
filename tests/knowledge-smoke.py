"""Isolated API and real-browser integration. No production DB or credentials."""
import contextlib, json, os, socket, subprocess, tempfile, time
from pathlib import Path
from urllib.request import Request,urlopen
from urllib.error import HTTPError
from urllib.parse import quote
from playwright.sync_api import sync_playwright,expect
ROOT=Path(__file__).resolve().parents[1]
def port():
    with socket.socket() as s:s.bind(('127.0.0.1',0));return s.getsockname()[1]
def http(url,method='GET',token=None,data=None,expected=200):
    req=Request(url,data=None if data is None else json.dumps(data).encode(),method=method,headers={'Content-Type':'application/json',**({'Authorization':'Bearer '+token} if token else {})})
    try:
        with urlopen(req,timeout=10) as r:status=r.status;raw=r.read()
    except HTTPError as err:status=err.code;raw=err.read()
    assert status==expected,(url,status,raw[:200])
    return json.loads(raw) if raw else None

def wait(url):
    for _ in range(120):
        try:
            with urlopen(url,timeout=1) as r:
                if r.status==200:return
        except Exception:time.sleep(.25)
    raise RuntimeError('Test service not ready: '+url)

def run(base):
    def api(path,method='GET',token=None,data=None,status=200):return http(base+'/api'+path,method,token,data,status)
    password='Synthetic-Only-9345'
    a=api('/auth/register','POST',data={'email':'alice@example.test','username':'alice_fixture','password':password},status=201)
    b=api('/auth/register','POST',data={'email':'bob@example.test','username':'bob_fixture','password':password},status=201)
    A=a['token'];B=b['token']
    payload=lambda title,content='Test body',**kw:{'title':title,'content':content,'tags':['fixture'],'category':'general','draft':False,'pinned':False,'favorite':False,**kw}
    root=api('/folders','POST',A,{'name':'Fixture project','parentId':None},201)
    child=api('/folders','POST',A,{'name':'Nested research','parentId':root['id']},201)
    foreign=api('/folders','POST',B,{'name':'Bob only','parentId':None},201)
    api('/notes','POST',A,payload('Invalid folder',folderId=foreign['id']),404)
    target=api('/notes','POST',A,payload('Unique older note','Синтетический маркер',folderId=child['id']),201)
    private=api('/notes','POST',B,payload('BOB_PRIVATE_NOTE'),201)
    for i in range(55):api('/notes','POST',A,payload(f'Fixture filler {i:02}'),201)
    source=api('/notes','POST',A,payload('Linked source',f"[[{target['id']}|Unique older note]]"),201)
    first=api('/notes',token=A)
    assert len(first['items'])==50 and target['id'] not in {n['id'] for n in first['items']} and first['nextCursor']
    second=api('/notes?cursor='+quote(first['nextCursor']),token=A)
    assert target['id'] in {n['id'] for n in second['items']} and not ({n['id'] for n in first['items']}&{n['id'] for n in second['items']})
    found=api('/notes?q='+quote('СИНТЕТИЧЕСКИЙ МАРКЕР'),token=A)
    assert [n['id'] for n in found['items']]==[target['id']]
    assert api('/notes?folderId='+child['id'],token=A)['items'][0]['id']==target['id']
    api('/notes?folderId='+foreign['id'],token=A,status=404)
    api('/notes?cursor='+private['id'],token=A,status=400)
    api('/notes/'+private['id'],token=A,status=404)
    api('/history/'+private['id'],token=A,status=404)
    graph=api('/graph',token=A)
    assert {source['id'],target['id']} <= {n['id'] for n in graph['nodes']}
    assert private['id'] not in {n['id'] for n in graph['nodes']}
    assert any(e['source']==source['id'] and e['target']==target['id'] for e in graph['edges'])
    changed=api('/notes/'+target['id'],'PATCH',A,{'content':'Revised', 'expectedUpdatedAt':target['updatedAt']})
    api('/notes/'+target['id'],'PATCH',A,{'content':'Stale', 'expectedUpdatedAt':target['updatedAt']},409)
    history=api('/history/'+target['id'],token=A)
    assert history['items'][0]['content']=='Синтетический маркер'
    api('/history/'+target['id']+'/'+history['items'][0]['id']+'/restore','POST',A,{'expectedUpdatedAt':changed['updatedAt']})
    assert api('/notes/'+target['id'],token=A)['content']=='Синтетический маркер'
    api('/notes/'+target['id'],'DELETE',A,status=204)
    api('/notes/'+target['id'],token=A,status=404)
    trashed=api('/history/trash',token=A)['items'][0]
    assert trashed['id']==target['id']
    api('/history/trash/'+target['id']+'/restore','POST',B,{'expectedUpdatedAt':trashed['updatedAt']},404)
    api('/history/trash/'+target['id']+'/restore','POST',A,{'expectedUpdatedAt':trashed['updatedAt']})
    backup=api('/transfer/backup',token=A)
    assert len(backup['notes'])==57 and all(n['id']!=private['id'] for n in backup['notes'])
    assert 'password' not in json.dumps(backup) and 'BOB_PRIVATE_NOTE' not in json.dumps(backup)
    assert 'Unique older note' in api('/transfer/markdown',token=A)['markdown']
    bad=json.loads(json.dumps(backup));bad['notes'].append(bad['notes'][0])
    api('/transfer/import','POST',B,{'format':'json','backup':bad},400)
    assert len(api('/notes',token=B)['items'])==1
    print('API: pagination, global Unicode search, folders, graph, history, trash, backup, isolation OK',flush=True)
    return A,B,password,target['id']

def browser_tests(front,backend,password,target,executable):
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=executable)
        page=browser.new_page(viewport={'width':390,'height':844},reduced_motion='reduce')
        page.set_default_timeout(12000)
        errors=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.on('dialog',lambda dialog:dialog.accept()) # synthetic explicit confirm for fixture operations
        page.route('**/*',lambda route:route.continue_() if route.request.url.startswith((front,backend)) else route.abort())
        def layout(p):assert p.evaluate('document.documentElement.scrollWidth <= innerWidth'),p.evaluate('[document.documentElement.scrollWidth,innerWidth]')
        def login(email):
            page.get_by_role('link',name='Log in',exact=True).click()
            page.locator('input[type=email]').fill(email)
            page.locator('input[type=password]').fill(password)
            page.get_by_role('button',name='Login',exact=True).last.click()
            expect(page.get_by_text('Private account · server sync')).to_be_visible(timeout=12000)
        title=page.locator('input[placeholder="Title"]');content=page.locator('textarea[placeholder="Markdown content"]')
        page.goto(front);layout(page)
        title.fill('Guest only draft');content.fill('Guest local text')
        login('alice@example.test')
        expect(title).to_have_value('');expect(content).to_have_value('')
        # Already beyond the first 50 notes: UI search goes to the API.
        page.locator('input[placeholder="Search by title, tag, category or content"]').fill('СИНТЕТИЧЕСКИЙ МАРКЕР')
        expect(page.get_by_role('heading',name='Unique older note')).to_be_visible(timeout=10000)
        expect(page.locator('.kh-note')).to_have_count(1)
        page.get_by_role('button',name='Knowledge graph',exact=True).click()
        expect(page.get_by_label('Interactive note graph.',exact=False)).to_be_visible(timeout=10000)
        page.locator('input[placeholder="Title or category"]').fill('Unique older note')
        page.get_by_role('button',name='Unique older note',exact=False).filter(has_text='Unique older note').first.click()
        page.get_by_role('button',name='Open note',exact=True).click()
        expect(page.locator('#focused-note')).to_contain_text('Unique older note')
        page.locator('#focused-note').get_by_role('button',name='Close note').click()
        page.get_by_role('button',name='Templates',exact=True).click()
        page.get_by_text('Writing templates ·',exact=False).click()
        page.get_by_role('button',name='Use project brief',exact=False).click()
        expect(content).not_to_have_value('')
        title.fill('UI fixture project')
        page.get_by_role('button',name='Publish privately').click()
        expect(page.get_by_text('Note saved to your private library.')).to_be_visible(timeout=10000)
        page.locator('input[placeholder="Search by title, tag, category or content"]').fill('UI fixture project')
        note=page.locator('.kh-note').filter(has_text='UI fixture project')
        expect(note).to_be_visible(timeout=10000)
        note.get_by_role('button',name='Edit',exact=True).click()
        content.fill('Edited UI fixture')
        page.get_by_role('button',name='Save changes',exact=True).click()
        expect(note).to_contain_text('Edited UI fixture')
        note.get_by_role('button',name='History',exact=True).click()
        expect(page.get_by_label('Version history')).to_be_visible()
        page.get_by_role('button',name='Restore version',exact=True).first.click()
        expect(page.get_by_text('Note restored.',exact=True)).to_be_visible(timeout=10000)
        expect(note).not_to_contain_text('Edited UI fixture')
        note.get_by_role('button',name='Move to Trash',exact=True).click()
        page.get_by_role('button',name='Trash',exact=True).click()
        trash=page.get_by_label('Trash',exact=True)
        expect(trash).to_contain_text('UI fixture project')
        trash.get_by_role('button',name='Restore note').click()
        expect(trash).to_contain_text('Note restored to your active notes.')
        page.get_by_role('button',name='Import / export',exact=True).click()
        with page.expect_download() as downloaded:page.get_by_role('button',name='Резервная копия JSON').click()
        backup=json.loads(downloaded.value.path().read_text());assert any(n['title']=='UI fixture project' for n in backup['notes'])
        page.locator('input[type=file]').set_input_files({'name':'test-note.md','mimeType':'text/markdown','buffer':b'# Imported fixture\n\nSynthetic content'})
        expect(page.get_by_text('Новых копий: 1')).to_be_visible()
        page.get_by_role('checkbox').check()
        page.get_by_role('button',name='Импортировать',exact=True).click()
        expect(page.get_by_text('Import completed.',exact=False)).to_be_visible()
        page.get_by_role('button',name='Notes',exact=True).click()
        title.fill('ALICE_LOCAL_ONLY');content.fill('Alice local draft')
        page.get_by_role('button',name='Logout',exact=True).click()
        expect(title).to_have_value('Guest only draft')
        login('bob@example.test')
        expect(title).to_have_value('');expect(content).to_have_value('')
        title.fill('BOB_LOCAL_ONLY');content.fill('Bob local draft')
        page.get_by_role('button',name='Logout',exact=True).click()
        login('alice@example.test')
        expect(title).to_have_value('ALICE_LOCAL_ONLY');expect(content).to_have_value('Alice local draft')
        page.reload();expect(title).to_have_value('ALICE_LOCAL_ONLY',timeout=12000)
        layout(page)
        assert not errors,errors
        print('Browser mobile 390: global search, graph, templates, history/trash, import/export, guest + two accounts OK',flush=True)
        for width in (320,1440):
            page.set_viewport_size({'width':width,'height':900})
            layout(page)
            page.get_by_role('button',name='Knowledge graph',exact=True).click()
            expect(page.get_by_label('Interactive note graph.',exact=False)).to_be_visible()
            layout(page)
            if width==1440 and os.environ.get('KNOWLEDGE_SCREENSHOT_DIR'):
                dest=Path(os.environ['KNOWLEDGE_SCREENSHOT_DIR']);dest.mkdir(parents=True,exist_ok=True)
                page.screenshot(path=str(dest/'knowledge-graph.png'))
            page.get_by_role('button',name='Notes',exact=True).click()
        if os.environ.get('KNOWLEDGE_SCREENSHOT_DIR'):
            page.evaluate('window.scrollTo(0,0)')
            page.screenshot(path=str(dest/'knowledge-workspace.png'))
        page.close();browser.close()
        print('Browser responsive 320/1440 OK',flush=True)

if __name__=='__main__':
    with tempfile.TemporaryDirectory(prefix='knowledge-smoke-') as tmp:
        backend_port,frontend_port=port(),port()
        backend=f'http://127.0.0.1:{backend_port}';front=f'http://127.0.0.1:{frontend_port}'
        env={**os.environ,'DATABASE_URL':f'file:{tmp}/test.db','PORT':str(backend_port),'JWT_SECRET':'synthetic-only-test-key-not-production','VITE_API_URL':backend+'/api'}
        subprocess.run([str(ROOT/'node_modules/.bin/prisma'),'db','push','--schema',str(ROOT/'backend/prisma/schema.prisma'),'--skip-generate'],env=env,check=True)
        logs=[]
        with contextlib.ExitStack() as stack:
            for name,args,cwd in [('api',['node','--import','tsx','src/main.ts'],ROOT/'backend'),('frontend',['node',str(ROOT/'node_modules/vite/bin/vite.js'),'--host','127.0.0.1','--port',str(frontend_port),'--strictPort'],ROOT/'frontend')]:
                log=stack.enter_context(open(Path(tmp)/(name+'.log'),'w+'))
                process=subprocess.Popen(args,cwd=cwd,env=env,stdout=log,stderr=subprocess.STDOUT)
                logs.append((process,log))
            try:
                wait(backend+'/health');wait(front)
                A,B,password,target=run(backend)
                browser_tests(front,backend,password,target,os.environ.get('CHROMIUM_PATH'))
            finally:
                for process,log in logs:
                    process.terminate()
                    try:process.wait(timeout=5)
                    except subprocess.TimeoutExpired:process.kill();process.wait()
                    if process.returncode not in (0,-15):log.seek(0); print(log.read()[-1500:])
