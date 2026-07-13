"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SLIDING_LOG_LUA = void 0;
// Sliding Window Log algorithm.
// Precise (no approximation), but memory scales O(N) with request volume since
// every timestamp is stored individually in a Redis Sorted Set.
exports.SLIDING_LOG_LUA = `
  local key = KEYS[1]
  local now = tonumber(ARGV[1])
  local window = tonumber(ARGV[2])
  local limit = tonumber(ARGV[3])

  local clearBefore = now - window

  -- 1. Remove timestamps older than the current sliding window boundary
  redis.call('ZREMRANGEBYSCORE', key, '-inf', clearBefore)

  -- 2. Count how many requests are left in the current window
  local currentRequests = redis.call('ZCARD', key)

  -- 3. If below the limit, allow the request and log the current timestamp
  if currentRequests < limit then
    -- Use a per-key sequence counter as a tiebreaker so concurrent requests
    -- landing in the same millisecond don't collide as the same ZSET member.
    -- ZADD dedupes by member; using \`now\` alone for both score and member
    -- would silently drop same-millisecond requests instead of counting them,
    -- undercounting real traffic under any meaningful concurrent load.
    local seqKey = key .. ':seq'
    local seq = redis.call('INCR', seqKey)
    redis.call('PEXPIRE', seqKey, window)
    local member = now .. '-' .. seq

    redis.call('ZADD', key, now, member)
    redis.call('PEXPIRE', key, window)
    return {1, currentRequests + 1} -- [Allowed = true, New Count]
  else
    return {0, currentRequests}     -- [Allowed = false, Current Count]
  end
`;
//# sourceMappingURL=slidingLog.js.map