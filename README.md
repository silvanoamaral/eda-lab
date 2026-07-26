# 🛒 Laboratório EDA: E-commerce Order Flow (v3 - Completo)

Este repositório contém a versão final e mais avançada de uma **Arquitetura Orientada a Eventos (EDA)** aplicada a um fluxo de e-commerce. Esta versão consolida os padrões de resiliência e adiciona rastreabilidade ponta a ponta e reatividade no frontend.

## 🏗️ Padrões Arquiteturais Implementados
1. **Coreografia com Saga Pattern:** Fluxos de compensação distribuídos sem um orquestrador central. Serviços reagem a sucessos e falhas uns dos outros (ex: `Inventory` -> `Payment`).
2. **Server-Sent Events (SSE):** O Frontend se mantém atualizado em tempo real sobre o status assíncrono do processamento ouvindo o barramento de eventos através de um API Gateway.
3. **Correlation ID:** Rastreabilidade fim-a-fim. O Gateway gera um UUID na entrada que trafega nos *headers* AMQP de todos os serviços.
4. **Dead Letter Queue (DLQ):** Proteção contra falhas catastróficas em consumidores (configurado no serviço de estoque).

---

## 📊 Arquitetura e Fluxo de Dados (E2E Dataflow)

![alt text](image.png)

```mermaid
flowchart TD
    %% Atores e Gatilhos
    Client([Client SPA / Browser])
    Gateway[API Gateway]

    %% Requisições
    Client -->|1. POST /checkout| Gateway
    Client <-->|5. Conexão SSE (Stream)| Gateway

    %% Message Broker / Exchange
    subgraph RabbitMQ [RabbitMQ Broker]
        EX((Topic Exchange:\n'ecommerce_events'))
        
        %% Filas
        Q_INV[(Queue:\n'inventory_queue')]
        Q_PAY[(Queue:\n'payment_queue')]
        Q_GW[(Queue:\n'gateway_queue')]
        DLQ[(DLQ:\n'dlq_inventory')]
    end

    %% Bindings / Roteamento
    EX -- "Binding: 'order.created'" --> Q_INV
    EX -- "Binding: 'inventory.reserved'" --> Q_PAY
    EX -- "Binding: '#'" --> Q_GW

    %% Fluxo Gateway
    Gateway -->|2. Publish:\n'order.created'| EX
    Q_GW -->|Consome todos os eventos| Gateway

    %% Fluxo Inventory
    Q_INV -->|Consume| INV[Inventory Service]
    INV -->|Publish:\n'inventory.reserved' / 'failed'| EX
    INV -.->|NACK (Erro Fatal)| DLQ

    %% Fluxo Payment
    Q_PAY -->|Consume| PAY[Payment Service]
    PAY -->|Publish:\n'payment.approved' / 'failed'| EX
```

### Componentes do Fluxo
*   **API Gateway:** Ponto de entrada do sistema. Recebe o checkout (HTTP POST), publica `order.created` (atuando como o Order Service nesta PoC simplificada) e mantém um túnel SSE aberto com o cliente para enviar os resultados que fluem pelo RabbitMQ.
*   **Inventory Service:** Escuta `order.created`. Simula a validação de estoque e publica o evento de sucesso ou falha na reserva.
*   **Payment Service:** Escuta `inventory.reserved`. Simula a aprovação junto à adquirente e publica `payment.approved` ou `payment.failed`.

---

## 🚀 Guia de Execução Local

### Pré-requisitos
- Docker e Docker Compose rodando.
- Node.js (v16+).

### Passo 1: Infraestrutura (RabbitMQ)
Suba o broker isolado na porta padrão (5672):
```bash
docker-compose up -d
```
> Painel de Controle: `http://localhost:15672` (User: `architect` / Pass: `edasecret`).

### Passo 2: Dependências Node.js
Na raiz do seu laboratório, instale as bibliotecas necessárias para a API e Mensageria:
```bash
npm install amqplib express cors
```

### Passo 3: Inicialização dos Serviços (Workers)
Abra três abas/janelas no seu terminal e inicie os microserviços:

1. **Terminal 1 (Estoque):**
   ```bash
   node inventory-service.js
   ```
2. **Terminal 2 (Pagamento):**
   ```bash
   node payment-service.js
   ```
3. **Terminal 3 (Gateway):**
   ```bash
   node api-gateway.js
   ```

### Passo 4: Executar o Frontend SPA
Abra o arquivo `index.html` diretamente em seu navegador (Chrome, Edge ou Firefox). Não é necessário subir um servidor web estático para ele nesta PoC.

---

## 🧪 Cenários de Teste da Coreografia

O sistema possui regras de negócio simples configuradas nos *workers* para simular caminhos felizes e falhas. 

No frontend (`index.html`), altere a **Quantidade** antes de clicar em "Finalizar Compra":

1. **Cenário de Sucesso (Ex: Qtd = 3)**
   - O Gateway emite `order.created`.
   - O Estoque reserva (Qtd <= 5) e emite `inventory.reserved`.
   - O Pagamento processa (Ímpar) e emite `payment.approved`.
   - O *Frontend fica Verde*.

2. **Cenário de Falha no Estoque (Ex: Qtd = 10)**
   - O Gateway emite `order.created`.
   - O Estoque **rejeita** (Qtd > 5) e emite `inventory.failed`.
   - O Pagamento ignora (nem chega a ser acionado).
   - O *Frontend fica Vermelho*.

3. **Cenário de Falha no Pagamento (Ex: Qtd = 4)**
   - O Gateway emite `order.created`.
   - O Estoque reserva (Qtd <= 5) e emite `inventory.reserved`.
   - O Pagamento **rejeita** (Par) e emite `payment.failed`.
   - O *Frontend fica Vermelho*.

**Observabilidade:** Durante qualquer um dos cenários acima, verifique a aba do Terminal 3 (Gateway) e os *console.logs* do navegador (`F12`) para visualizar o tráfego em tempo real do evento isolado usando o **Correlation ID**.