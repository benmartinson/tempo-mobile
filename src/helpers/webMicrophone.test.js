/** @jest-environment jsdom */
jest.mock("react-native", () => ({ Platform: { OS: "web" } }));

Object.defineProperty(navigator, "platform", { value: "MacIntel" });
const devices = { enumerateDevices: jest.fn(), getUserMedia: jest.fn() };
Object.defineProperty(navigator, "mediaDevices", { value: devices });
const {
  openWebMicrophone,
  startMacRecording,
  macMicrophoneError,
} = require("./webMicrophone");

const mic = (deviceId, label, groupId) => ({
  kind: "audioinput",
  deviceId,
  label,
  groupId,
});
const phone = mic("phone", "Sam's iPhone Microphone");
const laptop = mic("laptop", "MacBook Pro Microphone (Built-in)");
const headphones = mic("headphones", "Bluetooth Headset", "bt");
function stream(device) {
  const track = {
    label: device.label,
    enabled: true,
    muted: false,
    readyState: "live",
    stop: jest.fn(),
  };
  return { track, getTracks: () => [track], getAudioTracks: () => [track] };
}

const originalRecorder = global.MediaRecorder;
const originalCreateUrl = URL.createObjectURL;
const originalDecoder = global.OfflineAudioContext;
const originalContext = global.AudioContext;
const originalArrayBuffer = Blob.prototype.arrayBuffer;
afterEach(() => {
  jest.useRealTimers();
  jest.resetAllMocks();
  global.MediaRecorder = originalRecorder;
  URL.createObjectURL = originalCreateUrl;
  global.OfflineAudioContext = originalDecoder;
  global.AudioContext = originalContext;
  Blob.prototype.arrayBuffer = originalArrayBuffer;
});

test.each(["Default - Sam's iPhone Microphone", "Default - Continuity Camera"])(
  "avoids opening the phone when the default is %s",
  async (label) => {
    devices.enumerateDevices.mockResolvedValue([
      mic("default", label),
      phone,
      headphones,
      laptop,
    ]);
    const local = stream(laptop);
    devices.getUserMedia.mockResolvedValue(local);
    expect(await openWebMicrophone()).toBe(local);
    expect(devices.getUserMedia.mock.calls).toEqual([
      [{ audio: { deviceId: { exact: "laptop" } } }],
    ]);
  },
);

test("keeps a Bluetooth default and rechecks inputs after a device change", async () => {
  devices.enumerateDevices
    .mockResolvedValueOnce([
      mic("default", "Default", "bt"),
      laptop,
      headphones,
      phone,
    ])
    .mockResolvedValueOnce([phone, laptop]);
  devices.getUserMedia
    .mockResolvedValueOnce(stream(headphones))
    .mockResolvedValueOnce(stream(laptop));
  await openWebMicrophone();
  await openWebMicrophone();
  expect(
    devices.getUserMedia.mock.calls.map(([c]) => c.audio.deviceId.exact),
  ).toEqual(["headphones", "laptop"]);
});

test("if labels were hidden before permission, releases a phone stream before opening the Mac mic", async () => {
  const unwanted = stream(phone);
  const local = stream(laptop);
  devices.enumerateDevices
    .mockResolvedValueOnce([mic("", "")])
    .mockResolvedValueOnce([phone, laptop]);
  devices.getUserMedia
    .mockResolvedValueOnce(unwanted)
    .mockImplementationOnce(async () => {
      expect(unwanted.track.stop).toHaveBeenCalledTimes(1);
      return local;
    });
  expect(await openWebMicrophone()).toBe(local);
  expect(devices.getUserMedia).toHaveBeenLastCalledWith({
    audio: { deviceId: { exact: "laptop" } },
  });
});

test("never knowingly opens an iPhone as the only microphone", async () => {
  devices.enumerateDevices.mockResolvedValue([phone]);
  await expect(openWebMicrophone()).rejects.toThrow("Sound");
  expect(devices.getUserMedia).not.toHaveBeenCalled();
});

test("permission denial does not trigger a second attempt on the default mic", async () => {
  devices.enumerateDevices.mockResolvedValue([phone, laptop]);
  const denied = new DOMException("Denied", "NotAllowedError");
  devices.getUserMedia.mockRejectedValue(denied);
  await expect(openWebMicrophone()).rejects.toBe(denied);
  expect(macMicrophoneError(denied)).toContain("permission");
  expect(devices.getUserMedia).toHaveBeenCalledTimes(1);
});

function mockRecorder() {
  const start = jest.fn();
  global.MediaRecorder = jest.fn().mockImplementation(() => ({
    mimeType: "audio/webm",
    start,
    stop() {
      this.ondataavailable({ data: new Blob(["recording"]) });
      this.onstop();
    },
  }));
  global.MediaRecorder.isTypeSupported = () => true;
  URL.createObjectURL = jest.fn(() => "blob:recording");
  return start;
}

test("the recording uses the selected stream and releases it when stopped", async () => {
  const local = stream(laptop);
  devices.enumerateDevices.mockResolvedValue([phone, laptop]);
  devices.getUserMedia.mockResolvedValue(local);
  const start = mockRecorder();
  const options = { mimeType: "audio/webm", bitsPerSecond: 128000 };
  const recording = await startMacRecording(
    options,
    new AbortController().signal,
  );
  expect(global.MediaRecorder).toHaveBeenCalledWith(local, options);
  expect(start).toHaveBeenCalledTimes(1);
  expect(local.track.stop).not.toHaveBeenCalled();
  await recording.stop();
  expect(local.track.stop).toHaveBeenCalledTimes(1);
  expect(recording.uri).toBe("blob:recording");
});

