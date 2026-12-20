import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createShippingClient, matchShippingDestination } from '../src/lib/server/rajaongkir.mjs';
import { createQuoteSigner } from '../src/lib/server/shipping-quote.mjs';

const success = data => Response.json({meta:{code:200,status:'success'},data});

test('saved postal code resolves to one matching area and keeps ambiguous candidates for confirmation', () => {
  const gambir = { id:1, postalCode:'10110', district:'Gambir', subdistrict:'Gambir' };
  const other = { id:2, postalCode:'10110', district:'Kecamatan Lain', subdistrict:'Kelurahan Lain' };
  const wrongPostal = { ...gambir, id:3, postalCode:'10120' };
  assert.equal(matchShippingDestination([gambir, wrongPostal],'10110','Jakarta Pusat').destination,gambir);
  assert.equal(matchShippingDestination([other, gambir],'10110','Jl. Merdeka, Gambir, Jakarta Pusat').destination,gambir);
  assert.deepEqual(matchShippingDestination([other, gambir],'10110','Jakarta Pusat').choices,[other,gambir]);
  assert.equal(matchShippingDestination([wrongPostal],'10110','Gambir').destination,undefined);
  const gedangan = { id:4, postalCode:'61254', district:'Gedangan', subdistrict:'Gedangan' };
  const sruni = { id:5, postalCode:'61254', district:'Gedangan', subdistrict:'Sruni' };
  assert.equal(matchShippingDestination([gedangan,sruni],'61254','Desa Sruni, Kecamatan Gedangan, Sidoarjo').destination,sruni);
  assert.equal(matchShippingDestination([gedangan,sruni],'61254','Sruni, Kecamatan Gedangan, Sidoarjo').destination,sruni);
  assert.deepEqual(matchShippingDestination([gedangan,sruni],'61254','Kecamatan Gedangan, Sidoarjo').choices,[gedangan,sruni]);
});

test('GET search and POST form J&T match the observed provider contract', async () => {
  const seen = [];
  const client = createShippingClient({apiKey:'fixture',fetcher:async (url,options)=>{
    seen.push([url,options]);
    if (seen.length === 1) return success([{id:123,label:'KELURAHAN CONTOH',zip_code:'12345'}]);
    return success([{code:'jnt',service:'EZ',cost:15000,etd:''},{code:'jne',service:'REG',cost:15000}]);
  }});
  assert.equal((await client.search('Contoh'))[0].id,123);
  assert.deepEqual(await client.rates({origin:123,destination:456,weight:1000}),
    [{provider:'rajaongkir',courier:'jnt',service:'EZ',description:'',cost:15000,estimatedDelivery:null}]);
  assert.equal(seen[0][0].pathname,'/api/v1/destination/domestic-destination');
  assert.equal(seen[0][1].headers.key,'fixture');
  assert.equal(seen[0][1].redirect,'manual');
  assert.equal(seen[1][1].method,'POST');
  assert.deepEqual(Object.fromEntries(seen[1][1].body),{origin:'123',destination:'456',weight:'1000',courier:'jnt'});
});

test('invalid JSON data, HTTP 200 with provider failure, and quota errors fail closed', async () => {
  for (const [factory,code] of [
    [()=>success([{code:'jnt',service:'EZ',cost:0}]),'shipping_invalid_response'],
    [()=>Response.json({meta:{code:400,status:'error'},data:null}),'shipping_provider_rejected'],
    [()=>new Response('',{status:429}),'shipping_quota'],
    [()=>new Response('',{status:401}),'shipping_access_denied'],
    [()=>Response.redirect('https://unexpected.example/'),'shipping_provider_error'],
    [()=>new Response('{',{headers:{'Content-Type':'application/json'}}),'shipping_invalid_response'],
  ]) {
    let calls=0;
    const client=createShippingClient({apiKey:'fixture',fetcher:async()=>{calls++;return factory();}});
    await assert.rejects(client.rates({origin:1,destination:2,weight:1000}),{code});
    assert.equal(calls,1);
  }
});

test('signed quote preserves the amount, fails for another owner, and expires', () => {
  let now = 100;
  const signer=createQuoteSigner('fixture-only-signing-key-at-least-32-bytes',{now:()=>now});
  const facts={owner:'a',environment:'local',addressId:'home',addressRevision:'1',fingerprint:'cart-a',
    origin:1,destination:2,weight:1000,service:'EZ',cod:false};
  const token=signer.sign({...facts,provider:'rajaongkir',courier:'jnt',cost:15000,expiresAt:200});
  assert.equal(signer.verify(token,facts).cost,15000);
  awaitableReject({ ...facts, owner:'b' },'shipping_quote_mismatch');
  awaitableReject({ ...facts, addressRevision:'2' },'shipping_quote_mismatch');
  now=200;
  awaitableReject(facts,'shipping_quote_expired');
  function awaitableReject(expected,code) { assert.throws(()=>signer.verify(token,expected),{code}); }
});
