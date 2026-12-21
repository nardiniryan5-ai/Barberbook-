import { auth } from '@/lib/auth';
import { toNextJsHandler } from 'better-auth/next-js';
const handlers = toNextJsHandler(auth);
export const GET = handlers.GET;
export async function POST(request: Request) {
  if (new URL(request.url).pathname === '/api/auth/sign-up/email') return Response.json({ error: 'Cadastro público desativado' }, { status: 403 });
  return handlers.POST(request);
}
