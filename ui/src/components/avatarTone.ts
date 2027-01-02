/** How many tints there are for people (`--person-1` to `--person-8` in tokens.css). */
export const AVATAR_TONES = 8;

/**
 * Which tint a person's initials get, 1 to 8: worked out from the id alone (FNV-1a), so a person
 * has the same one everywhere, for everyone and after every reload.
 */
export function avatarTone(id: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < id.length; index += 1) {
    hash = Math.imul(hash ^ id.charCodeAt(index), 0x01000193);
  }
  // The low bits alone follow the last characters too closely.
  return (((hash ^ (hash >>> 15)) >>> 0) % AVATAR_TONES) + 1;
}
