jest.mock("react-native-url-polyfill/auto", () => ({}));
jest.mock("expo-constants", () => ({ expoConfig: { extra: {} } }));
jest.mock("@supabase/supabase-js", () => ({
  createClient: (_url, _key, options) => ({ fetch: options.global.fetch }),
}));

import { setClerkSupabaseTokenGetter, supabase } from "./supabase";

const originalDev = global.__DEV__;

afterEach(() => {
  global.__DEV__ = originalDev;
  setClerkSupabaseTokenGetter(undefined);
  jest.restoreAllMocks();
});

async function requestAuthorization() {
  const send = jest.spyOn(global, "fetch").mockResolvedValue({});
  await supabase.fetch("https://example.com/rest/v1/channel", {
    headers: { Authorization: "Bearer guest" },
  });
  return send.mock.calls[0][1].headers.get("Authorization");
}

test("development sends the Clerk session token to Supabase", async () => {
  global.__DEV__ = true;
  const getToken = jest.fn().mockResolvedValue("session");
  setClerkSupabaseTokenGetter(getToken);
  expect(await requestAuthorization()).toBe("Bearer session");
  expect(getToken).toHaveBeenCalledWith();
});

test("production keeps the Supabase JWT template", async () => {
  global.__DEV__ = false;
  const getToken = jest.fn().mockResolvedValue("custom");
  setClerkSupabaseTokenGetter(getToken);
  expect(await requestAuthorization()).toBe("Bearer custom");
  expect(getToken).toHaveBeenCalledWith({ template: "supabase" });
});

test("signed-out requests retain Supabase's anonymous authorization", async () => {
  expect(await requestAuthorization()).toBe("Bearer guest");
});
