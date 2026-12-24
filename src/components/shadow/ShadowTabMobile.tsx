import React from "react";
import { View } from "react-native";
import { useVideoPractice } from "../common/WordExamples";
import { PracticeSurface } from "./PracticeSurface";
import { ShadowTabLayoutProps } from "./ShadowTabLayoutTypes";

const ShadowTabMobile: React.FC<ShadowTabLayoutProps> = ({
  showingResult,
  styles,
  errorBanner,
  sentenceNav,
  mobileControls,
  countdownTimer,
  statusContent,
  streamBanner,
  contentTabs,
  overlays,
}) => {
  const practice = useVideoPractice();
  return (
    <>
      <View style={styles.container}>
        <PracticeSurface showingResult={showingResult}>
          {errorBanner}
          {sentenceNav}
          {countdownTimer}
          {statusContent}
          {streamBanner}
          {contentTabs}
        </PracticeSurface>
        {!practice?.wordTranslation && mobileControls}
      </View>
      {overlays}
    </>
  );
};

export default ShadowTabMobile;
