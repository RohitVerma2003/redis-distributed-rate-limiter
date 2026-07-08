"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.normalizeIp = normalizeIp;
exports.getClientIpSecurely = getClientIpSecurely;
exports.ipKeyGenerator = ipKeyGenerator;
const node_net_1 = require("node:net");
const ip_address_1 = require("ip-address");
const validations_1 = require("./validations");
/**
 * Evaluates whether an IP address string falls inside a specified CIDR subnet block.
 */
function isIpInSubnet(ip, subnetCIDR) {
    try {
        if ((0, node_net_1.isIPv4)(ip) && subnetCIDR.includes('.')) {
            if (!subnetCIDR.includes('/'))
                return ip === subnetCIDR;
            return new ip_address_1.Address4(ip).isInSubnet(new ip_address_1.Address4(subnetCIDR));
        }
        if ((0, node_net_1.isIPv6)(ip) && subnetCIDR.includes(':')) {
            if (!subnetCIDR.includes('/'))
                return new ip_address_1.Address6(ip).correctForm() === new ip_address_1.Address6(subnetCIDR).correctForm();
            return new ip_address_1.Address6(ip).isInSubnet(new ip_address_1.Address6(subnetCIDR));
        }
    }
    catch {
        // Catch structural layout parsing anomalies
    }
    return false;
}
/**
 * Robust IP Normalizer.
 * Detects if a dual-stack setup passes an IPv4-mapped IPv6 address (::ffff:x.x.x.x)
 * and unwraps it safely into standard dot-decimal notation to patch CVE-2026-30827.
 */
function normalizeIp(ipString) {
    if (!ipString)
        return 'unknown';
    const clean = ipString.trim();
    // 1. Instantly classify using core Node.js native networking APIs (No regex overhead)
    if ((0, node_net_1.isIPv4)(clean)) {
        return clean;
    }
    if ((0, node_net_1.isIPv6)(clean)) {
        try {
            const v6 = new ip_address_1.Address6(clean);
            // Identify if the address maps an internal IPv4 within its brackets
            if (v6.is4()) {
                // Safely pull the embedded v4 segments without dangerous substring parsing
                const parsedV4 = v6.to4().correctForm();
                return parsedV4;
            }
            return v6.correctForm(); // Return compressed canonical format
        }
        catch {
            return clean;
        }
    }
    return 'unknown';
}
/**
 * Securely extracts the client IP address by checking trusted proxy boundaries from right to left.
 */
function getClientIpSecurely(req, trustedProxies) {
    // Execute environment assertions on incoming requests
    validations_1.validations.xForwardedForHeader(req, trustedProxies);
    validations_1.validations.forwardedHeader(req);
    const immediateSocketIp = normalizeIp(req.socket?.remoteAddress || '');
    const xForwardedFor = req.headers['x-forwarded-for'];
    if (!xForwardedFor || typeof xForwardedFor !== 'string' || !trustedProxies || trustedProxies.length === 0) {
        return immediateSocketIp;
    }
    // Parse proxy hops out securely
    const hops = xForwardedFor.split(',').map(ip => normalizeIp(ip.trim()));
    hops.push(immediateSocketIp);
    let trueClientIp = immediateSocketIp;
    for (let i = hops.length - 1; i >= 0; i--) {
        const currentHop = hops[i];
        const isHopTrusted = trustedProxies.some(proxyCIDR => isIpInSubnet(currentHop, proxyCIDR));
        if (isHopTrusted) {
            if (i > 0) {
                trueClientIp = hops[i - 1];
            }
        }
        else {
            trueClientIp = currentHop;
            break;
        }
    }
    return trueClientIp;
}
/**
 * Standardized IP key builder replicating express-rate-limit's strategy.
 * Keeps IPv4 intact, while compressing IPv6 addresses down into subnet CIDR keys.
 */
function ipKeyGenerator(ipString, limitIPv6Subnet = false, maskBits = 56) {
    const normalized = normalizeIp(ipString);
    if (normalized === 'unknown')
        return 'unknown';
    // If the address is an IPv6 block, apply bitwise masking math to group subnets
    if ((0, node_net_1.isIPv6)(normalized)) {
        if (!limitIPv6Subnet)
            return normalized;
        try {
            const v6 = new ip_address_1.Address6(`${normalized}/${maskBits}`);
            // Generate a new Address6 instance bounded by the subnet mask size constraints
            const masked = v6.startAddress();
            return `${masked.correctForm()}/${maskBits}`; // e.g. "2001:db8::/56"
        }
        catch {
            return normalized;
        }
    }
    // IPv4 returns as its standard pure representation string
    return normalized;
}
//# sourceMappingURL=ip.js.map