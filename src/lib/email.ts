import type { PoolClient } from 'pg';

type Notice = { companyId: string; bookingId: string; recipient: string; subject: string; body: string; event: 'created' | 'rescheduled' | 'cancelled' };
export async function queueEmail(client: PoolClient, notice: Notice) {
  if ((process.env.EMAIL_MODE ?? 'outbox') !== 'outbox') throw new Error('EMAIL_MODE_UNSUPPORTED');
  await client.query('INSERT INTO outbox(company_id,booking_id,recipient,subject,body,event) VALUES($1,$2,$3,$4,$5,$6)',
    [notice.companyId,notice.bookingId,notice.recipient,notice.subject,notice.body,notice.event]);
}
export async function queueTeamEmails(client: PoolClient, notice: Omit<Notice, 'recipient'> & { staffId: string; exclude?: string }) {
  const recipients = (await client.query(`SELECT u.email FROM memberships m JOIN "user" u ON u.id=m.user_id
    WHERE m.company_id=$1 AND (m.role='owner' OR m.staff_id=$2)
    UNION SELECT email FROM staff WHERE id=$2 AND company_id=$1 AND email<>''`, [notice.companyId,notice.staffId])).rows as {email:string}[];
  for (const {email} of recipients) {
    if (email.toLowerCase() !== notice.exclude?.toLowerCase()) await queueEmail(client,{...notice,recipient:email});
  }
}
