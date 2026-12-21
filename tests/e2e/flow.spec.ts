import 'dotenv/config';
import { expect, test } from '@playwright/test';
import { Pool } from 'pg';

test.afterAll(async()=>{const pool=new Pool({connectionString:process.env.DATABASE_URL});try{await pool.query("DELETE FROM outbox WHERE booking_id IN (SELECT id FROM bookings WHERE customer_email IN ('cliente.test@example.invalid','concurrency@example.invalid','conflict@example.invalid'))");await pool.query("DELETE FROM bookings WHERE customer_email IN ('cliente.test@example.invalid','concurrency@example.invalid','conflict@example.invalid')");await pool.query("DELETE FROM memberships WHERE user_id IN (SELECT id FROM \"user\" WHERE email='bia@oficina.example')");await pool.query("DELETE FROM \"user\" WHERE email='bia@oficina.example'");}finally{await pool.end()}});

function futureOpenDay(offset:number){const d=new Date();d.setUTCDate(d.getUTCDate()+offset);while(d.getUTCDay()===0)d.setUTCDate(d.getUTCDate()+1);return d.toISOString().slice(0,10)}
async function login(page:import('@playwright/test').Page,email:string){await page.goto('/painel/login');await page.getByLabel('E-mail').fill(email);await page.getByLabel('Senha').fill('Demo@2026!');const response=page.waitForResponse((r)=>r.url().includes('/api/auth/sign-in/email'));await page.getByRole('button',{name:'Entrar ↗'}).click();const auth=await response;if(!auth.ok())throw new Error(`Login ${email}: HTTP ${auth.status()} ${await auth.text()}`);await expect(page).toHaveURL(/\/painel$/);}

test('agendar, ver no painel, reagendar, liberar e cancelar',async({page,request})=>{
  const date=futureOpenDay(3);const other=futureOpenDay(5);const customer=`Cliente Teste ${Date.now()}`;
  await page.goto('/agendar/oficina-47');
  await page.getByRole('button',{name:/Corte Corte e finalização/}).click();
  await page.getByRole('button',{name:'Ana Costa'}).click();
  await page.getByTestId('date').fill(date);
  await expect(page.locator('.slot-grid .slot').first()).toBeVisible();
  const original=await page.locator('.slot-grid .slot').first().innerText();
  await page.locator('.slot-grid .slot').first().click();
  await page.getByTestId('name').fill(customer);await page.getByTestId('email').fill('cliente.test@example.invalid');
  await page.getByRole('button',{name:/Confirmar horário/}).click();
  await expect(page.getByText('Horário confirmado.')).toBeVisible();
  const manageUrl=await page.getByRole('link',{name:/Ver ou alterar reserva/}).getAttribute('href');expect(manageUrl).toBeTruthy();
  await login(page,'dono@oficina.example');
  await page.locator('.agenda-toolbar input[type=date]').fill(date);
  await expect(page.getByText(customer)).toBeVisible();
  await page.goto(manageUrl!);
  await page.getByLabel('Escolha outro dia').fill(other);
  await expect(page.locator('.customer-actions .slot').first()).toBeVisible();
  const next=await page.locator('.customer-actions .slot').first().innerText();
  await page.locator('.customer-actions .slot').first().click();await page.getByRole('button',{name:/Reagendar/}).click();
  await expect(page.getByText(/Reserva reagendada/)).toBeVisible();
  const newUrl=page.url();
  expect((await request.get(`/api/customer/${manageUrl!.split('/').pop()}`)).status()).toBe(404);
  const catalog=await request.get('/agendar/oficina-47');expect(catalog.ok()).toBeTruthy();
  const config=await page.request.get('/api/panel?view=config');const cfg=await config.json();
  const loc=cfg.locations.find((l:{name:string})=>l.name==='Centro');const svc=cfg.services.find((s:{name:string})=>s.name==='Corte');const staff=cfg.staff.find((s:{name:string})=>s.name==='Ana Costa');
  const free=await request.get(`/api/public/oficina-47/slots?${new URLSearchParams({date,locationId:loc.id,serviceId:svc.id,staffId:staff.id})}`);expect((await free.json()).slots.some((s:{time:string})=>s.time===original)).toBeTruthy();
  await page.goto('/agendar/oficina-47');await page.getByTestId('date').fill(other);await expect(page.locator('.slot-grid .slot').first()).toBeVisible();await page.screenshot({path:'artifacts/agendamento-desktop.png',fullPage:true});
  await page.setViewportSize({width:390,height:844});await page.screenshot({path:'artifacts/agendamento-celular.png',fullPage:true});
  await page.setViewportSize({width:1440,height:900});await page.goto('/painel');await page.locator('.agenda-toolbar input[type=date]').fill(other);await expect(page.getByText(customer)).toBeVisible();await page.getByText(customer).click();await page.screenshot({path:'artifacts/agenda-desktop.png',fullPage:true});
  await page.setViewportSize({width:390,height:844});await page.screenshot({path:'artifacts/agenda-celular.png',fullPage:true});
  await page.goto(newUrl);await page.getByRole('button',{name:'Cancelar reserva'}).click();await expect(page.getByText(/Reserva cancelada/)).toBeVisible();
  expect((await request.get(`/api/customer/${newUrl.split('/').pop()}`)).status()).toBe(404);
  const freeNew=await request.get(`/api/public/oficina-47/slots?${new URLSearchParams({date:other,locationId:loc.id,serviceId:svc.id,staffId:staff.id})}`);expect((await freeNew.json()).slots.some((s:{time:string})=>s.time===next)).toBeTruthy();
});

