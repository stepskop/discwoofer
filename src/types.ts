/** Where a track comes from. */
export type Platform = 'youtube' | 'soundcloud' | 'spotify';

/** Platforms audio can be streamed from. */
export type AudioSource = 'youtube' | 'soundcloud';

export interface Track {
  /** Unique id of this queue entry, assigned when queued. */
  uid?: string;
  title: string;
  url: string;
  author?: string;
  /** Duration in seconds. `undefined` for live or unknown. */
  duration?: number;
  thumbnail?: string;
  isLive?: boolean;
  platform: Platform;
  requestedBy?: Requester;
}

export interface Requester {
  id: string;
  name: string;
}

export interface PlaylistInfo {
  title: string;
  url: string;
  thumbnail?: string;
  author?: string;
}

export interface ResolveResult {
  tracks: Track[];
  /** Present when the input was a playlist or album. */
  playlist?: PlaylistInfo;
}

export type LoopMode = 'off' | 'track' | 'queue';

export type CommandKey =
  | 'play'
  | 'skip'
  | 'stop'
  | 'pause'
  | 'resume'
  | 'queue'
  | 'nowplaying'
  | 'volume'
  | 'loop'
  | 'shuffle'
  | 'remove'
  | 'clear'
  | 'leave';
