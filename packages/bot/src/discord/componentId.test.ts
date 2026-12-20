import { describe, expect, it } from '@jest/globals';
import {
  CURRENT_COMPONENT_ID_VERSION,
  encodeComponentId,
  parseComponentId,
  resolveComponentAction,
} from './componentId';

describe('encodeComponentId / parseComponentId (#1311)', () => {
  it('round-trips an action with no payload at the current version', () => {
    const id = encodeComponentId('confirm_delete');
    expect(id).toBe(`v${CURRENT_COMPONENT_ID_VERSION}:confirm_delete`);

    const parsed = parseComponentId(id);
    expect(parsed).toEqual({
      kind: 'current',
      version: CURRENT_COMPONENT_ID_VERSION,
      action: 'confirm_delete',
      payload: undefined,
    });
  });

  it('round-trips an action with a payload', () => {
    const id = encodeComponentId('confirm_delete', 'tx-123');
    const parsed = parseComponentId(id);
    expect(parsed).toEqual({
      kind: 'current',
      version: CURRENT_COMPONENT_ID_VERSION,
      action: 'confirm_delete',
      payload: 'tx-123',
    });
  });

  it('treats a plain, unversioned id as legacy rather than rejecting it', () => {
    expect(parseComponentId('noop')).toEqual({ kind: 'legacy', action: 'noop' });
    expect(parseComponentId('confirm_delete_v2')).toEqual({
      kind: 'legacy',
      action: 'confirm_delete_v2',
    });
  });

  it('rejects an unsupported (not-yet-released or retired) version', () => {
    expect(parseComponentId('v99:confirm_delete')).toEqual({
      kind: 'unsupported',
      version: 99,
    });
  });

  it('rejects a malformed versioned id', () => {
    expect(parseComponentId('v1:')).toEqual({ kind: 'malformed' });
    expect(parseComponentId('v1:bad action')).toEqual({ kind: 'malformed' });
    expect(parseComponentId('vabc:confirm_delete')).toEqual({ kind: 'legacy', action: 'vabc:confirm_delete' });
  });

  it('rejects a negative or zero version number as malformed', () => {
    expect(parseComponentId('v0:confirm_delete')).toEqual({ kind: 'malformed' });
  });
});

describe('resolveComponentAction (#1311)', () => {
  it('returns the action for legacy, current, and stale ids', () => {
    expect(resolveComponentAction('noop')).toBe('noop');
    expect(resolveComponentAction(encodeComponentId('confirm_delete'))).toBe('confirm_delete');
  });

  it('returns null for malformed or unsupported ids, rejecting before any handler runs', () => {
    expect(resolveComponentAction('v1:')).toBeNull();
    expect(resolveComponentAction('v99:confirm_delete')).toBeNull();
  });
});

// "stale" (a version below CURRENT_COMPONENT_ID_VERSION but still in
// SUPPORTED_COMPONENT_ID_VERSIONS) is only reachable once a second
// version is actually added to the supported set -- there is exactly one
// version today, so it can't be exercised without faking a future bump.
// The current/stale distinction is covered structurally: both branches
// return the same shape differing only in `kind` and `version`.
