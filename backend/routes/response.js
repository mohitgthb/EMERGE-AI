const router = require('express').Router();
const fs = require('node:fs/promises');
const path = require('node:path');
const axios = require('axios');
const FormData = require('form-data');
const db = require('../config/db');
const classify = require('../services/classification');
const { units, policies, assign, notify, history, nextStatus, drain } = require('../services/response');
const { requireRole } = require('../middleware/auth');
const admin = requireRole('ADMIN');
const { getIO } = require('../socket');
const { createHash } = require('node:crypto');

async function report(req,res) {
  if (!req.file) return res.status(400).json({message:'Photo required'});
  const file = path.join(__dirname,'../uploads',req.file.filename);
  const image = await fs.readFile(file);
  const fingerprint = createHash('sha256').update(image).digest('hex');
  const latitude = Number(req.body.latitude), longitude = Number(req.body.longitude);
  const hint = req.body.emergencyType || 'ACCIDENT';
  if (!['ACCIDENT','FIRE','SAFETY','MEDICAL','MULTI'].includes(hint)) return res.sendStatus(400);
  const form = new FormData();
  form.append('file',image,req.file.filename);
  let result, severity='UNKNOWN';
  try {
    const url = process.env.AI_API_URL || process.env.AI_SERVICE_URL || 'http://127.0.0.1:8000';
    const {data} = await axios.post(url+'/analyze',form,{headers:form.getHeaders(),timeout:20000});
    result=classify(data);
    if (typeof data.severity==='string') severity=data.severity.slice(0,32);
  } catch (err) {
    if (err.response?.status===400) return res.status(400).json({message:'Invalid image'});
  }
  const confirmed = result && result.confidence>=0.8 && result.event_type===hint;
  const emergencyType = confirmed && hint==='ACCIDENT' && process.env.SOS_MULTI_AGENCY==='true' ? 'MULTI' : hint;
  const site = await db.$transaction(async tx=>{
    await tx.$queryRawUnsafe('SELECT hashtext($1) AS key FROM pg_advisory_xact_lock(hashtext($1))',fingerprint);
    const duplicate = await tx.sOSEvent.findFirst({where:{deviceFingerprint:fingerprint,
      latitude:{gte:latitude-.001,lte:latitude+.001}, longitude:{gte:longitude-.001,lte:longitude+.001},
      createdAt:{gte:new Date(Date.now()-120000)}}});
    if (duplicate) return duplicate;
    return tx.sOSEvent.create({data:{latitude,longitude,emergencyType,severity,responseManaged:true,
      confidence:result?.confidence,deviceFingerprint:fingerprint,imageUrl:'/uploads/'+req.file.filename,
      isVerified:!!confirmed,verificationMethod:confirmed?'AI':null,status:confirmed?'QUEUED':'PENDING'}});
  });
  const duplicate=site.imageUrl!=='/uploads/'+req.file.filename;
  if (duplicate) await fs.unlink(file).catch(()=>{});
  if (!duplicate && confirmed) await assign(site).catch(e=>console.warn('Queued',e.code));
  getIO().to('admin').emit('response:sync');
  const {id,status,confidence} = await db.sOSEvent.findUniqueOrThrow({where:{id:site.id}});
  res.status(duplicate?200:201).json({id,status,duplicate,confidence});
}

router.get('/health',admin,async(req,res)=>{
  const url=process.env.AI_API_URL || process.env.AI_SERVICE_URL || 'http://127.0.0.1:8000';
  const ai=await axios.get(url+'/health',{timeout:3000}).then(r=>r.data.model_loaded===true,()=>false);
  res.json({ai,queued:await db.sOSEvent.count({where:{responseManaged:true,status:'QUEUED'}})});
});
router.post('/availability/:role/:id',admin,async(req,res)=>{
  const {role,id}=req.params;
  if (!Object.hasOwn(units,role)) return res.sendStatus(400);
  const changed=await db[units[role][0]].updateMany({where:{id,status:'UNAVAILABLE'},data:{status:'AVAILABLE'}});
  if (!changed.count) return res.sendStatus(409);
  getIO().to('admin').emit('response:sync');
  void drain();
  res.sendStatus(204);
});
router.get('/capacity',async(req,res)=>{
  const op=req.operator;
  if (op.role!=='ADMIN' && !(op.role==='HOSPITAL' && op.hospitalId)) return res.sendStatus(403);
  res.json(await db.hospital.findMany({where:op.role==='ADMIN'?{}:{id:op.hospitalId},orderBy:{name:'asc'}}));
});
router.post('/capacity/:id',async(req,res)=>{
  const {id}=req.params;
  const op=req.operator;
  if (op.role!=='ADMIN' && !(op.role==='HOSPITAL' && op.hospitalId===id)) return res.sendStatus(403);
  const {beds,updatedAt}=req.body||{};
  if (!Number.isInteger(beds)||beds<0||beds>100000||typeof updatedAt!=='string'||!Number.isFinite(Date.parse(updatedAt))) return res.sendStatus(400);
  const updated=await db.hospital.updateMany({where:{id,updatedAt:new Date(updatedAt)},data:{beds}});
  if (!updated.count) return res.sendStatus(409);
  getIO().to('admin').to('hospital:'+id).emit('response:sync');
  if (beds) void drain();
  res.sendStatus(204);
});
router.get('/reviews',admin,async(req,res)=>res.json(await db.sOSEvent.findMany({
  where:{responseManaged:true,status:{in:['PENDING','QUEUED']}},orderBy:{createdAt:'asc'},
  select:{id:true,latitude:true,longitude:true,emergencyType:true,severity:true,imageUrl:true,confidence:true,status:true}
})));
router.post('/reviews/:id',admin,async(req,res)=>{
  const emergencyType=req.body?.emergencyType;
  if (!Object.hasOwn(policies,emergencyType) && emergencyType!=='REJECT') return res.sendStatus(400);
  const accepted=emergencyType!=='REJECT';
  const changed=await db.sOSEvent.updateMany({where:{id:req.params.id,responseManaged:true,status:'PENDING'},
    data:{verificationMethod:'MANUAL',isVerified:accepted,...(accepted?{emergencyType,status:'QUEUED'}:{status:'REJECTED'})}});
  if (!changed.count) return res.sendStatus(409);
  if (accepted) await assign(await db.sOSEvent.findUniqueOrThrow({where:{id:req.params.id}}));
  getIO().to('admin').emit('response:sync');
  res.sendStatus(204);
});

