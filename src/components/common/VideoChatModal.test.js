/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { VideoChatModal } from "./VideoChatModal";
import { loadChatIndices } from "../../helpers/videoChat";

jest.mock("@expo/vector-icons/Ionicons", () => () => null);
jest.mock("expo-file-system/legacy", () => ({}));
jest.mock("react-native", () => {
  const container = ({ children }) => <div>{children}</div>;
  return {
    Platform: { OS: "web" },
    StyleSheet: { create: (styles) => styles },
    ActivityIndicator: () => null,
    Modal: container,
    ScrollView: container,
    View: container,
    Text: ({ children }) => <span>{children}</span>,
    Pressable: () => null,
    TouchableOpacity: ({ onPress, disabled, children }) => (
      <button onClick={onPress} disabled={disabled}>
        {children}
      </button>
    ),
  };
});

const video = {
  videoId: "video-abc",
  recordId: "73",
  videoViewId: 42,
  sentences: ["¿Qué tal?", "Muy bien.", "¿Y tú?"].map((text, index) => ({
    index,
    text,
  })),
};

function query(indices) {
  return {
    select: jest.fn().mockReturnThis(),
    eq: jest.fn().mockReturnThis(),
    order: jest.fn().mockReturnThis(),
    range: jest.fn().mockResolvedValue({
      data: indices.map((segment_index) => ({ segment_index })),
    }),
  };
}

let root, host, download, openTab, navigate;
const previousCreate = URL.createObjectURL;
const previousRevoke = URL.revokeObjectURL;

beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  root = createRoot(host);
  jest.useFakeTimers();
  URL.createObjectURL = jest.fn(() => "blob:transcript");
  URL.revokeObjectURL = jest.fn();
  download = jest
    .spyOn(HTMLAnchorElement.prototype, "click")
    .mockImplementation(() => {});
  navigate = jest.fn();
  openTab = jest
    .spyOn(window, "open")
    .mockReturnValue({ location: { replace: navigate } });
});

afterEach(() => {
  act(() => root.unmount());
  jest.runOnlyPendingTimers();
  jest.useRealTimers();
  jest.restoreAllMocks();
  URL.createObjectURL = previousCreate;
  URL.revokeObjectURL = previousRevoke;
  delete global.IS_REACT_ACT_ENVIRONMENT;
});

async function renderModal({
  videoTitle = "Español en México",
  shadowed = query([2, 0]),
  saved = query([1, 1]),
  userId = "learner",
} = {}) {
  const supabase = {
    from: jest.fn(
      (table) =>
        ({ user_shadow_result: shadowed, video_view_focus_sentence: saved })[
          table
        ],
    ),
  };
  const onClose = jest.fn();
  await act(async () => {
    root.render(
      <VideoChatModal
        video={video}
        videoTitle={videoTitle}
        supabase={supabase}
        userId={userId}
        onClose={onClose}
      />,
    );
  });
  const button = (word) =>
    Array.from(host.querySelectorAll("button")).find((b) =>
      b.textContent.includes(word),
    );
  return { shadowed, saved, supabase, button, onClose };
}

test.each([
  ["whole", "¿Qué tal?\nMuy bien.\n¿Y tú?", "whole video"],
  [
    "shadowed",
    "¿Qué tal?\n¿Y tú?",
    "only the video segments I've already shadowed",
  ],
  ["saved", "Muy bien.", "only the video segments I've saved"],
])(
  "downloads %s transcript in video order before opening the chat",
  async (scope, text, prompt) => {
    const { button, onClose, shadowed, saved } = await renderModal();
    expect(shadowed.select).toHaveBeenCalledWith("segment_index:sentence");
    expect(shadowed.eq).toHaveBeenCalledWith("video_id", 73);
    expect(shadowed.eq).toHaveBeenCalledWith("user_id", "learner");
    expect(saved.select).toHaveBeenCalledWith("segment_index");
    expect(saved.eq).toHaveBeenCalledWith("video_view_id", 42);
    expect(download).not.toHaveBeenCalled();
    await act(async () => button(scope).click());
    expect(download).toHaveBeenCalledTimes(1);
    expect(download.mock.instances[0].download).toBe("Español en México.txt");
    const blob = URL.createObjectURL.mock.calls[0][0];
    expect(blob.type).toBe("text/plain;charset=utf-8");
    const contents = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsText(blob);
    });
    expect(contents).toBe(text);
    expect(download.mock.invocationCallOrder[0]).toBeLessThan(
      openTab.mock.invocationCallOrder[0],
    );
    const url = new URL(navigate.mock.calls[0][0]);
    expect(url.origin).toBe("https://chatgpt.com");
    expect(url.searchParams.get("q")).toContain(prompt);
    expect(url.searchParams.get("q")).toContain("attach");
    expect(decodeURIComponent(url.href)).not.toContain(text);
    expect(onClose).toHaveBeenCalled();
    jest.runOnlyPendingTimers();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:transcript");
  },
);

test.each([
  ["México: ¿Café / té?", "México ¿Café té.txt"],
  ["", "Transcript.txt"],
])("uses a safe filename for title %j", async (videoTitle, filename) => {
  const { button } = await renderModal({ videoTitle });
  await act(async () => button("whole").click());
  expect(download.mock.instances[0].download).toBe(filename);
});

test("includes segments beyond the first page of shadow results", async () => {
  const shadowed = query([500]);
  shadowed.range.mockResolvedValueOnce({
    data: Array.from({ length: 500 }, (_, segment_index) => ({
      segment_index,
    })),
  });
  const indices = await loadChatIndices(
    { from: () => shadowed },
    "learner",
    video,
    "shadowed",
  );
  expect(indices.size).toBe(501);
  expect(indices.has(500)).toBe(true);
  expect(shadowed.range.mock.calls).toEqual([
    [0, 499],
    [500, 999],
  ]);
});

test("empty or failed lookups never export the whole video by accident", async () => {
  const saved = query([]);
  saved.range.mockResolvedValue({ error: new Error("offline") });
  const { button } = await renderModal({ saved, shadowed: query([]) });
  expect(button("shadowed").disabled).toBe(true);
  expect(button("saved").disabled).toBe(true);
  expect(button("whole").disabled).toBe(false);
  expect(download).not.toHaveBeenCalled();
  expect(openTab).not.toHaveBeenCalled();
});

test("signed-out viewers can download only the whole transcript", async () => {
  const { supabase, button } = await renderModal({ userId: null });
  expect(supabase.from).not.toHaveBeenCalled();
  expect(button("saved").disabled).toBe(true);
  expect(button("shadowed").disabled).toBe(true);
  expect(button("whole").disabled).toBe(false);
});

test("a blocked popup keeps the matching prompt and link available", async () => {
  openTab.mockReturnValue(null);
  const { button, onClose } = await renderModal();
  await act(async () => button("saved").click());
  expect(download).toHaveBeenCalledTimes(1);
  expect(button("Open ChatGPT")).toBeDefined();
  expect(host.textContent).toContain("only the video segments I've saved");
  expect(onClose).not.toHaveBeenCalled();
});
