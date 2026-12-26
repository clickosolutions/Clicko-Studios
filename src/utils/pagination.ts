/** Bounds stale page selections after filtering/deletion without changing source data. */
export function pageWindow<T>(items: readonly T[], requested: number, size: number) {
  if (!Number.isInteger(size) || size < 1) throw new Error('PAGE_SIZE_INVALID');
  const pages = Math.max(1, Math.ceil(items.length / size));
  const page = Math.min(pages, Math.max(1, Number.isFinite(requested) ? Math.floor(requested) : 1));
  const start = (page - 1) * size;
  return { items: items.slice(start, start + size), page, pages, total: items.length,
    first: items.length ? start + 1 : 0, last: Math.min(items.length, start + size) };
}
