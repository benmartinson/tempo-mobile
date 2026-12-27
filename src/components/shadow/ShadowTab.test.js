/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { sendAudioForTranscription } from "../../helpers/streaming_helpers";
import {
  fetchRecallTranslation,
  fetchVideoProperNouns,
  persistUserSettings,
} from "../../requests";
import ShadowTab from "./ShadowTab";

let mockWidth;
let mockSupabase = null;
let mockRecordingUri = "recording";
const mockStartRecording = jest.fn();
const mockState = {
  allVideos: [],
  currentVideo: {
    recordId: "72",
    currentSentence: 0,
    sentences: [
      "Hola mundo",
      "dos",
      "tres",
      "cuatro",
      "cinco",
      "seis",
      "siete",
      "ocho",
      "nueve",
      "diez",
      "once",
      "doce",
      "trece",
    ].map((text, index) => ({
      index,
      text,
      start: 0,
      end: 2,
      words: text.split(" ").map((word) => ({ word, start: 0, end: 2 })),
    })),
    focusSentences: [],
  },
  userSettings: {
    reviewFrequency: 3,
    playbackSpeed: 1,
    targetLanguage: "es",
    translationLanguage: "fr",
  },
  userCredits: 10,
};

jest.mock("react-native", () => {
  const flatten = (style) => Object.assign({}, ...[style].flat());
  return {
    Platform: { OS: "web" },
    Animated: {
      View: ({ children }) => <div>{children}</div>,
      Value: class {},
      loop: () => ({ start() {}, stop() {} }),
      sequence: () => {},
      timing: () => {},
    },
    StyleSheet: { create: (styles) => styles },
    AppState: { addEventListener: () => ({ remove() {} }) },
    Keyboard: { dismiss() {} },
    useWindowDimensions: () => ({ width: mockWidth }),
    View: ({ children, style }) => <div style={flatten(style)}>{children}</div>,
    TouchableOpacity: ({ children, onPress, disabled, accessibilityLabel }) => (
      <button
        aria-label={accessibilityLabel}
        disabled={disabled}
        onClick={onPress}
      >
        {children}
      </button>
    ),
    Pressable: ({ children, onPress }) => (
      <button data-word onClick={onPress}>
        {children}
      </button>
    ),
    Text: ({ children }) => <span>{children}</span>,
    TextInput: ({
      ref,
      accessibilityLabel,
      editable,
      inputMode,
      value,
      onChangeText,
      onFocus,
      onBlur,
    }) => (
      <input
        ref={ref}
        aria-label={accessibilityLabel}
        disabled={!editable}
        inputMode={inputMode}
        value={value}
        onChange={(event) => onChangeText(event.target.value)}
        onFocus={onFocus}
        onBlur={onBlur}
      />
    ),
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
  useDispatch: () => {
    const [, rerender] = require("react").useReducer((n) => n + 1, 0);
    return (action) => {
      if (action.type === "SET_USER_SETTINGS") {
        mockState.userSettings = action.payload;
        rerender();
      }
    };
  },
}));
jest.mock("@react-navigation/native", () => ({
  useNavigation: () => ({ addListener() {}, isFocused: () => true }),
}));
jest.mock("@clerk/clerk-expo", () => ({
  useAuth: () => ({ isSignedIn: true, userId: "learner" }),
}));
jest.mock("../../../utils/supabase", () => ({
  useSupabaseWithClerk: () => mockSupabase,
}));
jest.mock("../../requests", () => ({
  fetchRecallTranslation: jest.fn(),
  fetchVideoProperNouns: jest.fn(async () => []),
  persistUserSettings: jest.fn(),
}));
jest.mock("../common/WordModal", () => () => null);
jest.mock("../../helpers/streaming_helpers", () => ({
  stopAudio: jest.fn(),
  sendAudioForTranscription: jest.fn(),
}));
jest.mock("../../hooks/useRecording", () => ({
  useRecording: ({ onRecordingComplete }) => ({
    hasPermission: true,
    startRecording: mockStartRecording,
    stopRecording: async (discard) => {
      if (discard) return null;
      onRecordingComplete(mockRecordingUri);
      return mockRecordingUri;
    },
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
jest.mock("@expo/vector-icons/FontAwesome", () => () => null);
jest.mock("../common/DraggableWebPanel", () => ({
  useDraggableWebPanelWidth: () => null,
}));
jest.mock("./CountdownTimer", () => ({
  ...jest.requireActual("./CountdownTimer"),
  __esModule: true,
  default: ({ onStopRecording }) => (
    <button data-stop onClick={onStopRecording}>
      Stop
    </button>
  ),
}));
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
jest.mock(
  "./ShadowResults",
  () =>
    ({ accuracyResult, audioUri, handleRetry, handleNextSentence }) => (
      <div data-audio={audioUri} data-score={accuracyResult.percentage}>
        {accuracyResult.details.map((item) => item.targetWord).join(" ")}
        <button data-retry onClick={handleRetry}>
          Retry
        </button>
        <button data-advance onClick={handleNextSentence}>
          Next Segment
        </button>
      </div>
    ),
);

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

test("the practice timer waits for the microphone and only starts it once", () => {
  const Timer = jest.requireActual("./CountdownTimer").default;
  const host = document.createElement("div");
  const root = createRoot(host);
  const start = jest.fn();
  const stop = jest.fn();
  const render = (ready) =>
    act(() =>
      root.render(
        <Timer
          indicatorOnly
          onStartRecording={start}
          onStopRecording={stop}
          recordingReady={ready}
          maxRecordingDuration={2}
          bufferDuration={1}
        />,
      ),
    );
  global.IS_REACT_ACT_ENVIRONMENT = true;
  jest.useFakeTimers();
  try {
    render(false);
    act(() => jest.advanceTimersByTime(5000));
    expect(host.textContent).toBe("");
    render(true);
    expect(host.textContent).toBe("Recording");
    expect(start).toHaveBeenCalledTimes(1);
    act(() => jest.advanceTimersByTime(2000));
    expect(stop).not.toHaveBeenCalled();
    act(() => jest.advanceTimersByTime(1000));
    expect(stop).toHaveBeenCalledTimes(1);
  } finally {
    act(() => root.unmount());
    jest.useRealTimers();
    delete global.IS_REACT_ACT_ENVIRONMENT;
  }
});

describe("recalling a previously shadowed segment", () => {
  let host, root, shadow, next, replay;
  const recallLabel = (distance) =>
    `Test Recall of Previous Segment (${distance} back)`;
  const label = recallLabel(3);
  const distanceInput = () =>
    host.querySelector('[aria-label="Segments back"]');
  const typeDistance = async (text) => {
    const input = distanceInput();
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    ).set;
    await act(async () => {
      setter.call(input, text);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  const blurDistance = () =>
    act(async () => {
      distanceInput().dispatchEvent(
        new FocusEvent("focusout", { bubbles: true }),
      );
    });
  const editDistance = async (text) => {
    await typeDistance(text);
    await blurDistance();
  };
  const translation = "Bonjour le monde.";
  const click = (selector) =>
    act(async () => host.querySelector(selector).click());
  const press = (text) => click(`button[aria-label="${text}"]`);
  const advance = (ms) =>
    act(async () => {
      jest.advanceTimersByTime(ms);
    });
  const query = () => ({
    select: jest.fn().mockReturnThis(),
    eq: jest.fn().mockReturnThis(),
    lt: jest.fn().mockReturnThis(),
    order: jest.fn().mockReturnThis(),
    range: jest.fn().mockResolvedValue({ data: [] }),
    maybeSingle: jest.fn().mockResolvedValue({ data: null }),
    upsert: jest.fn().mockResolvedValue({ error: null }),
  });

  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    global.IS_REACT_ACT_ENVIRONMENT = true;
    mockWidth = 1280;
    mockState.currentVideo.currentSentence = 3;
    mockState.userSettings.reviewFrequency = 3;
    shadow = query();
    mockState.allVideos = [{ id: "72", proper_nouns: [] }];
    mockSupabase = {
      from: jest.fn((table) => ({ user_shadow_result: shadow })[table]),
    };
    mockStartRecording.mockResolvedValue(true);
    fetchRecallTranslation.mockResolvedValue(translation);
    sendAudioForTranscription.mockResolvedValueOnce({ transcript: "cuatro" });
    next = jest.fn(() => mockState.currentVideo.currentSentence++);
    replay = jest.fn();
    host = document.createElement("div");
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    jest.useRealTimers();
    mockState.currentVideo.currentSentence = 0;
    mockSupabase = null;
    mockRecordingUri = "recording";
    delete global.IS_REACT_ACT_ENVIRONMENT;
  });

  const scoreOriginal = async (
    indices = [mockState.currentVideo.currentSentence - 3],
  ) => {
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
          time={0}
        />,
      ),
    );
    expect(distanceInput()).toBeNull();
    shadow.eq.mockClear();
    shadow.range.mockResolvedValue({
      data: indices.map((segment_index) => ({ segment_index })),
    });
    await click("[data-mic]");
    await click("[data-stop]");
    expect(host.querySelector('[data-audio="recording"]').dataset.score).toBe(
      "100",
    );
    expect(fetchRecallTranslation).not.toHaveBeenCalled();
    mockRecordingUri = "recall";
  };

  test("loads names on video open and applies them when scoring recall", async () => {
    fetchVideoProperNouns.mockResolvedValueOnce(["Mundo"]);
    await scoreOriginal();
    expect(fetchVideoProperNouns).toHaveBeenCalledWith("72");
    await press(label);
    await click("[data-mic]");
    sendAudioForTranscription.mockResolvedValueOnce({ transcript: "hola" });
    await click("[data-mic]");
    expect(host.querySelector('[data-audio="recall"]').dataset.score).toBe(
      "100",
    );
    expect(fetchVideoProperNouns).toHaveBeenCalledTimes(1);
  });

  test("uses the cached video names for normal scoring without a request", async () => {
    mockState.allVideos[0].proper_nouns = ["Mundo"];
    mockState.currentVideo.currentSentence = 0;
    sendAudioForTranscription
      .mockReset()
      .mockResolvedValueOnce({ transcript: "Hola" });
    await scoreOriginal([]);
    expect(fetchVideoProperNouns).not.toHaveBeenCalled();
  });

  test("no recall on the first segment", async () => {
    mockState.currentVideo.currentSentence = 0;
    sendAudioForTranscription
      .mockReset()
      .mockResolvedValueOnce({ transcript: "Hola mundo" });
    await scoreOriginal([]);
    expect(shadow.range).not.toHaveBeenCalled();
    expect(host.textContent).not.toContain("Test Recall");
  });

  test("hides recall without earlier results for this learner and video", async () => {
    await scoreOriginal([]);
    expect(shadow.eq.mock.calls).toEqual([
      ["user_id", "learner"],
      ["video_id", 72],
    ]);
    expect(shadow.lt).toHaveBeenCalledWith("sentence", 3);
    expect(host.textContent).not.toContain("Test Recall");
  });

  test("offers one back on the second segment", async () => {
    mockState.currentVideo.currentSentence = 1;
    sendAudioForTranscription
      .mockReset()
      .mockResolvedValueOnce({ transcript: "dos" });
    await scoreOriginal([0]);
    expect(distanceInput().value).toBe("1");
    expect(distanceInput().inputMode).toBe("numeric");
    expect(persistUserSettings).not.toHaveBeenCalled();
  });

  test("uses the restored recall distance and saves only explicit changes in order", async () => {
    mockState.userSettings.reviewFrequency = 1;
    await scoreOriginal([0, 1, 2]);
    expect(distanceInput().value).toBe("1");
    expect(persistUserSettings).not.toHaveBeenCalled();
    let finish;
    persistUserSettings.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    await editDistance("2");
    await editDistance("3");
    expect(distanceInput().value).toBe("3");
    expect(persistUserSettings).toHaveBeenCalledTimes(1);
    expect(persistUserSettings).toHaveBeenCalledWith({
      supabase: mockSupabase,
      userId: "learner",
      settings: { reviewFrequency: 2 },
    });
    await act(async () => finish());
    expect(persistUserSettings).toHaveBeenLastCalledWith({
      supabase: mockSupabase,
      userId: "learner",
      settings: { reviewFrequency: 3 },
    });
  });

  test("saves a multi-digit distance once, after editing ends", async () => {
    mockState.currentVideo.currentSentence = 12;
    sendAudioForTranscription
      .mockReset()
      .mockResolvedValueOnce({ transcript: "trece" });
    await scoreOriginal([0, 9, 11]);
    await typeDistance("1");
    await typeDistance("12");
    expect(persistUserSettings).not.toHaveBeenCalled();
    await blurDistance();
    expect(persistUserSettings).toHaveBeenCalledTimes(1);
    expect(persistUserSettings).toHaveBeenCalledWith(
      expect.objectContaining({ settings: { reviewFrequency: 12 } }),
    );
    expect(fetchRecallTranslation).not.toHaveBeenCalled();
    await press(recallLabel(12));
    expect(host.textContent).toContain("Recall · Segment 1");
  });

  test("replaces only the final comma in the recall translation with three dots", async () => {
    await scoreOriginal();
    fetchRecallTranslation.mockResolvedValueOnce("Oui, mais ensuite, ");
    await press(label);
    expect(host.textContent).toContain("Oui, mais ensuite...");
  });

  test("uses the closest available distance and scores that segment", async () => {
    await scoreOriginal([1, 2]);
    await press(recallLabel(2));
    expect(host.textContent).toContain("Recall · Segment 2");
    await click("[data-mic]");
    sendAudioForTranscription.mockResolvedValueOnce({ transcript: "dos" });
    await click("[data-mic]");
    expect(host.querySelector('[data-audio="recall"]').dataset.score).toBe(
      "100",
    );
    await click("[data-advance]");
    expect(mockState.currentVideo.currentSentence).toBe(4);
  });

  test("rejects unavailable distances and restores the selection when cleared", async () => {
    await scoreOriginal([0, 2]);
    await editDistance("0");
    expect(host.textContent).toContain("Enter at least 1");
    await editDistance("2");
    expect(host.textContent).toContain("Try 1 back");
    const start = host.querySelector(
      'button[aria-label="Test Recall of Previous Segment"]',
    );
    expect(start.disabled).toBe(true);
    await act(async () => start.click());
    await editDistance("");
    expect(distanceInput().value).toBe("3");
    expect(fetchRecallTranslation).not.toHaveBeenCalled();
    expect(persistUserSettings).not.toHaveBeenCalled();
  });

  test("directly edits the distance and keeps it when returning to results", async () => {
    mockState.currentVideo.currentSentence = 4;
    sendAudioForTranscription
      .mockReset()
      .mockResolvedValueOnce({ transcript: "cinco" });
    await scoreOriginal([0, 1, 3]);
    expect(distanceInput().value).toBe("3");
    await typeDistance("");
    await typeDistance("1");
    expect(distanceInput().value).toBe("1");
    expect(persistUserSettings).not.toHaveBeenCalled();
    await blurDistance();
    expect(persistUserSettings).toHaveBeenCalledTimes(1);
    expect(fetchRecallTranslation).not.toHaveBeenCalled();
    expect(shadow.range).toHaveBeenCalledTimes(1);
    await press(recallLabel(1));
    expect(fetchRecallTranslation).toHaveBeenCalledWith(
      expect.objectContaining({
        text: "cuatro",
        previousText: "tres",
        nextText: "cinco",
      }),
    );
    expect(fetchVideoProperNouns).toHaveBeenCalledTimes(1);
    await click('[aria-label="Back to results"]');
    expect(distanceInput().value).toBe("1");
  });

  test("uses the segments immediately around the recall target for translation", async () => {
    mockState.currentVideo.currentSentence = 4;
    sendAudioForTranscription
      .mockReset()
      .mockResolvedValueOnce({ transcript: "cinco" });
    await scoreOriginal();
    await press(label);
    expect(fetchRecallTranslation).toHaveBeenCalledWith({
      text: "dos",
      previousText: "Hola mundo",
      nextText: "tres",
      translationLanguage: "fr",
      signal: expect.anything(),
    });
  });

  test("recall reveals words, auto-submits at 45 seconds, retries and advances from the original", async () => {
    await scoreOriginal();
    await press(label);
    expect(fetchRecallTranslation).toHaveBeenCalledWith({
      text: "Hola mundo",
      previousText: undefined,
      nextText: "dos",
      translationLanguage: "fr",
      signal: expect.anything(),
    });
    expect(mockSupabase.from).not.toHaveBeenCalledWith("sentence_insights");
    expect(host.textContent).toContain(translation);
    expect(host.textContent).not.toContain("45");
    expect(host.querySelector("[data-next]")).toBeNull();
    expect(
      host.querySelector("[data-player]").parentElement.style.display,
    ).toBe("none");
    expect(host.querySelectorAll("[data-word] div")).toHaveLength(2);
    await click("[data-mic]");
    const recordingRow = host.querySelector("[data-mic]").parentElement;
    expect(recordingRow.style.flexDirection).toBe("row");
    expect(recordingRow.textContent).toContain("Recording");
    expect(host.querySelector('[aria-label="Back to results"]')).toBeNull();
    expect(host.textContent).not.toMatch(/\d+s/);
    await click("[data-word]");
    expect(host.querySelectorAll("[data-word] div")).toHaveLength(1);
    expect(mockStartRecording).toHaveBeenCalledTimes(1);
    sendAudioForTranscription.mockResolvedValueOnce({
      transcript: "hola mundo",
    });
    await advance(41999);
    expect(host.textContent).not.toMatch(/\d+s/);
    await advance(1);
    expect(host.textContent).toContain("Recording3s");
    await advance(1000);
    expect(host.textContent).toContain("Recording2s");
    await advance(1000);
    expect(host.textContent).toContain("Recording1s");
    await advance(999);
    expect(sendAudioForTranscription).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(host.querySelector('[data-audio="recall"]').dataset.score).toBe(
      "100",
    );
    expect(distanceInput()).toBeNull();
    await click("[data-retry]");
    expect(host.textContent).toContain(translation);
    expect(host.querySelectorAll("[data-word] div")).toHaveLength(2);
    expect(fetchRecallTranslation).toHaveBeenCalledTimes(1);
    await click("[data-mic]");
    await click("[data-discard]");
    await advance(45000);
    expect(sendAudioForTranscription).toHaveBeenCalledTimes(2);
    sendAudioForTranscription.mockResolvedValueOnce({ transcript: "hola" });
    await click("[data-mic]");
    await click("[data-mic]");
    await advance(45000);
    expect(host.querySelector('[data-audio="recall"]').dataset.score).toBe(
      "50",
    );
    expect(sendAudioForTranscription).toHaveBeenCalledTimes(3);
    expect(shadow.upsert).toHaveBeenCalledTimes(1);
    expect(replay).not.toHaveBeenCalled();
    expect(mockState.currentVideo.currentSentence).toBe(3);
    await click("[data-advance]");
    expect(next).toHaveBeenCalledTimes(1);
    expect(mockState.currentVideo.currentSentence).toBe(4);
  });

  test("can retry a failed translation and return to the original recording", async () => {
    mockWidth = 390;
    await scoreOriginal();
    fetchRecallTranslation.mockRejectedValueOnce(new Error("offline"));
    await press(label);
    expect(host.textContent).toContain("Couldn’t translate");
    await press(label);
    expect(host.textContent).not.toContain("Back to results");
    await click('[aria-label="Back to results"]');
    expect(
      host.querySelector('[data-audio="recording"]').textContent,
    ).toContain("cuatro");
  });

  test("leaving the result cancels a pending translation", async () => {
    await scoreOriginal();
    let resolve;
    fetchRecallTranslation.mockReturnValueOnce(
      new Promise((done) => {
        resolve = done;
      }),
    );
    await press(label);
    const { signal } = fetchRecallTranslation.mock.calls[0][0];
    await click("[data-retry]");
    expect(signal.aborted).toBe(true);
    await act(async () => resolve(translation));
    expect(host.textContent).not.toContain(translation);
    expect(host.textContent).toContain("Practice");
  });
});
