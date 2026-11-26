import {
  ApplicationCommandOptionType,
  ApplicationCommandType,
  InteractionContextType,
  type APIApplicationCommandBasicOption,
  type APIApplicationCommandSubcommandOption,
  type RESTPostAPIChatInputApplicationCommandsJSONBody,
} from 'discord.js';
import type { MusicPlayerOptions } from '../options.js';
import type { CommandKey } from '../types.js';

type CommandOptions = NonNullable<MusicPlayerOptions['commands']>;

interface CommandSpec {
  description: string;
  options?: APIApplicationCommandBasicOption[];
}

export const COMMAND_SPECS: Record<CommandKey, CommandSpec> = {
  play: {
    description: 'Play a song or playlist from a URL or search query',
    options: [
      {
        type: ApplicationCommandOptionType.String,
        name: 'query',
        description: 'URL or search terms',
        required: true,
        autocomplete: true,
      },
      {
        type: ApplicationCommandOptionType.Boolean,
        name: 'next',
        description: 'Put it at the front of the queue',
      },
    ],
  },
  skip: {
    description: 'Skip the current song',
    options: [
      {
        type: ApplicationCommandOptionType.Integer,
        name: 'to',
        description: 'Jump to this queue position',
        min_value: 1,
      },
    ],
  },
  stop: { description: 'Stop playback and clear the queue' },
  pause: { description: 'Pause playback' },
  resume: { description: 'Resume playback' },
  queue: {
    description: 'Show the queue',
    options: [{ type: ApplicationCommandOptionType.Integer, name: 'page', description: 'Page number', min_value: 1 }],
  },
  nowplaying: { description: 'Show the current song' },
  volume: {
    description: 'Show or set the volume',
    options: [
      {
        type: ApplicationCommandOptionType.Integer,
        name: 'level',
        description: 'Volume in percent (0-200)',
        min_value: 0,
        max_value: 200,
      },
    ],
  },
  loop: {
    description: 'Set the loop mode',
    options: [
      {
        type: ApplicationCommandOptionType.String,
        name: 'mode',
        description: 'Loop mode (cycles when omitted)',
        choices: [
          { name: 'Off', value: 'off' },
          { name: 'Track', value: 'track' },
          { name: 'Queue', value: 'queue' },
        ],
      },
    ],
  },
  shuffle: { description: 'Shuffle the queue' },
  remove: {
    description: 'Remove a song from the queue',
    options: [
      {
        type: ApplicationCommandOptionType.Integer,
        name: 'position',
        description: 'Queue position',
        min_value: 1,
        required: true,
      },
    ],
  },
  clear: { description: 'Clear the queue (keeps the current song)' },
  leave: { description: 'Disconnect from the voice channel' },
};

export const COMMAND_KEYS = Object.keys(COMMAND_SPECS) as CommandKey[];

const NAME = /^[-_\p{L}\p{N}]{1,32}$/u;

/** Builds command JSON and maps incoming interactions back to command keys. */
export class CommandSet {
  readonly keys: CommandKey[];
  readonly group: string | undefined;
  private readonly nameToKey = new Map<string, CommandKey>();
  private readonly keyToName = new Map<CommandKey, string>();

  constructor(options: CommandOptions = {}) {
    const disabled = new Set(options.disabled ?? []);
    this.keys = COMMAND_KEYS.filter((k) => !disabled.has(k));
    this.group = options.group;
    if (this.group !== undefined) assertName(this.group);
    for (const key of this.keys) {
      const name = options.names?.[key] ?? key;
      assertName(name);
      if (this.nameToKey.has(name)) throw new Error(`Duplicate command name "${name}"`);
      this.nameToKey.set(name, key);
      this.keyToName.set(key, name);
    }
  }

  has(key: CommandKey): boolean {
    return this.keyToName.has(key);
  }

  /** User-facing invocation, e.g. `/play` or `/music play`. */
  mention(key: CommandKey): string {
    const name = this.keyToName.get(key) ?? key;
    return this.group ? `/${this.group} ${name}` : `/${name}`;
  }

  /** Resolve a chat input command (name + optional subcommand) to a command key. */
  resolve(commandName: string, subcommand: string | null): CommandKey | null {
    if (this.group !== undefined) {
      return commandName === this.group && subcommand ? (this.nameToKey.get(subcommand) ?? null) : null;
    }
    return this.nameToKey.get(commandName) ?? null;
  }

  toJSON(): RESTPostAPIChatInputApplicationCommandsJSONBody[] {
    const base = {
      type: ApplicationCommandType.ChatInput as const,
      contexts: [InteractionContextType.Guild],
    };
    if (this.group !== undefined) {
      const options: APIApplicationCommandSubcommandOption[] = this.keys.map((key) => ({
        type: ApplicationCommandOptionType.Subcommand,
        name: this.keyToName.get(key)!,
        description: COMMAND_SPECS[key].description,
        options: COMMAND_SPECS[key].options,
      }));
      return [{ ...base, name: this.group, description: 'Music player', options }];
    }
    return this.keys.map((key) => ({
      ...base,
      name: this.keyToName.get(key)!,
      description: COMMAND_SPECS[key].description,
      options: COMMAND_SPECS[key].options,
    }));
  }
}

function assertName(name: string) {
  if (!NAME.test(name) || name !== name.toLowerCase()) {
    throw new Error(`Invalid command name "${name}": 1-32 lowercase letters, digits, "-" or "_"`);
  }
}
