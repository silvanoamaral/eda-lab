const amqp = require('amqplib');

async function start() {
  const conn = await amqp.connect('amqp://architect:edasecret@localhost');
  const channel = await conn.createChannel();
  const exchange = 'ecommerce_events';

  await channel.assertExchange(exchange, 'topic', { durable: true });
  const q = await channel.assertQueue('inventory_queue', { durable: true });

  // Interessa-se apenas por pedidos criados
  await channel.bindQueue(q.queue, exchange, 'order.created');

  console.log(' [*] Inventory Service aguardando ordens...');

  channel.consume(q.queue, (msg) => {
    const eventData = JSON.parse(msg.content.toString());
    console.log(`\n [->] Recebido: ${msg.fields.routingKey} | Pedido: ${eventData.orderId}`);

    // Regra de negócio simulada: se a quantidade for maior que 5, falha por falta de estoque.
    if (eventData.quantity <= 5) {
      console.log(` [OK] Estoque reservado para pedido ${eventData.orderId}.`);
      channel.publish(exchange, 'inventory.reserved', Buffer.from(JSON.stringify(eventData)));
    } else {
      console.log(` [ERRO] Estoque insuficiente para pedido ${eventData.orderId}.`);
      channel.publish(exchange, 'inventory.failed', Buffer.from(JSON.stringify(eventData)));
    }

    channel.ack(msg);
  });
}
start();