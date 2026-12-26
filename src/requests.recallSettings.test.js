jest.mock("./helpers/streaming_helpers", () => ({}));
jest.mock("@react-native-async-storage/async-storage", () => ({}));

import { persistUserSettings, restoreUserUIState } from "./requests";

test("saves the recall distance and restores it on the next sign-in", async () => {
  const row = { translation_language: "fr" };
  const query = {
    upsert: jest.fn(async (update) => {
      Object.assign(row, update);
      return { error: null };
    }),
    select: jest.fn().mockReturnThis(),
    eq: jest.fn().mockReturnThis(),
    single: jest.fn(async () => ({ data: row })),
  };
  const supabase = { from: jest.fn(() => query) };
  const session = { supabase, userId: "learner" };
  const load = async () => (await restoreUserUIState(session)).settings;

  expect((await load()).reviewFrequency).toBe(3);
  await persistUserSettings({ ...session, settings: { reviewFrequency: 5 } });
  expect(supabase.from).toHaveBeenCalledWith("user_ui_state");
  expect(query.upsert).toHaveBeenCalledWith(
    { user_id: "learner", review_frequency: 5, updated_at: expect.any(Date) },
    { onConflict: "user_id" },
  );
  expect(await load()).toMatchObject({
    reviewFrequency: 5,
    translationLanguage: "fr",
  });
  expect(query.eq).toHaveBeenCalledWith("user_id", "learner");
  row.review_frequency = 0;
  expect((await load()).reviewFrequency).toBe(3);
});
