'use client';
import { useEffect, useMemo, useState } from 'react';

type Catalog = { company: { name: string; accent: string }; locations: { id: string; name: string; address: string }[]; services: { id: string; location_id: string; name: string; description: string; duration_minutes: number; price_cents: number }[]; staff: { id: string; location_id: string; name: string; specialty: string }[] };
type Slot = { time: string; staffId: string; staffName: string };
const money = (value: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value / 100);
export default function BookingForm({ slug, data, today }: { slug: string; data: Catalog; today: string }) {
  const [locationId, setLocationId] = useState(data.locations[0]?.id ?? '');
  const services = useMemo(() => data.services.filter((s) => s.location_id === locationId), [data.services, locationId]);
  const [serviceId, setServiceId] = useState(data.services[0]?.id ?? '');
  const [staffId, setStaffId] = useState('');
  const [date, setDate] = useState(today);
  const [time, setTime] = useState('');
  const [slots, setSlots] = useState<Slot[]>([]);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState<{ manageUrl: string; staffName: string; status: string } | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const selected = services.find((s) => s.id === serviceId);
  const people = data.staff.filter((s) => s.location_id === locationId);
  const uniqueSlots = slots.filter((slot, index, all) => all.findIndex((other) => other.time === slot.time) === index);
  useEffect(() => {
    if (!locationId || !serviceId || !date) return;
    const controller = new AbortController();
    setLoading(true); setError(''); setTime('');
    const query = new URLSearchParams({ locationId, serviceId, date });
    if (staffId) query.set('staffId', staffId);
    fetch(`/api/public/${slug}/slots?${query}`, { signal: controller.signal }).then(async (response) => { if (!response.ok) throw new Error('Não foi possível carregar os horários.'); return response.json(); }).then((result) => {if(!controller.signal.aborted)setSlots(result.slots)}).catch((cause) => { if (cause.name !== 'AbortError') setError(cause.message); }).finally(() => {if(!controller.signal.aborted)setLoading(false)});
    return () => controller.abort();
  }, [slug, locationId, serviceId, staffId, date]);
  async function submit(event: React.FormEvent) {
    event.preventDefault(); setSending(true); setError('');
    try {
      const response = await fetch(`/api/public/${slug}/book`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ locationId, serviceId, staffId: staffId || undefined, date, time, name, email, phone }) });
      const result = await response.json();
      if (response.status === 409) { setSlots(result.slots ?? []); setTime(''); setError(result.error); document.getElementById('horarios')?.focus(); return; }
      if (!response.ok) throw new Error(result.error || 'Não foi possível agendar.');
      setSuccess(result);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível agendar.'); } finally { setSending(false); }
  }
  if (success) return <section className="booking-form confirmation" aria-live="polite"><span className="confirmation-symbol">✓</span><p className="eyebrow">RESERVA RECEBIDA</p><h2>{success.status === 'confirmed' ? 'Horário confirmado.' : 'Pedido recebido.'}</h2><p>{date.split('-').reverse().join('/')} às {time}, com {success.staffName}.</p><p>Uma mensagem foi registrada na caixa de saída local de teste.</p><a className="primary-button" href={success.manageUrl}>Ver ou alterar reserva ↗</a><a className="under-link" href={`/agendar/${slug}`}>Novo agendamento</a></section>;
  return <form className="booking-form" onSubmit={submit}>
    <div className="form-heading"><span className="eyebrow">FAÇA SUA RESERVA</span><span className="progress-line">01 — 05</span></div>
    <section className="form-section"><div className="section-index">01</div><div className="section-body"><h2>Onde vamos atender?</h2><div className="choice-row">{data.locations.map((loc) => <button type="button" key={loc.id} className={`choice ${locationId === loc.id ? 'selected' : ''}`} onClick={() => { setLocationId(loc.id); setServiceId(data.services.find((s) => s.location_id === loc.id)?.id ?? ''); setStaffId(''); }} aria-pressed={locationId === loc.id}><strong>{loc.name}</strong><small>{loc.address}</small></button>)}</div></div></section>
    <section className="form-section"><div className="section-index">02</div><div className="section-body"><h2>O que você precisa?</h2><div className="service-list">{services.map((service) => <button type="button" key={service.id} className={`service-choice ${serviceId === service.id ? 'selected' : ''}`} onClick={() => setServiceId(service.id)} aria-pressed={serviceId === service.id}><span className="radio"/><span className="service-name"><strong>{service.name}</strong><small>{service.description}</small></span><span className="service-meta"><strong>{money(service.price_cents)}</strong><small>{service.duration_minutes} min</small></span></button>)}</div></div></section>
    <section className="form-section"><div className="section-index">03</div><div className="section-body"><h2>Com quem?</h2><div className="person-row"><button type="button" className={`person-choice ${staffId === '' ? 'selected' : ''}`} onClick={() => setStaffId('')} aria-pressed={staffId === ''}>Qualquer disponível</button>{people.map((person) => <button type="button" key={person.id} className={`person-choice ${staffId === person.id ? 'selected' : ''}`} onClick={() => setStaffId(person.id)} aria-pressed={staffId === person.id}>{person.name}</button>)}</div></div></section>
    <section className="form-section"><div className="section-index">04</div><div className="section-body"><h2>Quando?</h2><label className="field-label" htmlFor="booking-date">Dia do atendimento</label><input id="booking-date" data-testid="date" type="date" min={today} value={date} onChange={(e) => setDate(e.target.value)} required/><div id="horarios" className="slot-heading" tabIndex={-1}><strong>Horários disponíveis</strong><span>{selected ? `${money(selected.price_cents)} · ${selected.duration_minutes} min` : ''}</span></div>{loading ? <p className="state-message">Consultando a agenda…</p> : uniqueSlots.length ? <div className="slot-grid">{uniqueSlots.map((slot) => <button type="button" key={slot.time} className={`slot ${time === slot.time ? 'selected' : ''}`} onClick={() => setTime(slot.time)} aria-pressed={time === slot.time}>{slot.time}</button>)}</div> : <p className="state-message">Nenhum horário livre nesse dia. Tente outra data ou profissional.</p>}</div></section>
    <section className="form-section last"><div className="section-index">05</div><div className="section-body"><h2>Seus dados</h2><div className="field-grid"><label>Nome completo<input data-testid="name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required minLength={2}/></label><label>E-mail<input data-testid="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required/></label><label>Telefone (opcional)<input value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="tel"/></label></div><p className="privacy-note">Usaremos seu e-mail para os detalhes desta reserva. Nesta demonstração, as mensagens ficam apenas na caixa de saída local.</p>{error && <p className="error-message" role="alert">{error}</p>}<button className="primary-button" type="submit" disabled={!time || sending}>{sending ? 'Confirmando…' : 'Confirmar horário ↗'}</button></div></section>
  </form>;
}
