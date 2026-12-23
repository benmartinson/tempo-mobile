export type SegmentAction = "toggle" | "slow";

export function bindSegmentShortcuts(
  page: Document,
  run: (action: SegmentAction) => void,
) {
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
      page.querySelector('[aria-modal="true"], [role="dialog"]')
    )
      return;

    // Capture before the focused replay surface can treat Space or Return as a click.
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat) run(slow ? "slow" : "toggle");
  };
  page.addEventListener("keydown", onKeyDown, true);
  return () => page.removeEventListener("keydown", onKeyDown, true);
}
