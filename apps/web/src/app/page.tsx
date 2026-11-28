'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { Activity, ArrowDownRight, ArrowUpRight, Bell, CalendarDays, Check, ChevronDown, CircleHelp, Clock3, CreditCard, Grid2X2, LayoutDashboard, Menu, Minus, Plus, Search, Settings, ShoppingBag, ShoppingCart, SlidersHorizontal, Sparkles, Tag, Utensils, Users, Wallet, X } from 'lucide-react';

type Product = { id:number; name:string; category:string; price:number; emoji:string; description:string };
type CartLine = Product & { qty:number };
const products:Product[]=[
{id:1,name:'Garden Fresh Salad',category:'Starters',price:189,emoji:'🥗',description:'Fresh greens · Chef special'},
{id:2,name:'Crispy Corn',category:'Starters',price:169,emoji:'🌽',description:'Golden fried · Peri peri'},
{id:3,name:'Paneer Tikka',category:'Starters',price:249,emoji:'🍢',description:'Tandoor · North Indian'},
{id:4,name:'Butter Paneer Masala',category:'Main Course',price:289,emoji:'🍛',description:'Rich tomato gravy'},
{id:5,name:'Dal Makhani',category:'Main Course',price:229,emoji:'🥘',description:'Slow cooked · Creamy'},
{id:6,name:'Veg Biryani',category:'Main Course',price:259,emoji:'🍚',description:'Aromatic basmati rice'},
{id:7,name:'Farmhouse Pizza',category:'Pizza',price:329,emoji:'🍕',description:'Wood fired · 10 inch'},
{id:8,name:'Margherita Pizza',category:'Pizza',price:279,emoji:'🍕',description:'Mozzarella · Basil'},
{id:9,name:'Cold Coffee',category:'Beverages',price:149,emoji:'🥤',description:'Chilled · Classic'},
{id:10,name:'Fresh Lime Soda',category:'Beverages',price:99,emoji:'🍋',description:'Sweet or salted'},
{id:11,name:'Chocolate Brownie',category:'Desserts',price:159,emoji:'🍫',description:'Warm · Served with love'},
{id:12,name:'Gulab Jamun',category:'Desserts',price:99,emoji:'🍮',description:'Two pieces · Warm'},
];
const money=(n:number)=>`₹${n.toLocaleString('en-IN',{maximumFractionDigits:2})}`;
const nav=[{label:'Overview',icon:LayoutDashboard},{label:'Point of Sale',icon:ShoppingCart},{label:'Orders',icon:ShoppingBag},{label:'Kitchen Display',icon:Utensils},{label:'Menu & Items',icon:Utensils},{label:'Inventory',icon:Grid2X2},{label:'Customers',icon:Users},{label:'Reports',icon:Activity}];
export default function Home(){
 const [category,setCategory]=useState('All items'); const [query,setQuery]=useState(''); const [cart,setCart]=useState<CartLine[]>([]); const [orderType,setOrderType]=useState('Dine in'); const [payment,setPayment]=useState('UPI'); const [toast,setToast]=useState(''); const [activeNav,setActiveNav]=useState('Point of Sale'); const [discount,setDiscount]=useState(0);
 const categories=['All items','Starters','Main Course','Pizza','Beverages','Desserts'];
 const filtered=useMemo(()=>products.filter(p=>(category==='All items'||p.category===category)&&`${p.name} ${p.description}`.toLowerCase().includes(query.toLowerCase())),[category,query]);
 const subtotal=cart.reduce((s,p)=>s+p.price*p.qty,0); const tax=Math.round(subtotal*.05*100)/100; const total=subtotal+tax-discount;
 const add=(p:Product)=>setCart(old=>{const found=old.find(x=>x.id===p.id);return found?old.map(x=>x.id===p.id?{...x,qty:x.qty+1}:x):[...old,{...p,qty:1}]});
 const change=(id:number,delta:number)=>setCart(old=>old.map(x=>x.id===id?{...x,qty:x.qty+delta}:x).filter(x=>x.qty>0));
 const notify=(message:string)=>{setToast(message);window.setTimeout(()=>setToast(''),2400)};
 const checkout=()=>{if(!cart.length){notify('Add items to the order first.');return;}notify(`Demo order placed · ${money(total)} · ${payment}`);setCart([]);setDiscount(0)};
 return <div className="shell">
  <aside className="sidebar"><div className="brand"><div className="brand-mark">N</div><div><div className="brand-name">NextDine</div><div className="brand-sub">Restaurant OS</div></div></div>
   <div><div className="nav-label">WORKSPACE</div><div className="nav-list">{nav.map(item=>item.label==='Kitchen Display'?<Link key={item.label} href="/kds" className="nav-item"><item.icon size={17}/>{item.label}</Link>:<button key={item.label} className={`nav-item ${activeNav===item.label?'active':''}`} onClick={()=>{setActiveNav(item.label);if(item.label!=='Point of Sale')notify(`${item.label} workspace is planned for the next module.`)}}><item.icon size={17}/>{item.label}{item.label==='Orders'&&<span style={{marginLeft:'auto',fontSize:10,background:'#edf2ed',padding:'3px 7px',borderRadius:8}}>4</span>}</button>)}</div></div>
   <div><div className="nav-label">PREFERENCES</div><div className="nav-list"><button className="nav-item" onClick={()=>notify('Settings module is coming next.')}><Settings size={17}/>Settings</button><button className="nav-item" onClick={()=>notify('Help centre is coming next.')}><CircleHelp size={17}/>Help & Support</button></div></div>
   <div className="sidebar-bottom"><div className="outlet-card"><div className="outlet-label">Current outlet</div><div className="outlet-name">Anovia Restaurant</div><div className="outlet-status"><span className="dot"/> POS terminal online</div><div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginTop:13,fontSize:10,color:'#758078'}}>Ranchi, Jharkhand <ChevronDown size={13}/></div></div><div style={{padding:'16px 12px 0',fontSize:10,color:'#a0aaa2'}}>NextDine v0.1 · Preview</div></div>
  </aside>
  <main className="main"><header className="topbar"><div className="crumb">Workspace&nbsp; / &nbsp;<b>{activeNav}</b></div><div className="top-actions"><div className="date-pill"><CalendarDays size={14}/> Sat, 28 Nov 2026</div><button className="icon-btn" aria-label="Notifications" onClick={()=>notify('You are all caught up.')}><Bell size={16}/></button><div className="avatar">KR</div><div style={{fontSize:11,fontWeight:700}}>Kumud Ranjan</div></div></header>
  <div className="content"><div className="page-head"><div><div className="eyebrow">Saturday · Service is live</div><h1 className="page-title">Point of Sale</h1><div className="page-sub">Take orders, manage your cart and collect payments from one workspace.</div></div><div className="head-right"><div className="date-pill"><Clock3 size={14}/> Shift started · 10:00 AM</div><button className="outline-btn" onClick={()=>notify('Register summary is not connected yet.')}><Wallet size={14}/> Register</button></div></div>
   <section className="stats"><div className="stat-card"><div className="stat-top">Today's sales <span className="stat-icon"><Wallet size={15}/></span></div><div className="stat-value">₹24,860</div><div className="stat-foot"><ArrowUpRight size={12} style={{display:'inline',verticalAlign:'middle'}}/> 12.8% vs yesterday</div></div><div className="stat-card"><div className="stat-top">Orders today <span className="stat-icon"><ShoppingBag size={15}/></span></div><div className="stat-value">86</div><div className="stat-foot">Across all order types</div></div><div className="stat-card"><div className="stat-top">Average order value <span className="stat-icon"><CreditCard size={15}/></span></div><div className="stat-value">₹289</div><div className="stat-foot"><ArrowUpRight size={12} style={{display:'inline',verticalAlign:'middle'}}/> 4.2% this week</div></div><div className="stat-card"><div className="stat-top">Open orders <span className="stat-icon"><Activity size={15}/></span></div><div className="stat-value">08</div><div className="stat-foot" style={{color:'#8a8f67'}}>3 need attention</div></div></section>
   <div className="pos-layout"><section className="catalog-panel"><div className="panel-head"><div><div className="panel-title">Menu catalogue</div><div className="panel-hint">Select an item to add it to the current order</div></div><div className="search"><Search size={15}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search menu items..."/><SlidersHorizontal size={14}/></div></div>
    <div className="category-row">{categories.map(c=><button key={c} className={`category ${category===c?'selected':''}`} onClick={()=>setCategory(c)}>{c}</button>)}</div>
    <div className="products">{filtered.map(p=><button key={p.id} className="product" onClick={()=>add(p)}><div className="product-art">{p.emoji}</div><div className="product-meta"><div style={{minWidth:0}}><div className="product-name">{p.name}</div><div className="product-desc">{p.category}</div></div><div className="product-price">{money(p.price)}</div></div><div className="add-hint">+ Add to order</div></button>)}</div>
    {filtered.length===0&&<div className="empty-cart">No menu items match your search.</div>}
    <div className="notice"><Sparkles size={13} style={{display:'inline',verticalAlign:'middle',marginRight:5,color:'#62866a'}}/> Preview catalogue for interface demonstration. Live menu, availability and pricing will load from the NextDine API after POS integration.</div>
   </section>
   <aside className="order-panel"><div className="order-head"><div className="order-head-row"><div><div className="panel-title">Current order</div><div className="order-id">Order #ND-02811 · New order</div></div><button className="icon-btn" aria-label="Clear order" onClick={()=>{setCart([]);setDiscount(0)}}><X size={15}/></button></div><div className="order-type">{['Dine in','Takeaway','Delivery'].map(t=><button key={t} className={`type-btn ${orderType===t?'active':''}`} onClick={()=>setOrderType(t)}>{t}</button>)}</div></div>
    <div className="customer-row"><Users size={15}/><span>Walk-in customer</span><button className="text-action" onClick={()=>notify('Customer selection will be connected to CRM.')}>+ Add</button></div>
    <div className="cart-items">{cart.length===0?<div className="empty-cart"><ShoppingCart size={24} style={{margin:'0 auto 9px',opacity:.5}}/><div>Your order is empty</div><div style={{marginTop:5}}>Choose items from the menu</div></div>:cart.map(p=><div className="cart-line" key={p.id}><div className="cart-emoji">{p.emoji}</div><div className="cart-info"><div className="cart-name">{p.name}</div><div className="cart-price">{money(p.price)} each</div></div><div className="qty"><button onClick={()=>change(p.id,-1)} aria-label="Decrease quantity"><Minus size={11}/></button><b>{p.qty}</b><button onClick={()=>change(p.id,1)} aria-label="Increase quantity"><Plus size={11}/></button></div><div style={{fontSize:10,fontWeight:700,minWidth:48,textAlign:'right'}}>{money(p.price*p.qty)}</div></div>)}</div>
    <div className="totals"><div className="total-row"><span>Subtotal</span><b>{money(subtotal)}</b></div><div className="total-row"><span>Tax estimate (5%)</span><b>{money(tax)}</b></div><div className="total-row"><span>Discount</span><button className="text-action" onClick={()=>setDiscount(discount?0:Math.round(subtotal*.05))}>{discount?`Remove ${money(discount)}`:'Add discount'}</button></div><div className="total-row grand"><span>Total due</span><span>{money(total)}</span></div></div>
    <div style={{padding:'0 18px 13px'}}><div style={{fontSize:10,fontWeight:700,color:'#6e7c72',marginBottom:8}}>PAYMENT METHOD</div><div style={{display:'flex',gap:7}}>{['UPI','Cash','Card'].map(m=><button key={m} className={`type-btn ${payment===m?'active':''}`} onClick={()=>setPayment(m)}>{m}</button>)}</div></div>
    <button className="primary-btn checkout" onClick={checkout}>Collect payment <span style={{marginLeft:'auto'}}>{money(total)}</span><ArrowUpRight size={15}/></button><div className="secure-note">Payment is a UI preview · No money will be collected</div>
   </aside></div>
   <div style={{display:'flex',justifyContent:'space-between',gap:10,marginTop:19,color:'#9aa49c',fontSize:10}}><span>© 2026 NextDine · The Open Restaurant Operating System</span><span>Secure workspace <Check size={11} style={{display:'inline',verticalAlign:'middle'}}/></span></div>
  </div></main>{toast&&<div className="toast">{toast}</div>}
 </div>;
}
