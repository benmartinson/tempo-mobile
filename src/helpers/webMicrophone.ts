import { Platform } from "react-native";

export const isMacBrowser =
  Platform.OS === "web" &&
  typeof navigator !== "undefined" &&
  /Macintosh|MacIntel/.test(`${navigator.userAgent} ${navigator.platform}`) &&
  !(navigator.maxTouchPoints > 1);

const phone = /iphone|continuity (camera|microphone)/i;
const builtIn = /macbook|imac|mac studio|built[- ]?in|internal mic/i;
const selectMacMic =
  "Select a Mac microphone in System Settings → Sound → Input, then try again.";

export class SilentMicrophoneError extends Error {
  constructor(label?: string) {
    super(
      `No sound detected from ${label || "the microphone"}. Check your Mac’s input level and try again.`,
    );
  }
}

export function macMicrophoneError(error: unknown) {
  if (error instanceof SilentMicrophoneError) return error.message;
  if (globalThis.isSecureContext === false) {
    return "Microphone access requires HTTPS or localhost.";
  }
  if (error instanceof Error && error.name === "NotAllowedError") {
    return "Microphone permission is blocked. Allow microphone access in your browser's site settings, then try again.";
  }
  if (
    error instanceof Error &&
    (error.message === selectMacMic ||
      ["NotFoundError", "OverconstrainedError"].includes(error.name))
  )
    return selectMacMic;
  return "Couldn’t open the microphone. Check the input in System Settings → Sound and try again.";
}

function chooseInput(devices: MediaDeviceInfo[]) {
  const inputs = devices.filter((device) => device.kind === "audioinput");
  const preferred = inputs.find((d) => d.deviceId === "default") ?? inputs[0];
  const available = inputs.filter(
    (d) =>
      d.label &&
      d.deviceId &&
      d.deviceId !== "default" &&
      d.deviceId !== "communications" &&
      !phone.test(d.label),
  );

  // Pin the physical device behind a safe default (including headsets).
  // The browser's "default" alias can change while a phone is plugged in.
  if (preferred?.label && !phone.test(preferred.label)) {
    const match = available.find(
      (d) =>
        d === preferred ||
        (d.groupId && d.groupId === preferred.groupId) ||
        preferred.label.endsWith(d.label),
    );
    if (match) return match;
  }
  const local = available.find((d) => builtIn.test(d.label)) ?? available[0];
  if (!local && inputs.some((d) => phone.test(d.label))) {
    throw new Error(selectMacMic);
  }
  return local;
}

function release(stream: MediaStream) {
  stream.getTracks().forEach((track) => track.stop());
}

export async function openWebMicrophone(
  constraints?: MediaTrackConstraints,
): Promise<MediaStream> {
  const devices = navigator.mediaDevices;
  if (!isMacBrowser) return devices.getUserMedia({ audio: true });

  const list = async () => chooseInput(await devices.enumerateDevices());
  const isPhone = (stream: MediaStream) =>
    stream.getAudioTracks().some((track) => phone.test(track.label));
  let input = await list();
  if (!input) {
    // Browsers may hide device labels until permission is granted. Recheck
    // while the stream is open, before starting a recorder on any device.
    const initial = await devices.getUserMedia({ audio: constraints ?? true });
    if (!isPhone(initial)) return initial;
    try {
      input = await list();
    } finally {
      release(initial);
    }
    if (!input) throw new Error(selectMacMic);
  }
  const stream = await devices.getUserMedia({
    audio: { ...constraints, deviceId: { exact: input.deviceId } },
  });
  if (isPhone(stream)) {
    release(stream);
    throw new Error(selectMacMic);
  }
  return stream;
}

