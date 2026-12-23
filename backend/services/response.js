const db = require('../config/db');
const { getRoute } = require('./routingService');
const { distanceKm } = require('../utils/geo');
const { getIO } = require('../socket');

const units = {
  AMBULANCE: ['ambulance','dispatch','ambulanceId','accidentId','accident'],
  FIRE_BRIGADE: ['fireBrigade','fireDispatch','fireBrigadeId','fireIncidentId','fireIncident'],
  POLICE: ['policeUnit','policeDispatch','policeUnitId','sosEventId','sosEvent']
};
const policies = {
  MEDICAL: ['AMBULANCE'], FIRE: ['FIRE_BRIGADE'], SAFETY: ['POLICE'],
  ACCIDENT: ['AMBULANCE'], MULTI: Object.keys(units)
};
function nextStatus(role, status) {
  const steps = ['ASSIGNED','EN_ROUTE','ON_SCENE'];
  if (role === 'AMBULANCE') steps.push('TRANSPORTING','AT_HOSPITAL');
  steps.push('COMPLETED');
  const i = steps.indexOf(['ACTIVE','ACCEPTED'].includes(status) ? 'ASSIGNED' : status);
  return i < 0 ? undefined : steps[i+1];
}
function notify(role, row) {
  const io = getIO();
  const target = io.to('admin').to('vehicle:' + row[units[role][2]]);
  if (row.hospitalId) target.to('hospital:' + row.hospitalId).emit('response:sync');
  else target.emit('response:sync');
}
function history(tx, role, row, status, location = {}) {
  return tx.statusHistory.create({data:{
    dispatchId:row.id, dispatchType:units[role][4], vehicleType:role,
    vehicleId:row[units[role][2]], status, ...location
  }});
}
async function rank(rows, site, outbound = false) {
  const distance = r => distanceKm(r.latitude,r.longitude,site.latitude,site.longitude);
  const nearby = rows.sort((a,b)=>distance(a)-distance(b)).slice(0,5);
  const ranked = await Promise.all(nearby.map(async r => {
    const [a,b] = outbound ? [site,r] : [r,site];
    const route = await getRoute({fromLat:a.latitude,fromLng:a.longitude,toLat:b.latitude,toLng:b.longitude});
    return {...r,route};
  }));
  return ranked.every(x=>Number.isFinite(x.route.durationSec))
    ? ranked.sort((a,b)=>a.route.durationSec-b.route.durationSec) : ranked;
}
function fields(route, prefix='route') {
  return { [prefix+'Provider']:route.provider, [prefix+'DistanceKm']:route.distanceKm,
    [prefix+'DurationSec']:route.durationSec, ...(route.geometry && {[prefix+'Geometry']:route.geometry}) };
}
async function assign(site) {
  const roles = policies[site.emergencyType];
  const plans = await Promise.all(roles.map(async role => {
    const [model,table,key,fk] = units[role];
    const vehicles = await db[model].findMany({where:{status:{equals:'AVAILABLE',mode:'insensitive'}}});
    return {role,model,table,key,fk,candidates:await rank(vehicles,site)};
  }));
  const hospitals = roles.includes('AMBULANCE')
    ? await rank(await db.hospital.findMany({where:{beds:{gt:0}}}),site,true) : [];
  const results = await db.$transaction(async tx => {
    await tx.$queryRawUnsafe('SELECT id FROM "SOSEvent" WHERE id = $1 FOR UPDATE',site.id);
    const current = await tx.sOSEvent.findUniqueOrThrow({where:{id:site.id}});
    if (!['CONFIRMED','QUEUED','DISPATCHED'].includes(current.status)) return [];
    const rows = [];
    for (const {role,model,table,key,fk,candidates} of plans) {
      const where = {[fk]:site.id};
      const old = await tx[table].findUnique({where});
      if (old && old.status !== 'WAITING') {
        rows.push({role,row:old});
        continue;
      }
      if (role==='AMBULANCE' && !hospitals.length) continue;
      for (const v of candidates) {
        const reserved = await tx[model].updateMany({where:{id:v.id,status:v.status},data:{status:'ASSIGNED'}});
        if (!reserved.count) continue;
        const data = {[key]:v.id,status:'ASSIGNED',...fields(v.route)};
        if (role==='AMBULANCE') {
          let destination;
          for (const h of hospitals) {
            const bed = await tx.hospital.updateMany({where:{id:h.id,beds:{gt:0}},data:{beds:{decrement:1}}});
            if (bed.count) { destination=h; break; }
          }
          if (!destination) {
            await tx[model].update({where:{id:v.id},data:{status:v.status}});
            break;
          }
          Object.assign(data,{hospitalId:destination.id},fields(destination.route,'hospitalRoute'));
        }
        if (role!=='POLICE') {
          const {id,latitude,longitude,severity} = site;
          await tx[units[role][4]].upsert({where:{id},update:{},create:{
            id,latitude,longitude,severity,detectedBy:'SOS',confidence:site.confidence
          }});
        }
        const row = old ? await tx[table].update({where,data:{...data,routeGeometry:v.route.geometry??require('@prisma/client').Prisma.DbNull,
            ...(role==='AMBULANCE' && !data.hospitalRouteGeometry && {hospitalRouteGeometry:require('@prisma/client').Prisma.DbNull}),reassignCount:{increment:1},startTime:new Date()}})
          : await tx[table].create({data:{...where,...data}});
        await history(tx,role,row,'ASSIGNED');
        rows.push({role,row});
        break;
      }
    }
    await tx.sOSEvent.update({where:{id:site.id},data:{status:rows.length===roles.length?'DISPATCHED':'QUEUED'}});
    return rows;
  });
  for (const {role,row} of results) notify(role,row);
  return results.map(({role})=>role);
}
let busy = false;
async function drain() {
  if (busy) return;
  busy=true;
  try {
    const pending = await db.sOSEvent.findMany({where:{status:'QUEUED',responseManaged:true},orderBy:{createdAt:'asc'}});
    for (const site of pending) await assign(site);
  } catch (err) { console.error('Response queue:',err.code || err.name); }
  finally { busy=false; }
}
module.exports = {units,policies,assign,notify,history,nextStatus,drain};
