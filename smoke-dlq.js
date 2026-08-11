const { spawn } = require('child_process');
const amqp = require('amqplib');

const amqpUrl = 'amqp://architect:edasecret@localhost';
const waitFor = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function purgeQueue(channel, queueName) {
  try {
    await channel.purgeQueue(queueName);
  } catch (error) {
    // Ignora erros de fila inexistente durante o smoke test.
  }
}

async function waitForMessage(queueName, timeoutMs = 40000) {
  const connection = await amqp.connect(amqpUrl);
  const channel = await connection.createChannel();
  const startedAt = Date.now();

  while (Date.now() - startedAt < timeoutMs) {
    const msg = await channel.get(queueName, { noAck: true });
    if (msg) {
      await channel.close();
      await connection.close();
      return msg;
    }
    await waitFor(1000);
  }

  await channel.close();
  await connection.close();
  throw new Error(`Timeout aguardando mensagem em ${queueName}`);
}

async function main() {
  const connection = await amqp.connect(amqpUrl);
  const channel = await connection.createChannel();

  await channel.assertExchange('ecommerce_events', 'topic', { durable: true });
  await purgeQueue(channel, 'inventory_queue');
  await purgeQueue(channel, 'inventory_retry_queue');
  await purgeQueue(channel, 'dlq_inventory');

  await channel.close();
  await connection.close();

  const child = spawn(process.execPath, ['inventory-service.js'], {
    cwd: __dirname,
    stdio: ['ignore', 'pipe', 'pipe']
  });

  let serviceLogs = '';
  child.stdout.on('data', (chunk) => {
    serviceLogs += chunk.toString();
    process.stdout.write(chunk);
  });

  child.stderr.on('data', (chunk) => {
    serviceLogs += chunk.toString();
    process.stderr.write(chunk);
  });

  try {
    await waitFor(2000);

    const publisher = await amqp.connect(amqpUrl);
    const publisherChannel = await publisher.createChannel();
    await publisherChannel.assertExchange('ecommerce_events', 'topic', { durable: true });

    const payload = {
      orderId: 999,
      quantity: 2,
      forceInfrastructureFailure: true
    };

    publisherChannel.publish('ecommerce_events', 'order.created', Buffer.from(JSON.stringify(payload)), {
      headers: { 'x-correlation-id': 'smoke-correlation' }
    });

    console.log(' [SMOKE] Mensagem de falha crítica publicada para order.created.');
    await publisherChannel.close();
    await publisher.close();

    const deadMessage = await waitForMessage('dlq_inventory', 30000);
    const headers = deadMessage.properties.headers || {};
    const retryCount = Number(headers['x-retry-count'] || 0);

    console.log(` [SMOKE] Mensagem recebida na DLQ com x-retry-count=${retryCount}.`);

    if (retryCount < 3) {
      throw new Error(`Retry count esperado >= 3, recebido ${retryCount}`);
    }

    console.log(' [OK] Smoke test: fluxo de retry/DLQ validado com sucesso.');
    process.exitCode = 0;
  } catch (error) {
    console.error(' [ERRO] Smoke test falhou:', error.message);
    process.exitCode = 1;
  } finally {
    child.kill('SIGTERM');
    await waitFor(1000);
  }
}

main();