// A live built-in mic normally has some background signal with processing
// disabled. Only retry for exact digital zero, never require speech to start.
async function hasInputSignal(stream: MediaStream, signal: AbortSignal) {
  if (typeof AudioContext === "undefined") return true;
  let context: AudioContext | undefined;
  try {
    context = new AudioContext();
    const analyser = context.createAnalyser();
    context.createMediaStreamSource(stream).connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    for (let i = 0; i < 10 && !signal.aborted; i++) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      if (context.state !== "running") return true;
      analyser.getFloatTimeDomainData(samples);
      if (samples.some((sample) => sample !== 0)) return true;
    }
    return false;
  } catch {
    // This optional check must not prevent capture if Web Audio is blocked.
    return true;
  } finally {
    void context?.close().catch(() => {});
  }
}

async function openRecordingInput(signal: AbortSignal): Promise<MediaStream> {
  // The video is muted during practice. Avoid call-style processing that can
  // suppress the learner's voice or adjust the Mac's input gain between takes.
  let label: string | undefined;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (signal.aborted) throw new Error("Recording cancelled");
    const stream = await openWebMicrophone({
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
    });
    const [track] = stream.getAudioTracks();
    // Some devices return a stream before they start delivering samples.
    for (let i = 0; i < 20 && track?.muted && !signal.aborted; i++) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    // Check the first stream only. The OS may be gating a quiet room to
    // silence, so allow a live replacement to record and check it on stop.
    const probe = attempt === 0 && builtIn.test(track?.label ?? "");
    if (
      track?.readyState === "live" &&
      track.enabled &&
      !track.muted &&
      !signal.aborted &&
      (!probe || (await hasInputSignal(stream, signal)))
    ) {
      return stream;
    }
    label = track?.label;
    release(stream);
  }
  if (signal.aborted) throw new Error("Recording cancelled");
  throw new SilentMicrophoneError(label);
}

async function isSilentRecording(blob: Blob): Promise<boolean> {
  // A nonempty WebM can encode nothing but silence. Check the actual samples
  // before spending a transcription credit, even if the track reported live.
  if (typeof OfflineAudioContext === "undefined") return false;
  try {
    const context = new OfflineAudioContext(1, 1, 16000);
    const audio = await context.decodeAudioData(await blob.arrayBuffer());
    for (let channel = 0; channel < audio.numberOfChannels; channel++) {
      const samples = audio.getChannelData(channel);
      if (samples.some((value) => Math.abs(value) > 0.0001)) return false;
    }
    return true;
  } catch {
    // A browser can support recording a format it cannot decode via Web Audio.
    return false;
  }
}

// Expo Audio's web recorder always opens the default input, even after setInput().
export async function startMacRecording(
  options: MediaRecorderOptions,
  signal: AbortSignal,
) {
  const stream = await openRecordingInput(signal);
  try {
    // The user may have left the video while the permission prompt was open.
    if (signal.aborted) throw new Error("Recording cancelled");
    const recorder = new MediaRecorder(stream, {
      bitsPerSecond: options.bitsPerSecond,
      ...(options.mimeType && MediaRecorder.isTypeSupported(options.mimeType)
        ? { mimeType: options.mimeType }
        : {}),
    });
    const chunks: Blob[] = [];
    recorder.ondataavailable = ({ data }) => {
      if (data.size) chunks.push(data);
    };
    const stopped = new Promise<void>((resolve) => {
      recorder.onstop = () => {
        release(stream);
        resolve();
      };
    });
    recorder.start();
    return {
      uri: null as string | null,
      async stop() {
        if (recorder.state !== "inactive") {
          try {
            recorder.stop();
          } catch (error) {
            release(stream);
            throw error;
          }
        }
        await stopped;
        if (signal.aborted) return;
        const blob = new Blob(chunks, { type: recorder.mimeType });
        if (!blob.size || (await isSilentRecording(blob))) {
          throw new SilentMicrophoneError(stream.getAudioTracks()[0]?.label);
        }
        if (!signal.aborted) this.uri = URL.createObjectURL(blob);
      },
    };
  } catch (error) {
    release(stream);
    throw error;
  }
}
