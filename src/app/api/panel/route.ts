import { NextRequest, NextResponse } from 'next/server';
import { DateTime } from 'luxon';
import { randomBytes, createHash } from 'node:crypto';
import { pool } from '@/lib/db';
import { createBooking, getSlots } from '@/lib/booking';
import { currentScope, type Scope } from '@/lib/security';
import { auth } from '@/lib/auth';
import { queueEmail, queueTeamEmails } from '@/lib/email';

const bad = (message: string, status = 400) => NextResponse.json({ error: message }, { status });
const uuid = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
const day = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && DateTime.fromISO(value).toISODate() === value;
const time = (value: unknown): value is string => typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
const own = (scope: Scope, staffId: string) => scope.role === 'owner' || scope.staffId === staffId;
const localToDate = (date: string, clock: string, zone: string) => DateTime.fromISO(`${date}T${clock}:00`, { zone }).toUTC().toJSDate();
const originAllowed = (request: NextRequest) => !request.headers.get('origin') || request.headers.get('origin') === (process.env.BETTER_AUTH_URL ?? 'http://127.0.0.1:3000');

export async function GET(request: NextRequest) {
  const scope = await currentScope();
  if (!scope) return bad('Acesso restrito', 401);
  const p = request.nextUrl.searchParams;
  const view = p.get('view') ?? 'agenda';
  if (view === 'config') {
    const [company, locations, services, staff, hours, blocks, assignments, access, exceptions] = await Promise.all([
      pool.query('SELECT id,slug,name,accent,slot_minutes,lead_hours,max_advance_days,buffer_minutes,auto_confirm FROM companies WHERE id=$1', [scope.companyId]),
      pool.query('SELECT * FROM locations WHERE company_id=$1 ORDER BY name', [scope.companyId]),
      pool.query('SELECT * FROM services WHERE company_id=$1 ORDER BY name', [scope.companyId]),
      pool.query('SELECT * FROM staff WHERE company_id=$1 ORDER BY name', [scope.companyId]),
      pool.query('SELECT * FROM weekly_hours WHERE company_id=$1 ORDER BY weekday', [scope.companyId]),
      pool.query('SELECT * FROM blocks WHERE company_id=$1 AND end_at>now() ORDER BY start_at LIMIT 100', [scope.companyId]),
      pool.query('SELECT ss.staff_id,ss.service_id FROM staff_services ss JOIN staff p ON p.id=ss.staff_id WHERE p.company_id=$1', [scope.companyId]),
      pool.query('SELECT m.user_id,m.staff_id,m.role,u.email FROM memberships m JOIN "user" u ON u.id=m.user_id WHERE m.company_id=$1', [scope.companyId]),
      pool.query('SELECT * FROM schedule_exceptions WHERE company_id=$1 AND local_date>=CURRENT_DATE ORDER BY local_date LIMIT 100', [scope.companyId]),
    ]);
    return NextResponse.json({ company: company.rows[0], locations: locations.rows, services: services.rows, staff: scope.role === 'owner' ? staff.rows : staff.rows.filter((s) => s.id === scope.staffId), hours: scope.role === 'owner' ? hours.rows : hours.rows.filter((h) => h.staff_id === scope.staffId || h.staff_id === null), blocks: scope.role === 'owner' ? blocks.rows : blocks.rows.filter((b) => b.staff_id === scope.staffId), assignments: scope.role === 'owner' ? assignments.rows : [], access: scope.role === 'owner' ? access.rows : [], exceptions: scope.role === 'owner' ? exceptions.rows : exceptions.rows.filter((e) => e.staff_id === scope.staffId) });
  }
  const selectedDate = p.get('date') ?? DateTime.now().toISODate()!;
  if (!day(selectedDate)) return bad('Data inválida');
  const locationId = p.get('locationId'); const staffId = p.get('staffId'); const serviceId = p.get('serviceId');
  if ([locationId,staffId,serviceId].some((v) => v && !uuid(v))) return bad('Filtro inválido');
  if (scope.role === 'professional' && staffId && staffId !== scope.staffId) return bad('Fora do seu escopo', 403);
  if (view === 'slots') {
    const service = p.get('serviceId'); const location = p.get('locationId');
    if (!uuid(service) || !uuid(location)) return bad('Seleção inválida');
    const bookingId = p.get('bookingId');
    if (bookingId && !uuid(bookingId)) return bad('Reserva inválida');
    const existing = bookingId ? (await pool.query('SELECT id,staff_id,duration_minutes FROM bookings WHERE id=$1 AND company_id=$2', [bookingId,scope.companyId])).rows[0] : null;
    if (bookingId && (!existing || !own(scope,existing.staff_id))) return bad('Reserva não encontrada',404);
    const slots = await getSlots({ companyId: scope.companyId, locationId: location, serviceId: service, staffId: scope.role === 'professional' ? scope.staffId! : staffId || undefined, date: selectedDate, manual: true, excludeBookingId: existing?.id, durationMinutes: existing?.duration_minutes });
    return NextResponse.json({ slots });
  }
  if (view === 'report') {
    if (scope.role !== 'owner') return bad('Acesso restrito', 403);
    const from = p.get('from') ?? selectedDate; const to = p.get('to') ?? selectedDate;
    if (!day(from) || !day(to) || DateTime.fromISO(to).diff(DateTime.fromISO(from), 'days').days > 92 || to < from) return bad('Período inválido');
    const reportSql = `SELECT (b.start_at AT TIME ZONE l.timezone)::date::text AS date,b.status,COUNT(*)::int AS quantity,
      SUM(CASE WHEN b.status='completed' THEN b.price_cents ELSE 0 END)::int AS realized_cents,
      SUM(CASE WHEN b.status='confirmed' THEN b.price_cents ELSE 0 END)::int AS confirmed_cents
      FROM bookings b JOIN locations l ON l.id=b.location_id WHERE b.company_id=$1 AND (b.start_at AT TIME ZONE l.timezone)::date BETWEEN $2::date AND $3::date
      AND ($4::uuid IS NULL OR b.location_id=$4) AND ($5::uuid IS NULL OR b.staff_id=$5) AND ($6::uuid IS NULL OR b.service_id=$6)
      GROUP BY 1,b.status ORDER BY 1,b.status`;
    const rows = (await pool.query(reportSql, [scope.companyId,from,to,locationId,staffId,serviceId])).rows;
    if (p.get('format') === 'csv') {
      const csv = ['data;status;quantidade;realizado_centavos;confirmado_centavos', ...rows.map((r) => `${r.date};${r.status};${r.quantity};${r.realized_cents};${r.confirmed_cents}`)].join('\r\n');
      return new NextResponse(`\uFEFF${csv}`, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="relatorio-barberbook.csv"' } });
    }
    const length=DateTime.fromISO(to).diff(DateTime.fromISO(from),'days').days+1;
    const previousFrom=DateTime.fromISO(from).minus({days:length}).toISODate();
    const previousTo=DateTime.fromISO(from).minus({days:1}).toISODate();
    const previous=(await pool.query(reportSql,[scope.companyId,previousFrom,previousTo,locationId,staffId,serviceId])).rows;
    return NextResponse.json({ rows, previous, previousFrom, previousTo });
  }
  if (view === 'outbox') {
    if (scope.role !== 'owner') return bad('Acesso restrito', 403);
    const rows = (await pool.query('SELECT id,recipient,subject,body,event,created_at FROM outbox WHERE company_id=$1 ORDER BY created_at DESC LIMIT 50', [scope.companyId])).rows;
    return NextResponse.json({ rows });
  }
  const end = view === 'week' ? DateTime.fromISO(selectedDate).plus({ days: 6 }).toISODate() : selectedDate;
  const bookings = (await pool.query(`SELECT b.id,b.start_at,b.end_at,b.status,b.customer_name,b.customer_email,b.customer_phone,b.notes,b.price_cents,b.duration_minutes,
    b.location_id,b.service_id,b.staff_id,l.name AS location_name,l.timezone,s.name AS service_name,p.name AS staff_name
    FROM bookings b JOIN locations l ON l.id=b.location_id JOIN services s ON s.id=b.service_id JOIN staff p ON p.id=b.staff_id
    WHERE b.company_id=$1 AND (b.start_at AT TIME ZONE l.timezone)::date BETWEEN $2::date AND $3::date
    AND ($4::uuid IS NULL OR b.location_id=$4) AND ($5::uuid IS NULL OR b.staff_id=$5) AND ($6::uuid IS NULL OR b.service_id=$6)
    AND ($7::uuid IS NULL OR b.staff_id=$7) ORDER BY b.start_at,p.name`, [scope.companyId,selectedDate,end,locationId,staffId,serviceId,scope.role==='professional'?scope.staffId:null])).rows;
  return NextResponse.json({ bookings });
}

export async function POST(request: NextRequest) {
  if (!originAllowed(request)) return bad('Origem inválida', 403);
  const scope = await currentScope();
  if (!scope) return bad('Acesso restrito', 401);
  const body = await request.json().catch(() => null);
  if (!body || typeof body.action !== 'string') return bad('Ação inválida');
  try {
    if (body.action === 'manual') {
      if (!uuid(body.locationId) || !uuid(body.serviceId) || !day(body.date) || !time(body.time) || !body.name || !body.email) return bad('Dados inválidos');
      if (scope.role === 'professional' && body.staffId !== scope.staffId) return bad('Fora do seu escopo', 403);
      const result = await createBooking({ companyId: scope.companyId, locationId: body.locationId, serviceId: body.serviceId, staffId: body.staffId || undefined, date: body.date, time: body.time, name: String(body.name).slice(0,160), email: String(body.email).slice(0,200), phone: String(body.phone ?? '').slice(0,40), manual: true });
      return 'conflict' in result ? bad('Horário indisponível',409) : NextResponse.json(result);
    }
    if (['status','edit','reschedule'].includes(body.action)) {
      if (!uuid(body.id)) return bad('Reserva inválida');
      const current = (await pool.query('SELECT b.*,l.timezone FROM bookings b JOIN locations l ON l.id=b.location_id WHERE b.id=$1 AND b.company_id=$2', [body.id,scope.companyId])).rows[0];
      if (!current) return bad('Reserva não encontrada',404);
      if (!own(scope,current.staff_id)) return bad('Fora do seu escopo',403);
      if (body.action === 'edit') {
        if (typeof body.name !== 'string' || body.name.trim().length < 2 || typeof body.email !== 'string' || !body.email.includes('@')) return bad('Dados inválidos');
        await pool.query('UPDATE bookings SET customer_name=$1,customer_email=$2,customer_phone=$3,notes=$4 WHERE id=$5 AND company_id=$6', [body.name.trim().slice(0,160),body.email.trim().slice(0,200),String(body.phone ?? '').slice(0,40),String(body.notes ?? '').slice(0,1000),body.id,scope.companyId]);
        return NextResponse.json({ ok: true });
      }
      if (body.action === 'status') {
        const transitions: Record<string,string[]> = { pending:['confirmed','cancelled'],confirmed:['cancelled','completed','no_show'] };
        if (!transitions[current.status]?.includes(body.status)) return bad('Mudança de status não permitida',409);
        const client = await pool.connect();
        try { await client.query('BEGIN'); const saved = await client.query('UPDATE bookings SET status=$1 WHERE id=$2 AND company_id=$3 AND status=$4', [body.status,body.id,scope.companyId,current.status]); if (!saved.rowCount) { await client.query('ROLLBACK'); return bad('Reserva alterada por outra pessoa',409); }
          if (body.status === 'cancelled') { await client.query('UPDATE customer_tokens SET revoked_at=now() WHERE booking_id=$1', [body.id]); await queueEmail(client,{companyId:scope.companyId,bookingId:body.id,recipient:current.customer_email,subject:'Reserva cancelada',body:'A barbearia cancelou sua reserva.',event:'cancelled'}); await queueTeamEmails(client,{companyId:scope.companyId,bookingId:body.id,staffId:current.staff_id,subject:'Reserva cancelada',body:`${current.customer_name}: reserva cancelada.`,event:'cancelled',exclude:current.customer_email}); }
          await client.query('COMMIT'); return NextResponse.json({ ok:true }); } catch(error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
      }
      if (!day(body.date) || !time(body.time) || !['pending','confirmed'].includes(current.status)) return bad('Reagendamento inválido',409);
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const oldDay = DateTime.fromJSDate(current.start_at).setZone(current.timezone).toISODate()!;
        for (const d of [...new Set([oldDay,body.date as string])].sort()) await client.query('SELECT pg_advisory_xact_lock(hashtext($1),hashtext($2))', [current.location_id,d]);
        const locked = (await client.query('SELECT * FROM bookings WHERE id=$1 AND company_id=$2 FOR UPDATE', [body.id,scope.companyId])).rows[0];
        if (locked.status !== current.status || locked.start_at.getTime() !== current.start_at.getTime()) { await client.query('ROLLBACK'); return bad('Reserva alterada por outra pessoa',409); }
        const slots = await getSlots({ companyId:scope.companyId,locationId:current.location_id,serviceId:current.service_id,staffId:current.staff_id,date:body.date,manual:true,excludeBookingId:body.id,durationMinutes:current.duration_minutes },client);
        if (!slots.some((s) => s.time === body.time)) { await client.query('ROLLBACK'); return bad('Horário indisponível',409); }
        const start = localToDate(body.date,body.time,current.timezone); const end = new Date(start.getTime()+current.duration_minutes*60000); const buffer = current.start_at.getTime()-current.occupied_start_at.getTime();
        await client.query('UPDATE bookings SET start_at=$1,end_at=$2,occupied_start_at=$3,occupied_end_at=$4 WHERE id=$5', [start,end,new Date(start.getTime()-buffer),new Date(end.getTime()+buffer),body.id]);
        await client.query('UPDATE customer_tokens SET revoked_at=now() WHERE booking_id=$1', [body.id]);
        const token = randomBytes(32).toString('base64url'); const hash = createHash('sha256').update(token).digest('hex');
        await client.query('INSERT INTO customer_tokens(booking_id,token_hash,expires_at) VALUES($1,$2,$3)', [body.id,hash,new Date(Date.now()+30*86400000)]);
        const url = `${process.env.NEXT_PUBLIC_APP_URL}/cliente/${token}`;
        await queueEmail(client,{companyId:scope.companyId,bookingId:body.id,recipient:current.customer_email,subject:'Reserva reagendada',body:`Novo horário: ${body.date} ${body.time}. Gerencie em ${url}`,event:'rescheduled'});
        await queueTeamEmails(client,{companyId:scope.companyId,bookingId:body.id,staffId:current.staff_id,subject:'Reserva reagendada',body:`${current.customer_name}: ${body.date} ${body.time}.`,event:'rescheduled',exclude:current.customer_email});
        await client.query('COMMIT'); return NextResponse.json({ ok:true });
      } catch(error) { await client.query('ROLLBACK'); if ((error as {code?:string}).code==='23P01') return bad('Horário indisponível',409); throw error; } finally { client.release(); }
    }
    if (body.action === 'block') {
      if (!uuid(body.locationId) || !day(body.date) || !time(body.start) || !time(body.end) || body.start >= body.end) return bad('Bloqueio inválido');
      const location = (await pool.query('SELECT * FROM locations WHERE id=$1 AND company_id=$2', [body.locationId,scope.companyId])).rows[0];
      if (!location) return bad('Unidade inválida',404);
      const staffId = scope.role === 'professional' ? scope.staffId : body.staffId || null;
      if (staffId && !(await pool.query('SELECT 1 FROM staff WHERE id=$1 AND company_id=$2 AND location_id=$3', [staffId,scope.companyId,body.locationId])).rowCount) return bad('Profissional inválido',404);
      const start = localToDate(body.date,body.start,location.timezone); const end = localToDate(body.date,body.end,location.timezone);
      const client = await pool.connect();
      try { await client.query('BEGIN'); await client.query('SELECT pg_advisory_xact_lock(hashtext($1),hashtext($2))', [body.locationId,body.date]);
        const existing = await client.query("SELECT 1 FROM bookings WHERE company_id=$1 AND location_id=$2 AND ($3::uuid IS NULL OR staff_id=$3) AND status IN ('pending','confirmed') AND start_at<$5 AND end_at>$4 LIMIT 1", [scope.companyId,body.locationId,staffId,start,end]);
        if (existing.rowCount) { await client.query('ROLLBACK'); return bad('Há reservas nesse intervalo. Reagende ou cancele antes de bloquear.',409); }
        await client.query('INSERT INTO blocks(company_id,location_id,staff_id,start_at,end_at,reason) VALUES($1,$2,$3,$4,$5,$6)', [scope.companyId,body.locationId,staffId,start,end,String(body.reason??'').slice(0,200)]);
        await client.query('COMMIT'); return NextResponse.json({ok:true}); } catch(error) {await client.query('ROLLBACK');throw error;} finally {client.release();}
    }
    if (body.action === 'deleteBlock') {
      if (!uuid(body.id)) return bad('Bloqueio inválido');
      const result = await pool.query('DELETE FROM blocks WHERE id=$1 AND company_id=$2 AND ($3::uuid IS NULL OR staff_id=$3)', [body.id,scope.companyId,scope.role==='professional'?scope.staffId:null]);
      return result.rowCount ? NextResponse.json({ok:true}) : bad('Bloqueio não encontrado',404);
    }
    if (body.action === 'exception') {
      if (!uuid(body.locationId) || !day(body.date) || !time(body.open) || !time(body.close) || body.open>=body.close) return bad('Exceção inválida');
      const location = (await pool.query('SELECT id FROM locations WHERE id=$1 AND company_id=$2', [body.locationId,scope.companyId])).rows[0];
      if (!location) return bad('Unidade não encontrada',404);
      const staffId = scope.role==='professional' ? scope.staffId : body.staffId || null;
      if (staffId && !(await pool.query('SELECT 1 FROM staff WHERE id=$1 AND company_id=$2 AND location_id=$3', [staffId,scope.companyId,body.locationId])).rowCount) return bad('Profissional inválido',404);
      const client = await pool.connect(); const toMin=(v:string)=>Number(v.slice(0,2))*60+Number(v.slice(3,5));
      try { await client.query('BEGIN');await client.query('SELECT pg_advisory_xact_lock(hashtext($1),hashtext($2))',[body.locationId,body.date]);
        const existing=await client.query("SELECT 1 FROM bookings b JOIN locations l ON l.id=b.location_id WHERE b.company_id=$1 AND b.location_id=$2 AND ($3::uuid IS NULL OR b.staff_id=$3) AND (b.start_at AT TIME ZONE l.timezone)::date=$4::date AND b.status IN ('pending','confirmed') LIMIT 1",[scope.companyId,body.locationId,staffId,body.date]);
        if(existing.rowCount){await client.query('ROLLBACK');return bad('Há reservas nesse dia. Reagende ou cancele antes de alterar o expediente.',409);}
        await client.query('DELETE FROM schedule_exceptions WHERE company_id=$1 AND location_id=$2 AND local_date=$3 AND staff_id IS NOT DISTINCT FROM $4::uuid',[scope.companyId,body.locationId,body.date,staffId]);
        await client.query('INSERT INTO schedule_exceptions(company_id,location_id,staff_id,local_date,closed,open_minute,close_minute,note) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[scope.companyId,body.locationId,staffId,body.date,!!body.closed,toMin(body.open),toMin(body.close),String(body.note??'').slice(0,200)]);
        await client.query('COMMIT');return NextResponse.json({ok:true});}catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
    }
    if (body.action === 'deleteException') {
      if(!uuid(body.id))return bad('Exceção inválida');
      const result=await pool.query('DELETE FROM schedule_exceptions WHERE id=$1 AND company_id=$2 AND ($3::uuid IS NULL OR staff_id=$3)',[body.id,scope.companyId,scope.role==='professional'?scope.staffId:null]);
      return result.rowCount?NextResponse.json({ok:true}):bad('Exceção não encontrada',404);
    }
    if (scope.role !== 'owner') return bad('Acesso restrito',403);
    if (body.action === 'access') {
      if (!uuid(body.staffId) || typeof body.email !== 'string' || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(body.email) || typeof body.password !== 'string' || body.password.length < 8) return bad('Acesso inválido');
      const person = (await pool.query('SELECT id,name FROM staff WHERE id=$1 AND company_id=$2', [body.staffId,scope.companyId])).rows[0];
      if (!person) return bad('Profissional não encontrado',404);
      if ((await pool.query('SELECT 1 FROM "user" WHERE email=$1', [body.email])).rowCount) return bad('E-mail já cadastrado. Use outra conta ou solicite redefinição.',409);
      const created = await auth.api.signUpEmail({ body: { name: person.name, email: body.email, password: body.password } });
      if (!created?.user?.id) return bad('Não foi possível criar o acesso',500);
      await pool.query("INSERT INTO memberships(user_id,company_id,role,staff_id) VALUES($1,$2,'professional',$3)", [created.user.id,scope.companyId,body.staffId]);
      return NextResponse.json({ok:true});
    }
    if (body.action === 'revokeAccess') {
      if (typeof body.userId !== 'string') return bad('Acesso inválido');
      const result = await pool.query("DELETE FROM memberships WHERE user_id=$1 AND company_id=$2 AND role='professional' RETURNING user_id", [body.userId,scope.companyId]);
      if (!result.rowCount) return bad('Acesso não encontrado',404);
      await pool.query('DELETE FROM "session" WHERE "userId"=$1', [body.userId]);
      return NextResponse.json({ok:true});
    }
    if (body.action === 'staffServices') {
      if (!uuid(body.staffId) || !Array.isArray(body.serviceIds) || body.serviceIds.some((id:unknown)=>!uuid(id))) return bad('Serviços inválidos');
      const person = (await pool.query('SELECT location_id FROM staff WHERE id=$1 AND company_id=$2', [body.staffId,scope.companyId])).rows[0];
      if (!person) return bad('Profissional não encontrado',404);
      const valid = await pool.query('SELECT id FROM services WHERE company_id=$1 AND location_id=$2 AND id=ANY($3::uuid[])', [scope.companyId,person.location_id,body.serviceIds]);
      if (valid.rowCount !== body.serviceIds.length) return bad('Serviço fora da unidade',400);
      const client = await pool.connect();
      try { await client.query('BEGIN');await client.query('DELETE FROM staff_services WHERE staff_id=$1', [body.staffId]);for(const id of body.serviceIds)await client.query('INSERT INTO staff_services(staff_id,service_id) VALUES($1,$2)', [body.staffId,id]);await client.query('COMMIT');return NextResponse.json({ok:true}); } catch(error){await client.query('ROLLBACK');throw error;} finally{client.release();}
    }
    if (body.action === 'company') {
      if (typeof body.name !== 'string' || body.name.trim().length < 2 || !Number.isInteger(body.slotMinutes) || !Number.isInteger(body.leadHours) || !Number.isInteger(body.bufferMinutes)) return bad('Configuração inválida');
      await pool.query('UPDATE companies SET name=$1,slot_minutes=$2,lead_hours=$3,buffer_minutes=$4,auto_confirm=$5 WHERE id=$6', [body.name.trim().slice(0,160),body.slotMinutes,body.leadHours,body.bufferMinutes,!!body.autoConfirm,scope.companyId]);
      return NextResponse.json({ok:true});
    }
    if (body.action === 'location') {
      if (typeof body.name !== 'string' || body.name.trim().length < 2 || typeof body.timezone !== 'string' || !DateTime.now().setZone(body.timezone).isValid) return bad('Unidade inválida');
      if (body.id && !uuid(body.id)) return bad('Unidade inválida');
      const result = body.id ? await pool.query('UPDATE locations SET name=$1,address=$2,phone=$3,timezone=$4,active=$5 WHERE id=$6 AND company_id=$7 RETURNING id', [body.name.trim(),String(body.address??''),String(body.phone??''),body.timezone,!!body.active,body.id,scope.companyId]) : await pool.query('INSERT INTO locations(company_id,name,address,phone,timezone) VALUES($1,$2,$3,$4,$5) RETURNING id', [scope.companyId,body.name.trim(),String(body.address??''),String(body.phone??''),body.timezone]);
      return result.rowCount ? NextResponse.json({id:result.rows[0].id}) : bad('Unidade não encontrada',404);
    }
    if (body.action === 'service') {
      if (!uuid(body.locationId) || typeof body.name !== 'string' || !Number.isInteger(body.durationMinutes) || !Number.isInteger(body.priceCents)) return bad('Serviço inválido');
      if (!(await pool.query('SELECT 1 FROM locations WHERE id=$1 AND company_id=$2', [body.locationId,scope.companyId])).rowCount) return bad('Unidade inválida',404);
      if (body.id && !uuid(body.id)) return bad('Serviço inválido');
      const values = [body.name.trim().slice(0,160),String(body.description??'').slice(0,1000),body.durationMinutes,body.priceCents,!!body.active,body.locationId,scope.companyId];
      const result = body.id ? await pool.query('UPDATE services SET name=$1,description=$2,duration_minutes=$3,price_cents=$4,active=$5 WHERE id=$8 AND location_id=$6 AND company_id=$7 RETURNING id', [...values,body.id]) : await pool.query('INSERT INTO services(name,description,duration_minutes,price_cents,active,location_id,company_id) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id', values);
      return result.rowCount ? NextResponse.json({id:result.rows[0].id}) : bad('Serviço não encontrado',404);
    }
    if (body.action === 'staff') {
      if (!uuid(body.locationId) || typeof body.name !== 'string' || body.name.trim().length < 2) return bad('Profissional inválido');
      if (!(await pool.query('SELECT 1 FROM locations WHERE id=$1 AND company_id=$2', [body.locationId,scope.companyId])).rowCount) return bad('Unidade inválida',404);
      if (body.id && !uuid(body.id)) return bad('Profissional inválido');
      const values = [body.name.trim().slice(0,160),String(body.email??'').slice(0,200),String(body.specialty??'').slice(0,160),!!body.active,body.locationId,scope.companyId];
      const result = body.id ? await pool.query('UPDATE staff SET name=$1,email=$2,specialty=$3,active=$4 WHERE id=$7 AND location_id=$5 AND company_id=$6 RETURNING id', [...values,body.id]) : await pool.query('INSERT INTO staff(name,email,specialty,active,location_id,company_id) VALUES($1,$2,$3,$4,$5,$6) RETURNING id', values);
      return result.rowCount ? NextResponse.json({id:result.rows[0].id}) : bad('Profissional não encontrado',404);
    }
    if (body.action === 'hours') {
      if (!uuid(body.locationId) || !Number.isInteger(body.weekday) || body.weekday<0 || body.weekday>6 || !time(body.open) || !time(body.close) || body.open>=body.close) return bad('Expediente inválido');
      if (!(await pool.query('SELECT 1 FROM locations WHERE id=$1 AND company_id=$2', [body.locationId,scope.companyId])).rowCount) return bad('Unidade inválida',404);
      const staffId = body.staffId || null;
      if (staffId && (!uuid(staffId) || !(await pool.query('SELECT 1 FROM staff WHERE id=$1 AND location_id=$2 AND company_id=$3', [staffId,body.locationId,scope.companyId])).rowCount)) return bad('Profissional inválido',404);
      const toMin = (v: string) => Number(v.slice(0,2))*60+Number(v.slice(3,5));
      const bStart = body.breakStart && time(body.breakStart) ? toMin(body.breakStart) : null; const bEnd = body.breakEnd && time(body.breakEnd) ? toMin(body.breakEnd) : null;
      const client = await pool.connect();
      try { await client.query('BEGIN'); await client.query('DELETE FROM weekly_hours WHERE company_id=$1 AND location_id=$2 AND weekday=$3 AND staff_id IS NOT DISTINCT FROM $4::uuid', [scope.companyId,body.locationId,body.weekday,staffId]); await client.query('INSERT INTO weekly_hours(company_id,location_id,staff_id,weekday,open_minute,close_minute,break_start_minute,break_end_minute,closed) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)', [scope.companyId,body.locationId,staffId,body.weekday,toMin(body.open),toMin(body.close),bStart,bEnd,!!body.closed]); await client.query('COMMIT'); return NextResponse.json({ok:true}); } catch(error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
    }
    return bad('Ação desconhecida');
  } catch (error) { console.error(error); return bad('Não foi possível salvar. Revise os dados.',500); }
}
