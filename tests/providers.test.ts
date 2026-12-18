import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';

const uri = new URL(process.env.W2B_TEST_MONGODB_URI ?? 'mongodb://localhost:27017/?replicaSet=rs0');
uri.pathname = '/where2buy_test_'+randomUUID().replaceAll('-','');
process.env.MONGODB_URI=uri.href;
process.env.NODE_ENV='test';
process.env.DEMO_MODE='false';
process.env.PLACES_API_KEY='';
process.env.AI_API_KEY='';
process.env.SEARCH_API_KEY='';
const { config } = await import('../server/src/config.js');
const { connect,collections,disconnect } = await import('../server/src/db.js');
const { discover,suggest } = await import('../server/src/discovery.js');
const mongoose = (await import('mongoose')).default;

test('live adapters reject missing configuration, keep evidence bounded and handle partial failures',async()=>{
  await assert.rejects(()=>suggest('Bengaluru'),{code:'PLACES_NOT_CONFIGURED'});
  await connect();
  const realFetch=globalThis.fetch;
  config.PLACES_API_KEY='test-places-key';
  config.SEARCH_API_KEY='test-search-key';
  const calls:string[]=[];
  globalThis.fetch=async (input,init)=>{
    const url=new URL(String(input));
    calls.push(url.host);
    if (url.host==='api.search.brave.com') {
      assert.match(url.searchParams.get('q')??'',/site:merchant\.example$/);
      assert.equal(new Headers(init?.headers).get('X-Subscription-Token'),'test-search-key');
      return Response.json({web:{results:[
        {title:'USB-C charger ₹1',url:'https://imposter.example/scam'},
        {title:'USB-C charger',url:'https://merchant.example/catalog'}
      ]}});
    }
    assert.equal(url.host,'places.googleapis.com');
    if(url.pathname.endsWith('autocomplete'))return Response.json({
      suggestions:[{placePrediction:{placeId:'bangalore',text:{text:'Bengaluru, Karnataka'}}}]
    });
    const location={latitude:12.9716,longitude:77.5946};
    if(url.pathname.endsWith('bangalore'))return Response.json({displayName:{text:'Bengaluru'},location});
    return Response.json({places:[
      {id:'business-1',displayName:{text:'Merchant'},location,websiteUri:'https://merchant.example',formattedAddress:'Catalog lane'},
      {id:'far',displayName:{text:'Other region'},location:{latitude:19,longitude:73}},
      {id:'closed',displayName:{text:'Closed'},location,businessStatus:'CLOSED_PERMANENTLY'}
    ]});
  };
  try {
    assert.deepEqual(await suggest('Bengaluru'),[{placeId:'bangalore',label:'Bengaluru, Karnataka'}]);
    const result=await discover({product:'USB-C charger',location:{placeId:'bangalore'},radiusKm:10,filters:{},page:1},[]);
    assert.equal(result.results.length,1);
    assert.equal(result.results[0].match,'related');
    assert.equal(result.results[0].type,'unknown');
    assert.equal(result.results[0].stock,'unknown');
    assert.equal(result.results[0].price,undefined);
    assert.equal(result.results[0].evidence[1].sourceUrl,'https://merchant.example/catalog');
    assert.ok(result.warnings.some(item=>item.includes('AI assistance is unavailable')));
    const store=await collections().stores.findOne({provider:'live'});
    assert.equal(store?.providerId,'business-1');
    assert.equal(store?.geo,undefined);
    assert.equal(store?.demo,undefined);
    assert.ok(calls.includes('api.search.brave.com'));
    globalThis.fetch=async()=>new Response('',{status:503});
    await assert.rejects(()=>discover({product:'USB-C charger',location:{placeId:'bangalore'},radiusKm:10,filters:{},page:1},[]),{code:'DISCOVERY_UNAVAILABLE'});
  } finally {
    globalThis.fetch=realFetch;
    await mongoose.connection.dropDatabase();
    await disconnect();
  }
});
