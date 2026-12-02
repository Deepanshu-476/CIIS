// One set of status words for project tasks, plus the rules for what a viewer may do next.
// Stored values stay the same (the deadline jobs depend on them); only labels and colours change.

const DAY_MS = 24 * 60 * 60 * 1000;

export const normalizeProjectTaskStatus = (status) =>
  String(status || "pending")
    .trim()
    .toLowerCase()
    .replace(/[-_]+/g, " ")
    .replace(/^inprogress$/, "in progress")
    .replace(/^onhold$/, "on hold")
    .replace(/^re open$/, "reopen");

export const TASK_STATUS_META = {
  pending: { label: "Pending", hint: "Not started", tone: "todo", color: "#64748b" },
  "in progress": { label: "In Progress", hint: "Someone is working on it", tone: "doing", color: "#2563eb" },
  "on hold": { label: "On Hold", hint: "Stopped for now – may become overdue after 24 h", tone: "paused", color: "#b45309" },
  completed: { label: "Completed", hint: "Finished", tone: "done", color: "#15803d" },
  overdue: { label: "Overdue", hint: "Due time passed – manager decides", tone: "late", color: "#b91c1c" },
  reopen: { label: "Reopen", hint: "Completed before, opened again", tone: "reopened", color: "#7c3aed" },
  cancelled: { label: "Cancelled", hint: "Will not be done", tone: "cancelled", color: "#6b7280" },
};

// Filter values used by the API (stored status words) with the screen words.
export const TASK_FILTER_OPTIONS = [
  { value: "all", label: "All tasks" },
  { value: "pending", label: "Pending" },
  { value: "in progress", label: "In Progress" },
  { value: "on hold", label: "On Hold" },
  { value: "overdue", label: "Overdue" },
  { value: "completed", label: "Completed" },
  { value: "cancelled", label: "Cancelled" },
  { value: "high priority", label: "High priority" },
];

export const getTaskDueDate = (task) => {
  const raw = task?.dueDateTime || task?.dueDate;
  if (!raw) return null;
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date;
};

// Same rule as the server: stored "overdue", or "pending" past its due date.
export const isTaskLate = (task, now = new Date()) => {
  const status = normalizeProjectTaskStatus(task?.status);
  if (status === "overdue") return true;
  if (status !== "pending") return false;
  const due = getTaskDueDate(task);
  return Boolean(due && due < now);
};

export const isTaskOpen = (task) =>
  !["completed", "cancelled"].includes(normalizeProjectTaskStatus(task?.status));

export const getEffectiveTaskStatus = (task) =>
  isTaskLate(task) ? "overdue" : normalizeProjectTaskStatus(task?.status);

export const getTaskStatusMeta = (task) =>
  TASK_STATUS_META[getEffectiveTaskStatus(task)] || TASK_STATUS_META.pending;

export const getStatusMetaByValue = (status) =>
  TASK_STATUS_META[normalizeProjectTaskStatus(status)] || TASK_STATUS_META.pending;

export const getDaysLate = (task, now = new Date()) => {
  const due = getTaskDueDate(task);
  if (!due) return 0;
  return Math.max(1, Math.floor((now.getTime() - due.getTime()) / DAY_MS));
};

// A date picked without a time is saved as UTC midnight. Showing it in IST gave "05:30 am",
// so such values are shown as a plain date (read in UTC so the day does not shift).
const isUtcMidnight = (date) =>
  date.getUTCHours() === 0 && date.getUTCMinutes() === 0 && date.getUTCSeconds() === 0;

// Fixed month names: some browsers print "Sept" for en-IN; the design uses "Sep".
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const formatDayMonth = (date, withYear, utc) => {
  const day = utc ? date.getUTCDate() : date.getDate();
  const month = MONTHS[utc ? date.getUTCMonth() : date.getMonth()];
  const year = utc ? date.getUTCFullYear() : date.getFullYear();
  return `${day} ${month}${withYear ? ` ${year}` : ""}`;
};

export const formatTaskDue = (value, { withYear = false } = {}) => {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  if (isUtcMidnight(date)) return formatDayMonth(date, withYear, true);
  const hours = date.getHours();
  const minutes = String(date.getMinutes()).padStart(2, "0");
  const time = `${hours % 12 || 12}:${minutes} ${hours < 12 ? "am" : "pm"}`;
  return `${formatDayMonth(date, withYear, false)}, ${time}`;
};

export const formatShortDate = (value, { withYear = false } = {}) => {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return formatDayMonth(date, withYear, false);
};

export const getTaskAssigneeIds = (task) => {
  const users =
    Array.isArray(task?.assignedUsers) && task.assignedUsers.length
      ? task.assignedUsers
      : task?.assignedTo
      ? [task.assignedTo]
      : [];
  return users.map((user) => String(user?._id || user?.id || user || "")).filter(Boolean);
};

export const getPendingExtensionRequest = (task) =>
  (Array.isArray(task?.extensionRequests) ? task.extensionRequests : []).find(
    (item) => item?.status === "pending"
  ) || null;

