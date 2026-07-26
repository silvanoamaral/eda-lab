const amqp = require('amqplib');

async function start() {
  const conn = await amqp.connect('amqp://architect:edasecret@localhost');
  const channel = await conn.createChannel();
  const exchange = 'ecommerce_events';
  const dlx = 'dlx_ecommerce'; // Dead Letter Exchange

  // Declarando o Exchange Principal e o DLX
  await channel.assertExchange(exchange, 'topic', { durable: true });
  await channel.assertExchange(dlx, 'direct', { durable: true });

  // Declarando a Fila de DLQ (Aonde as mensagens mortas vão parar)
  const dlq = await channel.assertQueue('dlq_inventory', { durable: true });
  await channel.bindQueue(dlq.queue, dlx, 'dlq.inventory');

  // Declarando a Fila Principal vinculada ao DLX
  const q = await channel.assertQueue('inventory_queue', {
    durable: true,
    deadLetterExchange: dlx,
    deadLetterRoutingKey: 'dlq.inventory'
  });
  await channel.bindQueue(q.queue, exchange, 'order.created');

  console.log(' [*] Inventory Service aguardando ordens...');

  channel.consume(q.queue, (msg) => {
    const eventData = JSON.parse(msg.content.toString());
    const correlationId = msg.properties.headers['x-correlation-id'];

    console.log(`\n [->] Processando Pedido: ${eventData.orderId} | Correlation ID: ${correlationId}`);

    // Simulando um erro crítico de infraestrutura (Ex: Banco de dados caiu)
    if (eventData.orderId === 999) {
      console.log(` [FATAL] Conexão com o banco de dados perdida! Rejeitando mensagem para a DLQ.`);
      // nack(mensagem, allUpTo, requeue). requeue=false manda pra DLQ.
      return channel.nack(msg, false, false);
    }

    // Regra de negócio normal
    if (eventData.quantity <= 5) {
      console.log(` [OK] Estoque reservado.`);
      channel.publish(exchange, 'inventory.reserved', Buffer.from(JSON.stringify(eventData)), { headers: { 'x-correlation-id': correlationId } });
      channel.ack(msg);
    } else {
      console.log(` [ERRO DE NEGÓCIO] Estoque insuficiente.`);
      channel.publish(exchange, 'inventory.failed', Buffer.from(JSON.stringify(eventData)), { headers: { 'x-correlation-id': correlationId } });
      channel.ack(msg);
    }
  });
}
start();