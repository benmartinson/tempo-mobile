/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { fetchVocabTranslation, searchTranscriptWord } from "../../requests";
import { wordExcerpt } from "../writing-studio/wordExcerpt";
import { PracticeSurface } from "../shadow/PracticeSurface";
import MemorizeContent from "../shadow/MemorizeContent";
import { bindSegmentShortcuts } from "../shadow/segmentShortcuts";
import { useVideoPractice, VideoPracticeLayout } from "./WordExamples";

let mockWidth = 1280;
let mockHeight = 800;
const playWordSnippet = jest.fn();
const mockPauseExample = jest.fn();
const mockSeekExample = jest.fn();
let mockReportPlaying;
const mockState = {
  userSettings: {},
  allChannels: [],
  allVideos: [],
  currentVideo: {
    videoId: "original",
    recordId: "17",
    videoViewId: 42,
    currentSentence: 0,
    focusVocab: [],
  },
};

jest.mock("react-redux", () => ({
  useSelector: (select) => select(mockState),
  useDispatch: () => jest.fn(),
}));
jest.mock("@clerk/clerk-expo", () => ({
  useAuth: () => ({ isSignedIn: true, userId: "test" }),
}));
jest.mock("../../../lib/supabase", () => ({ supabase: {} }));
jest.mock("../../../utils/supabase", () => ({
  // The panel must not wait for the vocabulary write.
  useSupabaseWithClerk: () => ({
    from: () => ({
      select() {
        return this;
      },
      eq() {
        return this;
      },
      maybeSingle: () => new Promise(() => {}),
    }),
  }),
}));
jest.mock("../../helpers/streaming_helpers", () => ({}));
jest.mock("../../helpers/backendFetch", () => ({ backendFetch: jest.fn() }));
jest.mock("@react-native-async-storage/async-storage", () => ({}));
jest.mock("../../requests", () => ({
  ...jest.requireActual("../../requests"),
  fetchVocabTranslation: jest.fn(),
  searchTranscriptWord: jest.fn(),
}));
jest.mock("@expo/vector-icons/MaterialIcons", () => () => null);
jest.mock("@expo/vector-icons/Ionicons", () => () => null);
jest.mock("./SignInPromptModal", () => () => null);
jest.mock("./DifficultySlider", () => () => null);
jest.mock("./WordModal", () => () => {
  throw new Error("Unexpected modal");
});
jest.mock("./YouTubePlayer", () => {
  const { useImperativeHandle } = require("react");
  return ({ videoId, ref, onPlayingStateChange, onPress, autoplay }) => {
    mockReportPlaying = onPlayingStateChange;
    useImperativeHandle(ref, () => ({
      pause: mockPauseExample,
      seekAndPlay: mockSeekExample,
      setClip: jest.fn(),
      setSpeed: jest.fn(),
      togglePlayback: jest.fn(),
    }));
    return (
      <button data-video={videoId} data-autoplay={autoplay} onClick={onPress}>
        {videoId}
      </button>
    );
  };
});
jest.mock("react-native", () => {
  const button = ({ children, onPress, accessibilityLabel }) => (
    <button aria-label={accessibilityLabel} onClick={onPress}>
      {children}
    </button>
  );
  return {
    Platform: { OS: "web" },
    StyleSheet: { create: (styles) => styles },
    useWindowDimensions: () => ({ width: mockWidth, height: mockHeight }),
    ImageBackground: ({ children }) => <div data-practice>{children}</div>,
    View: ({ children, style }) => (
      <div
        hidden={[style].flat().some((item) => item?.display === "none")}
        data-height={Object.assign({}, ...[style].flat()).height}
      >
        {children}
      </div>
    ),
    ScrollView: ({ children }) => <div>{children}</div>,
    Pressable: button,
    TouchableOpacity: button,
    Text: ({ children, numberOfLines }) => (
      <span data-lines={numberOfLines}>{children}</span>
    ),
    ActivityIndicator: ({ accessibilityLabel }) => (
      <div role="progressbar" aria-label={accessibilityLabel} />
    ),
    Modal: () => null,
  };
});

let root, host;
function OriginalPlayer() {
  const { playerHeight, setNavOffset } = useVideoPractice();
  React.useLayoutEffect(() => setNavOffset(0), [setNavOffset]);
  return <div data-video="original" data-height={playerHeight} />;
}

