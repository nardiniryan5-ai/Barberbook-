import 'dotenv/config';
import { auth } from '../src/lib/auth';
import { pool } from '../src/lib/db';

async function insert<T extends Record<string, unknown>>(sql: string, values: unknown[]): Promise<T> {
  return (await pool.query(sql, values)).rows[0] as T;
}
async function account(name: string, email: string) {
  const existing = await pool.query('SELECT id FROM "user" WHERE email=$1', [email]);
  if (existing.rows[0]) return existing.rows[0].id as string;
  const result = await auth.api.signUpEmail({ body: { name, email, password: 'Demo@2026!' } });
  if (!result?.user?.id) throw new Error(`Falha ao criar conta fictícia: ${email}`);
  return result.user.id;
}
async function company(slug: string, name: string, color: string) {
  const existing = await pool.query('SELECT id FROM companies WHERE slug=$1', [slug]);
  if (existing.rows[0]) return existing.rows[0].id as string;
  return (await insert<{ id: string }>('INSERT INTO companies(slug,name,accent) VALUES($1,$2,$3) RETURNING id', [slug,name,color])).id;
}
async function main() {
  const first = await company('oficina-47', 'Oficina 47', '#9e4634');
  const second = await company('casa-do-norte', 'Casa do Norte', '#345b53');
  const existing = await pool.query('SELECT 1 FROM locations WHERE company_id=$1', [first]);
  if (!existing.rowCount) {
    const central = (await insert<{ id: string }>('INSERT INTO locations(company_id,name,address,timezone) VALUES($1,$2,$3,$4) RETURNING id', [first,'Centro','Rua da Oficina, 47 · endereço fictício','America/Sao_Paulo'])).id;
    const vila = (await insert<{ id: string }>('INSERT INTO locations(company_id,name,address,timezone) VALUES($1,$2,$3,$4) RETURNING id', [first,'Vila','Rua das Ferramentas, 8 · endereço fictício','America/Sao_Paulo'])).id;
    const cut = (await insert<{ id: string }>('INSERT INTO services(company_id,location_id,name,description,duration_minutes,price_cents,color) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id', [first,central,'Corte','Corte e finalização',45,6500,'#9e4634'])).id;
    const beard = (await insert<{ id: string }>('INSERT INTO services(company_id,location_id,name,description,duration_minutes,price_cents,color) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id', [first,central,'Barba','Barba e toalha quente',30,4500,'#7b634d'])).id;
    await pool.query('INSERT INTO services(company_id,location_id,name,description,duration_minutes,price_cents) VALUES($1,$2,$3,$4,$5,$6)', [first,vila,'Corte da Vila','Corte e finalização',40,6000]);
    const ana = (await insert<{ id: string }>('INSERT INTO staff(company_id,location_id,name,email,specialty) VALUES($1,$2,$3,$4,$5) RETURNING id', [first,central,'Ana Costa','ana@oficina.example','Cortes clássicos'])).id;
    const leo = (await insert<{ id: string }>('INSERT INTO staff(company_id,location_id,name,email,specialty) VALUES($1,$2,$3,$4,$5) RETURNING id', [first,central,'Léo Martins','leo@oficina.example','Barba e acabamento'])).id;
    await pool.query('INSERT INTO staff(company_id,location_id,name,specialty) VALUES($1,$2,$3,$4)', [first,vila,'Bia Torres','Corte contemporâneo']);
    await pool.query('INSERT INTO staff_services(staff_id,service_id) VALUES($1,$2),($1,$3),($4,$3)', [ana,cut,beard,leo]);
    for (const loc of [central,vila]) for (let d=1; d<=6; d++) await pool.query('INSERT INTO weekly_hours(company_id,location_id,weekday,open_minute,close_minute) VALUES($1,$2,$3,$4,$5)', [first,loc,d,d===6?600:540,d===6?960:1080]);
    for (let d=1; d<=5; d++) await pool.query('INSERT INTO weekly_hours(company_id,location_id,staff_id,weekday,open_minute,close_minute,break_start_minute,break_end_minute) VALUES($1,$2,$3,$4,$5,$6,$7,$8)', [first,central,ana,d,540,1020,720,780]);
    const professional = await account('Ana Costa', 'ana@oficina.example');
    await pool.query('INSERT INTO memberships(user_id,company_id,role,staff_id) VALUES($1,$2,$3,$4)', [professional,first,'professional',ana]);
  }
  const secondExisting = await pool.query('SELECT 1 FROM locations WHERE company_id=$1', [second]);
  if (!secondExisting.rowCount) {
    const loc = (await insert<{ id: string }>('INSERT INTO locations(company_id,name,address,timezone) VALUES($1,$2,$3,$4) RETURNING id', [second,'Norte','Praça Fictícia, 10','America/Sao_Paulo'])).id;
    await pool.query('INSERT INTO services(company_id,location_id,name,duration_minutes,price_cents) VALUES($1,$2,$3,$4,$5)', [second,loc,'Corte Norte',30,5500]);
    await pool.query('INSERT INTO staff(company_id,location_id,name) VALUES($1,$2,$3)', [second,loc,'Mila Rocha']);
    for (let d=1; d<=6; d++) await pool.query('INSERT INTO weekly_hours(company_id,location_id,weekday,open_minute,close_minute) VALUES($1,$2,$3,$4,$5)', [second,loc,d,540,1080]);
  }
  for (const [name,email,companyId] of [['Dono Oficina','dono@oficina.example',first],['Dono Norte','dono@norte.example',second]] as const) {
    const userId = await account(name,email);
    await pool.query("INSERT INTO memberships(user_id,company_id,role) VALUES($1,$2,'owner') ON CONFLICT(user_id) DO NOTHING", [userId,companyId]);
  }
  console.log('Seed fictício aplicado. Contas demo: dono@oficina.example, ana@oficina.example, dono@norte.example / Demo@2026!');
  await pool.end();
}
main().catch(async (error) => { console.error(error); await pool.end(); process.exit(1); });
