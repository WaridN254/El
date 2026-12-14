import Redis from "ioredis";
import config from "../config";

// Queues and workers reuse one command connection per process. BullMQ still
// opens a dedicated connection for each worker's blocking commands.
export const redisConnection = new Redis({
  host: config.REDIS_HOST,
  port: parseInt(config.REDIS_PORT, 10),
  db: config.REDIS_DB,
  ...(config.REDIS_USERNAME ? { username: config.REDIS_USERNAME } : {}),
  ...(config.REDIS_PASSWORD ? { password: config.REDIS_PASSWORD } : {}),
  ...(config.REDIS_TLS ? { tls: { servername: config.REDIS_HOST } } : {}),
  maxRetriesPerRequest: null, // required by BullMQ workers
  lazyConnect: true,
});

/** BullMQ key prefix (BULLMQ_PREFIX); keeps test runs and other installs apart. */
export const QUEUE_PREFIX = config.BULLMQ_PREFIX;