function renderPractice({
  isRecording = false,
  difficulty = 0,
  vocabCache,
} = {}) {
  const words = [
    { word: "Hola", start: 0, end: 1 },
    { word: "mundo", start: 1, end: 2 },
  ];
  act(() =>
    root.render(
      <VideoPracticeLayout>
        <OriginalPlayer />
        <PracticeSurface>
          <MemorizeContent
            currentSentence={{ index: 0, words, text: "Hola mundo" }}
            localDifficulty={difficulty}
            isRecording={isRecording}
            playWordSnippet={playWordSnippet}
            vocabCache={vocabCache}
            time={0}
          />
        </PracticeSurface>
      </VideoPracticeLayout>,
    ),
  );
}

beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  mockWidth = 1280;
  mockHeight = 800;
  host = document.createElement("div");
  root = createRoot(host);
  renderPractice();
});

afterEach(() => {
  act(() => root.unmount());
  delete global.IS_REACT_ACT_ENVIRONMENT;
  jest.resetAllMocks();
});

const click = async (label) => {
  const button = [...host.querySelectorAll("button")].find(
    (element) =>
      element.getAttribute("aria-label") === label ||
      element.textContent === label,
  );
  expect(button.closest("[hidden]")).toBeNull();
  await act(async () => button.click());
};

test.each([true, false])(
  "one tap fully reveals only the chosen word with recording set to %s",
  async (isRecording) => {
    renderPractice({ isRecording, difficulty: 5 });
    const [hola, mundo] = host.querySelectorAll("[data-practice] button");
    expect(mundo.querySelector("div")).not.toBeNull();
    await click("mundo");
    expect(mundo.querySelector("div")).toBeNull();
    expect(hola.querySelector("div")).not.toBeNull();
    if (isRecording) await click("mundo");
    expect(fetchVocabTranslation).not.toHaveBeenCalled();
    expect(searchTranscriptWord).not.toHaveBeenCalled();
  },
);

test.each([0, 2, 17, 39])(
  "keeps a match at index %i in a short excerpt",
  (index) => {
    const segmentWords = Array.from({ length: 40 }, (_, i) =>
      i === index ? "¡Mundo!" : "palabra",
    );
    const excerpt = wordExcerpt(
      { segmentWords, highlightStartIndex: index },
      "mundo",
      300,
    );
    expect(excerpt.words.length).toBeLessThanOrEqual(15);
    expect(excerpt.words[excerpt.highlight]).toBe("¡Mundo!");
    expect(
      excerpt.words.slice(0, excerpt.highlight).join(" ").length,
    ).toBeLessThan(38);
  },
);

test("the translation replaces the spinner inside the same labeled box", async () => {
  let finishTranslation;
  searchTranscriptWord.mockResolvedValue([]);
  fetchVocabTranslation.mockReturnValue(
    new Promise((resolve) => {
      finishTranslation = resolve;
    }),
  );
  await click("mundo");
  const spinner = host.querySelector('[aria-label="Loading translation"]');
  const box = spinner.parentElement;
  expect(playWordSnippet).not.toHaveBeenCalled();
  expect(box.textContent).toBe("Translation in Context");
  expect(host.textContent).not.toContain("Other meanings");
  await act(async () =>
    finishTranslation({ translation: "world", alternateMeanings: [] }),
  );
  expect(box.contains(spinner)).toBe(false);
  expect(box.textContent).toBe("Translation in ContextWorld");
  expect(playWordSnippet).not.toHaveBeenCalled();
  expect(host.textContent).not.toContain("Other meanings");
});

test("a cached translation stays silent across layout changes and reopening", async () => {
  const vocabCache = [
    { word: "mundo", translation: "world", alternateMeanings: [] },
  ];
  searchTranscriptWord.mockResolvedValue([]);
  renderPractice({ vocabCache });
  await click("mundo");
  mockWidth = 390;
  renderPractice({ vocabCache });
  await click("Close word examples");
  await click("mundo");
  expect(playWordSnippet).not.toHaveBeenCalled();
  expect(fetchVocabTranslation).not.toHaveBeenCalled();
});

test("a late translation does not interrupt manual playback", async () => {
  let finish;
  searchTranscriptWord.mockResolvedValue([]);
  fetchVocabTranslation.mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  await click("mundo");
  await click("Play original word");
  await act(async () =>
    finish({ translation: "world", alternateMeanings: [] }),
  );
  expect(playWordSnippet.mock.calls).toEqual([
    [{ word: "mundo", start: 1, end: 2 }, false],
  ]);
});

