/**
 * Reads the client's public IP from request headers, and the bucket key a
 * per-IP login lock is kept under.
 *
 * One module owns both steps so nothing can invent its own header order or
 * its own IPv6 idea of "the same client".
 */

/* -------------------------------------------------------------------------- */
/*  Address classification                                                    */
/* -------------------------------------------------------------------------- */

/**
 * True for the address ranges that never reach the public internet.
 *
 * @function isPrivateIp
 * @param {string} ip - Dotted IPv4 or colon-separated IPv6 address
 *
 * @returns {boolean} Whether the address is private, loopback or link-local
 */
export function isPrivateIp(ip: string): boolean {
  return /^(10\.|172\.(1[6-9]|2[0-9]|3[0-1])\.|192\.168\.|127\.|::1|fc00:|fe80:)/.test(
    ip,
  );
}

/**
 * True for a loopback address.
 *
 * @function isLoopback
 * @param {string} ip - Dotted IPv4 or colon-separated IPv6 address
 *
 * @returns {boolean} Whether the address is the local machine
 */
export function isLoopback(ip: string): boolean {
  return ip === "::1" || ip === "127.0.0.1" || ip.startsWith("127.");
}

/* -------------------------------------------------------------------------- */
/*  Header reading                                                            */
/* -------------------------------------------------------------------------- */

/**
 * Picks the client out of one comma-separated forwarding header.
 *
 * @function firstPublic
 * @description The first non-private entry is the client when the proxy writes
 *              the chain; when every entry is private (local development) the
 *              first entry is returned so the caller still gets an address.
 *
 * @param {string} headerValue - Raw header value
 *
 * @returns {string | null} One address, or null when the header is empty
 */
function firstPublic(headerValue: string): string | null {
  const entries = headerValue
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part.length > 0);

  return entries.find((entry) => !isPrivateIp(entry)) ?? entries[0] ?? null;
}

/**
 * Extracts the client's public IP from the request headers.
 *
 * @function getClientIp
 * @description Preference order, and why (verified on 2026-12-08 against
 *              Vercel's request-header documentation, which is the host this
 *              project deploys to — `vercel.json` and `next.config.ts` both
 *              branch on `process.env.VERCEL`):
 *
 *                1. `x-vercel-forwarded-for` — Vercel's own view of the
 *                   connecting address. It is populated from the TCP
 *                   connection and is NOT replaced by a proxy placed in front
 *                   of Vercel, so it is the most reliable single-value source.
 *                2. `x-forwarded-for` — Vercel overwrites this header and does
 *                   not forward client-supplied entries ("to prevent IP
 *                   spoofing"), so its leftmost entry is the real client when
 *                   Vercel is the outermost hop. Vercel only forwards a
 *                   custom loop through a paid Trusted Proxy, which this
 *                   project does not use.
 *                3. `cf-connecting-ip`, 4. `x-real-ip`, 5. `x-vercel-ip`.
 *
 *              Consequence, stated so it is not rediscovered the hard way: if
 *              a CDN is ever put in front of the deployment, entries 1 and 2
 *              describe that CDN's edge, so every visitor shares one bucket
 *              and the per-IP lock becomes a single site-wide lock. The fix in
 *              that case is to read the CDN's own client header after checking
 *              its published ranges — do not simply reorder this list.
 *
 * @param {Headers} headers - The request headers
 *
 * @returns {string | null} The client address, or null when no header carries one
 */
export function getClientIp(headers: Headers): string | null {
  const vercelForwarded = headers.get("x-vercel-forwarded-for");
  if (vercelForwarded) {
    const ip = firstPublic(vercelForwarded);
    if (ip) return ip;
  }

  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    const ip = firstPublic(forwarded);
    if (ip) return ip;
  }

  return (
    headers.get("cf-connecting-ip") ||
    headers.get("x-real-ip") ||
    headers.get("x-vercel-ip") ||
    null
  );
}

/* -------------------------------------------------------------------------- */
/*  Bucket normalisation                                                      */
/* -------------------------------------------------------------------------- */

const IPV6_GROUPS = 8;

/** How many leading 16-bit groups a `/64` prefix keeps. */
const IPV6_BUCKET_GROUPS = 4;

