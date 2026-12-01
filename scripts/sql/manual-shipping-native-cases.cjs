// Synthetic data only. Called against an isolated native PostgreSQL fixture.
module.exports=async function({admin,a,b,uid,check,scalar,rejected,denied,pidB}){
 const assert=require('node:assert/strict');
 const point=await scalar(admin,"SELECT id FROM shipping_dispatch_points WHERE name='Río Ceballos'");
 const items=[{productId:uid(10),variantId:null,quantity:2}];
 const resolve=(service=uid(400),postal=5500,lines=items)=>scalar(a,'SELECT resolve_manual_shipping($1,$2,$3,$4,$5,$6)',['Argentina','Mendoza','Ciudad de Mendoza',postal,JSON.stringify(lines),service]);
 await check('three origin drafts have no addresses, postal codes, default or invented rates',async()=>{
  const rows=(await admin.query('SELECT * FROM shipping_dispatch_points ORDER BY name')).rows;
  assert.equal(rows.length,3);assert.deepEqual(rows.map(r=>r.name),['Córdoba Capital','Río Ceballos','Unquillo']);
  for(const r of rows){assert.equal(r.is_active,false);assert.equal(r.address,null);assert.equal(r.postal_code,null);}
  assert.equal(await scalar(admin,'SELECT default_dispatch_point_id FROM shipping_policy'),null);
  assert.equal(await scalar(admin,'SELECT packaging_weight_g FROM shipping_policy'),null);
  assert.equal(Number(await scalar(admin,'SELECT count(*) FROM shipping_manual_rates')),0);
  assert.equal((await resolve()).rate_ars,null);
 });
 await check('inactive and ordinary roles cannot configure origins, rates, weights or use resolver',async()=>{
  for(const role of ['anon','authenticated']){
   await admin.query("SELECT set_config('request.jwt.claim.sub',$1,false)",[uid(2)]);await admin.query('SET ROLE '+role);
   for(const table of ['shipping_dispatch_points','shipping_services','shipping_manual_rates','shipping_item_weights']){
    if(role==='anon')await denied(admin,'SELECT * FROM '+table);else assert.equal(Number(await scalar(admin,'SELECT count(*) FROM '+table)),0);
    await denied(admin,'TRUNCATE '+table);
   }
   await denied(admin,"SELECT resolve_manual_shipping('Argentina',NULL,NULL,NULL,'[]',NULL)");await admin.query('RESET ROLE');
  }
  await admin.query('UPDATE admin_users SET is_active=false WHERE id=$1',[uid(1)]);
  await admin.query("SELECT set_config('request.jwt.claim.sub',$1,false)",[uid(1)]);await admin.query('SET ROLE authenticated');
  assert.equal(Number(await scalar(admin,'SELECT count(*) FROM shipping_dispatch_points')),0);await admin.query('RESET ROLE');
  await admin.query('UPDATE admin_users SET is_active=true WHERE id=$1',[uid(1)]);
 });
 await check('client cannot insert or activate manual configuration even with valid identifiers',async()=>{
  await admin.query("SELECT set_config('request.jwt.claim.sub',$1,false)",[uid(2)]);await admin.query('SET ROLE authenticated');
  await denied(admin,"INSERT INTO shipping_dispatch_points(name,province,city) VALUES('Forbidden','Córdoba','Córdoba')");
  assert.equal((await admin.query('UPDATE shipping_dispatch_points SET is_active=true WHERE id=$1',[point])).rowCount,0);
  await denied(admin,'INSERT INTO shipping_item_weights(product_id,weight_g,is_active) VALUES($1,500,true)',[uid(10)]);
  await admin.query('RESET ROLE');await admin.query("SELECT set_config('request.jwt.claim.sub',$1,false)",[uid(1)]);
 });
 await check('point needs complete address/CP; active admin can edit with version and preserve leading zeros',async()=>{
  await rejected(admin,'UPDATE shipping_dispatch_points SET is_active=true WHERE id=$1',[point]);
  await admin.query('SET ROLE authenticated');
  const row=(await admin.query("UPDATE shipping_dispatch_points SET address='Dirección sintética',postal_code='0123',is_active=true WHERE id=$1 AND version=1 RETURNING *",[point])).rows[0];
  assert.equal(row.version,2);assert.equal(row.postal_code,'0123');assert.equal((await admin.query("UPDATE shipping_dispatch_points SET address='Vieja' WHERE id=$1 AND version=1",[point])).rowCount,0);await admin.query('RESET ROLE');
 });
 await check('two editors on the same point use version CAS; second cannot overwrite',async()=>{
  const version=await scalar(admin,'SELECT version FROM shipping_dispatch_points WHERE id=$1',[point]);
  await a.query('BEGIN');await a.query('UPDATE shipping_dispatch_points SET address=address WHERE id=$1 AND version=$2',[point,version]);
  const second=b.query("UPDATE shipping_dispatch_points SET address='Edición vieja' WHERE id=$1 AND version=$2 RETURNING id",[point,version]);
  for(let i=0;i<20;i++){if(await scalar(admin,'SELECT wait_event_type FROM pg_stat_activity WHERE pid=$1',[pidB])==='Lock')break;await new Promise(r=>setTimeout(r,50));}
  assert.equal(await scalar(admin,'SELECT wait_event_type FROM pg_stat_activity WHERE pid=$1',[pidB]),'Lock');await a.query('COMMIT');assert.equal((await second).rowCount,0);
 });
 await check('regions without a confirmed service/rate stay inactive; prepare dependencies explicitly',async()=>{
  await admin.query('INSERT INTO shipping_regions(id,name,coverage) VALUES($1,$2,$3)',[uid(200),'Región sintética',JSON.stringify([{province:'Mendoza',city:null,postal_from:5500,postal_to:5599}])]);
  await rejected(admin,'UPDATE shipping_regions SET is_active=true WHERE id=$1',[uid(200)],/tarifa/);
  await admin.query("INSERT INTO shipping_services(id,name,region_id,dispatch_point_id,carrier_id,modality,eligible_for_free_shipping) VALUES($1,'Domicilio sintético',$2,$3,$4,'domicile',true)",[uid(400),uid(200),point,uid(5)]);
  await rejected(admin,'UPDATE shipping_services SET is_active=true WHERE id=$1',[uid(400)],/activos/);
  await admin.query('INSERT INTO shipping_manual_rates(id,service_id,weight_from_g,weight_to_g,rate_ars,confirmed_reference,confirmed_on,is_active) VALUES($1,$2,0,1000,120,$3,$4,true),($5,$2,1000,2000,240,$3,$4,true)',[uid(500),uid(400),'Referencia sintética','2026-10-13',uid(501)]);
  await admin.query('UPDATE shipping_regions SET is_active=true WHERE id=$1',[uid(200)]);
  await admin.query('UPDATE shipping_services SET is_active=true WHERE id=$1',[uid(400)]);
  await admin.query('INSERT INTO shipping_item_weights(id,product_id,weight_g,is_active) VALUES($1,$2,400,true)',[uid(600),uid(10)]);
 });
 await check('policy requires valid default and packaging; activation needs available services',async()=>{
  await rejected(admin,'UPDATE shipping_policy SET enabled=true WHERE id=true',[],/Configurá/);
  await admin.query('UPDATE shipping_policy SET default_dispatch_point_id=$1,packaging_weight_g=200,enabled=true WHERE id=true',[point]);
  assert.equal(await scalar(admin,'SELECT free_shipping_enabled FROM shipping_policy'),false);
 });
 await check('grams include quantities and packaging; exactly 1000 goes to next half-open band',async()=>{
  const q=await resolve();assert.equal(q.rate_ars,240);assert.equal(q.weight_g,1000);assert.equal(q.snapshot.product_weight_g,800);assert.equal(q.snapshot.packaging_weight_g,200);assert.equal(q.snapshot.items[0].unit_weight_g,400);
  await admin.query('UPDATE shipping_item_weights SET weight_g=799 WHERE id=$1',[uid(600)]);
  assert.equal((await resolve(uid(400),5500,[{...items[0],quantity:1}])).rate_ars,120);
  await admin.query('UPDATE shipping_item_weights SET weight_g=800 WHERE id=$1',[uid(600)]);
  assert.equal((await resolve(uid(400),5500,[{...items[0],quantity:1}])).rate_ars,240);
  await admin.query('UPDATE shipping_item_weights SET weight_g=400 WHERE id=$1',[uid(600)]);
 });
 await check('variant requires its own new grams; legacy weight is untouched and not inherited',async()=>{
  await admin.query("INSERT INTO product_variants(id,product_id,title,price,weight) VALUES($1,$2,'Variante sintética',100,0.5)",[uid(700),uid(10)]);
  const variantLines=[{productId:uid(10),variantId:uid(700),quantity:2}];
  assert.equal((await resolve(uid(400),5500,variantLines)).rate_ars,null);
  await rejected(admin,'INSERT INTO shipping_item_weights(product_id,variant_id,weight_g,is_active) VALUES($1,$2,500,true)',[uid(11),uid(700)],/pertenece/);
  await admin.query('INSERT INTO shipping_item_weights(product_id,variant_id,weight_g,is_active) VALUES($1,$2,500,true)',[uid(10),uid(700)]);
  assert.equal((await resolve(uid(400),5500,variantLines)).weight_g,1200);
  assert.equal(await scalar(admin,'SELECT weight::text FROM product_variants WHERE id=$1',[uid(700)]),'0.50');
 });
 await check('postal inclusive limits, gaps/maximum, missing origin/weight/packaging never mean free',async()=>{
  assert.equal((await resolve(uid(400),5599)).rate_ars,240);assert.equal((await resolve(uid(400),5600)).rate_ars,null);
  assert.equal((await resolve(uid(400),5500,[{...items[0],quantity:5}])).rate_ars,null);
  assert.equal((await resolve(uid(400),5500,[{productId:uid(11),variantId:null,quantity:1}])).rate_ars,null);
  await admin.query('BEGIN');await admin.query('UPDATE shipping_dispatch_points SET is_active=false WHERE id=$1',[point]);
  // a different connection cannot see uncommitted changes; use admin resolver in this TX.
  assert.equal((await scalar(admin,'SELECT resolve_manual_shipping($1,$2,NULL,5500,$3,$4)',['Argentina','Mendoza',JSON.stringify(items),uid(400)])).rate_ars,null);await admin.query('ROLLBACK');
  await admin.query('UPDATE shipping_policy SET enabled=false,packaging_weight_g=NULL WHERE id=true');assert.equal((await resolve()).rate_ars,null);
  await admin.query('UPDATE shipping_policy SET enabled=true,packaging_weight_g=200 WHERE id=true');
 });
 await check('service explicitly selected; branch drafts need confirmed branch address and postcode',async()=>{
  const q=await resolve(null);assert.equal(q.rate_ars,null);assert.equal(q.options.length,1);assert.match(q.message,/Elegí/);
  await admin.query("INSERT INTO shipping_services(id,name,region_id,dispatch_point_id,carrier_id,modality) VALUES($1,'Sucursal sintética',$2,$3,$4,'branch')",[uid(401),uid(200),point,uid(5)]);
  await rejected(admin,'UPDATE shipping_services SET is_active=true WHERE id=$1',[uid(401)],/sucursal/);
  await admin.query("UPDATE shipping_services SET branch_name='Sucursal ejemplo',branch_address='Dirección de ejemplo',branch_postal_code='5500' WHERE id=$1",[uid(401)]);
  await admin.query("INSERT INTO shipping_manual_rates(service_id,weight_from_g,weight_to_g,rate_ars,confirmed_reference,confirmed_on,is_active) VALUES($1,0,2000,77,'Referencia sintética','2026-10-13',true)",[uid(401)]);
  await admin.query('UPDATE shipping_services SET is_active=true WHERE id=$1',[uid(401)]);
  assert.equal((await resolve(uid(401))).rate_ars,77);assert.equal((await resolve(null)).options.length,2);
 });
 await check('locality overrides the provincial price per carrier and OCA needs an evidenced coverage gap',async()=>{
  await admin.query('BEGIN');
  try {
   await admin.query("UPDATE shipping_carriers SET code='andreani',name='Andreani' WHERE id=$1",[uid(5)]);
   await admin.query("INSERT INTO shipping_carriers(id,name,code,is_active) VALUES ($1,'Correo Argentino','correo-argentino',true),($2,'OCA','oca',true)",[uid(7),uid(8)]);
   const newService=async(id,region,carrier,price,reference=null)=>{
    await admin.query("INSERT INTO shipping_services(id,name,region_id,dispatch_point_id,carrier_id,modality,oca_coverage_reference) VALUES($1,$2,$3,$4,$5,'domicile',$6)",[uid(id),`Servicio ${id}`,uid(region),point,uid(carrier),reference]);
    await admin.query("INSERT INTO shipping_manual_rates(service_id,weight_from_g,weight_to_g,rate_ars,confirmed_reference,confirmed_on,is_active) VALUES($1,0,2000,$2,'Ensayo','2026-10-13',true)",[uid(id),price]);
    await admin.query('UPDATE shipping_regions SET is_active=true WHERE id=$1 AND NOT is_active',[uid(region)]);
    await admin.query('UPDATE shipping_services SET is_active=true WHERE id=$1',[uid(id)]);
   };
   await admin.query('INSERT INTO shipping_regions(id,name,coverage) VALUES($1,$2,$3)',[uid(201),'Localidad específica',JSON.stringify([{province:'Mendoza',city:'Ciudad de Mendoza',postal_from:null,postal_to:null}])]);
   await newService(405,200,7,280);
   await newService(406,201,5,190);
   await newService(407,201,8,310,'Cobertura confirmada para la localidad de ensayo');
   const options=async(city='Ciudad de Mendoza')=>(await scalar(admin,'SELECT resolve_manual_shipping($1,$2,$3,$4,$5,NULL)',['Argentina','Mendoza',city,5500,JSON.stringify(items)])).options;
   let choices=(await options()).filter(o=>o.modality==='domicile');
   assert.deepEqual(choices.map(o=>[o.carrier_name,o.manual_rate_ars]),[['Andreani',190],['Correo Argentino',280]]);
   choices=(await options('Otra localidad')).filter(o=>o.modality==='domicile');
   assert.deepEqual(choices.map(o=>[o.carrier_name,o.manual_rate_ars]),[['Andreani',240],['Correo Argentino',280]]);
   await admin.query('UPDATE shipping_manual_rates SET is_active=false WHERE service_id=$1',[uid(405)]);
   assert.ok(!(await options()).some(o=>o.carrier_name==='OCA'));
   await admin.query('UPDATE shipping_services SET is_active=false WHERE id=ANY($1)',[[uid(400),uid(405),uid(406)]]);
   assert.ok((await options()).some(o=>o.carrier_name==='OCA'));
   await admin.query('UPDATE shipping_services SET oca_coverage_reference=NULL WHERE id=$1',[uid(407)]);
   assert.ok(!(await options()).some(o=>o.carrier_name==='OCA'));
  } finally { await admin.query('ROLLBACK'); }
 });
 await check('benefit has its own switch and service eligibility; announcement readiness tracks it',async()=>{
  assert.equal((await resolve()).threshold,null);assert.equal(await scalar(admin,'SELECT manual_shipping_free_available()'),false);
  await admin.query('UPDATE shipping_policy SET free_shipping_enabled=true WHERE id=true');
  assert.equal((await resolve()).threshold,90000);assert.equal((await resolve(uid(401))).threshold,null);
  assert.equal(await scalar(admin,'SELECT manual_shipping_free_available()'),true);
  await admin.query('UPDATE shipping_policy SET free_shipping_threshold_ars=100000 WHERE id=true');assert.equal((await resolve()).threshold,100000);
  await admin.query('UPDATE shipping_policy SET free_shipping_threshold_ars=90000 WHERE id=true');
 });
 await check('active tariff requires confirmation, not an invented zero; new grams never convert old weight',async()=>{
  await admin.query('INSERT INTO shipping_manual_rates(id,service_id) VALUES($1,$2)',[uid(502),uid(400)]);
  await rejected(admin,'UPDATE shipping_manual_rates SET is_active=true WHERE id=$1',[uid(502)],/incompleta/);
  assert.equal(await scalar(admin,'SELECT weight FROM products WHERE id=$1',[uid(10)]),null);
 });
 await check('two physical connections serialize overlapping weight edits; only one band is accepted',async()=>{
  await a.query('BEGIN');await a.query("INSERT INTO shipping_manual_rates(service_id,weight_from_g,weight_to_g,rate_ars,confirmed_reference,confirmed_on,is_active) VALUES($1,2000,3000,300,'Local','2026-10-13',true)",[uid(400)]);
  const second=b.query("INSERT INTO shipping_manual_rates(service_id,weight_from_g,weight_to_g,rate_ars,confirmed_reference,confirmed_on,is_active) VALUES($1,2500,3500,350,'Local','2026-10-13',true)",[uid(400)]).then(()=>({ok:true}),error=>({error}));
  for(let i=0;i<20;i++){if(await scalar(admin,'SELECT wait_event_type FROM pg_stat_activity WHERE pid=$1',[pidB])==='Lock')break;await new Promise(r=>setTimeout(r,50));}
  assert.equal(await scalar(admin,'SELECT wait_event_type FROM pg_stat_activity WHERE pid=$1',[pidB]),'Lock');await a.query('COMMIT');assert.match((await second).error.message,/superponen/);
 });
 const insert=async(n,q,net=1000,shipping=240)=>admin.query("INSERT INTO orders(id,user_id,order_number,email,status,payment_status,subtotal,total_amount,currency,payment_method,shipping_amount,shipping_snapshot) VALUES($1,$2,$3,'fixture@example.invalid','pending','awaiting_transfer',$4,$5,'ARS','bank_transfer',$6,$7)",[uid(n),uid(2),'MANUAL-'+n,net,net+shipping,shipping,JSON.stringify({configuration:q.snapshot,charged_shipping_ars:shipping,discounted_products_ars:net})]);
 let accepted;
 await check('order stores immutable complete origin/rate/policy/weight snapshots',async()=>{
  accepted=await resolve();await insert(3100,accepted);
  const snap=await scalar(admin,'SELECT snapshot FROM shipping_order_snapshots WHERE order_id=$1',[uid(3100)]);assert.equal(snap.configuration.origin.address,'Dirección sintética');assert.equal(snap.configuration.rate.rate_ars,240);assert.equal(snap.configuration.total_weight_g,1000);
  const publicRef=await scalar(admin,'SELECT shipping_snapshot FROM orders WHERE id=$1',[uid(3100)]);assert.equal(publicRef.reference,uid(3100));assert.equal(publicRef.configuration,undefined);assert.equal(JSON.stringify(publicRef).includes('Dirección sintética'),false);
  await rejected(admin,'UPDATE orders SET shipping_snapshot=NULL WHERE id=$1',[uid(3100)],/revisión/);
  await rejected(admin,'UPDATE orders SET shipping_amount=0 WHERE id=$1',[uid(3100)],/revisión/);
  await rejected(admin,"UPDATE orders SET shipping_city='Otra localidad' WHERE id=$1",[uid(3100)],/revisión/);
  await admin.query("UPDATE orders SET status='delivered',delivered_at=now() WHERE id=$1",[uid(3100)]);
  assert.equal(await scalar(admin,'SELECT payment_status FROM orders WHERE id=$1',[uid(3100)]),'awaiting_transfer');
 });
 await check('dispatch snapshot is private: customers cannot read it and even backend cannot overwrite',async()=>{
  await admin.query("SELECT set_config('request.jwt.claim.sub',$1,false)",[uid(2)]);await admin.query('SET ROLE authenticated');
  assert.equal(Number(await scalar(admin,'SELECT count(*) FROM shipping_order_snapshots')),0);await admin.query('RESET ROLE');
  await admin.query('SET ROLE anon');await denied(admin,'SELECT * FROM shipping_order_snapshots');await admin.query('RESET ROLE');
  await denied(a,'UPDATE shipping_order_snapshots SET snapshot=$1 WHERE order_id=$2',[JSON.stringify({}),uid(3100)]);
  await rejected(admin,'DELETE FROM shipping_order_snapshots WHERE order_id=$1',[uid(3100)],/inmutable/);
  await admin.query("SELECT set_config('request.jwt.claim.sub',$1,false)",[uid(1)]);await admin.query('SET ROLE authenticated');
  assert.equal(Number(await scalar(admin,'SELECT count(*) FROM shipping_order_snapshots')),1);await admin.query('RESET ROLE');
 });
 await check('saved shipping order cannot lose items, change quantities, erase readiness or be deleted; legacy untouched',async()=>{
  await admin.query("INSERT INTO order_items(id,order_id,product_id,quantity,unit_price,total_price,product_name) VALUES($1,$2,$3,2,100,200,'Sintético')",[uid(9000),uid(3100),uid(10)]);
  await admin.query('UPDATE orders SET checkout_ready=true WHERE id=$1',[uid(3100)]);
  await rejected(admin,'UPDATE order_items SET quantity=3 WHERE id=$1',[uid(9000)],/revisión/);
  await rejected(admin,'DELETE FROM order_items WHERE id=$1',[uid(9000)],/revisión/);
  await rejected(admin,"INSERT INTO order_items(id,order_id,product_id,quantity,unit_price,total_price,product_name) VALUES($1,$2,$3,1,100,100,'Sintético')",[uid(9001),uid(3100),uid(10)],/revisión/);
  await rejected(admin,'UPDATE orders SET checkout_ready=false WHERE id=$1',[uid(3100)],/revisión/);
  await rejected(admin,'DELETE FROM orders WHERE id=$1',[uid(3100)],/revisión/);
  await admin.query('BEGIN');assert.equal((await admin.query('UPDATE order_items SET quantity=quantity+1 WHERE order_id=$1',[uid(25)])).rowCount,1);await admin.query('ROLLBACK');
 });
 await check('exactly threshold qualifies only with a valid eligible service; invalid charged amount rejected',async()=>{
  await insert(3101,await resolve(),90000,0);
  await insert(3102,await resolve(),89999.99,240);
  await rejected(admin,...(()=>{const q=accepted;return ["INSERT INTO orders(id,order_number,email,status,payment_status,subtotal,total_amount,shipping_amount,shipping_snapshot) VALUES($1,$2,'fixture@example.invalid','pending','pending',90000,90000,0,$3)",[uid(3103),'INVALID-3103',JSON.stringify({configuration:q.snapshot,charged_shipping_ars:1,discounted_products_ars:90000})],/Importes/];})());
 });
 await check('later origin/price edits do not change confirmed orders; stale quote rejected',async()=>{
  const before=await scalar(admin,'SELECT to_jsonb(o) FROM orders o WHERE id=$1',[uid(3100)]);
  const oldQuote=await resolve();await admin.query('UPDATE shipping_manual_rates SET rate_ars=241 WHERE id=$1',[uid(501)]);
  assert.deepEqual(await scalar(admin,'SELECT to_jsonb(o) FROM orders o WHERE id=$1',[uid(3100)]),before);
  await rejected(admin,...(()=>["INSERT INTO orders(id,order_number,email,status,payment_status,subtotal,total_amount,shipping_amount,shipping_snapshot) VALUES($1,$2,'fixture@example.invalid','pending','pending',1000,1240,240,$3)",[uid(3110),'STALE-3110',JSON.stringify({configuration:oldQuote.snapshot,charged_shipping_ars:240,discounted_products_ars:1000})],/cotización/])());
  const concurrentQuote=await resolve();await a.query('BEGIN');await a.query('UPDATE shipping_manual_rates SET rate_ars=242 WHERE id=$1',[uid(501)]);
  const insertion=b.query("INSERT INTO orders(id,order_number,email,status,payment_status,subtotal,total_amount,shipping_amount,shipping_snapshot) VALUES($1,$2,'fixture@example.invalid','pending','pending',1000,1241,241,$3)",[uid(3111),'RACE-3111',JSON.stringify({configuration:concurrentQuote.snapshot,charged_shipping_ars:241,discounted_products_ars:1000})]).then(()=>({ok:true}),error=>({error}));
  for(let i=0;i<20;i++){if(await scalar(admin,'SELECT wait_event_type FROM pg_stat_activity WHERE pid=$1',[pidB])==='Lock')break;await new Promise(r=>setTimeout(r,50));}
  assert.equal(await scalar(admin,'SELECT wait_event_type FROM pg_stat_activity WHERE pid=$1',[pidB]),'Lock');await a.query('COMMIT');assert.match((await insertion).error.message,/cotización/);
  assert.equal(Number(await scalar(admin,'SELECT count(*) FROM orders WHERE id=$1',[uid(3111)])),0);
  await admin.query('UPDATE shipping_policy SET enabled=false,default_dispatch_point_id=NULL WHERE id=true');
  assert.deepEqual(await scalar(admin,'SELECT to_jsonb(o) FROM orders o WHERE id=$1',[uid(3100)]),before);assert.equal((await resolve()).rate_ars,null);
 });
};
