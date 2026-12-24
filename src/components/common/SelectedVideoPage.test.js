/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import SelectedVideoPage from "./SelectedVideoPage";

let mockPlayer, mockPractice;
const mockState = {
  currentVideo: {
    currentSentence: 0,
    sentences: [
      { index: 0, start: 10, end: 15 },
      { index: 1, start: 16, end: 20 },
    ],
  },
};
const mockDispatch = jest.fn((action) => {
  if (action.type === "SET_CURRENT_SENTENCE") {
    mockState.currentVideo.currentSentence = action.payload;
  }
});

jest.mock("react-redux", () => ({
  useSelector: (select) => select(mockState),
  useDispatch: () => mockDispatch,
}));
jest.mock("../../../utils/supabase", () => ({
  useSupabaseWithClerk: () => null,
}));
jest.mock("./WordExamples", () => ({
  useVideoPractice: () => ({
    playerHeight: 520,
    setNavOffset: jest.fn(),
    primaryPlayer: {},
    examplePlayer: {},
  }),
}));
jest.mock("react-native", () => ({
  Platform: { OS: "web" },
  StyleSheet: { create: (styles) => styles },
  AppState: { addEventListener: () => ({ remove() {} }) },
  View: ({ children }) => children,
  Pressable: () => null,
}));
jest.mock("./YouTubePlayer", () => (props) => {
  mockPlayer = props;
  return null;
});
jest.mock("../shadow/ShadowTab", () => (props) => {
  mockPractice = props;
  return props.videoPlayer;
});

let root;
beforeEach(() => {
  jest.useFakeTimers();
  global.IS_REACT_ACT_ENVIRONMENT = true;
  mockState.currentVideo.currentSentence = 0;
  mockDispatch.mockClear();
  root = createRoot(document.createElement("div"));
  act(() => root.render(<SelectedVideoPage />));
});

afterEach(() => {
  act(() => root.unmount());
  delete global.IS_REACT_ACT_ENVIRONMENT;
  jest.useRealTimers();
});

function report(time) {
  act(() => {
    jest.advanceTimersByTime(100);
    mockPlayer.setTime(time);
  });
}

test("the first playing event reaches the transcript even just after cueing", () => {
  act(() => mockPlayer.onPlayingStateChange(false));
  act(() => mockPlayer.onPlayingStateChange(true));
  report(10.1);
  expect(mockPractice.playingNow).toBe(true);
  expect(mockPractice.time).toBe(10.1);
  act(() => mockPlayer.onPlayingStateChange(false));
  expect(mockPractice.playingNow).toBe(false);
});

test.each([1, 0.75])(
  "replay at %s× ignores stale time and follows the first words",
  (speed) => {
    report(14.8);
    act(() => mockPractice.setPlayerSpeed(speed));
    act(() => mockPractice.playSentence());
    report(14.9);
    expect(mockPractice.time).toBe(9.6);
    report(9.8);
    report(10.1);
    expect(mockPractice.time).toBe(10.1);
    report(10.3);
    expect(mockPractice.time).toBe(10.3);
    expect(mockDispatch).not.toHaveBeenCalled();
  },
);

test("quick navigation accepts only the latest segment's playback", () => {
  act(() => mockPractice.handleNextSentence());
  report(16.1);
  expect(mockPractice.time).toBe(16.1);
  act(() => mockPractice.handlePreviousSentence());
  report(16.2);
  report(10.1);
  expect(mockPractice.time).toBe(10.1);
  expect(mockDispatch).toHaveBeenCalledTimes(2);
});

test("a short word clip receives updates before it ends", () => {
  act(() => mockPractice.playClipSnippet(12, 12.6));
  report(12.1);
  expect(mockPractice.time).toBe(12.1);
});
