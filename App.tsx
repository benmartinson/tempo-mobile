import * as React from "react";
import { useState, useEffect } from "react";
import {
  NavigationContainer,
  useNavigation,
  useRoute,
} from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import SignInScreen from "./src/components/SignInScreen";
import { Provider, useDispatch, useSelector } from "react-redux";
import store from "./src/store/store";
import {
  setCurrentVideo,
  setUserKnownVocab,
  setUserVideoViews,
  setAllVideos,
  setAllChannels,
  setAllTopics,
  setChannelTopics,
  setUserSettings,
  setCurrentShadowTab,
  setMemorizeDifficulty,
  setUserCredits,
  setSelectedChannelId,
  setSentenceByTime,
  addUserVideoView,
  setCurrentMode,
  setCurrentCompositionId,
  setHasSeenWelcomeModals,
} from "./src/store/actions/dataActions";
import { useSupabaseWithClerk } from "./utils/supabase";
import { supabase as rawSupabase } from "./lib/supabase";
import { AppMode, RootState } from "./src/types";
import {
  fetchVideoContext,
  fetchAllVideos,
  fetchUserKnownVocab,
  fetchUserVideoViews,
  restoreUserUIState,
  loadAndCacheTTSResponses,
  fetchUserCredits,
  persistVideoSelection,
  persistVideoUnselection,
  persistCurrentMode,
} from "./src/requests";
import { useUIStateSync } from "./src/hooks/useUIStateSync";
import { ClerkProvider, useAuth } from "@clerk/clerk-expo";
import { tokenCache as clerkTokenCache } from "@clerk/clerk-expo/token-cache";
import { ActivityIndicator, Platform, View } from "react-native";
import TopNavBar from "./src/components/TopNavBar";
import VideoList, {
  type OpenVideo,
} from "./src/components/video-list/VideoList";
import NavTabBanner from "./src/components/common/NavTabBanner";
import SelectedVideoPage from "./src/components/common/SelectedVideoPage";
import { VideoPracticeLayout } from "./src/components/common/WordExamples";
import CreditStore from "./src/components/CreditStore";
import WritingStudioPage from "./src/components/writing-studio/WritingStudioPage";
// Creator routes are intentionally hidden for this deploy. Keep the pages in
// the repo so the feature can be re-enabled without rebuilding it.
// import CreatorRequestsPage from "./src/components/CreatorRequestsPage";
// import CreatorSignUpPage from "./src/components/CreatorSignUpPage";
import Constants from "expo-constants";
const tokenCache = clerkTokenCache
  ? {
      getToken: async (key: string) => {
        const result = await clerkTokenCache.getToken(key);
        if (!result) {
          console.warn(
            "[Auth] tokenCache.getToken returned null for key:",
            key,
          );
        }
        return result;
      },
      saveToken: async (key: string, token: string) => {
        console.log("[Auth] tokenCache.saveToken for key:", key);
        return clerkTokenCache.saveToken(key, token);
      },
    }
  : undefined;

const publishableKey =
  Constants.expoConfig?.extra?.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY;
if (!publishableKey) {
  throw new Error("EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY is not set");
}

const Stack = createNativeStackNavigator();

const CREDIT_PACK_CREDITS: Record<string, number> = {
  tempo_credits_1000: 1000,
  tempo_credits_5000: 5000,
  tempo_credits_10000: 10000,
};

