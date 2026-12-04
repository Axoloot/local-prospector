// Minimal in-process job queue with a concurrency limit.
export function createQueue(worker, concurrency = 3) {
  const pending = [];
  const queued = new Set();
  let running = 0;

  function next() {
    while (running < concurrency && pending.length) {
      const item = pending.shift();
      running++;
      Promise.resolve(worker(item))
        .catch((e) => console.error('[queue]', e))
        .finally(() => { running--; queued.delete(item); next(); });
    }
  }

  return {
    push(item) {
      if (queued.has(item)) return false;
      queued.add(item);
      pending.push(item);
      next();
      return true;
    },
    size: () => pending.length + running,
  };
}
