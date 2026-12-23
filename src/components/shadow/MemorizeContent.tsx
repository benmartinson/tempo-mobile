import React, {
  ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { StyleSheet, View, Text, useWindowDimensions } from "react-native";
import { useSelector, useDispatch } from "react-redux";
import { useAuth } from "@clerk/clerk-expo";
import { RootState, Sentence, SegmentWord, VocabCacheEntry } from "../../types";
import FullSegmentTranscriptBubble from "../common/FullSegmentTranscriptBubble";
import { useVideoPractice } from "../common/WordExamples";
import DifficultySlider from "../common/DifficultySlider";
import { setMemorizeDifficulty } from "../../store/actions/dataActions";
import { persistMemorizeDifficulty } from "../../requests";
import { useSupabaseWithClerk } from "../../../utils/supabase";
import {
  computeBaseMaskedIndices,
  getAutoHintDifficulty,
} from "../../helpers/helpers";

interface MemorizeContentProps {
  time: number;
  playKey?: number;
  playerSpeed?: number;
  currentSentence: Sentence;
  playerIsPlaying: boolean;
  isRecording?: boolean;
  localDifficulty: number;
  onLocalDifficultyChange: (d: number) => void;
  playWordSnippet?: (word: SegmentWord, isSlow?: boolean) => void;
  vocabCache?: VocabCacheEntry[];
  onVocabCacheUpdate?: (entry: VocabCacheEntry) => void;
  segmentNav: ReactNode;
  recordingControls: ReactNode;
  recordingStatus: ReactNode;
  liveTranscript?: string;
}

const MemorizeContent: React.FC<MemorizeContentProps> = ({
  time,
  playKey,
  playerSpeed,
  currentSentence,
  playerIsPlaying,
  isRecording = false,
  localDifficulty,
  onLocalDifficultyChange,
  playWordSnippet,
  vocabCache,
  onVocabCacheUpdate,
  segmentNav,
  recordingControls,
  recordingStatus,
  liveTranscript,
}) => {
  const { width: windowWidth } = useWindowDimensions();
  const width = useVideoPractice()?.width ?? windowWidth;
  const narrow = width < 740;
  const stackControls = width < 520;
  const separateControls = width < 450;
  const inlineStatus = width >= 1050;
  const dispatch = useDispatch();
  const supabase = useSupabaseWithClerk();
  const { userId } = useAuth();
  const userSettings = useSelector((state: RootState) => state.userSettings);
  const savedDifficulty = useSelector(
    (state: RootState) => state.memorizeDifficulty,
  );
  const [manualOverride, setManualOverride] = useState<number | null>(null);

  const baseDifficulty = userSettings.autoSelectDifficulty
    ? getAutoHintDifficulty(
        currentSentence.text?.length ?? 0,
        userSettings.autoSelectDifficultyLevel,
      )
    : userSettings.saveMemorizeDifficulty
      ? savedDifficulty
      : localDifficulty;

  const difficulty = manualOverride ?? baseDifficulty;

  const setDifficulty = useCallback(
    (d: number) => {
      if (userSettings.autoSelectDifficulty) {
        setManualOverride(d);
      } else if (userSettings.saveMemorizeDifficulty) {
        dispatch(setMemorizeDifficulty(d));
        persistMemorizeDifficulty({
          supabase,
          userId: userId ?? null,
          memorizeDifficulty: d,
        });
      } else {
        onLocalDifficultyChange(d);
      }
    },
    [
      dispatch,
      supabase,
      userId,
      userSettings.saveMemorizeDifficulty,
      userSettings.autoSelectDifficulty,
      onLocalDifficultyChange,
    ],
  );
  const [revealedWords, setRevealedWords] = useState<Set<number>>(new Set());
  const [hintLevels, setHintLevels] = useState<Record<number, number>>({});
  const resetRevealedWords = useCallback(() => {
    setRevealedWords(new Set());
    setHintLevels({});
  }, []);

  // Compute which words would be masked (ignoring reveals) — stable per difficulty/segment
  const baseMaskedIndices = useMemo(
    () => computeBaseMaskedIndices(currentSentence.words, difficulty),
    [currentSentence.words, difficulty],
  );

  // Subtract revealed words — doesn't shift which other words are masked
  const maskedIndices = useMemo(() => {
    if (revealedWords.size === 0) return baseMaskedIndices;
    const masked = new Set(baseMaskedIndices);
    revealedWords.forEach((i) => masked.delete(i));
    return masked;
  }, [baseMaskedIndices, revealedWords]);

  // How many characters to reveal per hint level
  const revealCounts = useMemo(() => {
    const counts: Record<number, number> = {};
    for (const [indexStr, level] of Object.entries(hintLevels)) {
      const index = Number(indexStr);
      if (level === 1) counts[index] = 1;
    }
    return counts;
  }, [hintLevels, currentSentence.index, difficulty]);

  // Reset revealed words and manual override on segment change or recording toggle
  useEffect(() => {
    setRevealedWords(new Set());
    setHintLevels({});
    setManualOverride(null);
  }, [currentSentence.index]);

  useEffect(() => {
    setRevealedWords(new Set());
    setHintLevels({});
  }, [isRecording]);

  const difficultySlider = (
    <DifficultySlider
      difficulty={difficulty}
      onDifficultyChange={(d) => {
        setDifficulty(d);
        resetRevealedWords();
      }}
      variant="compact"
    />
  );

  const transcriptBubble = (
    <FullSegmentTranscriptBubble
      practice
      words={currentSentence.words || []}
      blurredIndices={maskedIndices}
      time={time}
      playKey={playKey}
      playerSpeed={playerSpeed}
      playerIsPlaying={playerIsPlaying}
      showFullText
      disableGuessModal={isRecording}
      playWordSnippet={playWordSnippet}
      revealCounts={revealCounts}
      vocabCache={vocabCache}
      onVocabCacheUpdate={onVocabCacheUpdate}
      onWordPress={(index) => {
        if (isRecording) {
          // During recording: progressive hint reveal
          const currentLevel = hintLevels[index] ?? 0;
          const wordText = currentSentence.words?.[index]?.word?.trim() ?? "";
          const skipHint = /^\d/.test(wordText) || wordText.length <= 1;
          if (currentLevel === 0 && !skipHint) {
            setHintLevels((prev) => ({ ...prev, [index]: 1 }));
          } else {
            setRevealedWords((prev) => {
              const next = new Set(prev);
              next.add(index);
              return next;
            });
          }
        } else {
          setRevealedWords((prev) => {
            const next = new Set(prev);
            next.add(index);
            return next;
          });
        }
      }}
    />
  );
  return (
    <View style={styles.container}>
      <View style={[styles.header, narrow && styles.narrowHeader]}>
        <View style={separateControls ? styles.fullRow : styles.side}>
          <View style={styles.segmentNav}>{segmentNav}</View>
        </View>
        {(!narrow || stackControls) && (
          <View
            style={
              separateControls
                ? styles.fullRow
                : stackControls
                  ? styles.rightControls
                  : styles.centerControls
            }
          >
            {recordingControls}
          </View>
        )}
        <View style={stackControls ? styles.fullRow : styles.side}>
          <View style={stackControls ? styles.wideHints : styles.hints}>
            {difficultySlider}
          </View>
        </View>
        {narrow && !stackControls && (
          <View style={styles.fullRow}>{recordingControls}</View>
        )}
      </View>
      {recordingStatus && (
        <View style={inlineStatus ? styles.inlineStatus : styles.statusRow}>
          {recordingStatus}
        </View>
      )}
      {transcriptBubble}
      {!!liveTranscript?.trim() && (
        <Text style={styles.liveTranscript}>{liveTranscript.trim()}</Text>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    width: "100%",
  },
  header: {
    marginBottom: 10,
    paddingHorizontal: 4,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  side: {
    flex: 1,
    minWidth: 0,
  },
  narrowHeader: {
    flexWrap: "wrap",
    justifyContent: "space-between",
  },
  fullRow: {
    width: "100%",
    alignItems: "center",
  },
  // Reserve room for "Saved!" so the controls stay put during confirmation.
  rightControls: {
    paddingRight: 42,
  },
  centerControls: {
    paddingHorizontal: 42,
  },
  inlineStatus: {
    position: "absolute",
    top: 0,
    right: "50%",
    marginRight: 80,
    height: 44,
    justifyContent: "center",
  },
  statusRow: {
    marginBottom: 8,
    alignItems: "center",
  },
  wideHints: {
    width: "100%",
  },
  segmentNav: {
    width: 248,
    maxWidth: "100%",
  },
  hints: {
    width: "100%",
    maxWidth: 276,
    marginLeft: "auto",
  },
  liveTranscript: {
    marginHorizontal: 16,
    marginTop: 12,
    color: "#1f2937",
    fontSize: 15,
    lineHeight: 21,
    textAlign: "center",
  },
});

export default MemorizeContent;