test("opens immediately and translates the original sentence independently of the clip", async () => {
  let finishSearch;
  searchTranscriptWord.mockReturnValue(
    new Promise((resolve) => {
      finishSearch = resolve;
    }),
  );
  fetchVocabTranslation.mockResolvedValue({
    translation: "world",
    alternateMeanings: ["society", "earth"],
  });
  const originalWord = host.querySelector("[data-practice] button");
  await click("mundo");
  expect(fetchVocabTranslation).toHaveBeenCalledWith(
    expect.objectContaining({
      vocabWord: "mundo",
      sentenceText: "Hola mundo",
    }),
  );
  expect(searchTranscriptWord).toHaveBeenCalledWith(
    expect.objectContaining({
      word: "mundo",
      currentVideoId: "original",
      currentVideoRecordId: "17",
    }),
  );
  expect(originalWord.closest("[hidden]")).not.toBeNull();
  const panel = host.querySelector("[data-practice]");
  expect(panel.textContent).toContain("MundoTranslation in ContextWorld");
  expect(panel.textContent).toContain("WorldOther meaningsEarthSociety");
  const examples = host.querySelector(
    '[aria-label="Close word examples"]',
  ).parentElement;
  expect(examples.textContent).not.toContain("Mundo");
  expect(examples.textContent).not.toContain("World");
  expect(examples.textContent).not.toContain("Other meanings");
  expect(host.textContent).toContain("Searching");
  expect(
    panel.querySelectorAll('[aria-label^="Play original word"]'),
  ).toHaveLength(2);
  expect(
    examples.querySelector('[aria-label^="Play original word"]'),
  ).toBeNull();
  const segmentWords = Array.from({ length: 50 }, (_, i) =>
    i === 32 ? "mundo" : "la",
  );
  await act(async () =>
    finishSearch([
      { videoId: "original", videoRecordId: 17, segmentId: 1 },
      { videoId: "original", videoRecordId: 17, segmentId: 53 },
      {
        videoId: "example",
        videoRecordId: 18,
        start: 12,
        end: 15,
        segmentWords,
        highlightStartIndex: 32,
      },
    ]),
  );
  expect(examples.textContent).toContain("example");
  expect(examples.textContent).toContain("Clip 1 of 1");
  await click("Play original word slowly");
  await click("Play original word");
  const selected = { word: "mundo", start: 1, end: 2 };
  expect(playWordSnippet.mock.calls).toEqual([
    [selected, true],
    [selected, false],
  ]);
  expect(mockPauseExample).toHaveBeenCalledTimes(2);
  expect(searchTranscriptWord).toHaveBeenCalledTimes(1);
  expect(panel.textContent).toContain("WorldOther meaningsEarthSociety");
  expect(fetchVocabTranslation).toHaveBeenCalledTimes(1);
  expect(host.querySelector('[aria-label="Replay clip"]')).not.toBeNull();
  const excerpt = host.querySelector('[data-lines="2"]').textContent;
  expect(excerpt).toContain("mundo");
  expect(excerpt.replace(/…/g, "").trim().split(/\s+/)).toHaveLength(15);
  await click("Close word examples");
  expect(host.textContent).toBe("Holamundo");
  expect(host.querySelector("[data-practice] button")).toBe(originalWord);
  expect(originalWord.closest("[hidden]")).toBeNull();
});

test.each([
  { videoId: "original", videoRecordId: 18 },
  { videoId: "alias", videoRecordId: 17 },
])(
  "shows no other videos when only the source matches by %j",
  async (match) => {
    searchTranscriptWord.mockResolvedValue([match]);
    fetchVocabTranslation.mockResolvedValue({
      translation: "world",
      alternateMeanings: [],
    });
    await click("mundo");
    expect(host.textContent).toContain("No other videos found for this word");
    expect(host.querySelectorAll("[data-video]")).toHaveLength(1);
    expect(host.querySelector('[aria-label="Replay clip"]')).toBeNull();
    expect(host.textContent).toContain("Translation in ContextWorld");
  },
);

test("clicks pause and replay the example while Space and Return stay with the original", async () => {
  searchTranscriptWord.mockResolvedValue([
    {
      videoId: "example",
      segmentId: 1,
      start: 12,
      end: 15,
      segmentWords: ["mundo"],
    },
    {
      videoId: "next",
      segmentId: 2,
      start: 25,
      end: 29,
      segmentWords: ["mundo"],
    },
  ]);
  fetchVocabTranslation.mockResolvedValue({
    translation: "world",
    alternateMeanings: [],
  });
  await click("mundo");
  host.id = "video-practice";
  document.body.appendChild(host);
  const main = jest.fn();
  const unbind = bindSegmentShortcuts(document, main);
  jest.useFakeTimers();
  try {
    expect(host.querySelector('[data-video="example"]').dataset.autoplay).toBe(
      "true",
    );
    expect(playWordSnippet).not.toHaveBeenCalled();
    await click("Next clip");
    const example = host.querySelector('[data-video="next"]');
    expect(example.dataset.autoplay).toBe("true");
    act(() => mockReportPlaying(true));
    example.focus();
    act(() => {
      example.dispatchEvent(
        new MouseEvent("click", { detail: 1, bubbles: true }),
      );
      jest.advanceTimersByTime(500);
    });
    expect(mockPauseExample).toHaveBeenCalledTimes(1);
    expect(mockSeekExample).not.toHaveBeenCalled();
    act(() => mockReportPlaying(false));
    await click("next");
    expect(mockSeekExample).toHaveBeenCalledWith(25);
    expect(main).not.toHaveBeenCalled();
    for (const key of [" ", "Enter"]) {
      document.activeElement.dispatchEvent(
        new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
      );
    }
    expect(main.mock.calls).toEqual([["toggle"], ["slow"]]);
    expect(mockSeekExample).toHaveBeenCalledTimes(1);
    expect(mockPauseExample).toHaveBeenCalledTimes(1);
  } finally {
    jest.useRealTimers();
    unbind();
    host.remove();
  }
});

