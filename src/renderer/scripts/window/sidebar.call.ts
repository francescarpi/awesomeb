import { btnIcon, favicon, h, Renderer, type VNode } from '#/scripts';
import Mic from '#/icons/mic.svg?raw';
import MicOff from '#/icons/mic-off.svg?raw';
import Camera from '#/icons/camera.svg?raw';
import CameraOff from '#/icons/camera-off.svg?raw';
import type { ICall, TCallDeviceState, TWindowId } from '~/types';

function deviceButton(
  state: TCallDeviceState,
  [iconOn, iconOff]: [string, string],
  onClick: () => void,
): VNode {
  return btnIcon(state === 'on' ? iconOn : iconOff, {
    classNames: ['text-white'],
    size: 5,
    disabled: state === 'unavailable',
    onClick,
  });
}

export function renderCall(winId: TWindowId, renderer: Renderer, call: ICall | null) {
  if (!call) {
    renderer.update(h('div', {}));
    return;
  }

  const { tabId } = call;

  renderer.update(
    h(
      'div',
      {
        class:
          'bg-white/30 rounded mx-2 mb-1.5 px-2 py-1 flex items-center justify-between gap-2 select-none group-[.collapsed]/sidebar:flex-col group-[.collapsed]/sidebar:px-0',
        style: 'app-region: no-drag',
      },
      h(
        'div',
        {
          class: 'flex cursor-pointer hover:opacity-70',
          'data-tooltip': call.title.replace(/\s+/g, ' '),
          'data-tooltip-position': 'sidebar-end',
          onclick: () => abCommands.perform(winId, 'select-tab', { tabId }),
        },
        favicon(call.favicon, 'w-4 h-4'),
      ),
      h(
        'div',
        { class: 'flex items-center gap-2 group-[.collapsed]/sidebar:flex-col' },
        deviceButton(call.microphone, [Mic, MicOff], () =>
          abMedia.callAction(winId, tabId, 'toggleMicrophone'),
        ),
        deviceButton(call.camera, [Camera, CameraOff], () =>
          abMedia.callAction(winId, tabId, 'toggleCamera'),
        ),
      ),
    ),
  );
}
