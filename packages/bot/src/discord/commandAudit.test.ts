import { describe, expect, it, jest } from '@jest/globals';
import {
  InMemoryCommandAuditSink,
  recordCommandDecision,
} from './commandAudit';

describe('recordCommandDecision / InMemoryCommandAuditSink (#1312)', () => {
  it('records a denied decision with only the privacy-safe fields', async () => {
    const sink = new InMemoryCommandAuditSink();

    await recordCommandDecision(
      sink,
      {
        commandName: 'withdraw',
        guildId: 'guild-1',
        decision: 'denied',
        userId: 'user-1',
        correlationId: 'interaction-1',
      },
      () => 0
    );

    const [entry] = sink.getEntries();
    expect(entry).toEqual({
      commandName: 'withdraw',
      guildId: 'guild-1',
      decision: 'denied',
      userId: 'user-1',
      correlationId: 'interaction-1',
      timestamp: new Date(0).toISOString(),
    });
    expect(Object.keys(entry)).not.toContain('messageContent');
    expect(Object.keys(entry)).not.toContain('token');
  });

  it('records an allowed decision distinctly from a denied one', async () => {
    const sink = new InMemoryCommandAuditSink();
    await recordCommandDecision(sink, {
      commandName: 'ping',
      guildId: 'guild-1',
      decision: 'allowed',
      userId: 'user-1',
      correlationId: 'interaction-2',
    });

    expect(sink.getEntries()[0].decision).toBe('allowed');
  });

  it('never throws when the sink fails, and the caller sees no rejection', async () => {
    const sink = { record: () => { throw new Error('sink is down'); } };
    const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);

    await expect(
      recordCommandDecision(sink, {
        commandName: 'withdraw',
        guildId: 'guild-1',
        decision: 'denied',
        userId: 'user-1',
        correlationId: 'interaction-3',
      })
    ).resolves.toBeUndefined();

    expect(consoleSpy).toHaveBeenCalled();
    consoleSpy.mockRestore();
  });

  it('bounds the in-memory sink to its configured max entries', async () => {
    const sink = new InMemoryCommandAuditSink(2);
    for (let i = 0; i < 5; i++) {
      await recordCommandDecision(sink, {
        commandName: `cmd-${i}`,
        guildId: 'guild-1',
        decision: 'allowed',
        userId: 'user-1',
        correlationId: `interaction-${i}`,
      });
    }

    const entries = sink.getEntries();
    expect(entries).toHaveLength(2);
    expect(entries.map((e) => e.commandName)).toEqual(['cmd-3', 'cmd-4']);
  });
});
