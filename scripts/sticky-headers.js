const DEFAULT_TOP_OFFSET = 69;

function getTopOffset() {
  const header = document.querySelector('.app-header');
  const headerHeight = header?.getBoundingClientRect?.().height;
  if (Number.isFinite(headerHeight) && headerHeight > 0) return headerHeight;

  const raw = window
    .getComputedStyle(document.documentElement)
    .getPropertyValue('--app-header-height');
  const value = parseFloat(raw);
  return Number.isFinite(value) ? value : DEFAULT_TOP_OFFSET;
}

export function updateStuckHeaders() {
  const offset = getTopOffset();
  document.querySelectorAll('.sec-head').forEach(head => {
    const card = head.closest('.sec-card');
    if (!card) return;
    const headRect = head.getBoundingClientRect();
    const cardRect = card.getBoundingClientRect();
    const stuck = headRect.top <= offset + 1 && cardRect.bottom > offset + 1;
    head.classList.toggle('is-stuck', stuck);
  });
}

export function initStickyHeaders() {
  let scheduled = false;
  const schedule = () => {
    if (scheduled) return;
    scheduled = true;
    const run = () => {
      scheduled = false;
      updateStuckHeaders();
    };
    if (typeof window.requestAnimationFrame === 'function') window.requestAnimationFrame(run);
    else setTimeout(run, 0);
  };
  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule);
  updateStuckHeaders();
}
