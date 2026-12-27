jest.mock("./helpers/streaming_helpers", () => ({}));
jest.mock("./helpers/backendFetch", () => ({ backendFetch: jest.fn() }));
jest.mock("@react-native-async-storage/async-storage", () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
}));

import AsyncStorage from "@react-native-async-storage/async-storage";
import { backendFetch } from "./helpers/backendFetch";
import { fetchRecallTranslation } from "./requests";

const load = (changes = {}) =>
  fetchRecallTranslation({
    text: "Se fue.",
    translationLanguage: "en",
    previousText: "Llegó María.",
    nextText: "Era tarde.",
    signal: new AbortController().signal,
    ...changes,
  });

let stored;
beforeEach(() => {
  jest.resetAllMocks();
  stored = new Map();
  AsyncStorage.getItem.mockImplementation(
    async (key) => stored.get(key) ?? null,
  );
  AsyncStorage.setItem.mockImplementation(async (key, value) =>
    stored.set(key, value),
  );
  backendFetch.mockResolvedValue({
    ok: true,
    json: async () => ({ translation: " She left. " }),
  });
});

test("an identical request reuses the translation from device storage", async () => {
  expect(await load()).toBe("She left.");
  expect(AsyncStorage.setItem).toHaveBeenCalledTimes(1);
  expect(await load()).toBe("She left.");
  expect(backendFetch).toHaveBeenCalledTimes(1);
});

test.each([
  { translationLanguage: "fr" },
  { previousText: "Llegó Juan." },
  { nextText: undefined },
  { text: "Volvió." },
])("changing %j requests a fresh translation", async (changes) => {
  await load();
  await load(changes);
  await load();
  expect(backendFetch).toHaveBeenCalledTimes(2);
});

test("a failed or blank translation can be retried", async () => {
  backendFetch
    .mockResolvedValueOnce({ ok: false })
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ translation: " " }),
    });
  await expect(load()).rejects.toThrow();
  await expect(load()).rejects.toThrow();
  expect(AsyncStorage.setItem).not.toHaveBeenCalled();
  expect(await load()).toBe("She left.");
  expect(backendFetch).toHaveBeenCalledTimes(3);
});

test("unavailable or corrupted storage does not block translation", async () => {
  AsyncStorage.getItem
    .mockResolvedValueOnce("invalid")
    .mockRejectedValueOnce(new Error("blocked"));
  AsyncStorage.setItem.mockRejectedValueOnce(new Error("full"));
  expect(await load()).toBe("She left.");
});

test("leaving during a device lookup prevents the network request", async () => {
  const controller = new AbortController();
  const pending = load({ signal: controller.signal });
  controller.abort();
  await expect(pending).rejects.toThrow();
  expect(backendFetch).not.toHaveBeenCalled();
});

test("the oldest translation is evicted when the cache fills", async () => {
  await load();
  for (let i = 0; i < 200; i++) await load({ text: String(i) });
  await load({ text: "199" });
  expect(backendFetch).toHaveBeenCalledTimes(201);
  await load();
  expect(backendFetch).toHaveBeenCalledTimes(202);
});
