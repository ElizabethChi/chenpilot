import {
  validateCacheConfig,
  CacheConfigValidationError,
} from "../CacheConfigValidation";
import { CacheConfig } from "../../core/AssetCache";
import { AssetCache } from "../../core/AssetCache";

function baseConfig(): CacheConfig {
  return {
    memory: { maxSize: 100, ttl: 60000 },
    persistent: { enabled: false, path: "", ttl: 0 },
  };
}

describe("validateCacheConfig (#1323)", () => {
  it("accepts a minimal valid config with no persistent/remote layers", () => {
    expect(() => validateCacheConfig(baseConfig())).not.toThrow();
  });

  it("accepts a valid config with persistent caching enabled", () => {
    const config = baseConfig();
    config.persistent = { enabled: true, path: "/tmp/cache", ttl: 3600000 };
    expect(() => validateCacheConfig(config)).not.toThrow();
  });

  it("accepts a valid config with remote caching enabled", () => {
    const config = baseConfig();
    config.remote = { enabled: true, host: "cache.internal", port: 6379, ttl: 1000, protocol: "redis" };
    expect(() => validateCacheConfig(config)).not.toThrow();
  });

  it("accepts a remote config that is present but disabled, regardless of its other fields", () => {
    const config = baseConfig();
    config.remote = { enabled: false, host: "", port: -1, ttl: -1 };
    expect(() => validateCacheConfig(config)).not.toThrow();
  });

  describe("memory validation", () => {
    it("rejects a non-positive maxSize", () => {
      const config = baseConfig();
      config.memory.maxSize = 0;
      expect(() => validateCacheConfig(config)).toThrow(CacheConfigValidationError);
    });

    it("rejects a non-integer maxSize", () => {
      const config = baseConfig();
      config.memory.maxSize = 1.5;
      expect(() => validateCacheConfig(config)).toThrow(CacheConfigValidationError);
    });

    it("rejects a non-positive ttl", () => {
      const config = baseConfig();
      config.memory.ttl = 0;
      expect(() => validateCacheConfig(config)).toThrow(CacheConfigValidationError);
    });
  });

  describe("persistent validation", () => {
    it("rejects an enabled persistent config with an empty path", () => {
      const config = baseConfig();
      config.persistent = { enabled: true, path: "", ttl: 1000 };
      expect(() => validateCacheConfig(config)).toThrow(CacheConfigValidationError);
    });

    it("rejects an enabled persistent config with a non-positive ttl", () => {
      const config = baseConfig();
      config.persistent = { enabled: true, path: "/tmp/cache", ttl: 0 };
      expect(() => validateCacheConfig(config)).toThrow(CacheConfigValidationError);
    });
  });

  describe("remote validation", () => {
    it("rejects an enabled remote config with a missing host", () => {
      const config = baseConfig();
      config.remote = { enabled: true, host: "", port: 6379, ttl: 1000 };
      expect(() => validateCacheConfig(config)).toThrow(CacheConfigValidationError);
    });

    it("rejects an enabled remote config with a port of 0", () => {
      const config = baseConfig();
      config.remote = { enabled: true, host: "cache.internal", port: 0, ttl: 1000 };
      expect(() => validateCacheConfig(config)).toThrow(CacheConfigValidationError);
    });

    it("rejects an enabled remote config with a port above 65535", () => {
      const config = baseConfig();
      config.remote = { enabled: true, host: "cache.internal", port: 70000, ttl: 1000 };
      expect(() => validateCacheConfig(config)).toThrow(CacheConfigValidationError);
    });

    it("accepts the boundary ports 1 and 65535", () => {
      const low = baseConfig();
      low.remote = { enabled: true, host: "cache.internal", port: 1, ttl: 1000 };
      const high = baseConfig();
      high.remote = { enabled: true, host: "cache.internal", port: 65535, ttl: 1000 };
      expect(() => validateCacheConfig(low)).not.toThrow();
      expect(() => validateCacheConfig(high)).not.toThrow();
    });

    it("rejects an enabled remote config with a non-positive ttl", () => {
      const config = baseConfig();
      config.remote = { enabled: true, host: "cache.internal", port: 6379, ttl: 0 };
      expect(() => validateCacheConfig(config)).toThrow(CacheConfigValidationError);
    });

    it("rejects an unsupported protocol", () => {
      const config = baseConfig();
      config.remote = {
        enabled: true,
        host: "cache.internal",
        port: 6379,
        ttl: 1000,
        // @ts-expect-error -- intentionally invalid for this test
        protocol: "ftp",
      };
      expect(() => validateCacheConfig(config)).toThrow(CacheConfigValidationError);
    });

    it("rejects a remote config missing the enabled flag", () => {
      const config = baseConfig();
      // @ts-expect-error -- intentionally incomplete for this test
      config.remote = { host: "cache.internal", port: 6379, ttl: 1000 };
      expect(() => validateCacheConfig(config)).toThrow(CacheConfigValidationError);
    });
  });

  describe("error messages never leak connection details", () => {
    it("never includes the configured host or port in the thrown message", () => {
      const config = baseConfig();
      config.remote = { enabled: true, host: "secret-internal-host.example", port: 6379, ttl: 1000 };
      config.remote.port = 99999;
      try {
        validateCacheConfig(config);
        fail("expected validateCacheConfig to throw");
      } catch (error) {
        const message = (error as Error).message;
        expect(message).not.toContain("secret-internal-host.example");
        expect(message).not.toContain("99999");
      }
    });
  });
});

describe("AssetCache construction validates config eagerly (#1323)", () => {
  it("throws before constructing the cache when the config is invalid", () => {
    const config = baseConfig();
    config.memory.maxSize = -1;
    expect(() => new AssetCache(config)).toThrow(CacheConfigValidationError);
  });

  it("constructs successfully with a valid config", () => {
    expect(() => new AssetCache(baseConfig())).not.toThrow();
  });
});
