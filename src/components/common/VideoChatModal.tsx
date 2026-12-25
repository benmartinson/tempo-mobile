import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { VideoContext } from "../../types";
import { downloadAndOpenChat } from "../../helpers/downloadTranscript";
import {
  type ChatScope,
  type FilteredScope,
  loadChatIndices,
  transcriptText,
  videoChatPrompt,
  videoChatUrl,
} from "../../helpers/videoChat";

const options = [
  {
    scope: "whole",
    icon: "videocam-outline",
    label: "Chat about the whole video",
  },
  {
    scope: "shadowed",
    icon: "mic-outline",
    label: "Chat about only segments already shadowed",
  },
  {
    scope: "saved",
    icon: "bookmark-outline",
    label: "Chat about saved segments",
  },
] as const;

export function VideoChatIcon() {
  return (
    <View style={styles.icon}>
      <Ionicons name="chatbubble" size={28} color="#5559b9" />
      <Ionicons
        name="sparkles"
        size={15}
        color="white"
        style={styles.sparkles}
      />
    </View>
  );
}

interface Props {
  video: VideoContext;
  videoTitle?: string;
  supabase: SupabaseClient | null;
  userId?: string | null;
  onClose: () => void;
}

export function VideoChatModal({
  video,
  videoTitle,
  supabase,
  userId,
  onClose,
}: Props) {
  const { recordId, videoViewId, sentences } = video;
  const [filters, setFilters] = useState<
    Partial<Record<FilteredScope, Set<number> | "failed">>
  >({});
  const [busy, setBusy] = useState<ChatScope | null>(null);
  const [error, setError] = useState("");
  const [blocked, setBlocked] = useState<ChatScope | null>(null);

  // Load on open so the download and new tab can both run during the click.
  useEffect(() => {
    if (!supabase || !userId) return;
    let cancelled = false;
    for (const scope of ["shadowed", "saved"] as const) {
      if (scope === "saved" && !videoViewId) continue;
      loadChatIndices(supabase, userId, { recordId, videoViewId }, scope)
        .catch(() => "failed" as const)
        .then((result) => {
          if (!cancelled)
            setFilters((current) => ({ ...current, [scope]: result }));
        });
    }
    return () => {
      cancelled = true;
    };
  }, [recordId, videoViewId, supabase, userId]);

  const choose = async (scope: ChatScope) => {
    const indices = scope === "whole" ? undefined : filters[scope];
    if (busy || indices === "failed" || (scope !== "whole" && !indices)) return;
    const text = transcriptText(sentences, indices);
    if (!text) {
      setError("No transcript text is available for this selection.");
      return;
    }
    setBusy(scope);
    setError("");
    try {
      const result = await downloadAndOpenChat(videoTitle, scope, text);
      if (result === "opened") onClose();
      if (result === "blocked") setBlocked(scope);
    } catch {
      setError("Couldn’t save the file or open ChatGPT. Please try again.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <Modal transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Pressable
          accessible={false}
          style={StyleSheet.absoluteFill}
          onPress={onClose}
        />
        <View style={styles.card}>
          <View style={styles.header}>
            <VideoChatIcon />
            <Text accessibilityRole="header" style={styles.title}>
              Chat with ChatGPT
            </Text>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Close"
              hitSlop={8}
              onPress={onClose}
            >
              <Ionicons name="close" size={23} color="#5a5680" />
            </TouchableOpacity>
          </View>
          <ScrollView contentContainerStyle={styles.body}>
            {blocked ? (
              <>
                <Text style={styles.hint}>
                  Your download started. Open ChatGPT and attach the .txt file.
                  If the prompt is missing, copy it below.
                </Text>
                <Text selectable style={styles.hint}>
                  {videoChatPrompt(blocked)}
                </Text>
                <TouchableOpacity
                  accessibilityRole="link"
                  style={styles.option}
                  onPress={() => window.location.assign(videoChatUrl(blocked))}
                >
                  <Text style={styles.label}>Open ChatGPT</Text>
                  <Ionicons name="open-outline" size={18} color="#5559b9" />
                </TouchableOpacity>
              </>
            ) : (
              <>
                <Text style={styles.hint}>
                  {Platform.OS === "ios"
                    ? "Choose Save to Files in the share sheet."
                    : Platform.OS === "android"
                      ? "Choose a folder to save the transcript."
                      : "Choose a transcript to download as a .txt file."}{" "}
                  When ChatGPT opens, attach the file to the chat.
                </Text>
                {options.map(({ scope, label, icon }) => {
                  const filter = scope === "whole" ? undefined : filters[scope];
                  let reason = "";
                  if (scope !== "whole") {
                    if (!userId) reason = "Sign in to use this option.";
                    else if (
                      !supabase ||
                      filter === "failed" ||
                      (scope === "saved" && !videoViewId)
                    )
                      reason =
                        "Couldn’t load segments. Reopen the video to retry.";
                    else if (filter?.size === 0)
                      reason = `No ${scope} segments yet.`;
                  }
                  const loading = scope !== "whole" && !reason && !filter;
                  return (
                    <TouchableOpacity
                      key={scope}
                      accessibilityRole="button"
                      disabled={!!busy || !!reason || loading}
                      style={[styles.option, !!reason && styles.disabled]}
                      onPress={() => choose(scope)}
                    >
                      <Ionicons name={icon} size={21} color="#5559b9" />
                      <View style={styles.copy}>
                        <Text style={styles.label}>{label}</Text>
                        {!!reason && (
                          <Text style={styles.reason}>{reason}</Text>
                        )}
                      </View>
                      {loading || busy === scope ? (
                        <ActivityIndicator size="small" color="#5559b9" />
                      ) : (
                        !reason && (
                          <Ionicons
                            name="download-outline"
                            size={19}
                            color="#5559b9"
                          />
                        )
                      )}
                    </TouchableOpacity>
                  );
                })}
                {!!error && (
                  <Text accessibilityRole="alert" style={styles.error}>
                    {error}
                  </Text>
                )}
              </>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  icon: {
    width: 28,
    height: 28,
    alignItems: "center",
    justifyContent: "center",
  },
  sparkles: { position: "absolute", top: 5, left: 7 },
  overlay: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 18,
    backgroundColor: "rgba(16, 21, 34, 0.48)",
  },
  card: {
    backgroundColor: "white",
    width: "100%",
    maxWidth: 460,
    maxHeight: "90%",
    borderRadius: 20,
    padding: 20,
    gap: 12,
  },
  header: { flexDirection: "row", alignItems: "center", gap: 10 },
  title: { flex: 1, fontSize: 20, fontWeight: "800", color: "#2b3050" },
  body: { gap: 10 },
  hint: { fontSize: 14, lineHeight: 21, color: "#59617a", marginBottom: 5 },
  option: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 14,
    minHeight: 56,
    borderRadius: 13,
    backgroundColor: "#f3f5fe",
    borderWidth: 1,
    borderColor: "#e0e5f6",
  },
  copy: { flex: 1, gap: 3 },
  label: { fontSize: 15, fontWeight: "600", lineHeight: 21, color: "#303659" },
  reason: { fontSize: 13, color: "#58617c" },
  disabled: { backgroundColor: "#f7f8fa", opacity: 0.72 },
  error: { color: "#9f3c3c", fontSize: 14 },
});
