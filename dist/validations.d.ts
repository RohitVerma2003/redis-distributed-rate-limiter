/**
 * Custom architectural exception class for rate limiter alignment errors.
 */
export declare class RateLimiterValidationError extends Error {
    code: string;
    constructor(code: string, message: string);
}
/**
 * Defensive Environment Validations mimicking express-rate-limit's safety check layer.
 */
export declare const validations: {
    /**
     * Identifies if a reverse proxy is forwarding traffic via X-Forwarded-For,
     * but the developer failed to define a trust list parameter block.
     */
    xForwardedForHeader(req: any, trustedProxies?: string[]): void;
    /**
     * Flags whether a modern RFC 7239 standard header is hitting the system but being ignored.
     */
    forwardedHeader(req: any): void;
};
//# sourceMappingURL=validations.d.ts.map