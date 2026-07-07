import { isIPv4, isIPv6 } from 'node:net';
import { Address4, Address6 } from 'ip-address';

/**
 * Robust IP Normalizer.
 * Detects if a dual-stack setup passes an IPv4-mapped IPv6 address (::ffff:x.x.x.x)
 * and unwraps it safely into standard dot-decimal notation to patch CVE-2026-30827.
 */
export function normalizeIp(ipString: string): string {
  if (!ipString) return 'unknown';
  const clean = ipString.trim();

  // 1. Instantly classify using core Node.js native networking APIs (No regex overhead)
  if (isIPv4(clean)) {
    return clean;
  }

  if (isIPv6(clean)) {
    try {
      const v6 = new Address6(clean);

      // Identify if the address maps an internal IPv4 within its brackets
      if (v6.is4()) {
        // Safely pull the embedded v4 segments without dangerous substring parsing
        const parsedV4 = v6.to4().correctForm();
        return parsedV4;
      }
      return v6.correctForm(); // Return compressed canonical format
    } catch {
      return clean;
    }
  }

  return 'unknown';
}

/**
 * Standardized IP key builder replicating express-rate-limit's strategy.
 * Keeps IPv4 intact, while compressing IPv6 addresses down into subnet CIDR keys.
 */
export function ipKeyGenerator(ipString: string, limitIPv6Subnet = false, maskBits = 56): string {
  const normalized = normalizeIp(ipString);
  if (normalized === 'unknown') return 'unknown';

  // If the address is an IPv6 block, apply bitwise masking math to group subnets
  if (isIPv6(normalized)) {
    if (!limitIPv6Subnet) return normalized;
    try {
      const v6 = new Address6(`${normalized}/${maskBits}`);
      // Generate a new Address6 instance bounded by the subnet mask size constraints
      const masked = v6.startAddress()
      return `${masked.correctForm()}/${maskBits}`; // e.g. "2001:db8::/56"
    } catch {
      return normalized;
    }
  }

  // IPv4 returns as its standard pure representation string
  return normalized;
}