const IORedis = require('ioredis');

const redisOptions = {
  host: process.env.REDIS_HOST || '127.0.0.1',
  port: Number(process.env.REDIS_PORT) || 6379,
  password: process.env.REDIS_PASSWORD || undefined,
  maxRetriesPerRequest: null,
  enableReadyCheck: false,
};

function createRedisConnection(label = 'Redis') {
  const client = new IORedis(redisOptions);

  client.on('connect', () => {
    console.log(`[${label}] Đã kết nối Redis tại ${redisOptions.host}:${redisOptions.port}`);
  });

  client.on('error', (err) => {
    console.error(`[${label}] Lỗi kết nối Redis:`, err.message);
  });

  client.on('close', () => {
    console.warn(`[${label}] Đã đóng kết nối Redis.`);
  });

  return client;
}

module.exports = {
  redisOptions,
  createRedisConnection,
};