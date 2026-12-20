import { describe, expect, it, jest } from '@jest/globals';
import { ButtonHandler } from './ButtonHandler';
import { encodeComponentId } from '../../componentId';
import type { DiscordInteraction } from './types';

function makeInteraction(customId: string): DiscordInteraction {
  return {
    type: 'button',
    id: 'interaction-1',
    userId: 'user-1',
    channelId: 'channel-1',
    data: { customId },
    metadata: { timestamp: Date.now() },
  };
}

describe('ButtonHandler component id validation (#1311)', () => {
  it('dispatches a legacy (unversioned) custom id as before', async () => {
    const handler = new ButtonHandler();
    handler.registerButton('noop', async () => ({ success: true, data: 'ok' }));

    const result = await handler.handleButton(makeInteraction('noop'));
    expect(result.success).toBe(true);
    expect(result.data).toBe('ok');
  });

  it('dispatches a current-version component id by its action name', async () => {
    const handler = new ButtonHandler();
    handler.registerButton('confirm_delete', async () => ({ success: true, data: 'deleted' }));

    const result = await handler.handleButton(
      makeInteraction(encodeComponentId('confirm_delete', 'tx-123'))
    );
    expect(result.success).toBe(true);
    expect(result.data).toBe('deleted');
  });

  it('rejects a malformed component id before invoking any handler', async () => {
    const handler = new ButtonHandler();
    const callback = jest.fn(async () => ({ success: true }));
    handler.registerButton('confirm_delete', callback);

    const result = await handler.handleButton(makeInteraction('v1:'));
    expect(result.success).toBe(false);
    expect(result.error?.message).toMatch(/Malformed component id/);
    expect(callback).not.toHaveBeenCalled();
  });

  it('rejects an unsupported component id version before invoking any handler', async () => {
    const handler = new ButtonHandler();
    const callback = jest.fn(async () => ({ success: true }));
    handler.registerButton('confirm_delete', callback);

    const result = await handler.handleButton(makeInteraction('v99:confirm_delete'));
    expect(result.success).toBe(false);
    expect(result.error?.message).toMatch(/Unsupported component id version 99/);
    expect(result.error?.userMessage).toBeDefined();
    expect(callback).not.toHaveBeenCalled();
  });
});
