import { transcriptWord, type TranscriptPhraseMatch } from "../../requests";

const MAX_WORDS = 15;

export function wordExcerpt(
  match: TranscriptPhraseMatch,
  phrase: string,
  width: number,
) {
  const words = match.segmentWords.length
    ? match.segmentWords
    : match.segmentText.trim().split(/\s+/);
  const token = transcriptWord(phrase).toLowerCase();
  const matches = (word: string) =>
    transcriptWord(word).toLowerCase() === token;
  const index = match.highlightStartIndex;
  // Segments without timings (or with empty tokens removed) need a text lookup.
  const hit =
    index != null && matches(words[index] ?? "")
      ? index
      : words.findIndex(matches);

  let start = Math.max(0, Math.min(hit - 7, words.length - MAX_WORDS));
  const end = Math.min(words.length, start + MAX_WORDS);
  // Keep the lead-in near one line so the highlighted word survives the two-line clamp.
  const leadLimit = Math.floor(width / 8);
  while (start < hit && words.slice(start, hit).join(" ").length > leadLimit) {
    start++;
  }
  return {
    words: words.slice(start, end),
    highlight: hit - start,
    leading: start > 0,
    trailing: end < words.length,
  };
}
