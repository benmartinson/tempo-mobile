import React, {
  useState,
  useCallback,
  useEffect,
  useRef,
  useMemo,
} from "react";
import {
  ScrollView,
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  ActivityIndicator,
  Keyboard,
  Linking,
  AppState,
  Platform,
  useWindowDimensions,
} from "react-native";
import { useSelector, useDispatch } from "react-redux";
import Feather from "@expo/vector-icons/Feather";
import MaterialIcons from "@expo/vector-icons/MaterialIcons";

import { useAuth } from "@clerk/clerk-expo";
import * as FileSystem from "expo-file-system/legacy";
import { RootState, SegmentWord, VoiceCommand } from "../../types";
import SelectVideoPrompt from "./SelectVideoPrompt";
import { useRecording } from "../../hooks/useRecording";
import { isMacBrowser } from "../../helpers/webMicrophone";
import { useRealtimeTranscription } from "../../hooks/useRealtimeTranscription";
import {
  chargeRealtimeTranscription,
  sendAudioForTranscription,
  stopAudio,
  playDing,
  playDingStop,
  playDingWarning,
} from "../../helpers/streaming_helpers";
import { AccuracyResult } from "../../types";
import SettingsModal from "./SettingsModal";
import CountdownTimer, { PRACTICE_WARNING_SECONDS } from "./CountdownTimer";
import {
  capitalize,
  computeSubSegments,
  hasUnnaturalSpeechTiming,
  isWebScreenWidth,
} from "../../helpers/helpers";
import ShadowResults from "./ShadowResults";
import {
  RecallButton,
  RecallPrompt,
  type Recall,
  useRecallRecording,
} from "./SegmentRecall";
import TooltipModal from "../common/TooltipModal";
import NavSwitcher from "../common/NavSwitcher";
import { useNavigation } from "@react-navigation/native";
import { useSupabaseWithClerk } from "../../../utils/supabase";
import WalkthroughModal from "../common/WalkthroughModal";
import {
  deleteFocusSentence,
  fetchVideoProperNouns,
  persistUserSettings,
  saveFocusSentence,
} from "../../requests";
import { VocabCacheEntry } from "../../types";
import {
  addFocusSentence,
  removeFocusSentence,
  setUserSettings,
  setUserCredits,
  refreshVideoPlayer,
} from "../../store/actions/dataActions";
import VoiceCommands from "./VoiceCommands";
import { useCachedAudio } from "../../hooks/useCachedAudio";
import { useVoiceCommand } from "../../hooks/useVoiceCommand";
import { calculateAccuracy } from "../../helpers/calculate_accuracy";
import RecordingControls from "../common/RecordingControls";
import NoCreditsModal from "../common/NoCreditsModal";
import SignInPromptModal from "../common/SignInPromptModal";
import MemorizeContent from "./MemorizeContent";
import ShadowSettingsButtons from "./ShadowSettingsButtons";
import ShadowTabMobile from "./ShadowTabMobile";
import ShadowTabWeb from "./ShadowTabWeb";
import { bindSegmentShortcuts, type SegmentAction } from "./segmentShortcuts";

const USE_OPENAI_REALTIME_TRANSCRIPTION = false;

interface ShadowTabProps {
  videoPlayer: React.ReactNode;
  time: number;
  playKey?: number;
  playerSpeed?: number;
  handleNextSentence: () => void;
  handlePreviousSentence: (n?: number) => void;
  playSentence: () => void;
  setPlayerSpeed: (speed: number) => void;
  pausePlayer: () => void;
  playWordSnippet: (word: SegmentWord) => void;
  onPlayClip?: (time: number) => void;
  playClipSnippet?: (start: number, end: number) => void;
  playerIsPlaying: boolean;
  playingNow: boolean;
  mutePlayer: () => void;
  unMutePlayer: () => void;
  shadowMode: "shadow" | "stream" | "voice";
  setShadowMode: (mode: "shadow" | "stream" | "voice") => void;
  setAutoplay: (autoplay: boolean) => void;
  onSegmentActionChange: (
    handler: ((action: SegmentAction) => void) | null,
  ) => void;
}

const getWebMicrophonePermissionMessage = (err: unknown): string => {
  if (
    typeof globalThis.isSecureContext === "boolean" &&
    !globalThis.isSecureContext
  ) {
    return "Microphone access requires HTTPS or localhost.";
  }

  const errorName =
    err && typeof err === "object" && "name" in err
      ? String((err as { name?: unknown }).name)
      : "";

  switch (errorName) {
    case "NotAllowedError":
    case "PermissionDeniedError":
      return "Microphone permission is blocked. Allow microphone access in your browser's site settings, then try again.";
    case "NotFoundError":
    case "DevicesNotFoundError":
      return "No microphone was found. Connect a microphone, then try again.";
    case "NotReadableError":
    case "TrackStartError":
      return "Your microphone is unavailable. Close other apps or tabs using it, then try again.";
    case "SecurityError":
      return "Microphone access is blocked by browser security settings for this page.";
    default:
      return "Microphone access is unavailable. Check your browser's site settings, then try again.";
  }
};

