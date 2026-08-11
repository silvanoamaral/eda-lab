# DLQ, Retry e Regra Prática de Recuperação

## A regra prática

A regra prática é esta:

- Se o serviço estiver fora do ar, a mensagem não deve ir para DLQ.
- Se o serviço estiver online, mas falhar durante o processamento por um erro temporário, aí sim faz sentido usar retry e DLQ.
- A DLQ deve ser uma zona de “último recurso”, não o destino padrão da indisponibilidade do consumidor.

### Regra simples
- Serviço indisponível → fila principal segura
- Erro de processamento temporário → retry
- Falha persistente → DLQ
- Falha de negócio legítima → rejeição normal, sem retry

---

## Desenho arquitetural

```mermaid
flowchart LR
    A[Producer / Gateway] --> B[Queue Principal]
    B --> C[Consumer]

    C -->|serviço fora / conexão indisponível| B
    C -->|erro temporário de processamento| D[Retry Queue]
    D -->|TTL expirado / tentativas excedidas| E[DLQ]
    E --> F[Replay Manual ou Operacional]

    C -->|falha de negócio válida| G[Event de negócio / status failure]
```

### Interpretação
- O consumidor não faz `ack` até concluir o processamento.
- Se o serviço estiver indisponível, a mensagem fica em fila e aguarda.
- Se o consumidor está vivo, mas deu erro temporário, a mensagem é movida para retry.
- Se a falha continua, ela vai para DLQ.
- A DLQ não é usada como “caixa de mensagens perdidas por serviço fora”; ela é uma “pista de auditoria e recuperação”.

---

## Quando cada caminho deve ser usado

### 1) Serviço fora do ar
Cenário:
- RabbitMQ está funcionando
- `payment-service` está parado
- mensagem chega em `payment_queue`

Comportamento correto:
- a mensagem fica na fila
- o RabbitMQ mantém a mensagem até o serviço voltar
- quando o serviço volta, a mensagem é entregue e processada

Isso garante “não perder mensagem”.

### 2) Falha temporária de processamento
Cenário:
- serviço está rodando
- banco ou dependência caiu
- código lança erro

Comportamento correto:
- a mensagem entra em retry
- após TTL e limite de tentativas, vai para DLQ

Isso é apropriado porque a mensagem foi processada parcialmente ou falhou em um erro transitório.

### 3) Falha de negócio
Cenário:
- produto sem estoque
- pagamento recusado
- regra de negócio determinou falha

Comportamento correto:
- publicar evento de falha de negócio
- `ack`
- sem retry
- sem DLQ

---

## Regra de ouro

> “Serviço indisponível” não é motivo para mandar a mensagem para DLQ.
> “Processamento falhou por erro interno temporário” é motivo para retry/DLQ.

---

## Aplicando ao projeto

No projeto atual:

- `payment_queue` com consumidor fora do ar:
  - mensagem é preservada pela fila
  - não há perda

- `inventory_queue` com retry/DLQ:
  - isso é válido para falha de infraestrutura temporária
  - a DLQ serve como mecanismo de recuperação controlada

---

## Conclusão

A arquitetura faz sentido quando:
- a fila principal é a garantia de durabilidade
- a retry/DLQ é aplicada apenas para erros operacionais/transitórios
- a indisponibilidade do consumidor é tratada pela fila, não pela DLQ
