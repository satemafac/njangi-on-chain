// rotation-move.ts — move one member a place up or down in the payout-order
// editor. Dragging was the only way to reorder, which is hard on a phone
// (walk 3, F9). At either end the list comes back unchanged.

export function moveByOne<T>(list: readonly T[], index: number, direction: -1 | 1): T[] {
  const target = index + direction;
  if (index < 0 || index >= list.length || target < 0 || target >= list.length) return [...list];
  const next = [...list];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}
