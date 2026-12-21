import { redirect } from 'next/navigation';
import { currentScope } from '@/lib/security';
import Panel from './panel';
import { DateTime } from 'luxon';
export default async function PanelPage() {
  const scope = await currentScope(); if (!scope) redirect('/painel/login');
  const today=DateTime.now().setZone('America/Sao_Paulo');
  return <Panel scope={scope} today={today.toISODate()!} todayLabel={today.setLocale('pt-BR').toLocaleString(DateTime.DATE_HUGE)}/>;
}
