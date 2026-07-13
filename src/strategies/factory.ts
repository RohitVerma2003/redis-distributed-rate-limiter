import { SLIDING_LOG_LUA } from './slidingLog';
import { SLIDING_COUNTER_LUA } from './slidingCounter';
import { TOKEN_BUCKET_LUA } from './tokenBucket';
import { RateLimitAlgorithm } from '../types';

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
const STRATEGY_SCRIPTS: Record<RateLimitAlgorithm, string> = {
  SLIDING_LOG: SLIDING_LOG_LUA,
  SLIDING_COUNTER: SLIDING_COUNTER_LUA,
  TOKEN_BUCKET: TOKEN_BUCKET_LUA,
};

export function getStrategyScript(algorithm: RateLimitAlgorithm): string {
  const script = STRATEGY_SCRIPTS[algorithm];
  if (!script) {
    throw new Error(
      `[redis-distributed-rate-limiter] Unknown algorithm "${algorithm}". ` +
        `Expected one of: ${Object.keys(STRATEGY_SCRIPTS).join(', ')}.`
    );
  }
  return script;
}