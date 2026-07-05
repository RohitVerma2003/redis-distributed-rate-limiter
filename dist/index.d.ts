import { Request, Response, NextFunction } from 'express';
import { LimiterConfig } from './types';
export declare function distributedRateLimiter(config: LimiterConfig): (req: Request, res: Response, next: NextFunction) => Promise<void>;
export type { LimiterConfig, TelemetryLog } from './types';
//# sourceMappingURL=index.d.ts.map