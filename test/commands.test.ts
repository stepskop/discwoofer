import { ApplicationCommandOptionType } from 'discord.js';
import { describe, expect, it } from 'vitest';
import { COMMAND_KEYS, CommandSet } from '../src/commands/definitions.js';

describe('CommandSet', () => {
  it('builds one top-level command per key by default', () => {
    const set = new CommandSet();
    const json = set.toJSON();
    expect(json.map((c) => c.name)).toEqual(COMMAND_KEYS);
    expect(set.resolve('play', null)).toBe('play');
    expect(set.resolve('unrelated', null)).toBeNull();
    expect(set.mention('skip')).toBe('/skip');
  });

  it('groups commands as subcommands', () => {
    const set = new CommandSet({ group: 'music' });
    const [cmd, ...rest] = set.toJSON();
    expect(rest).toHaveLength(0);
    expect(cmd?.name).toBe('music');
    expect(cmd?.options?.every((o) => o.type === ApplicationCommandOptionType.Subcommand)).toBe(true);
    expect(set.resolve('music', 'queue')).toBe('queue');
    expect(set.resolve('queue', null)).toBeNull();
    expect(set.mention('play')).toBe('/music play');
  });

  it('renames and disables commands', () => {
    const set = new CommandSet({ names: { nowplaying: 'np', play: 'p' }, disabled: ['shuffle', 'clear'] });
    const names = set.toJSON().map((c) => c.name);
    expect(names).toContain('np');
    expect(names).toContain('p');
    expect(names).not.toContain('shuffle');
    expect(set.resolve('np', null)).toBe('nowplaying');
    expect(set.resolve('play', null)).toBeNull();
    expect(set.has('clear')).toBe(false);
  });

  it('rejects invalid or clashing names', () => {
    expect(() => new CommandSet({ group: 'Music' })).toThrow(/Invalid command name/);
    expect(() => new CommandSet({ names: { play: 'has space' } })).toThrow(/Invalid command name/);
    expect(() => new CommandSet({ names: { play: 'skip' } })).toThrow(/Duplicate/);
  });
});
