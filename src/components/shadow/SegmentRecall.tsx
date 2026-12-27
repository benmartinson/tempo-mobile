import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AccuracyResult, LanguageCode, Sentence } from "../../types";
import { loadShadowedIndices } from "../../helpers/segmentIndices";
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
  sentences: Sentence[];
  currentIndex: number;
  preferredDistance: number;
  onDistanceChange: (distance: number) => void;
  translationLanguage: LanguageCode;
  onReady: (recall: Recall) => void;
}

export function RecallButton({
  supabase,
  userId,
  recordId,
  sentences,
  currentIndex,
  preferredDistance,
  onDistanceChange,
  translationLanguage,
  onReady,
}: RecallButtonProps) {
  const [shadowed, setShadowed] = useState<Set<number>>(new Set());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  const distanceInput = useRef<TextInput>(null);
  const request = useRef<AbortController | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadShadowedIndices(supabase, userId, recordId, currentIndex)
      .then((indices) => {
        if (!cancelled) setShadowed(indices);
      })
      .catch((err) => console.warn("Recall lookup failed", err));
    return () => {
      cancelled = true;
      request.current?.abort();
    };
  }, [supabase, userId, recordId, currentIndex]);

  const distances = useMemo(
    () =>
      Array.from(shadowed)
        .filter(
          (index) => index < currentIndex && sentences[index]?.words.length,
        )
        .map((index) => currentIndex - index)
        .sort((a, b) => a - b),
    [shadowed, currentIndex, sentences],
  );
  if (!distances.length) return null;

  const requested = draft ? Number(draft) : preferredDistance;
  const nearest = distances.reduce((best, value) =>
    Math.abs(value - requested) < Math.abs(best - requested) ? value : best,
  );
  const value = draft ?? String(nearest);
  const valid = Number(value) === nearest;
  const label = "Test Recall of Previous Segment";

  const finishEditing = () => {
    setFocused(false);
    if (draft === null) return;
    if (valid && nearest !== preferredDistance) onDistanceChange(nearest);
    if (valid || !draft) setDraft(null);
  };

  const start = async () => {
    if (request.current || !valid) return;
    distanceInput.current?.blur();
    const target = sentences[currentIndex - nearest];
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setError(false);
    try {
      const [translation, names] = await Promise.all([
        fetchRecallTranslation({
          text: target.text,
          previousText: sentences[target.index - 1]?.text,
          nextText: sentences[target.index + 1]?.text,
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
      <View style={styles.button}>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={valid ? `${label} (${nearest} back)` : label}
          style={[styles.start, !valid && styles.disabled]}
          onPress={start}
          disabled={loading || !valid}
        >
          {loading ? (
            <ActivityIndicator size="small" color="#5559b9" />
          ) : (
            <MaterialIcons name="psychology" size={21} color="#5559b9" />
          )}
          <Text style={styles.link}>{loading ? "Translating…" : label}</Text>
        </TouchableOpacity>
        <View style={styles.distanceGroup}>
          <TextInput
            ref={distanceInput}
            accessibilityLabel="Segments back"
            inputMode="numeric"
            returnKeyType="done"
            selectTextOnFocus
            editable={!loading}
            value={value}
            onFocus={() => setFocused(true)}
            onChangeText={(text) => {
              if (!/^\d*$/.test(text)) return;
              setDraft(text);
              setError(false);
            }}
            onBlur={finishEditing}
            style={[
              styles.distanceInput,
              focused && styles.distanceFocused,
              !valid && value !== "" && styles.distanceInvalid,
            ]}
          />
          <Text style={styles.unit}>back</Text>
        </View>
      </View>
      {!valid && value !== "" && (
        <Text accessibilityRole="alert" style={styles.error}>
          {requested < 1
            ? "Enter at least 1."
            : "No shadowed segment at that distance."}{" "}
          Try {nearest} back.
        </Text>
      )}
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
        {recall.translation.replace(/,\s*$/, "...")}
      </Text>
      <View style={styles.recordingRow}>
        <RecordingControls
          practice
          showContainer={false}
          hideTrash={!recording}
          disabled={recorder.busy}
          isRecording={recording}
          onMic={recording ? () => void recorder.finish(false) : onStart}
          onTrash={() => void recorder.finish(true)}
        />
        {recording && (
          <RecordingIndicator
            warningSeconds={
              recorder.seconds <= PRACTICE_WARNING_SECONDS
                ? recorder.seconds
                : 0
            }
          />
        )}
      </View>
      {!recording && (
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
    maxWidth: "100%",
    paddingRight: 14,
    backgroundColor: "#f1f3fc",
    borderRadius: 24,
  },
  start: {
    flexDirection: "row",
    alignItems: "center",
    flexShrink: 1,
    gap: 8,
    paddingLeft: 16,
    paddingRight: 10,
    paddingVertical: 11,
  },
  distanceGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderLeftWidth: 1,
    borderLeftColor: "#d6daef",
    paddingLeft: 10,
  },
  distanceInput: {
    width: 48,
    height: 32,
    padding: 0,
    backgroundColor: "white",
    borderWidth: 1,
    borderColor: "#cbd0ee",
    borderRadius: 9,
    textAlign: "center",
    fontSize: 16,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
    color: "#3d4296",
  },
  distanceFocused: { borderColor: "#5559b9", borderWidth: 2 },
  distanceInvalid: { borderColor: "#b94855" },
  unit: { fontSize: 14, fontWeight: "600", color: "#55598a" },
  disabled: { opacity: 0.5 },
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
  recordingRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    marginTop: 6,
  },
  hint: { color: "#59617a", fontSize: 13, textAlign: "center" },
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
