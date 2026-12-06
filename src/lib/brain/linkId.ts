/**
 * Deterministic ids for item links (Task 21.1). The same link (owner, from,
 * to, kind) always gets the same id on every device and on the server, so a
 * device re-adding a link it removed restores the same row, and two writers
 * never make two rows for one link.
 *
 * This file has no imports on purpose: the same text is copied to
 * supabase/functions/_shared/brain/linkId.ts, and a Deno test checks the two
 * copies are identical.
 */

/** SHA-256 of `${userId}|${from}|${to}|${kind}`, as a UUID (version nibble 8, variant 10). */
export async function linkId(
  userId: string,
  from: string,
  to: string,
  kind: string,
): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`${userId}|${from}|${to}|${kind}`),
  );
  const bytes = new Uint8Array(digest).slice(0, 16);
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x80;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
