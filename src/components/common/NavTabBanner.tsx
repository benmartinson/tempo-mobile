import React, { useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TouchableWithoutFeedback,
  Dimensions,
  Platform,
  useWindowDimensions,
} from "react-native";
import { RootState } from "../../types";
import { VIDEO_NAV_HEIGHT } from "../../constants";
import { useDispatch, useSelector } from "react-redux";
import {
  setCurrentMode,
  setSelectedChannelId,
} from "../../store/actions/dataActions";
import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useSupabaseWithClerk } from "../../../utils/supabase";
import { useAuth } from "@clerk/clerk-expo";
import { useNavigation } from "@react-navigation/native";
import { saveLastSentenceWatched, persistCurrentMode } from "../../requests";
import VideoInsights from "./VideoInsights";
import ProfileModal from "../ProfileModal";
import { isWebScreenWidth } from "../../helpers/helpers";
import { useVideoPractice } from "./WordExamples";
import { VideoChatModal, VideoChatIcon } from "./VideoChatModal";

// Keep the title centered even when Previous results is hidden.
const WEB_SETTINGS_SPACE = 4 * (36 + 12);

// Keep the bar in the tab order and use its full height as the hover target.
const videoNavigationCss = `
  @media (hover: hover) and (pointer: fine) {
    @supports selector(:has(:focus-visible)) {
      #video-navigation {
        position: absolute;
        inset: 0 0 auto;
        margin-top: 0;
        z-index: 20;
        opacity: 0;
      }
      #video-navigation:hover,
      #video-navigation:has(:focus-visible, [aria-expanded="true"]) {
        opacity: 1;
      }
    }
  }
  @media (prefers-reduced-motion: no-preference) {
    #video-navigation { transition: opacity 140ms ease; }
  }
`;

