/** @jest-environment jsdom */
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

describe("practice button focus", () => {
  let run, unbind;
  beforeEach(() => {
    document.body.innerHTML = `
      <div id="video-practice">
        <button><span>Next segment</span></button>
        <div role="button" tabindex="0"><span>Save</span></div>
        <input />
      </div>
      <button id="outside">Outside practice</button>
    `;
    run = jest.fn();
    unbind = bindSegmentShortcuts(document, run);
  });

  afterEach(() => {
    unbind();
    document.body.replaceChildren();
  });

  const pressKey = (key) =>
    document.activeElement.dispatchEvent(
      new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
    );

  test.each(["button", '[role="button"]'])(
    "a pointer click on a nested icon in %s leaves playback shortcuts available",
    (selector) => {
      const button = document.querySelector(selector);
      const onPress = jest.fn((event) => event.stopPropagation());
      button.addEventListener("click", onPress);
      button.focus();
      button.firstElementChild.dispatchEvent(
        new MouseEvent("click", { detail: 1, bubbles: true }),
      );
      expect(onPress).toHaveBeenCalledTimes(1);
      expect(document.activeElement).not.toBe(button);
      pressKey(" ");
      pressKey("Enter");
      expect(run.mock.calls).toEqual([["toggle"], ["slow"]]);
    },
  );

  test("keyboard focus stays on the button and retains Space and Enter", () => {
    const button = document.querySelector("button");
    button.focus();
    button.click();
    expect(document.activeElement).toBe(button);
    expect(pressKey(" ")).toBe(true);
    expect(pressKey("Enter")).toBe(true);
    expect(run).not.toHaveBeenCalled();
  });

  test.each(["input", "#outside", "dialog", "after unbind"])(
    "keeps pointer focus for %s",
    (target) => {
      if (target === "after unbind") unbind();
      if (target === "dialog") {
        document
          .querySelector("#video-practice")
          .setAttribute("role", "dialog");
      }
      const control = document.querySelector(
        target === "input" || target === "#outside" ? target : "button",
      );
      control.focus();
      control.dispatchEvent(
        new MouseEvent("click", { detail: 1, bubbles: true }),
      );
      expect(document.activeElement).toBe(control);
    },
  );
});
