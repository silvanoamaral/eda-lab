const amqp = require('amqplib');
const crypto = require('crypto');

// Simulando nosso Banco de Dados Relacional
const database = { orders: [], outbox: [] };

async function startOutboxWorker(channel, exchange) {
  setInterval(() => {
    if (database.outbox.length > 0) {
      console.log(`\n [Worker] Encontrou ${database.outbox.length} eventos no Outbox. Processando...`);

      const eventToPublish = database.outbox.shift(); // Remove do outbox (simulando COMMIT)

      channel.publish(
        exchange,
        'order.created',
        Buffer.from(JSON.stringify(eventToPublish.payload)),
        { headers: { 'x-correlation-id': eventToPublish.correlationId } }
      );

      console.log(` [Worker] Evento publicado. Correlation ID: ${eventToPublish.correlationId}`);
    }
  }, 2000); // Roda a cada 2 segundos
}

async function start() {
  const conn = await amqp.connect('amqp://architect:edasecret@localhost');
  const channel = await conn.createChannel();
  const exchange = 'ecommerce_events';
  await channel.assertExchange(exchange, 'topic', { durable: true });

  // Inicia o worker assíncrono do Outbox
  startOutboxWorker(channel, exchange);

  // Simulando a chegada de uma requisição REST POST /orders
  function handleCheckoutAPI(orderId, quantity) {
    const correlationId = crypto.randomUUID();
    console.log(`\n [API] Recebeu checkout (Pedido: ${orderId}). Gerado Correlation ID: ${correlationId}`);

    // TRANSAÇÃO DO BANCO DE DADOS (Tudo ou Nada)
    try {
      // 1. Salva na tabela de pedidos
      database.orders.push({ orderId, quantity, status: 'PENDING' });

      // 2. Salva na tabela Outbox (mesma transação)
      database.outbox.push({
        correlationId: correlationId,
        payload: { orderId, quantity, timestamp: new Date() }
      });

      console.log(` [DB] Transação concluída com sucesso. Retornando 202 Accepted para o cliente.`);
    } catch (error) {
      console.log(' [DB] Falha na transação. Realizando Rollback.');
    }
  }

  // Dispara dois pedidos (Um vai falhar no estoque, outro vai passar)
  handleCheckoutAPI(101, 3); // Sucesso
  setTimeout(() => handleCheckoutAPI(102, 10), 100); // Falha de negócio (Estoque insuficiente)
  setTimeout(() => handleCheckoutAPI(999, 2), 200); // Falha de infra (Erro no banco do Inventory)
}
start();