import { NextRequest, NextResponse } from 'next/server';
import { catalog, getSlots } from '@/lib/booking';

export async function GET(request: NextRequest, context: { params: Promise<{ slug: string }> }) {
  const { slug } = await context.params;
  const data = await catalog(slug);
  if (!data) return NextResponse.json({ error: 'Loja não encontrada' }, { status: 404 });
  const search = request.nextUrl.searchParams;
  const date = search.get('date') ?? '';
  const locationId = search.get('locationId') ?? '';
  const serviceId = search.get('serviceId') ?? '';
  const staffId = search.get('staffId') || undefined;
  if (!/^[0-9a-f-]{36}$/.test(locationId) || !/^[0-9a-f-]{36}$/.test(serviceId) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return NextResponse.json({ error: 'Seleção inválida' }, { status: 400 });
  try {
    const slots = await getSlots({ companyId: data.company.id, locationId, serviceId, staffId, date });
    return NextResponse.json({ slots }, { headers: { 'Cache-Control': 'no-store' } });
  } catch { return NextResponse.json({ error: 'Data ou horário inválido' }, { status: 400 }); }
}
