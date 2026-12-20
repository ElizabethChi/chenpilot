/**
 * Cache Configuration Validation
 *
 * Validates a `CacheConfig` before it is used to construct an `AssetCache`,
 * so a misconfigured memory/persistent/remote layer fails fast with an
 * explicit reason instead of surfacing later as a confusing cache miss or
 * a runtime error deep inside a cache client.
 */

import type { CacheConfig } from "../core/AssetCache";

export type CacheConfigErrorCode =
  | "INVALID_MEMORY_MAX_SIZE"
  | "INVALID_MEMORY_TTL"
  | "INVALID_PERSISTENT_PATH"
  | "INVALID_PERSISTENT_TTL"
  | "INCOMPLETE_REMOTE_CONFIG"
  | "INVALID_REMOTE_HOST"
  | "INVALID_REMOTE_PORT"
  | "INVALID_REMOTE_TTL"
  | "INVALID_REMOTE_PROTOCOL";

/**
 * Typed configuration error. The message names the offending field and the
 * requirement it failed, but never echoes the actual configured value --
 * `remote.host`/`remote.port` can carry connection details that shouldn't
 * end up in logs or error-reporting pipelines.
 */
export class CacheConfigValidationError extends Error {
  public readonly code: CacheConfigErrorCode;

  constructor(code: CacheConfigErrorCode, message: string) {
    super(message);
    this.name = "CacheConfigValidationError";
    this.code = code;
  }
}

export const SUPPORTED_REMOTE_CACHE_PROTOCOLS = ["redis", "memcached"] as const;
export type RemoteCacheProtocol = (typeof SUPPORTED_REMOTE_CACHE_PROTOCOLS)[number];

const SUPPORTED_REMOTE_PROTOCOL_SET: ReadonlySet<string> = new Set(
  SUPPORTED_REMOTE_CACHE_PROTOCOLS
);

function isPositiveFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

/**
 * Validates a `CacheConfig`, throwing a `CacheConfigValidationError` on the
 * first problem found. Never throws for a config that doesn't opt in to the
 * persistent or remote layers (both default to disabled).
 */
export function validateCacheConfig(config: CacheConfig): void {
  if (!config || typeof config !== "object") {
    throw new CacheConfigValidationError(
      "INVALID_MEMORY_MAX_SIZE",
      "Cache config is required"
    );
  }

  if (!Number.isInteger(config.memory?.maxSize) || config.memory.maxSize <= 0) {
    throw new CacheConfigValidationError(
      "INVALID_MEMORY_MAX_SIZE",
      "memory.maxSize must be a positive integer"
    );
  }

  if (!isPositiveFiniteNumber(config.memory?.ttl)) {
    throw new CacheConfigValidationError(
      "INVALID_MEMORY_TTL",
      "memory.ttl must be a positive, finite number of milliseconds"
    );
  }

  if (config.persistent?.enabled) {
    if (!isNonEmptyString(config.persistent.path)) {
      throw new CacheConfigValidationError(
        "INVALID_PERSISTENT_PATH",
        "persistent.path is required and must be non-empty when persistent caching is enabled"
      );
    }
    if (!isPositiveFiniteNumber(config.persistent.ttl)) {
      throw new CacheConfigValidationError(
        "INVALID_PERSISTENT_TTL",
        "persistent.ttl must be a positive, finite number of milliseconds when persistent caching is enabled"
      );
    }
  }

  if (config.remote) {
    const remote = config.remote;

    if (typeof remote.enabled !== "boolean") {
      throw new CacheConfigValidationError(
        "INCOMPLETE_REMOTE_CONFIG",
        "remote.enabled must be a boolean when a remote cache config is provided"
      );
    }

    if (remote.enabled) {
      if (!isNonEmptyString(remote.host)) {
        throw new CacheConfigValidationError(
          "INVALID_REMOTE_HOST",
          "remote.host is required and must be non-empty when the remote cache is enabled"
        );
      }

      if (!Number.isInteger(remote.port) || remote.port < 1 || remote.port > 65535) {
        throw new CacheConfigValidationError(
          "INVALID_REMOTE_PORT",
          "remote.port must be an integer between 1 and 65535 when the remote cache is enabled"
        );
      }

      if (!isPositiveFiniteNumber(remote.ttl)) {
        throw new CacheConfigValidationError(
          "INVALID_REMOTE_TTL",
          "remote.ttl must be a positive, finite number of milliseconds when the remote cache is enabled"
        );
      }

      if (
        remote.protocol !== undefined &&
        !SUPPORTED_REMOTE_PROTOCOL_SET.has(remote.protocol)
      ) {
        throw new CacheConfigValidationError(
          "INVALID_REMOTE_PROTOCOL",
          `remote.protocol must be one of: ${SUPPORTED_REMOTE_CACHE_PROTOCOLS.join(", ")}`
        );
      }
    }
  }
}
