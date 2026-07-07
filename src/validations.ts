/**
 * Custom architectural exception class for rate limiter alignment errors.
 */
export class RateLimiterValidationError extends Error {
    code: string;
    constructor(code: string, message: string) {
        super(message);
        this.name = 'RateLimiterValidationError';
        this.code = code;
        Object.setPrototypeOf(this, new.target.prototype);
    }
}

/**
 * Defensive Environment Validations mimicking express-rate-limit's safety check layer.
 */
export const validations = {
    /**
     * Identifies if a reverse proxy is forwarding traffic via X-Forwarded-For,
     * but the developer failed to define a trust list parameter block.
     */
    xForwardedForHeader(req: any, trustedProxies?: string[]) {
        if (req.headers['x-forwarded-for'] && (!trustedProxies || trustedProxies.length === 0)) {
            console.warn(
                `[redis-distributed-rate-limiter] WARN (ERR_RDRL_UNSET_TRUST_PROXIES): ` +
                `The 'X-Forwarded-For' header is active but 'trustedProxies' config configuration is empty. ` +
                `The rate limiter will fall back to physical TCP connection sockets, making it vulnerable to spoofing or mis-tracking.`
            );
        }
    },

    /**
     * Flags whether a modern RFC 7239 standard header is hitting the system but being ignored.
     */
    forwardedHeader(req: any) {
        if (req.headers['forwarded']) {
            console.warn(
                `[redis-distributed-rate-limiter] INFO (ERR_RDRL_FORWARDED_HEADER_IGNORED): ` +
                `The standardized 'Forwarded' header is detected but currently unhandled. ` +
                `If your proxy infrastructure uses this header, provide a custom 'keyGenerator' callback.`
            );
        }
    }
};