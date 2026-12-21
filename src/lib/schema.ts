import { boolean, integer, pgTable, text, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';

const id = () => uuid('id').primaryKey().defaultRandom();
const created = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();

export const companies = pgTable('companies', {
  id: id(), slug: varchar('slug', { length: 80 }).notNull().unique(), name: varchar('name', { length: 160 }).notNull(),
  accent: varchar('accent', { length: 7 }).notNull().default('#A44336'), slotMinutes: integer('slot_minutes').notNull().default(15),
  leadHours: integer('lead_hours').notNull().default(2), maxAdvanceDays: integer('max_advance_days').notNull().default(30),
  bufferMinutes: integer('buffer_minutes').notNull().default(0), autoConfirm: boolean('auto_confirm').notNull().default(true), createdAt: created(),
});
export const locations = pgTable('locations', {
  id: id(), companyId: uuid('company_id').notNull().references(() => companies.id), name: varchar('name', { length: 160 }).notNull(),
  address: text('address').notNull().default(''), phone: varchar('phone', { length: 40 }).notNull().default(''),
  timezone: varchar('timezone', { length: 80 }).notNull().default('America/Sao_Paulo'), active: boolean('active').notNull().default(true), createdAt: created(),
});
export const services = pgTable('services', {
  id: id(), companyId: uuid('company_id').notNull().references(() => companies.id), locationId: uuid('location_id').notNull().references(() => locations.id),
  name: varchar('name', { length: 160 }).notNull(), description: text('description').notNull().default(''), durationMinutes: integer('duration_minutes').notNull(),
  priceCents: integer('price_cents').notNull(), color: varchar('color', { length: 7 }).notNull().default('#A44336'), active: boolean('active').notNull().default(true), createdAt: created(),
});
export const staff = pgTable('staff', {
  id: id(), companyId: uuid('company_id').notNull().references(() => companies.id), locationId: uuid('location_id').notNull().references(() => locations.id),
  name: varchar('name', { length: 160 }).notNull(), email: varchar('email', { length: 200 }).notNull().default(''),
  specialty: varchar('specialty', { length: 160 }).notNull().default(''), active: boolean('active').notNull().default(true), createdAt: created(),
});
export const staffServices = pgTable('staff_services', {
  staffId: uuid('staff_id').notNull().references(() => staff.id), serviceId: uuid('service_id').notNull().references(() => services.id),
}, (table) => [uniqueIndex('staff_services_unique').on(table.staffId, table.serviceId)]);
export const weeklyHours = pgTable('weekly_hours', {
  id: id(), companyId: uuid('company_id').notNull().references(() => companies.id), locationId: uuid('location_id').notNull().references(() => locations.id),
  staffId: uuid('staff_id').references(() => staff.id), weekday: integer('weekday').notNull(), openMinute: integer('open_minute').notNull(),
  closeMinute: integer('close_minute').notNull(), breakStartMinute: integer('break_start_minute'), breakEndMinute: integer('break_end_minute'),
  closed: boolean('closed').notNull().default(false),
});
export const scheduleExceptions = pgTable('schedule_exceptions', {
  id: id(), companyId: uuid('company_id').notNull().references(() => companies.id), locationId: uuid('location_id').notNull().references(() => locations.id),
  staffId: uuid('staff_id').references(() => staff.id), localDate: text('local_date').notNull(), closed: boolean('closed').notNull().default(false),
  openMinute: integer('open_minute').notNull().default(540), closeMinute: integer('close_minute').notNull().default(1080),
  breakStartMinute: integer('break_start_minute'), breakEndMinute: integer('break_end_minute'), note: varchar('note', { length: 200 }).notNull().default(''), createdAt: created(),
});
export const blocks = pgTable('blocks', {
  id: id(), companyId: uuid('company_id').notNull().references(() => companies.id), locationId: uuid('location_id').notNull().references(() => locations.id),
  staffId: uuid('staff_id').references(() => staff.id), startAt: timestamp('start_at', { withTimezone: true }).notNull(),
  endAt: timestamp('end_at', { withTimezone: true }).notNull(), reason: varchar('reason', { length: 200 }).notNull().default(''), createdAt: created(),
});
export const bookings = pgTable('bookings', {
  id: id(), companyId: uuid('company_id').notNull().references(() => companies.id), locationId: uuid('location_id').notNull().references(() => locations.id),
  serviceId: uuid('service_id').notNull().references(() => services.id), staffId: uuid('staff_id').notNull().references(() => staff.id),
  customerName: varchar('customer_name', { length: 160 }).notNull(), customerEmail: varchar('customer_email', { length: 200 }).notNull(),
  customerPhone: varchar('customer_phone', { length: 40 }).notNull().default(''), notes: text('notes').notNull().default(''),
  startAt: timestamp('start_at', { withTimezone: true }).notNull(), endAt: timestamp('end_at', { withTimezone: true }).notNull(),
  occupiedStartAt: timestamp('occupied_start_at', { withTimezone: true }).notNull(), occupiedEndAt: timestamp('occupied_end_at', { withTimezone: true }).notNull(),
  durationMinutes: integer('duration_minutes').notNull(), priceCents: integer('price_cents').notNull(),
  status: varchar('status', { length: 20 }).notNull().default('confirmed'), createdAt: created(),
});
export const customerTokens = pgTable('customer_tokens', {
  id: id(), bookingId: uuid('booking_id').notNull().references(() => bookings.id), tokenHash: varchar('token_hash', { length: 64 }).notNull().unique(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(), revokedAt: timestamp('revoked_at', { withTimezone: true }), createdAt: created(),
});
export const memberships = pgTable('memberships', {
  id: id(), userId: text('user_id').notNull().unique(), companyId: uuid('company_id').notNull().references(() => companies.id),
  role: varchar('role', { length: 20 }).notNull(), staffId: uuid('staff_id').references(() => staff.id), createdAt: created(),
});
export const outbox = pgTable('outbox', {
  id: id(), companyId: uuid('company_id').notNull().references(() => companies.id), bookingId: uuid('booking_id').references(() => bookings.id),
  recipient: varchar('recipient', { length: 200 }).notNull(), subject: varchar('subject', { length: 250 }).notNull(), body: text('body').notNull(),
  event: varchar('event', { length: 40 }).notNull(), createdAt: created(),
});
