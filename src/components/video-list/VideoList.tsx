import React, { useEffect, useMemo } from "react";
import {
  StyleSheet,
  View,
  Text,
  ScrollView,
  ActivityIndicator,
  Platform,
  useWindowDimensions,
} from "react-native";
import { RootState, Video } from "../../types";
import {
  setSelectedChannelId,
  setUserVideoViews,
} from "../../store/actions/dataActions";
import { useDispatch, useSelector } from "react-redux";
import { useSupabaseWithClerk } from "../../../utils/supabase";
import { useAuth } from "@clerk/clerk-expo";
import HorizontalVideoScroll from "./HorizontalVideoScroll";
import VideoSectionHeader from "./VideoSectionHeader";
import { fetchUserVideoViews } from "../../requests";
import ChannelVideoList from "./ChannelVideoList";
import ChannelHeader from "./ChannelHeader";
import FilterVideos from "./FilterVideos";
import { isWebScreenWidth } from "../../helpers/helpers";

export type OpenVideo = (
  videoId: string,
  recordId: string,
  clip?: number,
) => void;

interface VideoListProps {
  routeChannelId?: string | null;
  onNavigateHome?: () => void;
  onNavigateChannel?: (channelId: string) => void;
  onNavigateVideo: OpenVideo;
  compact?: boolean;
  loadingVideo?: boolean;
}

