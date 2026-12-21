# BarberBook Web

Aplicação de agendamento independente de WordPress. Inclui a área pública `/agendar/[loja]`, o painel privado `/painel`, PostgreSQL e contas de equipe com Better Auth. O exemplo usa duas empresas e pessoas inteiramente fictícias. Não há conexão com WordPress nem importação de clientes.

## Estado verificado nesta entrega

- Banco PostgreSQL 17.12 local. Em um segundo banco criado vazio (`barberbook_verify`), as migrações `001` a `003` e o seed rodaram do zero sem WordPress: 3 migrações, 2 empresas, 3 unidades, 3 usuários demo e 0 reservas.
- `pnpm lint`, `pnpm typecheck`, `pnpm test` e `pnpm build`: passaram.
- `pnpm test:e2e`: 4 testes passaram no Chromium contra o servidor de produção local. Cobrem reserva pela interface → agenda → reagendamento por link → liberação do horário anterior → cancelamento; duas requisições concorrentes com inícios diferentes; restrição de sobreposição diretamente no PostgreSQL; bloqueio, exceção, pausa do turno, papéis, criação/revogação de acesso, isolamento de duas empresas, CSV agregado, revogação do token, preservação dos dados digitados após conflito, teclado, foco e contraste principal.
- URL local: [agendamento](http://127.0.0.1:3000/agendar/oficina-47) · [painel](http://127.0.0.1:3000/painel). O servidor de produção local foi iniciado com `pnpm start`.

Capturas fictícias geradas pelo Playwright: [agendamento desktop](docs/prints/agendamento-desktop.png), [agendamento celular](docs/prints/agendamento-celular.png), [agenda desktop](docs/prints/agenda-desktop.png), [agenda celular](docs/prints/agenda-celular.png). A revisão visual foi manual: a skill Impeccable não estava instalada. A identidade usa tipografia do sistema, composição editorial e cor sóbria; nenhuma fotografia ou fonte do tema foi incorporada.

## Requisitos e versões

Node.js 24.24.0 e pnpm 11.25.0 foram usados aqui; Next.js 16.5.3 requer Node 20.9+ e TypeScript 5.1+ ([documentação oficial](https://nextjs.org/docs/app/guides/upgrading/version-16)). O projeto fixa React 19.3.1, TypeScript 5.9.3, Drizzle ORM 0.45.4, Better Auth 1.7.31 e pg 8.23.1 no `package.json` e lockfile. Better Auth documenta [integração com Next.js 16](https://better-auth.com/docs/integrations/next) e [PostgreSQL](https://better-auth.com/docs/adapters/postgresql). A restrição de exclusão usa o recurso oficial de [intervalos e GiST do PostgreSQL](https://www.postgresql.org/docs/current/rangetypes.html#RANGETYPES-CONSTRAINT).

## Inicialização no PowerShell

Execute no D:; ajuste o diretório conforme sua cópia. Instale as dependências do projeto com pnpm. Os pacotes, o banco local, os navegadores de teste e os artefatos permanecem no D: nesta instalação. `.tools/`, `.env`, `node_modules/` e `artifacts/` são ignorados pelo Git.

```powershell
Set-Location 'D:\BarberBook-Web'
pnpm install --frozen-lockfile
```

Use um PostgreSQL externo existente e crie o banco `barberbook_web`, ou inicialize o pacote binário local autorizado nesta entrega. O ZIP 17.12-1 usado veio da [página de binários da EDB](https://www.enterprisedb.com/download-postgresql-binaries); o SHA-256 verificado foi `A2CD8A774389347B70BE7748AC4A37EF43CB6EE539C5FC3E85AE264B15E4A04C`. Estes comandos foram executados no PowerShell:

```powershell
New-Item -ItemType Directory -Force '.tools' | Out-Null
curl.exe -L --fail -o '.tools\postgresql-17.12-1-windows-x64-binaries.zip' 'https://get.enterprisedb.com/postgresql/postgresql-17.12-1-windows-x64-binaries.zip'
Get-FileHash '.tools\postgresql-17.12-1-windows-x64-binaries.zip' -Algorithm SHA256
Expand-Archive -LiteralPath '.tools\postgresql-17.12-1-windows-x64-binaries.zip' -DestinationPath '.tools\postgres'
Set-Content '.tools\pg-password.txt' 'barberbook_demo' -NoNewline
& '.tools\postgres\pgsql\bin\initdb.exe' -D '.tools\pgdata' -U postgres -A scram-sha-256 --pwfile='.tools\pg-password.txt' --encoding=UTF8 --no-instructions
& '.tools\postgres\pgsql\bin\pg_ctl.exe' -D '.tools\pgdata' -l '.tools\postgres.log' -o '-h 127.0.0.1 -p 5433' -w start
$env:PGPASSWORD='barberbook_demo'
& '.tools\postgres\pgsql\bin\psql.exe' -h 127.0.0.1 -p 5433 -U postgres -d postgres -c "CREATE ROLE barberbook LOGIN PASSWORD 'barberbook_demo'"
& '.tools\postgres\pgsql\bin\psql.exe' -h 127.0.0.1 -p 5433 -U postgres -d postgres -c 'CREATE DATABASE barberbook_web OWNER barberbook'
```

Os comandos `initdb`/`CREATE ROLE`/`CREATE DATABASE` são apenas para a **primeira** inicialização desse cluster local. Ajuste `DATABASE_URL` se usar outro servidor. Gere um segredo exclusivo em `.env` (não copie o valor de exemplo):

```powershell
$secret=[Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
@(
  'DATABASE_URL=postgresql://barberbook:barberbook_demo@127.0.0.1:5433/barberbook_web'
  "BETTER_AUTH_SECRET=$secret"
  'BETTER_AUTH_URL=http://127.0.0.1:3000'
  'NEXT_PUBLIC_APP_URL=http://127.0.0.1:3000'
  'EMAIL_MODE=outbox'
  'NEXT_TELEMETRY_DISABLED=1'
  'AUTH_TEST_RATE_LIMIT=1'
) | Set-Content '.env'
pnpm db:migrate
pnpm db:seed
pnpm dev
```

Para iniciar a versão compilada, use `pnpm build` e `pnpm start`. Para os testes de navegador, instale o Chromium **no D:** e defina o mesmo caminho na execução:

```powershell
$env:PLAYWRIGHT_BROWSERS_PATH='D:\BarberBook-Web\.tools\pw-browsers'
pnpm exec playwright install chromium
pnpm lint
pnpm typecheck
pnpm test
pnpm test:e2e
pnpm build
```

O Playwright usa `http://127.0.0.1:3000`; mantenha `pnpm dev` ou `pnpm start` aberto em outro terminal. `AUTH_TEST_RATE_LIMIT=1` eleva apenas o limite local de login para a suíte, que entra com várias contas em segundos. Sem essa variável, o limite padrão do Better Auth continua em 3 entradas por 10 segundos.

## Credenciais exclusivamente de demonstração local

| Conta | Papel | Senha |
| --- | --- | --- |
| `dono@oficina.example` | Dono da Oficina 47 | `Demo@2026!` |
| `ana@oficina.example` | Profissional da Oficina 47 | `Demo@2026!` |
| `dono@norte.example` | Dono da Casa do Norte | `Demo@2026!` |

Estas contas são fictícias e criadas por `pnpm db:seed`. Não execute o seed em produção. O acesso da equipe é criado e revogado pelo dono em Configuração; cada profissional vê apenas a própria agenda. O cadastro público de contas é bloqueado na rota de autenticação.

## Como a agenda protege as reservas

Cada unidade tem fuso IANA, horário semanal, exceções por data e bloqueios; profissionais podem ter turno próprio e pausa. O servidor calcula os slots a partir do banco e da duração completa do serviço. Instantes são armazenados como `timestamptz` UTC. Reservas `pending`, `confirmed` e `completed` ocupam o intervalo; `cancelled` e `no_show` o liberam. O preço e a duração são capturados no momento da reserva e mantidos no reagendamento.

As criações e reagendamentos são transacionais. `bookings_no_overlap` é uma restrição `EXCLUDE USING gist` sobre o intervalo ocupado de cada profissional, incluindo o buffer. Ela rejeita sobreposição com inícios diferentes mesmo que uma requisição ignore a checagem da aplicação. Bloqueios e alterações de data usam trava transacional por unidade/dia e recusam conflitos. O cliente recebe opções atualizadas em caso de `409`, sem perder nome ou e-mail digitados.

Links do cliente usam tokens aleatórios de 256 bits; o banco guarda só SHA-256. Expiram em 30 dias e são revogados ao cancelar ou reagendar. O painel checa sessão, empresa e profissional **no servidor** em cada operação. O relatório exporta apenas agregados por data/estado, sem dados pessoais.

`EMAIL_MODE=outbox` registra mensagens no banco para cliente, dono e profissional, sem envio real. WhatsApp/Drope e Pix/Asaas permanecem desligados; não existe checkout.

## Deploy preparado, não publicado

Em Vercel, associe este diretório a **um repositório separado**, privado, criado sem o histórico do plugin. Use PostgreSQL externo com extensão `btree_gist`, acesso por `DATABASE_URL`, `BETTER_AUTH_SECRET` aleatório, `BETTER_AUTH_URL` e `NEXT_PUBLIC_APP_URL` no domínio final, `EMAIL_MODE=outbox` e `NEXT_TELEMETRY_DISABLED=1`. **Não** configure `AUTH_TEST_RATE_LIMIT` nem rode `db:seed` lá. Aplique `pnpm db:migrate` uma vez no banco antes da primeira publicação e em cada mudança de esquema. O build é `pnpm build`; o Next.js é detectado pela Vercel. Nenhuma conta, domínio, banco externo ou deploy foi criado nesta tarefa.

## Pendências honestas

- O adaptador de e-mail só tem outbox local. Para produção, implementar transporte SMTP/provedor, fila de entrega, tentativas, consentimento e proteção contra disparos duplicados.
- Implantar recuperação de senha e convite seguro da equipe; a criação atual usa senha provisória informada pelo dono.
- Adicionar limitação de taxa persistente e antispam ao endpoint público, observabilidade, backups e política de retenção/remoção de dados antes de abrir a operação ao público.
- Ampliar testes de fusos com transição de horário de verão, horários especiais e múltiplas unidades em produção. Horários locais ambíguos ou inexistentes já são rejeitados no cálculo.
- Integrações WhatsApp/Drope, Pix/Asaas e importação do WordPress não foram implementadas. Uma migração futura exigiria exportação/importação consentida e auditada; veja [paridade](docs/paridade.md). Nenhum dado real foi extraído.

## Licenças e origem

O mapa de comportamento veio do plugin BarberBook 1.13.3, baseado em QuickCut Booking de **stanislav0**, e do tema opcional Ateliê BarberBook 1.0.0. Ambos declaram GPL-2.0-or-later. Este projeto contém uma implementação nova e inclui [LICENSE](LICENSE) GPL v2; não incorpora PHP, JavaScript, CSS, fotografias ou fontes dos ZIPs. As referências às fotos Unsplash e fontes OFL do tema permanecem em [docs/paridade.md](docs/paridade.md) para rastreabilidade. O repositório desta aplicação foi inicializado no D: sem histórico do original.
