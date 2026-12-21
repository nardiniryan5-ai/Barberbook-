import { notFound } from 'next/navigation';
import { DateTime } from 'luxon';
import { catalog } from '@/lib/booking';
import BookingForm from './booking-form';

export default async function BookingPage({ params }: { params: Promise<{ loja: string }> }) {
  const { loja } = await params;
  const data = await catalog(loja);
  if (!data) notFound();
  const today = DateTime.now().setZone(data.locations[0]?.timezone || 'America/Sao_Paulo').toISODate()!;
  return <div className="booking-shell">
    <header className="public-header"><a className="wordmark" href={`/agendar/${loja}`}><span className="mark">O<span>47</span></span><span>{data.company.name}<small>AGENDA DA BARBEARIA</small></span></a><span className="header-note">UM TEMPO RESERVADO PARA VOCÊ</span><a className="header-link" href="/painel">Área da equipe ↗</a></header>
    <main className="booking-main"><aside className="booking-intro"><p className="eyebrow">AGENDA / {new Date().getFullYear()}</p><h1>Seu próximo<br/><em>horário.</em></h1><p>Escolha o serviço, a pessoa e um momento que caiba no seu dia.</p><div className="intro-rule"/><p className="fine">Atendimento com hora marcada.<br/>Dados fictícios nesta demonstração.</p></aside>
      <BookingForm slug={loja} data={data} today={today}/></main>
    <footer className="public-footer"><span>{data.company.name} · demonstração</span><span>Escolha com calma. A agenda é atualizada em tempo real.</span></footer>
  </div>;
}
