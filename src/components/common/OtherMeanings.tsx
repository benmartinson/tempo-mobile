import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { capitalize } from "../../helpers/helpers";

export function OtherMeanings({ meanings }: { meanings: readonly string[] }) {
  if (!meanings.length) return null;

  return (
    <View style={styles.container}>
      <Text accessibilityRole="header" style={styles.label}>
        Other meanings
      </Text>
      {[...meanings]
        .sort((a, b) => a.length - b.length)
        .map((meaning, index) => (
          <Text key={index} style={styles.meaning}>
            {capitalize(meaning)}
          </Text>
        ))}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 4, alignItems: "center", maxWidth: "100%" },
  label: { fontSize: 13, color: "#626b87", fontWeight: "500" },
  meaning: { fontSize: 15, color: "#555", textAlign: "center" },
});