const NavTabBanner: React.FC = () => {
  const { width: windowWidth } = useWindowDimensions();
  const practice = useVideoPractice();
  const width = practice?.width ?? windowWidth;
  const dispatch = useDispatch();
  const supabase = useSupabaseWithClerk();
  const { userId, isSignedIn } = useAuth();
  const navigation = useNavigation<any>();
  const currentVideo = useSelector((state: RootState) => state.currentVideo);
  const allVideos = useSelector((state: RootState) => state.allVideos);
  const video = allVideos.find((v) => v.video_id === currentVideo?.videoId);
  const [insightsOpen, setInsightsOpen] = useState(false);
  const [profileVisible, setProfileVisible] = useState(false);
  const [chatVisible, setChatVisible] = useState(false);
  const insightsDropdownWidth = Math.min(Math.max(width - 32, 0), 800);
  const insightsDropdownLeft = (width - insightsDropdownWidth) / 2;

  if (!currentVideo) {
    return null;
  }

  const isWebScreen = isWebScreenWidth(windowWidth);
  const isWeb = Platform.OS === "web";

  const navigateToMainApp = (
    params: { channelId?: string; compose?: boolean } = {},
  ) => {
    navigation.navigate({
      name: "MainApp",
      params,
      merge: false,
    });
  };

  const saveCurrentVideoPosition = () => {
    if (supabase && currentVideo?.videoViewId) {
      saveLastSentenceWatched({
        supabase,
        videoViewId: currentVideo.videoViewId,
        currentSentence: currentVideo.currentSentence,
      });
    }
  };

  const switchToComposeMode = () => {
    saveCurrentVideoPosition();
    dispatch(setCurrentMode("compose"));
    persistCurrentMode({ supabase, userId, currentMode: "compose" });
  };

  const leaveVideo = async (params: { channelId?: string } = {}) => {
    switchToComposeMode();
    if (isWeb) {
      navigateToMainApp(params);
      return;
    }

    if (params.channelId) {
      dispatch(setSelectedChannelId(params.channelId));
    }
  };

  const handleBackPress = () => {
    switchToComposeMode();
    if (isWeb) {
      navigateToMainApp({ compose: true });
    }
  };

  const handleSeeAllVideos = async () => {
    setInsightsOpen(false);
    if (!isWeb && video?.channel_id) {
      dispatch(setSelectedChannelId(video.channel_id));
    }
    await leaveVideo(video?.channel_id ? { channelId: video.channel_id } : {});
  };

  return (
    <>
      {isWeb && <style>{videoNavigationCss}</style>}
      <View
        nativeID="video-navigation"
        style={[styles.container, isWebScreen && styles.webContainer]}
      >
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Back"
          style={styles.backButton}
          onPress={handleBackPress}
        >
          <MaterialIcons name="arrow-back" size={22} color="#666" />
        </TouchableOpacity>

        <View
          style={[
            styles.centerArea,
            isWebScreen && styles.webCenterArea,
            isWebScreen && width === windowWidth && styles.fullWidthCenterArea,
          ]}
        >
          <TouchableOpacity
            accessibilityRole="button"
            aria-expanded={insightsOpen}
            style={styles.tabSelector}
            onPress={() => setInsightsOpen(!insightsOpen)}
            activeOpacity={0.7}
          >
            <Text style={styles.selectedTabText} numberOfLines={1}>
              {video?.title ?? ""}
            </Text>
            <MaterialIcons
              name={insightsOpen ? "expand-less" : "expand-more"}
              size={20}
              color="#888"
            />
          </TouchableOpacity>
        </View>

        <View style={[styles.actions, isWebScreen && styles.webSettings]}>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Chat about this video with ChatGPT"
            style={styles.chatButton}
            onPress={() => {
              setInsightsOpen(false);
              practice?.primaryPlayer.current?.pause();
              practice?.examplePlayer.current?.pause();
              setChatVisible(true);
            }}
          >
            <VideoChatIcon />
          </TouchableOpacity>
          {isWebScreen && <View nativeID="video-nav-settings" />}
        </View>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={isSignedIn ? "Profile" : "Sign in"}
          style={styles.profileButton}
          onPress={() => {
            if (isSignedIn) {
              setProfileVisible(true);
            } else {
              navigation.navigate("SignIn");
            }
          }}
        >
          <Ionicons name="person" size={16} color="#5a5680" />
        </TouchableOpacity>

        <ProfileModal
          visible={profileVisible}
          onClose={() => setProfileVisible(false)}
        />
      </View>
      {chatVisible && (
        <VideoChatModal
          key={`${currentVideo.recordId}:${currentVideo.videoViewId}:${userId}`}
          video={currentVideo}
          videoTitle={video?.title}
          supabase={supabase}
          userId={userId}
          onClose={() => setChatVisible(false)}
        />
      )}
      {insightsOpen && (
        <>
          <TouchableWithoutFeedback onPress={() => setInsightsOpen(false)}>
            <View style={styles.insightsOverlay} />
          </TouchableWithoutFeedback>
          <View
            style={[
              styles.insightsDropdown,
              {
                top: isWeb ? 64 : 90,
                width: insightsDropdownWidth,
                left: insightsDropdownLeft,
              },
            ]}
          >
            <VideoInsights onSeeAllVideos={handleSeeAllVideos} />
          </View>
        </>
      )}
    </>
  );
};

const styles = StyleSheet.create({
  container: {
    marginTop: 40,
    paddingHorizontal: 12,
    paddingVertical: 8,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "white",
  },
  webContainer: {
    marginTop: 0,
    minHeight: VIDEO_NAV_HEIGHT,
    paddingHorizontal: 32,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: "rgba(74, 105, 189, 0.18)",
    shadowColor: "#0f172a",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.04,
    shadowRadius: 12,
    zIndex: 20,
  },
  backButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "#f2f2f2",
    justifyContent: "center",
    alignItems: "center",
  },
  centerArea: {
    flex: 1,
    minWidth: 0,
    alignItems: "center",
    marginTop: Dimensions.get("window").height > 850 ? 12 : 0,
  },
  webCenterArea: {
    marginTop: 0,
  },
  fullWidthCenterArea: {
    marginLeft: WEB_SETTINGS_SPACE,
  },
  actions: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 12,
    paddingRight: 12,
    zIndex: 1,
  },
  webSettings: {
    width: WEB_SETTINGS_SPACE,
  },
  chatButton: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
  },
  tabSelector: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: "#f5f4f8",
    gap: 4,
    maxWidth: "80%",
  },
  selectedTabText: {
    fontSize: 13,
    fontWeight: "600",
    color: "#3d3a52",
    flexShrink: 1,
  },
  profileButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "#d0d8f0",
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 2,
    borderColor: "#5a5680",
  },
  insightsOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 99,
  },
  insightsDropdown: {
    position: "absolute",
    zIndex: 100,
    backgroundColor: "white",
    borderRadius: 12,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
    elevation: 8,
    borderWidth: 1,
    borderColor: "#f0f0f0",
  },
});

export default NavTabBanner;