test('concorrência, bloqueio, turno, papéis e isolamento',async({browser,request})=>{
  const date=futureOpenDay(12);
  const owner=await browser.newPage();await login(owner,'dono@oficina.example');const cfg=await (await owner.request.get('/api/panel?view=config')).json();
  const loc=cfg.locations.find((l:{name:string})=>l.name==='Centro');const svc=cfg.services.find((s:{name:string})=>s.name==='Corte');const staff=cfg.staff.find((s:{name:string})=>s.name==='Ana Costa');
  const lunchDate=(()=>{const d=new Date();d.setUTCDate(d.getUTCDate()+7);while(d.getUTCDay()!==1)d.setUTCDate(d.getUTCDate()+1);return d.toISOString().slice(0,10)})();
  const lunch=await request.get(`/api/public/oficina-47/slots?${new URLSearchParams({date:lunchDate,locationId:loc.id,serviceId:svc.id,staffId:staff.id})}`);
  expect((await lunch.json()).slots.some((s:{time:string})=>s.time==='12:00')).toBeFalsy();
  const block=await owner.request.post('/api/panel',{data:{action:'block',locationId:loc.id,staffId:staff.id,date,start:'10:00',end:'11:00',reason:'Teste fictício'}});expect(block.ok()).toBeTruthy();
  const blocked=await request.get(`/api/public/oficina-47/slots?${new URLSearchParams({date,locationId:loc.id,serviceId:svc.id,staffId:staff.id})}`);expect((await blocked.json()).slots.some((s:{time:string})=>s.time==='10:00')).toBeFalsy();
  const afterBlock=await (await owner.request.get('/api/panel?view=config')).json();const blockId=afterBlock.blocks.find((b:{reason:string})=>b.reason==='Teste fictício').id;await owner.request.post('/api/panel',{data:{action:'deleteBlock',id:blockId}});
  const exceptionDate=futureOpenDay(16);
  const exception=await owner.request.post('/api/panel',{data:{action:'exception',locationId:loc.id,staffId:staff.id,date:exceptionDate,open:'09:00',close:'18:00',closed:true,note:'Folga fictícia'}});expect(exception.ok()).toBeTruthy();
  const closed=await request.get(`/api/public/oficina-47/slots?${new URLSearchParams({date:exceptionDate,locationId:loc.id,serviceId:svc.id,staffId:staff.id})}`);expect((await closed.json()).slots).toEqual([]);
  const withException=await (await owner.request.get('/api/panel?view=config')).json();const exceptionId=withException.exceptions.find((e:{note:string})=>e.note==='Folga fictícia').id;await owner.request.post('/api/panel',{data:{action:'deleteException',id:exceptionId}});
  const payload={locationId:loc.id,serviceId:svc.id,staffId:staff.id,date,name:'Concorrência Fictícia',email:'concurrency@example.invalid'};
  const slots=(await (await request.get(`/api/public/oficina-47/slots?${new URLSearchParams({date,locationId:loc.id,serviceId:svc.id,staffId:staff.id})}`)).json()).slots as {time:string}[];
  const first=slots[0].time, second=slots.find((s)=>Number(s.time.slice(0,2))*60+Number(s.time.slice(3))-Number(first.slice(0,2))*60-Number(first.slice(3))===15)?.time;expect(second).toBeTruthy();
  const [a,b]=await Promise.all([request.post('/api/public/oficina-47/book',{data:{...payload,time:first}}),request.post('/api/public/oficina-47/book',{data:{...payload,time:second}})]);
  expect([a.status(),b.status()].sort()).toEqual([201,409]);
  const winning=await (a.status()===201?a:b).json();
  const csv=await owner.request.get(`/api/panel?view=report&from=${date}&to=${date}&format=csv`);expect(csv.ok()).toBeTruthy();const csvText=await csv.text();expect(csvText).toContain('confirmado_centavos');expect(csvText).not.toContain('concurrency@example.invalid');
  const pro=await browser.newPage();await login(pro,'ana@oficina.example');expect((await pro.request.get('/api/panel?view=report')).status()).toBe(403);expect((await pro.request.post('/api/panel',{data:{action:'company',name:'Invasão'}})).status()).toBe(403);
  const bia=cfg.staff.find((s:{name:string})=>s.name==='Bia Torres');expect((await owner.request.post('/api/panel',{data:{action:'access',staffId:bia.id,email:'bia@oficina.example',password:'Demo@2026!'}})).ok()).toBeTruthy();
  const biaPage=await browser.newPage();await login(biaPage,'bia@oficina.example');const biaConfig=await (await biaPage.request.get('/api/panel?view=config')).json();expect(biaConfig.staff.map((s:{id:string})=>s.id)).toEqual([bia.id]);
  const access=(await (await owner.request.get('/api/panel?view=config')).json()).access.find((a:{staff_id:string})=>a.staff_id===bia.id);expect((await owner.request.post('/api/panel',{data:{action:'revokeAccess',userId:access.user_id}})).ok()).toBeTruthy();expect((await biaPage.request.get('/api/panel')).status()).toBe(401);
  const north=await browser.newPage();await login(north,'dono@norte.example');const northCfg=await (await north.request.get('/api/panel?view=config')).json();expect(northCfg.locations.some((l:{id:string})=>l.id===loc.id)).toBeFalsy();
  const cross=await owner.request.post('/api/panel',{data:{action:'service',locationId:northCfg.locations[0].id,name:'Intruso',durationMinutes:30,priceCents:1000,active:true}});expect(cross.status()).toBe(404);
  const token=new URL(winning.manageUrl).pathname.split('/').pop();expect((await request.post(`/api/customer/${token}`,{data:{type:'cancel'}})).ok()).toBeTruthy();
  await owner.close();await pro.close();await biaPage.close();await north.close();
});

