const amqp = require('amqplib');

async function createOrder(orderId, quantity) {
  const conn = await amqp.connect('amqp://architect:edasecret@localhost');
  const channel = await conn.createChannel();
  const exchange = 'ecommerce_events';

  await channel.assertExchange(exchange, 'topic', { durable: true });

  const eventPayload = { orderId, quantity, timestamp: new Date() };

  // Publica o evento com a routing key específica
  channel.publish(exchange, 'order.created', Buffer.from(JSON.stringify(eventPayload)));

  console.log(` [x] Evento 'order.created' disparado para Pedido ${orderId} (Qtd: ${quantity})`);

  setTimeout(() => { conn.close(); }, 500);
}

// Simulando duas requisições diferentes
const id = Math.floor(Math.random() * 1000);

// Altere a quantidade para simular os cenários: 
// <= 5 (Sucesso) | > 5 (Falha)
createOrder(id, 3);