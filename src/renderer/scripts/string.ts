export function renderHighlighted(
  el: HTMLElement,
  str: string,
  ranges: Array<[number, number]> = [],
) {
  const sortedRanges = [...ranges].sort((a, b) => a[0] - b[0]);
  const nodes: Node[] = [];
  let cursor = 0;

  for (const [rawStart, rawEnd] of sortedRanges) {
    const start = Math.max(cursor, Math.min(rawStart, str.length));
    const end = Math.max(start, Math.min(rawEnd, str.length));
    if (start > cursor) nodes.push(document.createTextNode(str.slice(cursor, start)));
    if (end > start) {
      const mark = document.createElement('mark');
      mark.textContent = str.slice(start, end);
      nodes.push(mark);
    }
    cursor = end;
  }

  if (cursor < str.length) nodes.push(document.createTextNode(str.slice(cursor)));
  el.replaceChildren(...nodes);
}

export function animateString(el: HTMLElement, tmout = 2000): () => void {
  const elContainer = el.parentElement;
  if (!elContainer) {
    throw new Error('No element container found');
  }

  let cancelled = false;
  let pendingTimer: NodeJS.Timeout | null = null;

  const cleanup = () => {
    cancelled = true;
    if (pendingTimer) {
      clearTimeout(pendingTimer);
      pendingTimer = null;
    }
    el.removeEventListener('transitionend', onTransitionEnd);
    el.style.transition = '';
    el.style.transform = '';
  };

  const onTransitionEnd = () => {
    if (cancelled) return;

    el.removeEventListener('transitionend', onTransitionEnd);

    // Esperar 4 segundos al final y volver al principio con animacion
    pendingTimer = setTimeout(() => {
      if (cancelled) return;

      const spanWidth = el.scrollWidth;
      const containerWidth = elContainer.clientWidth;
      const distance = spanWidth - containerWidth;
      const duration = distance * 15; // ms por pixel

      // Vuelta al principio animada con easing
      el.style.transition = `transform ${duration}ms cubic-bezier(0.42, 0, 0.58, 1)`;
      el.style.transform = `translateX(0px)`;
      el.addEventListener('transitionend', onReturnEnd);
    }, 4000);
  };

  const onReturnEnd = () => {
    if (cancelled) return;

    el.removeEventListener('transitionend', onReturnEnd);
    // Fin del ciclo: se detiene aqui
  };

  // Iniciar ciclo
  pendingTimer = setTimeout(() => {
    if (cancelled) return;

    const spanWidth = el.scrollWidth;
    const containerWidth = elContainer.clientWidth;

    if (spanWidth > containerWidth) {
      const distance = spanWidth - containerWidth;
      const duration = distance * 15;

      el.style.transition = `transform ${duration}ms cubic-bezier(0.42, 0, 0.58, 1)`;
      el.style.transform = `translateX(-${distance}px)`;
      el.addEventListener('transitionend', onTransitionEnd);
    }
  }, tmout);

  return cleanup;
}
