import { Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import Redis from "ioredis";
import { RedisConnectionFactory } from "../../modules/jobs/redis-connection.factory";

const incrementWindow = `
  local count = redis.call("INCR", KEYS[1])
  if count == 1 then redis.call("PEXPIRE", KEYS[1], ARGV[1]) end
  return {count, redis.call("PTTL", KEYS[1])}
`;

/** As long as one try to connect may take. */
const WAIT_FOR_REDIS_MS = 10_000;

@Injectable()
export class SharedRateCounter implements OnModuleInit, OnModuleDestroy {
  private readonly client?: Redis;
  private readonly prefix: string;

  constructor(factory: RedisConnectionFactory) {
    this.prefix = factory.queuePrefix() + ":http-rate:";
    if (factory.isConfigured()) {
      this.client = new Redis({ ...factory.createProducerConnection(), commandTimeout: 2000 });
      this.client.on("error", () => { /* Requests fail closed while Redis reconnects. */ });
    }
  }

  /**
   * The API only starts to listen after this. On Render's free plan it is a visitor who wakes it, and what they ask
   * arrives at that very moment. Without a connection to Redis they would be refused.
   */
  async onModuleInit() {
    if (!this.client || this.client.status === "ready") {
      return;
    }

    let timer: NodeJS.Timeout | undefined;

    await Promise.race([
      new Promise((resolve) => this.client?.once("ready", resolve)),
      new Promise((resolve) => (timer = setTimeout(resolve, WAIT_FOR_REDIS_MS)))
    ]);
    clearTimeout(timer);
  }

  get configured() {
    return Boolean(this.client);
  }

  async increment(key: string, windowMs: number) {
    if (!this.client) throw new Error("Shared counter requires Redis.");
    const [count, ttl] = await this.client.eval(incrementWindow, 1, this.prefix + key, windowMs) as [number, number];
    return { count, resetAt: Date.now() + ttl };
  }

  onModuleDestroy() {
    this.client?.disconnect();
  }
}
