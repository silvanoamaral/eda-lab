const amqp = require('amqplib');

const exchange = 'ecommerce_events';
const dlx = 'dlx_ecommerce';
const inventoryQueueName = 'inventory_queue';
const inventoryRetryQueueName = 'inventory_retry_queue';
const inventoryDlqQueueName = 'dlq_inventory';
const maxRetries = 3;
const retryTtlMs = 5000;

function getRetryCount(headers = {}) {
  const numericValue = Number(headers['x-retry-count'] ?? 0);
  return Number.isFinite(numericValue) ? numericValue : 0;
}

function getHeadersFromMessage(msg) {
  return msg.properties.headers || {};
}

function buildMessageHeaders(msg, extraHeaders = {}) {
  return {
    ...getHeadersFromMessage(msg),
    ...extraHeaders
  };
}

async function deleteQueueIfExists(channel, queueName) {
  try {
    await channel.deleteQueue(queueName, { ifUnused: false, ifEmpty: false });
    console.log(` [SETUP] Fila ${queueName} removida para recriar a topologia.`);
  } catch (error) {
    if (!error.message.includes('NOT_FOUND')) {
      throw error;
    }
  }
}

async function start() {
  const conn = await amqp.connect('amqp://architect:edasecret@localhost');
  const channel = await conn.createChannel();

  await channel.assertExchange(exchange, 'topic', { durable: true });
  await channel.assertExchange(dlx, 'direct', { durable: true });

  await deleteQueueIfExists(channel, inventoryQueueName);
  await deleteQueueIfExists(channel, inventoryRetryQueueName);
  await deleteQueueIfExists(channel, inventoryDlqQueueName);

  const dlq = await channel.assertQueue(inventoryDlqQueueName, { durable: true });
  await channel.bindQueue(dlq.queue, dlx, 'dlq.inventory');

  const retryQueue = await channel.assertQueue(inventoryRetryQueueName, {
    durable: true,
    arguments: {
      'x-message-ttl': retryTtlMs,
      'x-dead-letter-exchange': exchange,
      'x-dead-letter-routing-key': 'order.created'
    }
  });
  await channel.bindQueue(retryQueue.queue, dlx, 'retry.inventory');

  const q = await channel.assertQueue(inventoryQueueName, {
    durable: true,
    deadLetterExchange: dlx,
    deadLetterRoutingKey: 'retry.inventory'
  });

  await channel.bindQueue(q.queue, exchange, 'order.created');

  console.log(' [*] Inventory Service aguardando ordens...');

  channel.consume(q.queue, (msg) => {
    if (!msg) return;

    const eventData = JSON.parse(msg.content.toString());
    const correlationId = getHeadersFromMessage(msg)['x-correlation-id'];
    const retryCount = getRetryCount(getHeadersFromMessage(msg));

    console.log(`\n [->] Processando Pedido: ${eventData.orderId} | Correlation ID: ${correlationId} | Tentativas: ${retryCount}`);

    // Simula falha crítica de infraestrutura (ex.: banco de dados indisponível)
    if (eventData.orderId === 999 || eventData.forceInfrastructureFailure === true) {
      const nextRetryCount = retryCount + 1;

      if (nextRetryCount >= maxRetries) {
        const finalHeaders = buildMessageHeaders(msg, {
          'x-retry-count': nextRetryCount,
          'x-last-error': 'database_unavailable',
          'x-dlq-reason': 'inventory_infra_failure'
        });

        console.log(` [DLQ] Falha crítica persistente após ${nextRetryCount} tentativa(s). Mensagem enviada para DLQ.`);
        channel.publish(dlx, 'dlq.inventory', msg.content, { headers: finalHeaders });
        return channel.ack(msg);
      }

      const retryHeaders = buildMessageHeaders(msg, {
        'x-retry-count': nextRetryCount,
        'x-last-error': 'database_unavailable'
      });

      console.log(` [RETRY] Falha de infraestrutura. Próxima tentativa em ${retryTtlMs}ms (${nextRetryCount}/${maxRetries}).`);
      channel.publish(dlx, 'retry.inventory', msg.content, { headers: retryHeaders });
      return channel.ack(msg);
    }

    if (eventData.quantity <= 5) {
      console.log(' [OK] Estoque reservado.');
      channel.publish(exchange, 'inventory.reserved', Buffer.from(JSON.stringify(eventData)), {
        headers: { 'x-correlation-id': correlationId }
      });
      return channel.ack(msg);
    }

    console.log(' [ERRO DE NEGÓCIO] Estoque insuficiente.');
    channel.publish(exchange, 'inventory.failed', Buffer.from(JSON.stringify(eventData)), {
      headers: { 'x-correlation-id': correlationId }
    });
    return channel.ack(msg);
  });
}

start();