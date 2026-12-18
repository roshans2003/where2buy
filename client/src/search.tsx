import { ArrowDownUp, ArrowRight, Bookmark, ChevronDown, CircleHelp, Crosshair, ExternalLink, Globe, LayoutList, LocateFixed, Map as MapIcon, MapPin, Navigation, Search, ShieldCheck, SlidersHorizontal, Sparkles, Store, Tag, X } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { radii,types,type PlaceOption,type Result,type SearchInput,type SearchResponse } from '../../shared/contracts.js';
import { api, ApiError, message, useData } from './api.js';
import { Empty, ErrorNote, Load, Pager, SaveButton, StoreMark, useApp } from './ui.js';

const suggestions = ['USB-C charger','Office chair','5 kg rice bag','Yoga mat'];
export const formatDate = (value: string) => new Date(value).toLocaleDateString('en-IN',{ dateStyle: 'medium' });
export function SearchForm({ initialProduct = '', initialLabel = '', initialPlace = '', initialRadius = 10, onSubmit }: {
  initialProduct?: string; initialLabel?: string; initialPlace?: string; initialRadius?: number;
  onSubmit: (params: URLSearchParams) => void;
}) {
  const app = useApp();
  const [product,setProduct] = useState(initialProduct);
  const [label,setLabel] = useState(initialLabel || app.account?.preferences.city || '');
  const [selected,setSelected] = useState<PlaceOption|null>(initialPlace ? { placeId: initialPlace,label: initialLabel } : null);
  const [radius,setRadius] = useState(initialRadius);
  const [open,setOpen] = useState(false);
  const [index,setIndex] = useState(-1);
  const [query,setQuery] = useState('');
  const [error,setError] = useState('');
  const [locating,setLocating] = useState(false);
  const [device,setDevice] = useState(initialLabel === 'Current location' && Boolean(app.device));
  const list = useData<{ items: PlaceOption[] }>(query ? '/locations/suggest?q='+encodeURIComponent(query) : undefined);
  const options = list.data?.items ?? [];
  const locationRef = useRef<HTMLInputElement>(null);
  useEffect(()=>{
    const timer = window.setTimeout(()=>setQuery(open && !selected && !device && label.trim().length>=2 ? label.trim() : ''),250);
    return ()=>window.clearTimeout(timer);
  },[label,open,selected,device]);
  function choose(option: PlaceOption) { setSelected(option);setLabel(option.label);setOpen(false);setDevice(false);setError(''); }
  function locate() {
    setError('');
    if (!navigator.geolocation) { setError('Location is unavailable. Enter a city or postcode.'); return; }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(position=>{
      app.setDevice({ lat: position.coords.latitude,lng: position.coords.longitude });
      setDevice(true);setSelected(null);setLabel('Current location');setOpen(false);setLocating(false);
    },()=>{ setError('Couldn’t use your location. Enter a city or postcode instead.');setLocating(false); },{ timeout: 8000,maximumAge: 0 });
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    if (product.trim().length<2) {setError('Enter a product with at least two characters.');return;}
    if (!(selected || (device && app.device))) {setError('Choose a location from the suggestions or use your device location.');setOpen(true);locationRef.current?.focus();return;}
    setError('');
    const params = new URLSearchParams({ q: product.trim(), near: label, radius: String(radius) });
    if (selected) params.set('place',selected.placeId);
    if (device) params.set('device','1');
    onSubmit(params);
  }
  return <div className="search-block">
    <form className="search-form" onSubmit={submit}>
      <label className="search-field product-field"><Search size={23}/><span><b>What are you looking for?</b><input aria-label="Product" value={product} placeholder="Try “USB-C charger”" required minLength={2} maxLength={120} onChange={event=>setProduct(event.target.value)}/></span></label>
      <div className="search-field location-field"><MapPin size={23}/><div className="location-input"><label htmlFor="location">Where?</label>
        <input ref={locationRef} id="location" role="combobox" aria-autocomplete="list" aria-expanded={open && Boolean(query)} aria-controls="suggestions" aria-activedescendant={open && options[index] ? 'location-'+index : undefined}
          value={label} placeholder="City, area or postcode" maxLength={100} autoComplete="off"
          onFocus={()=>setOpen(true)} onBlur={()=>window.setTimeout(()=>setOpen(false),140)}
          onChange={event=>{setLabel(event.target.value);setSelected(null);setDevice(false);setOpen(true);setIndex(-1);}}
          onKeyDown={event=>{
            if (event.key==='Escape') setOpen(false);
            if (event.key==='ArrowDown' && options.length) {event.preventDefault();setOpen(true);setIndex(value=>(value+1)%options.length);}
            if (event.key==='ArrowUp' && options.length) {event.preventDefault();setIndex(value=>(value+options.length-1)%options.length);}
            if (event.key==='Enter' && open && options[index]) {event.preventDefault();choose(options[index]);}
          }}/>
        {open && query && <div className="location-menu" id="suggestions" role="listbox" aria-label="Location suggestions">
          {list.loading ? <span role="status">Finding places…</span> : list.error ? <span>{list.error}</span> :
            options.length ? options.map((option,position)=><button tabIndex={-1} type="button" role="option" aria-selected={position===index} id={'location-'+position} key={option.placeId} onMouseDown={event=>event.preventDefault()} onClick={()=>choose(option)}><MapPin size={15}/>{option.label}</button>) : <span>No matching locations. Try a city name.</span>}
          {app.mode==='live' && <small>Google Maps</small>}
        </div>}
      </div><button type="button" className="locate" title="Use my location" aria-label="Use my location" onClick={locate} disabled={locating}><LocateFixed size={19}/></button></div>
      <label className="search-field radius-field"><span><b>Radius</b><select aria-label="Radius" value={radius} onChange={event=>setRadius(Number(event.target.value))}>{radii.map(value=><option key={value} value={value}>{value} km</option>)}</select></span><ChevronDown size={16}/></label>
      <button className="btn primary find" type="submit">Find stores <ArrowRight size={19}/></button>
    </form>
    <ErrorNote text={error}/>{locating && <span className="subtle" role="status">Waiting for location permission…</span>}
    <div className="quick"><span>Try a search</span>{suggestions.map(item=><button type="button" key={item} onClick={()=>setProduct(item)}>{item}</button>)}</div>
  </div>;
}
function MapIllustration() {
  return <div className="hero-map" aria-hidden="true"><div className="map-grid">
    <i className="road road-1"/><i className="road road-2"/><i className="road road-3"/><i className="road road-4"/><i className="road road-5"/>
    <i className="park park-1"/><i className="park park-2"/>
  </div><div className="radius-ring ring-outer"/><div className="radius-ring ring-inner"/><span className="map-point mp-center"><MapPin size={29} fill="#4f46e5" stroke="white"/></span><span className="map-point mp-a"><Store size={17}/></span><span className="map-point mp-b"><Tag size={16}/></span><span className="map-point mp-c"><Store size={17}/></span><span className="map-point mp-d"><Bookmark size={15}/></span><span className="map-origin"><Crosshair size={14}/> Search area</span></div>;
}
export function Home() {
  const navigate = useNavigate();
  const { mode } = useApp();
  return <div className="shell home">
    <section className="hero">
      <div className="hero-copy">
        <span className="eyebrow"><CompassIcon/> LOCAL SHOPPING, SIMPLIFIED</span>
        <h1>Find it nearby.<br/><em>Shop smarter.</em></h1>
        <p>Discover shops near you that might carry what you need. Compare sourced prices, explore wholesale options, and plan your visit.</p>
      </div>
      <MapIllustration/>
    </section>
    <div className="home-search"><SearchForm onSubmit={params=>navigate('/search?'+params)}/></div>
    {mode==='demo' && <p className="demo-note"><CircleHelp size={15}/><strong>Demo mode</strong><span>Results use fictional stores and example catalog evidence.</span></p>}
    <section className="benefits" aria-label="Shopping tools">
      <div><span className="benefit-icon lavender"><MapPin/></span><h2>Find local stores</h2><p>Search a city, neighbourhood or postcode and set how far you’re willing to go.</p></div>
      <div><span className="benefit-icon mint"><ShieldCheck/></span><h2>Check the evidence</h2><p>See what each source supports about the product, price and store type.</p></div>
      <div><span className="benefit-icon peach"><Bookmark/></span><h2>Keep your shortlist</h2><p>Save promising stores, revisit searches and pull up directions when you’re ready.</p></div>
    </section>
  </div>;
}
function CompassIcon() { return <Navigation size={14} fill="currentColor"/>; }
const relationship = { exact: 'Exact listing', related: 'Related product', potential: 'Potential seller' };
export function PriceText({ result }: { result: Result }) {
  if (!result.price) return <span className="unknown-price">Contact store for price</span>;
  const p = result.price;
  const currency = new Intl.NumberFormat('en-IN',{ style: 'currency',currency: p.currency,maximumFractionDigits: 2,minimumFractionDigits: p.amount % 100 ? 2 : 0 });
  return <div className="price"><strong>{currency.format(p.amount/100)}{typeof p.maximum==='number' && '–'+currency.format(p.maximum/100)}</strong> <span>per {p.unit}</span>
    <small>{p.status==='range' ? 'Catalog range' : 'Listed price'} · {formatDate(p.observedAt)}{p.moq ? ' · MOQ '+p.moq : ''}{typeof p.tax==='boolean' && (p.tax ? ' · Tax included' : ' · Tax excluded')}</small></div>;
}
export function ResultLabels({ result }: { result: Result }) {
  return <div className="pills"><span className={'pill '+result.type}>{result.type}</span><span className="pill neut">{relationship[result.match]}</span><span className={'pill '+(result.strength==='strong'?'strong':'neut')}><ShieldCheck size={13}/>{result.strength} evidence</span></div>;
}
function ResultCard({ result, product, searchId }: { result: Result; product: string; searchId: string }) {
  const { account } = useApp();
  const miles = account?.preferences.units==='mi';
  const path = '/stores/'+result.id+'?'+new URLSearchParams({ product,search: searchId });
  return <article className="result-card">
    <div className="result-top"><StoreMark category={result.category}/><div className="result-title"><h3><Link to={path} state={{ result }}>{result.name}</Link></h3><p><MapPin size={14}/>{result.address}</p></div><SaveButton id={result.id} searchId={searchId}/></div>
    <ResultLabels result={result}/>
    <div className="result-info"><PriceText result={result}/><span>{(result.distanceKm*(miles?0.621371:1)).toFixed(1)} {miles?'mi':'km'} straight-line</span></div>
    <div className="result-bottom"><span>Checked {formatDate(result.observedAt)}</span><Link to={path} state={{ result }}>View store <ArrowRight size={16}/></Link></div>
  </article>;
}
type Filter = SearchInput['filters'];
function readFilters(params: URLSearchParams): Filter {
  const type = types.find(value=>value===params.get('type'));
  const strength = (['strong','partial','unverified'] as const).find(value=>value===params.get('evidence'));
  const sort = (['distance','price'] as const).find(value=>value===params.get('sort'));
  const min = params.get('min');
  const max = params.get('max');
  return { storeTypes: type ? [type] : undefined,strength,sort,priced: params.get('priced')==='1' || undefined,
    minPrice: min && Number.isFinite(Number(min)) ? Math.max(0,Number(min)) : undefined,
    maxPrice: max && Number.isFinite(Number(max)) ? Math.max(0,Number(max)) : undefined };
}
function FilterBar({ params,onChange,onBudget,map }: { params: URLSearchParams; onChange:(key:string,value:string)=>void; onBudget:(min:string,max:string)=>void; map:boolean }) {
  return <div className="filterbar">
    <span className="filter-label"><SlidersHorizontal size={17}/> Filters</span>
    <select aria-label="Store type" value={params.get('type')??''} onChange={event=>onChange('type',event.target.value)}><option value="">All store types</option>{types.map(type=><option key={type} value={type}>{type[0].toUpperCase()+type.slice(1)}</option>)}</select>
    <select aria-label="Evidence strength" value={params.get('evidence')??''} onChange={event=>onChange('evidence',event.target.value)}><option value="">All evidence</option><option value="strong">Strong</option><option value="partial">Partial</option><option value="unverified">Unverified</option></select>
    <label className="check"><input type="checkbox" checked={params.get('priced')==='1'} onChange={event=>onChange('priced',event.target.checked?'1':'')}/> Has price</label>
    <details className="budget"><summary>Budget</summary><form key={(params.get('min')??'')+':'+(params.get('max')??'')} className="stack" onSubmit={event=>{
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      onBudget(String(data.get('min')??''),String(data.get('max')??''));
      event.currentTarget.closest('details')?.removeAttribute('open');
    }}>
      <label className="field">Min ₹ per unit<input name="min" type="number" min={0} step="0.01" defaultValue={params.get('min')??''}/></label>
      <label className="field">Max ₹ per unit<input name="max" type="number" min={0} step="0.01" defaultValue={params.get('max')??''}/></label>
      <button className="btn secondary compact">Apply budget</button>
    </form></details>
    <label className="sort"><ArrowDownUp size={15}/><select aria-label="Sort results" value={params.get('sort')??''} onChange={event=>onChange('sort',event.target.value)}><option value="">Relevance</option><option value="distance">Distance</option><option value="price">Price per unit</option></select></label>
    <button type="button" className={'btn secondary compact'+(map?' active':'')} onClick={()=>onChange('map',map?'':'1')}>{map?<LayoutList size={16}/>:<MapIcon size={16}/>} {map?'List view':'Map view'}</button>
  </div>;
}
function MapView({ items,mode }: { items: Result[]; mode: 'demo'|'live' }) {
  const { mapKey } = useApp();
  const locatable = items.filter(item=>item.location);
  const [active,setActive] = useState<string>();
  const current = items.find(item=>item.id===active) ?? items[0];
  if (mode==='live') {
    const path = 'https://www.google.com/maps/@?'+new URLSearchParams({ api:'1', map_action:'map',
      ...(current?.location && { center: current.location.lat+','+current.location.lng,zoom:'14' }) });
    const mapUrl = current && mapKey ? 'https://www.google.com/maps/embed/v1/place?'+new URLSearchParams({ key:mapKey,q:'place_id:'+current.providerId }) : undefined;
    return <aside className="live-map panel"><h3>Google Maps</h3>
      {mapUrl&&<iframe title={'Map of '+current.name} src={mapUrl} loading="lazy" referrerPolicy="strict-origin-when-cross-origin"/>}
      <a className="btn secondary" href={path} target="_blank" rel="noreferrer">Open search area map <ExternalLink size={16}/></a>
      <div className="map-links">{items.map(item=>mapKey ? <button type="button" key={item.id} className="btn secondary compact" onClick={()=>setActive(item.id)}><MapPin size={16}/>{item.name}</button> :
        item.directions&&<a href={item.directions} key={item.id} target="_blank" rel="noreferrer"><MapPin size={16}/>{item.name}</a>)}</div></aside>;
  }
  const xs = locatable.map(item=>item.location!.lng);
  const ys = locatable.map(item=>item.location!.lat);
  const spread = (value:number,all:number[]) => 15+70*(value-Math.min(...all))/(Math.max(0.02,Math.max(...all)-Math.min(...all)));
  return <aside className="demo-map panel"><div className="map-grid"><i className="road road-2"/><i className="road road-3"/><i className="road road-5"/></div>
    <span className="map-caption">Demo store map</span>
    {locatable.map((item,index)=><button type="button" key={item.id} style={{ left: spread(item.location!.lng,xs)+'%',top:(100-spread(item.location!.lat,ys))+'%' }}
      className={'map-marker'+(current?.id===item.id?' current':'')} aria-label={item.name} onClick={()=>setActive(item.id)}>{index+1}</button>)}
    {current && <div className="map-selected"><MapPin size={17}/>{current.name}</div>}
  </aside>;
}
export function Results() {
  const [params,setParams] = useSearchParams();
  const [data,setData] = useState<SearchResponse>();
  const [error,setError] = useState('');
  const [loading,setLoading] = useState(false);
  const [stage,setStage] = useState(0);
  const [revision,setRevision] = useState(0);
  const [shared,setShared] = useState('');
  const previous = useRef<{ signature: string; id: string }>(undefined);
  const app = useApp();
  const product = params.get('q')??'';
  const label = params.get('near')??'';
  const place = params.get('place')??'';
  const device = params.get('device')==='1' ? app.device : undefined;
  const radius = Number(params.get('radius'))||10;
  const map = params.get('map')==='1';
  const serialized = JSON.stringify(readFilters(params));
  const page = Number(params.get('page'))||1;
  const key = [product,label,place,radius,serialized,page,device?.lat,device?.lng].join('|');
  const { data: choices,loading: looking,error: locationError } = useData<{items:PlaceOption[]}>(product && label && !place && !device && label!=='Current location' ? '/locations/suggest?q='+encodeURIComponent(label) : undefined);
  useEffect(()=>{
    if (error || !loading) return;
    const timer = window.setTimeout(()=>setStage(1),900);
    return ()=>window.clearTimeout(timer);
  },[error,loading,key]);
  useEffect(()=>{
    if (!app.ready || !product || (!place && !device)) {setLoading(false);setData(undefined);setError('');return;}
    const controller = new AbortController();
    setLoading(true);setStage(0);setError('');
    const signature = JSON.stringify([product,place,device,radius,revision,app.account?.id]);
    const run = () => api<SearchResponse>('/searches','POST',{ product,location: device ?? { placeId: place },radiusKm:radius,filters:JSON.parse(serialized),page },controller.signal);
    const reused = previous.current?.signature === signature && previous.current.id;
    const request = reused ? api<SearchResponse>('/searches/'+reused+'?'+new URLSearchParams({ filters:serialized,page:String(page) }),'GET',undefined,controller.signal)
      .catch(reason=>{if(reason instanceof ApiError && [404,410].includes(reason.status))return run();throw reason;}) : run();
    request.then(value=>{
      if (controller.signal.aborted) return;
      if (value.mode==='demo') previous.current={signature,id:value.searchId};
      setData(value);
    }).catch(reason=>{if(!controller.signal.aborted){setError(message(reason));setData(undefined);}})
      .finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    return ()=>controller.abort();
  },[product,place,device,radius,serialized,page,revision,app.account?.id,app.ready]);
  function update(key:string,value:string) {
    const next = new URLSearchParams(params);
    if (value) next.set(key,value); else next.delete(key);
    if (key!=='page' && key!=='map') next.delete('page');
    setParams(next);
  }
  function budget(min:string,max:string) {
    const next = new URLSearchParams(params);
    if(min) next.set('min',min); else next.delete('min');
    if(max) next.set('max',max); else next.delete('max');
    next.delete('page');
    setParams(next);
  }
  async function share() {
    const link = new URL(window.location.href);
    for (const name of ['place','device','page']) link.searchParams.delete(name);
    if (params.get('device')==='1') link.searchParams.delete('near');
    setShared('');
    try { await navigator.clipboard.writeText(link.href);setShared('Search link copied.'); }
    catch { setShared(link.href); }
  }
  return <section className="shell section results-page">
    <div className="page-heading"><div><p className="eyebrow"><Search size={15}/> DISCOVER STORES</p><h1>{product ? 'Stores for “'+product+'”' : 'Find stores near you'}</h1>{label && <p><MapPin size={15}/>{label} · {radius} km radius</p>}</div>{product && <button type="button" className="btn secondary" onClick={share}><Globe size={16}/> Share search</button>}</div>
    <SearchForm key={[product,label,place,radius].join('|')} initialProduct={product} initialLabel={label} initialPlace={place} initialRadius={radius} onSubmit={next=>{if(next.toString()===params.toString())setRevision(value=>value+1);else setParams(next);}}/>
    {shared && <div className="notice" role="status">{shared.startsWith('http')?<input aria-label="Shareable search link" readOnly value={shared} onFocus={event=>event.target.select()}/>:shared}<button className="icon-btn" onClick={()=>setShared('')} aria-label="Dismiss"><X size={16}/></button></div>}
    {product && !place && !device && !loading && <div className="notice"><MapPin size={18}/><span>{looking?'Finding the shared search area…':'Select a location to run this search.'}</span>{choices?.items.slice(0,3).map(item=><button className="btn secondary compact" key={item.placeId} onClick={()=>setParams(new URLSearchParams({ ...Object.fromEntries(params),place:item.placeId,near:item.label }))}>{item.label}</button>)}</div>}
    <ErrorNote text={locationError}/>
    {product && (place || device) && <FilterBar params={params} onChange={update} onBudget={budget} map={map}/>}
    {loading && <Load text={stage===0?'Finding nearby businesses…':'Checking available evidence and organizing matches…'}/>}
    <ErrorNote text={error} retry={()=>setRevision(value=>value+1)}/>
    {data && !loading && !error && <><div className="notice summary"><Sparkles size={21}/><div><strong>{data.mode==='demo'?'Demo search summary':'Search summary'}</strong><p>{data.summary}</p>{data.mode==='demo' && <small>Fictional stores and prices for demonstration.</small>}</div></div>
      {data.warnings.map(warning=><div className="notice" key={warning}><CircleHelp size={17}/>{warning}</div>)}
      <div className="results-count"><strong>{data.pagination.total} {data.pagination.total===1?'store':'stores'}</strong>{data.mode==='live' && <span>Business data by Google Maps</span>}</div>
      {data.results.length ? <div className={'result-layout'+(map?' with-map':'')}><div className="result-list">{data.results.map(item=><ResultCard key={item.id} result={item} product={product} searchId={data.searchId}/>)}</div>{map&&<MapView items={data.results} mode={data.mode}/>}</div>
      : <Empty title="No matching stores" description="Try a wider radius, a more general product name, or fewer filters."/>}
      <Pager pagination={data.pagination} onChange={value=>update('page',String(value))}/>
    </>}
  </section>;
}
