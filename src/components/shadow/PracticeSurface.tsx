import React from "react";
import { ImageBackground, ScrollView, StyleSheet, View } from "react-native";
import { useVideoPractice } from "../common/WordExamples";

const WIDE_WALLPAPER_THRESHOLD = 960;

export function PracticeSurface({
  children,
  showingResult = false,
}: {
  children: React.ReactNode;
  showingResult?: boolean;
}) {
  const { width = 0, wordTranslation } = useVideoPractice() ?? {};
  return (
    <ImageBackground
      source={require("../../../assets/misty-mountains.jpg")}
      resizeMode="cover"
      style={styles.surface}
      imageStyle={[
        styles.wallpaper,
        !showingResult &&
          width > WIDE_WALLPAPER_THRESHOLD &&
          styles.wideWallpaper,
      ]}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.layout,
          showingResult && styles.centered,
        ]}
      >
        {/* Preserve revealed words and hint settings while examples are open. */}
        <View
          style={[
            styles.panel,
            showingResult && styles.resultPanel,
            wordTranslation && styles.hidden,
          ]}
        >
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
  centered: { justifyContent: "center" },
  resultPanel: { maxWidth: 640, paddingVertical: 20 },
  translationPanel: { width: "auto", maxWidth: "90%" },
  panel: {
    width: "100%",
    maxWidth: 832,
    padding: 12,
    backgroundColor: "white",
    borderColor: "#dce1f4",
    borderWidth: 1,
    borderRadius: 22,
    boxShadow: "0 5px 18px rgba(41, 49, 110, 0.08)",
  },
});
