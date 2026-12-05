export function calculateEntryScore(entry) {
  const marks = entry.awardedMarks;
  const marked = marks != null;
  return {
    marked,
    baseEarned: null,
    timePenalty: null,
    netPoints: marks ?? 0,
    steps: marked ? [`Admin awarded ${marks} of ${entry.maxPoints} points.`] : []
  };
}
