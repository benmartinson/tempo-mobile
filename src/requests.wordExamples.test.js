jest.mock("./helpers/streaming_helpers", () => ({}));
jest.mock("@react-native-async-storage/async-storage", () => ({}));

import { searchTranscriptWord, transcriptWord } from "./requests";

const video = (id) => ({
  id: String(id),
  video_id: "video-" + id,
  title: "Video " + id,
});
const segment = (id, word = "Mundo,", videoId = 2) => ({
  video_id: videoId,
  segment_id: id,
  text: "El  " + word,
  words: [
    { word: "El", start: 2, end: 2.4 },
    { word, start: 3, end: 3.5 },
  ],
  start: 2,
  end: 4,
});

function setup(...pages) {
  const controller = new AbortController();
  const query = {
    select: jest.fn().mockReturnThis(),
    in: jest.fn().mockReturnThis(),
    regexIMatch: jest.fn().mockReturnThis(),
    order: jest.fn().mockReturnThis(),
    range: jest.fn().mockReturnThis(),
    abortSignal: jest.fn(async () => ({ data: pages.shift() ?? [] })),
  };
  const supabase = { from: jest.fn(() => query) };
  const run = (word = "¿mundo?", videos = [video(1), video(2)]) =>
    searchTranscriptWord({
      supabase,
      word,
      videos,
      currentVideoId: "video-1",
      currentVideoRecordId: "1",
      signal: controller.signal,
    });
  return { run, query, supabase, controller };
}

test("uses the timestamp of the clicked word, excluding the current video and substrings", async () => {
  const { run, query } = setup([segment(1, "mundos"), segment(2)]);
  const results = await run();
  expect(query.in).toHaveBeenCalledWith("video_id", ["2"]);
  expect(query.regexIMatch).toHaveBeenCalledWith("text", "\\mmundo\\M");
  expect(results).toHaveLength(1);
  expect(results[0]).toMatchObject({
    videoId: "video-2",
    segmentId: 2,
    highlightStartIndex: 1,
    highlightEndIndex: 1,
    anchorTime: 3,
    start: 1.75,
    end: 4.75,
  });
});

test("excludes every segment of the source video before counting other clips", async () => {
  const { run, query } = setup([
    segment(3, "configuran", 1),
    segment(53, "configuran", 1),
    segment(18, "configuran", 2),
  ]);
  const matches = await run("configuran", [
    { ...video(1), id: 1, video_id: "alias" },
    { ...video(3), video_id: "video-1" },
    video(2),
  ]);
  expect(query.in).toHaveBeenCalledWith("video_id", ["2"]);
  expect(matches.map((clip) => clip.videoId)).toEqual(["video-2"]);
});

test.each([
  ["…Sí!", "sí"],
  ["¡a!", "a"],
  ["¿y?", "Y"],
  ["L’été", "l’été"],
])("accepts short and accented words like %s", async (raw, match) => {
  const { run } = setup([segment(1, match)]);
  expect(await run(raw)).toHaveLength(1);
});

test("preserves accents when locating the matching word", async () => {
  const row = segment(1, "sí");
  row.words[0].word = "si";
  const { run } = setup([row]);
  expect((await run("sí"))[0].anchorTime).toBe(3);
});

test("stops at nine usable results and requests only the remaining rows", async () => {
  const rows = Array.from({ length: 8 }, (_, i) => segment(i));
  const { run, query, supabase } = setup(
    [...rows, segment(8, "mundos")],
    [segment(9)],
  );
  const results = await run(
    "mundo",
    Array.from({ length: 945 }, (_, i) => video(i + 1)),
  );
  expect(results).toHaveLength(9);
  expect(query.range.mock.calls).toEqual([
    [0, 8],
    [9, 9],
  ]);
  expect(supabase.from).toHaveBeenCalledTimes(2);
});

test("continues through the library when earlier batches have no results", async () => {
  const { run, query } = setup();
  query.abortSignal.mockImplementation(async () => {
    const ids = query.in.mock.calls.at(-1)[1];
    return { data: ids.includes("945") ? [segment(1, "mundo", 945)] : [] };
  });
  const results = await run(
    "mundo",
    Array.from({ length: 945 }, (_, i) => video(i + 1)),
  );
  expect(results.map((match) => match.videoId)).toEqual(["video-945"]);
});

test("skips empty input and stops when the modal closes", async () => {
  const { run, controller, supabase } = setup();
  expect(transcriptWord("...")).toBe("");
  expect(await run("...")).toEqual([]);
  expect(await run("mundo", [video(1)])).toEqual([]);
  controller.abort();
  expect(await run()).toEqual([]);
  expect(supabase.from).not.toHaveBeenCalled();
});

test("distinguishes a failed request from a successful empty search", async () => {
  const { run, query } = setup();
  expect(await run()).toEqual([]);
  query.abortSignal.mockResolvedValueOnce({ error: { code: "timeout" } });
  await expect(run()).rejects.toThrow("Failed to search transcript segments");
});
