import { createHash, randomBytes } from 'node:crypto';
import { DateTime } from 'luxon';
import type { PoolClient } from 'pg';
import { pool } from './db';
import { db } from './db';
import { companies } from './schema';
import { eq } from 'drizzle-orm';
import { queueEmail, queueTeamEmails } from './email';

type Queryable = Pick<PoolClient, 'query'>;
export type Slot = { time: string; staffId: string; staffName: string };
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
const newToken = () => randomBytes(32).toString('base64url');
const clock = (value: number) => `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;
const utcFromLocal = (date: string, time: string, zone: string) => {
  const local = DateTime.fromISO(`${date}T${time}:00`, { zone });
  if (!local.isValid || local.toFormat('yyyy-MM-dd HH:mm') !== `${date} ${time}` || local.getPossibleOffsets().length > 1) throw new Error('INVALID_TIME');
  return local.toUTC().toJSDate();
};
const localDay = (date: string, zone: string) => {
  const day = DateTime.fromISO(date, { zone });
  if (!day.isValid || day.toISODate() !== date) throw new Error('INVALID_DATE');
  return day;
};

export async function catalog(slug: string) {
  const company = (await db.select().from(companies).where(eq(companies.slug, slug)))[0];
  if (!company) return null;
  const [loc, svc, people] = await Promise.all([
    pool.query('SELECT id,name,address,phone,timezone FROM locations WHERE company_id=$1 AND active=true ORDER BY name', [company.id]),
    pool.query('SELECT id,location_id,name,description,duration_minutes,price_cents,color FROM services WHERE company_id=$1 AND active=true ORDER BY name', [company.id]),
    pool.query('SELECT id,location_id,name,specialty FROM staff WHERE company_id=$1 AND active=true ORDER BY name', [company.id]),
  ]);
  return { company, locations: loc.rows, services: svc.rows, staff: people.rows };
}

export async function getSlots(input: { companyId: string; locationId: string; serviceId: string; staffId?: string; date: string; manual?: boolean; excludeBookingId?: string; durationMinutes?: number }, q: Queryable = pool): Promise<Slot[]> {
  const { companyId, locationId, serviceId, date } = input;
  const context = (await q.query(`SELECT c.slot_minutes,c.lead_hours,c.max_advance_days,c.buffer_minutes,l.timezone,s.duration_minutes
    FROM companies c JOIN locations l ON l.company_id=c.id JOIN services s ON s.company_id=c.id AND s.location_id=l.id
    WHERE c.id=$1 AND l.id=$2 AND s.id=$3 AND l.active AND s.active`, [companyId, locationId, serviceId])).rows[0];
  if (!context) return [];
  const duration = input.durationMinutes ?? context.duration_minutes;
  const day = localDay(date, context.timezone);
  const today = DateTime.now().setZone(context.timezone).startOf('day');
  if (day < today || day > today.plus({ days: context.max_advance_days })) return [];
  const eligible = (await q.query(`SELECT p.id,p.name FROM staff p WHERE p.company_id=$1 AND p.location_id=$2 AND p.active
    AND ($4::uuid IS NULL OR p.id=$4) AND (NOT EXISTS (SELECT 1 FROM staff_services x WHERE x.staff_id=p.id)
    OR EXISTS (SELECT 1 FROM staff_services x WHERE x.staff_id=p.id AND x.service_id=$3)) ORDER BY p.name`,
    [companyId, locationId, serviceId, input.staffId || null])).rows;
  if (!eligible.length) return [];
  const hours = (await q.query('SELECT staff_id,open_minute,close_minute,break_start_minute,break_end_minute,closed FROM weekly_hours WHERE company_id=$1 AND location_id=$2 AND weekday=$3', [companyId, locationId, day.weekday % 7])).rows;
  const exceptions = (await q.query('SELECT staff_id,open_minute,close_minute,break_start_minute,break_end_minute,closed FROM schedule_exceptions WHERE company_id=$1 AND location_id=$2 AND local_date=$3', [companyId,locationId,date])).rows;
  const base = exceptions.find((h) => h.staff_id === null) ?? hours.find((h) => h.staff_id === null);
  if (!base || base.closed) return [];
  const dayStart = day.startOf('day').toUTC().toJSDate();
  const dayEnd = day.plus({ days: 1 }).startOf('day').toUTC().toJSDate();
  const [blockRows, bookedRows] = await Promise.all([
    q.query('SELECT staff_id,start_at,end_at FROM blocks WHERE company_id=$1 AND location_id=$2 AND start_at<$4 AND end_at>$3', [companyId, locationId, dayStart, dayEnd]),
    q.query(`SELECT id,staff_id,occupied_start_at,occupied_end_at FROM bookings WHERE company_id=$1 AND location_id=$2
      AND status IN ('pending','confirmed','completed') AND occupied_start_at<$4 AND occupied_end_at>$3`, [companyId, locationId, dayStart, dayEnd]),
  ]);
  const result: Slot[] = [];
  for (let startMinute = base.open_minute; startMinute + duration <= base.close_minute; startMinute += context.slot_minutes) {
    if (base.break_start_minute != null && startMinute < base.break_end_minute && startMinute + duration > base.break_start_minute) continue;
    const time = clock(startMinute);
    let start: Date;
    try { start = utcFromLocal(date, time, context.timezone); } catch { continue; }
    const end = new Date(start.getTime() + duration * 60000);
    if (start.getTime() < Date.now() + (input.manual ? 0 : context.lead_hours * 3600000)) continue;
    const occupiedStart = new Date(start.getTime() - context.buffer_minutes * 60000);
    const occupiedEnd = new Date(end.getTime() + context.buffer_minutes * 60000);
    for (const person of eligible) {
      const own = exceptions.find((h) => h.staff_id === person.id) ?? hours.find((h) => h.staff_id === person.id);
      if (own?.closed) continue;
      if (own && (startMinute < own.open_minute || startMinute + duration > own.close_minute)) continue;
      if (own?.break_start_minute != null && startMinute < own.break_end_minute && startMinute + duration > own.break_start_minute) continue;
      if (blockRows.rows.some((b) => (!b.staff_id || b.staff_id === person.id) && b.start_at < end && b.end_at > start)) continue;
      if (bookedRows.rows.some((b) => b.id !== input.excludeBookingId && b.staff_id === person.id && b.occupied_start_at < occupiedEnd && b.occupied_end_at > occupiedStart)) continue;
      result.push({ time, staffId: person.id, staffName: person.name });
      if (!input.staffId) break;
    }
  }
  return result;
}

type BookingInput = { companyId: string; locationId: string; serviceId: string; staffId?: string; date: string; time: string; name: string; email: string; phone?: string; notes?: string; manual?: boolean };
export async function createBooking(input: BookingInput) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1),hashtext($2))', [input.locationId, input.date]);
    const slot = (await getSlots(input, client)).find((x) => x.time === input.time);
    if (!slot) { await client.query('ROLLBACK'); return { conflict: true as const }; }
    const details = (await client.query(`SELECT s.duration_minutes,s.price_cents,l.timezone,c.buffer_minutes,c.auto_confirm,c.name AS company_name
      FROM services s JOIN locations l ON l.id=s.location_id JOIN companies c ON c.id=s.company_id
      WHERE s.id=$1 AND l.id=$2 AND c.id=$3`, [input.serviceId, input.locationId, input.companyId])).rows[0];
    const start = utcFromLocal(input.date, input.time, details.timezone);
    const end = new Date(start.getTime() + details.duration_minutes * 60000);
    const occupiedStart = new Date(start.getTime() - details.buffer_minutes * 60000);
    const occupiedEnd = new Date(end.getTime() + details.buffer_minutes * 60000);
    const booking = (await client.query(`INSERT INTO bookings(company_id,location_id,service_id,staff_id,customer_name,customer_email,customer_phone,notes,start_at,end_at,occupied_start_at,occupied_end_at,duration_minutes,price_cents,status)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id,status`,
      [input.companyId,input.locationId,input.serviceId,slot.staffId,input.name,input.email,input.phone || '',input.notes || '',start,end,occupiedStart,occupiedEnd,details.duration_minutes,details.price_cents,details.auto_confirm ? 'confirmed' : 'pending'])).rows[0];
    const token = newToken();
    await client.query('INSERT INTO customer_tokens(booking_id,token_hash,expires_at) VALUES($1,$2,$3)', [booking.id, hashToken(token), new Date(Date.now() + 30 * 86400000)]);
    const url = `${process.env.NEXT_PUBLIC_APP_URL ?? 'http://127.0.0.1:3000'}/cliente/${token}`;
    const subject = booking.status === 'confirmed' ? `Reserva confirmada — ${details.company_name}` : `Pedido de reserva recebido — ${details.company_name}`;
    const body = `${input.name}, seu horário é ${input.date} às ${input.time} com ${slot.staffName}. Gerencie em ${url}`;
    await queueEmail(client,{companyId:input.companyId,bookingId:booking.id,recipient:input.email,subject,body,event:'created'});
    await queueTeamEmails(client,{companyId:input.companyId,bookingId:booking.id,staffId:slot.staffId,subject:`Nova reserva — ${input.name}`,body:`${input.date} às ${input.time}; ${slot.staffName}; ${input.name}.`,event:'created',exclude:input.email});
    await client.query('COMMIT');
    return { id: booking.id as string, status: booking.status as string, manageUrl: url, staffName: slot.staffName };
  } catch (error) { await client.query('ROLLBACK'); if ((error as { code?: string }).code === '23P01') return { conflict: true as const }; throw error; }
  finally { client.release(); }
}

export async function getCustomerBooking(token: string) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  return (await pool.query(`SELECT b.*,s.name AS service_name,p.name AS staff_name,l.name AS location_name,l.timezone,c.slug,c.name AS company_name
    FROM customer_tokens t JOIN bookings b ON b.id=t.booking_id JOIN services s ON s.id=b.service_id JOIN staff p ON p.id=b.staff_id
    JOIN locations l ON l.id=b.location_id JOIN companies c ON c.id=b.company_id
    WHERE t.token_hash=$1 AND t.revoked_at IS NULL AND t.expires_at>now()`, [hashToken(token)])).rows[0] ?? null;
}

export async function changeCustomerBooking(token: string, action: { type: 'cancel' } | { type: 'reschedule'; date: string; time: string }) {
  const current = await getCustomerBooking(token);
  if (!current || !['pending','confirmed'].includes(current.status) || current.start_at <= new Date()) return { conflict: true as const };
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const lockDates = [DateTime.fromJSDate(current.start_at).setZone(current.timezone).toISODate()!, ...(action.type === 'reschedule' ? [action.date] : [])].sort();
    for (const date of [...new Set(lockDates)]) await client.query('SELECT pg_advisory_xact_lock(hashtext($1),hashtext($2))', [current.location_id, date]);
    const row = (await client.query('SELECT * FROM bookings WHERE id=$1 FOR UPDATE', [current.id])).rows[0];
    if (!row || row.status !== current.status || row.start_at.getTime() !== current.start_at.getTime()) { await client.query('ROLLBACK'); return { conflict: true as const }; }
    if (action.type === 'cancel') {
      await client.query("UPDATE bookings SET status='cancelled' WHERE id=$1", [current.id]);
      await client.query('UPDATE customer_tokens SET revoked_at=now() WHERE booking_id=$1', [current.id]);
      await queueEmail(client,{companyId:current.company_id,bookingId:current.id,recipient:current.customer_email,subject:`Reserva cancelada — ${current.company_name}`,body:'Sua reserva foi cancelada.',event:'cancelled'});
      await queueTeamEmails(client,{companyId:current.company_id,bookingId:current.id,staffId:current.staff_id,subject:'Reserva cancelada',body:`${current.customer_name} cancelou a reserva.`,event:'cancelled',exclude:current.customer_email});
      await client.query('COMMIT'); return { cancelled: true as const };
    }
    const slots = await getSlots({ companyId: current.company_id, locationId: current.location_id, serviceId: current.service_id, staffId: current.staff_id, date: action.date, excludeBookingId: current.id, durationMinutes: current.duration_minutes }, client);
    if (!slots.some((s) => s.time === action.time)) { await client.query('ROLLBACK'); return { conflict: true as const }; }
    const start = utcFromLocal(action.date, action.time, current.timezone);
    const end = new Date(start.getTime() + current.duration_minutes * 60000);
    const buffer = (current.start_at.getTime() - current.occupied_start_at.getTime()) / 60000;
    await client.query('UPDATE bookings SET start_at=$2,end_at=$3,occupied_start_at=$4,occupied_end_at=$5 WHERE id=$1',
      [current.id,start,end,new Date(start.getTime()-buffer*60000),new Date(end.getTime()+buffer*60000)]);
    await client.query('UPDATE customer_tokens SET revoked_at=now() WHERE booking_id=$1', [current.id]);
    const nextToken = newToken();
    await client.query('INSERT INTO customer_tokens(booking_id,token_hash,expires_at) VALUES($1,$2,$3)', [current.id,hashToken(nextToken),new Date(Date.now()+30*86400000)]);
    const url = `${process.env.NEXT_PUBLIC_APP_URL ?? 'http://127.0.0.1:3000'}/cliente/${nextToken}`;
    await queueEmail(client,{companyId:current.company_id,bookingId:current.id,recipient:current.customer_email,subject:`Reserva reagendada — ${current.company_name}`,body:`Novo horário: ${action.date} ${action.time}. Gerencie em ${url}`,event:'rescheduled'});
    await queueTeamEmails(client,{companyId:current.company_id,bookingId:current.id,staffId:current.staff_id,subject:'Reserva reagendada',body:`${current.customer_name}: ${action.date} ${action.time}.`,event:'rescheduled',exclude:current.customer_email});
    await client.query('COMMIT'); return { manageUrl: url };
  } catch (error) { await client.query('ROLLBACK'); if ((error as { code?: string }).code === '23P01') return { conflict: true as const }; throw error; }
  finally { client.release(); }
}
