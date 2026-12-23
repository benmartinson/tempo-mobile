import React from "react";
import { ImageBackground, ScrollView, StyleSheet, View } from "react-native";
import { useVideoPractice } from "../common/WordExamples";

const PANEL_WIDTH = 1024;

export function PracticeSurface({ children }: { children: React.ReactNode }) {
  const { width = 0, wordTranslation } = useVideoPractice() ?? {};
  return (
    <ImageBackground
      source={require("../../../assets/misty-mountains.jpg")}
      resizeMode="cover"
      style={styles.surface}
      imageStyle={[
        styles.wallpaper,
        width > PANEL_WIDTH && styles.wideWallpaper,
      ]}
    >
      <ScrollView contentContainerStyle={styles.layout}>
        {/* Preserve revealed words and hint settings while examples are open. */}
        <View style={[styles.panel, wordTranslation && styles.hidden]}>
          {children}
        </View>
        {wordTranslation && (
          <View style={[styles.panel, styles.translationPanel]}>
            {wordTranslation}
          </View>
        )}
      </ScrollView>
    </ImageBackground>
  );
}

const styles = StyleSheet.create({
  surface: {
    flex: 1,
    overflow: "hidden",
    backgroundColor: "#dcead9",
  },
  wallpaper: {
    width: "100%",
    height: "100%",
  },
  // Keep the ridgeline in view when the player leaves a shallow strip below it.
  wideWallpaper: {
    height: "148%",
  },
  layout: {
    flexGrow: 1,
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  hidden: { display: "none" },
  translationPanel: { width: "auto", maxWidth: "90%" },
  panel: {
    width: "100%",
    maxWidth: PANEL_WIDTH,
    padding: 12,
    backgroundColor: "white",
    borderColor: "#dce1f4",
    borderWidth: 1,
    borderRadius: 22,
    boxShadow: "0 5px 18px rgba(41, 49, 110, 0.08)",
  },
});
