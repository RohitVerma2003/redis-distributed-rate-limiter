import express from 'express';
import request from 'supertest';
import { distributedRateLimiter } from '../src/index';

describe('Distributed Rate Limiter - Phase 1 Integration Tests', () => {
  let mockRedisStore: Record<string, string[]>;
  let mockRedisClient: any;

  beforeEach(() => {
    mockRedisStore = {};
    mockRedisClient = {
      eval: jest.fn().mockImplementation(async (script, { keys, arguments: args }) => {
        const key = keys[0];
        const [nowStr, windowInMsStr, maxRequestsStr] = args;
        const now = parseInt(nowStr);
        const windowInMs = parseInt(windowInMsStr);

        if (!mockRedisStore[key]) mockRedisStore[key] = [];

        // Prune stale logs
        mockRedisStore[key] = mockRedisStore[key].filter(
          (ts) => now - parseInt(ts) < windowInMs
        );

        mockRedisStore[key].push(nowStr);

        const maxRequests = parseInt(maxRequestsStr);
        if (mockRedisStore[key].length > maxRequests) {
          return [0, mockRedisStore[key].length]; // Blocked
        }
        return [1, mockRedisStore[key].length]; // Allowed
      }),
    };
  });

  /**
   * TEST CASE 1: Standard Rate Limiting
   */
  it('should allow requests below threshold and block when exceeded', async () => {
    const app = express();
    app.use(
      distributedRateLimiter({
        redisClient: mockRedisClient,
        windowInMs: 60000,
        maxRequests: 2,
      })
    );
    app.get('/test', (req, res) => res.status(200).send('Success'));

    await request(app).get('/test').expect(200);
    await request(app).get('/test').expect(200);
    await request(app).get('/test').expect(429);
  });

  /**
   * TEST CASE 2: Dual-Stack Normalization
   */
  it('should unwrap IPv4-mapped IPv6 addresses correctly', async () => {
    const app = express();
    // CRITICAL: Force Express to acknowledge proxy headers in the mock engine
    app.set('trust proxy', true);
    app.use(
      distributedRateLimiter({
        redisClient: mockRedisClient,
        windowInMs: 60000,
        maxRequests: 2,
        trustedProxies: ['127.0.0.1', '::ffff:127.0.0.1', '::1'] // Trust the Supertest loopback runner
      })
    );
    app.get('/test', (req, res) => res.status(200).send('Success'));

    await request(app)
      .get('/test')
      .set('X-Forwarded-For', '::ffff:192.168.1.50')
      .expect(200);

    expect(mockRedisStore['ratelimit:192.168.1.50']).toBeDefined();
  });

  /**
     * TEST CASE 3: IPv6 Subnet Masking
     */
  it('should group rotational IPv6 addresses into a single subnet block key', async () => {
    const app = express();
    app.set('trust proxy', true);
    app.use(
      distributedRateLimiter({
        redisClient: mockRedisClient,
        windowInMs: 60000,
        maxRequests: 1, // Only 1 request allowed per subnet window!
        limitIPv6Subnet: true,
        ipv6Subnet: 56,
        // Trust our local runner socket and an explicit upstream proxy string
        trustedProxies: ['127.0.0.1', '::ffff:127.0.0.1', '::1', '10.0.0.1'],
      })
    );
    app.get('/test', (req, res) => res.status(200).send('Success'));

    // Request 1: Allowed (Establishes the key in Redis)
    await request(app)
      .get('/test')
      .set('X-Forwarded-For', '2001:db8:abcd:0012::1, 10.0.0.1')
      .expect(200);

    // Request 2: Different IP inside the SAME /56 block -> Must be blocked (429)
    await request(app)
      .get('/test')
      .set('X-Forwarded-For', '2001:db8:abcd:0099::2, 10.0.0.1')
      .expect(429);

    // Ensure a subnet tracking key was generated inside our mock memory store
    const generatedKeys = Object.keys(mockRedisStore);
    const hasSubnetKey = generatedKeys.some(key => key.includes('/56') && key.includes('2001:db8:abcd'));

    expect(hasSubnetKey).toBe(true);
  });

  /**
   * TEST CASE 4: Proxy Spoofing Check
   */
  it('should reject fake spoofed proxy headers and fall back to the secure client origin', async () => {
    const app = express();
    app.set('trust proxy', true);
    app.use(
      distributedRateLimiter({
        redisClient: mockRedisClient,
        windowInMs: 60000,
        maxRequests: 1,
        // Explicitly trust our loopback interface and our verified load balancer IP
        trustedProxies: ['127.0.0.1', '::ffff:127.0.0.1', '::1', '10.0.0.1'],
      })
    );
    app.get('/test', (req, res) => res.status(200).send('Success'));

    await request(app)
      .get('/test')
      .set('X-Forwarded-For', '8.8.8.8, 203.0.113.195, 10.0.0.1')
      .expect(200);

    expect(mockRedisStore['ratelimit:203.0.113.195']).toBeDefined();
    expect(mockRedisStore['ratelimit:8.8.8.8']).toBeUndefined();
  });

  /**
   * TEST CASE 5: Fail-Open Resilience
   */
  it('should fail open and allow traffic through if Redis throws an error', async () => {
    const app = express();
    const brokenRedisClient = {
      eval: jest.fn().mockRejectedValue(new Error('ECONNREFUSED: Redis cluster unreachable')),
    };
    app.use(
      distributedRateLimiter({
        redisClient: brokenRedisClient,
        windowInMs: 60000,
        maxRequests: 1,
      })
    );
    app.get('/test', (req, res) => res.status(200).send('Success'));

    // Even though maxRequests=1, both requests must pass since Redis is down
    await request(app).get('/test').expect(200);
    await request(app).get('/test').expect(200);
  });

  /**
   * TEST CASE 6: Missing trustedProxies Configuration (Default Safety)
   */
  it('should ignore X-Forwarded-For and fall back to socket IP when trustedProxies is not configured', async () => {
    const app = express();
    app.set('trust proxy', true);
    app.use(
      distributedRateLimiter({
        redisClient: mockRedisClient,
        windowInMs: 60000,
        maxRequests: 1,
        // trustedProxies intentionally omitted - simulates a misconfigured deployment
      })
    );
    app.get('/test', (req, res) => res.status(200).send('Success'));

    // Attacker tries to spoof identity via XFF; must be ignored entirely
    await request(app)
      .get('/test')
      .set('X-Forwarded-For', '1.2.3.4')
      .expect(200);

    expect(mockRedisStore['ratelimit:1.2.3.4']).toBeUndefined();

    // Second request under the same spoofed header should still hit the SAME
    // (socket-derived) bucket and get blocked, proving XFF had zero effect
    await request(app)
      .get('/test')
      .set('X-Forwarded-For', '9.9.9.9')
      .expect(429);
  });

  /**
   * TEST CASE 7: Custom keyGenerator Override
   */
  it('should use a custom keyGenerator when provided, overriding IP-based limiting', async () => {
    const app = express();
    app.use(
      distributedRateLimiter({
        redisClient: mockRedisClient,
        windowInMs: 60000,
        maxRequests: 1,
        keyGenerator: (req: any) => `apikey:${req.headers['x-api-key']}`,
      })
    );
    app.get('/test', (req, res) => res.status(200).send('Success'));

    await request(app).get('/test').set('X-Api-Key', 'abc').expect(200);
    await request(app).get('/test').set('X-Api-Key', 'abc').expect(429);

    // A different API key must have its own independent bucket
    await request(app).get('/test').set('X-Api-Key', 'xyz').expect(200);

    expect(mockRedisStore['apikey:abc']).toBeDefined();
    expect(mockRedisStore['apikey:xyz']).toBeDefined();
  });

  /**
   * TEST CASE 8: IPv6 Subnet Masking Disabled By Default
   */
  it('should treat distinct IPv6 addresses as independent clients when limitIPv6Subnet is not enabled', async () => {
    const app = express();
    app.set('trust proxy', true);
    app.use(
      distributedRateLimiter({
        redisClient: mockRedisClient,
        windowInMs: 60000,
        maxRequests: 1,
        // limitIPv6Subnet defaults to false
        trustedProxies: ['127.0.0.1', '::ffff:127.0.0.1', '::1', '10.0.0.1'],
      })
    );
    app.get('/test', (req, res) => res.status(200).send('Success'));

    await request(app)
      .get('/test')
      .set('X-Forwarded-For', '2001:db8:abcd:0012::1, 10.0.0.1')
      .expect(200);

    // Different host within the SAME /56 -> must be independent and allowed
    // since subnet grouping is off by default
    await request(app)
      .get('/test')
      .set('X-Forwarded-For', '2001:db8:abcd:0099::2, 10.0.0.1')
      .expect(200);
  });

  /**
   * TEST CASE 9: CIDR-Range Trusted Proxies
   */
  it('should trust proxies defined via CIDR ranges, not just literal IP matches', async () => {
    const app = express();
    app.set('trust proxy', true);
    app.use(
      distributedRateLimiter({
        redisClient: mockRedisClient,
        windowInMs: 60000,
        maxRequests: 1,
        trustedProxies: ['127.0.0.1', '::ffff:127.0.0.1', '::1', '10.0.0.0/8'],
      })
    );
    app.get('/test', (req, res) => res.status(200).send('Success'));

    // 10.5.5.5 falls inside 10.0.0.0/8 and should be trusted as a proxy hop
    await request(app)
      .get('/test')
      .set('X-Forwarded-For', '203.0.113.10, 10.5.5.5')
      .expect(200);

    expect(mockRedisStore['ratelimit:203.0.113.10']).toBeDefined();
  });

  /**
   * TEST CASE 10: Multi-Hop Trusted Proxy Chain
   */
  it('should correctly walk through 3+ chained trusted proxies to find the true client IP', async () => {
    const app = express();
    app.set('trust proxy', true);
    app.use(
      distributedRateLimiter({
        redisClient: mockRedisClient,
        windowInMs: 60000,
        maxRequests: 5,
        trustedProxies: ['127.0.0.1', '::ffff:127.0.0.1', '::1', '10.0.0.1', '10.0.0.2', '10.0.0.3'],
      })
    );
    app.get('/test', (req, res) => res.status(200).send('Success'));

    await request(app)
      .get('/test')
      .set('X-Forwarded-For', '198.51.100.7, 10.0.0.1, 10.0.0.2, 10.0.0.3')
      .expect(200);

    expect(mockRedisStore['ratelimit:198.51.100.7']).toBeDefined();
  });

  /**
   * TEST CASE 11: Garbage/Unparseable IP Input
   */
  it('should not crash and should fall back to an "unknown" bucket on unparseable IP input', async () => {
    const app = express();
    app.set('trust proxy', true);
    app.use(
      distributedRateLimiter({
        redisClient: mockRedisClient,
        windowInMs: 60000,
        maxRequests: 5,
        trustedProxies: ['127.0.0.1', '::ffff:127.0.0.1', '::1'],
      })
    );
    app.get('/test', (req, res) => res.status(200).send('Success'));

    await request(app)
      .get('/test')
      .set('X-Forwarded-For', 'not-a-real-ip')
      .expect(200);

    expect(mockRedisStore['ratelimit:unknown']).toBeDefined();
  });

  /**
   * TEST CASE 12: Response Header Contract
   */
  it('should set accurate X-RateLimit-* headers on the response', async () => {
    const app = express();
    app.use(
      distributedRateLimiter({
        redisClient: mockRedisClient,
        windowInMs: 60000,
        maxRequests: 5,
      })
    );
    app.get('/test', (req, res) => res.status(200).send('Success'));

    const res = await request(app).get('/test').expect(200);

    expect(res.headers['x-ratelimit-limit']).toBe('5');
    expect(res.headers['x-ratelimit-remaining']).toBe('4');
    expect(res.headers['x-ratelimit-reset']).toBeDefined();
    expect(new Date(res.headers['x-ratelimit-reset']).toString()).not.toBe('Invalid Date');
  });
});