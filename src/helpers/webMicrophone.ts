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

export function macMicrophoneError(error: unknown) {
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

export async function openWebMicrophone(): Promise<MediaStream> {
  const devices = navigator.mediaDevices;
  if (!isMacBrowser) return devices.getUserMedia({ audio: true });

  const list = async () => chooseInput(await devices.enumerateDevices());
  const isPhone = (stream: MediaStream) =>
    stream.getAudioTracks().some((track) => phone.test(track.label));
  let input = await list();
  if (!input) {
    // Browsers may hide device labels until permission is granted. Recheck
    // while the stream is open, before starting a recorder on any device.
    const initial = await devices.getUserMedia({ audio: true });
    if (!isPhone(initial)) return initial;
    try {
      input = await list();
    } finally {
      release(initial);
    }
    if (!input) throw new Error(selectMacMic);
  }
  const stream = await devices.getUserMedia({
    audio: { deviceId: { exact: input.deviceId } },
  });
  if (isPhone(stream)) {
    release(stream);
    throw new Error(selectMacMic);
  }
  return stream;
}

// Expo Audio's web recorder always opens the default input, even after setInput().
export async function startMacRecording(
  options: MediaRecorderOptions,
  signal: AbortSignal,
) {
  const stream = await openWebMicrophone();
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
        if (!chunks.length) throw new Error("No microphone audio captured");
        this.uri = URL.createObjectURL(
          new Blob(chunks, { type: recorder.mimeType }),
        );
      },
    };
  } catch (error) {
    release(stream);
    throw error;
  }
}