const ShadowTab: React.FC<ShadowTabProps> = ({
  videoPlayer,
  time,
  playKey,
  playerSpeed,
  handleNextSentence: parentHandleNextSentence,
  handlePreviousSentence: parentHandlePreviousSentence,
  playSentence,
  playWordSnippet,
  setPlayerSpeed,
  pausePlayer,
  onPlayClip,
  playClipSnippet,
  playerIsPlaying,
  playingNow,
  mutePlayer,
  unMutePlayer,
  shadowMode,
  setShadowMode,
  setAutoplay,
  onSegmentActionChange,
}) => {
  const { width: windowWidth } = useWindowDimensions();
  const isWebScreen = isWebScreenWidth(windowWidth);
  const dispatch = useDispatch();
  const navigation = useNavigation();
  const currentVideo = useSelector((state: RootState) => state.currentVideo);
  const isVoiceMode = shadowMode === "voice";

  // Track when a clip was just started so voice mode doesn't connect prematurely
  const clipJustStartedRef = useRef(false);
  const [awaitingFirstPlayback, setAwaitingFirstPlayback] = useState(true);
  const playerIsPlayingRef = useRef(playerIsPlaying);
  const disableAutoplayTimerRef = useRef<NodeJS.Timeout | null>(null);

  const currentSentenceIndex = currentVideo ? currentVideo.currentSentence : 0;
  const currentSentenceObject = currentVideo?.sentences[currentSentenceIndex];

  const supabase = useSupabaseWithClerk();
  const { userId, isSignedIn } = useAuth();
  const recordingExtensionRef = useRef<NodeJS.Timeout | null>(null);
  // Speed control state (internal settings)
  const userSettings = useSelector((state: RootState) => state.userSettings);
  const recordId = currentVideo?.recordId;
  const cachedNames = useSelector(
    (state: RootState) =>
      state.allVideos.find((video) => video.id === recordId)?.proper_nouns,
  );
  // Start at video open without blocking playback. Early submissions and
  // previously saved attempts wait for the same video-level lookup.
  const videoNames = useRef<Promise<string[]> | null>(null);
  useEffect(() => {
    videoNames.current =
      cachedNames?.length || !recordId || !userId
        ? Promise.resolve(cachedNames ?? [])
        : fetchVideoProperNouns(recordId);
  }, [cachedNames, recordId, userId]);
  const targetLanguage = userSettings.targetLanguage ?? "es";
  const userCredits = useSelector((state: RootState) => state.userCredits);
  const playbackSpeed = userSettings.playbackSpeed;
  const [recordSpeed, setRecordSpeed] = useState<number>(
    userSettings.playbackSpeedDuringRecording,
  );
  const [muteVideoWhenRecording, setMuteVideoWhenRecording] =
    useState<boolean>(true);

  // Local difficulty state — survives tab switches, resets on segment change
  const [localDifficulty, setLocalDifficulty] = useState<number>(
    userSettings.defaultMemorizeDifficulty,
  );
  const [vocabCache, setVocabCache] = useState<VocabCacheEntry[]>([]);
  const handleVocabCacheUpdate = useCallback((entry: VocabCacheEntry) => {
    setVocabCache((prev) => [...prev, entry]);
  }, []);
  useEffect(() => {
    setLocalDifficulty(userSettings.defaultMemorizeDifficulty);
    setVocabCache([]);
    setError(null);
    setAutoplay(true);
  }, [currentSentenceIndex]);

  // Recording and transcription state
  const [error, setError] = useState<string | null>(null);
  const [showNoCreditsModal, setShowNoCreditsModal] = useState(false);
  const [showSignInModal, setShowSignInModal] = useState(false);
  const [pendingSaves, setPendingSaves] = useState<string[]>([]);
  const saveKey = `${currentVideo?.videoViewId}:${currentSentenceIndex}`;
  const [justSaved, setJustSaved] = useState<string | null>(null);

  useEffect(() => {
    if (!justSaved) return;
    if (justSaved !== saveKey) {
      setJustSaved(null);
      return;
    }
    const timer = setTimeout(() => setJustSaved(null), 1000);
    return () => clearTimeout(timer);
  }, [justSaved, saveKey]);

  // Restore autoplay when returning from SignInScreen
  useEffect(() => {
    const unsubscribe = navigation.addListener("focus", () => {
      if (!showSignInModal && !isWebScreen) {
        setAutoplay(true);
        dispatch(refreshVideoPlayer());
      }
    });
    return unsubscribe;
  }, [navigation, showSignInModal, setAutoplay, dispatch]);

  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [accuracyResult, setAccuracyResult] = useState<AccuracyResult | null>(
    null,
  );
  // Keep the original result and player position intact throughout a recall attempt.
  const [recall, setRecall] = useState<Recall | null>(null);
  const recallSave = useRef(Promise.resolve());
  const showingResult = !!accuracyResult;
  useEffect(() => {
    if (showingResult && playingNow) pausePlayer();
  }, [showingResult, playingNow, pausePlayer]);
  const [previousResults, setPreviousResults] = useState<
    (AccuracyResult & { recordingId: string }) | null
  >(null);
  const [showWalkthrough, setShowWalkthrough] = useState(false);
  const [isSettingsVisible, setIsSettingsVisible] = useState<boolean>(false);
  const [isRecordingMode, setIsRecordingMode] = useState<boolean>(false);
  const [streamBannerDismissed, setStreamBannerDismissed] =
    useState<boolean>(false);

  // Re-show the banner each time the user enters stream mode.
  useEffect(() => {
    if (shadowMode === "stream") setStreamBannerDismissed(false);
  }, [shadowMode]);
  const [sentenceEnded, setSentenceEnded] = useState<boolean>(false);
  const [showNoVocabFoundTooltip, setShowNoVocabFoundTooltip] =
    useState<boolean>(false);
  const isTransitioningRef = useRef<boolean>(false);
  const [nextSentenceCountdown, setNextSentenceCountdown] = useState<number>(0);
  const [hasPlayedSentence, setHasPlayedSentence] = useState<boolean>(false);
  const [isPlayingRecording, setIsPlayingRecording] = useState<boolean>(false);
  const [audioUri, setAudioUri] = useState<string | null>(null);
  const [showShadowInstructions, setShowShadowInstructions] =
    useState<boolean>(false);
  const [showStreamRecordingTooltip, setShowStreamRecordingTooltip] =
    useState(false);

  const [isSpeakingResponse, setIsSpeakingResponse] = useState(false);
  const [activeCommand, setActiveCommandState] = useState<VoiceCommand>(null);
  const setActiveCommand = useCallback((command: VoiceCommand) => {
    setActiveCommandState(command);
  }, []);

  // Text input state
  const [userAnswer, setUserAnswer] = useState<string>("");
  useEffect(() => {
    if (playerIsPlaying) {
      setActiveCommand(null);
    }
  }, [playerIsPlaying]);

  useEffect(() => {
    if (
      currentSentenceObject?.words?.length &&
      hasUnnaturalSpeechTiming(currentSentenceObject.words)
    ) {
      setError(
        "This segment has been flagged for having unnaturally long pauses in speech. Possibly due to the transcript data being incorrectly processed.",
      );
    }
  }, [currentSentenceObject]);

  const subSegments = useMemo(
    () => computeSubSegments(currentSentenceObject?.words ?? []),
    [currentSentenceObject?.words],
  );

  const calculateAccuracyFromWords = useCallback(
    (spokenWords: string[], properNouns: string[]) => {
      const targetWords = currentSentenceObject?.words.map((w) => {
        return w.word;
      });

      const accuracy = calculateAccuracy(spokenWords, targetWords, properNouns);

      return {
        ...accuracy,
        targetSentence: capitalize(currentSentenceObject?.text),
      };
    },
    [currentSentenceObject],
  );

  const saveShadowResult = useCallback(
    async (spokenWords: string[]) => {
      if (!supabase || !userId || !currentVideo) return;

      try {
        await supabase.from("user_shadow_result").upsert(
          {
            user_id: userId,
            video_id: parseInt(currentVideo.recordId),
            sentence: currentSentenceIndex,
            spoken_words: spokenWords.join(" "),
          },
          { onConflict: "user_id,video_id,sentence" },
        );
      } catch (err) {
        console.error("Failed to save shadow result:", err);
      }
    },
    [supabase, userId, currentVideo, currentSentenceIndex],
  );

  const fetchShadowResult = useCallback(async () => {
    if (!supabase || !userId || !currentVideo) return null;

    try {
      const { data, error } = await supabase
        .from("user_shadow_result")
        .select("spoken_words, recording_id")
        .eq("user_id", userId)
        .eq("video_id", parseInt(currentVideo.recordId))
        .eq("sentence", currentSentenceIndex)
        .maybeSingle();
      if (error || !data) return null;
      return { spokenWords: data.spoken_words, recordingId: data.recording_id };
    } catch (err) {
      console.error("Failed to fetch shadow result:", err);
      return null;
    }
  }, [supabase, userId, currentVideo, currentSentenceIndex]);

  const loadExistingShadowResult = async (isCancelled: () => boolean) => {
    try {
      const result = await fetchShadowResult();
      if (isCancelled()) return;
      if (result) {
        const spokenWords = result.spokenWords.split(/\s+/).filter(Boolean);
        const names = await videoNames.current;
        if (isCancelled()) return;
        const accuracy = calculateAccuracyFromWords(spokenWords, names ?? []);
        // Keep the player visible when visiting a previously scored segment.
        setPreviousResults({ ...accuracy, recordingId: null });
      } else {
        setPreviousResults(null);
      }
    } catch (err) {
      console.error("Error loading existing shadow result:", err);
    }
  };

  useEffect(() => {
    let cancelled = false;
    void loadExistingShadowResult(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, [recordId, currentSentenceIndex, userId, cachedNames]);

  useEffect(() => {
    Keyboard.dismiss();
    setRecall(null);
    setAccuracyResult(null);
    setPreviousResults(null);
    if (hasPlayedSentence) {
      setHasPlayedSentence(false);
    }
    stopAudio();
    setAudioUri(null);
    setIsPlayingRecording(false);

    return () => {
      if (recordingExtensionRef.current) {
        clearTimeout(recordingExtensionRef.current);
      }
    };
  }, [currentVideo?.recordId, currentSentenceIndex]);

  // Recording is kept locally only — no remote upload

  const playResultsReviewRef = useRef<
    (accuracy: AccuracyResult) => Promise<void>
  >(async () => {});
  const stopListeningRef = useRef<() => Promise<void>>(async () => {});
  const startListeningRef = useRef<() => void>(() => {});
  const liveTranscriptionResultRef = useRef<string | null>(null);
  const {
    transcript: liveTranscript,
    isSupported: isRealtimeTranscriptionSupported,
    startRealtimeTranscription,
    stopRealtimeTranscription,
    resetRealtimeTranscript,
  } = useRealtimeTranscription();

  const submitRecording = useCallback(
    async (uri: string) => {
      if (!currentVideo) return;
      setError(null);
      setIsProcessing(true);

      const pendingNames = videoNames.current;
      let safeUri = uri;
      if (Platform.OS !== "web") {
        // Copy recording to a stable path so it survives temp file cleanup.
        const stableUri = `${FileSystem.cacheDirectory}shadow_recording_${currentSentenceIndex}_${Date.now()}.wav`;
        try {
          await FileSystem.copyAsync({ from: uri, to: stableUri });
          safeUri = (await FileSystem.getInfoAsync(stableUri)).exists
            ? stableUri
            : uri;
        } catch {
          console.warn("Could not copy recording, using original URI");
        }
      }

      try {
        const liveTranscriptText = USE_OPENAI_REALTIME_TRANSCRIPTION
          ? liveTranscriptionResultRef.current?.trim() || ""
          : "";
        const transcriptionResult = liveTranscriptText
          ? {
              transcript: liveTranscriptText,
              confidence: 1,
              words: liveTranscriptText
                .split(/\s+/)
                .filter(Boolean)
                .map((word) => ({ word, confidence: 1 })),
            }
          : await sendAudioForTranscription(safeUri, targetLanguage);

        if (USE_OPENAI_REALTIME_TRANSCRIPTION && liveTranscriptText) {
          await chargeRealtimeTranscription();
        }

        const spokenWords = transcriptionResult.transcript
          .split(/\s+/)
          .filter(Boolean);
        const properNouns = (await pendingNames) ?? [];
        if (recall) {
          const accuracy = calculateAccuracy(
            spokenWords,
            recall.target.words.map((word) => word.word),
            properNouns,
          );
          setRecall((active) =>
            active === recall
              ? { ...active, result: { accuracy, audioUri: safeUri } }
              : active,
          );
        } else {
          const accuracy = calculateAccuracyFromWords(spokenWords, properNouns);
          if (!isVoiceMode) {
            setAccuracyResult(accuracy);
          } else {
            setPreviousResults({
              ...accuracy,
              recordingId: null,
            });
            await playCachedResponse(accuracy);
          }
          setAudioUri(safeUri);
          saveShadowResult(spokenWords);
        }

        // Backend deducted credits — update local count
        dispatch(
          setUserCredits(
            userCredits - (transcriptionResult.credits_charged ?? 1),
          ),
        );
      } catch (err) {
        console.error("Transcription error:", err);
        setError("Failed to process audio");
      } finally {
        liveTranscriptionResultRef.current = null;
        resetRealtimeTranscript();
        setIsProcessing(false);
      }
    },
    [
      calculateAccuracyFromWords,
      recall,
      saveShadowResult,
      userCredits,
      userId,
      currentVideo,
      currentSentenceIndex,
      isVoiceMode,
      resetRealtimeTranscript,
      targetLanguage,
    ],
  );

  const handleRecordingComplete = useCallback(
    async (audioUri: string) => {
      submitRecording(audioUri);
    },
    [submitRecording],
  );

  const handleResetAnswer = useCallback(() => {
    setUserAnswer("");
    Keyboard.dismiss();
  }, []);

  const {
    isRecording,
    hasPermission,
    passedSilenceThreshold,
    requestPermission,
    startRecording,
    stopRecording,
  } = useRecording({
    onRecordingComplete: handleRecordingComplete,
    onError: (message) => setError(message),
  });
  const recallRecorder = useRecallRecording(
    !!recall,
    startRecording,
    stopRecording,
    setError,
  );

  const handleGrantPermissionPress = useCallback(async () => {
    if (Platform.OS !== "web") {
      await Linking.openSettings();
      return;
    }
    if (isMacBrowser) {
      if (await requestPermission()) setError(null);
      return;
    }

    const mediaDevices = globalThis.navigator?.mediaDevices;
    if (!mediaDevices?.getUserMedia) {
      setError("Microphone access is managed in your browser settings.");
      return;
    }

    try {
      const stream = await mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((track) => track.stop());
      const granted = await requestPermission();
      if (granted) {
        setError(null);
      }
    } catch (err) {
      console.warn("Failed to request microphone permission:", err);
      setError(getWebMicrophonePermissionMessage(err));
    }
  }, [requestPermission]);

  const {
    isListening,
    hasError: voiceCommandError,
    timedOut: voiceCommandTimedOut,
    permissionDenied: voicePermissionDenied,
    startListening,
    stopListening,
    closeConnection,
  } = useVoiceCommand({
    onRepeat: async () => {
      setActiveCommand("repeat");
      handlePlaySnippetAgain();
    },
    onRecord: async () => {
      setActiveCommand("record");
      voiceInitiatedRecordRef.current = true;
      await closeConnection();
      handleEnterRecordingMode();
    },
    onSlow: async () => {
      setActiveCommand("slow");
      await closeConnection();
      handlePlaySnippetSlow();
    },
    onNext: async () => {
      setActiveCommand("next");
      await closeConnection();
      handleNextRef.current();
    },
    onPrevious: async () => {
      setActiveCommand("previous");
      await closeConnection();
      handlePreviousRef.current();
    },
    onFirstPhrase: async () => {
      if (subSegments.length >= 1) {
        setActiveCommand("first_phrase");
        await closeConnection();
        handlePlayPhrase(subSegments[0].start, subSegments[0].end, 0);
      }
    },
    onSecondPhrase: async () => {
      if (subSegments.length >= 2) {
        setActiveCommand("second_phrase");
        await closeConnection();
        handlePlayPhrase(subSegments[1].start, subSegments[1].end, 1);
      }
    },
    onThirdPhrase: async () => {
      if (subSegments.length >= 3) {
        setActiveCommand("third_phrase");
        await closeConnection();
        handlePlayPhrase(subSegments[2].start, subSegments[2].end, 2);
      }
    },
    onTwoBack: async () => {
      setActiveCommand("two_back");
      await closeConnection();
      handlePreviousRef.current(2);
    },
    onThreeBack: async () => {
      setActiveCommand("three_back");
      await closeConnection();
      handlePreviousRef.current(3);
    },
    onFiveBack: async () => {
      setActiveCommand("five_back");
      await closeConnection();
      handlePreviousRef.current(5);
    },
    // onResults: async () => {
    //   if (!previousResults) return;
    //   setActiveCommand("results");
    //   await stopListening();
    //   await playResultsReview(previousResults);
    //   startListeningRef.current();
    // },
    // onReviewPrevious: async () => {
    //   setActiveCommand("review_previous");
    //   await closeConnection();
    //   handleReviewPreviousSegment();
    // },
  });

  startListeningRef.current = startListening;
  stopListeningRef.current = stopListening;

  const { playCachedResponse } = useCachedAudio(
    supabase,
    setIsSpeakingResponse,
    startListeningRef,
  );

  const commandHandlersRef = useRef<Record<string, (() => void) | undefined>>(
    {},
  );
  commandHandlersRef.current = {
    repeat: () => {
      setActiveCommand("repeat");
      handlePlaySnippetAgain();
    },
    record: () => {
      setActiveCommand("record");
      handleEnterRecordingMode();
    },
    slow: () => {
      setActiveCommand("slow");
      handlePlaySnippetSlow();
    },
    next: () => {
      setActiveCommand("next");
      handleNextRef.current();
    },
    previous: () => {
      setActiveCommand("previous");
      handlePreviousRef.current();
    },
    two_back: () => {
      setActiveCommand("two_back");
      handlePreviousRef.current(2);
    },
    three_back: () => {
      setActiveCommand("three_back");
      handlePreviousRef.current(3);
    },
    five_back: () => {
      setActiveCommand("five_back");
      handlePreviousRef.current(5);
    },
  };

  const handleCommandPress = useCallback((command: VoiceCommand) => {
    if (!command) return;
    commandHandlersRef.current[command]?.();
  }, []);

  useEffect(() => {
    playerIsPlayingRef.current = playerIsPlaying;
    if (playerIsPlaying) {
      clipJustStartedRef.current = false;
      const t = setTimeout(() => setAwaitingFirstPlayback(false), 600);
      return () => clearTimeout(t);
    }
  }, [playerIsPlaying]);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (next) => {
      if (next === "active" && !playerIsPlayingRef.current) {
        setAwaitingFirstPlayback(true);
      }
    });
    return () => sub.remove();
  }, []);

  // Start listening when voice mode is active and nothing is playing
  useEffect(() => {
    if (
      isVoiceMode &&
      !awaitingFirstPlayback &&
      !playerIsPlaying &&
      !clipJustStartedRef.current &&
      !isSpeakingResponse &&
      !isRecordingMode &&
      !isRecording &&
      !isProcessing &&
      !accuracyResult
    ) {
      setTimeout(() => {
        if (!playerIsPlayingRef.current) {
          startListening();
        }
      }, 3000);
    } else {
      if (isListening) {
        stopListening();
      }
    }
  }, [
    isVoiceMode,
    awaitingFirstPlayback,
    playerIsPlaying,
    isSpeakingResponse,
    isRecordingMode,
    isRecording,
    isProcessing,
    accuracyResult,
  ]);

  // Stop listening when switching to stream mode
  useEffect(() => {
    if (isListening && shadowMode === "stream") {
      stopListening();
    }
  }, [shadowMode]);

  const justRecordedRef = useRef(false);
  const voiceInitiatedRecordRef = useRef(false);

  useEffect(() => {
    return () => {
      isTransitioningRef.current = false;
      clearRecordingTimer();
      if (disableAutoplayTimerRef.current) {
        clearTimeout(disableAutoplayTimerRef.current);
        disableAutoplayTimerRef.current = null;
      }
      setIsRecordingMode(false);
      setSentenceEnded(false);
      setIsProcessing(false);
      setAccuracyResult(null);
      setError(null);
      setShowNoVocabFoundTooltip(false);
      setIsSettingsVisible(false);
    };
  }, []);

  // Play warning sound 2 seconds before recording auto-stops (voice mode)
  const playedEndWarningRef = useRef(false);
  useEffect(() => {
    if (
      isRecording &&
      !recall &&
      isVoiceMode &&
      !playedEndWarningRef.current &&
      currentSentenceObject?.end &&
      time >= currentSentenceObject.end - 2.5 &&
      !sentenceEnded
    ) {
      playedEndWarningRef.current = true;
      playDingWarning();
    }
  }, [
    time,
    isRecording,
    recall,
    isVoiceMode,
    currentSentenceObject?.end,
    sentenceEnded,
  ]);

  // Reset warning flag when sentence changes
  useEffect(() => {
    playedEndWarningRef.current = false;
  }, [currentSentenceIndex]);

  // Auto-stop a voice-initiated recording after 5s of silence
  useEffect(() => {
    if (
      passedSilenceThreshold &&
      !recall &&
      isVoiceMode &&
      voiceInitiatedRecordRef.current
    ) {
      handleSubmitRecording();
    }
  }, [passedSilenceThreshold]);

  useEffect(() => {
    if (
      !isTransitioningRef.current &&
      time >= currentSentenceObject?.end - 0.5 &&
      !sentenceEnded
    ) {
      if (isRecording) {
        setSentenceEnded(true);
        setHasPlayedSentence(true);
      }
    }
  }, [time, currentSentenceObject?.end, isRecording, sentenceEnded]);

  useEffect(() => {
    if (currentSentenceObject?.end && time >= currentSentenceObject.end) {
      setSentenceEnded(true);
    }
  }, [time, currentSentenceObject?.end]);

  const setJustRecorded = () => {
    setTimeout(() => {
      justRecordedRef.current = false;
    }, 1000);
  };

  const handleShadowNextSentence = () => {
    setRecall(null);
    setPreviousResults(null);
    setAccuracyResult(null);
    setUserAnswer("");
    setPlayerSpeed(playbackSpeed);

    setIsRecordingMode(false);
    handleResetState();
    setJustRecorded();
    parentHandleNextSentence();
  };

  const handleNextRef = useRef(handleShadowNextSentence);
  const handlePreviousRef = useRef<(n?: number) => void>(() => {});
  useEffect(() => {
    handleNextRef.current = handleShadowNextSentence;
    handlePreviousRef.current = handleShadowPreviousSentence;
  });

  const handleResetState = () => {
    setError(null);
    setAccuracyResult(null);
    setSentenceEnded(false);
    setIsProcessing(false);
    clearRecordingTimer();
  };

  const clearRecordingTimer = () => {
    if (recordingExtensionRef.current) {
      clearTimeout(recordingExtensionRef.current);
      recordingExtensionRef.current = null;
    }
  };

  const preparingRecording = useRef(false);
  const handleEnterRecordingMode = async () => {
    if (
      preparingRecording.current ||
      isRecordingMode ||
      isRecording ||
      isProcessing
    )
      return;
    if (!isSignedIn) {
      pausePlayer();
      setAutoplay(false);
      setShowSignInModal(true);
      return;
    }
    if (userCredits <= 0) {
      setShowNoCreditsModal(true);
      return;
    }
    preparingRecording.current = true;
    try {
      // The Mac recorder requests permission on the stream it actually uses.
      if (!isMacBrowser && !hasPermission && !(await requestPermission())) return;
      await stopListening();
      pausePlayer();
      mutePlayer();
      if (recordSpeed > 0 && !isVoiceMode) setPlayerSpeed(recordSpeed);
      setIsRecordingMode(true);
      handleResetState();
      isTransitioningRef.current = true;
      justRecordedRef.current = true;
    } finally {
      preparingRecording.current = false;
    }
  };

  const handleActualStartRecording = async () => {
    if (isVoiceMode) playDing();
    liveTranscriptionResultRef.current = null;
    resetRealtimeTranscript();
    if (!(await startRecording())) {
      isTransitioningRef.current = false;
      setIsRecordingMode(false);
      setPlayerSpeed(playbackSpeed);
      unMutePlayer();
      return;
    }
    if (recordSpeed > 0 && !isVoiceMode) {
      playSentence();
    }
    if (USE_OPENAI_REALTIME_TRANSCRIPTION && isRealtimeTranscriptionSupported) {
      void startRealtimeTranscription(targetLanguage);
    }
    setTimeout(() => {
      isTransitioningRef.current = false;
    }, 1000);
  };

  const handleSubmitRecording = async () => {
    if (isVoiceMode) playDingStop();
    pausePlayer();
    unMutePlayer();
    setPlayerSpeed(1);
    if (USE_OPENAI_REALTIME_TRANSCRIPTION && isRealtimeTranscriptionSupported) {
      liveTranscriptionResultRef.current = await stopRealtimeTranscription();
    }
    await stopRecording(false);
    setIsRecordingMode(false);
  };

  const handleTrashRecording = async (trashed: boolean = false) => {
    voiceInitiatedRecordRef.current = false;
    pausePlayer();
    unMutePlayer();
    setPlayerSpeed(1);
    liveTranscriptionResultRef.current = null;
    if (USE_OPENAI_REALTIME_TRANSCRIPTION && isRealtimeTranscriptionSupported) {
      await stopRealtimeTranscription();
      resetRealtimeTranscript();
    }
    await stopRecording(trashed);
    setIsRecordingMode(false);
  };

  const handleShadowPreviousSentence = (n = 1) => {
    setPreviousResults(null);
    setIsRecordingMode(false);
    setJustRecorded();
    setPlayerSpeed(playbackSpeed);

    handleResetState();
    parentHandlePreviousSentence(n);
  };

  const handlePlaySnippetAgain = async (
    word?: SegmentWord,
    isSlow?: boolean,
  ) => {
    await stopListening();
    setPlayerSpeed(isSlow ? 0.75 : playbackSpeed);

    setJustRecorded();
    setIsRecordingMode(false);
    handleResetState();
    if (word) {
      playWordSnippet(word);
    } else {
      playSentence();
    }
  };

  const handlePlaySnippetSlow = () => handlePlaySnippetAgain(undefined, true);

  // Keep one listener while the player reports time changes.
  const runSegmentAction = useRef<(action: SegmentAction) => void>(() => {});
  runSegmentAction.current = (action) => {
    if (
      preparingRecording.current ||
      isRecordingMode ||
      isRecording ||
      isProcessing ||
      showingResult ||
      isPlayingRecording ||
      isSettingsVisible ||
      showWalkthrough ||
      showSignInModal ||
      showNoCreditsModal ||
      !currentVideo ||
      !navigation.isFocused()
    )
      return;
    if (action === "slow") {
      void handlePlaySnippetSlow();
    } else if (playingNow) {
      pausePlayer();
    } else {
      void handlePlaySnippetAgain();
    }
  };

  useEffect(() => {
    onSegmentActionChange((action) => runSegmentAction.current(action));
    return () => onSegmentActionChange(null);
  }, [onSegmentActionChange]);

  useEffect(() => {
    if (Platform.OS !== "web" || typeof document === "undefined") return;
    return bindSegmentShortcuts(document, (action) =>
      runSegmentAction.current(action),
    );
  }, []);

  const stopRecordingPlayback = useCallback(async () => {
    await stopAudio();
    setIsPlayingRecording(false);
  }, []);

  const handleRetry = () => {
    stopRecordingPlayback();
    if (recall) {
      setRecall({ ...recall, result: undefined });
      setError(null);
      return;
    }
    const prevResult = accuracyResult;
    if (prevResult) {
      setPreviousResults({
        ...prevResult,
        recordingId: null,
      });
    }
    setAccuracyResult(null);
    setUserAnswer("");
  };

  const handlePreviousResults = () => {
    setAccuracyResult(previousResults);
  };

  const getSegmentDuration = (start, end, recordSpeed: number) => {
    return (end - start) / (recordSpeed || 1);
  };

  const handlePlayPhrase = (start, end, _phraseIndex?: number) => {
    setPlayerSpeed(playbackSpeed);
    playClipSnippet(start, end);
  };

  if (!currentVideo) {
    return <SelectVideoPrompt />;
  }

  const isMissingPermission = error?.toLowerCase().includes("permission");
  const settingsButtonsElement = (
    <ShadowSettingsButtons
      openAbove={!isWebScreen}
      mode={shadowMode}
      onModeChange={setShadowMode}
      onHelpSelect={() => setShowWalkthrough(true)}
      speed={recordSpeed}
      onSpeedChange={(s) => {
        setRecordSpeed(s);
        const updated = {
          ...userSettings,
          playbackSpeedDuringRecording: s,
        };
        dispatch(setUserSettings(updated));
        persistUserSettings({
          supabase,
          userId,
          settings: updated,
        });
      }}
      onSettingsPress={() => setIsSettingsVisible(true)}
      showPreviousResults={
        !!previousResults && !isRecordingMode && !accuracyResult
      }
      onPreviousResultsPress={handlePreviousResults}
      previousResultsDisabled={isPlayingRecording}
    />
  );
  const handleRecordingTrashPress = () => {
    handleTrashRecording(true);
    handleResetAnswer();
  };
  const saving = pendingSaves.includes(saveKey);
  const savedSentence = currentVideo.focusSentences.find(
    (row) =>
      row.segment_index === currentSentenceIndex &&
      row.sentence_index === currentSentenceIndex,
  );
  const handleToggleSaved = async () => {
    if (saving || !currentSentenceObject) return;
    if (!isSignedIn) {
      pausePlayer();
      setAutoplay(false);
      setShowSignInModal(true);
      return;
    }
    if (
      !supabase ||
      !currentVideo.videoViewId ||
      (savedSentence && savedSentence.id == null)
    ) {
      setError(
        "Unable to update saved segments. Please reopen the video and try again.",
      );
      return;
    }

    setPendingSaves((keys) => [...keys, saveKey]);
    setError(null);
    try {
      if (savedSentence?.id != null) {
        setJustSaved(null);
        await deleteFocusSentence({
          supabase,
          videoViewId: currentVideo.videoViewId,
          id: savedSentence.id,
        });
        dispatch(removeFocusSentence(savedSentence.id));
        return;
      }
      const sentence = await saveFocusSentence({
        supabase,
        videoViewId: currentVideo.videoViewId,
        sentenceIndex: currentSentenceIndex,
        text: currentSentenceObject.text,
      });
      dispatch(addFocusSentence(sentence));
      setJustSaved(saveKey);
    } catch {
      setError(
        savedSentence
          ? `Could not remove segment ${currentSentenceIndex + 1} from saved segments. Please try again.`
          : `Could not save segment ${currentSentenceIndex + 1}. Please try again.`,
      );
    } finally {
      setPendingSaves((keys) => keys.filter((key) => key !== saveKey));
    }
  };
  const recordingControls = (
    <RecordingControls
      practice
      onToggleSaved={handleToggleSaved}
      saved={!!savedSentence}
      saving={saving}
      showSavedMessage={justSaved === saveKey}
      isRecording={isRecordingMode}
      showContainer={false}
      disabled={
        isProcessing || isPlayingRecording || (isRecordingMode && !isRecording)
      }
      onTrash={handleRecordingTrashPress}
      onMic={() => {
        if (isRecordingMode) {
          void handleSubmitRecording();
        } else if (shadowMode === "stream") {
          setShowStreamRecordingTooltip(true);
        } else {
          void handleEnterRecordingMode();
        }
      }}
    />
  );
  const sentenceNavElement =
    recall || isRecordingMode || isRecording || isProcessing ? null : (
      <NavSwitcher
        onPrev={() => handleShadowPreviousSentence()}
        onNext={handleShadowNextSentence}
        currentIndex={currentSentenceIndex}
        totalItems={currentVideo.sentences.length}
        sentences={currentVideo.sentences}
        onPlayClip={onPlayClip}
        videoId={currentVideo.videoId}
        recordId={currentVideo.recordId}
        style={styles.practiceNavigation}
        showSearchIcon={!isWebScreen}
        compact
      >
        <Text style={styles.segmentNavText} numberOfLines={1}>
          Segment {currentSentenceIndex + 1}
          <Text style={styles.segmentTotal}>
            {" "}
            of {currentVideo.sentences.length}
          </Text>
        </Text>
      </NavSwitcher>
    );
  const errorBannerElement = error ? (
    <View style={styles.errorContainer}>
      <View style={styles.errorContent}>
        <Text style={styles.errorText}>{error}</Text>
        {isMissingPermission && (
          <TouchableOpacity
            style={styles.grantPermissionButton}
            onPress={handleGrantPermissionPress}
          >
            <Text style={styles.grantPermissionText}>Grant Permission</Text>
          </TouchableOpacity>
        )}
      </View>
      {!isMissingPermission && (
        <TouchableOpacity onPress={() => setError(null)}>
          <MaterialIcons name="close" size={20} color="black" />
        </TouchableOpacity>
      )}
    </View>
  ) : null;
  const countdownTimerElement = isRecordingMode ? (
    <View style={isVoiceMode ? styles.countdownTimer : undefined}>
      <CountdownTimer
        onStartRecording={handleActualStartRecording}
        recordingReady={isRecording}
        onStopRecording={handleSubmitRecording}
        indicatorOnly={!isVoiceMode}
        bufferDuration={PRACTICE_WARNING_SECONDS}
        onTrash={handleRecordingTrashPress}
        maxRecordingDuration={getSegmentDuration(
          currentSentenceObject.start,
          currentSentenceObject.end,
          recordSpeed,
        )}
      />
    </View>
  ) : null;
  const statusContentElement = isProcessing ? (
    <View style={styles.processingContainer}>
      <ActivityIndicator size="large" color="#5559b9" />
      <Text style={styles.processingText}>Analyzing...</Text>
    </View>
  ) : recall && !recall.result ? (
    <RecallPrompt
      recall={recall}
      recorder={recallRecorder}
      onStart={() => {
        if (!isSignedIn) return setShowSignInModal(true);
        if (userCredits <= 0) return setShowNoCreditsModal(true);
        void recallRecorder.start();
      }}
      onBack={() => {
        setRecall(null);
        setError(null);
      }}
    />
  ) : (
    accuracyResult && (
      <>
        <ShadowResults
          accuracyResult={recall?.result?.accuracy ?? accuracyResult}
          handleNextSentence={handleShadowNextSentence}
          handleRetry={handleRetry}
          variant={isWebScreen ? "webPanel" : "default"}
          audioUri={recall?.result?.audioUri ?? audioUri}
          onPlaybackStateChange={setIsPlayingRecording}
          onPlaybackError={setError}
        />
        {!recall && supabase && userId && currentSentenceIndex > 0 && (
          <RecallButton
            key={`${userId}:${currentVideo.recordId}:${currentSentenceIndex}`}
            supabase={supabase}
            userId={userId}
            recordId={currentVideo.recordId}
            sentences={currentVideo.sentences}
            currentIndex={currentSentenceIndex}
            preferredDistance={userSettings.reviewFrequency}
            onDistanceChange={(reviewFrequency) => {
              dispatch(setUserSettings({ ...userSettings, reviewFrequency }));
              // Keep consecutive edits in order even if the network is slow.
              recallSave.current = recallSave.current
                .then(() =>
                  persistUserSettings({
                    supabase,
                    userId,
                    settings: { reviewFrequency },
                  }),
                )
                .catch((error) =>
                  console.warn("Recall distance save failed", error),
                );
            }}
            translationLanguage={userSettings.translationLanguage ?? "en"}
            onReady={(exercise) => {
              void stopRecordingPlayback();
              setError(null);
              setRecall(exercise);
            }}
          />
        )}
        {nextSentenceCountdown > 0 && (
          <View style={styles.nextSentenceCountdownRefContainer}>
            <Text style={styles.nextSentenceCountdownRefText}>
              {nextSentenceCountdown}
            </Text>
          </View>
        )}
      </>
    )
  );
  const memorizeContentElement = (
    <MemorizeContent
      time={time}
      playKey={playKey}
      playerSpeed={playerSpeed}
      currentSentence={currentSentenceObject!}
      playerIsPlaying={playingNow}
      isRecording={isRecordingMode}
      localDifficulty={localDifficulty}
      onLocalDifficultyChange={setLocalDifficulty}
      playWordSnippet={handlePlaySnippetAgain}
      vocabCache={vocabCache}
      onVocabCacheUpdate={handleVocabCacheUpdate}
      segmentNav={sentenceNavElement}
      recordingControls={recordingControls}
      recordingStatus={countdownTimerElement}
      liveTranscript={
        USE_OPENAI_REALTIME_TRANSCRIPTION && isRecordingMode
          ? liveTranscript
          : ""
      }
    />
  );
  const streamBannerElement =
    shadowMode === "stream" && !streamBannerDismissed ? (
      <View
        style={[styles.streamBanner, isWebScreen && styles.streamBannerWeb]}
      >
        <Text style={styles.streamBannerText}>
          You are in Stream mode, the video will not stop at the end of
          segments, switch back to{" "}
          <Text
            style={styles.streamBannerLink}
            onPress={() => setShadowMode("shadow")}
          >
            Shadow
          </Text>{" "}
          mode to stop video.
        </Text>
        <TouchableOpacity
          onPress={() => setStreamBannerDismissed(true)}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          style={styles.streamBannerClose}
        >
          <Feather name="x" size={16} color="#7a5d00" />
        </TouchableOpacity>
      </View>
    ) : null;
  const voiceContentElement = (
    <ScrollView
      style={styles.transcriptContainer}
      keyboardShouldPersistTaps="handled"
    >
      <VoiceCommands
        isListening={isListening}
        isClipPlaying={playerIsPlaying || isSpeakingResponse}
        isRecording={isRecordingMode}
        activeCommand={activeCommand}
        hasError={voiceCommandError}
        timedOut={voiceCommandTimedOut}
        permissionDenied={voicePermissionDenied}
        onActivate={startListening}
        onCommandPress={handleCommandPress}
        commands={[
          {
            command: "record" as const,
            label: "Record",
            description: "Start recording",
          },
          {
            command: "repeat" as const,
            label: "Repeat",
            description: "Replay the clip",
          },
          {
            command: "slow" as const,
            label: "Slowdown",
            description: "Replay the clip in slow mode",
          },
          {
            command: "next" as const,
            label: "Next",
            description: "Go to next segment",
          },
          {
            command: "previous" as const,
            label: "Previous",
            description: "Go to previous segment",
          },
          ...["First Phrase", "Second Phrase", "Third Phrase"]
            .slice(0, subSegments.length)
            .map((label, i) => ({
              command: (
                ["first_phrase", "second_phrase", "third_phrase"] as const
              )[i],
              label,
              description: `Replay phrase ${i + 1}`,
            })),
        ]}
      />
    </ScrollView>
  );
  const contentTabsElement =
    accuracyResult || isProcessing
      ? null
      : isVoiceMode
        ? voiceContentElement
        : memorizeContentElement;
  const mobileControlsElement =
    !accuracyResult && !isProcessing && !isRecordingMode ? (
      <View style={styles.recordButtonContainer}>
        {settingsButtonsElement}
        {isVoiceMode && recordingControls}
      </View>
    ) : null;
  const overlaysElement = (
    <>
      {isSettingsVisible && (
        <SettingsModal
          visible={isSettingsVisible}
          onClose={() => setIsSettingsVisible(false)}
          recordSpeed={recordSpeed}
          setRecordSpeed={setRecordSpeed}
          initMute={muteVideoWhenRecording}
          setMuteWhenRecording={setMuteVideoWhenRecording}
          onSave={(settings) => {
            persistUserSettings({
              supabase,
              userId,
              settings,
            });
          }}
        />
      )}
      {showNoVocabFoundTooltip && (
        <TooltipModal
          isVisible={showNoVocabFoundTooltip}
          onRequestClose={() => setShowNoVocabFoundTooltip(false)}
        >
          <Text style={styles.noVocabFoundTooltipText}>
            Vocab is in this segment or a previous segment
          </Text>
        </TooltipModal>
      )}
      {showStreamRecordingTooltip && (
        <TooltipModal
          isVisible={showStreamRecordingTooltip}
          onRequestClose={() => setShowStreamRecordingTooltip(false)}
        >
          <Text style={styles.shadowInstructionsText}>
            Recording is disabled while in stream mode, switch back to shadow
            mode to activate
          </Text>
        </TooltipModal>
      )}
      {showShadowInstructions && (
        <TooltipModal
          isVisible={showShadowInstructions}
          onRequestClose={() => setShowShadowInstructions(false)}
        >
          <Text style={styles.shadowInstructionsText}>
            Listen to the sentence until memorized and then press the microphone
            button to record your pronunciation of it...
          </Text>
        </TooltipModal>
      )}
      <NoCreditsModal
        visible={showNoCreditsModal}
        onClose={() => setShowNoCreditsModal(false)}
      />
      <SignInPromptModal
        visible={showSignInModal}
        onClose={() => {
          setShowSignInModal(false);
          setAutoplay(true);
          dispatch(refreshVideoPlayer());
        }}
        onSignIn={() => {
          setShowSignInModal(false);
        }}
      />
      <WalkthroughModal
        visible={showWalkthrough}
        onComplete={() => setShowWalkthrough(false)}
        closeable
      />
    </>
  );
  const layoutProps = {
    styles,
    showingResult,
    errorBanner: errorBannerElement,
    mobileControls: mobileControlsElement,
    countdownTimer: isVoiceMode ? countdownTimerElement : null,
    statusContent: statusContentElement,
    streamBanner: streamBannerElement,
    contentTabs: contentTabsElement,
    sentenceNav: isVoiceMode || accuracyResult ? sentenceNavElement : null,
    settingsButtons: settingsButtonsElement,
    overlays: overlaysElement,
  };

  return (
    <>
      {/* Keep the same player ready for retry and segment navigation. */}
      <View style={showingResult && styles.hiddenPlayer}>{videoPlayer}</View>
      <View style={styles.shadowContainer}>
        {isWebScreen ? (
          <ShadowTabWeb {...layoutProps} />
        ) : (
          <ShadowTabMobile {...layoutProps} />
        )}
      </View>
    </>
  );
};

