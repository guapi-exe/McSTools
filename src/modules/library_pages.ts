// Adjacent OFFSET pages may overlap after an insert. Preserve the first
// position, but keep the newer metadata. Different IDs can share a name.
export function mergeRows<T extends {id: number}>(previous: T[], next: T[]): T[] {
  const rows = new Map(previous.map(row => [row.id, row]))
  for (const row of next) rows.set(row.id, row)
  return Array.from(rows.values())
}

export function hasNextPage(page: number, pageSize: number, received: number, total: number): boolean {
  // After a jump the rendered list is only a suffix of the whole library.
  return received > 0 && page * pageSize < total
}
