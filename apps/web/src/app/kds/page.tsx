'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, readSession } from '@/lib/api-client';
import { ArrowLeft, ChefHat, RefreshCw, Clock3, Check } from 'lucide-react';

type Outlet={id:string;name:string;code:string;status:string};
type TicketItem={id:string;name:string;quantity:number;notes?:string|null;status:string};
type Ticket={id:string;ticket_number:number;status:'queued'|'preparing'|'ready'|'served'|'cancelled';station:string|null;created_at:string;order_id:string;order_number:number;order_type:string;table_label?:string|null;order_notes?:string|null;items:TicketItem[]};
const API_STATUS={queued:'New',preparing:'Preparing',ready:'Ready'} as const;
const fmt=(value:string)=>new Date(value).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});
export default function KitchenDisplay(){
 const [outlets,setOutlets]=useState<Outlet[]>([]);
 const [outletId,setOutletId]=useState('');
 const [tickets,setTickets]=useState<Ticket[]>([]);
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState('');
 const [notice,setNotice]=useState('');
 const [busy,setBusy]=useState('');
 const [signedOut,setSignedOut]=useState(false);
 const loadOutlets=useCallback(async()=>{const r=await api.get<{outlets:Outlet[]}>('/onboarding/outlets');setOutlets(r.outlets.filter(o=>o.status==='active'));setOutletId(old=>old||r.outlets.find(o=>o.status==='active')?.id||'');},[]);
 const loadTickets=useCallback(async(id:string)=>{if(!id)return;const r=await api.get<{tickets:Ticket[]}>(`/kitchen/tickets?outletId=${encodeURIComponent(id)}`);setTickets(r.tickets);},[]);
 useEffect(()=>{if(!readSession()){setSignedOut(true);setLoading(false);return;}loadOutlets().catch(e=>setError(e.message||'Unable to load outlets')).finally(()=>setLoading(false));},[loadOutlets]);
 useEffect(()=>{if(!outletId)return;let alive=true;const refresh=()=>loadTickets(outletId).catch(e=>{if(alive)setError(e.message||'Unable to load kitchen queue');});refresh();const timer=window.setInterval(refresh,8000);return()=>{alive=false;window.clearInterval(timer);};},[outletId,loadTickets]);
 const counts=useMemo(()=>({queued:tickets.filter(t=>t.status==='queued').length,preparing:tickets.filter(t=>t.status==='preparing').length,ready:tickets.filter(t=>t.status==='ready').length}),[tickets]);
 async function move(ticket:Ticket,status:'preparing'|'ready'|'served'){
  setBusy(ticket.id);setError('');
  try{await api.patch(`/kitchen/tickets/${ticket.id}/status`,{status});await loadTickets(outletId);setNotice(`KOT #${ticket.ticket_number} updated`);}
  catch(e){setError(e instanceof Error?e.message:'Unable to update ticket');}
  finally{setBusy('');}
 }
 const columns=[{key:'queued',title:'New',color:'#b57c32',next:'preparing' as const,action:'Start preparing'},{key:'preparing',title:'Preparing',color:'#477a57',next:'ready' as const,action:'Mark as ready'},{key:'ready',title:'Ready',color:'#537b83',next:'served' as const,action:'Mark as served'}] as const;
 return <main style={{minHeight:'100vh',background:'#f4f7f3',color:'#1d2922'}}>
  <header style={{height:70,background:'#fff',borderBottom:'1px solid #e4ebe4',display:'flex',alignItems:'center',justifyContent:'space-between',padding:'0 28px'}}>
   <div style={{display:'flex',alignItems:'center',gap:14}}><Link href="/" aria-label="Back to POS" style={{color:'#48634e'}}><ArrowLeft size={19}/></Link><div style={{width:35,height:35,borderRadius:11,background:'#1f5139',color:'#fff',display:'grid',placeItems:'center'}}><ChefHat size={18}/></div><div><b>NextDine / Kitchen Display</b><div style={{fontSize:10,color:'#89958b'}}>Live outlet queue · refreshes every 8 seconds</div></div></div>
   <div style={{display:'flex',alignItems:'center',gap:10}}><select aria-label="Select outlet" value={outletId} onChange={e=>setOutletId(e.target.value)} style={{border:'1px solid #e1e9e1',background:'#fff',padding:'9px 12px',borderRadius:9}}><option value="">Select outlet</option>{outlets.map(o=><option key={o.id} value={o.id}>{o.name}</option>)}</select><button onClick={()=>outletId&&loadTickets(outletId)} style={{border:'1px solid #e3eae3',background:'#fff',borderRadius:9,padding:9}} aria-label="Refresh queue"><RefreshCw size={15}/></button></div>
  </header>
  <section style={{padding:'28px 30px',maxWidth:1600,margin:'0 auto'}}>
   <div style={{marginBottom:20}}><div style={{fontSize:10,fontWeight:800,letterSpacing:1.6,color:'#73917a'}}>KITCHEN OPERATIONS</div><h1 style={{fontSize:27,fontWeight:800,margin:'6px 0'}}>Live order queue</h1><div style={{fontSize:12,color:'#849087'}}>Real KOT tickets from your NextDine database.</div></div>
   {signedOut&&<p style={{background:'#fff4e5',padding:14,borderRadius:10}}>Please <Link href="/login" style={{textDecoration:'underline'}}>sign in</Link> to view kitchen tickets.</p>}
   {error&&<p role="alert" style={{background:'#fff0ef',color:'#9c352e',padding:12,borderRadius:9}}>{error}</p>}
   {notice&&<p role="status" style={{color:'#315b3a'}}>{notice}</p>}
   <div style={{display:'grid',gridTemplateColumns:'repeat(3,minmax(0,1fr))',gap:12,marginBottom:20}}>{[{label:'New',value:counts.queued},{label:'Preparing',value:counts.preparing},{label:'Ready',value:counts.ready}].map(x=><div key={x.label} style={{background:'#fff',border:'1px solid #e5ebe5',borderRadius:13,padding:16}}><div style={{fontSize:11,color:'#829087'}}>{x.label}</div><div style={{fontSize:25,fontWeight:800,marginTop:7}}>{x.value}</div></div>)}</div>
   {loading?<p>Loading outlet and kitchen queue…</p>:!outletId?<p>Select an active outlet to view its KOT queue.</p>:<div style={{display:'grid',gridTemplateColumns:'repeat(3,minmax(0,1fr))',gap:14,alignItems:'start'}}>{columns.map(col=>{const list=tickets.filter(t=>t.status===col.key);return <section key={col.key} style={{background:'#edf2ec',borderRadius:15,padding:12,minHeight:360}}><div style={{display:'flex',justifyContent:'space-between',padding:'5px 4px 13px',fontWeight:800}}><span><span style={{color:col.color}}>● </span>{col.title}</span><span style={{fontSize:10,color:'#718077',background:'#fff',padding:'4px 8px',borderRadius:20}}>{list.length} tickets</span></div>{!list.length?<div style={{padding:30,textAlign:'center',fontSize:11,color:'#94a097'}}>No tickets</div>:list.map(t=><article key={t.id} style={{background:'#fff',border:'1px solid #e1e9e1',borderRadius:13,padding:14,marginBottom:10}}><div style={{display:'flex',justifyContent:'space-between'}}><b>{t.table_label||t.order_type.replace('_',' ')}</b><b>KOT #{t.ticket_number}</b></div><div style={{fontSize:10,color:'#87938a',marginTop:4}}>Order #{t.order_number} · {fmt(t.created_at)} · {t.station||'Kitchen'}</div>{t.order_notes&&<p style={{fontSize:11,color:'#9a7c51'}}>Order note: {t.order_notes}</p>}<div style={{borderTop:'1px dashed #e6ece6',paddingTop:9,marginTop:10}}>{t.items.map(item=><div key={item.id} style={{padding:'6px 0',fontSize:12}}><b style={{color:'#54735b',marginRight:7}}>{item.quantity}×</b>{item.name}{item.notes&&<div style={{fontSize:10,color:'#9a7c51',margin:'3px 0 0 20px'}}>Note: {item.notes}</div>}</div>)}</div><button disabled={busy===t.id} onClick={()=>move(t,col.next)} style={{width:'100%',border:0,borderRadius:9,background:col.key==='ready'?'#edf4ee':'#1f5139',color:col.key==='ready'?'#315b3a':'#fff',padding:10,fontSize:11,fontWeight:800,marginTop:11,opacity:busy===t.id ? 0.6 : 1}}>{busy===t.id?'Updating…':col.action}</button></article>)}</section>})}</div>}
   <div style={{fontSize:10,color:'#98a39a',marginTop:18,display:'flex',alignItems:'center',gap:6}}><Clock3 size={13}/> API-connected KDS · auto-refresh 8 seconds · printer routing and push realtime are separate release items.</div>
  </section>
 </main>;
}
