export type SegmentAction = "toggle" | "slow";

const dialogSelector = '[aria-modal="true"], [role="dialog"]';

export function bindSegmentShortcuts(
  page: Document,
  run: (action: SegmentAction) => void,
) {
  const onClick = (event: MouseEvent) => {
    // Keyboard and assistive-technology clicks have no click count. Keep their focus.
    if (event.detail === 0) return;
    const button = page.activeElement;
    if (
      button instanceof HTMLElement &&
      button.matches('button, [role="button"]') &&
      button.contains(event.target as Node) &&
      button.closest("#video-practice") &&
      !button.closest(dialogSelector)
    ) {
      button.blur();
    }
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (
      event.defaultPrevented ||
      event.isComposing ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey
    )
      return;

    const toggle = event.code === "Space" || event.key === " ";
    const slow =
      event.key === "Enter" ||
      event.code === "Enter" ||
      event.code === "NumpadEnter";
    if (!toggle && !slow) return;

    const target = event.target as HTMLElement | null;
    if (
      target?.isContentEditable ||
      target?.closest?.(
        'input, textarea, select, button:not(#segment-replay-surface), a, [role="textbox"], [role="slider"], [role="button"]:not(#segment-replay-surface)',
      ) ||
      page.querySelector(dialogSelector)
    )
      return;

    // Capture before the focused replay surface can treat Space or Return as a click.
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat) run(slow ? "slow" : "toggle");
  };
  page.addEventListener("keydown", onKeyDown, true);
  // React Native Web stops click propagation at the pressed control.
  page.addEventListener("click", onClick, true);
  return () => {
    page.removeEventListener("keydown", onKeyDown, true);
    page.removeEventListener("click", onClick, true);
  };
}
