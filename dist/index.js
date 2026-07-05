"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.distributedRateLimiter = distributedRateLimiter;
const luaScript_1 = require("./luaScript");
function distributedRateLimiter(config) {
    const { redisClient, windowInMs, maxRequests, onLog } = config;
    // Default key generator uses the client's IP address
    const defaultKeyGen = (req) => `ratelimit:${req.ip || req.socket.remoteAddress}`;
    const getKey = config.keyGenerator || defaultKeyGen;
    return async (req, res, next) => {
        // cast to any to avoid strict Request type incompatibilities across express versions
        const key = getKey(req);
        const now = Date.now();
        try {
            // Execute the atomic Lua script in Redis
            // eval(script, numKeys, keys, args)
            const result = await redisClient.eval(luaScript_1.SLIDING_WINDOW_LUA, {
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
                        ip: req.ip || 'unknown',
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
                        ip: req.ip || 'unknown',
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