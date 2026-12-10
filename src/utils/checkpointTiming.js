// Time per checkpoint: the In Progress time from the previous ticked checkpoint (or from
// when the task went In Progress, for the first one) to the moment this one was ticked.
// The server stores it as checkpoint.durationSeconds; older checkpoints are worked out
// here from the task's status history the same way. Keep in step with the app's copy.

const STATUS_KEYS = {
  inprogress: 'in-progress', onhold: 'onhold', pending: 'pending', completed: 'completed',
  reopen: 'reopen', cancelled: 'cancelled', rejected: 'rejected', overdue: 'overdue', approved: 'completed',
};
const statusKey = value => STATUS_KEYS[String(value || '').toLowerCase().replace(/[\s_-]/g, '')] || '';
const timeOf = value => {
  if (!value) return null;
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) ? ms : null;
};

export const formatCheckpointSeconds = value => {
  const total = Math.max(0, Math.floor(Number(value) || 0));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h ? `${h}h ${m}m ${s}s` : m ? `${m}m ${s}s` : `${s}s`;
};

const statusEvents = (task, logs) => [
  ...(task?.statusHistory || []).map(entry => ({ status: statusKey(entry?.status), at: timeOf(entry?.changedAt || entry?.createdAt) })),
  ...[...(task?.activityLogs || []), ...(logs || [])].map(log => ({
    status: statusKey(log?.newValues?.status ?? log?.newValue ?? (log?.action === 'status_updated' ? log?.status : '')),
    at: timeOf(log?.performedAt || log?.createdAt || log?.changedAt || log?.timestamp),
  })),
].filter(event => event.status && event.at !== null).sort((a, b) => a.at - b.at);

const inProgressIntervals = (task, logs, now) => {
  const current = statusKey(task?.userStatus || task?.status || task?.overallStatus);
  const intervals = [];
  let openAt = null;
  for (const event of statusEvents(task, logs)) {
    if (event.status === 'in-progress') {
      if (openAt === null) openAt = event.at;
    } else if (openAt !== null) {
      intervals.push([openAt, event.at]);
      openAt = null;
    }
  }
  if (openAt === null && current === 'in-progress') openAt = timeOf(task?.inProgressSince);
  if (openAt !== null) intervals.push([openAt, now]);
  if (!intervals.length) {
    const start = timeOf(task?.inProgressSince) ?? timeOf(task?.startedAt) ?? timeOf(task?.createdAt);
    const end = current === 'in-progress' ? now : (timeOf(task?.completionDate || task?.completedAt) ?? now);
    if (start !== null) intervals.push([start, end]);
  }
  return intervals;
};

const overlapSeconds = (intervals, from, to) => intervals.reduce((sum, [start, end]) => {
  const a = Math.max(start, from);
  const b = Math.min(end, to);
  return b > a ? sum + (b - a) : sum;
}, 0) / 1000;

/**
 * Returns { rows, running, hasCheckpoints }.
 * rows: ticked checkpoints in the order they were ticked, each with seconds and label.
 * running: the time on the current (not yet ticked) checkpoint while the task is In Progress.
 */
export const getCheckpointTimings = (task = {}, logs = [], now = Date.now()) => {
  const checkpoints = Array.isArray(task?.checkpoints) ? task.checkpoints : [];
  const nowMs = Number(now);
  const intervals = inProgressIntervals(task, logs, nowMs);
  const firstStart = intervals.length ? intervals[0][0] : null;
  const done = checkpoints
    .filter(item => item?.completed && timeOf(item.completedAt) !== null)
    .sort((a, b) => timeOf(a.completedAt) - timeOf(b.completedAt));
  let previous = -Infinity;
  const rows = done.map((item, index) => {
    const end = timeOf(item.completedAt);
    let seconds = Number(item.durationSeconds);
    if (!Number.isFinite(seconds) || item.durationSeconds === null || item.durationSeconds === undefined) {
      seconds = overlapSeconds(intervals, previous, end);
      if (seconds <= 0) {
        const from = Number.isFinite(previous) ? previous : firstStart;
        seconds = from !== null && end > from ? (end - from) / 1000 : 0;
      }
    }
    previous = end;
    seconds = Math.max(0, Math.floor(seconds));
    return {
      key: String(item._id || item.id || `${item.title}-${index}`),
      order: index + 1,
      title: item.title || `Checkpoint ${index + 1}`,
      completedAt: item.completedAt,
      seconds,
      label: formatCheckpointSeconds(seconds),
    };
  });
  const status = statusKey(task?.userStatus || task?.status || task?.overallStatus);
  const pending = checkpoints.filter(item => item && !item.completed);
  const running = status === 'in-progress' && pending.length
    ? (() => {
        const seconds = Math.max(0, Math.floor(overlapSeconds(intervals, previous, nowMs)));
        return { title: pending[0].title || 'Next checkpoint', remaining: pending.length, seconds, label: formatCheckpointSeconds(seconds) };
      })()
    : null;
  return { rows, running, hasCheckpoints: checkpoints.length > 0 };
};
