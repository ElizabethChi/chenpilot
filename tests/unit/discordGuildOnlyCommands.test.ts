import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { DiscordAdapter } from '../../packages/bot/src/discord/DiscordAdapter';

function flushMicrotasks(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

interface MockInteractionOptions {
  commandName?: string;
  userId?: string;
  guildId?: string | null;
}

function createMockCommandInteraction(opts: MockInteractionOptions = {}) {
  const { commandName = 'ping', userId = 'user-123', guildId = null } = opts;

  const replyFn = jest.fn(async () => undefined);
  const deferReplyFn = jest.fn(async () => undefined);

  const interaction = {
    isButton: () => false,
    isModalSubmit: () => false,
    isStringSelectMenu: () => false,
    isChatInputCommand: () => true,
    commandName,
    user: { id: userId },
    guildId,
    options: { data: [] },
    deferred: false,
    replied: false,
    reply: replyFn,
    deferReply: deferReplyFn,
    editReply: jest.fn(async () => undefined),
    followUp: jest.fn(async () => undefined),
  };

  return { interaction, replyFn, deferReplyFn };
}

describe('DiscordAdapter Direct-Message Availability for Guild-Only Commands', () => {
  let adapter: DiscordAdapter;

  beforeEach(() => {
    adapter = new DiscordAdapter({
      token: 'test-token',
      backendUrl: 'http://localhost:8080',
      adminRoleIds: ['admin-role-1'],
    });
  });

  it('rejects a guild-only command invoked from a DM before role evaluation, with a private error', async () => {
    const roleGate = adapter.getRoleGate();
    roleGate.registerGate({
      command: 'admin_panel',
      requiredRoles: ['admin-role-1'],
      guildOnly: true,
    });
    const checkGateSpy = jest.spyOn(roleGate, 'checkGate');
    const backendClient = adapter.getBackendClient();
    const executeCommandSpy = jest.spyOn(backendClient, 'executeCommand');

    const { interaction, replyFn, deferReplyFn } = createMockCommandInteraction({
      commandName: 'admin_panel',
      guildId: null,
    });

    adapter.getClient().emit('interactionCreate', interaction as never);
    await flushMicrotasks();

    // Rejected before role evaluation — never substitutes an empty guild ID.
    expect(checkGateSpy).not.toHaveBeenCalled();
    expect(executeCommandSpy).not.toHaveBeenCalled();
    expect(deferReplyFn).not.toHaveBeenCalled();

    expect(replyFn).toHaveBeenCalledTimes(1);
    expect(replyFn).toHaveBeenCalledWith({
      content: 'This command can only be used in a server.',
      ephemeral: true,
    });
  });

  it('allows a guild-only command invoked inside a guild to proceed to role evaluation', async () => {
    const roleGate = adapter.getRoleGate();
    roleGate.registerGate({
      command: 'admin_panel',
      requiredRoles: ['admin-role-1'],
      guildOnly: true,
    });
    const checkGateSpy = jest.spyOn(roleGate, 'checkGate').mockResolvedValue(true);
    const backendClient = adapter.getBackendClient();
    jest.spyOn(backendClient, 'executeCommand').mockResolvedValue({ ok: true } as never);

    const { interaction, replyFn } = createMockCommandInteraction({
      commandName: 'admin_panel',
      guildId: 'guild-1',
    });

    adapter.getClient().emit('interactionCreate', interaction as never);
    await flushMicrotasks();

    expect(checkGateSpy).toHaveBeenCalledWith('admin_panel', 'user-123', 'guild-1');
    expect(replyFn).not.toHaveBeenCalledWith({
      content: 'This command can only be used in a server.',
      ephemeral: true,
    });
  });

  it('allows a command with no guildOnly declaration to run from a DM', async () => {
    const roleGate = adapter.getRoleGate();
    // No gate registered at all — public command, must remain DM-available.
    const checkGateSpy = jest.spyOn(roleGate, 'checkGate');
    const backendClient = adapter.getBackendClient();
    jest.spyOn(backendClient, 'executeCommand').mockResolvedValue({ pong: true } as never);

    const { interaction, replyFn } = createMockCommandInteraction({
      commandName: 'ping',
      guildId: null,
    });

    adapter.getClient().emit('interactionCreate', interaction as never);
    await flushMicrotasks();

    expect(checkGateSpy).toHaveBeenCalledWith('ping', 'user-123', '');
    expect(replyFn).not.toHaveBeenCalledWith({
      content: 'This command can only be used in a server.',
      ephemeral: true,
    });
  });

  it('allows a non-guildOnly gated command (role-restricted but DM-allowed) to reach role evaluation from a DM', async () => {
    const roleGate = adapter.getRoleGate();
    roleGate.registerGate({
      command: 'profile',
      requiredRoles: [],
      guildOnly: false,
    });
    const checkGateSpy = jest.spyOn(roleGate, 'checkGate').mockResolvedValue(true);
    const backendClient = adapter.getBackendClient();
    jest.spyOn(backendClient, 'executeCommand').mockResolvedValue({ ok: true } as never);

    const { interaction, replyFn } = createMockCommandInteraction({
      commandName: 'profile',
      guildId: null,
    });

    adapter.getClient().emit('interactionCreate', interaction as never);
    await flushMicrotasks();

    expect(checkGateSpy).toHaveBeenCalledWith('profile', 'user-123', '');
    expect(replyFn).not.toHaveBeenCalledWith({
      content: 'This command can only be used in a server.',
      ephemeral: true,
    });
  });
});
