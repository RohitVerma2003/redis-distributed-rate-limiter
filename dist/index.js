"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.distributedRateLimiter = distributedRateLimiter;
const ip_1 = require("./ip");
const factory_1 = require("./strategies/factory");
function distributedRateLimiter(config) {
    const { redisClient, windowInMs, maxRequests, onLog, trustedProxies } = config;
    // Disable subnet masking by default, but fallback to a standard /56 boundary if toggled on
    const limitIPv6Subnet = config.limitIPv6Subnet ?? false;
    const ipv6Subnet = config.ipv6Subnet ?? 56;
    // Default to the Phase 1 algorithm so existing installs behave identically
    // if they upgrade without setting the new `algorithm` field.
    const algorithm = config.algorithm ?? 'SLIDING_LOG';
    const script = (0, factory_1.getStrategyScript)(algorithm);
    const defaultKeyGen = (req) => {
        // 1. Securely extract the true origin client IP by parsing proxies right-to-left
        const rawIp = (0, ip_1.getClientIpSecurely)(req, trustedProxies);
        // 2. Generate the tracking key wrapper (handling potential v6 subnets)
        const trackingIp = (0, ip_1.ipKeyGenerator)(rawIp, limitIPv6Subnet, ipv6Subnet);
        return `ratelimit:${trackingIp}`;
    };
    const getKey = config.keyGenerator || defaultKeyGen;
    return async (req, res, next) => {
        // cast to any to avoid strict Request type incompatibilities across express versions
        const key = getKey(req);
        const now = Date.now();
        // Extract the secure, un-spoofable client IP for downstream telemetry audit records
        const clientIp = (0, ip_1.getClientIpSecurely)(req, trustedProxies);
        try {
            // Execute the atomic Lua script in Redis
            // eval(script, numKeys, keys, args)
            const result = await redisClient.eval(script, {
                keys: [key],
                arguments: [now.toString(), windowInMs.toString(), maxRequests.toString()]
            });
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
            }
            else {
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
        }
        catch (error) {
            // Fail-open strategy: If Redis fails, log the error and allow the traffic to pass
            // so your security tool doesn't accidentally cause a total app outage.
            console.error('Rate Limiter Internal Error:', error);
            return next();
        }
    };
}
//# sourceMappingURL=index.js.map