import { Linking, Platform, Share } from "react-native";
import * as FileSystem from "expo-file-system/legacy";
import { type ChatScope, videoChatUrl } from "./videoChat";

function transcriptName(title = "") {
  const name = title
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\.txt$/i, "")
    .replace(/[. ]+$/, "");
  if (!name) return "Transcript";
  return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name) ? `_${name}` : name;
}

export async function downloadAndOpenChat(
  videoTitle: string | undefined,
  scope: ChatScope,
  text: string,
) {
  const name = transcriptName(videoTitle);
  const url = videoChatUrl(scope);

  if (Platform.OS === "web") {
    const file = new Blob([text], { type: "text/plain;charset=utf-8" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(file);
    link.download = `${name}.txt`;
    document.body.appendChild(link);
    try {
      link.click();
    } finally {
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    }

    // Keep the video open and give the modal a fallback if popups are blocked.
    const tab = window.open("about:blank", "_blank");
    if (!tab) return "blocked";
    tab.opener = null;
    tab.location.replace(url);
    return "opened";
  }

  if (Platform.OS === "android") {
    const storage = FileSystem.StorageAccessFramework;
    const folder = await storage.requestDirectoryPermissionsAsync();
    if (!folder.granted) return "cancelled";
    const uri = await storage.createFileAsync(
      folder.directoryUri,
      name,
      "text/plain",
    );
    await storage.writeAsStringAsync(uri, text);
  } else {
    const uri = `${FileSystem.cacheDirectory}${encodeURIComponent(name)}.txt`;
    await FileSystem.writeAsStringAsync(uri, text);
    const result = await Share.share({ url: uri });
    if (result.action === Share.dismissedAction) return "cancelled";
  }
  await Linking.openURL(url);
  return "opened";
}
