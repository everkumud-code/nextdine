'use client';

import { FormEvent, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { login } from '@/lib/api-client';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError('');
    try { await login(email, password); router.replace('/'); }
    catch (e) { setError(e instanceof Error ? e.message : 'Unable to sign in'); }
    finally { setBusy(false); }
  }
  return <main style={{minHeight:'100vh',display:'grid',placeItems:'center',padding:24,background:'#f4f7f3'}}>
    <section style={{width:'100%',maxWidth:420,background:'#fff',border:'1px solid #e4ebe4',borderRadius:20,padding:32,boxShadow:'0 18px 60px #183d2410'}}>
      <div style={{display:'flex',alignItems:'center',gap:12,marginBottom:30}}>
        <div style={{width:42,height:42,borderRadius:13,background:'#1f5139',color:'#fff',display:'grid',placeItems:'center',fontWeight:800,fontSize:21}}>N</div>
        <div><div style={{fontSize:22,fontWeight:800,color:'#1d2922'}}>NextDine</div><div style={{fontSize:10,letterSpacing:1.4,color:'#78847c'}}>RESTAURANT OPERATING SYSTEM</div></div>
      </div>
      <h1 style={{fontSize:25,margin:'0 0 7px',color:'#1d2922'}}>Welcome back</h1>
      <p style={{fontSize:13,color:'#78847c',margin:'0 0 25px'}}>Sign in to your restaurant workspace.</p>
      <form onSubmit={submit} style={{display:'grid',gap:14}}>
        <label style={{fontSize:12,fontWeight:700,color:'#526157'}}>Email address<input required type="email" autoComplete="username" value={email} onChange={e=>setEmail(e.target.value)} style={field}/></label>
        <label style={{fontSize:12,fontWeight:700,color:'#526157'}}>Password<input required type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} style={field}/></label>
        {error&&<p role="alert" style={{margin:0,color:'#a33d35',fontSize:12}}>{error}</p>}
        <button disabled={busy} style={{border:0,borderRadius:10,padding:14,background:busy?'#78917e':'#1f5139',color:'#fff',fontWeight:700,cursor:busy?'wait':'pointer'}}>{busy?'Signing in…':'Sign in securely'}</button>
      </form>
      <p style={{fontSize:11,lineHeight:1.6,color:'#8a968d',marginTop:22}}>Development note: this preview stores tokens in tab-scoped session storage. For production, move refresh-token handling to Secure, HttpOnly, SameSite cookies through a server-side session/BFF.</p>
      <Link href="/" style={{display:'inline-block',marginTop:8,color:'#1f5139',fontSize:12}}>← Back to POS preview</Link>
    </section>
  </main>;
}
const field = {display:'block',width:'100%',marginTop:7,padding:'12px 13px',border:'1px solid #dfe7df',borderRadius:9,outlineColor:'#789b7d',fontSize:14,color:'#1d2922',background:'#fff'};
