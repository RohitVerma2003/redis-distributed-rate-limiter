"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getStrategyScript = getStrategyScript;
const slidingLog_1 = require("./slidingLog");
const slidingCounter_1 = require("./slidingCounter");
const tokenBucket_1 = require("./tokenBucket");
/**
 * All three algorithms share the exact same Lua calling convention:
 *   KEYS[1]  = the tracking key
 *   ARGV[1]  = now (ms)
 *   ARGV[2]  = windowInMs
 *   ARGV[3]  = maxRequests
 * and all three return the same shape: { isAllowed (0|1), count }
 *
 * This uniform contract is what lets the middleware stay algorithm-agnostic -
 * swapping strategies never touches the request-handling code in index.ts.
 */
const STRATEGY_SCRIPTS = {
    SLIDING_LOG: slidingLog_1.SLIDING_LOG_LUA,
    SLIDING_COUNTER: slidingCounter_1.SLIDING_COUNTER_LUA,
    TOKEN_BUCKET: tokenBucket_1.TOKEN_BUCKET_LUA,
};
function getStrategyScript(algorithm) {
    const script = STRATEGY_SCRIPTS[algorithm];
    if (!script) {
        throw new Error(`[redis-distributed-rate-limiter] Unknown algorithm "${algorithm}". ` +
            `Expected one of: ${Object.keys(STRATEGY_SCRIPTS).join(', ')}.`);
    }
    return script;
}
//# sourceMappingURL=factory.js.map