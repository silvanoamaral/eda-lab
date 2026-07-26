const amqp = require('amqplib');

async function start() {
  const conn = await amqp.connect('amqp://architect:edasecret@localhost');
  const channel = await conn.createChannel();
  const exchange = 'ecommerce_events';

  const q = await channel.assertQueue('payment_queue', { durable: true });
  await channel.bindQueue(q.queue, exchange, 'inventory.reserved');

  console.log(' [*] Payment Service aguardando reservas...');

  channel.consume(q.queue, (msg) => {
    const eventData = JSON.parse(msg.content.toString());
    const correlationId = msg.properties.headers['x-correlation-id'];

    console.log(`\n [->] Processando Pagamento para Pedido: ${eventData.orderId}`);

    setTimeout(() => {
      // Regra simulada de falha de cartão
      if (eventData.quantity % 2 === 0) {
        console.log(` [RECUSADO] Cartão sem limite.`);
        channel.publish(exchange, 'payment.failed', Buffer.from(JSON.stringify(eventData)), { headers: { 'x-correlation-id': correlationId } });
      } else {
        console.log(` [APROVADO] Pagamento confirmado.`);
        channel.publish(exchange, 'payment.approved', Buffer.from(JSON.stringify(eventData)), { headers: { 'x-correlation-id': correlationId } });
      }
      channel.ack(msg);
    }, 1500); // Simulando delay de adquirente
  });
}
start();