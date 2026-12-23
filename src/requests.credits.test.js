jest.mock("./helpers/streaming_helpers", () => ({}));
jest.mock("@react-native-async-storage/async-storage", () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
}));

import AsyncStorage from "@react-native-async-storage/async-storage";
import { fetchUserCredits } from "./requests";

beforeEach(() => {
  jest.clearAllMocks();
  AsyncStorage.getItem.mockResolvedValue(null);
  AsyncStorage.setItem.mockResolvedValue(undefined);
});

function creditRequest(...results) {
  const query = {
    select: jest.fn().mockReturnThis(),
    eq: jest.fn().mockReturnThis(),
    upsert: jest.fn().mockReturnThis(),
    maybeSingle: jest.fn(async () => results.shift()),
  };
  const supabase = { from: jest.fn(() => query) };
  const load = (options = {}) =>
    fetchUserCredits({
      supabase,
      userId: "user_test",
      initializeIfMissing: true,
      ...options,
    });
  return { load, query, supabase };
}

test("sign-in creates a missing balance with the first-device grant", async () => {
  const { load, query, supabase } = creditRequest(
    { data: null },
    { data: { credits: 30 } },
  );
  expect(await load()).toBe(30);
  expect(supabase.from).toHaveBeenCalledWith("user_credits");
  expect(query.eq).toHaveBeenCalledWith("user_id", "user_test");
  expect(query.upsert).toHaveBeenCalledWith(
    { user_id: "user_test", credits: 30 },
    { onConflict: "user_id", ignoreDuplicates: true },
  );
  expect(AsyncStorage.setItem).toHaveBeenCalledWith(
    "initial_credits_granted",
    "true",
  );
});

test("other accounts on the same device still receive 10 credits", async () => {
  AsyncStorage.getItem.mockResolvedValueOnce("true");
  const { load, query } = creditRequest(
    { data: null },
    { data: { credits: 10 } },
  );
  expect(await load()).toBe(10);
  expect(query.upsert).toHaveBeenCalledWith(
    { user_id: "user_test", credits: 10 },
    { onConflict: "user_id", ignoreDuplicates: true },
  );
  expect(AsyncStorage.setItem).not.toHaveBeenCalled();
});

test.each([0, 17, 2300])(
  "sign-in preserves a balance of %i",
  async (credits) => {
    const { load, query } = creditRequest({ data: { credits } });
    expect(await load()).toBe(credits);
    expect(query.upsert).not.toHaveBeenCalled();
  },
);

test("a concurrent insert returns the other session's balance", async () => {
  const { load, query } = creditRequest(
    { data: null },
    { data: null },
    { data: { credits: 995 } },
  );
  expect(await load()).toBe(995);
  expect(query.upsert).toHaveBeenCalledTimes(1);
  expect(AsyncStorage.setItem).not.toHaveBeenCalled();
});

test("guest sessions and balance checks never grant credits", async () => {
  const { load, query, supabase } = creditRequest({ data: null });
  expect(await load({ userId: null })).toBeNull();
  expect(supabase.from).not.toHaveBeenCalled();
  expect(await load({ initializeIfMissing: false })).toBeNull();
  expect(query.upsert).not.toHaveBeenCalled();
});

test("a failed lookup is not treated as a missing row", async () => {
  const { load, query } = creditRequest({ error: { code: "PGRST301" } });
  const log = jest.spyOn(console, "error").mockImplementation(() => {});
  try {
    expect(await load()).toBeNull();
    expect(query.upsert).not.toHaveBeenCalled();
  } finally {
    log.mockRestore();
  }
});
