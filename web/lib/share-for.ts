// One load per key for everyone who asks at once, and its answer for the next `ms`. Keeps
// the newest `max` keys. A failed load is not kept: the next caller tries again.
export function shareByKey<T>(ms: number, max: number): (key: string, load: () => Promise<T>) => Promise<T> {
  const kept = new Map<string, { value: Promise<T>; until: number }>();
  return (key, load) => {
    const hit = kept.get(key);
    if (hit && Date.now() < hit.until) return hit.value;
    kept.delete(key);
    if (kept.size >= max) kept.delete(kept.keys().next().value!);
    const entry = { value: load(), until: Infinity }; // while it runs
    kept.set(key, entry);
    entry.value.then(
      () => { entry.until = Date.now() + ms; },
      () => { if (kept.get(key) === entry) kept.delete(key); }
    );
    return entry.value;
  };
}

// The same for a single list.
export function shareFor<T>(ms: number, load: () => Promise<T>): () => Promise<T> {
  const share = shareByKey<T>(ms, 1);
  return () => share("", load);
}
