jest.mock("./helpers/streaming_helpers", () => ({}));
jest.mock("@react-native-async-storage/async-storage", () => ({}));

import { deleteFocusSentence, saveFocusSentence } from "./requests";
import {
  addFocusSentence,
  removeFocusSentence,
} from "./store/actions/dataActions";
import dataReducer from "./store/reducers/dataReducer";

const row = {
  id: 51,
  video_view_id: 19,
  segment_index: 0,
  sentence_index: 0,
  text: "Hola, ¿cómo estás?",
};

function setup(result) {
  const query = {
    insert: jest.fn().mockReturnThis(),
    delete: jest.fn().mockReturnThis(),
    eq: jest.fn().mockReturnThis(),
    select: jest.fn().mockReturnThis(),
    single: jest.fn().mockResolvedValue(result),
  };
  const supabase = { from: jest.fn(() => query) };
  const save = () =>
    saveFocusSentence({
      supabase,
      videoViewId: 19,
      sentenceIndex: 0,
      text: row.text,
    });
  const remove = () =>
    deleteFocusSentence({ supabase, videoViewId: 19, id: row.id });
  return { save, remove, query, supabase };
}

test("saves the full first segment using the existing focus sentence indices", async () => {
  const { save, query, supabase } = setup({ data: row });
  const saved = await save();
  expect(supabase.from).toHaveBeenCalledWith("video_view_focus_sentence");
  expect(query.insert).toHaveBeenCalledWith({
    video_view_id: 19,
    segment_index: 0,
    sentence_index: 0,
    text: row.text,
  });
  const state = { currentVideo: { videoViewId: 19, focusSentences: [] } };
  const next = dataReducer(state, addFocusSentence(saved));
  expect(next.currentVideo.focusSentences).toEqual([row]);
});

test("propagates a rejected save so the button can be retried", async () => {
  const { save } = setup({ error: new Error("Save failed") });
  await expect(save()).rejects.toThrow("Save failed");
});

test("a late response cannot mark a different video as saved", () => {
  const state = { currentVideo: { videoViewId: 20, focusSentences: [] } };
  expect(dataReducer(state, addFocusSentence(row))).toBe(state);
});

test("removes only the selected saved row for the current video view", async () => {
  const { remove, query, supabase } = setup({ data: { id: row.id } });
  await remove();
  expect(supabase.from).toHaveBeenCalledWith("video_view_focus_sentence");
  expect(query.delete).toHaveBeenCalledTimes(1);
  expect(query.eq).toHaveBeenCalledWith("video_view_id", 19);
  expect(query.eq).toHaveBeenCalledWith("id", row.id);
  expect(query.single).toHaveBeenCalledTimes(1);
  const other = { ...row, id: 52, segment_index: 1, sentence_index: 1 };
  const state = {
    currentVideo: { videoViewId: 19, focusSentences: [row, other] },
  };
  const next = dataReducer(state, removeFocusSentence(row.id));
  expect(next.currentVideo.focusSentences).toEqual([other]);
});

test("reports a failed removal so the saved button can be retried", async () => {
  const { remove } = setup({ error: new Error("No row deleted") });
  await expect(remove()).rejects.toThrow("No row deleted");
});