export const styles = StyleSheet.create({
  hiddenPlayer: { display: "none" },
  shadowContainer: { flex: 1, minHeight: 0 },
  container: {
    flex: 1,
    backgroundColor: "white",
  },
  transcriptContainer: {
    flex: 1,
  },
  webResults: {
    width: "100%",
    paddingHorizontal: 4,
  },
  practiceNavigation: {
    width: "100%",
    maxWidth: 264,
    alignSelf: "center",
    backgroundColor: "transparent",
    paddingHorizontal: 0,
    borderBottomWidth: 0,
    paddingVertical: 0,
  },
  countdownTimer: {
    marginHorizontal: 16,
    marginVertical: 10,
  },
  instructionContainer: {
    alignItems: "center",
    gap: 8,
    justifyContent: "center",
    marginTop: 20,
    paddingHorizontal: 24,
  },
  shadowInstructionsText: {
    color: "white",
    textAlign: "center",
    fontSize: 14,
  },
  streamDisabledContainer: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  streamDisabledText: {
    color: "#888",
    textAlign: "center",
    fontSize: 14,
    lineHeight: 20,
  },
  instructionText: {
    color: "#666",
    textAlign: "center",
    fontSize: 14,
  },
  recordSpeedBubble: {
    paddingHorizontal: 8,
    paddingVertical: 7,
    borderRadius: 100,
    borderWidth: 1,
    borderColor: "#eee",
    backgroundColor: "#fafafa",
  },
  recordSpeedBubbleText: {
    fontSize: 16,
    fontWeight: "500",
    opacity: 0.5,
    color: "black",
  },
  errorContainer: {
    flexDirection: "row",
    alignItems: "center",
    marginHorizontal: 16,
    alignSelf: "center",
    width: "100%",
    maxWidth: 600,
    marginBottom: 10,
    padding: 12,
    backgroundColor: "#ff4757",
    borderRadius: 8,
  },
  errorContent: {
    flex: 1,
  },
  errorText: {
    color: "#fff",
    textAlign: "center",
  },
  grantPermissionButton: {
    marginTop: 8,
    backgroundColor: "rgba(255,255,255,0.25)",
    borderRadius: 6,
    paddingVertical: 8,
    paddingHorizontal: 16,
    alignSelf: "center",
  },
  grantPermissionText: {
    color: "#fff",
    fontWeight: "600",
    fontSize: 14,
  },
  segmentNavText: {
    color: "#292c50",
    fontWeight: "700",
    fontSize: 14,
    fontVariant: ["tabular-nums"],
  },
  segmentTotal: {
    color: "#626b87",
    fontWeight: "500",
  },
  cefrBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  cefrBadgeText: {
    color: "#fff",
    fontSize: 11,
    fontWeight: "700",
  },
  noVocabFoundTooltipText: {
    color: "#fff",
    textAlign: "center",
  },
  recordButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    alignSelf: "center",
    marginTop: 16,
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: "white",
    borderWidth: 1,
    borderColor: "#3d3a52",
    borderRadius: 24,
    gap: 8,
  },
  rightArrowContainer: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "flex-end",
    gap: 16,
  },
  recordButtonText: {
    color: "black",
    fontSize: 16,
    fontWeight: "600",
  },
  processingContainer: {
    alignItems: "center",
    marginTop: 12,
    gap: 12,
    minHeight: 88,
    borderRadius: 14,
    backgroundColor: "#f3f5fe",
    justifyContent: "center",
  },
  processingText: {
    color: "#666",
    fontSize: 14,
  },
  actionButton: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 24,
    gap: 8,
  },
  recordButtonContainer: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: "#dce1f4",
  },
  sentenceNavContainer: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    height: 40,
    marginTop: 16,
  },
  prevSentenceButton: {
    flexDirection: "row",
    backgroundColor: "white",
    borderWidth: 2,
    borderColor: "black",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 20,
    paddingVertical: 4,
    borderRadius: 24,
    gap: 8,
    alignSelf: "center",
  },
  nextSentenceButton: {
    flexDirection: "row",
    backgroundColor: "#4ade80",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 20,
    paddingVertical: 4,
    borderWidth: 2,
    borderColor: "#4ade80",
    borderRadius: 24,
    gap: 8,
    alignSelf: "center",
  },
  navButtonDisabled: {
    opacity: 0.5,
    borderColor: "#ccc",
  },
  navButtonTextDisabled: {
    color: "#ccc",
  },
  sentenceIndicator: {
    color: "#666",
    fontSize: 14,
    fontWeight: "600",
  },
  nextSentenceCountdownRefContainer: {
    alignItems: "center",
    justifyContent: "center",
    marginTop: 16,
  },
  nextSentenceCountdownRefText: {
    fontSize: 24,
    fontWeight: "600",
  },
  // Input Area styles
  textInput: {
    flex: 1,
    backgroundColor: "#fff",
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 10,
    fontSize: 16,
    color: "#222",
    borderWidth: 1,
    borderColor: "#ddd",
    maxHeight: 100,
  },
  previousResultsButton: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-start",
    marginTop: 4,
  },
  previousResultsText: {
    color: "#4a69bd",
    fontSize: 14,
    fontWeight: "500",
  },
  translationOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.4)",
    justifyContent: "center",
    alignItems: "center",
  },
  translationModal: {
    backgroundColor: "#fff",
    borderRadius: 14,
    padding: 20,
    width: 280,
    alignItems: "center",
  },
  translationTitle: {
    fontSize: 16,
    fontWeight: "600",
    color: "#000",
    marginBottom: 12,
  },
  translationText: {
    fontSize: 15,
    color: "#333",
    textAlign: "center",
    lineHeight: 22,
  },
  streamBanner: {
    flexDirection: "row",
    alignItems: "flex-start",
    backgroundColor: "#FEF3C7",
    borderRadius: 14,
    padding: 14,
    marginHorizontal: 16,
    marginBottom: 8,
    gap: 10,
  },
  streamBannerWeb: {
    marginTop: 16,
    maxWidth: 830,
    alignSelf: "center",
  },
  streamBannerText: {
    flex: 1,
    fontSize: 14,
    color: "#7a5d00",
    lineHeight: 20,
  },
  streamBannerLink: {
    fontWeight: "700",
    textDecorationLine: "underline",
    color: "#7a5d00",
  },
  streamBannerClose: {
    paddingTop: 2,
  },
});

export default ShadowTab;
