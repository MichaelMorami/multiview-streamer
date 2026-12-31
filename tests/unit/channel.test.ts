import { describe, expect, it } from 'vitest';
import { type AppState, EMPTY_STATE, parseState, reduce } from '../../src/shared/state';

const start = (state: AppState, version: string) => reduce(state, { type: 'ran', version });
const choose = (state: AppState, channel: AppState['channel']) =>
  reduce(state, { type: 'channel', channel });

describe('which versions a user gets', () => {
  it('is stable ones, until they ask for more', () => {
    expect(start(EMPTY_STATE, '0.7.0').channel).toBe('stable');
    expect(parseState({}).channel).toBe('stable');
  });

  it('is what they install by hand, and stays that way after the stable version', () => {
    const alpha = start(start(EMPTY_STATE, '0.7.0'), '0.8.0-alpha.1');
    expect(alpha.channel).toBe('alpha');
    expect(start(start(alpha, '0.8.0-beta.1'), '0.8.0').channel).toBe('alpha');
    expect(start(EMPTY_STATE, '0.8.0-rc.1').channel).toBe('beta');
    // A preview is for one person, and says nothing about what else they want.
    expect(start(EMPTY_STATE, '0.8.0-preview.1').channel).toBe('stable');
  });

  it('can be changed while an alpha runs, and that lasts', () => {
    const left = choose(start(EMPTY_STATE, '0.8.0-alpha.1'), 'stable');
    const later = start(parseState(JSON.parse(JSON.stringify(left))), '0.8.0-alpha.1');
    expect(later.channel).toBe('stable');
    // Another one can only have been installed by hand.
    expect(start(later, '0.8.0-alpha.2').channel).toBe('alpha');
  });

  it('is betas for those who had the switch for alphas and betas on', () => {
    expect(start(parseState({ previews: true }), '0.7.0-beta.1').channel).toBe('beta');
    expect(start(parseState({ previews: true }), '0.7.0').channel).toBe('beta');
    expect(start(parseState({ previews: true }), '0.7.0-alpha.5').channel).toBe('alpha');
    expect(start(parseState({ previews: false }), '0.7.0').channel).toBe('stable');
    expect(start(parseState({ previews: null }), '0.7.0').channel).toBe('stable');
  });
});
