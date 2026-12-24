/**
 * Some APIs return repeated rows without unique IDs. Count repeats within
 * each identity so inserting an unrelated row doesn't change existing keys.
 */
export function withListKeys<A>(
  items: readonly A[],
  identify: (item: A) => string
) {
  const counts = new Map<string, number>();
  return items.map((item) => {
    const identity = identify(item);
    const occurrence = counts.get(identity) ?? 0;
    counts.set(identity, occurrence + 1);
    return { item, key: `${identity}:${occurrence}` };
  });
}
