import { contextBridge, ipcRenderer } from 'electron';
import type { ICallState, TCallAction, TCallDeviceState } from '~/types';

export function installCallTracking(
  sendState: (state: ICallState | null) => void,
  onAction: (callback: (action: TCallAction) => void) => void,
) {
  if (typeof MediaDevices === 'undefined' || typeof MediaStreamTrack === 'undefined') return;

  type Kind = 'audio' | 'video';

  const END_DELAY_MS = 2000;
  const refs = new Set<WeakRef<MediaStreamTrack>>();
  const tracked = new WeakSet<MediaStreamTrack>();
  const collected = new FinalizationRegistry<WeakRef<MediaStreamTrack>>((ref) => {
    refs.delete(ref);
    sync();
  });
  const used = { audio: false, video: false };
  const reported: Record<Kind, boolean | undefined> = { audio: undefined, video: undefined };
  const handlers = new Map<string, MediaSessionActionHandler>();
  const toggleActions: Record<Kind, string> = { audio: 'togglemicrophone', video: 'togglecamera' };
  let endTimer: ReturnType<typeof setTimeout> | null = null;
  let lastSent = 'null';

  function liveTracks(kind?: Kind): MediaStreamTrack[] {
    const live: MediaStreamTrack[] = [];
    for (const ref of refs) {
      const track = ref.deref();
      if (track?.readyState === 'live' && (!kind || track.kind === kind)) live.push(track);
    }
    return live;
  }

  function deviceState(kind: Kind): TCallDeviceState {
    const tracks = liveTracks(kind);
    const isOn = tracks.some((track) => track.enabled);
    if (handlers.has(toggleActions[kind])) {
      return (reported[kind] ?? isOn) ? 'on' : 'off';
    }
    if (tracks.length === 0) return 'unavailable';
    return isOn ? 'on' : 'off';
  }

  function send(state: ICallState | null) {
    const serialized = JSON.stringify(state);
    if (serialized === lastSent) return;
    lastSent = serialized;
    sendState(state);
  }

  function sync() {
    if (liveTracks().length === 0) {
      if (endTimer === null && (used.audio || used.video)) {
        endTimer = setTimeout(() => {
          endTimer = null;
          used.audio = false;
          used.video = false;
          send(null);
        }, END_DELAY_MS);
      }
      return;
    }

    if (endTimer !== null) {
      clearTimeout(endTimer);
      endTimer = null;
    }

    if (used.audio && used.video) {
      send({ microphone: deviceState('audio'), camera: deviceState('video') });
    }
  }

  function track(mediaTrack: MediaStreamTrack) {
    if (tracked.has(mediaTrack) || mediaTrack.getSettings().displaySurface) return;
    const ref = new WeakRef(mediaTrack);
    tracked.add(mediaTrack);
    refs.add(ref);
    collected.register(mediaTrack, ref);
    used[mediaTrack.kind as Kind] = true;
    mediaTrack.addEventListener('ended', sync);
  }

  const { getUserMedia } = MediaDevices.prototype;
  const { stop, clone } = MediaStreamTrack.prototype;
  const { clone: cloneStream } = MediaStream.prototype;

  Object.assign(MediaDevices.prototype, {
    async getUserMedia(this: MediaDevices, ...args: [MediaStreamConstraints?]) {
      const stream = await getUserMedia.apply(this, args);
      stream.getTracks().forEach(track);
      sync();
      return stream;
    },
  });

  Object.assign(MediaStreamTrack.prototype, {
    stop(this: MediaStreamTrack) {
      stop.call(this);
      if (tracked.has(this)) sync();
    },
    clone(this: MediaStreamTrack) {
      const copy = clone.call(this);
      if (tracked.has(this)) {
        track(copy);
        sync();
      }
      return copy;
    },
  });

  Object.assign(MediaStream.prototype, {
    clone(this: MediaStream) {
      const isTracked = this.getTracks().some((mediaTrack) => tracked.has(mediaTrack));
      const copy = cloneStream.call(this);
      if (isTracked) {
        copy.getTracks().forEach(track);
        sync();
      }
      return copy;
    },
  });

  const enabled = Object.getOwnPropertyDescriptor(MediaStreamTrack.prototype, 'enabled');
  if (enabled?.set) {
    const setEnabled = enabled.set;
    Object.defineProperty(MediaStreamTrack.prototype, 'enabled', {
      ...enabled,
      set(this: MediaStreamTrack, value: boolean) {
        setEnabled.call(this, value);
        if (tracked.has(this)) sync();
      },
    });
  }

  if (typeof MediaSession !== 'undefined') {
    const { setActionHandler } = MediaSession.prototype;
    const native = MediaSession.prototype as unknown as Record<
      'setMicrophoneActive' | 'setCameraActive',
      ((active: boolean) => unknown) | undefined
    >;
    const { setMicrophoneActive, setCameraActive } = native;

    Object.assign(MediaSession.prototype, {
      setActionHandler(
        this: MediaSession,
        action: MediaSessionAction,
        handler: MediaSessionActionHandler | null,
      ) {
        setActionHandler.call(this, action, handler);
        if (!Object.values(toggleActions).includes(action)) return;
        if (handler) handlers.set(action, handler);
        else handlers.delete(action);
        sync();
      },
    });

    if (setMicrophoneActive) {
      native.setMicrophoneActive = function setMicrophoneActiveTracked(active) {
        const result = setMicrophoneActive.call(this, active);
        reported.audio = Boolean(active);
        sync();
        return result;
      };
    }

    if (setCameraActive) {
      native.setCameraActive = function setCameraActiveTracked(active) {
        const result = setCameraActive.call(this, active);
        reported.video = Boolean(active);
        sync();
        return result;
      };
    }
  }

  onAction((action) => {
    const kind = action === 'toggleMicrophone' ? 'audio' : 'video';
    const isOn = deviceState(kind) === 'on';
    const toggleAction = toggleActions[kind];
    const handler = handlers.get(toggleAction);

    if (handler) {
      const details = { action: toggleAction, isActivating: !isOn };
      handler(details as unknown as MediaSessionActionDetails);
      return;
    }

    for (const mediaTrack of liveTracks(kind)) {
      mediaTrack.enabled = !isOn;
    }
  });
}

export function iniCall() {
  contextBridge.executeInMainWorld({
    func: installCallTracking,
    args: [
      (state: ICallState | null) => {
        ipcRenderer.send('media:call-state', { state });
      },
      (callback: (action: TCallAction) => void) => {
        ipcRenderer.on(
          'media:perform-call-action',
          (_event, { action }: { action: TCallAction }) => {
            callback(action);
          },
        );
      },
    ],
  });
}
