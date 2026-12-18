/**
 * The die's choice: an index in the list, never the post that is already lit when there is
 * another post to land on. A second press should take the reader somewhere new, not bounce them
 * back to the card they are already looking at.
 */
export function pickRoll<T extends { id: string }>(
  list: readonly T[],
  currentId: string | null | undefined,
  random: () => number,
): { pick: T; index: number } | null {
  if (list.length === 0) return null;
  const roll = Math.min(Math.max(random(), 0), 0.999999);
  let index = Math.floor(roll * list.length);
  if (list.length > 1 && list[index]?.id === currentId) index = (index + 1) % list.length;
  const pick = list[index];
  return pick ? { pick, index } : null;
}