test("reopens a stuck second input without falling back to the phone", async () => {
  jest.useFakeTimers();
  mockRecorder();
  const first = stream(laptop);
  const stuck = stream(laptop);
  stuck.track.muted = true;
  const fresh = stream(laptop);
  devices.enumerateDevices.mockResolvedValue([phone, laptop]);
  devices.getUserMedia
    .mockResolvedValueOnce(first)
    .mockResolvedValueOnce(stuck)
    .mockResolvedValueOnce(fresh);
  const take = await startMacRecording({}, new AbortController().signal);
  await take.stop();
  const retry = startMacRecording({}, new AbortController().signal);
  await jest.advanceTimersByTimeAsync(1100);
  const second = await retry;
  expect(global.MediaRecorder.mock.calls.map(([input]) => input)).toEqual([
    first,
    fresh,
  ]);
  expect(stuck.track.stop).toHaveBeenCalledTimes(1);
  await second.stop();
  expect(URL.createObjectURL).toHaveBeenCalledTimes(2);
  for (const [request] of devices.getUserMedia.mock.calls) {
    expect(request.audio).toEqual({
      deviceId: { exact: "laptop" },
      autoGainControl: false,
      noiseSuppression: false,
      echoCancellation: false,
    });
  }
});

test("a live MacBook mic delivering zeros is reopened before capture", async () => {
  jest.useFakeTimers();
  mockRecorder();
  const silent = stream(laptop);
  const fresh = stream(laptop);
  devices.enumerateDevices.mockResolvedValue([laptop]);
  devices.getUserMedia
    .mockResolvedValueOnce(silent)
    .mockResolvedValueOnce(fresh);
  const close = jest.fn(async () => {});
  global.AudioContext = jest.fn(() => ({
    state: "running",
    createAnalyser: () => ({
      fftSize: 128,
      getFloatTimeDomainData: (samples) => samples.fill(0),
    }),
    createMediaStreamSource: () => ({ connect: jest.fn() }),
    close,
  }));
  const pending = startMacRecording({}, new AbortController().signal);
  await jest.advanceTimersByTimeAsync(600);
  const recording = await pending;
  expect(silent.track.stop).toHaveBeenCalledTimes(1);
  expect(close).toHaveBeenCalledTimes(1);
  expect(global.MediaRecorder.mock.calls.map(([input]) => input)).toEqual([
    fresh,
  ]);
  await recording.stop();
});

test("unavailable tracks are released and reported after one retry", async () => {
  mockRecorder();
  const ended = stream(laptop);
  ended.track.readyState = "ended";
  const disabled = stream(laptop);
  disabled.track.enabled = false;
  devices.enumerateDevices.mockResolvedValue([laptop]);
  devices.getUserMedia
    .mockResolvedValueOnce(ended)
    .mockResolvedValueOnce(disabled);
  await expect(
    startMacRecording({}, new AbortController().signal),
  ).rejects.toThrow("MacBook");
  expect(ended.track.stop).toHaveBeenCalledTimes(1);
  expect(disabled.track.stop).toHaveBeenCalledTimes(1);
  expect(global.MediaRecorder).not.toHaveBeenCalled();
});

test("a nonempty silent recording cannot be submitted, and the next take works", async () => {
  mockRecorder();
  devices.enumerateDevices.mockResolvedValue([laptop]);
  devices.getUserMedia.mockImplementation(async () => stream(laptop));
  Blob.prototype.arrayBuffer = async () => new ArrayBuffer(1);
  const decodeAudioData = jest
    .fn()
    .mockResolvedValueOnce({
      numberOfChannels: 1,
      getChannelData: () => new Float32Array(500),
    })
    .mockResolvedValueOnce({
      numberOfChannels: 1,
      getChannelData: () => new Float32Array([0, -0.02]),
    });
  global.OfflineAudioContext = jest.fn(() => ({ decodeAudioData }));
  const silent = await startMacRecording({}, new AbortController().signal);
  await expect(silent.stop()).rejects.toThrow("No sound detected");
  expect(silent.uri).toBeNull();
  expect(URL.createObjectURL).not.toHaveBeenCalled();
  const next = await startMacRecording({}, new AbortController().signal);
  await next.stop();
  expect(next.uri).toBe("blob:recording");
});

test("releases the microphone on recorder startup failure", async () => {
  const local = stream(laptop);
  devices.enumerateDevices.mockResolvedValue([laptop]);
  devices.getUserMedia.mockResolvedValue(local);
  global.MediaRecorder = jest.fn(() => {
    throw new Error("Unavailable");
  });
  await expect(
    startMacRecording({}, new AbortController().signal),
  ).rejects.toThrow("Unavailable");
  expect(local.track.stop).toHaveBeenCalledTimes(1);
});

test("leaving while waiting for microphone access releases the stream without recording", async () => {
  const local = stream(laptop);
  const session = new AbortController();
  devices.enumerateDevices.mockResolvedValue([laptop]);
  devices.getUserMedia.mockImplementation(async () => {
    session.abort();
    return local;
  });
  global.MediaRecorder = jest.fn();
  await expect(startMacRecording({}, session.signal)).rejects.toThrow(
    "cancelled",
  );
  expect(global.MediaRecorder).not.toHaveBeenCalled();
  expect(local.track.stop).toHaveBeenCalledTimes(1);
});
