import { bindSegmentShortcuts } from "./segmentShortcuts";

function setup({ modal = false } = {}) {
  const page = {
    querySelector: jest.fn(() => (modal ? {} : null)),
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
  };
  const run = jest.fn();
  const unbind = bindSegmentShortcuts(page, run);
  const [, listener] = page.addEventListener.mock.calls[0];
  const press = (options) => {
    const event = {
      preventDefault: jest.fn(),
      stopPropagation: jest.fn(),
      ...options,
    };
    listener(event);
    return event;
  };
  return { page, press, listener, run, unbind };
}

test.each([
  [{ code: "Space" }, "toggle"],
  [{ key: " " }, "toggle"],
  [{ key: "Enter" }, "slow"],
  [{ code: "Enter" }, "slow"],
  [{ code: "NumpadEnter" }, "slow"],
])("routes %j to %s and suppresses default playback", (key, action) => {
  const { press, run } = setup();
  const event = press(key);
  expect(run).toHaveBeenCalledTimes(1);
  expect(run).toHaveBeenCalledWith(action);
  expect(event.preventDefault).toHaveBeenCalled();
  expect(event.stopPropagation).toHaveBeenCalled();
});

test.each([
  ["Space", "toggle"],
  ["Enter", "slow"],
])("holding %s only triggers one action", (code, action) => {
  const { press, run } = setup();
  press({ code });
  press({ code, repeat: true });
  expect(run).toHaveBeenCalledTimes(1);
  expect(run).toHaveBeenCalledWith(action);
});

test.each([
  { key: "a" },
  { key: "Enter", target: { isContentEditable: true } },
  { key: " ", target: { closest: () => ({}) } },
  { key: "Enter", isComposing: true },
  { key: "Enter", defaultPrevented: true },
  { key: " ", ctrlKey: true },
])("leaves unrelated or reserved events alone: %j", (key) => {
  const { press, run } = setup();
  expect(press(key).preventDefault).not.toHaveBeenCalled();
  expect(run).not.toHaveBeenCalled();
});

test("shortcuts stay inactive in dialogs and are removed on exit", () => {
  const { page, press, listener, run, unbind } = setup({ modal: true });
  press({ key: "Enter" });
  press({ key: " " });
  expect(run).not.toHaveBeenCalled();
  unbind();
  expect(page.removeEventListener).toHaveBeenCalledWith(
    "keydown",
    listener,
    true,
  );
});