/**
 * Parses a dotted IPv4 address into its numeric value.
 *
 * @function parseIpv4
 * @param {string} value - Address such as `203.0.113.7`
 *
 * @returns {number | null} The 32-bit value, or null when malformed
 */
function parseIpv4(value: string): number | null {
  const parts = value.split(".");
  if (parts.length !== 4) return null;

  let result = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;

    const octet = Number(part);
    if (octet > 255) return null;

    result = (result << 8) | octet;
  }

  return result >>> 0;
}

/**
 * Expands a possibly compressed IPv6 address into its eight 16-bit groups.
 *
 * @function expandIpv6
 * @description Handles the two forms the platform can emit: `::` compression
 *              and a trailing embedded IPv4 (`::ffff:203.0.113.7`). A zone id
 *              (`%eth0`) is dropped. Anything else returns null so the caller
 *              can fall back instead of guessing a bucket.
 *
 * @param {string} address - IPv6 address
 *
 * @returns {number[] | null} Eight groups, or null when unparseable
 */
function expandIpv6(address: string): number[] | null {
  const clean = address.split("%")[0].toLowerCase();
  if (!clean.includes(":")) return null;

  const halves = clean.split("::");
  if (halves.length > 2) return null;

  const parseHalf = (half: string): number[] | null => {
    if (!half) return [];

    const groups = half.split(":");
    const last = groups[groups.length - 1];

    if (last.includes(".")) {
      const mapped = parseIpv4(last);
      if (mapped === null) return null;

      groups.pop();
      groups.push(
        (mapped >>> 16).toString(16),
        (mapped & 0xffff).toString(16),
      );
    }

    const out: number[] = [];
    for (const group of groups) {
      if (!/^[0-9a-f]{1,4}$/.test(group)) return null;
      out.push(parseInt(group, 16));
    }
    return out;
  };

  const head = parseHalf(halves[0]);
  const tail = halves.length === 2 ? parseHalf(halves[1]) : [];
  if (!head || !tail) return null;

  const fill = IPV6_GROUPS - head.length - tail.length;
  if (fill < 0) return null;

  const groups = [...head, ...new Array<number>(fill).fill(0), ...tail];
  return groups.length === IPV6_GROUPS ? groups : null;
}

/**
 * Normalises an IP into the key a per-IP failure counter is stored under.
 *
 * @function ipBucket
 * @description IPv4 stays whole. IPv6 is aggregated to its `/64` prefix —
 *              one residential connection is handed a whole `/64`, so keying
 *              on the full address would give an attacker 2^64 free buckets
 *              and make the per-IP lock free to bypass. An IPv4-mapped IPv6
 *              address (`::ffff:203.0.113.7`) is reduced to the IPv4 address it
 *              carries, so the same client cannot double its allowance.
 *
 * @param {string} ip - Address from `getClientIp`
 *
 * @returns {string} The bucket key, or the address itself when unparseable
 */
export function ipBucket(ip: string): string {
  if (!ip.includes(":")) return ip;

  const groups = expandIpv6(ip);
  if (!groups) return ip;

  const mapped =
    groups[0] === 0 &&
    groups[1] === 0 &&
    groups[2] === 0 &&
    groups[3] === 0 &&
    groups[4] === 0 &&
    groups[5] === 0xffff;

  if (mapped) {
    const value = ((groups[6] << 16) | groups[7]) >>> 0;
    return [
      (value >>> 24) & 0xff,
      (value >>> 16) & 0xff,
      (value >>> 8) & 0xff,
      value & 0xff,
    ].join(".");
  }

  const prefix = groups
    .slice(0, IPV6_BUCKET_GROUPS)
    .map((group) => group.toString(16))
    .join(":");

  return `${prefix}/64`;
}

/**
 * The bucket key for this request — the only function a caller needs.
 *
 * @function clientIpBucket
 * @description Read the header once and normalise once, at the edge of the
 *              helper; never inline an `x-forwarded-for` parse or an IPv6
 *              slice at a call site.
 *
 * @param {Headers} headers - The request headers
 *
 * @returns {string | null} The bucket key, or null when no IP is available
 */
export function clientIpBucket(headers: Headers): string | null {
  const ip = getClientIp(headers);
  return ip ? ipBucket(ip) : null;
}
