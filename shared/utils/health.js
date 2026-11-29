/**
 * Real health-check payload shared by all 4 backends' /health endpoint — actually measured
 * process uptime, memory usage, and a live DB round-trip latency (SELECT 1), not fabricated
 * "99.99% uptime" style numbers.
 */
const prisma = require('../database/client');

const getHealthPayload = async (serviceName) => {
  let dbLatencyMs = null;
  let dbStatus = 'DOWN';

  try {
    const start = Date.now();
    await prisma.$queryRaw`SELECT 1`;
    dbLatencyMs = Date.now() - start;
    dbStatus = 'UP';
  } catch (err) {
    dbStatus = 'DOWN';
  }

  const mem = process.memoryUsage();

  return {
    status: dbStatus === 'UP' ? 'OK' : 'DEGRADED',
    service: serviceName,
    timestamp: new Date(),
    uptimeSeconds: Math.round(process.uptime()),
    memory: {
      rssMB: Number((mem.rss / 1024 / 1024).toFixed(1)),
      heapUsedMB: Number((mem.heapUsed / 1024 / 1024).toFixed(1)),
    },
    database: {
      status: dbStatus,
      latencyMs: dbLatencyMs,
    },
  };
};

/**
 * The /health route of every backend.
 *   /health            always HTTP 200 (this is what Render's own health check uses — a short
 *                      database hiccup must not make Render restart the service); the JSON says
 *                      "status": "OK" or "DEGRADED".
 *   /health?strict=1   HTTP 503 when the database is down, for UPTIME MONITORS (UptimeRobot,
 *                      the GitHub uptime check …) that judge by the status code.
 * "slow" is true when the database answered, but slower than HEALTH_SLOW_MS (default 5000).
 */
const sendHealth = async (req, res, serviceName) => {
  const payload = await getHealthPayload(serviceName);
  const slowMs = Number(process.env.HEALTH_SLOW_MS) || 5000;
  payload.slow = payload.database.latencyMs != null && payload.database.latencyMs > slowMs;
  const strict = ['1', 'true'].includes(String(req.query?.strict));
  return res.status(strict && payload.status !== 'OK' ? 503 : 200).json(payload);
};

module.exports = { getHealthPayload, sendHealth };
