import { loadShadowedIndices, loadSavedIndices } from "./segmentIndices";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Sentence, VideoContext } from "../types";

export type ChatScope = "whole" | "shadowed" | "saved";
export type FilteredScope = Exclude<ChatScope, "whole">;

export async function loadChatIndices(
  supabase: SupabaseClient,
  userId: string,
  { recordId, videoViewId }: Pick<VideoContext, "recordId" | "videoViewId">,
  scope: FilteredScope,
) {
  return scope === "shadowed"
    ? loadShadowedIndices(supabase, userId, recordId)
    : loadSavedIndices(supabase, videoViewId);
}

export function transcriptText(sentences: Sentence[], indices?: Set<number>) {
  return sentences
    .filter(({ index }) => !indices || indices.has(index))
    .map(({ text }) => text.trim())
    .filter(Boolean)
    .join("\n");
}

const subjects: Record<ChatScope, string> = {
  whole: "the whole video using its full transcript",
  shadowed: "only the video segments I've already shadowed",
  saved: "only the video segments I've saved",
};

export function videoChatPrompt(scope: ChatScope) {
  return `I'd like to chat about ${subjects[scope]}. If the transcript isn't attached yet, ask me to attach the downloaded .txt file and wait. Use only the attached text for our discussion. Help me practice the language spoken in the video by asking one short question at a time in that language.`;
}

export function videoChatUrl(scope: ChatScope) {
  return `https://chatgpt.com/?q=${encodeURIComponent(videoChatPrompt(scope))}`;
}
