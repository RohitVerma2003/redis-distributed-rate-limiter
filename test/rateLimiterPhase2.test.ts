import express from 'express';
import request from 'supertest';
import { createClient } from 'redis';
import { distributedRateLimiter } from '../src/index';

/**
 * Phase 2 tests run against a REAL local Redis instance rather than a JS mock.
 * The counting algorithms (weighted boundary math, token refill math) are
 * subtle enough that a hand-rolled mock risks silently re-implementing the
 * same bug the production code has, producing a false-positive test. Running
 * the actual Lua scripts through actual Redis eliminates that risk.
 *
 * "now" is controlled via a Date.now() spy (not Jest fake timers), since fake
 * timers can interfere with the real TCP sockets Supertest/Redis use.
 */
describe('Distributed Rate Limiter - Phase 2 Algorithm Tests', () => {
  let redisClient: ReturnType<typeof createClient>;
  let dateSpy: jest.SpyInstance;

  beforeAll(async () => {
    redisClient = createClient({ url: 'redis://localhost:6379' });
    await redisClient.connect();
  });

  afterAll(async () => {
    await redisClient.quit();
  });

  beforeEach(async () => {
    await redisClient.flushAll();
  });

  afterEach(() => {
    if (dateSpy) dateSpy.mockRestore();
  });

  function setNow(ms: number) {
    dateSpy = jest.spyOn(Date, 'now').mockReturnValue(ms);
  }

  // ---------------------------------------------------------------------
  // Backward compatibility: default algorithm
  // ---------------------------------------------------------------------
  describe('Default algorithm (backward compatibility)', () => {
    it('should default to SLIDING_LOG when algorithm is not specified', async () => {
      const app = express();
      app.use(
        distributedRateLimiter({
          redisClient,
          windowInMs: 60000,
          maxRequests: 2,
          // algorithm intentionally omitted
        })
      );
      app.get('/test', (req, res) => res.status(200).send('Success'));

      setNow(1000);
      await request(app).get('/test').expect(200);
      await request(app).get('/test').expect(200);
      await request(app).get('/test').expect(429);
    });
  });

  // ---------------------------------------------------------------------
  // SLIDING_COUNTER
  // ---------------------------------------------------------------------
  describe('SLIDING_COUNTER algorithm', () => {
    const buildApp = (maxRequests: number, windowInMs: number) => {
      const app = express();
      app.use(
        distributedRateLimiter({
          redisClient,
          windowInMs,
          maxRequests,
          algorithm: 'SLIDING_COUNTER',
        })
      );
      app.get('/test', (req, res) => res.status(200).send('Success'));
      return app;
    };

    it('should allow requests under the limit and block once exceeded within a single window', async () => {
      const app = buildApp(5, 60000);
      setNow(1000);

      for (let i = 0; i < 5; i++) {
        await request(app).get('/test').expect(200);
      }
      await request(app).get('/test').expect(429);
    });

    it('should apply weighted carry-over from the previous window at the boundary', async () => {
      const app = buildApp(10, 60000);

      // Fill the previous window (id 0) with 8 requests at now=1000
      setNow(1000);
      for (let i = 0; i < 8; i++) {
        await request(app).get('/test').expect(200);
      }

      // Jump to windowId=1 at 50% elapsed (now=90000): weighted_prev = 8*0.5=4,
      // +1 new request = 5, well under limit(10) -> allowed
      setNow(90000);
      const res = await request(app).get('/test').expect(200);
      expect(res.headers['x-ratelimit-remaining']).toBe(String(10 - 5));
    });

    it('should block once the weighted estimate crosses the limit mid-window', async () => {
      const app = buildApp(5, 60000);

      // Fill previous window with 5 (at the cap) requests
      setNow(1000);
      for (let i = 0; i < 5; i++) {
        await request(app).get('/test').expect(200);
      }

      // Jump to windowId=1 at 0% elapsed: full weight of prev(5) carries over
      // -> estimate is already 5, which is NOT < limit(5) -> blocked
      setNow(60000);
      await request(app).get('/test').expect(429);
    });

    it('should fully reset the count after a client goes idle for more than one window', async () => {
      const app = buildApp(2, 60000);

      setNow(1000);
      await request(app).get('/test').expect(200);
      await request(app).get('/test').expect(200);
      await request(app).get('/test').expect(429); // hits the limit

      // Jump forward 5 full windows of inactivity
      setNow(1000 + 60000 * 5);
      await request(app).get('/test').expect(200); // fresh start, allowed again
    });
  });

  // ---------------------------------------------------------------------
  // TOKEN_BUCKET
  // ---------------------------------------------------------------------
  describe('TOKEN_BUCKET algorithm', () => {
    const buildApp = (capacity: number, windowInMs: number) => {
      const app = express();
      app.use(
        distributedRateLimiter({
          redisClient,
          windowInMs,
          maxRequests: capacity,
          algorithm: 'TOKEN_BUCKET',
        })
      );
      app.get('/test', (req, res) => res.status(200).send('Success'));
      return app;
    };

    it('should allow an instant burst up to capacity, then block', async () => {
      // capacity=10, window=10000ms -> refill rate = 1 token/sec
      const app = buildApp(10, 10000);
      setNow(0);

      for (let i = 0; i < 10; i++) {
        await request(app).get('/test').expect(200);
      }
      await request(app).get('/test').expect(429);
    });

    it('should allow a new request after enough time has passed to refill a token', async () => {
      const app = buildApp(10, 10000); // 1 token/sec
      setNow(0);

      // Drain the bucket completely
      for (let i = 0; i < 10; i++) {
        await request(app).get('/test').expect(200);
      }
      await request(app).get('/test').expect(429);

      // 5 seconds later: 5 tokens should have refilled
      setNow(5000);
      const res = await request(app).get('/test').expect(200);
      // consumed 1 of the 5 refilled tokens -> 4 remaining
      expect(res.headers['x-ratelimit-remaining']).toBe('4');
    });

    it('should never refill past capacity even after a very long idle gap', async () => {
      const app = buildApp(10, 10000);
      setNow(0);

      await request(app).get('/test').expect(200); // 9 tokens left

      // Jump forward an enormous amount of time
      setNow(10_000_000);
      const res = await request(app).get('/test').expect(200);
      // tokens capped at 10, minus the 1 just consumed = 9, not some huge number
      expect(res.headers['x-ratelimit-remaining']).toBe('9');
    });

    it('should sustain a steady rate matching the refill rate indefinitely', async () => {
      const app = buildApp(10, 10000); // 1 token/sec refill
      setNow(0);
      await request(app).get('/test').expect(200); // tokens: 9

      // One request per second, matching the refill rate exactly, should
      // never be blocked and should hold steady around 9 tokens remaining
      for (let t = 1000; t <= 5000; t += 1000) {
        setNow(t);
        const res = await request(app).get('/test').expect(200);
        expect(res.headers['x-ratelimit-remaining']).toBe('9');
      }
    });
  });

  // ---------------------------------------------------------------------
  // Factory validation
  // ---------------------------------------------------------------------
  describe('Strategy factory validation', () => {
    it('should throw a clear error for an unknown algorithm value', () => {
      expect(() =>
        distributedRateLimiter({
          redisClient,
          windowInMs: 60000,
          maxRequests: 5,
          // @ts-expect-error - intentionally invalid for this test
          algorithm: 'NOT_A_REAL_ALGORITHM',
        })
      ).toThrow(/Unknown algorithm/);
    });
  });
});
