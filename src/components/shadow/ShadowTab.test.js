/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { sendAudioForTranscription } from "../../helpers/streaming_helpers";
import ShadowTab from "./ShadowTab";

let mockWidth;
const mockState = {
  currentVideo: {
    currentSentence: 0,
    sentences: ["hola", "mundo"].map((text) => ({
      text,
      start: 0,
      end: 2,
      words: [{ word: text, start: 0, end: 2 }],
    })),
    focusSentences: [],
  },
  userSettings: { playbackSpeed: 1 },
  userCredits: 10,
};

jest.mock("react-native", () => {
  const flatten = (style) => Object.assign({}, ...[style].flat());
  return {
    Platform: { OS: "web" },
    StyleSheet: { create: (styles) => styles },
    AppState: { addEventListener: () => ({ remove() {} }) },
    Keyboard: { dismiss() {} },
    useWindowDimensions: () => ({ width: mockWidth }),
    View: ({ children, style }) => <div style={flatten(style)}>{children}</div>,
    Text: "span",
    ActivityIndicator: () => null,
    ImageBackground: ({ children, imageStyle }) => (
      <div data-background style={flatten(imageStyle)}>
        {children}
      </div>
    ),
    ScrollView: ({ children, contentContainerStyle }) => (
      <div style={flatten(contentContainerStyle)}>{children}</div>
    ),
  };
});
jest.mock("react-redux", () => ({
  useSelector: (select) => select(mockState),
  useDispatch: () => jest.fn(),
}));
jest.mock("@react-navigation/native", () => ({
  useNavigation: () => ({ addListener() {}, isFocused: () => true }),
}));
jest.mock("@clerk/clerk-expo", () => ({
  useAuth: () => ({ isSignedIn: true }),
}));
jest.mock("../../../utils/supabase", () => ({
  useSupabaseWithClerk: () => null,
}));
jest.mock("../../requests", () => ({}));
jest.mock("../../helpers/streaming_helpers", () => ({
  stopAudio: jest.fn(),
  sendAudioForTranscription: jest.fn(),
}));
jest.mock("../../hooks/useRecording", () => ({
  useRecording: ({ onRecordingComplete }) => ({
    hasPermission: true,
    stopRecording: (discard) => !discard && onRecordingComplete("recording"),
  }),
}));
jest.mock("../../hooks/useVoiceCommand", () => ({
  useVoiceCommand: () => ({ stopListening: jest.fn() }),
}));
jest.mock("../../hooks/useCachedAudio", () => ({ useCachedAudio: () => ({}) }));
jest.mock("../../hooks/useRealtimeTranscription", () => ({
  useRealtimeTranscription: () => ({ resetRealtimeTranscript: jest.fn() }),
}));
jest.mock("../common/WordExamples", () => ({
  useVideoPractice: () => ({ width: mockWidth }),
}));
jest.mock("@expo/vector-icons/MaterialIcons", () => () => null);
jest.mock("@expo/vector-icons/Feather", () => () => null);
jest.mock("./SelectVideoPrompt", () => () => null);
jest.mock("./SettingsModal", () => () => null);
jest.mock("./CountdownTimer", () => ({ onStopRecording }) => (
  <button data-stop onClick={onStopRecording}>
    Stop
  </button>
));
jest.mock("./VoiceCommands", () => () => null);
jest.mock("./ShadowSettingsButtons", () => () => null);
jest.mock(
  "./MemorizeContent",
  () =>
    ({ segmentNav, recordingControls, recordingStatus }) => (
      <div>
        Practice{segmentNav}
        {recordingControls}
        {recordingStatus}
      </div>
    ),
);
jest.mock("../common/RecordingControls", () => ({ onMic, onTrash }) => (
  <>
    <button data-mic onClick={onMic}>
      Record
    </button>
    <button data-discard onClick={onTrash}>
      Discard
    </button>
  </>
));
jest.mock("../common/TooltipModal", () => () => null);
jest.mock("../common/WalkthroughModal", () => () => null);
jest.mock("../common/NoCreditsModal", () => () => null);
jest.mock("../common/SignInPromptModal", () => () => null);
jest.mock("../common/NavSwitcher", () => ({ onNext }) => (
  <button data-next onClick={onNext}>
    Next
  </button>
));
jest.mock("./ShadowResults", () => ({ handleRetry }) => (
  <button data-retry onClick={handleRetry}>
    Retry
  </button>
));

test.each([
  [1280, "retry"],
  [390, "next"],
])(
  "at width %i the result hides the player until %s",
  async (width, action) => {
    mockWidth = width;
    global.IS_REACT_ACT_ENVIRONMENT = true;
    const host = document.createElement("div");
    const root = createRoot(host);
    const next = jest.fn();
    const replay = jest.fn();
    let finish;
    sendAudioForTranscription.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    try {
      await act(async () =>
        root.render(
          <ShadowTab
            videoPlayer={<div data-player />}
            setAutoplay={jest.fn()}
            onSegmentActionChange={jest.fn()}
            handleNextSentence={next}
            setPlayerSpeed={jest.fn()}
            pausePlayer={jest.fn()}
            mutePlayer={jest.fn()}
            unMutePlayer={jest.fn()}
            playSentence={replay}
            shadowMode="shadow"
            orderedCharacters={[]}
            time={0}
          />,
        ),
      );
      const player = host.querySelector("[data-player]");
      const click = (selector) =>
        act(async () => host.querySelector(selector).click());
      expect(host.querySelector("[data-next]")).not.toBeNull();
      await click("[data-mic]");
      expect(host.querySelector("[data-next]")).toBeNull();
      await click("[data-discard]");
      expect(host.querySelector("[data-next]")).not.toBeNull();
      await click("[data-mic]");
      await click("[data-stop]");
      expect(host.textContent).toContain("Analyzing...");
      expect(host.querySelector("[data-next]")).toBeNull();
      expect(player.parentElement.style.display).not.toBe("none");
      await act(async () => finish({ transcript: "hola" }));
      expect(host.querySelector("[data-next]")).not.toBeNull();
      expect(player.parentElement.style.display).toBe("none");
      const wallpaper = host.querySelector("[data-background]");
      expect(wallpaper.style.height).toBe("100%");
      expect(wallpaper.firstElementChild.style.justifyContent).toBe("center");
      expect(wallpaper.firstElementChild.firstElementChild.style.maxWidth).toBe(
        "640px",
      );
      await act(async () => {
        for (const key of [" ", "Enter"])
          document.dispatchEvent(new KeyboardEvent("keydown", { key }));
      });
      expect(replay).not.toHaveBeenCalled();
      await act(async () =>
        host.querySelector("[data-" + action + "]").click(),
      );
      expect(next).toHaveBeenCalledTimes(action === "next" ? 1 : 0);
      expect(host.querySelector("[data-player]")).toBe(player);
      expect(player.parentElement.style.display).not.toBe("none");
      expect(host.textContent).toContain("Practice");
    } finally {
      act(() => root.unmount());
      delete global.IS_REACT_ACT_ENVIRONMENT;
    }
  },
);
