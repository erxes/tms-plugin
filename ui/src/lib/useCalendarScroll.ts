import { useEffect, useState } from 'react';

/** The first column stays pinned. Keep the chosen day in the visible part of the grid. */
const revealDay = (grid: HTMLElement | null, date: string) => {
  const selected = grid?.querySelector(`thead [data-date="${date}"]`);
  const corner = grid?.querySelector('th');

  if (!grid || !selected || !corner) return;

  const cell = selected.getBoundingClientRect();
  const left = corner.getBoundingClientRect().right;
  const right = grid.getBoundingClientRect().right;
  grid.scrollLeft += (cell.left + cell.right - left - right) / 2;
};

/** Some browsers already turn Shift + wheel into deltaX. Others send the vertical delta. */
const wheelAcross = (grid: HTMLElement, event: WheelEvent) => {
  if (!event.shiftKey || event.ctrlKey || event.metaKey || event.deltaX || !event.deltaY) return;

  if (grid.scrollWidth <= grid.clientWidth) return;

  event.preventDefault();

  const unit =
    event.deltaMode === WheelEvent.DOM_DELTA_PAGE
      ? grid.clientWidth
      : event.deltaMode === WheelEvent.DOM_DELTA_LINE
        ? 16
        : 1;

  grid.scrollLeft += event.deltaY * unit;
};

const listen = (grid: HTMLElement) => {
  const wheel = (event: WheelEvent) => wheelAcross(grid, event);

  const drag = (event: PointerEvent) => {
    if (
      grid.scrollWidth <= grid.clientWidth ||
      event.button !== 0 ||
      event.pointerType !== 'mouse' ||
      !(event.target instanceof Element) ||
      !event.target.closest('td:empty')
    )
      return;
    const start = grid.scrollLeft + event.clientX;
    grid.setPointerCapture(event.pointerId);

    const move = (pointer: PointerEvent) => {
      grid.scrollLeft = start - pointer.clientX;
    };

    grid.addEventListener('pointermove', move);
    grid.addEventListener(
      'lostpointercapture',
      () => grid.removeEventListener('pointermove', move),
      { once: true },
    );
  };

  grid.addEventListener('wheel', wheel, { passive: false });
  grid.addEventListener('pointerdown', drag);

  return () => {
    grid.removeEventListener('wheel', wheel);
    grid.removeEventListener('pointerdown', drag);
  };
};

export const useCalendarScroll = (date: string | undefined, select: (day: string) => void) => {
  const [grid, setGrid] = useState<HTMLElement | null>(null);
  useEffect(() => (grid ? listen(grid) : undefined), [grid]);
  useEffect(() => {
    if (date) revealDay(grid, date);
  }, [grid, date]);

  return {
    setGrid,
    choose: (day: string) => {
      if (day === date) revealDay(grid, date);
      else select(day);
    },
  };
};
