jest.mock("expo-constants", () => ({
  expoConfig: {
    extra: {
      devBaseUrl: "http://192.168.1.10:8000",
      productionBaseUrl: "https://api.example.com",
    },
  },
}));
jest.mock("react-native", () => ({ Platform: { OS: mockPlatform } }));

let mockPlatform;
const originalDev = global.__DEV__;
const originalFetch = global.fetch;

afterEach(() => {
  global.__DEV__ = originalDev;
  global.fetch = originalFetch;
});

test.each([
  [true, "web", "http://localhost:8000"],
  [true, "ios", "http://192.168.1.10:8000"],
  [false, "web", "https://api.example.com"],
  [false, "android", "https://api.example.com"],
])(
  "transcription uses the right API for dev=%s on %s",
  async (dev, platform, baseUrl) => {
    global.__DEV__ = dev;
    mockPlatform = platform;
    global.fetch = jest.fn();
    let backendFetch;
    jest.isolateModules(() => {
      backendFetch = require("./backendFetch").backendFetch;
    });
    const path = "/api/transcribe?language=es&billing_mode=segment";
    const body = new FormData();
    await backendFetch(path, { method: "POST", body });
    expect(global.fetch).toHaveBeenCalledWith(
      baseUrl + path,
      expect.objectContaining({ method: "POST", body }),
    );
  },
);
