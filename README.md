# redis-distributed-rate-limiter

A high-performance, ultra-low-latency distributed rate-limiting middleware for Express.js applications. Built with atomic Redis Lua scripting to prevent race conditions across horizontally scaled infrastructure, featuring a decoupled asynchronous telemetry hook for real-time traffic observability.

[![TypeScript Supported](https://img.shields.io/badge/TypeScript-Ready-blue.svg)](https://www.typescriptlang.org/)

## 🏗️ Core Architecture

This library isolates the critical path of API request evaluation from the secondary collection of analytical telemetry data. By executing a Rolling Sliding Window algorithm atomically within a single Redis thread, the middleware maintains a sub-3ms latency overhead while providing rich hooks to stream analytics to downstream systems like Apache Kafka, RabbitMQ, or managed logging databases.

* **Distributed Synchronization:** State is centralized in Redis, allowing multiple stateless API gateway instances to scale out horizontally while maintaining shared rate-limit quotas.
* **Atomic Sliding Window:** Uses custom Lua scripting (`ZREMRANGEBYSCORE` + `ZADD` + `ZCARD`) to guarantee thread safety and prevent window-boundary traffic exploitation.
* **Non-Blocking Telemetry Pipelines:** Exposes a clean event-driven interface that offloads log recording out of the main request-response lifecycle loop using `process.nextTick()`.
* **Resilient Fail-Open Design:** Automatically logs internal exceptions and fails open, preventing cache cluster outages from crashing customer-facing API nodes.

---

## ⚙️ Installation

Install the package via the npm registry:

```bash
npm install redis-distributed-rate-limiter

```

### Peer Dependencies

Ensure you have the official Redis client installed and running in your root application environment:

```bash
npm install redis

```

---

## 🚀 Quick Start (TypeScript / JavaScript)

Initialize the middleware by passing your pre-configured Redis client wrapper and setting up your threshold definitions:

```typescript
import express from 'express';
import { createClient } from 'redis';
import { distributedRateLimiter, TelemetryLog } from 'redis-distributed-rate-limiter';

const app = express();

// 1. Initialize your centralized Redis client connection
const redisClient = createClient({ url: 'redis://localhost:6379' });
redisClient.connect().then(() => console.log('Redis connected successfully'));

// 2. Configure the Distributed Rate Limiter Middleware
const limiter = distributedRateLimiter({
  redisClient: redisClient,
  windowInMs: 60000,   // 1 Minute moving sliding window
  maxRequests: 10,     // Allow up to 10 requests per window
  
  // Custom non-blocking callback hook for async logging infrastructure
  onLog: (logData: TelemetryLog) => {
    // Example: Stream log payloads asynchronously to an Apache Kafka Producer,
    // a microservice logger, or push to an analytics queue.
    console.log(`[Telemetry Ingress] IP: ${logData.ip} | Status: ${logData.status} | Hits: ${logData.currentCount}`);
  }
});

// 3. Apply the middleware cluster globally or to explicit routes
app.use(limiter);

app.get('/api/v1/resource', (req, res) => {
  res.json({ success: true, message: "Welcome to the secure gateway." });
});

// Note: If running behind reverse proxies (AWS ALB, Nginx, Cloudflare, Vercel)
app.set('trust proxy', true);

app.listen(3000, () => console.log('API Gateway active on port 3000'));

```

---

## 🎛️ Configuration Reference

The `distributedRateLimiter` initialization constructor accepts the following structured parameters:

| Property | Type | Required | Description |
| --- | --- | --- | --- |
| `redisClient` | `any` | **Yes** | An open, active v4 instance connection to your Redis deployment server. |
| `windowInMs` | `number` | **Yes** | Moving time framework window tracked in milliseconds (e.g., `60000` for 1 minute). |
| `maxRequests` | `number` | **Yes** | Total allowed operations inside the specific time frame constraint bounds. |
| `trustedProxies` | `string[]` | `[]` | No | List of trusted proxy IPs or CIDR subnets (e.g., `['127.0.0.1', '10.0.0.0/8']`). Essential for blocking IP header spoofing behind Nginx, AWS, or Cloudflare. |
| `limitIPv6Subnet` | `boolean` | `false` | No | Toggles whether to mask native IPv6 range streams to prevent subnet address rotation exploits. |
| `ipv6Subnet` | `number` | `56` | No | Bitmask routing depth constraints used if `limitIPv6Subnet` is enabled (replicates `express-rate-limit` defaults). |
| `keyGenerator` | `(req) => string` | No | Overrides default key tracking logic. Allows tracking limits using authorization tokens, API keys, or User IDs instead of plain IP routing. |
| `onLog` | `(log: TelemetryLog) => void` | No | Callback hook firing asynchronously upon execution completion. Passes complete log payload packages. |

### 🔒 Securing behind Reverse Proxies (Nginx, Cloudflare, AWS ALB)

If your application sits behind a load balancer or proxy layer, provide your proxy IP blocks to the `trustedProxies` parameter array. This forces the middleware to safely evaluate the network traversal chain from right-to-left, preventing clients from spoofing their location via artificial `X-Forwarded-For` entries.

```javascript
import { distributedRateLimiter } from 'redis-distributed-rate-limiter';

const limiter = distributedRateLimiter({
  redisClient: myRedisInstance,
  windowInMs: 60000,
  maxRequests: 100,
  // Define your trusted infrastructure boundaries
  trustedProxies: ['127.0.0.1', '10.0.0.0/8'], 
  limitIPv6Subnet: true
});

---

## 📊 Telemetry Log Payload Schema

The `onLog` event emitter passes an immutable `TelemetryLog` object containing downstream performance values:

```typescript
interface TelemetryLog {
  ip: string;           // Remote user origin IP or mapped proxy client
  path: string;         // Visited API node endpoint URL string
  method: string;       // Executed HTTP request method verb (GET, POST, etc.)
  status: 'ALLOWED' | 'BLOCKED'; // Resolution status string output
  timestamp: number;    // POSIX timestamp tracking exact request ingress time
  currentCount: number; // Active tracking window hit state returned from Redis
}

```

---

## 🛡️ Response Headers

Successful operations return standard rate limit metadata embedded securely inside response headers:

```http
X-RateLimit-Limit: 10
X-RateLimit-Remaining: 9
X-RateLimit-Reset: 2026-07-05T11:04:48.201Z

```

When thresholds are broken, the middleware automatically rejects traffic with an explicit `429 Too Many Requests` status payload:

```json
{
  "status": 429,
  "error": "Too Many Requests",
  "message": "Rate limit exceeded. Please try again in 60 seconds."
}

```