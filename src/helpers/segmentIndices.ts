import type { SupabaseClient } from "@supabase/supabase-js";

// Both tables reference the flattened sentence index used by the player.
async function loadIndices(
  page: (
    start: number,
    end: number,
  ) => PromiseLike<{
    data: { segment_index: number }[] | null;
    error: unknown;
  }>,
) {
  const indices = new Set<number>();
  const pageSize = 500;
  for (let start = 0; ; start += pageSize) {
    const { data, error } = await page(start, start + pageSize - 1);
    if (error) throw error;
    if (!data) return indices;
    for (const row of data) indices.add(row.segment_index);
    if (data.length < pageSize) return indices;
  }
}

export function loadShadowedIndices(
  supabase: SupabaseClient,
  userId: string,
  recordId: string,
  before?: number,
) {
  return loadIndices((start, end) => {
    const query = supabase
      .from("user_shadow_result")
      .select("segment_index:sentence")
      .eq("user_id", userId)
      .eq("video_id", Number(recordId));
    if (before !== undefined) query.lt("sentence", before);
    return query.order("sentence").range(start, end);
  });
}

export function loadSavedIndices(
  supabase: SupabaseClient,
  videoViewId: number,
) {
  return loadIndices((start, end) =>
    supabase
      .from("video_view_focus_sentence")
      .select("segment_index")
      .eq("video_view_id", videoViewId)
      .order("segment_index")
      .range(start, end),
  );
}
