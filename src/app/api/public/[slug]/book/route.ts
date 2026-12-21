import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { catalog, createBooking, getSlots } from '@/lib/booking';

const schema = z.object({ locationId: z.uuid(), serviceId: z.uuid(), staffId: z.uuid().optional(), date: z.iso.date(), time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), name: z.string().trim().min(2).max(160), email: z.email().max(200), phone: z.string().max(40).optional(), notes: z.string().max(1000).optional() });
export async function POST(request: NextRequest, context: { params: Promise<{ slug: string }> }) {
  const { slug } = await context.params;
  const data = await catalog(slug);
  if (!data) return NextResponse.json({ error: 'Loja não encontrada' }, { status: 404 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Revise os dados da reserva' }, { status: 400 });
  try {
    const result = await createBooking({ ...parsed.data, companyId: data.company.id });
    if ('conflict' in result) {
      const slots = await getSlots({ companyId: data.company.id, ...parsed.data });
      return NextResponse.json({ error: 'Esse horário acabou de ser ocupado. Escolha outro.', slots }, { status: 409 });
    }
    return NextResponse.json(result, { status: 201 });
  } catch { return NextResponse.json({ error: 'Não foi possível concluir a reserva' }, { status: 500 }); }
}
