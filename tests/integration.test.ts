import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readdir, readFile, unlink } from 'node:fs/promises';
import { test } from 'node:test';
import type { AddressInfo } from 'node:net';

const testId = randomUUID().replaceAll('-','');
const uri = new URL(process.env.W2B_TEST_MONGODB_URI ?? 'mongodb://localhost:27017/?replicaSet=rs0');
uri.pathname = '/where2buy_test_'+testId;
process.env.MONGODB_URI=uri.href;
process.env.NODE_ENV='test';
process.env.DEMO_MODE='true';
const frontendOrigin = 'http://localhost:5173';
const renderOrigin = 'https://where2buy-test.onrender.com';
process.env.CLIENT_ORIGIN=frontendOrigin;
process.env.RENDER_EXTERNAL_URL=renderOrigin;
process.env.EMAIL_API_KEY='';
process.env.EMAIL_FROM='';
const { createApp } = await import('../server/src/app.js');
const { connect,collections,disconnect,ObjectId } = await import('../server/src/db.js');
const { encryptPassword } = await import('../server/src/security.js');
const { defaultPreferences } = await import('../server/src/auth.js');
const mongoose = (await import('mongoose')).default;

type Payload = {
  id:string;role:string;searchId:string;status:string;mode:string;xp:number; items: unknown[];
  results:{id:string;name:string;price?:{amount:number};stock:string}[];
  error?:{code:string};
};
async function mail(to:string,subject:string) {
  for(let attempt=0;attempt<30;attempt++){
    const names=await readdir('.local/mail').catch(()=>[]);
    for(const name of names) {
      const path='.local/mail/'+name;
      const entry=JSON.parse(await readFile(path,'utf8'));
      if(entry.to===to && entry.subject.includes(subject)) {
        await unlink(path);
        const token=new URLSearchParams(new URL(entry.url).hash.slice(1)).get('token');
        assert.ok(token);
        return token;
      }
    }
    await new Promise(resolve=>setTimeout(resolve,50));
  }
  throw new Error('Expected test email did not arrive');
}
test('Mongo-backed shopper, evidence, recovery, ownership, moderation and suspension',async()=>{
  await connect();
  const listen=createApp().listen(0,'127.0.0.1');
  await new Promise<void>(resolve=>listen.once('listening',resolve));
  const base='http://127.0.0.1:'+(listen.address() as AddressInfo).port+'/api/v1';
  function browser(origin = frontendOrigin) {
    const jar=new Map<string,string>();
    async function send(path:string,method='GET',body?:unknown,csrf?:string){
      const headers:Record<string,string>={ Cookie:Array.from(jar.values()).join('; '), Origin:origin };
      if(csrf)headers['X-CSRF-Token']=csrf;
      if(body!==undefined)headers['Content-Type']='application/json';
      const res=await fetch(base+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
      for(const item of res.headers.getSetCookie()){
        const pair=item.split(';')[0];
        jar.set(pair.split('=')[0],pair);
      }
      return res;
    }
    return { send,get:send,async write(path:string,method:string,body?:unknown){
      const csrf=await (await send('/auth/csrf')).json();
      return send(path,method,body,csrf.token);
    }};
  }
  const body=async(r:Response,status:number)=>{
    const result=await r.json() as Payload;
    assert.equal(r.status,status,JSON.stringify(result));
    return result;
  };
  try {
    const shopper=browser();
    const stranger=browser();
    const admin=browser();
    const guest=browser();
    const email='shopper-'+testId+'@example.test';
    const password='local test passphrase';
    const input={product:'USB-C charger',location:{placeId:'bangalore'},radiusKm:10};
    await body(await shopper.send('/searches','POST',input),403);
    const render = browser(renderOrigin);
    await body(await render.send('/searches','POST',input),403);
    await body(await render.write('/searches','POST',input),200);
    const otherSite = browser('https://other-site.onrender.com');
    assert.equal((await body(await otherSite.write('/searches','POST',input),403)).error?.code,'CSRF');
    const guestRun=await body(await guest.write('/searches','POST',input),200);
    assert.equal(guestRun.mode,'demo');
    assert.ok(guestRun.results.some(item=>item.price));
    assert.ok(guestRun.results.some(item=>!item.price));
    assert.ok(guestRun.results.every(item=>item.stock==='unknown'));
    await body(await guest.get('/searches/'+guestRun.searchId),200);
    await body(await stranger.get('/searches/'+guestRun.searchId),404);
    const empty=await body(await guest.write('/searches','POST',{...input,product:'unknown fixture category'}),200);
    assert.equal(empty.status,'no_results');
    assert.equal(empty.results.length,0);

    await body(await shopper.write('/auth/signup','POST',{name:'Test shopper',email,password,confirm:password,role:'admin'}),400);
    const user=await body(await shopper.write('/auth/signup','POST',{name:'Test shopper',email,password,confirm:password}),201);
    assert.equal(user.role,'user');
    await body(await shopper.get('/auth/me'),200);
    await body(await shopper.get('/admin/overview'),403);
    const own=await body(await shopper.write('/searches','POST',input),200);
    const store=own.results[0].id;
    await body(await stranger.get('/searches/'+own.searchId),404);
    await body(await shopper.write('/searches','POST',input),200);
    assert.equal((await body(await shopper.get('/me/gamification'),200)).xp,10);
    for(let retry=0;retry<2;retry++)assert.equal((await shopper.write('/me/favourites','POST',{storeId:store,searchId:own.searchId})).status,204);
    assert.equal((await body(await shopper.get('/me/favourites'),200)).items.length,1);
    assert.equal((await body(await shopper.get('/me/gamification'),200)).xp,15);
    await body(await stranger.get('/me/history'),401);

    const review={rating:5,text:'Helpful staff and a clear catalog.'};
    await body(await shopper.write('/stores/'+store+'/reviews','POST',review),403);
    const verify=await mail(email,'Verify');
    assert.equal((await shopper.write('/auth/verify-email','POST',{token:verify})).status,204);
    await body(await shopper.write('/auth/verify-email','POST',{token:verify}),400);
    await body(await shopper.write('/stores/'+store+'/reviews','POST',review),201);
    await body(await shopper.write('/stores/'+store+'/reviews','POST',review),409);
    await body(await shopper.write('/stores/'+store+'/reports','POST',{text:'The opening hours need to be checked.',issue:'other'}),201);
    assert.equal((await body(await guest.get('/stores/'+store+'/reviews'),200)).items.length,0);

    const c=collections();
    const entry=await c.reviews.findOne();
    assert.ok(entry);
    const adminEmail='operator-'+testId+'@example.test';
    const now=new Date();
    await c.users.insertOne({_id:new ObjectId(),name:'Test admin',email:adminEmail,role:'admin',status:'active',
      passwordHash:await encryptPassword(password),verifiedAt:now,createdAt:now,updatedAt:now,lastActiveAt:now,preferences:defaultPreferences});
    assert.equal((await body(await admin.write('/auth/login','POST',{email:adminEmail,password}),200)).role,'admin');
    await body(await admin.get('/admin/overview'),200);
    for(let retry=0;retry<2;retry++)assert.equal((await admin.write('/admin/reviews/'+entry._id,'PATCH',{status:'approved',reason:'Useful store observation'})).status,204);
    assert.equal((await body(await shopper.get('/me/gamification'),200)).xp,40);
    assert.equal((await body(await guest.get('/stores/'+store+'/reviews'),200)).items.length,1);
    assert.equal((await admin.write('/admin/reviews/'+entry._id,'PATCH',{status:'hidden',reason:'Observation was withdrawn'})).status,204);
    assert.equal((await body(await shopper.get('/me/gamification'),200)).xp,15);

    await body(await shopper.write('/auth/forgot-password','POST',{email}),200);
    const recovery=await mail(email,'Reset');
    const expiredHash=(await import('../server/src/http.js')).hash;
    await c.tokens.insertOne({userId:new ObjectId(user.id),hash:expiredHash('x'.repeat(43)),purpose:'reset',expiresAt:new Date(Date.now()-3000)});
    await body(await stranger.write('/auth/reset-password','POST',{token:'x'.repeat(43),password:'another passphrase'}),400);
    assert.equal((await stranger.write('/auth/reset-password','POST',{token:recovery,password:'another passphrase'})).status,204);
    await body(await stranger.write('/auth/reset-password','POST',{token:recovery,password:'another passphrase'}),400);
    await body(await shopper.get('/auth/me'),401);
    await body(await shopper.write('/auth/login','POST',{email,password:'another passphrase'}),200);
    assert.equal((await shopper.write('/me/history','DELETE')).status,204);
    assert.equal((await body(await shopper.get('/me/history'),200)).items.length,0);
    assert.equal((await admin.write('/admin/users/'+user.id+'/status','PATCH',{status:'suspended',reason:'Investigating reports'})).status,204);
    await body(await shopper.get('/auth/me'),401);
    await body(await shopper.write('/auth/login','POST',{email,password:'another passphrase'}),401);
    assert.equal((await admin.write('/admin/users/'+user.id+'/status','PATCH',{status:'active',reason:'Investigation complete'})).status,204);
    await body(await shopper.write('/auth/login','POST',{email,password:'another passphrase'}),200);
    assert.equal((await shopper.write('/me/account','DELETE',{password:'another passphrase'})).status,204);
    await body(await shopper.get('/auth/me'),401);
    const audit=await body(await admin.get('/admin/audit'),200);
    assert.equal(audit.items.length,4);
  } finally {
    await new Promise<void>(resolve=>listen.close(()=>resolve()));
    await mongoose.connection.dropDatabase();
    await disconnect();
  }
});
