/**
 * Robust IP Normalizer.
 * Detects if a dual-stack setup passes an IPv4-mapped IPv6 address (::ffff:x.x.x.x)
 * and unwraps it safely into standard dot-decimal notation to patch CVE-2026-30827.
 */
export declare function normalizeIp(ipString: string): string;
/**
 * Securely extracts the client IP address by checking trusted proxy boundaries from right to left.
 */
export declare function getClientIpSecurely(req: any, trustedProxies?: string[]): string;
/**
 * Standardized IP key builder replicating express-rate-limit's strategy.
 * Keeps IPv4 intact, while compressing IPv6 addresses down into subnet CIDR keys.
 */
export declare function ipKeyGenerator(ipString: string, limitIPv6Subnet?: boolean, maskBits?: number): string;
//# sourceMappingURL=ip.d.ts.map