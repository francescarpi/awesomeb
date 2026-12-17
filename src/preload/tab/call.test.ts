import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { TCallAction } from '~/types';

vi.mock('electron', () => ({ contextBridge: {}, ipcRenderer: {} }));

import { installCallTracking } from './call';

function createEnvironment() {
  class FakeTrack extends EventTarget {
    readyState = 'live';
    private _enabled = true;
    constructor(
      readonly kind: string,
      private readonly settings: object = {},
    ) {
      super();
    }
    get enabled() {
      return this._enabled;
    }
    set enabled(value: boolean) {
      this._enabled = value;
    }
    getSettings() {
      return this.settings;
    }
    stop() {
      this.readyState = 'ended';
    }
    clone() {
      return new FakeTrack(this.kind, this.settings);
    }
  }

  class FakeStream {
    constructor(readonly tracks: FakeTrack[]) {}
    getTracks() {
      return this.tracks;
    }
    clone() {
      return new FakeStream(this.tracks.map((t) => new FakeTrack(t.kind)));
    }
  }

  class FakeDevices {
    next: FakeTrack[] = [];
    async getUserMedia() {
      return new FakeStream(this.next);
    }
  }

  class FakeSession {
    setActionHandler(_action: string, _handler: unknown) {}
    setMicrophoneActive(_active: boolean) {}
    setCameraActive(_active: boolean) {}
  }

  vi.stubGlobal('MediaStreamTrack', FakeTrack);
  vi.stubGlobal('MediaStream', FakeStream);
  vi.stubGlobal('MediaDevices', FakeDevices);
  vi.stubGlobal('MediaSession', FakeSession);

  const sendState = vi.fn();
  let perform!: (action: TCallAction) => void;
  installCallTracking(sendState, (callback) => {
    perform = callback;
  });

  const devices = new FakeDevices();
  const capture = (...tracks: FakeTrack[]) => {
    devices.next = tracks;
    return devices.getUserMedia();
  };

  return { FakeTrack, capture, perform, sendState, session: new FakeSession() };
}

describe('installCallTracking', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  test('reports a call only once both microphone and camera have been used', async () => {
    const { FakeTrack, capture, sendState } = createEnvironment();

    await capture(new FakeTrack('audio'));
    expect(sendState).not.toHaveBeenCalled();

    await capture(new FakeTrack('video'));
    expect(sendState).toHaveBeenCalledExactlyOnceWith({ microphone: 'on', camera: 'on' });
  });

  test('ignores captured screens', async () => {
    const { FakeTrack, capture, sendState } = createEnvironment();

    await capture(new FakeTrack('audio'), new FakeTrack('video', { displaySurface: 'monitor' }));

    expect(sendState).not.toHaveBeenCalled();
  });

  test('keeps the call while one device is live and ends it once both stop', async () => {
    const { FakeTrack, capture, sendState } = createEnvironment();
    const audio = new FakeTrack('audio');
    const video = new FakeTrack('video');
    await capture(audio, video);

    video.stop();
    vi.runAllTimers();
    expect(sendState).toHaveBeenLastCalledWith({ microphone: 'on', camera: 'unavailable' });

    audio.stop();
    vi.runAllTimers();
    expect(sendState).toHaveBeenLastCalledWith(null);
  });

  test('survives a device switch that briefly stops every track', async () => {
    const { FakeTrack, capture, sendState } = createEnvironment();
    const audio = new FakeTrack('audio');
    const video = new FakeTrack('video');
    await capture(audio, video);
    video.stop();
    audio.stop();
    await capture(new FakeTrack('audio'));
    vi.runAllTimers();

    expect(sendState).not.toHaveBeenCalledWith(null);
  });

  test('keeps the call while a cloned track is live', async () => {
    const { FakeTrack, capture, sendState } = createEnvironment();
    const audio = new FakeTrack('audio');
    const video = new FakeTrack('video');
    await capture(audio, video);
    const copy = audio.clone();
    audio.stop();
    video.stop();
    vi.runAllTimers();
    expect(sendState).not.toHaveBeenCalledWith(null);

    copy.stop();
    vi.runAllTimers();
    expect(sendState).toHaveBeenLastCalledWith(null);
  });

  test('toggles the tracks when the site has no handlers', async () => {
    const { FakeTrack, capture, perform, sendState } = createEnvironment();
    const audio = new FakeTrack('audio');
    await capture(audio, new FakeTrack('video'));

    perform('toggleMicrophone');
    expect(audio.enabled).toBe(false);
    expect(sendState).toHaveBeenLastCalledWith({ microphone: 'off', camera: 'on' });

    perform('toggleMicrophone');
    expect(audio.enabled).toBe(true);
  });

  test('delegates to the handlers of the site and trusts the state it reports', async () => {
    const { FakeTrack, capture, perform, sendState, session } = createEnvironment();
    const handler = vi.fn(() => session.setMicrophoneActive(false));
    const audio = new FakeTrack('audio');
    session.setActionHandler('togglemicrophone', handler);
    await capture(audio, new FakeTrack('video'));

    perform('toggleMicrophone');

    expect(handler).toHaveBeenCalledWith({ action: 'togglemicrophone', isActivating: false });
    expect(audio.enabled).toBe(true);
    expect(sendState).toHaveBeenLastCalledWith({ microphone: 'off', camera: 'on' });
  });
});
