import './globals.css';
export const metadata = { title: 'Oficina 47 — agenda', description: 'Agendamento de barbearia' };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="pt-BR" data-scroll-behavior="smooth"><body>{children}</body></html>; }
