import React from "react";
import {
  StyleSheet,
  View,
  Text,
  ActivityIndicator,
  TouchableOpacity,
} from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { removeSpecialPunctuation, addEllipsis } from "../../helpers/helpers";

export type PromptSpeechState = "idle" | "loading" | "speaking";

interface TranslationPromptProps {
  translationText: string | null;
  sentenceText?: string;
  isLoading: boolean;
  speechState: PromptSpeechState;
  /** Speak the translation again and start a fresh recording. */
  onRestart: () => void;
}

/**
 * The translated sentence the user has to say in the target language.
 * Speaking and recording are driven by ShadowTab; this only displays it.
 */
const TranslationPrompt: React.FC<TranslationPromptProps> = ({
  translationText,
  sentenceText,
  isLoading,
  speechState,
  onRestart,
}) => {
  if (isLoading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="small" color="#4a69bd" />
        <Text style={styles.loadingText}>Loading translation...</Text>
      </View>
    );
  }

  if (!translationText) {
    return (
      <Text style={styles.emptyText}>
        No translation is available for this segment.
      </Text>
    );
  }

  return (
    <View style={styles.bubble}>
      <TouchableOpacity
        style={styles.speakButton}
        onPress={onRestart}
        hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        accessibilityRole="button"
        accessibilityLabel="Play translation again and restart recording"
      >
        {speechState === "loading" ? (
          <ActivityIndicator size="small" color="#4a69bd" />
        ) : (
          <Ionicons
            name={speechState === "speaking" ? "volume-high" : "volume-medium"}
            size={22}
            color="#4a69bd"
          />
        )}
      </TouchableOpacity>
      <Text style={styles.text}>
        {addEllipsis(removeSpecialPunctuation(translationText), sentenceText)}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  bubble: {
    backgroundColor: "#f0f4ff",
    borderRadius: 16,
    borderBottomLeftRadius: 4,
    padding: 16,
    marginBottom: 12,
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
  },
  speakButton: {
    width: 24,
    height: 24,
    justifyContent: "center",
    alignItems: "center",
  },
  text: {
    flexShrink: 1,
    fontSize: 17,
    lineHeight: 24,
    color: "#222",
  },
  loadingContainer: {
    alignItems: "center",
    marginTop: 24,
    gap: 8,
  },
  loadingText: {
    fontSize: 14,
    color: "#666",
  },
  emptyText: {
    fontSize: 14,
    color: "#666",
    textAlign: "center",
    marginTop: 24,
  },
});

export default TranslationPrompt;
