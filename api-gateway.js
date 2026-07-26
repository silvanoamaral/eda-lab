// Primeiro, instale o express e o cors no terminal: npm install express cors
const express = require('express');
const cors = require('cors');
const amqp = require('amqplib');
const crypto = require('crypto');

const app = express();
app.use(cors());
app.use(express.json());

// Armazena as conexões SSE ativas mapeadas por Correlation ID
const clients = new Map();

async function startGateway() {
  const conn = await amqp.connect('amqp://architect:edasecret@localhost');
  const channel = await conn.createChannel();
  const exchange = 'ecommerce_events';

  // Rota 1: O Frontend envia o Checkout
  app.post('/checkout', (req, res) => {
    const { orderId, quantity } = req.body;
    const correlationId = crypto.randomUUID();

    // Em um cenário real, chamaria o Order Service via gRPC/REST. 
    // Aqui, publicamos direto simulando o fluxo.
    channel.publish(exchange, 'order.created', Buffer.from(JSON.stringify({ orderId, quantity })), { headers: { 'x-correlation-id': correlationId } });

    // Responde imediatamente liberando a interface
    res.status(202).json({ message: "Processamento iniciado", correlationId });
  });

  // Rota 2: O Frontend conecta para ouvir as atualizações (SSE)
  app.get('/stream/:correlationId', (req, res) => {
    const { correlationId } = req.params;
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');

    clients.set(correlationId, res);
    req.on('close', () => clients.delete(correlationId));
  });

  // Consumidor Global do Gateway: Escuta tudo e avisa os clientes web
  const q = await channel.assertQueue('gateway_queue', { exclusive: true });
  await channel.bindQueue(q.queue, exchange, '#'); // Escuta todos os tópicos

  channel.consume(q.queue, (msg) => {
    const topic = msg.fields.routingKey;
    const correlationId = msg.properties.headers['x-correlation-id'];

    // Se houver um navegador escutando este ID, envia o evento
    if (clients.has(correlationId)) {
      const res = clients.get(correlationId);
      res.write(`data: ${JSON.stringify({ topic, payload: JSON.parse(msg.content.toString()) })}\n\n`);
    }
    channel.ack(msg);
  });

  app.listen(3005, () => console.log('🚀 API Gateway rodando na porta 3005'));
}
startGateway();