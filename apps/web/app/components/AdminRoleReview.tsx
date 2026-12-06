'use client';
import { useCallback, useEffect, useState } from 'react';
type Request = { user_id:string; role:'agent'|'driver'; status:string; requested_at:string; name:string; email:string };
export default function AdminRoleReview(){
 const [items,setItems]=useState<Request[]>([]),[message,setMessage]=useState('Loading role requests…'),[busy,setBusy]=useState<string|null>(null);
 const load=useCallback(async()=>{
  const headers={'x-r2v-workspace':'admin'};
  const r=await fetch('/api/admin/roles/requests',{credentials:'same-origin',cache:'no-store',headers});
  const body=await r.json();if(!r.ok)throw new Error(body.error||'Unable to load requests');
  setItems(Array.isArray(body.requests)?body.requests:[]);setMessage('');
 },[]);
 useEffect(()=>{load().catch(e=>setMessage(e instanceof Error?e.message:'Unable to load requests'));},[load]);
 async function decide(item:Request,decision:'APPROVED'|'REJECTED'){
  const headers={'x-r2v-workspace':'admin'};
  const key=item.user_id+':'+item.role;setBusy(key);setMessage('');
  try{
   const r=await fetch('/api/admin/users/'+encodeURIComponent(item.user_id)+'/roles/'+item.role,{method:'POST',credentials:'same-origin',headers:{...headers,'content-type':'application/json'},body:JSON.stringify({decision,reason:decision==='APPROVED'?'Approved after administrator evidence review':'Rejected after administrator evidence review'})});
   const body=await r.json();if(!r.ok)throw new Error(body.error||'Review failed');
   await load();setMessage(item.role+' workspace '+decision.toLowerCase()+'.');
  }catch(e){setMessage(e instanceof Error?e.message:'Review failed');}
  finally{setBusy(null);}
 }
 return <section className="workspace-data"><h2>Workspace access review</h2><p>Agent and driver grants remain inactive until approved here. Review supporting identity, agency or driver evidence in the relevant verification workflow before approval.</p>
  {message&&<p role="status">{message}</p>}
  {!items.length&&!message&&<p>No pending or suspended role requests.</p>}
  {items.map(item=><article key={item.user_id+':'+item.role}><h3>{item.name} · {item.role}</h3><p>{item.email} · {item.status} · requested {new Date(item.requested_at).toLocaleString()}</p>
   <div className="workspace-actions"><button disabled={!!busy} onClick={()=>decide(item,'APPROVED')}>{busy===item.user_id+':'+item.role?'Saving…':'Approve'}</button><button className="secondary" disabled={!!busy} onClick={()=>decide(item,'REJECTED')}>Reject</button></div>
  </article>)}
 </section>;
}
