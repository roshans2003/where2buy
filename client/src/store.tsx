import { ArrowLeft, ExternalLink, Flag, MapPin, Navigation, Phone, ShieldCheck, Star } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { reportTypes,type Result,type Store } from '../../shared/contracts.js';
import { api, message, useData, type List } from './api.js';
import { formatDate, PriceText, ResultLabels } from './search.js';
import { Empty, ErrorNote, Load, Pager, SaveButton, StoreMark, useApp } from './ui.js';

type Review = { _id:string; text:string; rating:number; visitDate?:string; createdAt:string; evidenceUrl?:string };
export function StorePage() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const route = useLocation();
  const { account,emailAvailable } = useApp();
  const data = useData<{store:Store;result?:Result}>('/stores/'+id+'?'+params);
  const [page,setPage] = useState(1);
  const reviews = useData<List<Review>>('/stores/'+id+'/reviews?page='+page);
  const [kind,setKind] = useState<'reviews'|'reports'>();
  const [success,setSuccess] = useState('');
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const stateResult = route.state?.result as Result|undefined;
  const store = data.data?.store ?? stateResult;
  const context = data.data?.result ?? stateResult;
  const result = context && Date.now()-+new Date(context.observedAt) < 86400000 ? context : undefined;
  if (!store && data.loading) return <Load/>;
  if (!store) return <section className="shell section"><ErrorNote text={data.error} retry={data.refresh}/><Empty title="Store details unavailable" description="Run a new search to find nearby businesses." action={<Link to="/search" className="btn primary">Find stores</Link>}/></section>;
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);setSuccess('');setError('');
    try {
      await api('/stores/'+id+'/'+kind,'POST',{ text:fields.text,evidenceUrl:fields.evidenceUrl||undefined,
        ...(kind==='reviews'?{ rating:Number(fields.rating),visitDate:fields.visitDate||undefined }:{ issue:fields.issue }) });
      setKind(undefined);setSuccess('Submitted for moderation.');
    } catch (reason) {setError(message(reason));} finally {setBusy(false);}
  }
  return <section className="shell section store-page">
    <Link className="back" to="/search" onClick={event=>{if(route.key!=='default'&&stateResult){event.preventDefault();window.history.back();}}}><ArrowLeft size={16}/> Search</Link>
    <div className="page-heading detail-heading"><StoreMark category={store.category}/><div className="grow"><h1>{store.name}</h1><p><MapPin size={16}/>{store.address}</p></div><SaveButton id={store.id} searchId={params.get('search')??undefined}/></div>
    {store.mode==='demo'&&<div className="notice">Demo store. Business and catalog details are fictional.</div>}
    {store.mode==='live'&&<p className="subtle">Business data by Google Maps{store.rating!==undefined&&' · '+store.rating+' / 5 from '+(store.ratingCount??0)+' Google Maps ratings'}</p>}
    <div className="toolbar">
      {store.directions&&<a href={store.directions} className="btn primary" target="_blank" rel="noreferrer"><Navigation size={17}/> Get directions</a>}
      {store.phone&&<a href={'tel:'+store.phone} className="btn secondary"><Phone size={16}/> Call store</a>}
      {store.website&&<a href={store.website} className="btn secondary" target="_blank" rel="noreferrer"><ExternalLink size={16}/> Website</a>}
    </div>
    <div className="profile-grid detail-grid">
      <article className="panel profile-panel"><h2>{params.get('product')??'Product information'}</h2>{result?
        <><ResultLabels result={result}/><PriceText result={result}/><p>Branch stock: {result.stock==='in'?'Reported in stock':result.stock==='out'?'Reported out of stock':'Unknown'}
          {result.stockEvidenceId&&' · '+formatDate(result.evidence.find(item=>item.id===result.stockEvidenceId)?.observedAt??result.observedAt)}</p><p>Confirm price and availability with the store before visiting.</p></> :
        <><p>Contact store for price</p><p>Branch stock: Unknown</p></>}
        {store.hours?.length ? <details><summary>Opening hours</summary><ul>{store.hours.map(item=><li key={item}>{item}</li>)}</ul></details>:null}
      </article>
      <article className="panel profile-panel"><h2><ShieldCheck size={20}/> Why this result?</h2><p>{result?.explanation??'Open this store from a product search to see matching evidence.'}</p>
        {result?.evidence.map(item=><div className="evidence" key={item.id}>
          {item.sourceUrl?<a href={item.sourceUrl} target="_blank" rel="noreferrer">{item.title} <ExternalLink size={14}/></a>:<strong>{item.title}</strong>}
          <small>{item.scope==='branch'?'Branch-specific':'Chain-wide'} · {formatDate(item.observedAt)}</small><p>{item.note}</p>
        </div>)}
      </article>
    </div>
    <article className="panel profile-panel"><div className="page-heading"><div><h2>Community reviews</h2><p>Observations from where2buy shoppers.</p></div>
      <div className="toolbar">{account ? <><button className="btn secondary compact" onClick={()=>setKind('reviews')}><Star size={17}/> Write review</button><button className="btn secondary compact" onClick={()=>setKind('reports')}><Flag size={16}/> Report listing</button></> :
      <Link className="btn secondary" to="/login" state={{from:route.pathname+route.search}}>Sign in to contribute</Link>}</div></div>
      {success&&<div className="notice" role="status">{success}</div>}
      {kind&&!account?.verified&&<div className="notice">{emailAvailable===false?'Email verification is currently unavailable.':<>Verify your email to contribute. <Link to="/profile">Manage verification</Link></>}</div>}
      {kind&&account?.verified&&<form className="stack contribution" onSubmit={submit}>
        <h3>{kind==='reviews'?'Write a review':'Report incorrect information'}</h3><ErrorNote text={error}/>
        {kind==='reviews'?<div className="field-grid"><label className="field">Rating<select name="rating" defaultValue="5">{[5,4,3,2,1].map(value=><option value={value} key={value}>{value} / 5</option>)}</select></label>
          <label className="field">Visit date (optional)<input type="date" name="visitDate" max={new Date().toISOString().slice(0,10)}/></label></div>:
          <label className="field">Issue<select name="issue">{reportTypes.map(item=><option key={item} value={item}>{item.replace('_',' ')}</option>)}</select></label>}
        <label className="field">Details<textarea name="text" rows={4} required minLength={10} maxLength={1000}/></label><label className="field">Evidence link (optional)<input type="url" name="evidenceUrl" maxLength={600}/></label>
        <div className="toolbar"><button className="btn primary" disabled={busy}>Submit for review</button><button type="button" className="btn secondary" onClick={()=>{setKind(undefined);setError('');}}>Cancel</button></div>
      </form>}
      <ErrorNote text={reviews.error} retry={reviews.refresh}/>{reviews.loading&&<Load/>}
      {reviews.data&&(!reviews.data.items.length?<p>No approved community reviews yet.</p>:reviews.data.items.map(item=><div className="evidence" key={item._id}><strong>★ {item.rating} / 5</strong><small>{formatDate(item.createdAt)}{item.visitDate&&' · Visited '+item.visitDate}</small><p>{item.text}</p>{item.evidenceUrl&&<a href={item.evidenceUrl} target="_blank" rel="noreferrer">Community evidence <ExternalLink size={14}/></a>}</div>))}
      {reviews.data&&<Pager pagination={reviews.data.pagination} onChange={setPage}/>}
    </article>
  </section>;
}
