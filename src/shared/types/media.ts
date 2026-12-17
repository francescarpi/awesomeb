import type { TTabId } from '~/types';

export interface IMediaSession {
  tabId: TTabId;
  favicon: string | null;
  startedAt: number;
  playbackState: MediaSessionPlaybackState;
  title: string;
  artist: string;
  album: string;
  muted: boolean;
}

export type TMediaAction = 'play' | 'pause' | 'toggleMute';

export type TCallDeviceState = 'on' | 'off' | 'unavailable';

export interface ICallState {
  microphone: TCallDeviceState;
  camera: TCallDeviceState;
}

export interface ICall extends ICallState {
  tabId: TTabId;
  title: string;
  favicon: string | null;
}

export type TCallAction = 'toggleMicrophone' | 'toggleCamera';
