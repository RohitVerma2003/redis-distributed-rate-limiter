"use strict";
// This belongs to the version older than 2.0.0
Object.defineProperty(exports, "__esModule", { value: true });
exports.SLIDING_WINDOW_LUA = void 0;
// export const SLIDING_WINDOW_LUA = `
//   local key = KEYS[1]
//   local now = tonumber(ARGV[1])
//   local window = tonumber(ARGV[2])
//   local limit = tonumber(ARGV[3])
//   local clearBefore = now - window
//   -- 1. Remove timestamps older than the current sliding window boundary
//   redis.call('ZREMRANGEBYSCORE', key, '-inf', clearBefore)
//   -- 2. Count how many requests are left in the current window
//   local currentRequests = redis.call('ZCARD', key)
//   -- 3. If below the limit, allow the request and log the current timestamp
//   if currentRequests < limit then
//     redis.call('ZADD', key, now, now)
//     -- Set an expiry on the key so it cleans itself up if the user stops sending requests
//     redis.call('EXPIRE', key, math.ceil(window / 1000))
//     return {1, currentRequests + 1} -- [Allowed = true, New Count]
//   else
//     return {0, currentRequests}     -- [Allowed = false, Current Count]
//   end
// `;
var slidingLog_1 = require("./strategies/slidingLog");
Object.defineProperty(exports, "SLIDING_WINDOW_LUA", { enumerable: true, get: function () { return slidingLog_1.SLIDING_LOG_LUA; } });
//# sourceMappingURL=luaScript.js.map