const VideoList: React.FC<VideoListProps> = ({
  routeChannelId = null,
  onNavigateHome,
  onNavigateChannel,
  onNavigateVideo: handleWatchPress,
  compact = false,
  loadingVideo = false,
}) => {
  const dispatch = useDispatch();
  const supabase = useSupabaseWithClerk();
  const { userId } = useAuth();
  const { width } = useWindowDimensions();
  const isWeb = Platform.OS === "web";
  const isWebScreen = isWebScreenWidth(width);
  const selectedChannelId = useSelector(
    (state: RootState) => state.selectedChannelId,
  );
  const currentSearchResults = useSelector(
    (state: RootState) => state.currentSearchResults,
  );
  const isSearching = useSelector((state: RootState) => state.isSearching);
  const hasSearched = useSelector((state: RootState) => state.hasSearched);
  const allChannels = useSelector((state: RootState) => state.allChannels);
  const effectiveChannelId = compact
    ? (routeChannelId ?? selectedChannelId)
    : isWeb
      ? routeChannelId
      : selectedChannelId;
  const selectedChannel =
    allChannels.find((c) => c.channel_id === effectiveChannelId) ?? null;
  const allTopics = useSelector((state: RootState) => state.allTopics);
  const channelTopics = useSelector((state: RootState) => state.channelTopics);
  const allVideos = useSelector((state: RootState) => state.allVideos);
  const targetLanguage = useSelector(
    (state: RootState) => state.userSettings.targetLanguage,
  );
  const userVideoViews = useSelector(
    (state: RootState) => state.userVideoViews,
  );
  const currentVideo = useSelector((state: RootState) => state.currentVideo);

  const targetLanguageChannelIds = new Set(
    targetLanguage
      ? (allChannels || [])
          .filter((channel) => channel.language === targetLanguage)
          .map((channel) => channel.channel_id)
      : [],
  );

  const targetLanguageVideos = allVideos.filter((video) =>
    targetLanguageChannelIds.has(video.channel_id),
  );

  useEffect(() => {
    if (!supabase) return;
    fetchUserVideoViews({ supabase, userId: userId ?? null }).then(
      (videoViews) => {
        dispatch(setUserVideoViews(videoViews));
      },
    );
  }, [supabase, userId, currentVideo]);
  const videoResults = currentSearchResults.reduce(
    (acc, result) => {
      const video = allVideos.find(
        (video) => String(video.id) === String(result.video_id),
      );
      if (!video) return acc;
      if (video.id in acc) {
        acc[video.id].clips.push(result.start);
      } else {
        acc[video.id] = {
          ...video,
          clips: [result.start],
        };
      }
      return acc;
    },
    {} as Record<string, Video>,
  );
  const videoResultsArray = Object.values(videoResults);

  const handleChannelPress = (channelId: string) => {
    if (isWeb && onNavigateChannel) {
      onNavigateChannel(channelId);
      return;
    }

    dispatch(setSelectedChannelId(channelId));
  };

  const recentlyWatchedVideos = userId
    ? targetLanguageVideos
        ?.filter((video) =>
          userVideoViews?.some((videoView) => videoView.video_id === video.id),
        )
        .map((video) => {
          const videoView = userVideoViews?.find(
            (videoView) => videoView.video_id === video.id,
          );
          return {
            ...video,
            watched_at: videoView?.watched_at,
          };
        })
        .sort(
          (a, b) =>
            new Date(b.watched_at).getTime() - new Date(a.watched_at).getTime(),
        )
    : [];
  const channelSortIndexById = useMemo(
    () =>
      new Map(
        (allChannels || []).map((channel) => [
          channel.channel_id,
          channel.sort_index ?? Number.MAX_SAFE_INTEGER,
        ]),
      ),
    [allChannels],
  );
  const newReleaseVideos = useMemo(
    () =>
      [...targetLanguageVideos]
        .sort((a, b) => {
          const releaseDiff =
            new Date(b.release_date ?? 0).getTime() -
            new Date(a.release_date ?? 0).getTime();
          if (releaseDiff !== 0) return releaseDiff;
          return (
            (channelSortIndexById.get(a.channel_id) ??
              Number.MAX_SAFE_INTEGER) -
            (channelSortIndexById.get(b.channel_id) ?? Number.MAX_SAFE_INTEGER)
          );
        })
        .slice(0, 8),
    [channelSortIndexById, targetLanguageVideos],
  );

  if (selectedChannel) {
    const channelVideos = allVideos
      .filter((video) => video.channel_id === selectedChannel.channel_id)
      .sort(
        (a, b) =>
          new Date(b.release_date ?? b.created_at ?? 0).getTime() -
          new Date(a.release_date ?? a.created_at ?? 0).getTime(),
      );
    return (
      <ChannelVideoList
        channel={selectedChannel}
        videos={channelVideos}
        handleWatchPress={handleWatchPress}
        loadingVideo={loadingVideo}
        compact={compact}
        onBack={() => {
          if (isWeb) {
            onNavigateHome?.();
          } else {
            dispatch(setSelectedChannelId(null));
          }
        }}
      />
    );
  }

  if (!targetLanguageVideos?.length) {
    return (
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
    );
  }
  return (
    <View
      style={[
        styles.outerContainer,
        isWebScreen && styles.webOuterContainer,
        compact && styles.compactOuterContainer,
      ]}
    >
      <ScrollView
        style={[
          styles.container,
          isWebScreen && styles.webContainer,
          compact && styles.compactContainer,
        ]}
        contentContainerStyle={[
          isWebScreen && styles.webContentContainer,
          compact && styles.compactContentContainer,
        ]}
      >
        {isSearching && (
          <View style={styles.searchStatus}>
            <ActivityIndicator size="small" color="#999" />
          </View>
        )}
        {!isSearching && hasSearched && currentSearchResults.length === 0 && (
          <View style={styles.searchStatus}>
            <Text style={styles.emptySearchText}>
              No Clips Found for the Word or Phrase
            </Text>
          </View>
        )}
        {currentSearchResults.length > 0 && (
          <>
            <VideoSectionHeader title="Search Results" compact={compact} />
            <HorizontalVideoScroll
              videos={videoResultsArray}
              handleWatchPress={handleWatchPress}
              loadingVideo={loadingVideo}
              showClips={true}
              compact={compact}
            />
          </>
        )}
        {recentlyWatchedVideos.length > 0 && (
          <>
            <VideoSectionHeader
              title="Recents"
              removeBorderTop
              compact={compact}
            />
            <HorizontalVideoScroll
              videos={recentlyWatchedVideos}
              handleWatchPress={handleWatchPress}
              loadingVideo={loadingVideo}
              isChannel={false}
              compact={compact}
            />
          </>
        )}
        {/* {newReleaseVideos.length > 0 && (
          <>
            <VideoSectionHeader
              title="New Releases"
              removeBorderTop={recentlyWatchedVideos.length === 0}
            />
            <HorizontalVideoScroll
              videos={newReleaseVideos}
              handleWatchPress={handleWatchPress}
              loadingVideo={loadingVideo}
              isChannel={false}
            />
          </>
        )} */}
        {/* <VideoSectionHeader title="Recommended" /> */}
        <FilterVideos
          videos={targetLanguageVideos}
          mode="topics"
          topics={allTopics}
          channelTopics={channelTopics}
          channels={allChannels}
        >
          {({ filteredVideos, filterButton, activeFilterBar }) => {
            const filteredChannels = (allChannels || [])
              .filter((channel) =>
                filteredVideos.some(
                  (video) => video.channel_id === channel.channel_id,
                ),
              )
              .sort((a, b) => {
                const aViews = userId
                  ? (userVideoViews || []).filter((v) =>
                      filteredVideos.some(
                        (fv) =>
                          fv.id === v.video_id &&
                          fv.channel_id === a.channel_id,
                      ),
                    )
                  : [];
                const bViews = userId
                  ? (userVideoViews || []).filter((v) =>
                      filteredVideos.some(
                        (fv) =>
                          fv.id === v.video_id &&
                          fv.channel_id === b.channel_id,
                      ),
                    )
                  : [];
                const aLatest = aViews.length
                  ? Math.max(
                      ...aViews.map((v) => new Date(v.watched_at).getTime()),
                    )
                  : 0;
                const bLatest = bViews.length
                  ? Math.max(
                      ...bViews.map((v) => new Date(v.watched_at).getTime()),
                    )
                  : 0;
                if (aLatest !== bLatest) return bLatest - aLatest;
                // Tiebreaker: channels with explicit sort_index first (ascending),
                // then anything without sort_index.
                const aSort = (a as any).sort_index ?? Number.MAX_SAFE_INTEGER;
                const bSort = (b as any).sort_index ?? Number.MAX_SAFE_INTEGER;
                return aSort - bSort;
              });
            return (
              <>
                <VideoSectionHeader
                  title="All Channels"
                  removeBorderTop={
                    !recentlyWatchedVideos.length && !newReleaseVideos.length
                  }
                  compact={compact}
                ></VideoSectionHeader>
                {activeFilterBar}
                {filteredChannels.map((channel) => {
                  const channelVideos = filteredVideos
                    .filter((video) => video.channel_id === channel.channel_id)
                    .sort(
                      (a, b) =>
                        new Date(
                          b.release_date ?? b.created_at ?? 0,
                        ).getTime() -
                        new Date(a.release_date ?? a.created_at ?? 0).getTime(),
                    );
                  return (
                    <View
                      key={channel.id}
                      style={[
                        styles.channelContainer,
                        compact && styles.compactChannelContainer,
                      ]}
                    >
                      <ChannelHeader
                        channel={channel}
                        videoCount={channelVideos.length}
                        onPress={() => handleChannelPress(channel.channel_id)}
                        compact={compact}
                      />

                      <HorizontalVideoScroll
                        videos={channelVideos}
                        maxVisible={10}
                        handleWatchPress={handleWatchPress}
                        loadingVideo={loadingVideo}
                        onViewAll={() => handleChannelPress(channel.channel_id)}
                        compact={compact}
                      />
                    </View>
                  );
                })}
              </>
            );
          }}
        </FilterVideos>
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  outerContainer: {
    flex: 1,
    backgroundColor: "white",
  },
  webOuterContainer: {
    backgroundColor: "#f6f8fc",
  },
  compactOuterContainer: {
    backgroundColor: "#ffffff",
  },
  tabBar: {
    flexDirection: "row",
    height: 30,
    borderBottomWidth: 1,
    borderBottomColor: "gray",
    backgroundColor: "white",
  },
  tab: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    height: "100%",
  },
  tabWithBorder: {
    borderLeftWidth: 1,
    borderLeftColor: "gray",
  },
  tabSelected: {
    backgroundColor: "#f0f0f0",
  },
  tabText: {
    fontSize: 14,
    fontWeight: "500",
    color: "gray",
  },
  tabTextSelected: {
    fontSize: 14,
    fontWeight: "bold",
    color: "black",
  },
  container: {
    flex: 1,
    backgroundColor: "white",
    paddingHorizontal: 0,
  },
  webContainer: {
    backgroundColor: "#f6f8fc",
  },
  compactContainer: {
    backgroundColor: "#ffffff",
  },
  webContentContainer: {
    width: "100%",
    maxWidth: 1320,
    alignSelf: "center",
    paddingTop: 8,
    paddingBottom: 40,
  },
  compactContentContainer: {
    maxWidth: "100%",
    paddingTop: 0,
    paddingBottom: 18,
  },
  title: {
    fontSize: 32,
    fontWeight: "bold",
    color: "#fff",
    marginBottom: 20,
  },
  allVideosList: {
    gap: 24,
    paddingBottom: 24,
  },
  channelContainer: {
    marginBottom: 24,
    borderBottomWidth: 2,
    borderBottomColor: "#d0d8f0",
  },
  compactChannelContainer: {
    marginBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: "rgba(74, 105, 189, 0.12)",
  },
  searchStatus: {
    paddingVertical: 12,
    marginBottom: 12,
    alignItems: "center" as const,
  },
  emptySearchText: {
    fontSize: 14,
    color: "#999",
    textAlign: "center" as const,
    paddingHorizontal: 16,
  },
});

export default VideoList;
