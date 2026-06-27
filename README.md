# 🛒 Laboratório EDA: E-commerce Order Flow (v2)

Este repositório apresenta uma prova de conceito (PoC) de uma **Arquitetura Orientada a Eventos (EDA)** robusta. Esta versão evolui o laboratório anterior implementando padrões essenciais de sistemas distribuídos: **Transactional Outbox**, **Correlation ID** e **Dead Letter Queues (DLQ)**.

## 🏗️ Arquitetura e E2E Dataflow

A arquitetura utiliza o padrão de **Coreografia**, onde os serviços reagem a eventos sem acoplamento direto.

### Diagrama de Fluxo (Dataflow E2E)

```mermaid
flowchart TD
    Client([Client]) -->|REST| OS[Order Service]

    subgraph OS [Order Service]
        DB[(Local DB
Orders + Outbox)]
        Worker[Outbox Worker]
    end

    subgraph RabbitMQ [RabbitMQ]
        EX((Topic Exchange))
        Q_INV[(Queue: inventory)]
        DLQ[(Queue: dlq_inventory)]
    end

    OS -->|Commit| DB
    DB -->|Read| Worker
    Worker -->|Publish + CorrID| EX
    EX -->|Binding| Q_INV
    Q_INV -->|NACK| DLQ
```

### Componentes de Confiabilidade
1. **Transactional Outbox:** O `Order Service` salva o pedido e o evento no banco local na mesma transação. Um *worker* em segundo plano garante a entrega do evento ao broker, evitando perda de mensagens (*At-Least-Once*).
2. **Correlation ID:** Identificador único injetado nos *headers* AMQP de toda mensagem, permitindo rastrear o ciclo de vida da transação em logs distribuídos.
3. **Dead Letter Queue (DLQ):** Caso o `Inventory Service` falhe criticamente (ex: erro de infraestrutura), a mensagem é enviada automaticamente para uma fila de "mensagens mortas" (`dlq_inventory`) para análise, evitando perda de dados.

---

## 🚀 Guia de Execução Local

### Pré-requisitos
- Docker e Docker Compose instalados.
- Node.js (v16+).

### Passo 1: Subir a Infraestrutura
Inicie o container do RabbitMQ:
```bash
docker-compose up -d
```
> Acesse a interface administrativa em `http://localhost:15672` (User: `architect` / Pass: `edasecret`).

### Passo 2: Preparação
Instale as dependências necessárias nos diretórios dos scripts:
```bash
npm install amqplib
```

### Passo 3: Inicializar os Serviços
Você precisará de dois terminais abertos:

1. **Terminal 1 (Estoque):**
   ```bash
   node inventory-service.js
   ```

2. **Terminal 2 (Pedido - Produtor):**
   ```bash
   node order-service.js
   ```

---

## 🧪 Cenários de Teste

O `order-service.js` dispara 3 cenários automaticamente ao ser executado:

1. **Pedido 101 (Sucesso):** Quantidade <= 5. Processamento normal, evento de reserva publicado.
2. **Pedido 102 (Falha de Negócio):** Quantidade > 5. O serviço processa a falha, envia evento de erro e confirma (`ACK`) a mensagem como processada.
3. **Pedido 999 (Falha de Infra):** Simula queda de banco de dados. O serviço dispara `NACK` (sem requeue), movendo a mensagem automaticamente para a **DLQ**.

### Observações para Validação
*   **Correlation ID:** Verifique no console que o ID gerado na API inicial é o mesmo exibido nos logs dos consumidores.
*   **Persistência na DLQ:** Após a execução, acesse o painel do RabbitMQ em `http://localhost:15672/#/queues`. Verifique a fila `dlq_inventory`. Você verá uma mensagem contendo o pedido `999`. Isso prova que a mensagem não foi perdida, mesmo diante de uma falha de infraestrutura.