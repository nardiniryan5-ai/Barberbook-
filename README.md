# BarberBook Web

O cliente escolhe unidade, serviço, profissional e horário. A equipe acompanha a reserva na agenda e o cliente pode reagendar ou cancelar pelo link de gerenciamento. A aplicação funciona sem WordPress.

![Agendamento da Oficina 47 com seleção de serviços e horários](docs/prints/agendamento-desktop.png)

[Agendamento no celular](docs/prints/agendamento-celular.png) · [Agenda no desktop](docs/prints/agenda-desktop.png) · [Agenda no celular](docs/prints/agenda-celular.png)

**Demonstração local com dados fictícios.** Não há deploy público verificado. As mensagens ficam na tabela `outbox`, sem envio real de e-mail. WhatsApp, Pix e importação do WordPress estão fora desta versão.

## Como funciona

- **Disponibilidade** — o servidor combina o fuso da unidade, expediente, turnos, pausas, exceções, bloqueios e duração do serviço.
- **Reservas simultâneas** — além da consulta de horários, uma [restrição de exclusão no PostgreSQL](migrations/001_business.sql) impede intervalos sobrepostos para o mesmo profissional, mesmo com inícios diferentes. O intervalo inclui a margem entre atendimentos.
- **Reagendamento** — o cliente mantém preço e duração da reserva original e recebe um novo link de gerenciamento.
- **Painel** — o dono gerencia acessos e consulta relatórios agregados em CSV. Cada profissional acompanha a própria agenda.

A interface usa Next.js, React e TypeScript. Better Auth gerencia as sessões, Luxon trata os fusos e Zod valida as entradas. A camada de dados combina Drizzle ORM e SQL via `pg`. Consulte as versões no [package.json](package.json) e no [lockfile](pnpm-lock.yaml).

## Rodar localmente

Use Node.js 24.24.0 e pnpm 11.25.0. Os comandos abaixo usam um terminal Bash e PostgreSQL 17 com o cliente `createdb`. A versão de referência do banco é 17.12.

### 1. Preparar o projeto

```bash
git clone https://github.com/nardiniryan5-ai/Barberbook-.git
cd Barberbook-
node --version
pnpm --version
pnpm install --frozen-lockfile
cp .env.example .env
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

No `.env`, substitua o valor de `BETTER_AUTH_SECRET` pela saída do último comando. Mantenha as duas URLs em `http://127.0.0.1:3000` e `EMAIL_MODE=outbox`, conforme o [exemplo](.env.example). Guarde o segredo apenas localmente.

### 2. Criar o banco e os dados fictícios

Use uma instância **local e descartável**. O exemplo assume PostgreSQL já em execução na porta 5433 e um usuário local com permissão para criar bancos e instalar a extensão `btree_gist`. A [primeira migração](migrations/001_business.sql) habilita a extensão, que precisa estar disponível no servidor.

```bash
createdb -h 127.0.0.1 -p 5433 -U SEU_USUARIO barberbook_web
```

Troque `SEU_USUARIO` pelo usuário local. Ajuste usuário, senha e porta em `DATABASE_URL` no `.env`. Confira se o terminal não tem outra `DATABASE_URL` exportada e se não há configuração conflitante em `.env.local`.

```bash
pnpm db:migrate
pnpm db:seed
pnpm dev
```

Abra o [agendamento da Oficina 47](http://127.0.0.1:3000/agendar/oficina-47) e escolha a unidade Centro. Em seguida, entre no [painel](http://127.0.0.1:3000/painel) e confira a data escolhida. As contas fictícias estão em [scripts/seed.ts](scripts/seed.ts) e na saída do seed. Execute o seed somente na demonstração local.

## Verificar a aplicação

Pare o servidor de desenvolvimento antes de compilar. Use o mesmo banco descartável, já migrado e populado, nos dois terminais. **Os testes criam e removem dados.** Nunca use um banco compartilhado.

No primeiro terminal, rode as verificações e mantenha o servidor compilado aberto. O ajuste de limite de login vale apenas para esse processo de teste.

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm exec playwright install chromium
pnpm build
AUTH_TEST_RATE_LIMIT=1 pnpm start
```

Quando o servidor estiver disponível em `http://127.0.0.1:3000`, execute na raiz do projeto em outro terminal:

```bash
pnpm test:e2e
```

O [Playwright](playwright.config.ts) usa um servidor já iniciado. O fluxo de reserva grava novas capturas em `artifacts/`. As imagens desta página são [registros anteriores](docs/prints).

### O que a suíte cobre

- [Vitest](tests/db.test.ts) verifica se o PostgreSQL rejeita duas reservas parcialmente sobrepostas.
- [Fluxos no Chromium](tests/e2e/flow.spec.ts) cobrem reserva, reagendamento, cancelamento, concorrência, recuperação de conflitos, permissões e isolamento entre empresas.
- [Acessibilidade](tests/e2e/accessibility.spec.ts) verifica navegação por teclado, foco e contraste principal.

A entrega original registrou lint, tipos, teste de banco, build e quatro testes no Chromium aprovados. Esse registro histórico não comprova o resultado de outro checkout.

## Origem e licença

O [mapa de paridade](docs/paridade.md) documenta as referências funcionais do plugin BarberBook 1.13.3, baseado em QuickCut Booking de **stanislav0**, e do tema opcional Ateliê BarberBook 1.0.0. Ambos declaram GPL-2.0-or-later.

Esta reimplementação inclui o texto da [GNU GPL v2](LICENSE). Segundo o mapa de paridade, o projeto não incorpora PHP, JavaScript, CSS, fotos ou fontes dos pacotes originais. As referências a imagens do Unsplash e fontes OFL estão no mesmo documento.
