import { betterAuth } from 'better-auth';
import { pool } from './db';

export const auth = betterAuth({
  database: pool,
  baseURL: process.env.BETTER_AUTH_URL ?? 'http://127.0.0.1:3000',
  secret: process.env.BETTER_AUTH_SECRET,
  emailAndPassword: { enabled: true, minPasswordLength: 8 },
  rateLimit: { customRules: { '/sign-in/email': { window: 10, max: process.env.AUTH_TEST_RATE_LIMIT === '1' ? 10 : 3 } } },
  trustedOrigins: [process.env.BETTER_AUTH_URL ?? 'http://127.0.0.1:3000'],
});
