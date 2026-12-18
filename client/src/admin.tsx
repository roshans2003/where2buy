import { Activity, BarChart3, ClipboardCheck, Flag, LayoutDashboard, LogOut, Search, Users } from 'lucide-react';
import { useState,type FormEvent,type ReactNode } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { api, message, useData,type List } from './api.js';
import { formatDate } from './search.js';
import { Empty, ErrorNote, Load, Logo, Pager,useApp } from './ui.js';

const links = [
  {path:'/admin',text:'Overview',icon:LayoutDashboard},{path:'/admin/users',text:'Users',icon:Users},
  {path:'/admin/reviews',text:'Reviews',icon:ClipboardCheck},{path:'/admin/reports',text:'Reports',icon:Flag},
  {path:'/admin/searches',text:'Search analytics',icon:BarChart3},{path:'/admin/system',text:'System and audit',icon:Activity}
];
export function AdminLayout() {
  const app=useApp();
  const navigate=useNavigate();
  const [error,setError]=useState('');
  return <main className="shell admin-layout">
    <aside className="admin-nav panel"><Logo/><p>Administration</p><nav aria-label="Administration">{links.map(({path,text,icon:Icon})=><NavLink key={path} to={path} end><Icon size={17}/>{text}</NavLink>)}</nav>
      <button className="btn secondary" onClick={async()=>{try {await api('/auth/logout','POST');app.setAccount(null);navigate('/login');}catch(reason){setError(message(reason));}}}><LogOut size={17}/> Sign out</button><ErrorNote text={error}/>
    </aside><div className="admin-content"><Outlet/></div>
  </main>;
}
function Heading({title,children}:{title:string;children:ReactNode}) {
  return <div className="page-heading"><div><h1>{title}</h1><p>{children}</p></div></div>;
}
export function AdminOverview() {
  const values=useData<Record<string,number>>('/admin/overview');
  const data=values.data;
  const labels={ users:'Shoppers',active:'Active shoppers',newUsers:'New registrations',searches:'Completed searches',failedSearches:'Failed searches',
    hits:'Searches with results',noResults:'Searches without results',saved:'Saved stores',reviews:'Pending reviews',reports:'Pending reports',providerFailures:'Provider failures' };
  return <><Heading title="Overview">Activity for the past {data?.windowDays??7} days. Shopper and saved-store totals are all-time.</Heading><ErrorNote text={values.error} retry={values.refresh}/>{values.loading&&<Load/>}
    {data&&<><div className="admin-metrics">{Object.entries(labels).map(([key,title])=><section className="panel" key={key}><span>{title}</span><strong>{data[key]}</strong></section>)}</div>
    <div className="notice"><BarChart3 size={20}/>{data.searches?Math.round(data.hits*100/data.searches)+'% of completed searches returned stores.':'No completed searches in this window.'}</div></>}</>;
}
type AdminUser={ _id:string;name:string;email:string;status:'active'|'suspended';createdAt:string;lastActiveAt:string;xp:number };
export function AdminUsers() {
  const [page,setPage]=useState(1);
  const [query,setQuery]=useState('');
  const [status,setStatus]=useState('');
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [selected,setSelected]=useState<AdminUser>();
  const [action,setAction]=useState<'email'|'status'>('status');
  const [revealed,setRevealed]=useState<Record<string,string>>({});
  const items=useData<List<AdminUser>>('/admin/users?'+new URLSearchParams({ page:String(page),...(query&&{q:query}),...(status&&{status}) }));
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    const reason=new FormData(event.currentTarget).get('reason');
    setBusy(true);setError('');
    try {
      if(action==='email'){
        const found=await api<{email:string}>('/admin/users/'+selected._id+'/reveal-email','POST',{reason});
        setRevealed(value=>({...value,[selected._id]:found.email}));
      } else await api('/admin/users/'+selected._id+'/status','PATCH',{ status:selected.status==='active'?'suspended':'active',reason });
      setSelected(undefined);items.refresh();
    } catch (problem){setError(message(problem));}finally{setBusy(false);}
  }
  return <><Heading title="Users">Find accounts, monitor activity and manage access.</Heading>
    <form className="toolbar admin-filters" onSubmit={event=>{event.preventDefault();setPage(1);setQuery(String(new FormData(event.currentTarget).get('query')??''));}}>
      <label className="field">Name or email<input name="query" maxLength={80}/></label><button className="btn secondary"><Search size={16}/> Search</button>
      <label className="field">Status<select value={status} onChange={event=>{setStatus(event.target.value);setPage(1);}}><option value="">All accounts</option><option value="active">Active</option><option value="suspended">Suspended</option></select></label>
    </form>
    <ErrorNote text={error||items.error} retry={items.error?items.refresh:undefined}/>
    {selected&&<form className="panel profile-panel stack" onSubmit={submit}><h2>{action==='email'?'Reveal email':selected.status==='active'?'Suspend account':'Reactivate account'} · {selected.name}</h2>
      <label className="field">Reason<input name="reason" minLength={5} maxLength={500} required/></label>
      <div className="toolbar"><button className="btn primary" disabled={busy}>Confirm</button><button type="button" className="btn secondary" onClick={()=>setSelected(undefined)}>Cancel</button></div></form>}
    {items.loading&&<Load/>}
    {items.data&&(!items.data.items.length?<Empty title="No matching users" description="Try a different search or status."/>:
      <><div className="table-wrap panel"><table><thead><tr>{['Shopper','Email','Joined','Last active','Status','XP','Actions'].map(text=><th key={text} scope="col">{text}</th>)}</tr></thead>
        <tbody>{items.data.items.map(item=><tr key={item._id}><td>{item.name}</td><td>{revealed[item._id]??item.email}</td><td>{formatDate(item.createdAt)}</td><td>{formatDate(item.lastActiveAt)}</td><td><span className="pill neut">{item.status}</span></td><td>{item.xp}</td><td><div className="toolbar"><button className="btn secondary compact" onClick={()=>{setAction('email');setSelected(item);}}>Reveal email</button><button className="btn secondary compact" onClick={()=>{setAction('status');setSelected(item);}}>{item.status==='active'?'Suspend':'Reactivate'}</button></div></td></tr>)}</tbody>
      </table></div><Pager pagination={items.data.pagination} onChange={setPage}/></>)}
  </>;
}
type Moderation={_id:string;storeId:string;text:string;status:string;rating?:number;issue?:string;createdAt:string;reason?:string;evidenceUrl?:string};
export function ModerationQueue({ kind }: { kind:'reviews'|'reports' }) {
  const [page,setPage]=useState(1);
  const [status,setStatus]=useState('pending');
  const [error,setError]=useState('');
  const [pending,setPending]=useState<string>();
  const records=useData<List<Moderation>>('/admin/'+kind+'?'+new URLSearchParams({page:String(page),...(status&&{status})}));
  async function decide(event:FormEvent<HTMLFormElement>,id:string) {
    event.preventDefault();
    const values=Object.fromEntries(new FormData(event.currentTarget));
    setError('');setPending(id);
    try { await api('/admin/'+kind+'/'+id,'PATCH',values);records.refresh(); }
    catch(reason){setError(message(reason));}finally{setPending(undefined);}
  }
  return <><Heading title={kind==='reviews'?'Review moderation':'Store reports'}>{kind==='reviews'?'Review and moderate shopper feedback.':'Investigate and resolve listing corrections.'}</Heading>
    <div className="toolbar admin-filters"><label className="field">Queue status<select value={status} onChange={event=>{setStatus(event.target.value);setPage(1);}}>
      <option value="">Any status</option>{['pending','approved','rejected','hidden','correction'].map(value=><option key={value}>{value}</option>)}</select></label></div>
    <ErrorNote text={error||records.error} retry={records.error?records.refresh:undefined}/>{records.loading&&<Load/>}
    {records.data&&(!records.data.items.length?<Empty title="Queue is clear" description="There are no contributions in this view."/>:<div className="stack">{records.data.items.map(item=><article className="panel profile-panel" key={item._id}>
      <div className="toolbar"><strong>{item.rating?item.rating+' / 5':item.issue?.replaceAll('_',' ')}</strong><span className="pill neut">{item.status}</span><span>{formatDate(item.createdAt)}</span></div>
      <p>{item.text}</p><small>Store ID {item.storeId}</small>{item.evidenceUrl&&<p><a href={item.evidenceUrl} target="_blank" rel="noreferrer">Open submitted evidence</a></p>}{item.reason&&<p>Previous decision: {item.reason}</p>}
      <form onSubmit={event=>void decide(event,item._id)} className="moderation-form">
        <label className="field">Decision<select name="status"><option value="approved">{kind==='reports'?'Accept correction':'Approve'}</option><option value="rejected">Reject</option><option value="hidden">Hide</option><option value="correction">Request correction</option></select></label>
        <label className="field">Reason<input name="reason" minLength={5} maxLength={500} required/></label><button className="btn primary" disabled={pending===item._id}>Record decision</button>
      </form>
    </article>)}<Pager pagination={records.data.pagination} onChange={setPage}/></div>)}
  </>;
}
type Metric={ _id:{category:string;mode:string};total:number;noResults:number;failures:number;retail:number;wholesale:number;latencyMs:number };
export function AdminSearches() {
  const list=useData<{items:Metric[];windowDays:number}>('/admin/analytics/searches');
  return <><Heading title="Search analytics">Redacted category totals for the last {list.data?.windowDays??7} days.</Heading>
    <ErrorNote text={list.error} retry={list.refresh}/>{list.loading&&<Load/>}{list.data&&(!list.data.items.length?<Empty title="No search activity" description="Search categories will appear when shoppers start searching."/>:
    <div className="table-wrap panel"><table><thead><tr>{['Category','Mode','Searches','No results','Failures','Retail found','Wholesale found','Avg. latency'].map(value=><th key={value} scope="col">{value}</th>)}</tr></thead>
      <tbody>{list.data.items.map(item=><tr key={item._id.category+item._id.mode}><td>{item._id.category}</td><td>{item._id.mode}</td><td>{item.total}</td><td>{item.noResults}</td><td>{item.failures}</td><td>{item.retail}</td><td>{item.wholesale}</td><td>{Math.round(item.latencyMs)} ms</td></tr>)}</tbody>
    </table></div>)}</>;
}
type Audit={ _id:string;action:string;actor:string;target:string;reason:string;createdAt:string };
type Provider={ _id:string;requests:number;failures:number;limited:number;tokens:number;lastOk:boolean };
export function AdminSystem() {
  const [page,setPage]=useState(1);
  const health=useData<{providers:Provider[];windowDays:number}>('/admin/system');
  const audit=useData<List<Audit>>('/admin/audit?page='+page);
  return <><Heading title="System and audit">Provider outcomes and privileged account activity.</Heading><ErrorNote text={health.error} retry={health.refresh}/>{health.loading&&<Load/>}
    <article className="panel profile-panel"><h2>Provider usage</h2>{health.data&&(health.data.providers.length?health.data.providers.map(item=><div className="simple-row" key={item._id}><strong>{item._id}</strong><span>{item.lastOk?'Last call succeeded':'Last call failed'} · {item.requests} requests · {item.failures} failures · {item.limited} rate limited · {item.tokens} AI tokens</span></div>):<p>No live provider requests in the last {health.data.windowDays} days.</p>)}</article>
    <article className="panel profile-panel audit"><h2>Audit log</h2><ErrorNote text={audit.error} retry={audit.refresh}/>{audit.loading&&<Load/>}
      {audit.data&&(!audit.data.items.length?<p>No audit events.</p>:audit.data.items.map(item=><div className="evidence" key={item._id}><strong>{item.action}</strong><small>{new Date(item.createdAt).toLocaleString('en-IN')}</small><p>{item.reason}</p><small>Actor {item.actor} · Target {item.target}</small></div>))}
      {audit.data&&<Pager pagination={audit.data.pagination} onChange={setPage}/>}
    </article></>;
}
