import React, { useState, useEffect } from "react";
import {
  View,
  StyleProp,
  StyleSheet,
  TouchableOpacity,
  ViewStyle,
} from "react-native";
import { ContextSegment, Sentence } from "../../types";
import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import Feather from "@expo/vector-icons/Feather";
import SentenceSearchModal from "./SentenceSearchModal";
import { useSupabaseWithClerk } from "../../../utils/supabase";
import { useAuth } from "@clerk/clerk-expo";

type NavSwitcherProps = {
  onPrev: () => void;
  onNext: () => void;
  currentIndex: number;
  children: React.ReactNode;
  totalItems: number;
  sentences?: Sentence[];
  onPlayClip?: (start: number) => void;
  videoId?: string;
  recordId?: string;
  hasSearch?: boolean;
  style?: StyleProp<ViewStyle>;
  showSearchIcon?: boolean;
  compact?: boolean;
  navigationDisabled?: boolean;
};

const NavSwitcher: React.FC<NavSwitcherProps> = ({
  onPrev,
  onNext,
  currentIndex,
  children,
  totalItems,
  sentences = [],
  onPlayClip,
  videoId = "",
  recordId,
  hasSearch = true,
  style,
  showSearchIcon = true,
  compact = false,
  navigationDisabled = false,
}) => {
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [nextAvailableShadow, setNextAvailableShadow] = useState<number | null>(
    null,
  );
  const supabase = useSupabaseWithClerk();
  const { userId } = useAuth();

  useEffect(() => {
    if (!supabase || !userId || !recordId) return;

    const fetchMaxShadowSentence = async () => {
      try {
        const { data, error } = await supabase
          .from("user_shadow_result")
          .select("sentence")
          .eq("user_id", userId)
          .eq("video_id", parseInt(recordId))
          .order("sentence", { ascending: false })
          .limit(1)
          .maybeSingle();

        if (data && !error) {
          setNextAvailableShadow(data.sentence + 1);
        }
      } catch (err) {
        // No results yet
      }
    };

    fetchMaxShadowSentence();
  }, [supabase, userId, recordId, currentIndex]);

  const showJumpButton =
    nextAvailableShadow !== null &&
    nextAvailableShadow !== currentIndex &&
    nextAvailableShadow < totalItems &&
    Math.abs(nextAvailableShadow - currentIndex) > 1;
  const jumpIsForward =
    nextAvailableShadow !== null && currentIndex < nextAvailableShadow;
  const previousDisabled = navigationDisabled || currentIndex === 0;
  const nextDisabled = navigationDisabled || currentIndex === totalItems - 1;

  const handleJump = () => {
    if (nextAvailableShadow === null) return;
    const sentence = sentences[nextAvailableShadow];
    if (sentence && onPlayClip) {
      onPlayClip(sentence.start);
    }
  };

  const navIconSize = compact ? 20 : 24;
  const arrowColor = "#4b528f";

  return (
    <View style={[styles.navHeader, compact && styles.navHeaderCompact, style]}>
      <View style={[styles.navButtonGroup, styles.navButtonGroupLeft]}>
        {showJumpButton && !jumpIsForward && (
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Jump to next practice segment"
            style={[
              styles.navButton,
              compact && styles.navButtonCompact,
              navigationDisabled && styles.navButtonDisabled,
            ]}
            onPress={handleJump}
            disabled={navigationDisabled}
          >
            <Feather
              name="chevrons-left"
              size={navIconSize}
              color={navigationDisabled ? "#adb3c9" : arrowColor}
            />
          </TouchableOpacity>
        )}
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Previous segment"
          style={[
            styles.navButton,
            compact && styles.navButtonCompact,
            previousDisabled && styles.navButtonDisabled,
          ]}
          onPress={onPrev}
          disabled={previousDisabled}
        >
          <MaterialIcons
            name="chevron-left"
            size={navIconSize}
            color={previousDisabled ? "#adb3c9" : arrowColor}
          />
        </TouchableOpacity>
      </View>

      {hasSearch ? (
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Choose segment"
          onPress={() => setIsSearchOpen(true)}
          style={styles.navCenter}
        >
          {/* {showSearchIcon && (
            <View style={styles.hiddenSearchIconContainer}>
              <MaterialIcons name="search" size={navIconSize} color="#333" />
            </View>
          )} */}
          {children}
          {/* {showSearchIcon && (
            <View style={styles.searchIconContainer}>
              <MaterialIcons name="search" size={navIconSize} color="#333" />
            </View>
          )} */}
        </TouchableOpacity>
      ) : (
        <View style={styles.navCenter}>{children}</View>
      )}

      <View style={[styles.navButtonGroup, styles.navButtonGroupRight]}>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Next segment"
          style={[
            styles.navButton,
            compact && styles.navButtonCompact,
            nextDisabled && styles.navButtonDisabled,
          ]}
          onPress={onNext}
          disabled={nextDisabled}
        >
          <MaterialIcons
            name="chevron-right"
            size={navIconSize}
            color={nextDisabled ? "#adb3c9" : arrowColor}
          />
        </TouchableOpacity>
        {showJumpButton && jumpIsForward && (
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Jump to next practice segment"
            style={[
              styles.navButton,
              compact && styles.navButtonCompact,
              navigationDisabled && styles.navButtonDisabled,
            ]}
            onPress={handleJump}
            disabled={navigationDisabled}
          >
            <Feather
              name="chevrons-right"
              size={navIconSize}
              color={navigationDisabled ? "#adb3c9" : arrowColor}
            />
          </TouchableOpacity>
        )}
      </View>

      <SentenceSearchModal
        visible={isSearchOpen}
        onClose={() => setIsSearchOpen(false)}
        sentences={sentences}
        onPlayClip={onPlayClip}
        videoId={videoId}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  navHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: "#eee",
    backgroundColor: "#fafafa",
  },
  navHeaderCompact: {
    paddingVertical: 0,
    gap: 6,
  },
  hiddenSearchIconContainer: {
    padding: 4,
    opacity: 0,
  },
  searchIconContainer: {
    padding: 4,
  },
  navButton: {
    padding: 6,
    borderRadius: 8,
    backgroundColor: "#f0f0f0",
  },
  navButtonCompact: {
    padding: 7,
    borderRadius: 17,
    backgroundColor: "#eceffd",
  },
  navButtonDisabled: {
    backgroundColor: "#f5f6fb",
  },
  navButtonGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  navButtonGroupLeft: {
    justifyContent: "flex-start",
  },
  navButtonGroupRight: {
    justifyContent: "flex-end",
  },
  navCenter: {
    flexShrink: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 0,
  },
});

export default NavSwitcher;
