import { AlertCircle, ArrowLeft, ArrowRight, Bookmark, Compass, House, LoaderCircle, MapPin, Search, Store as StoreIcon, UserRound } from 'lucide-react';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, Navigate, Outlet, useLocation } from 'react-router-dom';
import type { Coordinates } from '../../shared/contracts.js';
import { api, ApiError, message, type Account, type Pagination } from './api.js';

type AppContext = {
  account: Account|null; ready: boolean; authError: string; setAccount: (value: Account|null) => void; restore: () => void;
  mode?: 'demo'|'live'; mapKey?: string; emailAvailable?: boolean; device?: Coordinates; setDevice: (value: Coordinates) => void;
  saved: Set<string>; toggleSaved: (id: string, search?: string) => Promise<void>;
};
const App = createContext<AppContext>(null!);
export const useApp = () => useContext(App);
export function AppProvider({ children }: { children: ReactNode }) {
  const [account,setAccount] = useState<Account|null>(null);
  const [ready,setReady] = useState(false);
  const [authError,setAuthError] = useState('');
  const [attempt,setAttempt] = useState(0);
  const [mode,setMode] = useState<'demo'|'live'>();
  const [mapKey,setMapKey] = useState<string>();
  const [emailAvailable,setEmailAvailable] = useState<boolean>();
  const [device,setDevice] = useState<Coordinates>();
  const [saved,setSaved] = useState(new Set<string>());
  useEffect(() => {
    const controller = new AbortController();
    api<Account>('/auth/me','GET',undefined,controller.signal).then(setAccount).catch(error => {
      if (!controller.signal.aborted && !(error instanceof ApiError && error.status === 401)) setAuthError(message(error));
    }).finally(() => { if (!controller.signal.aborted) setReady(true); });
    api<{ mode: 'demo'|'live'; mapKey?: string; emailAvailable?: boolean }>('/config','GET',undefined,controller.signal).then(value => {setMode(value.mode);setMapKey(value.mapKey);setEmailAvailable(value.emailAvailable);}).catch(() => undefined);
    return () => controller.abort();
  },[attempt]);
  useEffect(() => {
    const controller = new AbortController();
    if (account && !account.mustChangePassword) {
      api<{ items: string[] }>('/me/favourite-ids','GET',undefined,controller.signal)
        .then(value => setSaved(new Set(value.items))).catch(() => undefined);
    } else setSaved(new Set());
    document.documentElement.dataset.theme = account?.preferences.theme ?? 'light';
    return () => controller.abort();
  },[account]);
  async function toggleSaved(id: string,searchId?: string) {
    if (saved.has(id)) await api('/me/favourites/'+id,'DELETE');
    else await api('/me/favourites','POST',{ storeId: id, searchId });
    setSaved(current => {
      const updated = new Set(current);
      if (updated.has(id)) updated.delete(id); else updated.add(id);
      return updated;
    });
  }
  function restore() { setAuthError(''); setReady(false); setAttempt(value => value+1); }
  return <App.Provider value={{ account,ready,authError,setAccount,restore,mode,mapKey,emailAvailable,device,setDevice,saved,toggleSaved }}>{children}</App.Provider>;
}
export function Logo() {
  return <Link className="logo" to="/" aria-label="where2buy home"><span className="logo-mark"><MapPin size={21} strokeWidth={2.6}/></span><span>where<span className="logo-accent">2</span>buy<span className="logo-dot">.</span></span></Link>;
}
export function ShopperLayout() {
  const { account,mode } = useApp();
  return <>
    <a href="#main" className="skip">Skip to content</a>
    <header className="topbar"><div className="shell topbar-inner">
      <Logo/>
      <nav aria-label="Main" className="nav"><NavLink to="/" end>Discover</NavLink><NavLink to="/search">Search</NavLink><NavLink to="/saved">Saved</NavLink></nav>
      <div className="top-actions">{account ? <Link to="/profile" className="btn secondary"><UserRound size={17}/> My profile</Link> :
        <><Link to="/login" className="sign-in">Sign in</Link><Link to="/signup" className="btn primary compact">Get started <ArrowRight size={15}/></Link></>}</div>
    </div></header>
    <main id="main"><Outlet/></main>
    <footer><div className="shell footer-inner"><Logo/><span>Find it nearby. Shop smarter.</span><div><Link to="/privacy">Privacy</Link><Link to="/terms">Terms</Link>{mode==='demo' && <span className="footer-demo">Demo mode</span>}</div></div></footer>
    <nav className="tabbar" aria-label="Mobile"><NavLink to="/" end><House/>Home</NavLink><NavLink to="/search"><Search/>Search</NavLink><NavLink to="/saved"><Bookmark/>Saved</NavLink><NavLink to={account ? '/profile' : '/login'}><UserRound/>Profile</NavLink></nav>
  </>;
}
export function Load({ text = 'Loading…' }: { text?: string }) {
  return <div className="state" role="status"><LoaderCircle className="spin" size={22}/>{text}</div>;
}
export function ErrorNote({ text, retry }: { text: string; retry?: () => void }) {
  return text ? <div className="notice error" role="alert"><AlertCircle size={19}/><span>{text}</span>{retry && <button className="btn secondary compact" type="button" onClick={retry}>Retry</button>}</div> : null;
}
export function Empty({ title, description, action }: { title: string; description: string; action?: ReactNode }) {
  return <section className="empty"><span className="empty-icon"><Compass size={26}/></span><h2>{title}</h2><p>{description}</p>{action}</section>;
}
export function Protected({ admin = false }: { admin?: boolean }) {
  const app = useApp();
  const location = useLocation();
  if (!app.ready) return <Load/>;
  if (app.authError) return <div className="shell section"><ErrorNote text={app.authError} retry={app.restore}/></div>;
  if (!app.account) return <Navigate to="/login" replace state={{ from: location.pathname+location.search }}/>;
  if (app.account.mustChangePassword) return <Navigate to="/change-password" replace/>;
  if (admin && app.account.role !== 'admin') return <div className="shell section"><Empty title="Access denied" description="Your account does not have access to this workspace." action={<Link className="btn primary" to="/">Back to discover</Link>}/></div>;
  return <Outlet/>;
}
export function Pager({ pagination, onChange }: { pagination: Pagination; onChange: (value: number) => void }) {
  const pages = Math.max(1, Math.ceil(pagination.total/pagination.pageSize));
  if (pages < 2) return null;
  return <div className="pager" aria-label="Pagination"><button className="btn secondary compact" disabled={pagination.page<=1} onClick={()=>onChange(pagination.page-1)}><ArrowLeft size={16}/> Previous</button><span>Page {pagination.page} of {pages}</span><button className="btn secondary compact" disabled={pagination.page>=pages} onClick={()=>onChange(pagination.page+1)}>Next <ArrowRight size={16}/></button></div>;
}
export function SaveButton({ id, searchId }: { id: string; searchId?: string }) {
  const { account,saved,toggleSaved } = useApp();
  const route = useLocation();
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const selected = saved.has(id);
  if (!account) return <Link aria-label="Sign in to save store" className="icon-btn" to="/login" state={{ from: route.pathname+route.search }}><Bookmark size={18}/></Link>;
  return <><button className={'icon-btn'+(selected?' selected':'')} title={selected?'Remove saved store':'Save store'} type="button" aria-label={selected?'Remove saved store':'Save store'} aria-pressed={selected} disabled={busy}
    onClick={async ()=>{setBusy(true);setError('');try { await toggleSaved(id,searchId); } catch (reason) { setError(message(reason)); } finally { setBusy(false); }}}>
    <Bookmark size={18} fill={selected?'currentColor':'none'}/></button>{error && <span className="save-error" role="alert">{error}</span>}</>;
}
export function StoreMark({ category }: { category: string }) {
  return <span className="store-mark"><StoreIcon size={25}/><span className="sr-only">{category}</span></span>;
}
export function Offline() {
  const [online,setOnline]= useState(navigator.onLine);
  useEffect(()=>{
    const sync=()=>setOnline(navigator.onLine);
    window.addEventListener('online',sync);
    window.addEventListener('offline',sync);
    return ()=>{window.removeEventListener('online',sync);window.removeEventListener('offline',sync);};
  },[]);
  return online ? null : <div className="offline" role="status">You’re offline. Reconnect to search or update your account.</div>;
}
