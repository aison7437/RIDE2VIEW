'use client';
import { useState } from 'react';
type Role='agent'|'driver';
const agentKinds=['identity','agency'] as const;
const driverKinds=['identity','selfie','licence','permit','registration','insurance','inspection'] as const;
async function fileBase64(file:File){
 const bytes=new Uint8Array(await file.arrayBuffer());let binary='';
 for(let i=0;i<bytes.length;i+=0x8000)binary+=String.fromCharCode(...bytes.subarray(i,i+0x8000));
 return btoa(binary);
}
export default function WorkspaceOnboarding({role,accountId}:{role:Role;accountId:string}){
 const [profile,setProfile]=useState({legalName:'',phone:'',agencyName:'',registrationNumber:'',plate:'',make:'',model:'',licenceNumber:'',capacity:'4',gender:'undisclosed'});
 const [files,setFiles]=useState<Record<string,File|null>>({});
 const [expiry,setExpiry]=useState('');
 const [message,setMessage]=useState('Complete the required profile and evidence submission. Elevated permissions remain disabled until an administrator approves the evidence.');
 const [busy,setBusy]=useState(false);
 const headers={'x-r2v-workspace':role};
 async function call(path:string,method:string,body?:unknown){
  const r=await fetch(path,{method,credentials:'same-origin',headers:{...headers,...(body===undefined?{}:{'content-type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)});
  const data=await r.json();if(!r.ok)throw new Error(data.error||'Request failed');return data;
 }
 async function submit(event:React.FormEvent<HTMLFormElement>){
  event.preventDefault();if(busy)return;setBusy(true);setMessage('');
  try{
   if(role==='agent'){
    await call('/api/agent/profile','PUT',{legalName:profile.legalName,phone:profile.phone,agencyName:profile.agencyName,registrationNumber:profile.registrationNumber});
    for(const kind of agentKinds){
     const file=files[kind];if(!file)throw new Error('Attach both identity and agency evidence.');
     if(file.size>2*1024*1024)throw new Error('Each document must be 2 MiB or smaller.');
     const saved=await call('/api/supply/documents','POST',{kind,name:file.name,mime:file.type,data:await fileBase64(file)});
     await call('/api/supply/checks/'+kind+'/'+encodeURIComponent(accountId)+'/submit','POST',{documentIds:[saved.id]});
    }
   }else{
    if(!expiry||!Number.isFinite(Date.parse(expiry))||Date.parse(expiry)<=Date.now())throw new Error('Enter a future document expiry date.');
    const current=await call('/api/driver/profile','GET');
    await call('/api/driver/profile','PUT',{revision:current.revision,legalName:profile.legalName,phone:profile.phone,plate:profile.plate,make:profile.make,model:profile.model,licenceNumber:profile.licenceNumber,capacity:Number(profile.capacity),gender:profile.gender});
    const ids:string[]=[];
    for(const kind of driverKinds){
     const file=files[kind];if(!file)throw new Error('Attach every required driver document.');
     if(file.size>2*1024*1024)throw new Error('Each document must be 2 MiB or smaller.');
     const saved=await call('/api/mobility/documents','POST',{kind,name:file.name,mime:file.type,data:await fileBase64(file),expiresAt:new Date(expiry).toISOString()});
     ids.push(saved.id);
    }
    await call('/api/mobility/checks/driver/submit','POST',{adultConfirmed:true,documentIds:ids});
   }
   setMessage('Evidence submitted. The workspace remains pending until the relevant verification reviews and role approval are complete.');
  }catch(e){setMessage(e instanceof Error?e.message:'Submission failed');}
  finally{setBusy(false);}
 }
 const kinds=role==='agent'?agentKinds:driverKinds;
 return <section className="workspace-data"><h2>{role==='agent'?'Agent verification':'Driver verification'}</h2>
  <p>Workspace access is pending. Complete the submission below. Approval does not bypass property or driver eligibility checks.</p>
  <form onSubmit={submit} className="workspace-onboarding">
   <label>Legal name<input required maxLength={100} value={profile.legalName} onChange={e=>setProfile(p=>({...p,legalName:e.target.value}))}/></label>
   <label>Phone<input required maxLength={40} value={profile.phone} onChange={e=>setProfile(p=>({...p,phone:e.target.value}))}/></label>
   {role==='agent'?<>
    <label>Agency name<input required maxLength={160} value={profile.agencyName} onChange={e=>setProfile(p=>({...p,agencyName:e.target.value}))}/></label>
    <label>Agency registration number<input required maxLength={100} value={profile.registrationNumber} onChange={e=>setProfile(p=>({...p,registrationNumber:e.target.value}))}/></label>
   </>:<>
    <label>Vehicle registration plate<input required maxLength={40} value={profile.plate} onChange={e=>setProfile(p=>({...p,plate:e.target.value}))}/></label>
    <label>Vehicle make<input required maxLength={60} value={profile.make} onChange={e=>setProfile(p=>({...p,make:e.target.value}))}/></label>
    <label>Vehicle model<input required maxLength={60} value={profile.model} onChange={e=>setProfile(p=>({...p,model:e.target.value}))}/></label>
    <label>Driving licence number<input required maxLength={80} value={profile.licenceNumber} onChange={e=>setProfile(p=>({...p,licenceNumber:e.target.value}))}/></label>
    <label>Passenger capacity<input required type="number" min="1" max="8" value={profile.capacity} onChange={e=>setProfile(p=>({...p,capacity:e.target.value}))}/></label>
    <label>Gender declaration<select value={profile.gender} onChange={e=>setProfile(p=>({...p,gender:e.target.value}))}><option value="undisclosed">Undisclosed</option><option value="female">Female</option><option value="male">Male</option></select></label>
    <label>Expiry date used for uploaded evidence<input required type="date" value={expiry} onChange={e=>setExpiry(e.target.value)}/></label>
   </>}
   <h3>Required evidence</h3>
   {kinds.map(kind=><label key={kind}>{kind.replaceAll('_',' ')} document<input required type="file" accept="application/pdf,image/png,image/jpeg" onChange={e=>setFiles(p=>({...p,[kind]:e.target.files?.[0]||null}))}/></label>)}
   <button type="submit" disabled={busy}>{busy?'Submitting…':'Submit verification evidence'}</button>
  </form>
  <p role="status">{message}</p>
 </section>;
}
