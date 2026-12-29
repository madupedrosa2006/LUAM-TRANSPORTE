# LUAM Transportes

Site público e sistema de gestão em uma única aplicação.

**Site:** pedido de cotação de frete rápido e mudança, rastreio por código e página de privacidade.

**Área da empresa (`/entrar`):** cotações, fretes, agenda semanal dos caminhões, contratos com empresas, clientes, motoristas, veículos, contas a pagar e a receber, relatórios, equipe e histórico de ações.

Como as partes se ligam: a cotação do site vira frete, o frete cria a conta a receber e o código de rastreio, e as despesas lançadas no frete entram no financeiro e no resultado de cada veículo. Contratos com valor fixo criam a cobrança todo mês e ocupam a agenda nos dias combinados.

| Acesso | O que vê |
|---|---|
| Administração | Tudo, inclusive equipe, dados do site e histórico |
| Financeiro | Financeiro, contratos, relatórios, fretes e clientes |
| Operação | Cotações, fretes, agenda, frota e clientes, sem o financeiro |

## Conhecer com dados inventados

Precisa do Node.js 22.

```
npm install
npm run demo
```

## Usar de verdade

1. Copie `.env.example` para `.env` e preencha `ADMIN_EMAIL` e `ADMIN_SENHA`.
2. Rode `npm start`, entre em `/entrar`, troque a senha e apague as duas linhas do `.env`.
3. Em **Dados do site**, preencha telefone, WhatsApp, endereço e serviços.

Para publicar, use o `Dockerfile` em uma hospedagem com HTTPS e **disco permanente** montado em `/dados`. Sem disco permanente, os dados somem a cada atualização. Rode uma única instância.

`npm run backup` copia o banco para a pasta de backup. Guarde uma cópia fora do servidor.

## Para quem programa

Node.js, Express 5 e SQLite, com HTML gerado no servidor. As regras de negócio ficam em `src/regras.js`, e os valores são guardados em centavos. Testes: `npm test`.

Este repositório é público: nunca coloque aqui senhas, o arquivo `.env` ou a pasta `dados`.
