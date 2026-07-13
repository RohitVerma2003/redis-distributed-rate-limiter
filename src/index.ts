import { Request, Response, NextFunction } from 'express';
import { LimiterConfig } from './types';
import { getClientIpSecurely, ipKeyGenerator } from './ip';
import { getStrategyScript } from './strategies/factory';

export function distributedRateLimiter(config: LimiterConfig) {
  const { redisClient, windowInMs, maxRequests, onLog, trustedProxies } = config;

  // Disable subnet masking by default, but fallback to a standard /56 boundary if toggled on
  const limitIPv6Subnet = config.limitIPv6Subnet ?? false;
  const ipv6Subnet = config.ipv6Subnet ?? 56;

  // Default to the Phase 1 algorithm so existing installs behave identically
  // if they upgrade without setting the new `algorithm` field.
  const algorithm = config.algorithm ?? 'SLIDING_LOG';
  const script = getStrategyScript(algorithm);

  const defaultKeyGen = (req: Request) => {
    // 1. Securely extract the true origin client IP by parsing proxies right-to-left
    const rawIp = getClientIpSecurely(req, trustedProxies);
    // 2. Generate the tracking key wrapper (handling potential v6 subnets)
    const trackingIp = ipKeyGenerator(rawIp, limitIPv6Subnet, ipv6Subnet);
    return `ratelimit:${trackingIp}`;
  };
  const getKey = config.keyGenerator || defaultKeyGen;

  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    // cast to any to avoid strict Request type incompatibilities across express versions
    const key = getKey(req as any);
    const now = Date.now();

    // Extract the secure, un-spoofable client IP for downstream telemetry audit records
    const clientIp = getClientIpSecurely(req, trustedProxies);

    try {
      // Execute the atomic Lua script in Redis
      // eval(script, numKeys, keys, args)
      const result = await redisClient.eval(script, {
        keys: [key],
        arguments: [now.toString(), windowInMs.toString(), maxRequests.toString()]
      }) as [number, number];

      const [isAllowed, currentCount] = result;
      const remaining = Math.max(0, maxRequests - currentCount);

      // Set standard rate-limiting headers
      res.setHeader('X-RateLimit-Limit', maxRequests);
      res.setHeader('X-RateLimit-Remaining', remaining);
      res.setHeader('X-RateLimit-Reset', new Date(now + windowInMs).toISOString());

      if (isAllowed === 1) {
        // Trigger telemetry asynchronously without pausing the application cycle
        if (onLog) {
          process.nextTick(() => onLog({
            ip: clientIp,
            path: req.path,
            method: req.method,
            status: 'ALLOWED',
            timestamp: now,
            currentCount
          }));
        }
        return next();
      } else {
        // Block the request if the threshold is breached
        if (onLog) {
          process.nextTick(() => onLog({
            ip: clientIp,
            path: req.path,
            method: req.method,
            status: 'BLOCKED',
            timestamp: now,
            currentCount
          }));
        }

        res.status(429).json({
          status: 429,
          error: 'Too Many Requests',
          message: `Rate limit exceeded. Please try again in ${Math.ceil(windowInMs / 1000)} seconds.`
        });
        return;
      }
    } catch (error) {
      // Fail-open strategy: If Redis fails, log the error and allow the traffic to pass
      // so your security tool doesn't accidentally cause a total app outage.
      console.error('Rate Limiter Internal Error:', error);
      return next();
    }
  };
}

export type { LimiterConfig, TelemetryLog } from './types';