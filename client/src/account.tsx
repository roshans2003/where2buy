import { ArrowRight, Award, Bookmark, Clock3, Eye, EyeOff, LockKeyhole, Mail, MapPin, Settings, Trophy, UserRound } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { signup, type Store } from '../../shared/contracts.js';
import { api, ApiError, message, useData, type Account, type List } from './api.js';
import { Empty, ErrorNote, Load, Pager, SaveButton, StoreMark, useApp } from './ui.js';
import { formatDate } from './search.js';

function Secret({ name, title, minLength = 1, autoComplete = 'current-password' }: { name: string; title: string; minLength?: number; autoComplete?: string }) {
  const [visible,setVisible] = useState(false);
  return <div className="field"><label htmlFor={'secret-'+name}>{title}</label><span className="secret">
    <input id={'secret-'+name} name={name} required minLength={minLength} maxLength={128} type={visible?'text':'password'} autoComplete={autoComplete}/>
    <button type="button" className="icon-btn" aria-label={visible?'Hide '+title.toLowerCase():'Show '+title.toLowerCase()} onClick={()=>setVisible(value=>!value)}>{visible?<EyeOff size={18}/>:<Eye size={18}/>}</button></span></div>;
}
const prior = (value: unknown) => typeof value === 'string' && /^\/(?:search|stores\/[a-f\d]{24}|saved|history|profile)(?:\?|$)/.test(value) ? value : '/';
type FormKind = 'login'|'signup'|'forgot-password'|'reset-password'|'verify-email'|'change-password';
const copy: Record<FormKind,{ title: string; description: string; action: string }> = {
  login: { title:'Welcome back',description:'Sign in to pick up where you left off.',action:'Sign in' },
  signup: { title:'Create your account',description:'Save stores, revisit searches and contribute local tips.',action:'Create account' },
  'forgot-password': { title:'Reset your password',description:'Enter the email address used for your account.',action:'Send recovery link' },
  'reset-password': { title:'Choose a new password',description:'Use at least 12 characters for your new password.',action:'Reset password' },
  'verify-email': { title:'Verify your email',description:'Confirm your email to submit store reviews and reports.',action:'Verify email' },
  'change-password': { title:'Update your password',description:'Choose a new password, then sign in again.',action:'Update password' }
};
export function AuthPage({ kind }: { kind: FormKind }) {
  const app = useApp();
  const route = useLocation();
  const navigate = useNavigate();
  const [error,setError] = useState('');
  const [status,setStatus] = useState('');
  const [busy,setBusy] = useState(false);
  const [mfa,setMfa] = useState(false);
  const [done,setDone] = useState(false);
  const info = copy[kind];
  const token = new URLSearchParams(route.hash.slice(1)).get('token')??'';
  const isLogin = kind==='login';
  const isSignup = kind==='signup';
  const isRecovery = kind==='forgot-password';
  const recoveryUnavailable = isRecovery && app.emailAvailable === false;
  const isChange = kind==='change-password';
  const isReset = kind==='reset-password';
  const isVerify = kind==='verify-email';
  const hasEmail = isLogin || isSignup || isRecovery;
  if (app.ready && app.account && (isLogin || isSignup)) return <Navigate to={app.account.mustChangePassword?'/change-password':app.account.role==='admin'?'/admin':prior(route.state?.from)} replace/>;
  if (app.ready && !app.account && isChange) return <Navigate to="/login" replace/>;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    setError('');setStatus('');setBusy(true);
    try {
      if (isSignup) {
        const validated = signup.safeParse({ ...fields,email:String(fields.email??'').toLowerCase().trim() });
        if (!validated.success) throw new Error(validated.error.issues[0].message);
      }
      if (isLogin || isSignup) {
        const user = await api<Account>('/auth/'+kind,'POST',fields);
        app.setAccount(user);
        navigate(user.mustChangePassword?'/change-password':user.role==='admin'?'/admin':prior(route.state?.from),{ replace:true });
      } else if (isRecovery) {
        const result = await api<{ message:string }>('/auth/'+kind,'POST',fields);
        setStatus(result.message);setDone(true);
      } else {
        const payload = isVerify ? { token } : isReset ? { token,password:fields.password } : fields;
        await api('/auth/'+kind,'POST',payload);
        if (isVerify) {setStatus('Your email is verified.');app.restore();setDone(true);navigate('/verify-email',{ replace:true });}
        else {app.setAccount(null);navigate('/login',{ replace:true,state:{ message:'Password updated. Sign in with your new password.' } });}
      }
    } catch (reason) {
      if (reason instanceof ApiError && reason.code==='MFA_REQUIRED') setMfa(true);
      setError(message(reason));
    } finally {setBusy(false);}
  }
  return <section className="shell auth-shell"><div className="auth-card panel">
    <span className="benefit-icon lavender">{isVerify||isRecovery?<Mail/>:<LockKeyhole/>}</span>
    <h1>{info.title}</h1><p>{recoveryUnavailable ? 'Password recovery by email is currently unavailable.' : info.description}</p>
    {route.state?.message&&<div className="notice" role="status">{route.state.message}</div>}
    <ErrorNote text={error}/>
    {status && <div className="notice" role="status">{status}</div>}
    {(isVerify || isReset) && !token && !done && <ErrorNote text="Open the link from your email to continue."/>}
    {!done && !recoveryUnavailable && (!(isVerify || isReset) || token) && <form className="stack" onSubmit={submit}>
      {isSignup && <label className="field">Name<input name="name" autoComplete="name" minLength={2} maxLength={80} required/></label>}
      {hasEmail && <label className="field">Email address<input name="email" type="email" autoComplete="email" required maxLength={254}/></label>}
      {isChange && <Secret name="current" title="Current password"/>}
      {(isLogin || isSignup || isReset || isChange) && <Secret name="password" title={isReset||isChange?'New password':'Password'} minLength={isLogin?1:12} autoComplete={isLogin?'current-password':'new-password'}/>}
      {isSignup && <Secret name="confirm" title="Confirm password" minLength={12} autoComplete="new-password"/>}
      {isLogin && mfa && <label className="field">Authenticator code<input name="otp" inputMode="numeric" pattern="[0-9]{6}" autoComplete="one-time-code" required/></label>}
      {isLogin&&app.emailAvailable!==false&&<Link className="form-link" to="/forgot-password">Forgot password?</Link>}
      <button type="submit" className="btn primary" disabled={busy}>{busy?'Please wait…':info.action} <ArrowRight size={17}/></button>
    </form>}
    <p className="auth-foot">{isLogin ? <>New to where2buy? <Link to="/signup" state={route.state}>Create an account</Link></> :
      isSignup ? <>Already have an account? <Link to="/login" state={route.state}>Sign in</Link></> :
      <Link to={app.account?'/profile':'/login'}>{app.account?'Back to profile':'Back to sign in'}</Link>}</p>
  </div></section>;
}

