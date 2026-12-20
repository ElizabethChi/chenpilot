import { describe, it, expect, beforeEach } from '@jest/globals';
import { StateMachineEngine } from '../../packages/bot/src/discord/stateMachine/engine';
import {
  buildRecoveryPrompt,
  parseRecoveryChoice,
  handleRecoveryChoice,
  RECOVERY_RESUME_PREFIX,
  RECOVERY_CANCEL_PREFIX,
} from '../../packages/bot/src/discord/stateMachine/recoveryPrompt';
import { State, StateMachine, StateType, StateContext } from '../../packages/bot/src/discord/stateMachine/core';

interface SwapState extends State {
  step?: string;
}

function createSwapMachine(): StateMachine<SwapState, unknown, unknown> {
  return {
    id: 'swap-wizard',
    name: 'Swap Wizard',
    initialState: 'awaiting_input',
    states: {
      awaiting_input: {
        id: 'awaiting_input',
        name: 'Awaiting Input',
        type: StateType.AWAITING_INPUT,
        transitions: [],
        handler: async (state) => ({ nextState: undefined, state }),
      },
    },
  };
}

function makeContext(userId: string): StateContext {
  return { userId, channelId: 'channel-1', interactionId: 'interaction-1', metadata: {}, timestamp: Date.now() };
}

describe('StateMachineEngine.startOrOfferRecovery (#1247)', () => {
  let engine: StateMachineEngine;

  beforeEach(() => {
    engine = new StateMachineEngine();
    engine.register(createSwapMachine());
  });

  it('success: starts a new instance when the user has no active instance of this machine', async () => {
    const result = await engine.startOrOfferRecovery('swap-wizard', makeContext('user-1'));
    expect(result.kind).toBe('started');
  });

  it('failure case: offers recovery instead of starting a second instance when one is already active', async () => {
    const first = await engine.startOrOfferRecovery('swap-wizard', makeContext('user-1'));
    expect(first.kind).toBe('started');

    const second = await engine.startOrOfferRecovery('swap-wizard', makeContext('user-1'));
    expect(second.kind).toBe('recoverable');
    expect(second.instance.id).toBe(first.instance.id);
  });

  it('boundary: different users each get their own new instance, no false recovery offer', async () => {
    const userA = await engine.startOrOfferRecovery('swap-wizard', makeContext('user-a'));
    const userB = await engine.startOrOfferRecovery('swap-wizard', makeContext('user-b'));
    expect(userA.kind).toBe('started');
    expect(userB.kind).toBe('started');
  });

  it('boundary: after cancelling the interrupted instance, a new one can start normally', async () => {
    const first = await engine.startOrOfferRecovery('swap-wizard', makeContext('user-1'));
    await engine.cancel(first.instance.id);

    const second = await engine.startOrOfferRecovery('swap-wizard', makeContext('user-1'));
    expect(second.kind).toBe('started');
    expect(second.instance.id).not.toBe(first.instance.id);
  });
});

describe('recoveryPrompt helpers (#1247)', () => {
  it('buildRecoveryPrompt: produces an ephemeral reply with resume and cancel buttons keyed to the instance id', async () => {
    const engine = new StateMachineEngine();
    engine.register(createSwapMachine());
    const { instance } = await engine.startOrOfferRecovery<SwapState, unknown, unknown>(
      'swap-wizard',
      makeContext('user-1')
    );

    const prompt = buildRecoveryPrompt(instance);
    expect(prompt.ephemeral).toBe(true);
    const buttons = (prompt.components as unknown[][])[0] as Array<{ custom_id?: string; label?: string }>;
    expect(buttons[0].custom_id).toBe(`${RECOVERY_RESUME_PREFIX}${instance.id}`);
    expect(buttons[0].label).toBe('Resume');
    expect(buttons[1].custom_id).toBe(`${RECOVERY_CANCEL_PREFIX}${instance.id}`);
    expect(buttons[1].label).toBe('Cancel');
  });

  it('parseRecoveryChoice: recognizes resume, cancel, and unrelated custom_ids', () => {
    expect(parseRecoveryChoice(`${RECOVERY_RESUME_PREFIX}abc-123`)).toEqual({ action: 'resume', instanceId: 'abc-123' });
    expect(parseRecoveryChoice(`${RECOVERY_CANCEL_PREFIX}abc-123`)).toEqual({ action: 'cancel', instanceId: 'abc-123' });
    expect(parseRecoveryChoice('some_other_button')).toEqual({ action: 'none' });
  });

  describe('handleRecoveryChoice', () => {
    let engine: StateMachineEngine;

    beforeEach(() => {
      engine = new StateMachineEngine();
      engine.register(createSwapMachine());
    });

    it('success: resume returns a confirmation without touching the instance', async () => {
      const { instance } = await engine.startOrOfferRecovery('swap-wizard', makeContext('user-1'));
      const result = await handleRecoveryChoice(engine, `${RECOVERY_RESUME_PREFIX}${instance.id}`);

      expect(result.handled).toBe(true);
      expect(result.response?.content).toContain('Resumed');
      expect(engine.getInstance(instance.id)).toBeDefined();
    });

    it('success: cancel removes the instance and confirms', async () => {
      const { instance } = await engine.startOrOfferRecovery('swap-wizard', makeContext('user-1'));
      const result = await handleRecoveryChoice(engine, `${RECOVERY_CANCEL_PREFIX}${instance.id}`);

      expect(result.handled).toBe(true);
      expect(result.response?.content).toContain('Cancelled');
      expect(engine.getInstance(instance.id)).toBeUndefined();
    });

    it('failure case: resuming an instance id that no longer exists reports it gracefully', async () => {
      const result = await handleRecoveryChoice(engine, `${RECOVERY_RESUME_PREFIX}does-not-exist`);
      expect(result.handled).toBe(true);
      expect(result.response?.content).toContain('no longer be found');
    });

    it('boundary: an unrelated custom_id is reported as not handled, not an error', async () => {
      const result = await handleRecoveryChoice(engine, 'unrelated_button');
      expect(result.handled).toBe(false);
      expect(result.response).toBeUndefined();
    });
  });
});
