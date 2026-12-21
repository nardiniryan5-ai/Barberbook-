import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { changeCustomerBooking, getCustomerBooking, getSlots } from '@/lib/booking';

const schema = z.discriminatedUnion('type', [z.object({ type: z.literal('cancel') }), z.object({ type: z.literal('reschedule'), date: z.iso.date(), time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/) })]);
export async function GET(request: NextRequest, context: { params: Promise<{ token: string }> }) {
  const { token } = await context.params;
  const booking = await getCustomerBooking(token);
  if (!booking) return NextResponse.json({ error: 'Link inválido ou expirado' }, { status: 404 });
  const date = request.nextUrl.searchParams.get('date');
  if (date) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NextResponse.json({ error: 'Data inválida' }, { status: 400 });
    const slots = await getSlots({ companyId: booking.company_id, locationId: booking.location_id, serviceId: booking.service_id, staffId: booking.staff_id, date, excludeBookingId: booking.id, durationMinutes: booking.duration_minutes });
    return NextResponse.json({ slots }, { headers: { 'Cache-Control': 'no-store' } });
  }
  return NextResponse.json({ booking }, { headers: { 'Cache-Control': 'no-store' } });
}
export async function POST(request: NextRequest, context: { params: Promise<{ token: string }> }) {
  const { token } = await context.params;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Dados inválidos' }, { status: 400 });
  try {
    const result = await changeCustomerBooking(token, parsed.data);
    return 'conflict' in result ? NextResponse.json({ error: 'A reserva ou o horário mudou. Atualize e escolha outro.' }, { status: 409 }) : NextResponse.json(result);
  } catch { return NextResponse.json({ error: 'Não foi possível alterar a reserva' }, { status: 500 }); }
}