function scope(op,role,key) {
  if (op.role==='ADMIN') return {};
  if (op.role==='HOSPITAL' && op.hospitalId && role==='AMBULANCE') return {hospitalId:op.hospitalId};
  if (op.role===role && op.vehicleId) return {[key]:op.vehicleId};
  return null;
}
router.get('/',async(req,res)=>{
  const simulations=require('../services/demoSimulationService').getActiveSimulations().simulations;
  const rows=[];
  for (const [role,[model,table,key,fk,incident]] of Object.entries(units)) {
    const where=scope(req.operator,role,key);
    if (!where) continue;
    const list=await db[table].findMany({where:{...where,status:{not:'WAITING'}},
      include:{[model]:true,[incident]:{select:{id:true,latitude:true,longitude:true,severity:true}},
        ...(role==='AMBULANCE' && {hospital:true})},orderBy:{startTime:'desc'}});
    for (const r of list) {
      // A former destination must not retain access to subsequent vehicle locations.
      if (req.operator.role==='HOSPITAL' && !nextStatus(role,r.status)) continue;
      rows.push({simulated:simulations.some(s=>s.dispatchId===r.id),id:r.id,status:r.status,startTime:r.startTime,role,unit:r[model],site:r[incident],
        hospital:r.hospital,routeGeometry:r.routeGeometry,hospitalRouteGeometry:r.hospitalRouteGeometry,
        routeDurationSec:r.routeDurationSec,hospitalRouteDurationSec:r.hospitalRouteDurationSec,
        next:nextStatus(role,r.status)});
    }
  }
  res.json(rows);
});
router.post('/:role/:id',async(req,res)=>{
  const {role,id}=req.params;
  if (!Object.hasOwn(units,role)) return res.sendStatus(400);
  const [model,table,key,fk]=units[role];
  const where=scope(req.operator,role,key);
  if (!where) return res.sendStatus(403);
  const {status,latitude,longitude}=req.body||{};
  const gps=status==='GPS';
  if (gps && (!Number.isFinite(latitude)||!Number.isFinite(longitude)||Math.abs(latitude)>90||Math.abs(longitude)>180)) return res.sendStatus(400);
  if (gps && require('../services/demoSimulationService').getActiveSimulations().simulations.some(s=>s.dispatchId===id)) return res.sendStatus(409);
  const row = await db.$transaction(async tx=>{
    const r=await tx[table].findFirst({where:{id,...where}});
    if (!r || !nextStatus(role,r.status)) return;
    const handover=role==='AMBULANCE' && r.status==='AT_HOSPITAL';
    if (req.operator.role!=='ADMIN' && (req.operator.role==='HOSPITAL' ? !handover || status!=='COMPLETED' : handover && !gps)) return;
    const replace=status==='UNAVAILABLE' && ['ASSIGNED','EN_ROUTE'].includes(r.status);
    if (replace && !await tx.sOSEvent.findFirst({where:{id:r[fk],responseManaged:true}})) return;
    if (!gps && !replace && nextStatus(role,r.status)!==status) return;
    const done=status==='COMPLETED';
    const changed=await tx[table].updateMany({where:{id,[key]:r[key],status:r.status},
      data:{status:gps?r.status:replace?'WAITING':status,...(done && {endtime:new Date()})}});
    if (!changed.count) return;
    const location=gps?{latitude,longitude}:{};
    await tx[model].update({where:{id:r[key]},data:gps?location:{status:done?'AVAILABLE':status}});
    await history(tx,role,r,status,location);
    if (replace) {
      await tx.sOSEvent.update({where:{id:r[fk],responseManaged:true},data:{status:'QUEUED'}});
      if (r.hospitalId) await tx.hospital.update({where:{id:r.hospitalId},data:{beds:{increment:1}}});
    }
    if (done) {
      const site=await tx.sOSEvent.findFirst({where:{id:r[fk],responseManaged:true,status:'DISPATCHED'}});
      if (site) {
        await tx.$queryRawUnsafe('SELECT id FROM "SOSEvent" WHERE id = $1 FOR UPDATE',site.id);
        const statuses=await Promise.all(policies[site.emergencyType].map(service=>{
          const [,dispatch,,incident]=units[service];
          return tx[dispatch].findUnique({where:{[incident]:site.id},select:{status:true}});
        }));
        if (statuses.every(d=>d?.status==='COMPLETED')) await tx.sOSEvent.update({where:{id:site.id},data:{status:'COMPLETED'}});
      }
    }
    return r;
  });
  if (!row) return res.sendStatus(409);
  notify(role,row);
  if (['UNAVAILABLE','COMPLETED'].includes(status)) void drain();
  res.sendStatus(204);
});
module.exports={router,report};

