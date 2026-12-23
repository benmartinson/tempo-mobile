import {
  ActivityIndicator,
  Text,
  View,
  TouchableOpacity,
  StyleSheet,
} from "react-native";
import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import FontAwesome from "@expo/vector-icons/FontAwesome";

interface RecordingControlsProps {
  isRecording: boolean;
  onTrash: () => void;
  onMic: () => void;
  onToggleSaved?: () => void;
  saved?: boolean;
  saving?: boolean;
  showSavedMessage?: boolean;
  disabled?: boolean;
  showContainer?: boolean;
  hideTrash?: boolean;
  compact?: boolean;
  practice?: boolean;
}

const RecordingControls: React.FC<RecordingControlsProps> = ({
  isRecording,
  onTrash,
  onMic,
  onToggleSaved,
  saved = false,
  saving = false,
  showSavedMessage = false,
  disabled = false,
  showContainer = true,
  hideTrash = false,
  compact = false,
  practice = false,
}) => {
  const iconSize = compact ? 16 : 22;

  return (
    <View
      style={[
        showContainer ? styles.inputArea : styles.buttonsOnly,
        (compact || practice) && styles.buttonsCompact,
      ]}
    >
      {!hideTrash && (
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Discard recording"
          style={[
            styles.trashButton,
            compact && styles.controlButtonCompact,
            { backgroundColor: isRecording ? "white" : "#f0f0f0" },
            practice && styles.practiceSideButton,
            practice && isRecording && styles.activeTrash,
          ]}
          onPress={onTrash}
          disabled={!isRecording || disabled}
        >
          <FontAwesome
            name="trash-o"
            size={practice ? 17 : iconSize}
            color={
              practice
                ? isRecording
                  ? "#ca354f"
                  : "#939ab1"
                : isRecording
                  ? "red"
                  : "#aaa"
            }
          />
        </TouchableOpacity>
      )}
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel={
          isRecording ? "Submit recording" : "Start recording"
        }
        style={[
          styles.micButton,
          compact && styles.controlButtonCompact,
          disabled && styles.micButtonDisabled,
          isRecording && styles.sendButton,
          practice && styles.practiceMic,
          practice && isRecording && styles.practiceSend,
          practice && disabled && styles.practiceDisabled,
        ]}
        onPress={onMic}
        disabled={disabled}
        hitSlop={practice ? 4 : { top: 20, bottom: 16, left: 16, right: 30 }}
      >
        <MaterialIcons
          name={isRecording ? "send" : "mic"}
          size={practice ? 24 : iconSize}
          color={
            practice ? "#fff" : disabled ? "#ccc" : isRecording ? "#fff" : "red"
          }
        />
      </TouchableOpacity>
      {onToggleSaved && (
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={
            saved
              ? saving
                ? "Removing saved segment"
                : "Remove from saved segments"
              : saving
                ? "Saving segment"
                : "Save segment"
          }
          accessibilityState={{
            busy: saving,
            disabled: saving,
            selected: saved,
          }}
          style={[
            styles.practiceSideButton,
            showSavedMessage && styles.saveConfirmation,
          ]}
          disabled={saving}
          onPress={onToggleSaved}
        >
          {saving ? (
            <ActivityIndicator size="small" color="#5559b9" />
          ) : (
            <MaterialIcons
              name="check"
              size={21}
              color={saved ? "#187866" : "#5559b9"}
            />
          )}
          {showSavedMessage && (
            <Text style={styles.saveConfirmationText} numberOfLines={1}>
              Saved!
            </Text>
          )}
        </TouchableOpacity>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  inputArea: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 40,
    borderTopWidth: 1,
    borderTopColor: "#eee",
    backgroundColor: "#fafafa",
    gap: 24,
  },
  trashButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "#f0f0f0",
  },
  micButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "#fff",
    borderWidth: 1,
    borderColor: "#ddd",
  },
  sendButton: {
    backgroundColor: "#4a69bd",
    borderColor: "#4a69bd",
  },
  micButtonDisabled: {
    borderColor: "#eee",
    backgroundColor: "#f8f8f8",
  },
  buttonsOnly: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 24,
  },
  buttonsCompact: {
    gap: 10,
  },
  practiceSideButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 0,
    backgroundColor: "#f3f4fa",
  },
  saveConfirmation: {
    // Extend to the right without moving the microphone or checkmark.
    flexDirection: "row",
    justifyContent: "flex-start",
    paddingLeft: 6.5,
    width: 76,
    marginRight: -42,
    gap: 2,
  },
  saveConfirmationText: {
    color: "#187866",
    fontSize: 12,
    fontWeight: "700",
  },
  activeTrash: {
    backgroundColor: "#ffedf0",
  },
  practiceMic: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 0,
    backgroundColor: "#5559b9",
    boxShadow: "0 0 0 4px #ededff, 0 4px 10px rgba(66, 65, 154, 0.23)",
  },
  practiceSend: {
    backgroundColor: "#187866",
    boxShadow: "0 0 0 4px #def5ed",
  },
  practiceDisabled: {
    backgroundColor: "#aab0c9",
    boxShadow: "none",
  },
  controlButtonCompact: {
    width: 30,
    height: 30,
    borderRadius: 15,
  },
});

export default RecordingControls;
