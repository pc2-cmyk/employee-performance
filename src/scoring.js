export function calculateEntryScore(entry) {
  const received = Number(entry.received) || 0;
  const done = Number(entry.done) || 0;
  const maxPoints = Number(entry.maxPoints) || 0;
  const allowedMins = Number(entry.allowedMins) || 0;
  const actualMins = Number(entry.actualMins) || 0;

  if (entry.carryDate) return {
    excluded: true, baseEarned: null, timePenalty: null, netPoints: 0,
    steps: []
  };

  if (entry.awardedMarks != null && (entry.taskType !== 'Daily Task' || entry.updatedAt)) {
    return {
      excluded: false,
      baseEarned: null,
      timePenalty: null,
      netPoints: entry.awardedMarks,
      steps: [`Admin awarded ${entry.awardedMarks} of ${maxPoints} points.`]
    };
  }

  if (received <= 0) {
    return {
      excluded: true,
      ratio: 0,
      baseEarned: 0,
      overrunMins: 0,
      timePenalty: 0,
      netPoints: 0,
      steps: [
        'Received Quantity = 0 → Task excluded from scoring denominator (0 / 0 rule).'
      ]
    };
  }

  const safeDone = Math.min(Math.max(done, 0), received);
  const ratio = safeDone / received;
  const baseEarned = Number((maxPoints * ratio).toFixed(2));

  if (entry.dailyPunch) {
    return {
      excluded: false, baseEarned, timePenalty: 0, netPoints: baseEarned,
      steps: [`Punched on the task date · ${safeDone} of ${received} completed · ${baseEarned} of ${maxPoints} points.`]
    };
  }

  let overrunMins = 0;
  let penaltyRate = 0;
  let timePenalty = 0;

  if (allowedMins > 0 && actualMins > allowedMins) {
    overrunMins = actualMins - allowedMins;
    // Proportional time-efficiency penalty capped at 50% of baseEarned
    penaltyRate = Math.min(overrunMins / allowedMins, 0.5);
    timePenalty = Number((baseEarned * penaltyRate).toFixed(2));
  }

  const netPoints = Number(Math.max(0, baseEarned - timePenalty).toFixed(2));

  const steps = [
    `1. Completion Ratio: ${safeDone} Done ÷ ${received} Received = ${(ratio * 100).toFixed(1)}%`,
    `2. Base Earned Points: ${maxPoints} Max Pts × ${(ratio * 100).toFixed(1)}% = ${baseEarned} pts`,
    overrunMins > 0
      ? `3. Time Overrun Penalty: ${actualMins}m actual vs ${allowedMins}m allowed (+${overrunMins}m overrun = ${(penaltyRate * 100).toFixed(1)}% penalty) → -${timePenalty} pts`
      : `3. Time Efficiency: ${actualMins}m actual ≤ ${allowedMins}m allowed → 0 penalty pts`,
    `4. Net Entry Score: ${baseEarned} - ${timePenalty} = ${netPoints} pts`
  ];

  return { excluded: false, ratio, baseEarned, overrunMins, timePenalty, netPoints, steps };
}
