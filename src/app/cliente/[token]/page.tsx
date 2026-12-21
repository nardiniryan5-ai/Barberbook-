import { notFound } from 'next/navigation';
import { getCustomerBooking } from '@/lib/booking';
import CustomerManager from './customer-manager';
export default async function CustomerPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const booking = await getCustomerBooking(token);
  if (!booking) notFound();
  return <main className="customer-shell"><a className="wordmark" href={`/agendar/${booking.slug}`}><span className="mark">O<span>47</span></span><span>{booking.company_name}<small>RESERVAS</small></span></a><CustomerManager token={token} booking={booking}/></main>;
}
