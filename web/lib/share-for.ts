// One load for everyone who needs the same list at once, and its answer for the next `ms`.
// A failed load is not kept: the next caller tries again.
export function shareFor<T>(ms: number, load: () => Promise<T>): () => Promise<T> {
  let shared: Promise<T> | undefined;
  let until = 0;
  return () => {
    if (!shared || Date.now() >= until) {
      until = Infinity; // while it runs
      shared = load().then(
        (value) => {
          until = Date.now() + ms;
          return value;
        },
        (err) => {
          shared = undefined;
          throw err;
        }
      );
    }
    return shared;
  };
}
