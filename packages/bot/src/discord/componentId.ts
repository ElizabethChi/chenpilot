/**
 * Versioned, validated interactive component identifiers (#1311)
 *
 * A button/modal/select `custom_id` can outlive the deployment that
 * created it (Discord persists messages indefinitely) and become
 * incompatible with a changed handler schema. This gives every component
 * ID an explicit, checkable version: `v<N>:<action>` or
 * `v<N>:<action>:<payload>`. A plain, unversioned ID (as every ID in this
 * codebase was before this change) is treated as "legacy" rather than
 * rejected, so existing registrations keep working unchanged.
 */

/** The version new component IDs should be encoded with. */
export const CURRENT_COMPONENT_ID_VERSION = 1;

/** Versions whose component IDs are still accepted and dispatched. */
export const SUPPORTED_COMPONENT_ID_VERSIONS: ReadonlySet<number> = new Set([1]);

const VERSIONED_ID_PATTERN = /^v(\d+):([a-zA-Z0-9_-]+)(?::(.*))?$/;

export type ComponentIdParseResult =
  | { kind: "legacy"; action: string }
  | { kind: "current"; version: number; action: string; payload?: string }
  | { kind: "stale"; version: number; action: string; payload?: string }
  | { kind: "unsupported"; version: number }
  | { kind: "malformed" };

/** Builds a versioned component ID: `v1:action` or `v1:action:payload`. */
export function encodeComponentId(action: string, payload?: string): string {
  const base = `v${CURRENT_COMPONENT_ID_VERSION}:${action}`;
  return payload === undefined ? base : `${base}:${payload}`;
}

/**
 * Parses and validates a raw `custom_id`. A string with no `vN:` prefix
 * at all is treated as a legacy, unversioned ID (back-compat passthrough)
 * rather than malformed -- it predates this scheme entirely.
 */
export function parseComponentId(raw: string): ComponentIdParseResult {
  const match = raw.match(VERSIONED_ID_PATTERN);

  if (!match) {
    // No "vN:" prefix at all -> legacy, unversioned ID.
    if (!/^v\d+:/.test(raw)) {
      return { kind: "legacy", action: raw };
    }
    // Looked like a versioned ID (starts with "vN:") but failed the full
    // pattern (e.g. empty or invalid-character action) -> malformed.
    return { kind: "malformed" };
  }

  const version = Number(match[1]);
  const action = match[2];
  const payload = match[3];

  if (!Number.isInteger(version) || version < 1) {
    return { kind: "malformed" };
  }

  if (!SUPPORTED_COMPONENT_ID_VERSIONS.has(version)) {
    return { kind: "unsupported", version };
  }

  return {
    kind: version === CURRENT_COMPONENT_ID_VERSION ? "current" : "stale",
    version,
    action,
    payload,
  };
}

/**
 * Resolves a raw `custom_id` to the action name handlers are registered
 * under, or null if the ID should be rejected before any handler runs
 * (malformed or an unsupported version).
 */
export function resolveComponentAction(raw: string): string | null {
  const parsed = parseComponentId(raw);
  switch (parsed.kind) {
    case "legacy":
    case "current":
    case "stale":
      return parsed.action;
    case "malformed":
    case "unsupported":
      return null;
  }
}
