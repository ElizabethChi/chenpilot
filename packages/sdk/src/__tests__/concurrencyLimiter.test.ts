import { ConcurrencyLimiter, createConcurrencyLimiter } from "../concurrencyLimiter";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

class FakeAbortSignal {
  aborted = false;
  private listeners: Array<() => void> = [];

  addEventListener(_type: "abort", listener: () => void): void {
    this.listeners.push(listener);
  }

  removeEventListener(_type: "abort", listener: () => void): void {
    this.listeners = this.listeners.filter((l) => l !== listener);
  }

  abort(): void {
    this.aborted = true;
    for (const listener of this.listeners) listener();
  }
}

describe("ConcurrencyLimiter (#1233)", () => {
  it("rejects a non-positive-integer maxConcurrent", () => {
    expect(() => new ConcurrencyLimiter({ maxConcurrent: 0 })).toThrow();
    expect(() => new ConcurrencyLimiter({ maxConcurrent: -1 })).toThrow();
    expect(() => new ConcurrencyLimiter({ maxConcurrent: 1.5 })).toThrow();
  });

  it("createConcurrencyLimiter builds a working instance", async () => {
    const limiter = createConcurrencyLimiter({ maxConcurrent: 1 });
    expect(limiter).toBeInstanceOf(ConcurrencyLimiter);
    await expect(limiter.run(async () => 42)).resolves.toBe(42);
  });

  it("runs immediately under capacity, with no queueing", async () => {
    const limiter = new ConcurrencyLimiter({ maxConcurrent: 2 });
    expect(limiter.activeCount).toBe(0);
    expect(limiter.queuedCount).toBe(0);

    const d = deferred<void>();
    const running = limiter.run(() => d.promise);

    expect(limiter.activeCount).toBe(1);
    expect(limiter.queuedCount).toBe(0);

    d.resolve();
    await running;

    expect(limiter.activeCount).toBe(0);
  });

  it("queues callers over the limit and releases slots exactly", async () => {
    const limiter = new ConcurrencyLimiter({ maxConcurrent: 1 });
    const first = deferred<string>();
    const second = deferred<string>();

    const r1 = limiter.run(() => first.promise);
    expect(limiter.activeCount).toBe(1);

    const r2 = limiter.run(() => second.promise);
    expect(limiter.activeCount).toBe(1);
    expect(limiter.queuedCount).toBe(1);

    first.resolve("one");
    expect(await r1).toBe("one");

    // yield a tick for the queued entry to be granted the freed slot
    await Promise.resolve();
    expect(limiter.activeCount).toBe(1);
    expect(limiter.queuedCount).toBe(0);

    second.resolve("two");
    expect(await r2).toBe("two");
    expect(limiter.activeCount).toBe(0);
  });

  it("grants queued callers in strict FIFO order", async () => {
    const limiter = new ConcurrencyLimiter({ maxConcurrent: 1 });
    const order: number[] = [];
    const blocker = deferred<void>();

    const held = limiter.run(() => blocker.promise);
    const p1 = limiter.run(async () => {
      order.push(1);
    });
    const p2 = limiter.run(async () => {
      order.push(2);
    });
    const p3 = limiter.run(async () => {
      order.push(3);
    });

    blocker.resolve();
    await held;
    await Promise.all([p1, p2, p3]);

    expect(order).toEqual([1, 2, 3]);
  });

  it("releases the slot even when fn throws", async () => {
    const limiter = new ConcurrencyLimiter({ maxConcurrent: 1 });
    await expect(
      limiter.run(async () => {
        throw new Error("boom");
      })
    ).rejects.toThrow("boom");

    expect(limiter.activeCount).toBe(0);
    await expect(limiter.run(async () => "ok")).resolves.toBe("ok");
  });

  it("rejects immediately if the signal is already aborted, without consuming a slot", async () => {
    const limiter = new ConcurrencyLimiter({ maxConcurrent: 1 });
    const blocker = deferred<void>();
    const held = limiter.run(() => blocker.promise);

    const signal = new FakeAbortSignal();
    signal.aborted = true;

    await expect(limiter.run(async () => "x", signal as never)).rejects.toThrow();
    expect(limiter.queuedCount).toBe(0);

    blocker.resolve();
    await held;
  });

  it("rejects a queued caller when its signal aborts, and removes it from the queue", async () => {
    const limiter = new ConcurrencyLimiter({ maxConcurrent: 1 });
    const blocker = deferred<void>();
    const held = limiter.run(() => blocker.promise);

    const signal = new FakeAbortSignal();
    const queuedRun = limiter.run(async () => "never", signal as never);
    expect(limiter.queuedCount).toBe(1);

    signal.abort();
    await expect(queuedRun).rejects.toThrow();
    expect(limiter.queuedCount).toBe(0);

    blocker.resolve();
    await held;
    expect(limiter.activeCount).toBe(0);
  });

  it("does not grant an aborted queued entry a slot once one frees up", async () => {
    const limiter = new ConcurrencyLimiter({ maxConcurrent: 1 });
    const blocker = deferred<void>();
    const held = limiter.run(() => blocker.promise);

    const signal = new FakeAbortSignal();
    const aborted = limiter.run(async () => "never", signal as never);
    const after = limiter.run(async () => "after");

    signal.abort();
    await expect(aborted).rejects.toThrow();

    blocker.resolve();
    await held;
    await expect(after).resolves.toBe("after");
  });
});
