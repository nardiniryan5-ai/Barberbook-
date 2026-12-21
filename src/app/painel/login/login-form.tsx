'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { authClient } from '@/lib/auth-client';
import Link from 'next/link';
export default function LoginForm() {
  const router = useRouter(); const [email,setEmail]=useState(''); const [password,setPassword]=useState(''); const [error,setError]=useState(''); const [loading,setLoading]=useState(false);
  async function submit(event: React.FormEvent) { event.preventDefault(); setError(''); setLoading(true); const result = await authClient.signIn.email({ email,password }); setLoading(false); if (result.error) { setError('E-mail ou senha incorretos.'); return; } router.push('/painel'); router.refresh(); }
  return <form className="login-form" onSubmit={submit}><Link className="wordmark" href="/agendar/oficina-47"><span className="mark">O<span>47</span></span><span>Oficina 47<small>ÁREA DA EQUIPE</small></span></Link><p className="eyebrow">ACESSO PRIVADO</p><h2>Entrar no painel</h2><label>E-mail<input type="email" autoComplete="username" value={email} onChange={(e)=>setEmail(e.target.value)} required/></label><label>Senha<input type="password" autoComplete="current-password" value={password} onChange={(e)=>setPassword(e.target.value)} required/></label>{error&&<p className="error-message" role="alert">{error}</p>}<button className="primary-button" disabled={loading}>{loading?'Entrando…':'Entrar ↗'}</button><p className="login-hint">Credenciais fictícias estão no README local.</p></form>;
}