test('conflito público mantém dados digitados e oferece outro horário',async({page,request})=>{
  const date=futureOpenDay(20);
  const pool=new Pool({connectionString:process.env.DATABASE_URL});
  const ids=(await pool.query("SELECT l.id AS location_id,s.id AS service_id,p.id AS staff_id FROM locations l JOIN services s ON s.location_id=l.id JOIN staff p ON p.location_id=l.id WHERE s.name='Corte' AND p.name='Ana Costa' LIMIT 1")).rows[0];await pool.end();
  await page.goto('/agendar/oficina-47');await page.getByRole('button',{name:/Corte Corte e finalização/}).click();await page.getByRole('button',{name:'Ana Costa'}).click();await page.getByTestId('date').fill(date);await expect(page.locator('.slot-grid .slot').first()).toBeVisible();const time=await page.locator('.slot-grid .slot').first().innerText();await page.locator('.slot-grid .slot').first().click();
  await page.getByTestId('name').fill('Cliente Conflito');await page.getByTestId('email').fill('conflict@example.invalid');
  const other=await request.post('/api/public/oficina-47/book',{data:{locationId:ids.location_id,serviceId:ids.service_id,staffId:ids.staff_id,date,time,name:'Outro Cliente',email:'conflict@example.invalid'}});expect(other.status()).toBe(201);
  await page.getByRole('button',{name:/Confirmar horário/}).click();await expect(page.locator('.error-message[role="alert"]')).toContainText('acabou de ser ocupado');await expect(page.getByTestId('name')).toHaveValue('Cliente Conflito');await expect(page.getByTestId('email')).toHaveValue('conflict@example.invalid');await expect(page.locator('.slot-grid .slot').first()).toBeVisible();
});
