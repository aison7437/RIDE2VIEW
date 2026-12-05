'use client';
import { useCallback, useEffect, useState } from 'react';
type Grant={role:string;status:string;requested_at:string;reviewed_at?:string|null;reason?:string|null};
export default function WorkspaceAccessPanel(){
 const [grants,setGrants]=useState<Grant[]>([]),[message,setMessage]=useState('Loading workspace access…'),[busy,setBusy]=useState<string|null>(null);
 const load=useCallback(async()=>{
  const r=await fetch('/api/auth/workspaces',{credentials:'same-origin',cache:'no-store',headers:{'x-r2v-workspace':'customer'}});
  const data=await r.json();if(!r.ok)throw new Error(data.error||'Unable to load workspace access');
  setGrants(Array.isArray(data.workspaces)?data.workspaces:[]);setMessage('');
 },[]);
 useEffect(()=>{load().catch(e=>setMessage(e instanceof Error?e.message:'Unable to load workspace access'));},[load]);
 async function request(role:'agent'|'driver'){
  setBusy(role);setMessage('');
  try{
   const r=await fetch('/api/auth/roles/'+role+'/request',{method:'POST',credentials:'same-origin',headers:{'x-r2v-workspace':'customer','content-type':'application/json'},body:'{}'});
   const data=await r.json();if(!r.ok)throw new Error(data.error||'Workspace request failed');
   await load();setMessage(role+' workspace request: '+data.status+'.');
  }catch(e){setMessage(e instanceof Error?e.message:'Workspace request failed');}
  finally{setBusy(null);}
 }
 const byRole=(role:string)=>grants.find(g=>g.role===role);
 return <section><h2>Workspaces on your account</h2><p>One account can hold several independently approved workspaces. Request access here; approval does not bypass identity, agency or driver verification.</p>
  {(['agent','driver'] as const).map(role=>{const grant=byRole(role);return <article key={role}><strong>{role==='agent'?'Agent workspace':'Ride2Go driver workspace'}</strong><p>{grant?.status||'Not requested'}</p>{!grant||grant.status==='REVOKED'?<button type="button" disabled={!!busy} onClick={()=>request(role)}>{busy===role?'Submitting…':'Request access'}</button>:null}{grant?.status==='ACTIVE'?<a href={role==='agent'?'/agent':'/ride2go/driver'}>Open workspace</a>:null}</article>;})}
  {message&&<p role="status">{message}</p>}
 </section>;
}
