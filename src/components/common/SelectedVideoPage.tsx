import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  View,
  StyleSheet,
  Platform,
  UIManager,
  Pressable,
  Text,
  AppState,
} from "react-native";
import { useSelector, useDispatch } from "react-redux";
import { useSupabaseWithClerk } from "../../../utils/supabase";
import { RootState, SegmentWord } from "../../types";
import {
  setSentenceByTime,
  setCurrentSentence as setCurrentSentenceAction,
  refreshVideoPlayer as refreshVideoPlayerAction,
} from "../../store/actions/dataActions";
import YouTubePlayer from "./YouTubePlayer";
import { useVideoPractice } from "./WordExamples";
import ShadowTab from "../shadow/ShadowTab";
import type { SegmentAction } from "../shadow/segmentShortcuts";

if (
  Platform.OS === "android" &&
  UIManager.setLayoutAnimationEnabledExperimental
) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

const SelectedVideoPage: React.FC = () => {
  const {
    playerHeight,
    setNavOffset,
    wordTranslation,
    primaryPlayer: playerRef,
    examplePlayer,
  } = useVideoPractice()!;
  const currentVideo = useSelector((state: RootState) => state.currentVideo);
  const videoRefreshKey = useSelector(
    (state: RootState) => state.videoRefreshKey,
  );
  const dispatch = useDispatch();
  const profileModalOpen = useSelector(
    (state: RootState) => state.profileModalOpen,
  );
  const signInScreenOpen = useSelector(
    (state: RootState) => state.signInScreenOpen,
  );
  const [playerMuted, setPlayerMuted] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const segmentActionRef = useRef<((action: SegmentAction) => void) | null>(
    null,
  );
  const registerSegmentAction = useCallback(
    (handler: ((action: SegmentAction) => void) | null) => {
      segmentActionRef.current = handler;
    },
    [],
  );

  // Refresh player when app returns from background
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (nextState) => {
      if (Platform.OS !== "web" && nextState === "active") {
        dispatch(refreshVideoPlayerAction());
      }
    });
    return () => subscription.remove();
  }, [dispatch]);

  const [time, setTime] = useState<number>(0);
  const [playKey, setPlayKey] = useState(0);
  const setCurrentSentence = useCallback(
    (next: React.SetStateAction<number>) => {
      dispatch(setCurrentSentenceAction(next));
    },
    [dispatch],
  );
  const currentSentenceIndex = currentVideo ? currentVideo.currentSentence : 0;
  const currentSentenceObject = currentVideo?.sentences[currentSentenceIndex];

  // Scoring can use cached names without requesting a sentence translation.
  const supabase = useSupabaseWithClerk();
  const [orderedCharacters, setOrderedCharacters] = useState<string[]>([]);
  const recordId = currentVideo?.recordId;
  const segmentKey =
    supabase && recordId ? `${recordId}:${currentSentenceIndex}` : null;
  const [loadedSegmentKey, setLoadedSegmentKey] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    setOrderedCharacters([]);
    if (!supabase || !recordId) {
      setLoadedSegmentKey(null);
      return;
    }
    const loadNames = async () => {
      try {
        const { data } = await supabase
          .from("sentence_insights")
          .select("proper_nouns")
          .eq("video_id", recordId)
          .eq("sentence_index", currentSentenceIndex)
          .maybeSingle();
        if (!cancelled) setOrderedCharacters(data?.proper_nouns ?? []);
      } catch (error) {
        console.warn("Could not load cached names:", error);
      } finally {
        if (!cancelled) setLoadedSegmentKey(segmentKey);
      }
    };
    void loadNames();
    return () => {
      cancelled = true;
    };
  }, [supabase, recordId, currentSentenceIndex, segmentKey]);

  const getEndPadding = useCallback(
    (sentenceIndex: number) => {
      const next = currentVideo?.sentences[sentenceIndex + 1];
      if (!next) return 0.4;
      const current = currentVideo?.sentences[sentenceIndex];
      const gap = next.start - (current?.end ?? 0);
      return gap > 0.5 ? 0.4 : 0;
    },
    [currentVideo?.sentences],
  );

  const getStartPadding = useCallback(
    (sentenceIndex: number) => {
      const prev = currentVideo?.sentences[sentenceIndex - 1];
      if (!prev) return 0.4;
      const current = currentVideo?.sentences[sentenceIndex];
      const gap = (current?.start ?? 0) - prev.end;
      return gap > 0.5 ? 0.4 : 0;
    },
    [currentVideo?.sentences],
  );

  // Player state
  const [playerSpeed, _setPlayerSpeed] = useState<number>(1);
  const setPlayerSpeed = useCallback((speed: number) => {
    _setPlayerSpeed(speed);
    playerRef.current?.setSpeed(speed);
  }, []);
  const [autoplay, setAutoplay] = useState<boolean>(true);
  // Controls and word highlighting need live events, before the voice-mode cooldown.
  const [playingNow, setPlayingNow] = useState(false);
  const [playerIsPlaying, setPlayerIsPlaying] = useState<boolean>(false);
  const playingStateQueueRef = useRef<boolean[]>([]);
  const playingStateTimerRef = useRef<NodeJS.Timeout | null>(null);
  const userPressedPlayPause = useRef(false);

  useEffect(() => {
    setAutoplay(!profileModalOpen && !signInScreenOpen);
  }, [profileModalOpen, signInScreenOpen]);

  const handlePlayingStateChange = useCallback((isPlaying: boolean) => {
    if (playingStateTimerRef.current && !userPressedPlayPause.current) {
      // Timer is running, queue the state change
      playingStateQueueRef.current.push(isPlaying);
      return;
    }
    if (userPressedPlayPause.current) {
      playingStateQueueRef.current = [];
      if (playingStateTimerRef.current) {
        clearTimeout(playingStateTimerRef.current);
        playingStateTimerRef.current = null;
      }
    }
    userPressedPlayPause.current = false;

    // No timer running, apply immediately and start the cooldown
    setPlayerIsPlaying(isPlaying);
    playingStateTimerRef.current = setTimeout(() => {
      playingStateTimerRef.current = null;
      const queue = playingStateQueueRef.current;
      if (queue.length > 0) {
        const latest = queue[queue.length - 1];
        queue.length = 0;
        // Only trigger a state change + new cooldown if value actually changed
        handlePlayingStateChange(latest);
      }
    }, 1500);
  }, []);

  // Seek detection refs
  const prevTimeRef = useRef<number>(-1);
  const pendingSeekRef = useRef<{ start: number; requestedAt: number } | null>(
    null,
  );
  const stallTimerRef = useRef<NodeJS.Timeout | null>(null);
  const startStallTimerRef = useRef<() => void>(() => {});
  const [shadowMode, setShadowMode] = useState<"shadow" | "stream" | "voice">(
    "shadow",
  );

  useEffect(() => {
    if (shadowMode === "stream") {
      playerRef.current?.disableClipEnforcement();
    } else {
      playerRef.current?.setClip(
        (currentSentenceObject?.start ?? 0) -
          getStartPadding(currentSentenceIndex),
        (currentSentenceObject?.end ?? 0) + getEndPadding(currentSentenceIndex),
      );
    }
  }, [shadowMode]);

  const handleSetTime = (newTime: number, force = false) => {
    const seek = pendingSeekRef.current;
    if (seek && !force) {
      // Ignore reports still coming from the previous position, but use the
      // first plausible sample immediately. Allow for pre-roll and seek jitter.
      const elapsed = (Date.now() - seek.requestedAt) / 1000;
      if (
        elapsed < 2 &&
        (newTime < seek.start - 0.5 ||
          newTime > seek.start + elapsed * playerSpeed + 0.5)
      ) {
        return;
      }
      pendingSeekRef.current = null;
    }
    if (stallTimerRef.current) {
      clearTimeout(stallTimerRef.current);
      stallTimerRef.current = null;
    }

    const prevTime = prevTimeRef.current;
    prevTimeRef.current = newTime;
    if (
      force ||
      (prevTime !== -1 &&
        prevTime !== 0 &&
        Math.abs(newTime - prevTime) > 2 &&
        currentSentenceObject !== undefined &&
        (newTime < currentSentenceObject.start - 0.5 ||
          newTime > currentSentenceObject.end + 0.5))
    ) {
      if (newTime === 0 && currentSentenceObject?.index > 0) {
        return;
      }
      pendingSeekRef.current = { start: newTime, requestedAt: Date.now() };
      prevTimeRef.current = -1;
      dispatch(setSentenceByTime(newTime));
      dispatch(refreshVideoPlayerAction());
      setTime(newTime);
      return;
    }
    // Ignore time before sentence start
    if (newTime < currentSentenceObject?.start) {
      return;
    }
    // Pause at sentence end (enforces sentence clipping without URL reload)

    if (newTime >= currentSentenceObject?.end) {
      if (shadowMode === "stream") {
        setCurrentSentence((prev) => prev + 1);
        setTime(newTime);
        return;
      }
    }
    setTime(newTime);
  };

  const seekAndPlay = useCallback(
    (start: number) => {
      pendingSeekRef.current = { start, requestedAt: Date.now() };
      prevTimeRef.current = -1;
      setTime(start);
      setPlayerIsPlaying(true);
      playerRef.current?.seekAndPlay(start);
      startStallTimerRef.current();
    },
    [playerRef],
  );

  const playSentenceAt = useCallback(
    (index: number) => {
      const target = currentVideo?.sentences[index];
      if (!target) return;
      if (index !== currentSentenceIndex) setCurrentSentence(index);

      const start = Math.max(0, target.start - getStartPadding(index));
      if (shadowMode === "stream") {
        playerRef.current?.disableClipEnforcement();
      } else {
        playerRef.current?.setClip(start, target.end + getEndPadding(index));
      }
      seekAndPlay(start);
    },
    [
      currentSentenceIndex,
      currentVideo?.sentences,
      getStartPadding,
      getEndPadding,
      playerRef,
      seekAndPlay,
      shadowMode,
      setCurrentSentence,
    ],
  );

  const handleNextSentence = useCallback(() => {
    playSentenceAt(currentSentenceIndex + 1);
  }, [currentSentenceIndex, playSentenceAt]);

  const handlePreviousSentence = useCallback(
    (n = 1) => {
      if (currentSentenceIndex > 0) {
        playSentenceAt(Math.max(0, currentSentenceIndex - n));
      }
    },
    [currentSentenceIndex, playSentenceAt],
  );

  const playSentence = useCallback(() => {
    setAutoplay(true);
    setPlayKey((k) => k + 1);
    playSentenceAt(currentSentenceIndex);
  }, [currentSentenceIndex, playSentenceAt]);

  const playClipSnippet = useCallback(
    (start: number, end: number) => {
      setAutoplay(true);
      const clipStart = Math.max(0, start);
      playerRef.current?.setClip(clipStart, end);
      seekAndPlay(clipStart);
    },
    [seekAndPlay],
  );

  const refreshPlayer = useCallback(() => {
    prevTimeRef.current = -1;
    setPlayerIsPlaying(true);
    // Clear any pending queue/timer so the refresh doesn't get overridden
    playingStateQueueRef.current.length = 0;
    if (playingStateTimerRef.current) {
      clearTimeout(playingStateTimerRef.current);
      playingStateTimerRef.current = null;
    }
    dispatch(refreshVideoPlayerAction());
  }, [dispatch, currentSentenceObject?.start]);

  const startStallTimer = useCallback(() => {
    if (stallTimerRef.current) clearTimeout(stallTimerRef.current);
    stallTimerRef.current = setTimeout(() => {
      stallTimerRef.current = null;
      console.log("Playback stall detected — refreshing player");
      refreshPlayer();
    }, 3000);
  }, [refreshPlayer]);
  startStallTimerRef.current = startStallTimer;

  const handlePlayClip = useCallback((start) => {
    console.log("playing clip", start);
    setAutoplay(true);
    handleSetTime(start, true);
  }, []);

  const startTimeForPlayer = time;

  const pausePlayer = useCallback(() => {
    userPressedPlayPause.current = true;
    examplePlayer.current?.pause();
    playerRef.current?.pause();
  }, [playerRef, examplePlayer]);

  const mutePlayer = useCallback(() => {
    setPlayerMuted(true);
    playerRef.current?.mute();
  }, []);

  const unMutePlayer = useCallback(() => {
    setPlayerMuted(false);
    playerRef.current?.unMute();
  }, []);

  if (!currentVideo || !currentSentenceObject) return null;

  const startTime = Math.max(
    0,
    currentSentenceObject.start - getStartPadding(currentSentenceIndex),
  );
  const endTime =
    (currentSentenceObject?.end ?? 0) + getEndPadding(currentSentenceIndex);

  return (
    <View
      style={styles.container}
      onLayout={(event) => setNavOffset(event.nativeEvent.layout.y)}
    >
      <View style={[styles.videoContainer, { height: playerHeight }]}>
        <YouTubePlayer
          ref={playerRef}
          videoId={currentVideo.videoId}
          clip={{
            index: currentSentenceObject?.index,
            text: currentSentenceObject?.text,
            words: currentSentenceObject?.words,
            start: startTime,
            end: endTime,
          }}
          autoplay={autoplay}
          hideWebCaptions
          refreshKey={videoRefreshKey}
          setTime={handleSetTime}
          muted={playerMuted}
          playbackSpeed={playerSpeed}
          startTime={startTimeForPlayer}
          onPlayingStateChange={(playing) => {
            setPlayingNow(playing);
            if (playing) examplePlayer.current?.pause();
            handlePlayingStateChange(playing);
          }}
        />
        <Pressable
          style={styles.replaySurface}
          accessibilityRole="button"
          accessibilityLabel={playingNow ? "Pause video" : "Replay segment"}
          nativeID="segment-replay-surface"
          onPress={() => segmentActionRef.current?.("toggle")}
          onHoverIn={() => setShowShortcuts(true)}
          onHoverOut={() => setShowShortcuts(false)}
        >
          {showShortcuts && (
            <View pointerEvents="none" style={styles.shortcutBubble}>
              <Text style={styles.shortcutText}>
                <Text style={styles.shortcutKey}>Click video</Text> or press{" "}
                <Text style={styles.shortcutKey}>Space</Text>{" "}
                {playingNow ? "to pause" : "to replay the segment"}
              </Text>
              <Text style={styles.shortcutText}>
                <Text style={styles.shortcutKey}>Return</Text> to replay at
                0.75×
              </Text>
              {!wordTranslation && (
                <Text style={styles.shortcutText}>
                  <Text style={styles.shortcutKey}>Microphone</Text> to record
                </Text>
              )}
            </View>
          )}
        </Pressable>
      </View>
      <View style={styles.shadowContainer}>
        <ShadowTab
          time={time}
          playKey={playKey}
          handleNextSentence={handleNextSentence}
          handlePreviousSentence={handlePreviousSentence}
          playSentence={playSentence}
          setPlayerSpeed={setPlayerSpeed}
          pausePlayer={pausePlayer}
          playWordSnippet={(word: SegmentWord) =>
            playClipSnippet(word.start - 0.3, word.end + 0.3)
          }
          onPlayClip={handlePlayClip}
          playClipSnippet={playClipSnippet}
          playerIsPlaying={playerIsPlaying}
          playingNow={playingNow}
          playerSpeed={playerSpeed}
          isLoadingInsights={loadedSegmentKey !== segmentKey}
          orderedCharacters={orderedCharacters}
          mutePlayer={mutePlayer}
          unMutePlayer={unMutePlayer}
          shadowMode={shadowMode}
          setShadowMode={setShadowMode}
          setAutoplay={setAutoplay}
          onSegmentActionChange={registerSegmentAction}
        />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "white",
  },
  videoContainer: {
    backgroundColor: "#000",
    position: "relative",
    overflow: "hidden",
  },
  replaySurface: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "flex-end",
    padding: 14,
  },
  shortcutBubble: {
    maxWidth: "100%",
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    alignItems: "center",
    columnGap: 20,
    rowGap: 4,
    backgroundColor: "rgba(16, 20, 34, 0.9)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.25)",
    borderRadius: 18,
    paddingHorizontal: 18,
    paddingVertical: 10,
  },
  shortcutText: {
    color: "#f1f5ff",
    fontSize: 13,
    lineHeight: 19,
    textAlign: "center",
  },
  shortcutKey: {
    color: "#b5f5db",
    fontWeight: "700",
  },
  shadowContainer: {
    flex: 1,
    minHeight: 0,
  },
});

export default SelectedVideoPage;
