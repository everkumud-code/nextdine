'use client';

import Link from 'next/link';
import { useCallback,useEffect,useMemo,useState } from 'react';
import { api,readSession } from '@/lib/api-client';
import { Activity,ArrowUpRight,Bell,ChefHat,Clock3,LogOut,Plus,Search,ShoppingCart,Trash2,Wallet,Package,Truck } from 'lucide-react';

type Outlet={id:string;name:string;code:string;currency:string;status:string};
type PriceList={id:string;name:string;channel:string;currency:string;is_active:boolean};
type Product={id:string;name:string;sku:string|null;category_name:string|null;food_type:string;is_active:boolean};
type Price={id:string;product_id:string;variant_id:string|null;amount:string|number;valid_from:string;valid_to:string|null};
type Line=Product&{price:number;quantity:number};
type PendingPayment={orderId:string;orderNumber:number|string;total:number;paymentKey:string;outletId:string;method:'cash'|'upi'|'card'|'bank_transfer'|'other'};
const money=(n:number)=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:2}).format(n);
const stateCodes=[['01','Jammu and Kashmir'],['02','Himachal Pradesh'],['03','Punjab'],['04','Chandigarh'],['05','Uttarakhand'],['06','Haryana'],['07','Delhi'],['08','Rajasthan'],['09','Uttar Pradesh'],['10','Bihar'],['11','Sikkim'],['12','Arunachal Pradesh'],['13','Nagaland'],['14','Manipur'],['15','Mizoram'],['16','Tripura'],['17','Meghalaya'],['18','Assam'],['19','West Bengal'],['20','Jharkhand'],['21','Odisha'],['22','Chhattisgarh'],['23','Madhya Pradesh'],['24','Gujarat'],['27','Maharashtra'],['29','Karnataka'],['32','Kerala'],['33','Tamil Nadu'],['36','Telangana'],['37','Andhra Pradesh']] as const;
export default function Home(){
 const [outlets,setOutlets]=useState<Outlet[]>([]);const [outletId,setOutletId]=useState('');
 const [lists,setLists]=useState<PriceList[]>([]);const [priceListId,setPriceListId]=useState('');
 const [products,setProducts]=useState<Product[]>([]);const [prices,setPrices]=useState<Price[]>([]);
 const [cart,setCart]=useState<Line[]>([]);const [search,setSearch]=useState('');const [orderType,setOrderType]=useState<'dine_in'|'takeaway'|'delivery'>('dine_in');
 const [stateCode,setStateCode]=useState('');const [table,setTable]=useState('');const [customer,setCustomer]=useState('');const [phone,setPhone]=useState('');
 const [payment,setPayment]=useState<'cash'|'upi'|'card'|'bank_transfer'|'other'>('cash');
 const [busy,setBusy]=useState(false);const [pendingPayment,setPendingPayment]=useState<PendingPayment|null>(null);const [loading,setLoading]=useState(true);const [error,setError]=useState('');const [notice,setNotice]=useState('');const [orders,setOrders]=useState<any[]>([]);const [signedOut,setSignedOut]=useState(false);
 const selectedOutlet=outlets.find(o=>o.id===outletId);
 const loadOrders=useCallback(async(id:string)=>{if(!id)return;const r=await api.get<{orders:any[]}>(`/orders?outletId=${encodeURIComponent(id)}`);setOrders(r.orders);},[]);
 useEffect(()=>{if(!readSession()){setSignedOut(true);setLoading(false);return;}api.get<{outlets:Outlet[]}>('/onboarding/outlets').then(o=>{const active=o.outlets.filter(x=>x.status==='active');setOutlets(active);setOutletId(active[0]?.id||'');}).catch(e=>setError(e.message||'Unable to load workspace')).finally(()=>setLoading(false));},[]);
 useEffect(()=>{if(!outletId)return;let alive=true;api.get<{priceLists:PriceList[]}>(`/catalog/outlets/${outletId}/price-lists`).then(r=>{if(alive){const ls=r.priceLists;setLists(ls);setPriceListId(old=>ls.some(x=>x.id===old)?old:(ls.find(x=>(x as PriceList&{is_default?:boolean}).is_default)?.id||ls[0]?.id||''));}}).catch(e=>{if(alive)setError(e.message||'Unable to load outlet price lists');});return()=>{alive=false;};},[outletId]);
 useEffect(()=>{if(!outletId||!priceListId)return;let alive=true;Promise.all([api.get<{products:Product[]}>('/catalog/products'),api.get<{prices:Price[]}>(`/catalog/price-lists/${priceListId}/prices`),loadOrders(outletId)]).then(([p,r])=>{if(alive){setProducts(p.products.filter(x=>x.is_active));setPrices(r.prices);}}).catch(e=>{if(alive)setError(e.message||'Unable to load POS catalogue');});return()=>{alive=false;};},[outletId,priceListId,loadOrders]);
 const available=useMemo(()=>{const now=Date.now();const map=new Map<string,number>();for(const p of prices){if(p.variant_id)continue;const from=new Date(p.valid_from).getTime();const to=p.valid_to?new Date(p.valid_to).getTime():Infinity;if(from<=now&&to>now)map.set(p.product_id,Number(p.amount));}return products.filter(p=>map.has(p.id)&&p.name.toLowerCase().includes(search.toLowerCase())).map(p=>({...p,price:map.get(p.id)!}));},[products,prices,search]);
 const subtotal=cart.reduce((s,x)=>s+x.price*x.quantity,0);
 function add(p:Product&{price:number}){setCart(old=>{const found=old.find(x=>x.id===p.id);return found?old.map(x=>x.id===p.id?{...x,quantity:x.quantity+1}:x):[...old,{...p,quantity:1}];});}
 function qty(id:string,delta:number){setCart(old=>old.map(x=>x.id===id?{...x,quantity:x.quantity+delta}:x).filter(x=>x.quantity>0));}
 async function recordPendingPayment(pending:PendingPayment){
  setBusy(true);setError('');setNotice('');
  try{
   await api.post(`/orders/${pending.orderId}/payments`,{outletId:pending.outletId,method:pending.method,amount:pending.total},pending.paymentKey);
   setNotice(`Order #${pending.orderNumber??'—'} created and payment recorded: ${money(pending.total)}`);
   setPendingPayment(null);await loadOrders(pending.outletId);
  }catch(e){setError(`Order #${pending.orderNumber} is created. Payment is still pending—use Retry payment; do not create the order again. ${e instanceof Error?e.message:''}`);}
  finally{setBusy(false);}
 }
 async function checkout(){
  if(!cart.length||!outletId||!priceListId||pendingPayment)return;
  if(!stateCode){setError('Select the place-of-supply state before checkout.');return;}
  setBusy(true);setError('');setNotice('');
  try{
   const key=crypto.randomUUID();
   const created=await api.post<{order:{id:string;orderNumber?:number;order_number?:number;grandTotal?:number|string;grand_total?:number|string;currency:string}}>('/orders',{outletId,priceListId,orderType,placeOfSupplyStateCode:stateCode,placeOfSupplyBasis:'merchant_confirmed',tableLabel:table||undefined,customerName:customer||undefined,customerPhone:phone||undefined,lines:cart.map(x=>({productId:x.id,quantity:x.quantity}))},key);
   const order=created.order;
   const pending:PendingPayment={orderId:order.id,orderNumber:order.orderNumber??order.order_number??'—',total:Number(order.grandTotal??order.grand_total),paymentKey:crypto.randomUUID(),outletId,method:payment};
   setPendingPayment(pending);setCart([]);setTable('');setCustomer('');setPhone('');
   setNotice(`Order #${pending.orderNumber} created. Recording payment…`);
   setBusy(false);
   await recordPendingPayment(pending);
  }catch(e){setError(e instanceof Error?e.message:'Checkout failed');setBusy(false);}
 }
 if(signedOut)return <main style={center}><section style={panel}><h1>NextDine POS</h1><p>Sign in to connect to your restaurant workspace.</p><Link href="/login" style={primary}>Sign in</Link></section></main>;
 return <main style={{minHeight:'100vh',background:'#f4f7f3',color:'#1d2922'}}>
  <header style={header}><div style={{display:'flex',alignItems:'center',gap:11}}><div style={logo}>N</div><div><b style={{fontSize:17}}>NextDine</b><div style={{fontSize:10,color:'#829087'}}>Restaurant Operating System</div></div></div><div style={{display:'flex',gap:10,alignItems:'center'}}><Link href="/kds" style={navlink}><ChefHat size={15}/> Kitchen Display</Link><Link href="/cash-register" style={navlink}><Wallet size={15}/> Cash Register</Link><Link href="/inventory" style={navlink}><Package size={15}/> Inventory</Link><Link href="/purchases" style={navlink}><Truck size={15}/> Purchases</Link><button onClick={()=>{window.location.href='/login';}} style={navlink}><LogOut size={15}/> Sign in</button></div></header>
  <section style={{padding:24,maxWidth:1500,margin:'auto'}}>
   <div style={{display:'flex',justifyContent:'space-between',alignItems:'end',gap:12,flexWrap:'wrap',marginBottom:20}}><div><div style={{fontSize:10,fontWeight:800,letterSpacing:1.4,color:'#73917a'}}>POINT OF SALE · LIVE API</div><h1 style={{fontSize:28,margin:'6px 0'}}>Restaurant checkout</h1><div style={{fontSize:12,color:'#829087'}}>Server-priced orders, GST snapshots, payments and kitchen tickets.</div></div><div style={{display:'flex',gap:8,alignItems:'center',fontSize:11,color:'#4d8058',background:'#edf5ed',padding:'9px 12px',borderRadius:20}}>● Connected workspace</div></div>
   {loading&&<p>Loading outlets and price lists…</p>}
   {error&&<p role="alert" style={alert}>{error}</p>}{notice&&<p role="status" style={success}>{notice}</p>}{pendingPayment&&<div style={{...panel,marginBottom:14,borderColor:'#d8bd82'}}><b>Payment pending · Order #{pendingPayment.orderNumber}</b><p style={muted}>Order already exists. Retry records the same tender idempotently; it will not create another order.</p><button disabled={busy} onClick={()=>recordPendingPayment(pendingPayment)} style={primary}>{busy?'Recording…':'Retry payment · '+money(pendingPayment.total)}</button></div>}
   <div style={{display:'grid',gridTemplateColumns:'minmax(0,1.5fr) minmax(320px,.85fr)',gap:16,alignItems:'start'}}>
    <section style={panel}><div style={sectionhead}><div><b>Menu catalogue</b><div style={muted}>Only products with a currently valid base price are shown.</div></div><div style={searchbox}><Search size={15}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search menu…" style={searchinput}/></div></div>
     <div style={{display:'flex',gap:8,flexWrap:'wrap',marginBottom:16}}><select value={outletId} onChange={e=>setOutletId(e.target.value)} style={field}><option value="">Select outlet</option>{outlets.map(o=><option key={o.id} value={o.id}>{o.name}</option>)}</select><select value={priceListId} onChange={e=>setPriceListId(e.target.value)} style={field}><option value="">Select price list</option>{lists.map(l=><option key={l.id} value={l.id}>{l.name} · {l.channel}</option>)}</select></div>
     <div style={productgrid}>{available.map(p=><button key={p.id} onClick={()=>add(p)} style={productcard}><div style={{fontWeight:700,fontSize:13}}>{p.name}</div><div style={{fontSize:10,color:'#829087',marginTop:4}}>{p.category_name||p.food_type}{p.sku?' · '+p.sku:''}</div><div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginTop:14}}><b>{money(p.price)}</b><span style={{color:'#477a57',fontSize:11}}>＋ Add</span></div></button>)}</div>
     {!available.length&&<p style={muted}>No priced products found. Configure products, active prices and outlet price-list assignment in catalogue administration.</p>}
    </section>
    <aside style={panel}><b>Current order</b><div style={muted}>New order · {selectedOutlet?.name||'Select outlet'}</div>
     <div style={{display:'flex',gap:6,margin:'14px 0'}}>{(['dine_in','takeaway','delivery'] as const).map(t=><button key={t} onClick={()=>setOrderType(t)} style={{...typebtn,...(orderType===t?typeactive:{})}}>{t.replace('_',' ')}</button>)}</div>
     {orderType==='dine_in'&&<input placeholder="Table / token number" value={table} onChange={e=>setTable(e.target.value)} style={fieldfull}/>}
     <input placeholder="Customer name (optional)" value={customer} onChange={e=>setCustomer(e.target.value)} style={fieldfull}/><input placeholder="Customer phone (optional)" value={phone} onChange={e=>setPhone(e.target.value)} style={fieldfull}/>
     <label style={smalllabel}>Place of supply state<select value={stateCode} onChange={e=>setStateCode(e.target.value)} style={fieldfull}><option value="">Choose state</option>{stateCodes.map(([code,name])=><option key={code} value={code}>{code} · {name}</option>)}</select></label>
     <div style={{borderTop:'1px solid #edf0ed',marginTop:14,paddingTop:10}}>{cart.map(x=><div key={x.id} style={cartrow}><div style={{flex:1,minWidth:0}}><b style={{fontSize:12}}>{x.name}</b><div style={muted}>{money(x.price)} each</div></div><button onClick={()=>qty(x.id,-1)} style={qtybtn}>−</button><b>{x.quantity}</b><button onClick={()=>qty(x.id,1)} style={qtybtn}>＋</button><button onClick={()=>setCart(old=>old.filter(y=>y.id!==x.id))} style={trash}><Trash2 size={14}/></button></div>)}
     {!cart.length&&<p style={{textAlign:'center',color:'#97a198',padding:24,fontSize:12}}>Select items from the menu.</p>}</div>
     <div style={{borderTop:'1px solid #edf0ed',paddingTop:13,marginTop:8,display:'flex',justifyContent:'space-between'}}><span>Subtotal before tax</span><b>{money(subtotal)}</b></div>
     <p style={{fontSize:10,color:'#829087',lineHeight:1.5}}>GST and final total are calculated by the server using the configured tax profile and selected place of supply.</p>
     <label style={smalllabel}>Payment method<select value={payment} onChange={e=>setPayment(e.target.value as typeof payment)} style={fieldfull}><option value="cash">Cash</option><option value="upi">UPI (manual tender record)</option><option value="card">Card (manual tender record)</option><option value="bank_transfer">Bank transfer</option><option value="other">Other</option></select></label>
     <button disabled={!cart.length||busy||!outletId||!priceListId||!!pendingPayment} onClick={checkout} style={{...primary,width:'100%',opacity:!cart.length||busy||!outletId||!priceListId||!!pendingPayment ? 0.6 : 1}}>{busy?'Creating order…':<><Wallet size={15}/> Place order & record payment</>}</button>
     <p style={{fontSize:10,color:'#9a7c51',lineHeight:1.5}}>This records a merchant-entered payment tender. It does not capture or verify money through a bank or payment gateway.</p>
    </aside>
   </div>
   <section style={{...panel,marginTop:16}}><div style={sectionhead}><div><b>Recent orders</b><div style={muted}>Latest orders for the selected outlet.</div></div><button onClick={()=>loadOrders(outletId)} style={navlink}><Activity size={14}/> Refresh</button></div>{orders.slice(0,8).map(o=><div key={o.id} style={orderrow}><span><b>#{o.order_number}</b> · {o.order_type.replace('_',' ')}</span><span>{o.status}</span><b>{money(Number(o.grand_total))}</b><Link href={`/orders/${o.id}/receipt`} target="_blank" rel="noreferrer" style={{color:"#42634a",fontWeight:700,textDecoration:"none"}}>Receipt ↗</Link></div>)}{!orders.length&&<p style={muted}>No orders yet for this outlet.</p>}</section>
  </section>
 </main>;
}
const center={minHeight:'100vh',display:'grid',placeItems:'center',background:'#f4f7f3',padding:20} as const;
const panel={background:'#fff',border:'1px solid #e5ebe5',borderRadius:15,padding:18,boxShadow:'0 3px 12px #233c2606'} as const;
const header={height:68,background:'#fff',borderBottom:'1px solid #e4ebe4',display:'flex',alignItems:'center',justifyContent:'space-between',padding:'0 24px'} as const;
const logo={width:36,height:36,borderRadius:11,background:'#1f5139',color:'#fff',display:'grid',placeItems:'center',fontWeight:800,fontSize:18} as const;
const navlink={display:'inline-flex',alignItems:'center',gap:7,padding:'9px 11px',border:'1px solid #e1e9e1',borderRadius:9,background:'#fff',color:'#42634a',fontSize:11,textDecoration:'none'} as const;
const primary={display:'inline-flex',justifyContent:'center',alignItems:'center',gap:8,border:0,borderRadius:9,padding:12,background:'#1f5139',color:'#fff',fontWeight:800,fontSize:12,cursor:'pointer',textDecoration:'none'} as const;
const muted={fontSize:10,color:'#829087',marginTop:4} as const;
const sectionhead={display:'flex',justifyContent:'space-between',alignItems:'center',gap:12,flexWrap:'wrap',marginBottom:15} as const;
const searchbox={display:'flex',alignItems:'center',gap:7,border:'1px solid #e1e9e1',borderRadius:9,padding:'8px 10px'} as const;
const searchinput={border:0,outline:0,fontSize:12,width:150} as const;
const field={padding:'9px 10px',border:'1px solid #dfe7df',borderRadius:8,background:'#fff',fontSize:11,color:'#1d2922'} as const;
const fieldfull={...field,width:'100%',marginTop:8,boxSizing:'border-box' as const};
const smalllabel={display:'block',fontSize:10,color:'#69776d',marginTop:12} as const;
const typebtn={flex:1,border:'1px solid #e1e9e1',borderRadius:8,padding:8,background:'#fff',fontSize:10,textTransform:'capitalize' as const};
const typeactive={background:'#edf4ee',borderColor:'#8eae91',color:'#315b3a',fontWeight:800} as const;
const productgrid={display:'grid',gridTemplateColumns:'repeat(auto-fill,minmax(145px,1fr))',gap:9} as const;
const productcard={textAlign:'left' as const,border:'1px solid #e5ebe5',background:'#fff',borderRadius:11,padding:12,cursor:'pointer',color:'#1d2922'};
const cartrow={display:'flex',alignItems:'center',gap:8,padding:'9px 0',borderBottom:'1px solid #f0f2f0'} as const;
const qtybtn={width:25,height:25,border:'1px solid #dfe7df',borderRadius:7,background:'#fff',cursor:'pointer'} as const;
const trash={border:0,background:'transparent',color:'#9c615b',cursor:'pointer'} as const;
const orderrow={display:'flex',justifyContent:'space-between',gap:12,padding:'10px 0',borderBottom:'1px solid #f0f2f0',fontSize:11} as const;
const alert={background:'#fff0ef',color:'#9c352e',padding:12,borderRadius:9,fontSize:12} as const;
const success={background:'#edf5ed',color:'#315b3a',padding:12,borderRadius:9,fontSize:12} as const;
