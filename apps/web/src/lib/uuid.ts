/**
 * Generates an RFC 9562 compliant UUIDv7 string.
 *
 * Layout:
 * - 48-bit big-endian unsigned integer Unix timestamp in milliseconds
 * - 4-bit version (0b0111 = 7)
 * - 12-bit pseudorandom data
 * - 2-bit variant (0b10)
 * - 62-bit pseudorandom data
 */
export function generateUuidV7(): string {
  const now = Date.now();
  const timeHex = now.toString(16).padStart(12, '0');

  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }

  // Version 7: 0x70 | (bytes[6] & 0x0f)
  const randA = (((bytes[6] ?? 0) & 0x0f) | 0x70).toString(16).padStart(2, '0');
  const randB = (bytes[7] ?? 0).toString(16).padStart(2, '0');

  // Variant 10xx: 0x80 | (bytes[8] & 0x3f)
  const randC = (((bytes[8] ?? 0) & 0x3f) | 0x80).toString(16).padStart(2, '0');
  const randD = (bytes[9] ?? 0).toString(16).padStart(2, '0');

  let randTail = '';
  for (let i = 10; i < 16; i++) {
    randTail += (bytes[i] ?? 0).toString(16).padStart(2, '0');
  }

  const p1 = timeHex.slice(0, 8);
  const p2 = timeHex.slice(8, 12);
  const p3 = `${randA}${randB}`;
  const p4 = `${randC}${randD}`;
  const p5 = randTail;

  return `${p1}-${p2}-${p3}-${p4}-${p5}`;
}
