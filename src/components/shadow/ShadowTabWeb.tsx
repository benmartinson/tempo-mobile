import React, { useLayoutEffect, useState } from "react";
import { View } from "react-native";
import { createPortal } from "react-dom";
import { PracticeSurface } from "./PracticeSurface";
import { ShadowTabLayoutProps } from "./ShadowTabLayoutTypes";

const ShadowTabWeb: React.FC<ShadowTabLayoutProps> = ({
  showingResult,
  styles,
  errorBanner,
  countdownTimer,
  statusContent,
  sentenceNav,
  streamBanner,
  contentTabs,
  settingsButtons,
  overlays,
}) => {
  const [settingsHost, setSettingsHost] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    setSettingsHost(document.getElementById("video-nav-settings"));
  }, []);

  return (
    <>
      <PracticeSurface showingResult={showingResult}>
        {errorBanner}
        {streamBanner}
        {countdownTimer}
        {statusContent ? (
          <View style={styles.webResults}>
            {sentenceNav}
            {statusContent}
          </View>
        ) : (
          contentTabs
        )}
      </PracticeSurface>
      {settingsHost && createPortal(settingsButtons, settingsHost)}
      {overlays}
    </>
  );
};

export default ShadowTabWeb;