test("both players resize together with the close button after the scroll area", async () => {
  const original = host.querySelector('[data-video="original"]');
  expect(original.dataset.height).toBe("587");
  searchTranscriptWord.mockResolvedValue([
    {
      videoId: "example",
      start: 12,
      end: 15,
      segmentWords: ["mundo"],
      highlightStartIndex: 0,
    },
  ]);
  fetchVocabTranslation.mockResolvedValue({
    translation: "world",
    alternateMeanings: [],
  });
  await click("mundo");
  const close = host.querySelector('[aria-label="Close word examples"]');
  expect(close.parentElement.lastElementChild).toBe(close);
  const example = host.querySelector('[data-video="example"]').parentElement;
  expect(example.dataset.height).toBe("360");
  expect(example.dataset.height).toBe(original.dataset.height);
  mockHeight = 500;
  renderPractice();
  expect(example.dataset.height).toBe("311");
  expect(example.dataset.height).toBe(original.dataset.height);
});

test("switching words cancels stale results and leaves translation available without clips", async () => {
  let finishTranslation;
  searchTranscriptWord.mockResolvedValue([]);
  fetchVocabTranslation
    .mockReturnValueOnce(
      new Promise((resolve) => {
        finishTranslation = resolve;
      }),
    )
    .mockResolvedValueOnce({ translation: "world", alternateMeanings: [] });
  await click("Hola");
  await click("Close word examples");
  await click("mundo");
  expect(searchTranscriptWord.mock.calls[0][0].signal.aborted).toBe(true);
  await act(async () =>
    finishTranslation({ translation: "hello", alternateMeanings: [] }),
  );
  expect(host.textContent).toContain("World");
  expect(host.textContent).not.toContain("Hello");
  expect(playWordSnippet).not.toHaveBeenCalled();
  expect(host.textContent).toContain("No other videos");
});

test("keeps the translation accessible in the full-width mobile examples panel", async () => {
  mockWidth = 390;
  renderPractice();
  searchTranscriptWord.mockResolvedValue([]);
  fetchVocabTranslation.mockResolvedValue({
    translation: "world",
    alternateMeanings: ["earth"],
  });
  await click("mundo");
  const examples = host.querySelector(
    '[aria-label="Close word examples"]',
  ).parentElement;
  expect(examples.textContent).toContain("MundoTranslation in ContextWorld");
  expect(examples.textContent).toContain("Other meaningsEarth");
  expect(playWordSnippet).not.toHaveBeenCalled();
  await click("Play original word");
  expect(playWordSnippet).toHaveBeenCalledWith(
    { word: "mundo", start: 1, end: 2 },
    false,
  );
  expect(host.querySelector("[data-practice]").textContent).not.toContain(
    "World",
  );
  await click("Close word examples");
  expect(host.textContent).toBe("Holamundo");
});

test("closing during a search cancels it and keeps the original transcript", async () => {
  searchTranscriptWord.mockReturnValue(new Promise(() => {}));
  fetchVocabTranslation.mockResolvedValue({
    translation: "hello",
    alternateMeanings: [],
  });
  await click("Hola");
  await click("Close word examples");
  expect(searchTranscriptWord.mock.calls[0][0].signal.aborted).toBe(true);
  expect(host.textContent).toBe("Holamundo");
});

test("retrying a failed search does not repeat the translation", async () => {
  searchTranscriptWord
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce([]);
  fetchVocabTranslation.mockResolvedValue({
    translation: "hello",
    alternateMeanings: [],
  });
  await click("Hola");
  await click("Clip search unavailable. Try again");
  expect(host.textContent).toContain("No other videos");
  expect(fetchVocabTranslation).toHaveBeenCalledTimes(1);
});