/**
 * What the viewer can do with a task right now, and why anything is locked.
 * Mirrors updateTaskStatus in projectController.js:
 *  - a clock-in (attendance) is needed for every status change
 *  - Late tasks can only be changed by this project's manager or Company All Task edit permission
 *  - On hold -> only Doing or Done; Done -> only Reopen
 *  - Doing needs at least one assignee
 *
 * Returns { actions: [{ key, label, status?, primary? }], lock: { kind, message } | null, managerLate }
 */
export const getTaskNextSteps = (task, viewer = {}) => {
  const status = normalizeProjectTaskStatus(task?.status);
  const late = isTaskLate(task);
  const hasOwner = getTaskAssigneeIds(task).length > 0;
  const viewerId = String(viewer.id || "");
  const isAssignee = Boolean(viewerId && getTaskAssigneeIds(task).includes(viewerId));

  if (late) {
    if (viewer.canManageLateTasks) {
      // A project manager (no Company All Task permission) changes status on the project route,
      // where the clock-in rule applies, so "Mark done" waits for clock-in. Extend / delegate
      // do not change status and stay available. Company All Task holders are not affected.
      const needsClockIn = viewer.lateTaskStatusNeedsClockIn === true && viewer.hasAttendanceToday === false;
      return {
        managerLate: true,
        lock: needsClockIn ? { kind: "clock", message: "Clock in to mark this task done" } : null,
        actions: [
          { key: "extend", label: "Extend date" },
          { key: "delegate", label: "Delegate" },
          { key: "manager-done", label: "Mark done", disabled: needsClockIn },
        ],
      };
    }
    const days = getDaysLate(task);
    const pendingRequest = getPendingExtensionRequest(task);
    return {
      managerLate: false,
      lock: {
        kind: "late",
        message: `${days} day${days === 1 ? "" : "s"} late – only your manager can change it`,
      },
      actions:
        isAssignee && !pendingRequest
          ? [{ key: "ask-time", label: "Ask for more time", primary: true }]
          : [],
      pendingRequest,
    };
  }

  let actions = [];
  if (status === "pending" || status === "reopen") {
    actions = hasOwner
      ? [
          { key: "start", label: "Start work", status: "in progress", primary: true },
          { key: "done", label: "Mark done", status: "completed" },
        ]
      : [{ key: "assign", label: "Assign someone first", primary: true }];
  } else if (status === "in progress") {
    actions = [
      { key: "pause", label: "Pause", status: "on hold" },
      { key: "done", label: "Mark done", status: "completed", primary: true },
    ];
  } else if (status === "on hold") {
    actions = [
      { key: "resume", label: "Resume work", status: "in progress", primary: true },
      { key: "done", label: "Mark done", status: "completed" },
    ];
  } else if (status === "completed") {
    actions = [{ key: "reopen", label: "Reopen", status: "reopen" }];
  }

  const changesStatus = actions.some((action) => action.status);
  if (changesStatus && viewer.hasAttendanceToday === false) {
    return {
      managerLate: false,
      lock: { kind: "clock", message: "Clock in to update this task" },
      actions: actions.map((action) => (action.status ? { ...action, disabled: true } : action)),
    };
  }

  return { managerLate: false, lock: null, actions };
};

// Project state for owners: Finished, Overdue (end date passed with work left), At risk, On track.
export const getProjectHealth = ({ status, endDate, totalTasks = 0, openTasks = 0, lateTasks = 0 }, now = new Date()) => {
  const stored = String(status || "").trim().toLowerCase();
  if (stored === "cancelled") return { key: "cancelled", label: "Cancelled" };
  if (["completed", "done", "finished"].includes(stored)) return { key: "finished", label: "Finished" };
  if (totalTasks > 0 && openTasks === 0) return { key: "finished", label: "All done" };

  const end = endDate ? new Date(endDate) : null;
  const endValid = end && !Number.isNaN(end.getTime());
  if (endValid) {
    const endOfDay = new Date(end);
    endOfDay.setHours(23, 59, 59, 999);
    if (endOfDay < now) return { key: "overdue", label: "Overdue" };
    if (endOfDay.getTime() - now.getTime() < 7 * DAY_MS && openTasks > 0) return { key: "at-risk", label: "At risk" };
  }
  if (lateTasks > 0) return { key: "at-risk", label: "At risk" };
  if (stored === "on hold") return { key: "paused", label: "On hold" };
  return { key: "on-track", label: "On track" };
};

export const getDaysSince = (value, now = new Date()) => {
  if (!value) return 0;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 0;
  return Math.max(0, Math.floor((now.getTime() - date.getTime()) / DAY_MS));
};

export const canTickCheckpoints = (task) =>
  normalizeProjectTaskStatus(task?.status) === "in progress";

// "Ashutosh Rai" -> "AR", "Deepanshu" -> "DE" (one-word names use their first two letters).
export const getInitials = (name = "") => {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0].charAt(0) + parts[1].charAt(0)).toUpperCase();
};

const AVATAR_COLORS = ["#4f46e5", "#0891b2", "#7c3aed", "#ea580c", "#16a34a", "#db2777", "#2563eb", "#ca8a04"];
export const getAvatarColor = (seed = "") => {
  const text = String(seed || "");
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
};
