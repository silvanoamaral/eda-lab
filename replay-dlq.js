const amqp = require('amqplib');

async function replayDlq() {
  const connection = await amqp.connect('amqp://architect:edasecret@localhost');
  const channel = await connection.createChannel();
  const exchange = 'ecommerce_events';

  await channel.assertExchange(exchange, 'topic', { durable: true });
  await channel.assertQueue('dlq_inventory', { durable: true });

  let replayed = 0;
  let message;

  do {
    message = await channel.get('dlq_inventory', { noAck: false });
    if (!message) {
      break;
    }

    const payload = JSON.parse(message.content.toString());
    const currentHeaders = message.properties.headers || {};
    const correlationId = currentHeaders['x-correlation-id'] || `replay-${Date.now()}`;

    channel.publish(exchange, 'order.created', Buffer.from(JSON.stringify(payload)), {
      headers: {
        ...currentHeaders,
        'x-correlation-id': correlationId,
        'x-replayed-from-dlq': true,
        'x-retry-count': 0
      }
    });

    console.log(` [REPLAY] Mensagem do pedido ${payload.orderId} enviada de volta para order.created (Correlation ID: ${correlationId})`);
    channel.ack(message);
    replayed += 1;
  } while (message);

  console.log(` [OK] ${replayed} mensagem(ns) reprocessada(s) da DLQ.`);
  await channel.close();
  await connection.close();
}

replayDlq().catch((error) => {
  console.error(' [ERRO] Falha no replay da DLQ:', error.message);
  process.exit(1);
});
