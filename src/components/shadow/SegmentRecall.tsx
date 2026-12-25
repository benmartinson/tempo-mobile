import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AccuracyResult, LanguageCode, Sentence } from "../../types";
import { fetchRecallTranslation } from "../../requests";
import FullSegmentTranscriptBubble from "../common/FullSegmentTranscriptBubble";
import RecordingControls from "../common/RecordingControls";
import { RecordingIndicator, PRACTICE_WARNING_SECONDS } from "./CountdownTimer";

export interface Recall {
  target: Sentence;
  translation: string;
  properNouns: string[];
  result?: { accuracy: AccuracyResult; audioUri: string };
}

interface RecallButtonProps {
  supabase: SupabaseClient;
  userId: string;
  recordId: string;
  target: Sentence;
  previousText?: string;
  nextText?: string;
  translationLanguage: LanguageCode;
  onReady: (recall: Recall) => void;
}

export function RecallButton({
  supabase,
  userId,
  recordId,
  target,
  previousText,
  nextText,
  translationLanguage,
  onReady,
}: RecallButtonProps) {
  const [eligible, setEligible] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const request = useRef<AbortController | null>(null);

  useEffect(() => {
    let cancelled = false;
    setEligible(false);
    const check = async () => {
      const { data, error } = await supabase
        .from("user_shadow_result")
        .select("sentence")
        .eq("user_id", userId)
        .eq("video_id", Number(recordId))
        .eq("sentence", target.index)
        .maybeSingle();
      if (error) throw error;
      if (!cancelled) setEligible(!!data);
    };
    void check().catch((err) => console.warn("Recall lookup failed", err));
    return () => {
      cancelled = true;
      request.current?.abort();
    };
  }, [supabase, userId, recordId, target.index]);

  if (!eligible) return null;

  const start = async () => {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setError(false);
    try {
      const [translation, names] = await Promise.all([
        fetchRecallTranslation({
          text: target.text,
          previousText,
          nextText,
          translationLanguage,
          signal: controller.signal,
        }),
        supabase
          .from("sentence_insights")
          .select("proper_nouns")
          .eq("video_id", recordId)
          .eq("sentence_index", target.index)
          .maybeSingle(),
      ]);
      if (!controller.signal.aborted) {
        onReady({
          target,
          translation,
          properNouns: names.data?.proper_nouns ?? [],
        });
      }
    } catch {
      if (!controller.signal.aborted) setError(true);
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setLoading(false);
    }
  };

  return (
    <View style={styles.action}>
      <TouchableOpacity
        accessibilityRole="button"
        style={styles.button}
        onPress={start}
        disabled={loading}
      >
        {loading ? (
          <ActivityIndicator size="small" color="#5559b9" />
        ) : (
          <MaterialIcons name="psychology" size={21} color="#5559b9" />
        )}
        <Text style={styles.link}>
          {loading ? "Translating…" : "Test Recall of Previous Segment"}
        </Text>
      </TouchableOpacity>
      {error && (
        <Text accessibilityRole="alert" style={styles.error}>
          Couldn’t translate this segment. Please try again.
        </Text>
      )}
    </View>
  );
}

const LIMIT_SECONDS = 45;

