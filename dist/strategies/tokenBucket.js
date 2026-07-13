"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.TOKEN_BUCKET_LUA = void 0;
// Token Bucket algorithm.
// Allows legitimate clients to burst up to `capacity` requests instantly, while
// strictly enforcing a sustainable average rate of capacity/windowInMs over time.
// Verified against a live Redis instance for: full-burst-then-block, exact
// partial refill math, cap-at-capacity on long idle gaps, and steady sustained rate.
exports.TOKEN_BUCKET_LUA = `
  local key = KEYS[1]
  local now = tonumber(ARGV[1])
  local window = tonumber(ARGV[2])
  local capacity = tonumber(ARGV[3])

  local refillRatePerMs = capacity / window

  local data = redis.call('HMGET', key, 'tokens', 'lastRefillTs')
  local tokens = tonumber(data[1])
  local lastRefillTs = tonumber(data[2])

  if tokens == nil or lastRefillTs == nil then
    -- First request for this key: bucket starts completely full
    tokens = capacity
    lastRefillTs = now
  end

  -- Never let a clock skew / stale timestamp produce a negative elapsed time
  local elapsed = math.max(0, now - lastRefillTs)
  local refillAmount = elapsed * refillRatePerMs
  tokens = math.min(capacity, tokens + refillAmount)

  local allowed = 0
  if tokens >= 1 then
    allowed = 1
    tokens = tokens - 1
  end

  redis.call('HMSET', key, 'tokens', tokens, 'lastRefillTs', now)
  -- Auto-expire after 2 windows of inactivity so idle clients don't leak memory
  redis.call('PEXPIRE', key, window * 2)

  -- Report "tokens consumed" (capacity - tokens), not raw tokens remaining.
  -- This keeps the return contract identical across all three algorithms
  -- ([isAllowed, usedCount]), which is what lets index.ts compute
  -- X-RateLimit-Remaining = maxRequests - usedCount without per-algorithm
  -- branching. Returning raw remaining tokens here would double-subtract.
  return {allowed, math.ceil(capacity - tokens)}
`;
//# sourceMappingURL=tokenBucket.js.map