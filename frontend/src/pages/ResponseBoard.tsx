import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { RouteMapLayer } from '@/components/RouteMapLayer';
import type { GeoJSONLineString } from '@/types';
import { Button } from '@/components/ui/button';
import api from '@/services/api';
import { getSocket } from '@/services/socket';
import { useAuthStore } from '@/stores/authStore';

type Point = {latitude:number; longitude:number};
type Job = {simulated:boolean;routeGeometry?:GeoJSONLineString; hospitalRouteGeometry?:GeoJSONLineString; id:string; role:string; status:string; next?:string; startTime:string;
  unit:Point & {vehicleNo:string}; site:Point & {id:string; severity:string};
  hospital?:Point & {name:string; beds:number}; routeDurationSec:number; hospitalRouteDurationSec:number};
type Review = Point & {id:string; emergencyType:string; confidence:number|null; status:string; imageUrl:string};
const coordinates=(p:Point)=>p.latitude+', '+p.longitude;
const navigation=(p:Point)=>'https://www.google.com/maps/dir/?api=1&destination='+encodeURIComponent(coordinates(p));

export default function ResponseBoard(){
  const {operator,logout}=useAuthStore();
  const admin=operator?.role==='ADMIN', hospital=operator?.role==='HOSPITAL';
  const cache=useQueryClient();
  const [gps,setGps]=useState('');
  const [error,setError]=useState('');
  const [filter,setFilter]=useState('');
  const capacity=useQuery({queryKey:['response','capacity',operator?.id],enabled:admin||hospital,
    queryFn:async()=> (await api.get<Array<{id:string;name:string;beds:number;updatedAt:string}>>('/responses/capacity')).data});
  const health=useQuery({queryKey:['response','health'],enabled:admin,refetchInterval:30000,
    queryFn:async()=> (await api.get<{ai:boolean;queued:number}>('/responses/health')).data});
  const fleet=useQuery({queryKey:['response','unavailable'],enabled:admin,
    queryFn:async()=> (await Promise.all(['ambulances','fire-brigades','police'].map(async (path,i)=>{
      const result=await api.get<Array<{vehicleNo:string;id:string;status:string}>>('/'+path);
      return result.data.filter(v=>v.status==='UNAVAILABLE').map(v=>({...v,role:['AMBULANCE','FIRE_BRIGADE','POLICE'][i]}));
    }))).flat()});
  const jobs=useQuery({queryKey:['response',operator?.id],queryFn:async()=> (await api.get<Job[]>('/responses')).data,refetchInterval:30000});
  const reviews=useQuery({queryKey:['response','reviews',operator?.id],enabled:admin,queryFn:async()=> (await api.get<Review[]>('/responses/reviews')).data,refetchInterval:30000});
  useEffect(()=>{
    const socket=getSocket();
    const sync=()=>{void cache.invalidateQueries({queryKey:['response']});};
    socket.on('connect',sync).on('response:sync',sync);
    return ()=>{socket.off('connect',sync).off('response:sync',sync);};
  },[cache,operator]);
  useEffect(()=>{
    if (!gps) return;
    if (!navigator.geolocation) {setError('GPS unavailable');setGps('');return;}
    const watch=navigator.geolocation.watchPosition(({coords})=>{
      api.post(gps,{status:'GPS',latitude:coords.latitude,longitude:coords.longitude})
        .catch(()=>{setGps('');setError('GPS update failed');});
    },()=>{setGps('');setError('Location permission required');},{enableHighAccuracy:true});
    return ()=>navigator.geolocation.clearWatch(watch);
  },[gps]);
  async function submit(url:string,data:object){
    setError('');
    try {await api.post(url,data);setGps('');}
    catch {setError('Update declined. Check current status and permissions.');}
    await cache.invalidateQueries({queryKey:['response']});
  }
  const rows=jobs.data||[];
  return <section className="max-w-6xl mx-auto p-5 space-y-4">
    <div className="flex gap-4 justify-between items-center">
      <h1 className="font-bold text-xl">{operator?.role.replace('_',' ')} - {operator?.name}</h1>
      <Button variant="outline" onClick={logout}>Sign out</Button>
    </div>
    {(error||jobs.isError||reviews.isError)&&<p role="alert">{error||'Cannot load assignments'}</p>}
    {admin && <div className="flex flex-wrap gap-3">
      <span>API and database {health.data?'connected':'checking'} / AI {health.data?.ai?'ready':'unconfirmed'} / Waiting for units {health.data?.queued??'...'}</span>
      {fleet.data?.map(v=><Button variant="outline" key={v.id} onClick={()=>submit('/responses/availability/'+v.role+'/'+v.id,{})}>Restore {v.vehicleNo}</Button>)}
    </div>}
    {(hospital||admin) && <details open={hospital}><summary>Available beds</summary>
      {capacity.data?.map(h=><form key={h.id+h.updatedAt} className="flex gap-3 items-center flex-wrap py-2" onSubmit={e=>{
        e.preventDefault();
        submit('/responses/capacity/'+h.id,{beds:Number(new FormData(e.currentTarget).get('beds')),updatedAt:h.updatedAt});
      }}>
        <label>{h.name} <input className="bg-background rounded border p-2" name="beds" type="number" required min="0" max="100000" defaultValue={h.beds}/></label>
        <Button variant="outline">Update availability</Button>
      </form>)}
    </details>}
    {admin && reviews.data?.map(r=><article className="border rounded-lg p-4 space-y-3" key={r.id}>
      <strong>{r.status} - {r.emergencyType}</strong> - {coordinates(r)} - Confidence {r.confidence??'unknown'}
      <p className="break-all">{r.id}</p>
      <a className="underline" target="_blank" rel="noreferrer" href={api.defaults.baseURL?.replace(/\/api$/,'')+r.imageUrl}>Review photo</a>
      {r.status==='PENDING' && <div className="flex gap-2 flex-wrap">{['ACCIDENT','MULTI','FIRE','MEDICAL','SAFETY','REJECT'].map(emergencyType=>
        <Button key={emergencyType} onClick={()=>submit('/responses/reviews/'+r.id,{emergencyType})}>{emergencyType}</Button>)}</div>}
    </article>)}
    <input className="bg-background p-2 rounded border w-full" placeholder="Filter by service, vehicle, status or reference" value={filter} onChange={e=>setFilter(e.target.value)}/>
    {['Assignments','History'].map(group=><div key={group}>
      <h2 className="my-3 font-semibold">{group}</h2>
      <div className="grid md:grid-cols-2 gap-4">
      {rows.filter(r=>(group==='Assignments')===!!r.next && [r.role,r.status,r.unit.vehicleNo,r.site.id].join(' ').includes(filter.toUpperCase()) ||
        (group==='Assignments')===!!r.next && r.site.id.includes(filter)).map(r=>{
        const path='/responses/'+r.role+'/'+r.id;
        const delivery=r.status==='AT_HOSPITAL';
        return <article className="bg-card rounded-xl border p-4 space-y-2 text-sm" key={r.id}>
          <strong>{r.unit.vehicleNo} - {r.status} - {r.site.severity}</strong>
          <p className="break-all">{r.site.id} - {new Date(r.startTime).toLocaleString()}</p>
          <p>{r.simulated?'Simulated movement':'Last recorded unit location'} - {coordinates(r.unit)}</p>
          <a className="block underline" href={navigation(r.site)} target="_blank" rel="noreferrer">Incident - {coordinates(r.site)} {r.routeDurationSec!=null && ' - '+Math.ceil(r.routeDurationSec/60)+' min at assignment'}</a>
          {r.hospital && <a className="block underline" href={navigation(r.hospital)} target="_blank" rel="noreferrer">{r.hospital.name} - {r.hospital.beds} beds available {r.hospitalRouteDurationSec!=null && ' - '+Math.ceil(r.hospitalRouteDurationSec/60)+' min from scene'}</a>}
          {r.next && !admin && <RouteMapLayer height="260px" center={[r.site.latitude,r.site.longitude]}
            vehicles={[{id:r.id,lat:r.unit.latitude,lng:r.unit.longitude,type:r.role.toLowerCase() as 'ambulance'|'police'|'fire_brigade',label:r.unit.vehicleNo,vehicleNo:r.unit.vehicleNo,status:r.status}]}
            incidents={[{id:r.site.id,lat:r.site.latitude,lng:r.site.longitude,type:r.role,label:'Incident',severity:r.site.severity}]}
            hospitals={r.hospital?[{id:r.id,lat:r.hospital.latitude,lng:r.hospital.longitude,name:r.hospital.name,beds:r.hospital.beds}]:[]}
            routes={[{id:r.id,label:'To incident',geometry:r.routeGeometry??null,color:'#3b82f6'},
              {id:r.id+'-hospital',label:'To hospital',geometry:r.hospitalRouteGeometry??null,color:'#16a34a'}]}/>}
          {r.next && <div className="flex gap-2 flex-wrap">
            {(admin||hospital===delivery)&&<Button onClick={()=>submit(path,{status:r.next})}>{delivery?'Confirm handover':r.next}</Button>}
            {!hospital && ['ASSIGNED','EN_ROUTE'].includes(r.status)&&<Button variant="outline" onClick={()=>submit(path,{status:'UNAVAILABLE'})}>Reassign</Button>}
            {!hospital&&!admin&&!r.simulated&&<Button variant="outline" onClick={()=>setGps(gps?'':path)}>{gps===path?'Stop GPS':'Share GPS'}</Button>}
          </div>}
        </article>;
      })}
      </div>
    </div>)}
  </section>;
}
