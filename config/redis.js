const { createClient } = require("redis");

let client;
let connectPromise;

const getRedis = () => {
  if (!process.env.REDIS_URL) return null;
  if (!client) {
    client = createClient({ url: process.env.REDIS_URL });
    client.on("error", (error) => console.error("REDIS CONNECTION ERROR:", error.message));
  }
  return client;
};

const connectRedis = async () => {
  const redis = getRedis();
  if (!redis) return null;
  if (redis.isReady) return redis;
  if (!connectPromise) {
    connectPromise = redis.connect().catch((error) => {
      console.error("REDIS CONNECT ERROR:", error.message);
      return null;
    }).finally(() => { connectPromise = null; });
  }
  await connectPromise;
  return redis.isReady ? redis : null;
};

module.exports = { connectRedis };
