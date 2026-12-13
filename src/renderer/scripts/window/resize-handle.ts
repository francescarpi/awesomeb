interface IResizeHandleOptions {
  resizingClass: () => string;
  begin: (event: PointerEvent) => boolean;
  value: (event: PointerEvent) => number | null;
  apply: (value: number) => void;
  reset: () => void;
}

export function initResizeHandle(handle: HTMLElement, options: IResizeHandleOptions) {
  let pointerId: number | null = null;
  let activeClass: string | null = null;
  let pending: number | null = null;
  let frame: number | null = null;

  const flush = () => {
    frame = null;
    if (pending === null) {
      return;
    }
    options.apply(pending);
    pending = null;
  };

  const schedule = (value: number) => {
    pending = value;
    if (frame === null) {
      frame = requestAnimationFrame(flush);
    }
  };

  const stop = () => {
    if (pointerId === null) {
      return;
    }
    if (handle.hasPointerCapture(pointerId)) {
      handle.releasePointerCapture(pointerId);
    }
    pointerId = null;
    if (frame !== null) {
      cancelAnimationFrame(frame);
    }
    flush();
    if (activeClass) {
      document.documentElement.classList.remove(activeClass);
      activeClass = null;
    }
  };

  handle.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || event.detail > 1 || !options.begin(event)) {
      return;
    }
    event.preventDefault();
    pointerId = event.pointerId;
    activeClass = options.resizingClass();
    handle.setPointerCapture(event.pointerId);
    document.documentElement.classList.add(activeClass);
  });

  handle.addEventListener('pointermove', (event) => {
    if (event.pointerId !== pointerId) {
      return;
    }
    if ((event.buttons & 1) === 0) {
      stop();
      return;
    }
    const value = options.value(event);
    if (value === null) {
      stop();
      return;
    }
    schedule(value);
  });

  handle.addEventListener('pointerup', stop);
  handle.addEventListener('pointercancel', stop);
  handle.addEventListener('lostpointercapture', stop);
  window.addEventListener('blur', stop);

  handle.addEventListener('dblclick', () => {
    stop();
    options.reset();
  });

  return { stop };
}
