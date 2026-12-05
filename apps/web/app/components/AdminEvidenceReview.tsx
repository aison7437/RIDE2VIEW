'use client';
import { useCallback, useEffect, useState } from 'react';
type SupplyReview={kind:string;target_id:string;status:string;revision:number;documents:Array<{id:string;name:string;kind:string;mime:string}>;profile?:{legal_name?:string;agency_name?:string;registration_number?:string}};
type MobilityReview={subject_id:string;kind:string;status:string;revision:number;account?:{name?:string;email?:string};documents:Array<{id:string;kind:string;name:string;expires_at:string}>;profile?:Record<string,unknown>};
export default function AdminEvidenceReview(){
 const [supply,setSupply]=useState<SupplyReview[]>([]),[mobility,setMobility]=useState<MobilityReview[]>([]);
 const [expiry,setExpiry]=useState(''),[message,setMessage]=useState('Loading verification queues…'),[busy,setBusy]=useState<string|null>(null);
 const load=useCallback(async()=>{
  const headers={'x-r2v-workspace':'admin'};
  const [s,m]=await Promise.all([
   fetch('/api/admin/supply-reviews',{credentials:'same-origin',cache:'no-store',headers}),
   fetch('/api/mobility/dashboard',{credentials:'same-origin',cache:'no-store',headers})
  ]);
  const sd=await s.json(),md=await m.json();
  if(!s.ok)throw new Error(sd.error||'Unable to load agent verification queue');
  if(!m.ok)throw new Error(md.error||'Unable to load driver verification queue');
  setSupply((sd.reviews||[]).filter((x:SupplyReview)=>x.status==='PENDING'&&['identity','agency'].includes(x.kind)));
  setMobility((md.reviews||[]).filter((x:MobilityReview)=>x.status==='PENDING'&&x.kind==='driver'));
  setMessage('');
 },[]);
 useEffect(()=>{load().catch(e=>setMessage(e instanceof Error?e.message:'Unable to load verification queues'));},[load]);
 async function openEvidence(path:string,id:string){
  const r=await fetch(path+'/'+encodeURIComponent(id),{credentials:'same-origin',cache:'no-store',headers:{'x-r2v-workspace':'admin'}});
  const data=await r.json();if(!r.ok)throw new Error(data.error||'Unable to open evidence');
  const raw=data.content?.data;if(!Array.isArray(raw))throw new Error('Evidence content was not returned');
  const blob=new Blob([new Uint8Array(raw)],{type:data.mime||'application/octet-stream'}),url=URL.createObjectURL(blob);
  const link=document.createElement('a');link.href=url;link.target='_blank';link.rel='noopener';link.click();
  window.setTimeout(()=>URL.revokeObjectURL(url),60000);
 }
 async function reviewSupply(item:SupplyReview,decision:'APPROVED'|'REJECTED'){
  const headers={'x-r2v-workspace':'admin'};
  const key='supply:'+item.kind+':'+item.target_id;setBusy(key);setMessage('');
  try{
   if(decision==='APPROVED'&&!expiry)throw new Error('Set a review expiry date before approval.');
   const body={decision,reason:decision==='APPROVED'?'Agent evidence reviewed and accepted':'Agent evidence rejected after review',revision:item.revision,...(decision==='APPROVED'?{expiresAt:new Date(expiry).toISOString()}:{})};
   const r=await fetch('/api/admin/supply-reviews/'+item.kind+'/'+encodeURIComponent(item.target_id),{method:'POST',credentials:'same-origin',headers:{...headers,'content-type':'application/json'},body:JSON.stringify(body)});
   const data=await r.json();if(!r.ok)throw new Error(data.error||'Agent evidence review failed');
   await load();setMessage('Agent '+item.kind+' evidence '+decision.toLowerCase()+'.');
  }catch(e){setMessage(e instanceof Error?e.message:'Review failed');}
  finally{setBusy(null);}
 }
 async function reviewDriver(item:MobilityReview,decision:'APPROVED'|'REJECTED'){
  const headers={'x-r2v-workspace':'admin'};
  const key='mobility:'+item.subject_id+':driver';setBusy(key);setMessage('');
  try{
   if(decision==='APPROVED'&&!expiry)throw new Error('Set a review expiry date before approval.');
   const body={decision,reason:decision==='APPROVED'?'Driver evidence reviewed and accepted':'Driver evidence rejected after review',revision:item.revision,adultVerified:true,...(decision==='APPROVED'?{expiresAt:new Date(expiry).toISOString()}:{})};
   const r=await fetch('/api/admin/mobility-reviews/'+encodeURIComponent(item.subject_id)+'/driver',{method:'POST',credentials:'same-origin',headers:{...headers,'content-type':'application/json'},body:JSON.stringify(body)});
   const data=await r.json();if(!r.ok)throw new Error(data.error||'Driver evidence review failed');
   await load();setMessage('Driver evidence '+decision.toLowerCase()+'.');
  }catch(e){setMessage(e instanceof Error?e.message:'Review failed');}
  finally{setBusy(null);}
 }
 return <section className="workspace-data"><h2>Identity and eligibility verification</h2>
  <p>Review documentary evidence before granting agent or driver workspace access. Approval dates must not exceed the evidence validity period.</p>
  <label>Review expiry date<input type="date" value={expiry} onChange={e=>setExpiry(e.target.value)}/></label>
  {message&&<p role="status">{message}</p>}
  <h3>Agent identity and agency</h3>
  {!supply.length?<p>No pending agent identity or agency checks.</p>:supply.map(item=><article key={item.kind+':'+item.target_id}><h3>{item.kind} · {item.target_id}</h3><p>{item.profile?.legal_name||'Profile pending'} · {item.profile?.agency_name||'Agency not supplied'}</p><ul>{item.documents.map(doc=><li key={doc.id}>{doc.name} · {doc.kind} · {doc.mime} <button type="button" onClick={()=>openEvidence('/api/supply/documents',doc.id).catch(e=>setMessage(e instanceof Error?e.message:'Unable to open document'))}>Open evidence</button></li>)}</ul><div className="workspace-actions"><button disabled={!!busy} onClick={()=>reviewSupply(item,'APPROVED')}>Approve evidence</button><button className="secondary" disabled={!!busy} onClick={()=>reviewSupply(item,'REJECTED')}>Reject evidence</button></div></article>)}
  <h3>Driver verification</h3>
  {!mobility.length?<p>No pending driver checks.</p>:mobility.map(item=><article key={item.subject_id+':'+item.kind}><h3>{item.account?.name||item.subject_id} · driver</h3><p>{item.account?.email||''} · profile {String(item.profile?.plate||'')}</p><ul>{item.documents.map(doc=><li key={doc.id}>{doc.name} · {doc.kind} · expires {new Date(doc.expires_at).toLocaleDateString()} <button type="button" onClick={()=>openEvidence('/api/mobility/documents',doc.id).catch(e=>setMessage(e instanceof Error?e.message:'Unable to open document'))}>Open evidence</button></li>)}</ul><div className="workspace-actions"><button disabled={!!busy} onClick={()=>reviewDriver(item,'APPROVED')}>Approve evidence</button><button className="secondary" disabled={!!busy} onClick={()=>reviewDriver(item,'REJECTED')}>Reject evidence</button></div></article>)}
 </section>;
}
