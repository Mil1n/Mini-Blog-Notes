import { useEffect, useState } from 'react';
import { createBrowserRouter, Link, Outlet } from 'react-router-dom';
import { useAuthStore } from '../store/authStore';
import { api, authToken } from '../../shared/api/client';
import { NotesPage } from '../../modules/notes/NotesPage';
import { AuthPage } from '../../modules/auth/AuthPage';
import { ProfilePage } from '../../modules/users/ProfilePage';

const RootLayout = () => {
  const { user, setUser } = useAuthStore();
  const [checking,setChecking]=useState(Boolean(authToken.get()));
  const [verifyError,setVerifyError]=useState('');
  const [attempt,setAttempt]=useState(0);
  useEffect(()=>{
    // Only the server-verified identity can unlock an account-scoped draft.
    const token=authToken.get();
    if(!token){setChecking(false);return;}
    let current=true;
    setChecking(true);setVerifyError('');
    api.me().then(({user})=>{
      if(current&&token===authToken.get()) {setUser(user);setChecking(false);}
    }).catch(error=>{
      if(!current)return;
      if(authToken.get()){setVerifyError(error instanceof Error?error.message:'Could not verify session');}
      setChecking(false);
    });
    return()=>{current=false;};
  },[attempt,setUser]);
  const logout=()=>{authToken.clear();setChecking(false);setVerifyError('');};
  useEffect(()=>{
    // A login/logout initiated in another tab invalidates this tab immediately.
    const check=(event:StorageEvent)=>{
      if(event.key!=='mini-blog-token')return;
      if(authToken.get())setChecking(true);
      setUser(null);
      if(authToken.get())setAttempt(n=>n+1);else{setChecking(false);setVerifyError('');}
    };
    addEventListener('storage',check);return()=>removeEventListener('storage',check);
  },[setUser]);

  return (
    <main className="kh-shell mx-auto max-w-[1500px] px-3 py-4 sm:px-5 lg:px-7">
      <header className="kh-topbar mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 shadow-sm">
        <Link className="flex items-center gap-3 font-bold" to="/">
          <span className="kh-brand-icon" aria-hidden="true">K</span><span>MIL1N <span className="text-sm font-normal text-slate-500">Knowledge Hub</span></span>
        </Link>
        <nav className="flex flex-wrap items-center gap-3 text-sm" aria-label="Account navigation">
          <Link to="/">Workspace</Link>
          {!checking && !verifyError && (user ? <Link to={`/users/${user.username}`}>@{user.username}</Link> : <Link to="/auth">Log in</Link>)}
          {(user||verifyError) && <button className="kh-small" onClick={logout}>Logout</button>}
        </nav>
      </header>
      {checking ? <p className="kh-panel p-5" role="status">Verifying your session…</p> : verifyError ? <section className="kh-panel p-5 space-y-3"><h1 className="text-xl font-semibold">Could not verify session</h1><p role="alert">{verifyError}. Your account drafts remain protected.</p><div className="flex gap-2"><button className="kh-primary" onClick={()=>setAttempt(n=>n+1)}>Retry</button><button className="kh-small" onClick={logout}>Use guest workspace</button></div></section> : <Outlet key={user?.id||'guest'} />}
    </main>
  );
};
export const appRouter = createBrowserRouter([{path:'/',element:<RootLayout/>,children:[
  {index:true,element:<NotesPage/>},{path:'/auth',element:<AuthPage/>},{path:'/users/:username',element:<ProfilePage/>}
]}]);
