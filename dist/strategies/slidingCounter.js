"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SLIDING_COUNTER_LUA = void 0;
// Sliding Window Counter algorithm.
// O(1) memory per client (just 3 small hash fields), regardless of traffic volume.
// Trades exact precision for a weighted estimate across the window boundary.
// Verified against a live Redis instance for: within-window counting, exact
// boundary-weighting math at 0%/50% elapsed, idle-client full reset, and TTL cleanup.
exports.SLIDING_COUNTER_LUA = `
  local key = KEYS[1]
  local now = tonumber(ARGV[1])
  local window = tonumber(ARGV[2])
  local limit = tonumber(ARGV[3])

  local currWindowId = math.floor(now / window)

  local data = redis.call('HMGET', key, 'windowId', 'curr', 'prev')
  local storedWindowId = tonumber(data[1])
  local curr = tonumber(data[2]) or 0
  local prev = tonumber(data[3]) or 0

  if storedWindowId == nil then
    -- First request ever seen for this key
    curr = 0
    prev = 0
  elseif storedWindowId == currWindowId then
    -- Still inside the same window bucket; curr/prev already correct
  elseif storedWindowId == currWindowId - 1 then
    -- Exactly one window has elapsed: last window's "curr" becomes "prev"
    prev = curr
    curr = 0
  else
    -- More than one window has elapsed (client went idle) -> both stale
    curr = 0
    prev = 0
  end

  -- Weight the previous window's count by how much of it "bleeds" into now
  local elapsedInWindow = now % window
  local weightedPrev = prev * (1 - (elapsedInWindow / window))
  local estimated = weightedPrev + curr

  local allowed = 0
  local newCurr = curr
  if estimated < limit then
    allowed = 1
    newCurr = curr + 1
  end

  redis.call('HMSET', key, 'windowId', currWindowId, 'curr', newCurr, 'prev', prev)
  -- Auto-expire after 2 windows of inactivity so idle clients don't leak memory
  redis.call('PEXPIRE', key, window * 2)

  local finalEstimate = weightedPrev + newCurr
  return {allowed, math.floor(finalEstimate)}
`;
//# sourceMappingURL=slidingCounter.js.map