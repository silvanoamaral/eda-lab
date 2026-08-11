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

### Componentes do Fluxo
*   **API Gateway:** Ponto de entrada do sistema. Recebe o checkout (HTTP POST), publica `order.created` (atuando como o Order Service nesta PoC simplificada) e mantém um túnel SSE aberto com o cliente para enviar os resultados que fluem pelo RabbitMQ.
*   **Inventory Service:** Escuta `order.created`. Simula a validação de estoque e publica o evento de sucesso ou falha na reserva.
*   **Payment Service:** Escuta `inventory.reserved`. Simula a aprovação junto à adquirente e publica `payment.approved` ou `payment.failed`.

---

## 🚀 Guia de Execução

### Pré-requisitos
- Docker / [Rancher Desktop](https://rancherdesktop.io/) ou Docker Desktop funcionando.
- Node.js (v16+).
- RabbitMQ disponível em `localhost:5672`.

### Opção 1: Executar com Docker (RabbitMQ em contêiner)
Se você preferir usar um ambiente em container para a infraestrutura, siga este caminho:

1. Inicie o broker RabbitMQ:
   ```bash
   docker compose up -d
   ```
   Se o seu ambiente ainda usa a versão clássica do Compose, a alternativa equivalente é:
   ```bash
   docker-compose up -d
   ```

2. Verifique o painel administrativo em: `http://localhost:15672`  
   Usuário: `architect`  
   Senha: `edasecret`

3. Instale as dependências do projeto na máquina host:
   ```bash
   npm install
   ```

4. Inicie os serviços Node.js:
   ```bash
   npm run start:inventory
   npm run start:payment
   npm run start:gateway
   ```

> Esta opção encapsula a infraestrutura de mensageria em container, enquanto os serviços Node.js e o frontend continuam sendo executados no host. Isso facilita a reprodução em ambientes com Docker, Rancher Desktop ou Docker Desktop.

### Opção 2: Execução Local (sem container)

### Passo 1: Infraestrutura (RabbitMQ)
Suba o broker isolado na porta padrão (5672):
```bash
docker compose up -d
```
> Painel de Controle: `http://localhost:15672` (User: `architect` / Pass: `edasecret`).

### Passo 2: Dependências Node.js
Na raiz do seu laboratório, instale as bibliotecas necessárias para a API e Mensageria:
```bash
npm install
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

## 🛡️ Retry, DLQ e Replay de Recuperação

A arquitetura agora implementa um fluxo de recuperação controlado para falhas temporárias de infraestrutura do serviço de estoque.

### Fluxo atual
1. A mensagem chega em `inventory_queue` via `order.created`.
2. Se o serviço de estoque falhar por uma condição temporária (ex.: banco de dados indisponível), o consumidor rejeita a mensagem e a envia para a fila de retry.
3. A fila de retry tem `x-message-ttl` e reencaminha automaticamente a mensagem para o exchange principal após um intervalo configurado.
4. Se a falha persistir e a mensagem exceder o número máximo de tentativas, ela é enviada para `dlq_inventory`.
5. A mensagem na DLQ pode ser reprocessada manualmente com o script de replay quando o serviço voltar a funcionar.

### Configuração do retry
- Fila principal: `inventory_queue`
- Retry queue: `inventory_retry_queue`
- DLQ final: `dlq_inventory`
- TTL do retry: `5000ms` (5 segundos)
- Máximo de tentativas: `3`

### Replay manual após recuperação
Quando o serviço estiver disponível novamente, execute:

```bash
npm run replay:dlq
```

Esse script consome as mensagens da DLQ, publica novamente em `order.created` e reinicia o processamento, preservando o `x-correlation-id` e o histórico de retry.

> Importante: o replay é manual por design, para evitar loop infinito e permitir controle operacional da recuperação.

---

## 🧪 Cenários de Teste Atualizados

### Cenário 1: Fluxo feliz
- Envie um pedido com `quantity <= 5` e `orderId != 999`
- Resultado esperado:
  - `inventory_queue` recebe `order.created`
  - `inventory.reserved` é publicado
  - `payment.approved` ou `payment.failed` é processado de acordo com a quantidade

### Cenário 2: Falha de regra de negócio
- Envie um pedido com `quantity > 5`
- Resultado esperado:
  - o estoque rejeita a ordem
  - o evento `inventory.failed` é publicado
  - a mensagem não entra em retry/DLQ

### Cenário 3: Falha de infraestrutura temporária
- Envie um pedido com `orderId = 999` (ou `forceInfrastructureFailure: true`)
- Resultado esperado:
  - a mensagem entra em retry
  - o contador `x-retry-count` aumenta
  - após o limite configurado, a mensagem vai para `dlq_inventory`

### Cenário 4: Recuperação do serviço e replay
- Corrija a falha no serviço de estoque
- Execute:
  ```bash
  npm run replay:dlq
  ```
- Resultado esperado:
  - a mensagem da DLQ é republiada em `order.created`
  - o processo continua normalmente

### Cenário 5: Smoke test automatizado
```bash
npm test
```
Esse comando executa um smoke test mínimo para verificar que o fluxo de retry/DLQ funciona contra o RabbitMQ real.

---

## 🧭 Observabilidade
Durante os testes, verifique:
- logs do `Inventory Service`
- painel do RabbitMQ em `http://localhost:15672`
- filas `inventory_queue`, `inventory_retry_queue` e `dlq_inventory`
- `x-correlation-id` e `x-retry-count` nos headers das mensagens

Isso torna o diagnóstico e a recuperação mais previsíveis em caso de indisponibilidade do consumidor.

### Documento complementar
- [DLQ, Retry e Regra Prática de Recuperação](./dlq-retry-guide.md)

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