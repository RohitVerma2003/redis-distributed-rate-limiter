// The three supported rate-limiting strategies. See src/strategies/ for each
// algorithm's Lua implementation and tradeoffs.
export type RateLimitAlgorithm = 'SLIDING_LOG' | 'SLIDING_COUNTER' | 'TOKEN_BUCKET';

// Define the shape of the data passed back to the developer for Kafka ingestion
export interface TelemetryLog {
  ip: string;
  path: string;
  method: string;
  status: 'ALLOWED' | 'BLOCKED';
  timestamp: number;
  currentCount: number;
}

export interface LimiterConfig {
  redisClient: any; // Accepts the developer's connected Redis instance
  windowInMs: number;
  maxRequests: number;
  algorithm?: RateLimitAlgorithm; // Selects the counting algorithm. Defaults to 'SLIDING_LOG'
  limitIPv6Subnet?: boolean; // Toggle option to mask IPv6 subnets
  ipv6Subnet?: number; // Mask size (express-rate-limit defaults to 56 bits)
  trustedProxies?: string[]; // Trusted upstream proxy IP/CIDR list
  keyGenerator?: (req: Request) => string; // Optional custom key targeting (e.g., by User ID instead of IP)
  onLog?: (log: TelemetryLog) => void;     // The asynchronous tracking hook
}