const linking: any = {
  prefixes: [],
  getStateFromPath(path: string) {
    const [pathname, queryString] = path.split("?");
    const searchParams = new URLSearchParams(queryString ?? "");
    const segments = pathname
      .split("/")
      .filter(Boolean)
      .map((segment) => decodeURIComponent(segment));

    const params: {
      channelId?: string;
      videoId?: string;
      compose?: boolean;
      composeVideoId?: string;
      clip?: number;
      // creatorRequests?: boolean;
      // creatorSignUp?: boolean;
    } = {};
    // Creator routes are hidden for this deploy.
    // if (segments[0] === "creator" && segments[1] === "requests") {
    //   params.creatorRequests = true;
    // } else if (segments[0] === "creator" && segments[1] === "sign_up") {
    //   params.creatorSignUp = true;
    // }
    if (!segments[0] || segments[0] === "compose" || segments[0] === "browse") {
      params.compose = true;
      const composeVideoId = searchParams.get("video");
      if (composeVideoId) {
        params.composeVideoId = composeVideoId;
      }
    } else if (segments[0] === "channel" && segments[1]) {
      params.channelId = segments[1];
    }
    if (segments[0] === "video" && segments[1]) {
      params.videoId = segments[1];
      const clipParam = searchParams.get("clip");
      const clip =
        clipParam == null || clipParam === "" ? NaN : Number(clipParam);
      if (Number.isFinite(clip)) {
        params.clip = clip;
      }
    }

    return {
      routes: [{ name: "MainApp", params }],
    };
  },
  getPathFromState(state: any) {
    const route = state.routes[state.index ?? 0];
    if (route?.name !== "MainApp") return "";

    const { channelId, videoId, compose, composeVideoId, clip } =
      route.params ?? {};
    // Creator routes are hidden for this deploy.
    // const { creatorRequests, creatorSignUp } = route.params ?? {};
    // if (creatorRequests) {
    //   return "/creator/requests";
    // }
    // if (creatorSignUp) {
    //   return "/creator/sign_up";
    // }
    if (compose) {
      const composeVideoParam =
        typeof composeVideoId === "string" && composeVideoId
          ? `?video=${encodeURIComponent(composeVideoId)}`
          : "";
      return `/compose${composeVideoParam}`;
    }
    if (videoId) {
      const clipParam =
        typeof clip === "number" && Number.isFinite(clip)
          ? `?clip=${encodeURIComponent(String(clip))}`
          : "";
      return `/video/${encodeURIComponent(videoId)}${clipParam}`;
    }
    if (channelId) return `/channel/${encodeURIComponent(channelId)}`;
    return "/compose";
  },
};

const useComposeRootRedirect = () => {
  React.useEffect(() => {
    if (Platform.OS !== "web" || typeof window === "undefined") return;

    const path = window.location.pathname;
    if (path !== "/" && path !== "" && path !== "/browse") return;

    window.history.replaceState(
      window.history.state,
      "",
      `/compose${window.location.search}${window.location.hash}`,
    );
  }, []);
};

