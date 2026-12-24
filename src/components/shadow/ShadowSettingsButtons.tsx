import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import Feather from "@expo/vector-icons/Feather";
import Foundation from "@expo/vector-icons/Foundation";
import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";

import ModeSwitcher from "./ModeSwitcher";
import SpeedDial from "./SpeedDial";

type Mode = "shadow" | "stream" | "voice";
type ModeOption = Mode | "help";

const MODE_OPTIONS: { key: ModeOption; label: string }[] = [
  { key: "shadow", label: "Shadow" },
  { key: "stream", label: "Stream" },
  { key: "voice", label: "Voice" },
  { key: "help", label: "Help" },
];

const SPEED_OPTIONS = [0.25, 0.35, 0.45, 0.6, 0.75, 1];

interface ShadowSettingsButtonsProps {
  mode: Mode;
  onModeChange: (mode: Mode) => void;
  onHelpSelect: () => void;
  speed: number;
  onSpeedChange: (speed: number) => void;
  onSettingsPress: () => void;
  showPreviousResults?: boolean;
  onPreviousResultsPress?: () => void;
  previousResultsDisabled?: boolean;
  openAbove?: boolean;
}

const ShadowSettingsButtons: React.FC<ShadowSettingsButtonsProps> = ({
  mode,
  onModeChange,
  onHelpSelect,
  speed,
  onSpeedChange,
  onSettingsPress,
  showPreviousResults = false,
  onPreviousResultsPress,
  previousResultsDisabled = false,
  openAbove = false,
}) => {
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const modeMenuRef = useRef<View>(null);
  const [speedMenuOpen, setSpeedMenuOpen] = useState(false);
  const isWeb = Platform.OS === "web";
  useEffect(() => {
    if (!isWeb || !modeMenuOpen) return;
    const menu = modeMenuRef.current;
    if (!(menu instanceof HTMLElement)) return;
    const closeOutside = (event: Event) => {
      if (!menu.contains(event.target as Node)) setModeMenuOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setModeMenuOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [isWeb, modeMenuOpen]);

  const visibleModeOptions = useMemo(
    () =>
      isWeb
        ? MODE_OPTIONS.filter((option) => option.key !== "voice")
        : MODE_OPTIONS,
    [isWeb],
  );
  const displayMode = isWeb && mode === "voice" ? "shadow" : mode;

  const formatSpeed = (s: number) =>
    s === 0 ? "Off" : `${String(s).replace(/^0/, "")}x`;

  const renderModeIcon = (key: ModeOption, color: string, size = 18) => {
    if (key === "shadow") {
      return (
        <MaterialIcons name="record-voice-over" size={size} color={color} />
      );
    }
    if (key === "help") {
      return <Feather name="help-circle" size={size} color={color} />;
    }
    if (key === "voice") {
      return <Feather name="mic" size={size} color={color} />;
    }
    return (
      <MaterialCommunityIcons name="play-speed" size={size} color={color} />
    );
  };

  const handleModeSelect = (key: ModeOption) => {
    setModeMenuOpen(false);
    if (key === "help") {
      onHelpSelect();
      return;
    }
    onModeChange(key);
  };

  const handleSpeedSelect = (nextSpeed: number) => {
    setSpeedMenuOpen(false);
    onSpeedChange(nextSpeed);
  };

  return (
    <View style={styles.container}>
      {showPreviousResults && (
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Previous results"
          style={isWeb ? styles.webIconButton : styles.previousResultsButton}
          onPress={onPreviousResultsPress}
          disabled={previousResultsDisabled}
        >
          <Foundation name="clipboard-notes" size={32} color="#4a69bd" />
        </TouchableOpacity>
      )}
      {isWeb ? (
        <>
          <View ref={modeMenuRef} style={styles.webMenuHost}>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Practice mode"
              aria-expanded={modeMenuOpen}
              style={[styles.webIconButton, styles.webBubble]}
              onPress={() => {
                setModeMenuOpen((open) => !open);
                setSpeedMenuOpen(false);
              }}
            >
              {renderModeIcon(displayMode, "#647089")}
            </TouchableOpacity>
            {modeMenuOpen && (
              <View
                style={[styles.webPopover, openAbove && styles.webPopoverAbove]}
              >
                {visibleModeOptions.map((option) => {
                  const isSelected = option.key === displayMode;
                  return (
                    <TouchableOpacity
                      key={option.key}
                      accessibilityRole="button"
                      style={[
                        styles.webOption,
                        isSelected && styles.webOptionSelected,
                      ]}
                      onPress={() => handleModeSelect(option.key)}
                    >
                      {renderModeIcon(
                        option.key,
                        isSelected ? "#ffffff" : "#3d3a52",
                        16,
                      )}
                      <Text
                        style={[
                          styles.webOptionText,
                          isSelected && styles.webOptionTextSelected,
                        ]}
                      >
                        {option.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}
          </View>
          {/* <View style={styles.webMenuHost}>
            <TouchableOpacity
              style={[styles.webBubble, styles.webSpeedBubble]}
              onPress={() => {
                setSpeedMenuOpen((open) => !open);
                setModeMenuOpen(false);
              }}
            >
              <Text style={styles.webSpeedText}>{formatSpeed(speed)}</Text>
            </TouchableOpacity>
            {speedMenuOpen && (
              <View style={[styles.webPopover, styles.webSpeedPopover]}>
                {SPEED_OPTIONS.map((option) => {
                  const isSelected = option === speed;
                  return (
                    <TouchableOpacity
                      key={option}
                      style={[
                        styles.webOption,
                        isSelected && styles.webOptionSelected,
                      ]}
                      onPress={() => handleSpeedSelect(option)}
                    >
                      <Text
                        style={[
                          styles.webOptionText,
                          isSelected && styles.webOptionTextSelected,
                        ]}
                      >
                        {formatSpeed(option)}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}
          </View> */}
        </>
      ) : (
        <>
          <ModeSwitcher
            mode={mode}
            onModeChange={onModeChange}
            onHelpSelect={onHelpSelect}
          />
          {/* <SpeedDial speed={speed} onSpeedChange={onSpeedChange} /> */}
        </>
      )}
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel="Settings"
        style={isWeb && styles.webIconButton}
        onPress={onSettingsPress}
      >
        <Feather name="settings" size={30} color="#222222" />
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
  },
  previousResultsButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 2,
    paddingVertical: 12,
    borderRadius: 24,
  },
  webMenuHost: {
    position: "relative",
  },
  webIconButton: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
  },
  webBubble: {
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "#e5e7eb",
    backgroundColor: "#fafafa",
  },
  webSpeedBubble: {
    width: 44,
  },
  webSpeedText: {
    color: "#3d3a52",
    fontSize: 13,
    fontWeight: "600",
    opacity: 0.75,
  },
  webPopover: {
    position: "absolute",
    top: 42,
    right: 0,
    minWidth: 132,
    zIndex: 300,
    backgroundColor: "#ffffff",
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "rgba(74, 105, 189, 0.18)",
    padding: 4,
    shadowColor: "#0f172a",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.12,
    shadowRadius: 16,
  },
  webPopoverAbove: {
    top: "auto",
    right: "auto",
    bottom: 42,
    left: 0,
  },
  webSpeedPopover: {
    minWidth: 84,
  },
  webOption: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 6,
  },
  webOptionSelected: {
    backgroundColor: "#4a69bd",
  },
  webOptionText: {
    color: "#3d3a52",
    fontSize: 13,
    fontWeight: "600",
  },
  webOptionTextSelected: {
    color: "#ffffff",
  },
});

export default ShadowSettingsButtons;
