const HOLD_DELAY = 500;

let timer: ReturnType<typeof setTimeout> | undefined;
let held = false;

export function startHold(onHold: () => void) {
  cancelHold();
  held = false;
  timer = setTimeout(() => {
    held = true;
    onHold();
  }, HOLD_DELAY);
}

export function cancelHold() {
  clearTimeout(timer);
}

export function consumeHold(): boolean {
  const wasHeld = held;
  held = false;
  return wasHeld;
}
