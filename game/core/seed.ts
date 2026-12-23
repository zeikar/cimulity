/** Seeds as players see them: a word of their choice, or the 8-digit code every seed has. */

/** Same text, same map, on every device. Up to 8 hex digits, also as `Seed 8F3A21C0` or `#8F3A21C0`, are the code itself; anything else is hashed (FNV-1a). */
export function parseSeed(text: string): number | null {
  const s = text.trim().toUpperCase();
  if (s === '') return null;
  const code = /^(?:SEED[\s:]+|#)?([0-9A-F]{1,8})$/.exec(s);
  if (code) return parseInt(code[1], 16);
  let hash = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) hash = Math.imul(hash ^ s.charCodeAt(i), 0x01000193);
  return hash >>> 0;
}

export function formatSeed(seed: number): string {
  return seed.toString(16).toUpperCase().padStart(8, '0');
}

export function randomSeed(): number {
  return Math.floor(Math.random() * 2 ** 32);
}
