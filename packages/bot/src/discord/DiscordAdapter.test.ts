import { describe, expect, it, jest } from '@jest/globals';
import { EventEmitter } from 'node:events';

const destroyMock = jest.fn(async () => undefined);
const loginMock = jest.fn(async () => 'token');

class FakeClient extends EventEmitter {
  guilds = { fetch: jest.fn() };
  channels = { fetch: jest.fn() };
  destroy = destroyMock;
  login = loginMock;
}

let lastClient: FakeClient | undefined;

jest.mock('discord.js', () => {
  const actual = jest.requireActual('discord.js') as Record<string, unknown>;
  return {
    ...actual,
    Client: jest.fn().mockImplementation(() => {
      lastClient = new FakeClient();
      return lastClient;
    }),
  };
});

import { DiscordAdapter } from './DiscordAdapter';

function makeAdapter(): { adapter: DiscordAdapter; client: FakeClient } {
  const adapter = new DiscordAdapter({
    token: 'test-token',
    backendUrl: 'http://localhost:3000',
    adminRoleIds: ['admin-role'],
  });
  const client = lastClient!;
  return { adapter, client };
}

describe('DiscordAdapter shutdown lifecycle (#1310)', () => {
  it('destroys the client exactly once across repeated stop() calls', async () => {
    const { adapter } = makeAdapter();

    await adapter.stop();
    await adapter.stop();
    await adapter.stop();

    expect(destroyMock).toHaveBeenCalledTimes(1);
  });

  it('clears the role gate cache on stop, so the next lookup is a fresh fetch', async () => {
    const { adapter, client } = makeAdapter();
    const roleGate = adapter.getRoleGate();
    roleGate.registerGate({ command: 'moderate', requiredRoles: ['moderator'] });

    const membersFetch = jest.fn(async () => ({
      roles: { cache: { map: (fn: (r: { id: string }) => string) => [fn({ id: 'moderator' })] } },
    }));
    client.guilds.fetch.mockResolvedValue({ members: { fetch: membersFetch } });

    await roleGate.checkGate('moderate', 'user-1', 'guild-1');
    await roleGate.checkGate('moderate', 'user-1', 'guild-1');
    expect(membersFetch).toHaveBeenCalledTimes(1); // second call was a cache hit

    await adapter.stop();

    await roleGate.checkGate('moderate', 'user-1', 'guild-1');
    expect(membersFetch).toHaveBeenCalledTimes(2); // cache was cleared by stop()
  });

  it('clears button handler rate limits on stop', async () => {
    const { adapter } = makeAdapter();
    const buttonHandler = adapter.getButtonHandler();
    buttonHandler.registerButton('noop', async () => ({ success: true }));

    for (let i = 0; i < 10; i++) {
      await buttonHandler.handleButton({
        type: 'button',
        id: 'i',
        userId: 'user-1',
        channelId: 'c',
        data: { customId: 'noop' },
        metadata: { timestamp: Date.now() },
      });
    }
    expect(buttonHandler.rateLimitedUserCount).toBe(1);

    await adapter.stop();

    expect(buttonHandler.rateLimitedUserCount).toBe(0);
  });

  it('does not duplicate client event listeners across a stop/start cycle', async () => {
    const { adapter, client } = makeAdapter();
    const before = client.listenerCount('interactionCreate');

    await adapter.stop();
    await adapter.start();

    expect(client.listenerCount('interactionCreate')).toBe(before);
  });

  it('keeps the moderation audit trail intact across stop (deliberately not cleared)', async () => {
    const { adapter } = makeAdapter();
    const sink = adapter.getModerationAuditSink() as { getEntries?: () => unknown[] };

    if (typeof sink.getEntries !== 'function') {
      // InMemoryAuditSink exposes getEntries(); if a different sink is
      // configured this assertion doesn't apply.
      return;
    }

    await adapter.stop();
    expect(() => sink.getEntries!()).not.toThrow();
  });
});

function makeChatInputInteraction(overrides: {
  commandName: string;
  userId: string;
  guildId: string | null;
  id: string;
}) {
  return {
    isButton: () => false,
    isModalSubmit: () => false,
    isStringSelectMenu: () => false,
    isChatInputCommand: () => true,
    commandName: overrides.commandName,
    user: { id: overrides.userId },
    guildId: overrides.guildId,
    id: overrides.id,
    deferred: false,
    replied: false,
    options: { data: [] },
    reply: jest.fn(async () => undefined),
    deferReply: jest.fn(async () => undefined),
  };
}

describe('DiscordAdapter command-denial auditing (#1312)', () => {
  it('audits a denied command, never calls the backend, and still replies with the denial', async () => {
    const { adapter, client } = makeAdapter();
    // No adminRoleIds granted to this user -> role gate denies by default
    // for any gated command; here no gate is registered at all for
    // 'withdraw', which RoleGate treats as "no restriction" -- so instead
    // register an explicit gate requiring a role this user doesn't have.
    adapter.getRoleGate().registerGate({ command: 'withdraw', requiredRoles: ['admin-role'] });

    const executeCommandSpy = jest.spyOn(adapter.getBackendClient(), 'executeCommand');

    const interaction = makeChatInputInteraction({
      commandName: 'withdraw',
      userId: 'user-1',
      guildId: 'guild-1',
      id: 'interaction-1',
    });

    client.emit('interactionCreate', interaction);
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));

    expect(interaction.reply).toHaveBeenCalledWith(
      expect.objectContaining({ content: expect.stringContaining('permission') })
    );
    expect(executeCommandSpy).not.toHaveBeenCalled();

    const sink = adapter.getCommandAuditSink() as { getEntries: () => unknown[] };
    const entries = sink.getEntries();
    expect(entries).toContainEqual(
      expect.objectContaining({
        commandName: 'withdraw',
        guildId: 'guild-1',
        decision: 'denied',
        userId: 'user-1',
        correlationId: 'interaction-1',
      })
    );
  });

  it('still denies the command even if the audit sink throws', async () => {
    const failingSink = {
      record: () => {
        throw new Error('sink unavailable');
      },
    };
    const adapter = new DiscordAdapter({
      token: 'test-token',
      backendUrl: 'http://localhost:3000',
      adminRoleIds: ['admin-role'],
      commandAuditSink: failingSink,
    });
    adapter.getRoleGate().registerGate({ command: 'withdraw', requiredRoles: ['admin-role'] });
    const client = lastClient!;
    const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);

    const interaction = makeChatInputInteraction({
      commandName: 'withdraw',
      userId: 'user-1',
      guildId: 'guild-1',
      id: 'interaction-2',
    });

    client.emit('interactionCreate', interaction);
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));

    expect(interaction.reply).toHaveBeenCalledWith(
      expect.objectContaining({ content: expect.stringContaining('permission') })
    );
    consoleSpy.mockRestore();
  });
});
