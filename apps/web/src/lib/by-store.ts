type Store = { id: string; name: string; slug: string };

/** Puts each stall's things together, in the order the stalls first appear. */
export function groupByStore<Item, ItemStore extends Store>(items: Item[], storeOf: (item: Item) => ItemStore) {
  const groups = new Map<string, { items: Item[]; store: ItemStore }>();

  for (const item of items) {
    const store = storeOf(item);
    const group = groups.get(store.id) ?? { items: [], store };
    group.items.push(item);
    groups.set(store.id, group);
  }

  return [...groups.values()];
}
