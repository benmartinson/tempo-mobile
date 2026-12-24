import React, {
  createContext,
  useContext,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ActivityIndicator,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from "react-native";
import { useSelector } from "react-redux";
import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import { supabase } from "../../../lib/supabase";
import { VIDEO_NAV_HEIGHT } from "../../constants";
import { capitalize, isWebScreenWidth } from "../../helpers/helpers";
import {
  useWordTranslation,
  type WordTranslationOptions,
} from "../../hooks/useWordTranslation";
import { transcriptWord } from "../../requests";
import type { RootState } from "../../types";
import type { OpenVideo } from "../video-list/VideoList";
import ClipMatcher from "../writing-studio/ClipMatcher";
import { useClipMatcher } from "../writing-studio/useClipMatcher";
import { OtherMeanings } from "./OtherMeanings";
import type { YouTubePlayerHandle } from "./YouTubePlayer";

type Examples = WordTranslationOptions & {
  videoId: string;
  recordId: string;
  sentenceIndex: number;
  playSnippet?: (slow: boolean) => void;
};

type VideoPractice = {
  width: number;
  playerHeight: number;
  setNavOffset: (offset: number) => void;
  primaryPlayer: React.RefObject<YouTubePlayerHandle | null>;
  examplePlayer: React.RefObject<YouTubePlayerHandle | null>;
  openExamples: (examples: Examples) => void;
  wordTranslation: React.ReactElement | null;
};

const PracticeContext = createContext<VideoPractice | null>(null);
export const useVideoPractice = () => useContext(PracticeContext);

function WordTranslation({ selection }: { selection: Examples }) {
  const sameSegment = useSelector(
    (state: RootState) =>
      state.currentVideo?.currentSentence === selection.sentenceIndex,
  );
  const { translation, alternateMeanings, isLoading, failed, retry } =
    useWordTranslation({
      ...selection,
      onVocabCacheUpdate: sameSegment
        ? selection.onVocabCacheUpdate
        : undefined,
    });
  return (
    <View style={styles.definition} accessibilityLiveRegion="polite">
      <View style={styles.wordRow}>
        <Text style={styles.word}>
          {capitalize(transcriptWord(selection.word))}
        </Text>
        {selection.playSnippet && (
          <>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Play original word"
              style={styles.playButton}
              onPress={() => selection.playSnippet?.(false)}
            >
              <MaterialIcons name="play-arrow" size={22} color="#3d3a52" />
            </TouchableOpacity>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Play original word slowly"
              style={styles.playButton}
              onPress={() => selection.playSnippet?.(true)}
            >
              <MaterialIcons
                name="slow-motion-video"
                size={22}
                color="#3d3a52"
              />
            </TouchableOpacity>
          </>
        )}
      </View>
      <View style={styles.translationBox}>
        <Text accessibilityRole="header" style={styles.translationLabel}>
          Translation in Context
        </Text>
        {isLoading ? (
          <ActivityIndicator
            accessibilityLabel="Loading translation"
            style={styles.translationSpinner}
            size="small"
            color="#5559b9"
          />
        ) : failed ? (
          <TouchableOpacity accessibilityRole="button" onPress={retry}>
            <Text style={styles.link}>Translation unavailable. Try again</Text>
          </TouchableOpacity>
        ) : (
          <Text style={styles.translation}>
            {capitalize(translation ?? "")}
          </Text>
        )}
      </View>
      <OtherMeanings meanings={alternateMeanings} />
    </View>
  );
}

export function VideoPracticeLayout({
  children,
  onNavigateVideo,
}: {
  children: React.ReactNode;
  onNavigateVideo: OpenVideo;
}) {
  const { width, height: windowHeight } = useWindowDimensions();
  const [navOffset, setNavOffset] = useState(VIDEO_NAV_HEIGHT);
  const channels = useSelector((state: RootState) => state.allChannels);
  const videos = useSelector((state: RootState) => state.allVideos);
  const channelTitleById = useMemo(
    () =>
      new Map(channels.map((channel) => [channel.channel_id, channel.title])),
    [channels],
  );
  const primaryPlayer = useRef<YouTubePlayerHandle>(null);
  const [examples, setExamples] = useState<Examples | null>(null);
  const [attempt, setAttempt] = useState(0);
  const token = examples ? transcriptWord(examples.word) : "";
  const cm = useClipMatcher({
    activeSearchPhrase: token,
    wordSource: examples,
    resetKey: String(attempt),
    publicSupabase: supabase,
    targetLanguageVideos: videos,
    transcriptSourceVideo: null,
    transcriptSourceSegmentRange: null,
  });
  const split = !!examples && width >= 720;
  const playerWidth = split ? width / 2 : width;
  const naturalHeight = Math.round((playerWidth * 9) / 16);
  // Both players can use the space freed when the nav overlays the page.
  const extraHeight = Math.max(0, VIDEO_NAV_HEIGHT - navOffset);
  const availableHeight = Math.min(
    naturalHeight,
    Math.max(
      150,
      Math.min(Math.round(windowHeight * 0.72), windowHeight - 248) +
        extraHeight,
    ),
  );
  const playerHeight =
    !split && isWebScreenWidth(width)
      ? Math.max(150, availableHeight - 24)
      : availableHeight;
  const wordTranslation = useMemo(
    () =>
      examples && (
        <WordTranslation
          key={`${examples.sentenceIndex}:${examples.word}`}
          selection={examples}
        />
      ),
    [examples],
  );
  const context = useMemo<VideoPractice>(
    () => ({
      width: playerWidth,
      playerHeight,
      setNavOffset,
      primaryPlayer,
      examplePlayer: cm.playerRef,
      wordTranslation: split ? wordTranslation : null,
      openExamples: (next) => {
        primaryPlayer.current?.pause();
        setExamples(next);
      },
    }),
    [split, playerWidth, playerHeight, cm.playerRef, wordTranslation],
  );

  const close = () => {
    cm.playerRef.current?.pause();
    setExamples(null);
  };
  const openVideo = () => {
    const match = cm.selectedMatch;
    if (!match) return;
    close();
    onNavigateVideo(match.videoId, match.videoRecordId, match.anchorTime);
  };

  return (
    <PracticeContext.Provider value={context}>
      <View nativeID="video-practice" style={styles.layout}>
        {examples && (
          <View
            style={[
              styles.panel,
              split ? { paddingTop: navOffset } : styles.fullPanel,
            ]}
            accessibilityViewIsModal={!split}
            aria-modal={!split}
          >
            <ScrollView
              key={token}
              style={styles.clips}
              showsVerticalScrollIndicator={false}
            >
              {cm.selectedMatchPhrase !== token || cm.isSearchingPhrase ? (
                <View style={styles.action} accessibilityLiveRegion="polite">
                  <ActivityIndicator size="small" color="#5a5680" />
                  <Text style={styles.status}>
                    Searching for other videos where this word is used
                  </Text>
                </View>
              ) : cm.phraseError ? (
                <TouchableOpacity
                  accessibilityRole="button"
                  style={styles.action}
                  onPress={() => setAttempt((n) => n + 1)}
                >
                  <Text style={styles.link}>
                    Clip search unavailable. Try again
                  </Text>
                </TouchableOpacity>
              ) : cm.selectedMatch ? (
                <ClipMatcher
                  examplePlayerHeight={split ? playerHeight : naturalHeight}
                  clipMatcher={cm}
                  channelTitleById={channelTitleById}
                  onExamplePlay={() => primaryPlayer.current?.pause()}
                  onOpenSelectedVideo={openVideo}
                />
              ) : (
                <View style={styles.action}>
                  <Text style={styles.status}>
                    No other videos found for this word
                  </Text>
                </View>
              )}
              {!split && wordTranslation}
            </ScrollView>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Close word examples"
              onPress={close}
              style={styles.close}
            >
              <MaterialIcons name="close" size={20} color="#3d3a52" />
            </TouchableOpacity>
          </View>
        )}
        <View
          key="practice"
          style={styles.practice}
          aria-hidden={!!examples && !split}
          pointerEvents={examples && !split ? "none" : "auto"}
        >
          {children}
        </View>
      </View>
    </PracticeContext.Provider>
  );
}

const styles = StyleSheet.create({
  layout: { flex: 1, flexDirection: "row" },
  practice: { flex: 1, minWidth: 0 },
  panel: {
    width: "50%",
    backgroundColor: "white",
  },
  fullPanel: {
    ...StyleSheet.absoluteFillObject,
    width: "100%",
    zIndex: 50,
    paddingTop: Platform.OS === "web" ? 0 : 40,
  },
  definition: {
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 6,
    gap: 14,
  },
  wordRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    maxWidth: "100%",
    gap: 8,
  },
  playButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#f2f3fa",
  },
  word: {
    flexShrink: 1,
    textAlign: "center",
    fontSize: 26,
    fontWeight: "700",
    color: "#292c50",
  },
  translationBox: {
    alignItems: "center",
    maxWidth: "100%",
    backgroundColor: "#f0f4ff",
    borderColor: "#d6e0f5",
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 18,
    paddingVertical: 10,
    gap: 6,
  },
  translationLabel: {
    textAlign: "center",
    fontSize: 14,
    fontWeight: "500",
    color: "#565e7b",
  },
  translationSpinner: { height: 28 },
  translation: {
    textAlign: "center",
    fontSize: 21,
    lineHeight: 28,
    fontWeight: "600",
    color: "#187866",
  },
  close: {
    alignSelf: "flex-end",
    marginBottom: Platform.OS === "web" ? 12 : 32,
    marginRight: 14,
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#f2f3fa",
  },
  clips: { flex: 1, minHeight: 0 },
  action: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    marginTop: 14,
    marginHorizontal: 14,
    padding: 12,
    borderRadius: 10,
    backgroundColor: "#edf5f4",
  },
  status: {
    flexShrink: 1,
    fontSize: 14,
    color: "#53636b",
    textAlign: "center",
  },
  link: {
    flexShrink: 1,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: "700",
    color: "#26705d",
  },
});
