export function calculateEntryScore(entry) {
  if (entry.missed) {
    return {
      marked: true, baseEarned: null, timePenalty: null, netPoints: 0,
      steps: ['Missed daily task: 0 points.']
    };
  }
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
