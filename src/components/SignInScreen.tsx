import OAuthButton from "./OAuthButton";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { MaterialIcons } from "@expo/vector-icons";
import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@clerk/clerk-expo";
import { useNavigation } from "@react-navigation/native";
import { useDispatch } from "react-redux";
import {
  setSignInScreenOpen,
  setCurrentVideo,
} from "../store/actions/dataActions";
import SlideModal from "./common/SlideModal";

function SignInScreen() {
  const { isSignedIn } = useAuth({ treatPendingAsSignedOut: false });
  const navigation = useNavigation<any>();
  const dispatch = useDispatch();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const postSignInProcessedRef = useRef(false);

  useEffect(() => {
    if (!errorMessage) return;
    const timer = setTimeout(() => setErrorMessage(null), 5000);
    return () => clearTimeout(timer);
  }, [errorMessage]);

  const handleAuthError = useCallback(() => {
    setErrorMessage("Something went wrong");
  }, []);

  useEffect(() => {
    dispatch(setSignInScreenOpen(true));
    return () => {
      dispatch(setSignInScreenOpen(false));
    };
  }, [dispatch]);

  useEffect(() => {
    if (!isSignedIn) return;
    if (postSignInProcessedRef.current) return;
    postSignInProcessedRef.current = true;

    dispatch(setCurrentVideo(null));
    navigation.goBack();
  }, [isSignedIn, dispatch, navigation]);

  const handleClose = useCallback(() => {
    navigation.goBack();
  }, [navigation]);

  return (
    <SlideModal visible={true} onRequestClose={handleClose} title="Sign In">
      <View style={styles.content}>
        <Text style={styles.title}>Welcome to Tempo</Text>
        <Text style={styles.subtitle}>
          Sign in to save your progress and unlock all features
        </Text>
        {errorMessage && (
          <View style={styles.errorBanner}>
            <MaterialIcons name="error-outline" size={18} color="#c0392b" />
            <Text style={styles.errorText}>{errorMessage}</Text>
          </View>
        )}
        <View style={styles.buttons}>
          <OAuthButton strategy="oauth_apple" onError={handleAuthError} />
          <OAuthButton strategy="oauth_google" onError={handleAuthError} />
        </View>
      </View>
      {isSignedIn && (
        <View style={styles.loadingOverlay}>
          <ActivityIndicator size="large" color="#5a5680" />
        </View>
      )}
    </SlideModal>
  );
}

const styles = StyleSheet.create({
  header: {
    alignItems: "center",
  },
  dragIndicator: {
    width: 36,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: "#d0d0d4",
    marginTop: 8,
    marginBottom: 8,
  },
  content: {
    width: "100%",
    alignSelf: "center",
    backgroundColor: "#ffffff",
    borderRadius: 0,
    padding: 24,
    paddingTop: 32,
    paddingBottom: 36,
    alignItems: "center",
    gap: 12,
  },
  title: {
    fontSize: 28,
    fontWeight: "bold",
    color: "#0F172A",
  },
  subtitle: {
    fontSize: 15,
    color: "#64748B",
    lineHeight: 22,
    textAlign: "center",
    marginBottom: 12,
  },
  buttons: {
    width: "100%",
    gap: 12,
  },
  loadingOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(255, 255, 255, 0.85)",
    justifyContent: "center",
    alignItems: "center",
  },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#fdecea",
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    width: "100%",
  },
  errorText: {
    fontSize: 14,
    color: "#c0392b",
    fontWeight: "500",
  },
});

export default SignInScreen;
