import { ReactNode } from "react";

export interface ShadowTabLayoutProps {
  showingResult: boolean;
  styles: Record<string, any>;
  errorBanner: ReactNode;
  mobileControls: ReactNode;
  countdownTimer: ReactNode;
  statusContent: ReactNode;
  streamBanner: ReactNode;
  contentTabs: ReactNode;
  sentenceNav: ReactNode;
  settingsButtons: ReactNode;
  overlays: ReactNode;
}
