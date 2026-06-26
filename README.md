# 🛒 Laboratório EDA: E-commerce Order Flow

Este repositório contém uma Prova de Conceito (PoC) de uma Arquitetura Orientada a Eventos (EDA - Event-Driven Architecture) utilizando o padrão de **Coreografia**. O objetivo é demonstrar o desacoplamento entre microsserviços utilizando **RabbitMQ** como Message Broker e o padrão **Topic Exchange** para roteamento de eventos.

## 🏗️ Arquitetura e E2E Dataflow

A arquitetura abandona chamadas síncronas (REST/gRPC). Os serviços se comunicam exclusivamente através da emissão e reação a eventos de domínio (Domain Events).

### Diagrama de Fluxo de Dados (Mermaid)

```mermaid
flowchart TD
    %% Atores e Gatilhos
    Client([Client / API Gateway]) -->|REST: POST /orders| OS[Order Service]

    %% Message Broker / Exchange
    subgraph RabbitMQ [RabbitMQ Broker]
        EX((Topic Exchange:\n'ecommerce_events'))
        
        %% Filas
        Q_INV[(Queue:\n'inventory_queue')]
        Q_NOT[(Queue:\n'notifications_queue')]
    end

    %% Bindings / Roteamento
    EX -- "Binding: 'order.created'" --> Q_INV
    EX -- "Binding: '#'" --> Q_NOT

    %% Fluxo do Order Service
    OS -->|Publish:\n'order.created'| EX

    %% Fluxo do Inventory Service
    Q_INV -->|Consume| IS[Inventory Service]
    IS -->|Publish:\n'inventory.reserved'| EX
    IS -->|Publish:\n'inventory.failed'| EX

    %% Fluxo do Notification Service
    Q_NOT -->|Consume| NS[Notification Service]
```

### Componentes do Fluxo (Dataflow E2E)

1. **Order Service (Producer):** Atua como o gatilho inicial. Ao receber a intenção de compra, cria o registro lógico e publica o evento `order.created` no *Topic Exchange*. Não possui conhecimento de quem processará o pedido.
2. **RabbitMQ Topic Exchange (`ecommerce_events`):** Recebe as mensagens e avalia as *Routing Keys*. Ele clona e roteia as mensagens para as filas correspondentes com base nos *Bindings* estabelecidos.
3. **Inventory Service (Consumer/Producer):** 
   - Consome da fila `inventory_queue`, que está vinculada (*bind*) apenas à chave `order.created`.
   - Aplica a regra de negócio (validação de quantidade).
   - Publica novos eventos de resposta (`inventory.reserved` ou `inventory.failed`) de volta no *Exchange*.
4. **Notification Service (Passive Consumer):**
   - Consome da fila `notifications_queue`, que utiliza o curinga (*wildcard*) `#` (escuta absolutamente tudo que passa no *Exchange*).
   - É responsável por enviar e-mails de confirmação ou recusa sem interferir no fluxo principal de transação.

---

## 🚀 Guia de Execução Local

### Pré-requisitos
- [Docker](https://www.docker.com/) e Docker Compose instalados.
- [Node.js](https://nodejs.org/) (v16+ recomendado).

### Passo 1: Subir a Infraestrutura (Broker)
Inicie o container do RabbitMQ. Isso fará o bind das portas `5672` (AMQP) e `15672` (Management UI).
```bash
docker-compose up -d
```
> Acesse o painel administrativo em `http://localhost:15672` (Usuário: `architect` / Senha: `edasecret`).

### Passo 2: Instalar Dependências
Na raiz do projeto, onde os scripts Node.js estão localizados, instale a biblioteca do AMQP:
```bash
npm install amqplib
```

### Passo 3: Inicializar os Consumidores (Workers)
Para visualizar a coreografia em tempo real, você precisará de instâncias separadas no terminal.

Abra o **Terminal 1** e inicie o serviço de Notificações (Auditoria geral):
```bash
node notification-service.js
```

Abra o **Terminal 2** e inicie o serviço de Estoque (Regra de negócio):
```bash
node inventory-service.js
```

### Passo 4: Disparar o Fluxo de Eventos (E2E)
Abra o **Terminal 3** e simule a criação de um pedido executando o produtor:
```bash
node order-service.js
```

---

## 🧪 Cenários de Teste

O `Inventory Service` possui uma regra de negócio simulada: compras com quantidade `<= 5` são aprovadas, enquanto `> 5` são rejeitadas.

Para testar o fluxo de compensação (falha):
1. Edite o arquivo `order-service.js`.
2. Altere a chamada da função na última linha para uma quantidade maior que 5: `createOrder(id, 10);`.
3. Execute `node order-service.js` novamente no Terminal 3.
4. Observe nos logs do `notification-service.js` (Terminal 1) que a coreografia assumirá a rota de falha, emitindo o evento `inventory.failed`.