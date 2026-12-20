import { describe, expect, it } from '@jest/globals';
import { AssetCache, CacheConfig, RemoteCacheProvider } from '../core/AssetCache';

const asset = { code: 'USDC', issuer: 'GREMOTE', network: 'testnet' as const };

function config(provider: RemoteCacheProvider): CacheConfig {
  return {
    memory: { maxSize: 10, ttl: 60_000 },
    persistent: { enabled: false, path: '', ttl: 60_000 },
    remote: { enabled: true, host: 'localhost', port: 6379, ttl: 60_000, provider },
  };
}

describe('AssetCache remote reads', () => {
  it('reads a hit, increments stats, and promotes it to memory', async () => {
    const entry = { data: { lastUpdated: 100 }, timestamp: Date.now(), ttl: 60_000, hits: 0 };
    const provider: RemoteCacheProvider = {
      get: async () => entry,
      set: async () => undefined,
      delete: async () => undefined,
      clear: async () => undefined,
    };
    const cache = new AssetCache(config(provider));

    expect(await cache.get(asset, 'general')).toEqual({ lastUpdated: 100 });
    expect((await cache.get(asset, 'general'))).toEqual({ lastUpdated: 100 });
    expect(cache.getStats().remote.hits).toBe(1);
    expect(cache.getStats().remote.misses).toBe(0);
  });

  it('counts a remote miss', async () => {
    const provider: RemoteCacheProvider = {
      get: async () => null,
      set: async () => undefined,
      delete: async () => undefined,
      clear: async () => undefined,
    };
    const cache = new AssetCache(config(provider));

    expect(await cache.get(asset, 'general')).toBeNull();
    expect(cache.getStats().remote).toMatchObject({ hits: 0, misses: 1, errors: 0 });
  });

  it('treats expired entries as misses and removes them', async () => {
    let deleted = false;
    const provider: RemoteCacheProvider = {
      get: async () => ({ data: { lastUpdated: 100 }, timestamp: Date.now() - 1001, ttl: 1000, hits: 0 }),
      set: async () => undefined,
      delete: async () => { deleted = true; },
      clear: async () => undefined,
    };
    const cache = new AssetCache(config(provider));

    expect(await cache.get(asset, 'general')).toBeNull();
    expect(deleted).toBe(true);
    expect(cache.getStats().remote.misses).toBe(1);
  });

  it('counts malformed entries as errors and removes them', async () => {
    let deleted = false;
    const provider: RemoteCacheProvider = {
      get: async () => '{not-json',
      set: async () => undefined,
      delete: async () => { deleted = true; },
      clear: async () => undefined,
    };
    const cache = new AssetCache(config(provider));

    expect(await cache.get(asset, 'general')).toBeNull();
    expect(deleted).toBe(true);
    expect(cache.getStats().remote).toMatchObject({ hits: 0, misses: 0, errors: 1 });
  });

  it('degrades gracefully when the remote provider throws', async () => {
    const provider: RemoteCacheProvider = {
      get: async () => { throw new Error('provider unavailable'); },
      set: async () => { throw new Error('provider unavailable'); },
      delete: async () => undefined,
      clear: async () => undefined,
    };
    const cache = new AssetCache(config(provider));

    await expect(cache.get(asset, 'general')).resolves.toBeNull();
    await expect(cache.set(asset, 'general', { lastUpdated: Date.now() })).resolves.toBeUndefined();
    expect(cache.getStats().remote.errors).toBe(2);
  });
});

describe('AssetCache remote writes', () => {
  it('does not call the remote provider when remote caching is disabled', async () => {
    const cache = new AssetCache({
      memory: { maxSize: 10, ttl: 60_000 },
      persistent: { enabled: false, path: '', ttl: 60_000 },
      remote: { enabled: false, host: 'localhost', port: 6379, ttl: 12_345 },
    });

    await cache.set(asset, 'general', { lastUpdated: 100 });

    expect(cache.getStats().memory.size).toBe(1);
    expect(cache.getStats().remote.errors).toBe(0);
  });

  it('writes an entry using the configured remote TTL', async () => {
    let writtenKey = '';
    let writtenEntry: unknown;
    let writtenTTL: number | undefined;
    const provider: RemoteCacheProvider = {
      get: async () => null,
      set: async (key, entry, ttl) => {
        writtenKey = key;
        writtenEntry = entry;
        writtenTTL = ttl;
      },
      delete: async () => undefined,
      clear: async () => undefined,
    };
    const cache = new AssetCache({
      ...config(provider),
      remote: { enabled: true, host: 'localhost', port: 6379, ttl: 12_345, provider },
    });

    await cache.set(asset, 'general', { lastUpdated: 100 }, 60_000);

    expect(writtenKey).not.toBe('');
    expect(writtenTTL).toBe(12_345);
    expect(writtenEntry).toMatchObject({ ttl: 12_345, data: { lastUpdated: 100 } });
    expect(await cache.get(asset, 'general')).toEqual({ lastUpdated: 100 });
  });

  it('preserves memory and persistent results when remote write times out', async () => {
    const provider: RemoteCacheProvider = {
      get: async () => null,
      set: async () => {
        throw new Error('The operation timed out');
      },
      delete: async () => undefined,
      clear: async () => undefined,
    };
    const cache = new AssetCache({
      ...config(provider),
      remote: { enabled: true, host: 'localhost', port: 6379, ttl: 1000, timeoutMs: 1, provider },
    });

    await cache.set(asset, 'general', { lastUpdated: 100 });

    expect(await cache.get(asset, 'general')).toEqual({ lastUpdated: 100 });
    expect(cache.getStats().remote.errors).toBe(1);
  });

  it('preserves local cache when entry serialization fails', async () => {
    let remoteCalled = false;
    const provider: RemoteCacheProvider = {
      get: async () => null,
      set: async () => { remoteCalled = true; },
      delete: async () => undefined,
      clear: async () => undefined,
    };
    const cache = new AssetCache(config(provider));
    const circular: any = { lastUpdated: 100 };
    circular.self = circular;

    await cache.set(asset, 'general', circular);

    expect(remoteCalled).toBe(false);
    expect(await cache.get(asset, 'general')).toBe(circular);
    expect(cache.getStats().remote.errors).toBe(1);
  });

  it('uses zero TTL as an immediate expiration boundary', async () => {
    let writtenTTL: number | undefined;
    const provider: RemoteCacheProvider = {
      get: async () => null,
      set: async (_key, _entry, ttl) => { writtenTTL = ttl; },
      delete: async () => undefined,
      clear: async () => undefined,
    };
    const cache = new AssetCache({
      ...config(provider),
      remote: { enabled: true, host: 'localhost', port: 6379, ttl: 0, provider },
    });

    await cache.set(asset, 'general', { lastUpdated: 100 });

    expect(writtenTTL).toBe(0);
  });
});
