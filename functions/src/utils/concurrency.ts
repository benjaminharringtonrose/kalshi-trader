/**
 * Run `fn` over `items` with at most `concurrency` in-flight at a time.
 *
 * - Order of results matches input order.
 * - Returns a populated `R[]`; callers that don't care about results may pass
 *   `R = void` (or just ignore the return).
 * - Throws on the first rejection (use a try/catch inside `fn` if you want
 *   per-item error isolation).
 */
export async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  if (items.length === 0) return [];
  const results: R[] = new Array(items.length);
  let nextIndex = 0;

  async function worker(): Promise<void> {
    for (;;) {
      const i = nextIndex++;
      if (i >= items.length) return;
      results[i] = await fn(items[i]!);
    }
  }

  const n = Math.max(1, Math.min(concurrency, items.length));
  await Promise.all(Array.from({ length: n }, () => worker()));
  return results;
}