// Keep the deadline in ShadowTab so switching between mobile and desktop layouts
// cannot restart the clock. Manual submit, discard and timeout share one lock.
export function useRecallRecording(
  active: boolean,
  startRecording: () => Promise<boolean>,
  stopRecording: (discard: boolean) => Promise<string | null>,
  setError: (message: string | null) => void,
) {
  const [seconds, setSeconds] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const session = useRef(0);
  const deadline = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ticker = useRef<ReturnType<typeof setInterval> | null>(null);
  const clearTimers = () => {
    if (deadline.current) clearTimeout(deadline.current);
    if (ticker.current) clearInterval(ticker.current);
    deadline.current = null;
    ticker.current = null;
  };
  // useRecording owns recorder cleanup on unmount.
  useEffect(
    () => () => {
      session.current++;
      clearTimers();
    },
    [],
  );
  useEffect(() => {
    if (active) return;
    session.current++;
    if (deadline.current) {
      clearTimers();
      setSeconds(null);
      void stopRecording(true).catch(() =>
        setError("Couldn’t discard recording."),
      );
    }
  }, [active]);

  const finish = async (discard: boolean) => {
    if (pending.current || !deadline.current) return;
    clearTimers();
    pending.current = true;
    setBusy(true);
    try {
      const uri = await stopRecording(discard);
      if (!discard && !uri)
        setError("No recording was captured. Please try again.");
    } catch {
      setError("Couldn’t finish the recording. Please try again.");
    } finally {
      pending.current = false;
      setBusy(false);
      setSeconds(null);
    }
  };

  const start = async () => {
    if (!active || pending.current || deadline.current) return;
    const attempt = session.current;
    pending.current = true;
    setError(null);
    setBusy(true);
    try {
      if (!(await startRecording())) return;
      if (attempt !== session.current) {
        await stopRecording(true);
        return;
      }
      const end = Date.now() + LIMIT_SECONDS * 1000;
      setSeconds(LIMIT_SECONDS);
      deadline.current = setTimeout(
        () => void finish(false),
        LIMIT_SECONDS * 1000,
      );
      ticker.current = setInterval(() => {
        setSeconds(Math.max(0, Math.ceil((end - Date.now()) / 1000)));
      }, 1000);
    } catch {
      setError("Couldn’t start the recording. Please try again.");
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };

  return { seconds, busy, start, finish };
}

export function RecallPrompt({
  recall,
  recorder,
  onBack,
  onStart,
}: {
  recall: Recall;
  recorder: ReturnType<typeof useRecallRecording>;
  onBack: () => void;
  onStart: () => void;
}) {
  const recording = recorder.seconds !== null;
  return (
    <View style={styles.prompt}>
      {!recording && (
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Back to results"
          disabled={recorder.busy}
          onPress={onBack}
          style={styles.back}
        >
          <MaterialIcons name="arrow-back" size={22} color="#5a5680" />
        </TouchableOpacity>
      )}
      <Text style={styles.caption}>
        Recall · Segment {recall.target.index + 1}
      </Text>
      <Text accessibilityRole="header" style={styles.translation}>
        {recall.translation}
      </Text>
      <View style={styles.mic}>
        <RecordingControls
          practice
          showContainer={false}
          hideTrash={!recording}
          disabled={recorder.busy}
          isRecording={recording}
          onMic={recording ? () => void recorder.finish(false) : onStart}
          onTrash={() => void recorder.finish(true)}
        />
      </View>
      {recording ? (
        <View style={styles.indicator}>
          <RecordingIndicator
            warningSeconds={
              recorder.seconds <= PRACTICE_WARNING_SECONDS
                ? recorder.seconds
                : 0
            }
          />
        </View>
      ) : (
        <Text style={styles.hint}>Say the original line from memory.</Text>
      )}
      <FullSegmentTranscriptBubble
        practice
        words={recall.target.words}
        time={-1}
        playerIsPlaying={false}
        showFullText
        allBlurred
        disableGuessModal
      />
    </View>
  );
}

const styles = StyleSheet.create({
  action: { alignItems: "center", marginTop: 14, gap: 8 },
  button: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 11,
    backgroundColor: "#f1f3fc",
    borderRadius: 24,
  },
  link: {
    fontSize: 14,
    fontWeight: "600",
    color: "#484da6",
    textAlign: "center",
    flexShrink: 1,
  },
  error: { color: "#9f3c3c", textAlign: "center" },
  prompt: { paddingHorizontal: 6, gap: 12 },
  caption: {
    marginHorizontal: 40,
    textAlign: "center",
    color: "#5559b9",
    fontWeight: "700",
    fontSize: 14,
  },
  translation: {
    textAlign: "center",
    fontSize: 20,
    lineHeight: 28,
    fontWeight: "600",
    color: "#2b3050",
  },
  mic: { alignItems: "center", marginTop: 6 },
  hint: { color: "#59617a", fontSize: 13, textAlign: "center" },
  indicator: { alignItems: "center" },
  back: {
    position: "absolute",
    top: -10,
    left: 0,
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
  },
});
