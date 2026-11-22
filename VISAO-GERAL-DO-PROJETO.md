# Visão geral do EDA Lab

## Em uma frase

Este projeto é um laboratório de arquitetura orientada a eventos (EDA): um checkout publica mensagens no RabbitMQ, serviços independentes reagem a essas mensagens e o navegador acompanha o resultado em tempo real.

## Como explicar para a turma

Imagine uma compra como uma série de recados, em vez de uma única chamada que precisa fazer tudo:

1. O navegador envia o pedido ao **API Gateway** por HTTP.
2. O Gateway publica `order.created` no exchange `ecommerce_events` e devolve um identificador de correlação.
3. O **Inventory Service** verifica o estoque. Se houver até 5 unidades, publica `inventory.reserved`; acima disso, publica `inventory.failed`.
4. Se o estoque foi reservado, o **Payment Service** processa o pagamento: quantidade ímpar aprova (`payment.approved`) e quantidade par recusa (`payment.failed`).
5. O Gateway acompanha os eventos do RabbitMQ e os envia ao navegador por **Server-Sent Events (SSE)**.

O RabbitMQ funciona como uma caixa de distribuição: os produtores publicam eventos em um exchange e as filas entregam cópias aos consumidores inscritos nas routing keys correspondentes.

```mermaid
flowchart LR
    Browser[Navegador] -->|POST /checkout| Gateway[API Gateway]
    Gateway -->|order.created| Rabbit[(RabbitMQ)]
    Rabbit --> Inventory[Inventory Service]
    Inventory -->|inventory.reserved| Rabbit
    Inventory -->|inventory.failed| Rabbit
    Rabbit -->|inventory.reserved| Payment[Payment Service]
    Payment -->|payment.approved ou payment.failed| Rabbit
    Rabbit --> Gateway
    Gateway -->|SSE| Browser
```

## Como apresentar aos colegas

O valor da demonstração está em separar responsabilidades e comunicar mudanças de estado por eventos. O Gateway aceita o checkout sem esperar pelo processamento completo; estoque e pagamento trabalham como consumidores; e o `x-correlation-id` ajuda a relacionar os eventos de uma mesma compra nos logs e no navegador.

Também há um exemplo de resiliência no estoque. Uma falha de infraestrutura simulada (pedido `999` ou `forceInfrastructureFailure: true`) passa por tentativas com intervalo de 5 segundos e, após 3 tentativas, segue para `dlq_inventory`. Uma falha de regra de negócio, como estoque insuficiente, gera um evento de falha e não deve ser repetida. O script `replay-dlq.js` permite republicar manualmente as mensagens da DLQ.

## Peças do projeto

| Arquivo | Papel |
|---|---|
| `api-gateway.js` | API HTTP do checkout, publicação de eventos e entrega de atualizações via SSE. |
| `inventory-service.js` | Consumidor de `order.created`; valida estoque e configura filas de retry e DLQ. |
| `payment-service.js` | Consome `inventory.reserved` e publica o resultado do pagamento. |
| `notification-service.js` | Exemplo de consumidor que escuta todos os eventos e registra uma notificação simulada. |
| `order-service.js` | Demonstração separada de **Outbox** e pedidos em memória; não faz parte do fluxo padrão do Gateway. |
| `replay-dlq.js` | Reenvia manualmente mensagens de `dlq_inventory` para `order.created`. |
| `smoke-dlq.js` | Smoke test do retry/DLQ, usando um RabbitMQ ativo. |
| `index.html` | Interface simples para enviar checkout e exibir os eventos recebidos. |
| `docker-compose.yml` | Executa o RabbitMQ com painel de administração. |
| `dlq-retry-guide.md` | Explica a intenção do fluxo de retry e DLQ. |

## Conceitos para aprender

- **EDA e mensageria:** produtores e consumidores se comunicam por eventos, sem uma chamada direta entre cada serviço.
- **Exchange `topic`:** distribui eventos usando routing keys, como `order.created` e `payment.approved`.
- **Coreografia:** cada serviço reage ao evento que lhe interessa; não há um orquestrador central coordenando toda a compra.
- **Correlation ID:** identificador propagado nos headers para acompanhar um fluxo distribuído.
- **SSE:** conexão HTTP de mão única que permite ao servidor enviar atualizações ao navegador.
- **Retry e DLQ:** repetição limitada para falhas operacionais e uma fila separada para mensagens que precisam de análise ou recuperação.
- **Outbox:** padrão demonstrado em `order-service.js` para registrar dados e eventos juntos antes de publicá-los. Neste exemplo, o armazenamento é apenas em memória.

## Executar e experimentar

Pré-requisitos: Node.js e Docker, com as portas `5672` e `15672` disponíveis.

```bash
docker compose up -d
npm install
```

Em terminais separados, inicie os componentes do fluxo principal:

```bash
npm run start:inventory
npm run start:payment
npm run start:gateway
```

Abra `index.html` no navegador e teste:

- Quantidade `3`: estoque reservado e pagamento aprovado.
- Quantidade `4`: estoque reservado e pagamento recusado.
- Quantidade `10`: falha de estoque, sem retry.
- Pedido `999`: cenário de retry e DLQ. Como a interface gera o identificador aleatoriamente, envie este caso diretamente ao Gateway:

  ```bash
  curl -X POST http://localhost:3005/checkout \
    -H 'Content-Type: application/json' \
    -d '{"orderId":999,"quantity":2}'
  ```

O smoke test é executado por `npm test` (ou `npm run smoke:dlq`) e precisa do RabbitMQ ativo. **Atenção:** ele limpa as filas `inventory_queue`, `inventory_retry_queue` e `dlq_inventory`; não execute se elas contiverem mensagens que você queira preservar. Para replay manual, use `npm run replay:dlq`.

## Limites importantes da demonstração

- O fluxo principal é Gateway → RabbitMQ → estoque → pagamento. O `order-service.js` não é iniciado por esses comandos nem está conectado ao endpoint do Gateway; ele é um exemplo independente de Outbox.
- `notification-service.js` registra “e-mail enviado”, mas não envia e-mail de verdade.
- Os pedidos e o Outbox do `order-service.js` ficam apenas na memória; não há banco de dados persistente.
- O fluxo SSE pode perder uma atualização se ela chegar antes de o navegador abrir a conexão de eventos: o Gateway não guarda o histórico para entregá-lo depois.
- O `inventory-service.js` remove e recria suas filas ao iniciar. Isso é conveniente para o laboratório, mas pode apagar mensagens pendentes; não é uma estratégia adequada para produção.
- O projeto ilustra os padrões, mas não implementa todas as garantias de produção, como persistência real de pedidos, idempotência e confirmação de publicação pelo broker.

## Resumo para levar

O laboratório ensina como dividir um fluxo de compra em eventos, como acompanhar uma operação distribuída e como separar falhas de negócio de falhas operacionais. A melhor forma de estudá-lo é observar os eventos e seus headers no RabbitMQ enquanto testa os diferentes caminhos do checkout.
