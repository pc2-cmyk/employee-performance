export const calendarPeriods = ['Daily', 'Weekly', 'Monthly', 'Yearly'];

export function startOf(period, end) {
  if (period === 'Daily') return end;
  if (period === 'Yearly') return end.slice(0, 4) + '-01-01';
  if (period === 'Monthly') return end.slice(0, 7) + '-01';
  const date = new Date(end + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7);
  return date.toISOString().slice(0, 10);
}

export function periodRange(period, date) {
  if (!date) return ['', ''];
  const from = startOf(period, date);
  if (period === 'Daily') return [from, from];
  const end = new Date(from + 'T00:00:00Z');
  if (period === 'Weekly') end.setUTCDate(end.getUTCDate() + 6);
  if (period === 'Monthly') end.setUTCMonth(end.getUTCMonth() + 1, 0);
  if (period === 'Yearly') end.setUTCMonth(11, 31);
  return [from, end.toISOString().slice(0, 10)];
}

export function taskFrequency(task) {
  if (task.cadence === 'Once') return null;
  return task.cadence || (task.taskType === 'Daily Task' ? 'Daily' : null);
}

export function canPunchOn(task, date) {
  const frequency = taskFrequency(task);
  return task.taskDate <= date && (!frequency || startOf(frequency, task.taskDate) === startOf(frequency, date));
}
