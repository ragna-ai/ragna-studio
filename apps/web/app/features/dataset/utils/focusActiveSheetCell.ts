import { nextTick } from 'vue';

export function focusActiveSheetCell(grid: HTMLElement | null) {
  nextTick(() => {
    const cell = grid?.querySelector<HTMLElement>(
      '[role="gridcell"][tabindex="0"]',
    );
    if (!cell) {
      return;
    }
    cell.focus({ preventScroll: true });
    cell.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  });
}
