'use client';
import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'next/navigation';
import WorkspaceOnboarding from '../components/WorkspaceOnboarding';
import WorkspaceAccessPanel from '../components/WorkspaceAccessPanel';
type Role = 'customer' | 'driver' | 'agent' | 'admin';
type Account = { id?: string; name?: string; role?: string; workspaceStatus?: 'ACTIVE'|'PENDING' };
type RecordValue = Record<string, unknown>;
const roles: Role[] = ['customer','driver','agent','admin'];
const configs: Record<Role,{title:string;endpoint:string;collection:string;empty:string}> = {
  customer:{title:'Your viewing bookings',endpoint:'/api/bookings',collection:'bookings',empty:'No viewing bookings yet.'},
  driver:{title:'Your assigned journeys',endpoint:'/api/bookings',collection:'bookings',empty:'No journeys assigned yet.'},
  agent:{title:'Your property listings',endpoint:'/api/listings?mine=true',collection:'listings',empty:'No property listings yet.'},
  admin:{title:'Registered accounts',endpoint:'/api/admin/users',collection:'users',empty:'No accounts returned.'},
};
function safeText(value:unknown):string {
  if(typeof value==='string')return value.slice(0,160);
  if(typeof value==='number')return String(value);
  return '';
}
function itemTitle(item:RecordValue,role:Role,index:number):string {
  if(role==='agent')return safeText(item.title)||safeText(item.name)||`Property ${index+1}`;
  if(role==='admin')return safeText(item.name)||`Account ${index+1}`;
  return `Journey ${index+1}`;
}
function itemDetail(item:RecordValue,role:Role):string {
  if(role==='admin')return safeText(item.role);
  return safeText(item.status)||safeText(item.payment_status)||'Status unavailable';
}
export function RoleWorkspace({role}:{role:Role}) {
  const [account,setAccount]=useState<Account|null>(null);
  const [workspaceStatus,setWorkspaceStatus]=useState<'ACTIVE'|'PENDING'>('ACTIVE');
  const [status,setStatus]=useState<'loading'|'signed-out'|'forbidden'|'ready'|'error'>('loading');
  const [records,setRecords]=useState<RecordValue[]>([]);
  const [dataStatus,setDataStatus]=useState<'loading'|'ready'|'error'>('loading');
  const [viewings,setViewings]=useState<RecordValue[]>([]);
  const [pendingOffer,setPendingOffer]=useState<string|null>(null);
  const [offerMessage,setOfferMessage]=useState('');
  const [pendingViewing,setPendingViewing]=useState<string|null>(null);
  const [viewingMessage,setViewingMessage]=useState('');
  const [preferences,setPreferences]=useState({city:'',budget:'',goal:'rent',bedrooms:'0'});
  const [profileMessage,setProfileMessage]=useState('');
  const [profileBusy,setProfileBusy]=useState(false);
  const workspaceHeaders=useMemo(()=>({'x-r2v-workspace':role}),[role]);
  useEffect(()=>{
    if(!roles.includes(role))return;
    const controller=new AbortController();
    async function load(){
      setStatus('loading');setRecords([]);setViewings([]);setDataStatus('loading');
      try{
        const response=await fetch('/api/auth/me',{credentials:'same-origin',cache:'no-store',signal:controller.signal,headers:workspaceHeaders});
        if(response.status===401){setStatus('signed-out');return;}
        if(!response.ok){setStatus('error');return;}
        const data:Account=await response.json();
        if(controller.signal.aborted)return;
        setAccount(data);
        if(data.role!==role){setStatus('forbidden');return;}
        const grantStatus=data.workspaceStatus==='PENDING'?'PENDING':'ACTIVE';
        setWorkspaceStatus(grantStatus);
        setStatus('ready');
        if(grantStatus==='PENDING'){setDataStatus('ready');return;}
        if(role==='customer'){
          const profile=await fetch('/api/customer/profile',{credentials:'same-origin',cache:'no-store',signal:controller.signal,headers:workspaceHeaders});
          if(profile.ok){
            const data=await profile.json();const p=data.preferences||{};
            if(!controller.signal.aborted)setPreferences({city:typeof p.city==='string'?p.city:'',budget:Number.isSafeInteger(p.budget)?String(p.budget):'',goal:p.goal==='buy'?'buy':'rent',bedrooms:Number.isInteger(p.bedrooms)?String(p.bedrooms):'0'});
          }
        }
        const config=configs[role];
        const result=await fetch(config.endpoint,{credentials:'same-origin',cache:'no-store',signal:controller.signal,headers:workspaceHeaders});
        if(!result.ok){setDataStatus('error');return;}
        const body=await result.json();
        if(controller.signal.aborted)return;
        const collection=body?.[config.collection];
        setRecords(Array.isArray(collection)?collection:[]);
        if(role==='customer'||role==='agent'){
          const requests=await fetch('/api/viewing-requests',{credentials:'same-origin',cache:'no-store',signal:controller.signal,headers:workspaceHeaders});
          if(!requests.ok){setDataStatus('error');return;}
          const body=await requests.json();
          if(controller.signal.aborted)return;
          setViewings(Array.isArray(body.viewings)?body.viewings:[]);
        }
        setDataStatus('ready');
      }catch{if(!controller.signal.aborted){setStatus(current=>current==='ready'?current:'error');setDataStatus('error');}}
    }
    load();
    return()=>controller.abort();
  },[role,workspaceHeaders]);
  async function respondToOffer(assignmentId:string,action:'accept'|'reject'){
    if(role!=='driver'||pendingOffer)return;
    if(!window.confirm(action==='accept'?'Accept this trip offer?':'Reject this trip offer?'))return;
    setPendingOffer(assignmentId);setOfferMessage('');
    try{
      const response=await fetch('/api/dispatch/'+encodeURIComponent(assignmentId)+'/'+action,{
        method:'POST',credentials:'same-origin',headers:{...workspaceHeaders,'Content-Type':'application/json'},body:'{}'
      });
      const body=await response.json();
      if(!response.ok)throw new Error(typeof body.error==='string'?body.error:'Unable to update offer');
      setRecords(previous=>previous.map(item=>item.assignment_id===assignmentId?{...item,assignment_status:body.status}:item));
      setOfferMessage('Offer response recorded by the server.');
    }catch(error){setOfferMessage(error instanceof Error?error.message:'Offer response failed');}
    finally{setPendingOffer(null);}
  }
  async function acceptViewing(id:string){
    if(role!=='agent'||pendingViewing)return;
    if(!window.confirm('Accept this viewing request? The server will create a payable booking and hold a reservation if eligible.'))return;
    setPendingViewing(id);setViewingMessage('');
    try{
      const response=await fetch('/api/viewing-requests/'+encodeURIComponent(id)+'/accept',{
        method:'POST',credentials:'same-origin',headers:{...workspaceHeaders,'Content-Type':'application/json'},body:'{}'
      });
      const body=await response.json();
      if(!response.ok)throw new Error(typeof body.error==='string'?body.error:'Viewing acceptance failed');
      setViewings(previous=>previous.map(item=>item.id===id?{...item,status:'ACCEPTED'}:item));
      setViewingMessage('Viewing accepted by the server. Payment and reservation status must still be confirmed.');
    }catch(error){setViewingMessage(error instanceof Error?error.message:'Viewing acceptance failed');}
    finally{setPendingViewing(null);}
  }
  async function cancelViewing(id:string){
    if(role!=='customer'||pendingViewing)return;
    const reason=window.prompt('Reason for cancelling this viewing request (required, maximum 1000 characters):');
    if(reason===null)return;
    const trimmed=reason.trim();
    if(!trimmed||trimmed.length>1000){setViewingMessage('Enter a cancellation reason of 1–1000 characters.');return;}
    if(!window.confirm('Confirm cancellation? This action may not be reversible.'))return;
    setPendingViewing(id);setViewingMessage('');
    try{
      const response=await fetch('/api/viewing-requests/'+encodeURIComponent(id)+'/cancel',{
        method:'POST',credentials:'same-origin',headers:{...workspaceHeaders,'Content-Type':'application/json'},body:JSON.stringify({reason:trimmed})
      });
      const body=await response.json();
      if(!response.ok)throw new Error(typeof body.error==='string'?body.error:'Cancellation failed');
      setViewings(previous=>previous.map(item=>item.id===id?{...item,status:'CANCELLED'}:item));
      setViewingMessage('Cancellation recorded by the server.');
    }catch(error){setViewingMessage(error instanceof Error?error.message:'Cancellation failed');}
    finally{setPendingViewing(null);}
  }
  async function saveCustomerProfile(event:React.FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(role!=='customer'||profileBusy)return;
    const budget=Number(preferences.budget),bedrooms=Number(preferences.bedrooms);
    if(!Number.isSafeInteger(budget)||budget<=0||!Number.isInteger(bedrooms)||bedrooms<0||bedrooms>30||!preferences.city.trim()){setProfileMessage('Enter a valid city, positive whole KES budget and bedrooms (0–30).');return;}
    setProfileBusy(true);setProfileMessage('');
    try{
      const response=await fetch('/api/customer/profile',{method:'PUT',credentials:'same-origin',
        headers:{...workspaceHeaders,'Content-Type':'application/json'},body:JSON.stringify({city:preferences.city.trim(),budget,goal:preferences.goal,bedrooms})});
      const body=await response.json();
      if(!response.ok)throw new Error(typeof body.error==='string'?body.error:'Unable to save preferences');
      setProfileMessage('Preferences saved. Property and viewing eligibility are checked by the server.');
    }catch(error){setProfileMessage(error instanceof Error?error.message:'Unable to save preferences');}
    finally{setProfileBusy(false);}
  }
  if(!roles.includes(role))return <main><h1>Dashboard not found</h1><a href="/">Return to Ride2View</a></main>;
  const config=configs[role];
  return <main><header><strong>Ride2View</strong><a href="/">Home</a></header>
    <section className="hero"><p>ROLE WORKSPACE</p><h1>{role[0].toUpperCase()+role.slice(1)} dashboard</h1>
      {status==='loading'&&<p role="status">Checking your account…</p>}
      {status==='signed-out'&&<p role="status">Sign in using the existing Ride2View account interface.</p>}
      {status==='forbidden'&&<p role="alert">Access denied. Your account does not have the required role.</p>}
      {status==='error'&&<p role="alert">Unable to verify access. Please try again later.</p>}
      {status==='ready'&&<p>Welcome, {account?.name||'Ride2View member'}.</p>}
    </section>
    {status==='ready'&&workspaceStatus==='PENDING'&&(role==='agent'||role==='driver')&&<WorkspaceOnboarding role={role} accountId={account?.id||''}/>}
    {status==='ready'&&workspaceStatus==='ACTIVE'&&role==='customer'&&<WorkspaceAccessPanel />}
    {status==='ready'&&workspaceStatus==='ACTIVE'&&role==='customer'&&<section><h2>Property preferences</h2>
      <p>Complete these preferences before requesting a property viewing.</p>
      <form onSubmit={saveCustomerProfile}>
        <label htmlFor="customer-city">City</label><input id="customer-city" maxLength={100} required value={preferences.city} onChange={event=>setPreferences(p=>({...p,city:event.target.value}))}/>
        <label htmlFor="customer-budget">Maximum budget (KES)</label><input id="customer-budget" type="number" min="1" step="1" required value={preferences.budget} onChange={event=>setPreferences(p=>({...p,budget:event.target.value}))}/>
        <label htmlFor="customer-goal">Goal</label><select id="customer-goal" value={preferences.goal} onChange={event=>setPreferences(p=>({...p,goal:event.target.value}))}><option value="rent">Rent</option><option value="buy">Buy</option></select>
        <label htmlFor="customer-bedrooms">Bedrooms</label><input id="customer-bedrooms" type="number" min="0" max="30" step="1" value={preferences.bedrooms} onChange={event=>setPreferences(p=>({...p,bedrooms:event.target.value}))}/>
        <button type="submit" disabled={profileBusy}>{profileBusy?'Saving…':'Save preferences'}</button>
      </form>
      {profileMessage&&<p role="status">{profileMessage}</p>}
    </section>}
    {status==='ready'&&workspaceStatus==='ACTIVE'&&<section><h2>{config.title}</h2>
      {dataStatus==='loading'&&<p role="status">Loading current records…</p>}
      {dataStatus==='error'&&<p role="alert">Unable to load records. Please retry later.</p>}
      {dataStatus==='ready'&&(records.length?<ul>{records.map((item,index)=><li key={safeText(item.id)||index}><strong>{itemTitle(item,role,index)}</strong><span>{itemDetail(item,role)}</span>
        {role==='driver'&&safeText(item.assignment_status)==='OFFERED'&&safeText(item.assignment_id)&&
          <span><button type="button" disabled={pendingOffer!==null} onClick={()=>respondToOffer(String(item.assignment_id),'accept')}>Accept offer</button>{' '}
          <button type="button" disabled={pendingOffer!==null} onClick={()=>respondToOffer(String(item.assignment_id),'reject')}>Reject offer</button></span>}
        </li>)}</ul>:<p>{config.empty}</p>)}
      {role==='driver'&&offerMessage&&<p role="status">{offerMessage}</p>}
      {(role==='customer'||role==='agent')&&<><h2>Viewing requests</h2>
        {viewings.length?<ul>{viewings.map((item,index)=><li key={safeText(item.id)||index}><strong>Viewing {index+1}</strong><span>{safeText(item.status)||'Status unavailable'}</span>
          {role==='agent'&&safeText(item.status)==='REQUESTED'&&safeText(item.id)&&
            <button type="button" disabled={pendingViewing!==null} onClick={()=>acceptViewing(String(item.id))}>Accept viewing</button>}
          {role==='customer'&&safeText(item.status)==='REQUESTED'&&safeText(item.id)&&
            <button type="button" disabled={pendingViewing!==null} onClick={()=>cancelViewing(String(item.id))}>Cancel request</button>}
          </li>)}</ul>:<p>No viewing requests returned.</p>}
        {viewingMessage&&<p role="status">{viewingMessage}</p>}
      </>}
      <p>Driver offer responses use the server-authorized dispatch endpoint. Agent viewing acceptance also uses the backend's eligibility, conflict and reservation checks. Other operational actions remain in the existing interface.</p>
    </section>}
    <footer>Server API permissions remain authoritative. This page does not grant privileges or expose payment controls.</footer>
  </main>;
}

export default function RolePage(){const params=useParams<{role:string}>();return <RoleWorkspace role={params.role as Role}/>;}
