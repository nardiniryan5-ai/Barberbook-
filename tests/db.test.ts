import 'dotenv/config';
import { afterAll, expect, test } from 'vitest';
import { Pool } from 'pg';
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
afterAll(async()=>pool.end());
test('PostgreSQL rejeita intervalos sobrepostos com horários iniciais diferentes', async () => {
  const ids = (await pool.query("SELECT c.id AS company_id,l.id AS location_id,s.id AS service_id,p.id AS staff_id FROM companies c JOIN locations l ON l.company_id=c.id JOIN services s ON s.location_id=l.id JOIN staff p ON p.location_id=l.id WHERE c.slug='oficina-47' AND s.name='Corte' AND p.name='Ana Costa' LIMIT 1")).rows[0];
  const date = new Date(Date.now()+60*86400000); date.setUTCHours(20,0,0,0);
  const first = crypto.randomUUID();
  const insert = async (id:string,start:Date,end:Date) => pool.query(`INSERT INTO bookings(id,company_id,location_id,service_id,staff_id,customer_name,customer_email,start_at,end_at,occupied_start_at,occupied_end_at,duration_minutes,price_cents,status)
    VALUES($1,$2,$3,$4,$5,'Teste fictício','db-test@example.invalid',$6,$7,$6,$7,45,6500,'confirmed')`, [id,ids.company_id,ids.location_id,ids.service_id,ids.staff_id,start,end]);
  try {
    await insert(first,date,new Date(date.getTime()+45*60000));
    await expect(insert(crypto.randomUUID(),new Date(date.getTime()+15*60000),new Date(date.getTime()+60*60000))).rejects.toMatchObject({code:'23P01'});
  } finally { await pool.query('DELETE FROM bookings WHERE id=$1',[first]); }
});
