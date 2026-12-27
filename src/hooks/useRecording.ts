import { useState, useRef, useEffect, useCallback } from "react";
import {
  useAudioRecorder,
  useAudioRecorderState,
  type AudioRecorder,
} from "expo-audio";
import { activateKeepAwakeAsync, deactivateKeepAwake } from "expo-keep-awake";
import {
  isMacBrowser,
  openWebMicrophone,
  SilentMicrophoneError,
  startMacRecording,
  macMicrophoneError,
} from "../helpers/webMicrophone";
import {
  getRecordingConfig,
  requestMicrophonePermission,
  setAudioModeForRecording,
} from "../helpers/streaming_helpers";

const SILENCE_THRESHOLD = -20; // dB — below this is considered silence
const SILENCE_DURATION = 5000; // ms of silence before auto-stop

export interface UseRecordingOptions {
  onRecordingComplete: (audioUri: string) => void;
  onError?: (message: string) => void;
  /** Skip setAudioModeForRecording calls — caller manages audio session */
  skipAudioModeChange?: boolean;
}

export interface UseRecordingReturn {
  isRecording: boolean;
  hasPermission: boolean | null;
  passedSilenceThreshold: boolean;
  requestPermission: () => Promise<boolean>;
  getRecorderUri: () => string | null;
  startRecording: () => Promise<boolean>;
  stopRecording: (userTrashed?: boolean) => Promise<string | null>;
  cleanup: () => Promise<void>;
}

export const useRecording = (
  options: UseRecordingOptions,
): UseRecordingReturn => {
  const [isRecording, setIsRecording] = useState(false);
  const [hasPermission, setHasPermission] = useState<boolean | null>(null);
  const recorder = useAudioRecorder(getRecordingConfig());

  const recordingRef = useRef<Pick<AudioRecorder, "stop" | "uri"> | null>(null);
  const macSession = useRef<AbortController | null>(null);
  const hasSpokenRef = useRef(false);
  const silenceStartRef = useRef<number | null>(null);
  const [passedSilenceThreshold, setPassedSilenceThreshold] = useState(false);

  const recorderState = useAudioRecorderState(recorder, 200);

  // Silence detection: flag when 4s of silence detected after speech
  useEffect(() => {
    if (!isRecording) {
      hasSpokenRef.current = false;
      silenceStartRef.current = null;
      setPassedSilenceThreshold(false);
      return;
    }

    const metering = recorderState.metering;
    if (metering == null) return;

    if (metering > SILENCE_THRESHOLD) {
      hasSpokenRef.current = true;
      silenceStartRef.current = null;
    } else if (hasSpokenRef.current) {
      if (silenceStartRef.current == null) {
        silenceStartRef.current = Date.now();
      } else if (Date.now() - silenceStartRef.current >= SILENCE_DURATION) {
        console.log("passed");
        setPassedSilenceThreshold(true);
      }
    }
  }, [recorderState.metering, isRecording]);

  // Store callbacks in refs to avoid stale closures
  const onRecordingCompleteRef = useRef(options.onRecordingComplete);
  const onErrorRef = useRef(options.onError);

  // Update refs when callbacks change
  useEffect(() => {
    onRecordingCompleteRef.current = options.onRecordingComplete;
    onErrorRef.current = options.onError;
  }, [options.onRecordingComplete, options.onError]);

  const requestPermission = useCallback(async (): Promise<boolean> => {
    try {
      if (isMacBrowser) {
        const stream = await openWebMicrophone();
        stream.getTracks().forEach((track) => track.stop());
        setHasPermission(true);
        return true;
      }
      const granted = await requestMicrophonePermission();
      setHasPermission(granted);
      if (!granted) {
        onErrorRef.current?.(
          "Microphone permission is required for speech recognition",
        );
      }
      return granted;
    } catch (err) {
      onErrorRef.current?.(
        isMacBrowser
          ? macMicrophoneError(err)
          : "Failed to request microphone permission",
      );
      console.error("Permission error:", err);
      setHasPermission(false);
      return false;
    }
  }, []);

  const cleanup = useCallback(async () => {
    macSession.current?.abort();
    macSession.current = null;
    if (recordingRef.current) {
      try {
        await recordingRef.current.stop();
      } catch (err) {
        // Recording may already be stopped
      }
      recordingRef.current = null;
      deactivateKeepAwake("recording");
    }
  }, []);

  // Opening a video on a Mac should never connect to a Continuity microphone.
  useEffect(() => {
    if (!isMacBrowser) requestPermission();

    // Cleanup on unmount
    return () => {
      cleanup();
    };
  }, [cleanup, requestPermission]);

  const startRecording = useCallback(async () => {
    if (macSession.current) return false;
    if (!isMacBrowser && !hasPermission) {
      const granted = await requestPermission();
      if (!granted) {
        return false;
      }
    }

    const session = isMacBrowser ? new AbortController() : null;
    macSession.current = session;
    try {
      // Configure audio mode for recording
      if (!options.skipAudioModeChange) {
        await setAudioModeForRecording(true);
      }

      const config = getRecordingConfig();
      if (session) {
        recordingRef.current = await startMacRecording(
          config.web ?? {},
          session.signal,
        );
        setHasPermission(true);
      } else {
        await recorder.prepareToRecordAsync(config);
        recordingRef.current = recorder;
        recorder.record();
      }
      setIsRecording(true);
      activateKeepAwakeAsync("recording");
      return true;
    } catch (err) {
      if (session?.signal.aborted) return false;
      console.error("Failed to start recording:", err);
      onErrorRef.current?.(
        isMacBrowser
          ? macMicrophoneError(err)
          : "Failed to start recording. Please try again.",
      );
      await cleanup();
      if (!options.skipAudioModeChange) {
        await setAudioModeForRecording(false).catch((error) =>
          console.warn("Could not restore playback mode:", error),
        );
      }
      return false;
    }
  }, [hasPermission, cleanup, requestPermission, options.skipAudioModeChange]);

  const stopRecording = useCallback(
    async (userTrashed: boolean = false): Promise<string | null> => {
      if (userTrashed || !recordingRef.current) macSession.current?.abort();
      setIsRecording(false);
      deactivateKeepAwake("recording");

      let audioUri: string | null = null;
      // Stop recording and get the URI

      if (recordingRef.current) {
        try {
          await recordingRef.current.stop();
          audioUri = recordingRef.current.uri;
        } catch (err) {
          if (err instanceof SilentMicrophoneError) {
            onErrorRef.current?.(err.message);
          } else {
            console.error("Error stopping recording:", err);
            onErrorRef.current?.("Error stopping recording");
          }
        }
        recordingRef.current = null;
      }
      macSession.current = null;

      // Reset audio mode — this deactivates/reactivates the iOS audio
      // session to fully clear the PlayAndRecord pipeline.
      if (!options.skipAudioModeChange) {
        await setAudioModeForRecording(false);
      }

      // Notify completion with the audio URI
      if (audioUri && !userTrashed) {
        onRecordingCompleteRef.current(audioUri);
        return audioUri;
      }
      return null;
    },
    [],
  );

  return {
    isRecording,
    hasPermission,
    passedSilenceThreshold,
    requestPermission,
    getRecorderUri: () => recordingRef.current?.uri ?? null,
    startRecording,
    stopRecording,
    cleanup,
  };
};