// Main app component — serves both authenticated and guest users
const MainApp: React.FC = () => {
  const dispatch = useDispatch();
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const clerkSupabase = useSupabaseWithClerk();
  const { userId, isSignedIn } = useAuth();
  const currentVideo = useSelector((state: RootState) => state.currentVideo);
  const selectedChannelId = useSelector(
    (state: RootState) => state.selectedChannelId,
  );
  const allVideos = useSelector((state: RootState) => state.allVideos);
  const allChannels = useSelector((state: RootState) => state.allChannels);
  const targetLanguage = useSelector(
    (state: RootState) => state.userSettings.targetLanguage,
  );
  const routeChannelId =
    typeof route.params?.channelId === "string" ? route.params.channelId : null;
  const routeVideoId =
    typeof route.params?.videoId === "string" ? route.params.videoId : null;
  const routeClip =
    typeof route.params?.clip === "number" && Number.isFinite(route.params.clip)
      ? route.params.clip
      : null;
  const routeCompose = route.params?.compose === true;
  const routeComposeVideoId =
    typeof route.params?.composeVideoId === "string"
      ? route.params.composeVideoId
      : null;
  // Creator routes are hidden for this deploy.
  // const routeCreatorRequests = route.params?.creatorRequests === true;
  // const routeCreatorSignUp = route.params?.creatorSignUp === true;
  const routeCreatorRequests = false;
  const routeCreatorSignUp = false;
  const hasRouteTarget =
    Platform.OS === "web" &&
    !!(
      routeChannelId ||
      routeVideoId ||
      routeCompose ||
      routeCreatorRequests ||
      routeCreatorSignUp
    );

  const [isRestoringState, setIsRestoringState] = useState(true);
  const [isLoadingRouteVideo, setIsLoadingRouteVideo] = useState(false);
  const [creditStoreVisible, setCreditStoreVisible] = useState(false);
  const [checkoutSuccessCredits, setCheckoutSuccessCredits] = useState<
    number | null
  >(null);

  // Sync currentSentence changes to the database
  useUIStateSync();
  useComposeRootRedirect();

  // Use authenticated client when available, raw client for guests
  const publicSupabase = clerkSupabase ?? rawSupabase;

  // Public data — fetch once client is ready
  useEffect(() => {
    if (clerkSupabase && userId && isRestoringState) return;
    if (!targetLanguage) return;

    let cancelled = false;
    fetchAllVideos({ supabase: publicSupabase, targetLanguage }).then(
      ({ channelData, videoData, topicData, channelTopicData }) => {
        if (cancelled) return;
        dispatch(setAllChannels(channelData));
        dispatch(setAllVideos(videoData));
        dispatch(setAllTopics(topicData));
        dispatch(setChannelTopics(channelTopicData));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [
    clerkSupabase,
    dispatch,
    isRestoringState,
    publicSupabase,
    targetLanguage,
    userId,
  ]);

  // User-specific data — only when signed in
  useEffect(() => {
    if (!clerkSupabase || !userId) {
      dispatch(setUserCredits(0));
      setIsRestoringState(false);
      return;
    }

    let cancelled = false;
    setIsRestoringState(true);

    // Pre-load and cache TTS responses in the background
    loadAndCacheTTSResponses({ supabase: clerkSupabase, dispatch }).catch(
      (err) => console.error("Failed to load cached TTS responses:", err),
    );

    // Fetch user's known vocabulary
    fetchUserKnownVocab({ supabase: clerkSupabase }).then((vocabIds) => {
      dispatch(setUserKnownVocab(vocabIds));
    });

    // Fetch video views
    fetchUserVideoViews({
      supabase: clerkSupabase,
      userId,
    }).then((videoViews) => {
      dispatch(setUserVideoViews(videoViews));
    });

    // Fetch and restore user UI state
    const restoreState = async () => {
      const {
        videoContext,
        currentCompositionId,
        hasSeenWelcomeModals,
        currentShadowTab,
        memorizeDifficulty,
        settings,
      } = await restoreUserUIState({ supabase: clerkSupabase, userId });
      if (cancelled) return;

      dispatch(setUserSettings(settings));
      dispatch(setCurrentCompositionId(currentCompositionId));
      dispatch(setHasSeenWelcomeModals(hasSeenWelcomeModals));

      if (currentShadowTab) {
        dispatch(setCurrentShadowTab(currentShadowTab));
      }

      if (settings.saveMemorizeDifficulty && memorizeDifficulty !== null) {
        dispatch(setMemorizeDifficulty(memorizeDifficulty));
      } else {
        dispatch(setMemorizeDifficulty(settings.defaultMemorizeDifficulty));
      }

      if (videoContext && (!hasRouteTarget || routeCompose)) {
        dispatch(setCurrentVideo(videoContext));
      }

      const credits = await fetchUserCredits({
        supabase: clerkSupabase,
        userId,
        initializeIfMissing: true,
      });
      if (cancelled) return;
      dispatch(setUserCredits(credits ?? 0));

      setIsRestoringState(false);
    };

    restoreState();
    return () => {
      cancelled = true;
    };
  }, [clerkSupabase, dispatch, userId]);

  useEffect(() => {
    if (Platform.OS !== "web" || !clerkSupabase || !userId) return;
    if (typeof window === "undefined") return;

    const url = new URL(window.location.href);
    const checkoutStatus = url.searchParams.get("stripe_checkout");
    if (!checkoutStatus) return;

    const checkoutProductId = url.searchParams.get("stripe_product_id");
    const purchasedCredits = checkoutProductId
      ? (CREDIT_PACK_CREDITS[checkoutProductId] ?? null)
      : null;

    setCheckoutSuccessCredits(
      checkoutStatus === "success" ? purchasedCredits : null,
    );
    setCreditStoreVisible(true);

    url.searchParams.delete("stripe_checkout");
    url.searchParams.delete("stripe_session_id");
    url.searchParams.delete("stripe_product_id");
    window.history.replaceState({}, "", url.toString());

    if (checkoutStatus !== "success") return;

    let cancelled = false;
    const refreshCreditsAfterCheckout = async () => {
      for (let attempt = 0; attempt < 5 && !cancelled; attempt++) {
        const credits = await fetchUserCredits({
          supabase: clerkSupabase,
          userId,
        });
        if (credits != null) {
          dispatch(setUserCredits(credits));
        }
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
    };

    refreshCreditsAfterCheckout();
    return () => {
      cancelled = true;
    };
  }, [clerkSupabase, dispatch, userId]);

  useEffect(() => {
    if (!creditStoreVisible || checkoutSuccessCredits == null) return;

    const timer = setTimeout(() => {
      setCreditStoreVisible(false);
      setCheckoutSuccessCredits(null);
    }, 4500);

    return () => clearTimeout(timer);
  }, [creditStoreVisible, checkoutSuccessCredits]);

  const loadShadowVideo = React.useCallback(
    async (
      videoId: string,
      recordId: string,
      clip?: number,
      isCancelled?: () => boolean,
    ) => {
      setIsLoadingRouteVideo(true);
      try {
        const { videoContext, videoView } = await fetchVideoContext({
          supabase: publicSupabase,
          videoId,
          recordId,
          clip,
          userId,
        });
        if (isCancelled?.()) return;
        if (userId && videoView) dispatch(addUserVideoView(videoView));
        dispatch(setCurrentVideo(videoContext));
        dispatch(setCurrentMode("shadow"));
        dispatch(setSelectedChannelId(null));
        await persistVideoSelection({
          supabase: clerkSupabase,
          userId,
          recordId,
          currentSentence: videoContext.currentSentence,
          currentMode: "shadow",
        });
      } catch (error) {
        if (!isCancelled?.()) console.error("Error loading video:", error);
      } finally {
        if (!isCancelled?.()) setIsLoadingRouteVideo(false);
      }
    },
    [clerkSupabase, dispatch, publicSupabase, userId],
  );

  useEffect(() => {
    if (Platform.OS !== "web" || isRestoringState) return;

    // Creator routes are hidden for this deploy.
    // if (routeCreatorRequests || routeCreatorSignUp) {
    //   if (currentVideo) dispatch(setCurrentVideo(null));
    //   if (selectedChannelId) dispatch(setSelectedChannelId(null));
    //   setIsLoadingRouteVideo(false);
    //   return;
    // }

    if (routeCompose) {
      dispatch(setCurrentMode("compose"));
      persistCurrentMode({
        supabase: clerkSupabase,
        userId,
        currentMode: "compose",
      });
      if (selectedChannelId) dispatch(setSelectedChannelId(null));
      setIsLoadingRouteVideo(false);
      return;
    }

    if (!routeChannelId && !routeVideoId) {
      if (currentVideo) {
        dispatch(setCurrentVideo(null));
        persistVideoUnselection({ supabase: clerkSupabase, userId });
      }
      if (selectedChannelId) dispatch(setSelectedChannelId(null));
      setIsLoadingRouteVideo(false);
      return;
    }

    if (routeVideoId) {
      if (!allVideos.length) return;

      const routeVideo = allVideos.find(
        (video) => video.video_id === routeVideoId,
      );
      if (!routeVideo) return;

      if (
        currentVideo?.videoId === routeVideoId &&
        currentVideo?.recordId === routeVideo.id
      ) {
        if (selectedChannelId) dispatch(setSelectedChannelId(null));
        dispatch(setCurrentMode("shadow"));
        persistCurrentMode({
          supabase: clerkSupabase,
          userId,
          currentMode: "shadow",
        });
        if (routeClip !== null) {
          dispatch(setSentenceByTime(routeClip));
        }
        setIsLoadingRouteVideo(false);
        return;
      }

      let cancelled = false;
      void loadShadowVideo(
        routeVideo.video_id,
        routeVideo.id,
        routeClip ?? undefined,
        () => cancelled,
      );

      return () => {
        cancelled = true;
      };
    }

    if (currentVideo) {
      dispatch(setCurrentVideo(null));
      persistVideoUnselection({ supabase: clerkSupabase, userId });
    }
    setIsLoadingRouteVideo(false);
    if (allChannels.length && selectedChannelId !== routeChannelId) {
      dispatch(setSelectedChannelId(routeChannelId));
    }
  }, [
    allChannels.length,
    allVideos,
    clerkSupabase,
    currentVideo?.videoId,
    currentVideo?.recordId,
    dispatch,
    isRestoringState,
    loadShadowVideo,
    routeChannelId,
    routeClip,
    routeCompose,
    routeCreatorRequests,
    routeCreatorSignUp,
    routeVideoId,
    selectedChannelId,
    userId,
  ]);

  const navigateHome = () => {
    navigation.navigate({
      name: "MainApp",
      params: {},
      merge: false,
    });
  };

  const navigateChannel = (channelId: string) => {
    navigation.navigate({
      name: "MainApp",
      params: { channelId },
      merge: false,
    });
  };

  const navigateVideo: OpenVideo = (videoId, recordId, clip) => {
    if (Platform.OS === "web") {
      navigation.navigate({
        name: "MainApp",
        params: typeof clip === "number" ? { videoId, clip } : { videoId },
        merge: false,
      });
      return;
    }

    if (!isLoadingRouteVideo) void loadShadowVideo(videoId, recordId, clip);
  };

  const currentMode = useSelector((state: RootState) => state.currentMode);
  const effectiveMode: AppMode = routeVideoId ? "shadow" : currentMode;
  const routeVideoIsReady =
    !routeVideoId || currentVideo?.videoId === routeVideoId;
  const shouldShowVideoPage =
    Platform.OS === "web"
      ? effectiveMode === "shadow" &&
        !routeChannelId &&
        !!currentVideo &&
        routeVideoIsReady
      : effectiveMode === "shadow" && !!currentVideo;
  const shouldShowComposePage =
    routeCompose || (Platform.OS !== "web" && effectiveMode === "compose");
  // Creator routes are hidden for this deploy.
  // const shouldShowCreatorRequestsPage = routeCreatorRequests;
  // const shouldShowCreatorSignUpPage = routeCreatorSignUp;
  const shouldShowCreatorRequestsPage = false;
  const shouldShowCreatorSignUpPage = false;

  return (
    <View style={{ flex: 1, backgroundColor: "white" }}>
      {(!shouldShowVideoPage ||
        shouldShowCreatorRequestsPage ||
        shouldShowCreatorSignUpPage ||
        isRestoringState ||
        isLoadingRouteVideo) && <TopNavBar composeActive={routeCompose} />}
      {isRestoringState || isLoadingRouteVideo || !routeVideoIsReady ? (
        <View
          style={{
            flex: 1,
            justifyContent: "center",
            alignItems: "center",
            backgroundColor: "white",
          }}
        >
          <ActivityIndicator size="large" color="#5a5680" />
        </View>
      ) : shouldShowCreatorRequestsPage ? null : shouldShowCreatorSignUpPage ? null : shouldShowComposePage ? (
        <WritingStudioPage
          initialVideoRecordId={routeComposeVideoId}
          onNavigateVideo={navigateVideo}
        />
      ) : shouldShowVideoPage ? (
        <VideoPracticeLayout
          key={currentVideo.videoId}
          onNavigateVideo={navigateVideo}
        >
          <NavTabBanner />
          <SelectedVideoPage />
        </VideoPracticeLayout>
      ) : (
        <VideoList
          routeChannelId={routeChannelId}
          onNavigateHome={navigateHome}
          onNavigateChannel={navigateChannel}
          onNavigateVideo={navigateVideo}
        />
      )}
      <CreditStore
        visible={creditStoreVisible}
        onClose={() => {
          setCreditStoreVisible(false);
          setCheckoutSuccessCredits(null);
        }}
        checkoutSuccessCredits={checkoutSuccessCredits}
      />
    </View>
  );
};

// Separate component that uses auth hooks (must be inside ClerkProvider)
const AppNavigator: React.FC = () => {
  const { isSignedIn, isLoaded } = useAuth();

  console.log("[Auth]", { isLoaded, isSignedIn });

  // Show loading spinner while Clerk initializes
  if (!isLoaded) {
    return (
      <View style={{ flex: 1, backgroundColor: "white" }}>
        <TopNavBar minimal />
        <View
          style={{
            flex: 1,
            justifyContent: "center",
            alignItems: "center",
            backgroundColor: "white",
          }}
        >
          <ActivityIndicator size="large" color="#5a5680" />
        </View>
      </View>
    );
  }

  return (
    <Stack.Navigator id="MainStack" screenOptions={{ headerShown: false }}>
      <Stack.Screen name="MainApp" component={MainApp} />
      <Stack.Screen
        name="SignIn"
        component={SignInScreen}
        options={{ presentation: "transparentModal" }}
      />
    </Stack.Navigator>
  );
};

const App: React.FC = () => {
  return (
    <ClerkProvider tokenCache={tokenCache} publishableKey={publishableKey}>
      <Provider store={store}>
        <NavigationContainer
          linking={Platform.OS === "web" ? linking : undefined}
          documentTitle={
            Platform.OS === "web"
              ? { formatter: () => "Tempo Language" }
              : undefined
          }
        >
          <AppNavigator />
        </NavigationContainer>
      </Provider>
    </ClerkProvider>
  );
};

export default App;
