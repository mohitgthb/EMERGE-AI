const test = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { once } = require('node:events');

test('isolated SOS review, multi-service dispatch, GPS and handover', {skip:process.env.RESPONSE_TEST !== '1',timeout:60000},async t=>{
  require('dotenv').config();
  process.env.JWT_SECRET=randomBytes(32).toString('hex');
  process.env.AI_API_URL=process.env.OSRM_BASE_URL='http://127.0.0.1:1';
  const db=await require('./isolated.cjs')(fn=>t.after(fn));
  const server=require('../server');
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const url='http://127.0.0.1:'+server.address().port;
  t.after(async()=>{await require('../socket').getIO().close();await db.$disconnect();});
  const {units,assign}=require('../services/response');
  const coords={latitude:18,longitude:73};
  const password=randomBytes(10).toString('hex');
  const hash=await require('bcrypt').hash(password,4);
  const tokens={};
  async function call(role,route,body,status=200){
    const r=await fetch(url+'/api/'+route,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+tokens[role],'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
    assert.equal(r.status,status,role+' '+route+' '+r.status);
    return r.status===200?r.json():null;
  }
  for (const role of ['ADMIN','HOSPITAL',...Object.keys(units)]) {
    const data={role,operatorId:role,password:hash,name:role};
    let route='login', fields={operatorId:role,admin:true};
    if (role==='HOSPITAL') {
      data.hospitalId=(await db.hospital.create({data:{...coords,name:'Test',beds:2}})).id;
      route='hospital-login'; fields={hospitalName:'Test'};
    } else if (units[role]) {
      data.vehicleId=(await db[units[role][0]].create({data:{...coords,vehicleNo:role,status:'AVAILABLE'}})).id;
      route='vehicle-login'; fields={vehicleNo:role,role};
    }
    await db.operator.create({data});
    const login=await call(null,'auth/'+route,{...fields,password});
    assert.equal(login.operator.role,role);
    tokens[role]=login.token;
  }
  await call(null,'auth/vehicle-login',{vehicleNo:'AMBULANCE',role:'POLICE',password},401);
  await call('POLICE','responses/reviews',null,403);
  await db.ambulance.create({data:{...coords,latitude:19,vehicleNo:'spare',status:'AVAILABLE'}});
  const io=require('../../frontend/node_modules/socket.io-client').io;
  const hospital=io(url,{auth:{token:tokens.HOSPITAL}});
  const guest=io(url,{reconnection:false});
  t.after(()=>{hospital.close();guest.close()});
  await Promise.all([once(hospital,'connect'),once(guest,'connect_error')]);
  const form=new FormData();
  for (const [key,val] of Object.entries(coords)) form.set(key,String(val));
  form.set('emergencyImage',new Blob([fs.readFileSync('../model/inference/test_image.jpg')]),'sample.jpg');
  const send=()=>fetch(url+'/api/sos/verify',{method:'POST',body:form}).then(r=>r.json());
  const report=await send();
  assert.equal(report.status,'PENDING');
  const site=await db.sOSEvent.findUniqueOrThrow({where:{id:report.id}});
  t.after(()=>fs.promises.unlink(path.join(__dirname,'..',site.imageUrl)));
  assert.equal((await send()).id,site.id);
  assert.equal(await db.dispatch.count(),0);
  const notified=once(hospital,'response:sync');
  await call('ADMIN','responses/reviews/'+site.id,{emergencyType:'MULTI'},204);
  await notified;
  const current=await db.sOSEvent.findUniqueOrThrow({where:{id:site.id}});
  await Promise.all([assign(current),assign(current)]);
  assert.equal((await call('ADMIN','responses')).length,3);
  assert.equal((await call('HOSPITAL','responses')).length,1);
  for (const role of Object.keys(units)){
    const rows=await call(role,'responses');
    assert.equal(rows.length,1);
    const [job]=rows;
    assert.equal(job.unit.vehicleNo,role);
    assert.equal(job.site.id,site.id);
    const route='responses/'+role+'/'+job.id;
    await call('HOSPITAL',route,{status:'GPS',...coords},role==='AMBULANCE'?409:403);
    await call(role,route,{status:'GPS',...coords,latitude:18.1},204);
    if (role==='AMBULANCE') assert.equal((await call('HOSPITAL','responses'))[0].unit.latitude,18.1);
    for (const status of ['EN_ROUTE','ON_SCENE',...(role==='AMBULANCE'?['TRANSPORTING','AT_HOSPITAL']:[]),'COMPLETED']){
      await call(status==='COMPLETED'&&role==='AMBULANCE'?'HOSPITAL':role,route,{status},204);
    }
  }
  assert.equal(await db.ambulance.count({where:{status:'AVAILABLE'}}),2);
  assert.equal((await db.sOSEvent.findUniqueOrThrow({where:{id:site.id}})).status,'COMPLETED');
  assert.equal((await call('HOSPITAL','responses')).length,0);
  const [capacity]=await call('HOSPITAL','responses/capacity');
  assert.equal(capacity.beds,1);
  await call('POLICE','responses/capacity/'+capacity.id,{beds:5,updatedAt:capacity.updatedAt},403);
  await call('HOSPITAL','responses/capacity/'+capacity.id,{beds:2,updatedAt:capacity.updatedAt},204);
  await call('HOSPITAL','responses/capacity/'+capacity.id,{beds:3,updatedAt:capacity.updatedAt},409);
  const other=await db.sOSEvent.create({data:{...coords,responseManaged:true,emergencyType:'SAFETY',status:'QUEUED'}});
  await assign(other);
  const police=await db.policeDispatch.findUniqueOrThrow({where:{sosEventId:other.id}});
  await call('POLICE','responses/POLICE/'+police.id,{status:'UNAVAILABLE'},204);
  assert.deepEqual(await assign(other),[]);
  await db.policeUnit.create({data:{...coords,vehicleNo:'replacement',status:'AVAILABLE'}});
  await assign(other);
  assert.equal((await db.policeDispatch.findUniqueOrThrow({where:{id:police.id}})).reassignCount,1);
  if (process.env.LIVE_MODEL==='1') {
    process.env.AI_API_URL='http://127.0.0.1:8000';
    process.env.SOS_MULTI_AGENCY='false';
    form.set('latitude','18.2');
    const prediction=await send();
    const incident=await db.sOSEvent.findUniqueOrThrow({where:{id:prediction.id}});
    t.after(()=>fs.promises.unlink(path.join(__dirname,'..',incident.imageUrl)));
    assert.equal(incident.verificationMethod,'AI');
    assert.equal(prediction.status,'DISPATCHED');
    assert.ok(prediction.confidence>=0.8);
    assert.equal(await db.dispatch.count({where:{accidentId:incident.id}}),1);
    assert.equal(await db.fireDispatch.count({where:{fireIncidentId:incident.id}}),0);
    console.log('Live image inference and automatic ambulance assignment passed');
  }
});
