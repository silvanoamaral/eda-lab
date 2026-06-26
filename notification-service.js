const amqp = require('amqplib');

async function start() {
  const conn = await amqp.connect('amqp://architect:edasecret@localhost');
  const channel = await conn.createChannel();
  const exchange = 'ecommerce_events';

  // Garante que o exchange existe
  await channel.assertExchange(exchange, 'topic', { durable: true });

  // Cria uma fila exclusiva e temporária para este serviço
  const q = await channel.assertQueue('notifications_queue', { durable: true });

  // O '#' significa que vai escutar qualquer routing key
  await channel.bindQueue(q.queue, exchange, '#');

  console.log(' [*] Notification Service aguardando eventos...');

  channel.consume(q.queue, (msg) => {
    const eventData = JSON.parse(msg.content.toString());
    console.log(` [x] E-mail enviado! Tópico: ${msg.fields.routingKey} | Pedido: ${eventData.orderId}`);
    channel.ack(msg); // Confirma o processamento
  });
}
start();