# Paridade funcional — BarberBook independente

Fonte lida antes da implementação: os ZIPs `barberbook.zip` (plugin 1.13.3) e `atelie-barberbook.zip` (tema 1.0.0), presentes em `D:\Arquivos Clientes\BarberBook`. Este projeto é uma reimplementação; não copia PHP, CSS, JavaScript, fotografias ou fontes dos pacotes.

## Modelo e regras do legado

| Área | Comportamento identificado | Destino web |
| --- | --- | --- |
| Unidade | Nome, endereço, contato, política, expediente semanal, ativo | Empresa com uma ou mais unidades e fuso IANA por unidade; política textual fica pendente |
| Serviço | Unidade, nome, descrição, duração, preço, depósito, cor, ativo | Serviço com preço em centavos e duração; depósito apenas informativo, sem cobrança |
| Profissional | Unidade, contato, especialidade, agenda semanal própria, serviços executados | Profissional com agenda que intersecta expediente da unidade e serviços explícitos |
| Reserva | Cliente, serviço, profissional, local, dia, início, fim, preço capturado, notas, consentimento, token, estado | Reserva com intervalo UTC, preço/duração capturados e estados `pending`, `confirmed`, `cancelled`, `completed`, `no_show` |
| Disponibilidade | Intervalo de 15 min, antecedência de 2 h, limite de 30 dias, duração inteira, pausa do profissional, bloqueios, buffer e reservas ocupantes | Cálculo no servidor sobre PostgreSQL; turno fechado, exceção por data e seleção de qualquer profissional elegível |
| Bloqueio | Unidade inteira ou profissional, período parcial ou dia inteiro; recusa criação sobre reserva ativa | Bloqueio com intervalo e escopo; validação transacional |
| Papéis | Dono configura e gerencia; barbeiro vê e altera reservas e bloqueios próprios | Sessão autenticada, autorização no servidor e escopo por empresa/profissional |
| Relatórios | Contagem por estado/dia, receita realizada e confirmada pelo preço capturado, período anterior, CSV agregado | Filtros por período, unidade, serviço e profissional; CSV sem dados de clientes |
| E-mail | Nova reserva ao cliente, dono e profissional; cancelamento e reagendamento ao cliente; ICS opcional | Adaptador com outbox local/teste, sem SMTP real nesta entrega |

O legado considera `pending`, `confirmed` e `completed` ocupantes. Cancelamento e falta liberam o horário. Reagendamento mantém a duração capturada. O fluxo público escolhe unidade, serviço, profissional ou qualquer um, data, horário e dados mínimos. O cliente recebe link de autogestão.

## Dependências de WordPress removidas

`$wpdb` e `dbDelta`/MySQL, `wp_options`, `wp_users` e capabilities, nonce REST, AJAX e rotas REST do WP, shortcode/bloco Gutenberg, rewrite rules, Customizer, hooks/filtros, `wp_mail`, arquivos temporários ICS, tradução e sanitização WP, cron/transients, URLs e timezone globais. O tema depende de `WP_Post`, Customizer, template tags e do shortcode do plugin; serve como referência editorial, não como runtime.

## Escopo da implementação

- Next.js/TypeScript, PostgreSQL e ORM com migração SQL versionada. Restrição `EXCLUDE USING gist` no banco impede interseção entre intervalos de reservas ocupantes do mesmo profissional, inclusive horários iniciais distintos. Operações de reserva, reagendamento e bloqueio usam transação.
- Isolamento por `company_id` verificado em todas as leituras e escritas privadas. Dono gerencia equipe/configuração; profissional fica no próprio escopo.
- Tokens opacos são armazenados como hash, expiram e podem ser revogados. A outbox mantém e-mails de teste sem enviá-los.
- UI pública e painel responsivos. Agenda domina o painel; preço, duração e horários visíveis no celular.
- Seed **exclusivamente fictício** em duas empresas para ensaiar isolamento.

## Fora desta entrega

WordPress, importação real, pagamento Pix/Asaas, WhatsApp/Drope, envio SMTP, fotografias e fontes do tema, checkout, sincronização ICS, integrações por hooks, política textual de cancelamento e páginas de marketing. Não há conexão com banco WP nem uso de dados de clientes. A migração futura exigiria exportação consentida do WP para arquivo intermediário, mapeamento de IDs/telefone/fuso, validação em ambiente isolado, importação idempotente e reconciliação; **nenhuma dessas etapas é executada aqui**.

O plugin declara GPL-2.0-or-later e atribui a base QuickCut Booking a stanislav0. O tema também declara GPL-2.0-or-later; suas fotografias são atribuídas sob licença Unsplash e as fontes sob OFL. Como não se reutiliza código ou assets, as atribuições ficam aqui para registrar a origem da análise de comportamento. Qualquer incorporação futura deve preservar os avisos e cumprir as licenças aplicáveis.

## Provas planejadas

Migração e seed em banco limpo; fluxo Playwright público → painel → reagendamento por token → liberação do horário antigo → cancelamento; duas requisições concorrentes com inícios diferentes e sobrepostos; bloqueios, exceções, turnos, papéis, criação/revogação de acesso, isolamento entre as duas empresas, CSV sem dados pessoais; lint, typecheck, teste PostgreSQL e build; capturas em desktop e celular; teclado, foco e contraste. As provas executadas e as pendências estão registradas no README.