type Progress = { xp:number; level:{name:string;xp:number}; next?:{name:string;xp:number}; badges:string[] };
type Entry = { _id:string; product?:string; locationId?:string; radius:number; area:string; count:number; createdAt:string };
type Contribution = { _id:string; storeId:string; status:string; text:string; reason?:string; rating?:number; issue?:string };
export function Profile() {
  const { account,setAccount,emailAvailable } = useApp();
  const navigate = useNavigate();
  const progress = useData<Progress>('/me/gamification');
  const [page,setPage] = useState(1);
  const contributions = useData<{reviews:Contribution[];reports:Contribution[];pagination:List<Contribution>['pagination']}>('/me/contributions?page='+page);
  const [note,setNote] = useState('');
  const [error,setError] = useState('');
  const [deleting,setDeleting] = useState(false);
  const [busy,setBusy] = useState(false);
  const current = account!;
  const p = current.preferences;
  async function action(work:()=>Promise<void>) {
    setNote('');setError('');setBusy(true);
    try { await work(); } catch (reason) { setError(message(reason)); } finally {setBusy(false);}
  }
  function update(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    void action(async ()=>{
      const user = await api<Account>('/me/profile','PATCH',{
        name:data.get('name'),preferences:{ city:data.get('city'),units:data.get('units'),currency:data.get('currency'),theme:data.get('theme'),notifications:data.has('notifications'),timeZone:data.get('timeZone') }
      });
      setAccount(user);setNote('Preferences saved.');progress.refresh();
    });
  }
  const value = progress.data;
  return <section className="shell section profile">
    <div className="page-heading"><div><p className="eyebrow"><UserRound size={16}/> YOUR ACCOUNT</p><h1>Hi, {current.name.split(' ')[0]}</h1><p>{current.email}</p></div><button type="button" className="btn secondary" disabled={busy} onClick={()=>void action(async()=>{await api('/auth/logout','POST');setAccount(null);navigate('/');})}>Sign out</button></div>
    <ErrorNote text={error}/>{note&&<div className="notice" role="status">{note}</div>}
    {!current.verified && <div className="notice"><Mail size={20}/><span>{emailAvailable===false?'Email verification is currently unavailable. Reviews and reports require a verified email.':'Verify your email before submitting reviews or reports.'}</span>
      {emailAvailable!==false&&<button className="btn secondary compact" disabled={busy} onClick={()=>void action(async()=>{await api('/auth/resend-verification','POST');setNote('Verification email requested.');})}>Resend email</button>}</div>}
    <div className="account-links"><Link to="/saved"><Bookmark size={18}/> Saved stores <ArrowRight size={16}/></Link><Link to="/history"><Clock3 size={18}/> Search history <ArrowRight size={16}/></Link></div>
    <div className="profile-grid">
      <article className="panel profile-panel"><span className="benefit-icon peach"><Trophy/></span><h2>Shopping progress</h2>
        <ErrorNote text={progress.error} retry={progress.refresh}/>{progress.loading&&<Load/>}
        {value&&<><p><strong>{value.level.name}</strong> · {value.xp} XP</p>
          {value.next && <><progress value={value.xp-value.level.xp} max={value.next.xp-value.level.xp}/><p>{value.next.xp-value.xp} XP to {value.next.name}</p></>}
          <h3>Achievements</h3>{value.badges.length?<div className="pills">{value.badges.map(badge=><span key={badge} className="pill both"><Award size={15}/>{badge}</span>)}</div>:<p>Make a successful search to earn First Find.</p>}</>}
      </article>
      <article className="panel profile-panel"><span className="benefit-icon lavender"><Settings/></span><h2>Preferences</h2>
        <form className="stack" onSubmit={update}>
          <label className="field">Display name<input name="name" defaultValue={current.name} minLength={2} maxLength={80} required/></label>
          <label className="field">Preferred city<input name="city" defaultValue={p.city} maxLength={100}/></label>
          <div className="field-grid"><label className="field">Distance units<select name="units" defaultValue={p.units}><option value="km">Kilometres</option><option value="mi">Miles</option></select></label>
          <label className="field">Preferred currency<select name="currency" defaultValue={p.currency}>{['INR','USD','EUR','GBP','AUD','CAD','JPY'].map(value=><option key={value}>{value}</option>)}</select></label></div>
          <div className="field-grid"><label className="field">Theme<select name="theme" defaultValue={p.theme}><option value="light">Light</option><option value="dark">Dark</option></select></label>
          <label className="field">Time zone<input name="timeZone" defaultValue={p.timeZone} required maxLength={80}/></label></div>
          <label className="check"><input name="notifications" type="checkbox" defaultChecked={p.notifications}/> Optional notifications</label>
          <button className="btn primary" disabled={busy}>Save preferences</button>
        </form>
      </article>
    </div>
    <article className="panel profile-panel"><h2>Your contributions</h2><ErrorNote text={contributions.error} retry={contributions.refresh}/>
      {contributions.loading&&<Load/>}
      {contributions.data&&(!contributions.data.reviews.length&&!contributions.data.reports.length?<p>Your reviews and listing reports will appear here.</p>:
        <div className="stack">{[...contributions.data.reviews,...contributions.data.reports].map(item=><div className="simple-row" key={item._id}><div><Link to={'/stores/'+item.storeId}>{item.rating?'Store review':'Listing report'}</Link><p>{item.text}</p>{item.reason&&<small>{item.reason}</small>}</div><span className="pill neut">{item.status}</span></div>)}<Pager pagination={contributions.data.pagination} onChange={setPage}/></div>)}
    </article>
    <article className="panel profile-panel"><h2>Security and data</h2><div className="toolbar">
      <Link className="btn secondary" to="/change-password">Change password</Link><a className="btn secondary" href="/api/v1/me/export" download>Export my data</a>
      <button className="btn danger" onClick={()=>setDeleting(value=>!value)}>{deleting?'Cancel deletion':'Delete my account'}</button>
      </div>{deleting&&<form className="stack delete-form" onSubmit={event=>{
        event.preventDefault();
        const password=new FormData(event.currentTarget).get('password');
        void action(async()=>{await api('/me/account','DELETE',{password});setAccount(null);navigate('/');});
      }}><p>Your account, history, saved stores and contributions will be permanently removed.</p><Secret name="password" title="Confirm with your password"/><button className="btn danger" disabled={busy}>Permanently delete account</button></form>}
    </article>
  </section>;
}
export function Saved() {
  const [page,setPage] = useState(1);
  const { saved } = useApp();
  const list = useData<List<Store>>('/me/favourites?page='+page);
  const refresh = list.refresh;
  useEffect(()=>{refresh();},[saved,refresh]);
  return <section className="shell section"><div className="page-heading"><div><p className="eyebrow"><Bookmark size={15}/> YOUR SHORTLIST</p><h1>Saved stores</h1><p>Keep track of places you’d like to visit.</p></div></div>
    <ErrorNote text={list.error} retry={list.refresh}/>{list.loading&&<Load/>}
    {list.data&&(!list.data.items.length?<Empty title="Your shortlist is empty" description="Save a store from search results to find it here later." action={<Link className="btn primary" to="/search">Find stores <ArrowRight size={17}/></Link>}/>:
      <div className="stack">{list.data.items.map(item=><article className="simple-row panel" key={item.id}><StoreMark category={item.category}/><div className="grow"><h2><Link to={'/stores/'+item.id}>{item.name}</Link></h2><p><MapPin size={15}/>{item.address}</p>{item.mode==='demo'&&<small>Demo store</small>}</div><SaveButton id={item.id}/></article>)}
        <Pager pagination={list.data.pagination} onChange={setPage}/></div>)}
  </section>;
}
export function History() {
  const [page,setPage]=useState(1);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [confirm,setConfirm]=useState(false);
  const list=useData<List<Entry>>('/me/history?page='+page);
  async function remove(id?:string) {
    setBusy(true);setError('');
    try { await api('/me/history'+(id?'/'+id:''),'DELETE');setConfirm(false);setPage(1);list.refresh(); }
    catch (reason) { setError(message(reason)); } finally {setBusy(false);}
  }
  return <section className="shell section"><div className="page-heading"><div><p className="eyebrow"><Clock3 size={15}/> PREVIOUS SEARCHES</p><h1>Search history</h1><p>Pick up a search where you left off.</p></div>
    {Boolean(list.data?.pagination.total)&&<button className="btn secondary" onClick={()=>setConfirm(value=>!value)}>Clear history</button>}</div>
    {confirm&&<div className="notice"><span>Remove all searches from your history?</span><button className="btn danger compact" disabled={busy} onClick={()=>void remove()}>Clear all</button><button className="btn secondary compact" onClick={()=>setConfirm(false)}>Cancel</button></div>}
    <ErrorNote text={error||list.error} retry={list.error?list.refresh:undefined}/>{list.loading&&<Load/>}
    {list.data && (!list.data.items.length?<Empty title="No searches yet" description="Search for a product to start your history." action={<Link className="btn primary" to="/search">Find stores</Link>}/>:
      <div className="stack">{list.data.items.map(item=><article key={item._id} className="simple-row panel"><div className="grow"><h2>{item.product}</h2><p>{item.area} · {item.radius} km · {item.count} stores · {formatDate(item.createdAt)}</p></div>
      <Link className="btn secondary compact" to={'/search?'+new URLSearchParams({ q:item.product??'',near:item.locationId?item.area:'',radius:String(item.radius),...(item.locationId&&{place:item.locationId}) })}>Repeat</Link>
      <button className="btn danger compact" disabled={busy} onClick={()=>void remove(item._id)}>Delete</button></article>)}<Pager pagination={list.data.pagination} onChange={setPage}/></div>)}
  </section>;
}
