export type RateLimitAlgorithm = 'SLIDING_LOG' | 'SLIDING_COUNTER' | 'TOKEN_BUCKET';
export interface TelemetryLog {
    ip: string;
    path: string;
    method: string;
    status: 'ALLOWED' | 'BLOCKED';
    timestamp: number;
    currentCount: number;
}
export interface LimiterConfig {
    redisClient: any;
    windowInMs: number;
    maxRequests: number;
    algorithm?: RateLimitAlgorithm;
    limitIPv6Subnet?: boolean;
    ipv6Subnet?: number;
    trustedProxies?: string[];
    keyGenerator?: (req: Request) => string;
    onLog?: (log: TelemetryLog) => void;
}
//# sourceMappingURL=types.d.ts.map