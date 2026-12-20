import { describe, it, expect, beforeEach } from '@jest/globals';
import { DiscordAdapter } from '../../packages/bot/src/discord/DiscordAdapter';

describe('DiscordAdapter Gateway Readiness Lifecycle', () => {
  let adapter: DiscordAdapter;

  beforeEach(() => {
    adapter = new DiscordAdapter({
      token: 'test-token',
      backendUrl: 'http://localhost:8080',
      adminRoleIds: ['admin-role-1'],
    });
  });

  it('starts in the "starting" state before login succeeds', () => {
    expect(adapter.getReadinessState()).toBe('starting');
  });

  it('boundary: never reports "ready" before the gateway ready event fires', () => {
    // No client events emitted yet — login() has not resolved.
    adapter.getClient().emit('shardReconnecting' as never, 0 as never);
    expect(adapter.getReadinessState()).not.toBe('ready');
    expect(adapter.getReadinessState()).toBe('degraded');
  });

  it('transitions to "ready" once the gateway reports ready', () => {
    adapter.getClient().emit('ready' as never, adapter.getClient() as never);
    expect(adapter.getReadinessState()).toBe('ready');
  });

  it('transitions to "degraded" on shard disconnect after having been ready', () => {
    adapter.getClient().emit('ready' as never, adapter.getClient() as never);
    expect(adapter.getReadinessState()).toBe('ready');

    adapter.getClient().emit('shardDisconnect' as never, {} as never, 0 as never);
    expect(adapter.getReadinessState()).toBe('degraded');
  });

  it('recovers to "ready" on shard resume after a disconnect', () => {
    adapter.getClient().emit('ready' as never, adapter.getClient() as never);
    adapter.getClient().emit('shardDisconnect' as never, {} as never, 0 as never);
    expect(adapter.getReadinessState()).toBe('degraded');

    adapter.getClient().emit('shardResume' as never, 0 as never, [] as never);
    expect(adapter.getReadinessState()).toBe('ready');
  });

  it('recovers to "ready" on shardReady after degraded reconnection', () => {
    adapter.getClient().emit('ready' as never, adapter.getClient() as never);
    adapter.getClient().emit('shardReconnecting' as never, 0 as never);
    expect(adapter.getReadinessState()).toBe('degraded');

    adapter.getClient().emit('shardReady' as never, 0 as never, undefined as never);
    expect(adapter.getReadinessState()).toBe('ready');
  });

  it('transitions to "stopped" once stop() is called and stays stopped', async () => {
    adapter.getClient().emit('ready' as never, adapter.getClient() as never);
    await adapter.stop();
    expect(adapter.getReadinessState()).toBe('stopped');

    // Further gateway churn must not resurrect a stopped adapter's state.
    adapter.getClient().emit('shardResume' as never, 0 as never, [] as never);
    expect(adapter.getReadinessState()).toBe('stopped');
  });
});
