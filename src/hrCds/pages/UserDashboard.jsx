import { accountStorage } from '../../utils/authSession';
import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from '../../utils/axiosConfig';
import { getPlaceNameFromCoords } from '../../utils/geocoding';
import { getSidebarConfigParams, saveSidebarConfig } from '../../utils/sidebarConfigStore';
import { ToastContainer, toast } from 'react-toastify';
import TaskReminderControl, { buildReminderPayload, createDefaultReminderSettings } from '../components/TaskReminderControl';
import BreakCard from '../components/BreakCard';
import 'react-toastify/dist/ReactToastify.css';
import './UserDashboard.css';
import './UserDashboardMobileV2.css';
import './UserDashboardResponsive.css';
import './UserDashboardAppView.css';
import useIsMobile from '../../hooks/useIsMobile';
import useWeekOffSchedule from '../../hooks/useWeekOffSchedule';
import {
  CirclePlus, Umbrella, BriefcaseBusiness, UserPlus, Folder, CalendarDays,
  NotebookPen, Clock3, Play, ClipboardCheck, Video, Coffee, CheckCircle2,
  LogOut, LayoutDashboard, Smartphone, CalendarClock, Phone, Sparkles
} from 'lucide-react';

import {
  FiClock, FiCalendar, FiChevronLeft, FiChevronRight, FiChevronDown,
  FiPlay, FiSquare, FiRefreshCw, FiBriefcase, FiUser,
  FiCheckCircle, FiAlertCircle, FiTrendingUp, FiActivity,
  FiX, FiAlertTriangle, FiCamera, FiPlus, FiUmbrella, FiBox,
  FiUserPlus, FiFolder, FiMessageSquare, FiZap, FiSun
} from 'react-icons/fi';
import {
  MdWork, MdOutlineCrop54, MdBeachAccess,
  MdOutlineWatchLater, MdToday, MdAccessTime, MdOutlineAlarm,
  MdCelebration
} from 'react-icons/md';

const daysOfWeek = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const monthNames = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

const normalizeWorkingDays = value => {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= 7 ? parsed : 5;
};

const getDepartmentSettings = (...sources) => {
  for (const source of sources) {
    const department = source?.department || source?.departmentId;
    if (department && typeof department === 'object') return department;
    if (source?.workingDays !== undefined && source?.workingDays !== null && source?.workingDays !== '') {
      return source;
    }
  }
  return null;
};

const getEffectiveWorkingDays = (department, date) => {
  if (!department) return 5;
  const targetDate = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const history = Array.isArray(department.workingDayHistory)
    ? [...department.workingDayHistory]
      .filter(entry => entry?.effectiveFrom)
      .sort((a, b) => new Date(a.effectiveFrom) - new Date(b.effectiveFrom))
    : [];
  let workingDays = normalizeWorkingDays(department.workingDays);

  history.forEach(entry => {
    const effectiveDate = new Date(entry.effectiveFrom);
    const effectiveDay = new Date(
      effectiveDate.getFullYear(),
      effectiveDate.getMonth(),
      effectiveDate.getDate()
    ).getTime();
    if (effectiveDay <= targetDate) workingDays = normalizeWorkingDays(entry.workingDays);
  });

  return workingDays;
};

const isConfiguredWeekend = (date, department) => {
  const dayOfWeek = date.getDay();
  const mondayBasedDay = dayOfWeek === 0 ? 7 : dayOfWeek;
  return mondayBasedDay > getEffectiveWorkingDays(department, date);
};

const formatTime = seconds => {
  const h = String(Math.floor(seconds / 3600)).padStart(2, "0");
  const m = String(Math.floor((seconds % 3600) / 60)).padStart(2, "0");
  const s = String(seconds % 60).padStart(2, "0");
  return `${h}:${m}:${s}`;
};

const getDailyProgressMessage = progress => {
  const percentage = Math.max(0, Math.min(100, Number(progress) || 0));
  if (percentage === 0) return 'Ready to get started';
  if (percentage < 25) return 'A good start';
  if (percentage < 50) return 'Keep going';
  if (percentage < 75) return 'Good progress';
  if (percentage < 100) return 'Almost there';
  return 'Goal completed';
};

const getWeatherLabel = code => {
  if (code === 0) return 'Clear';
  if ([1, 2].includes(code)) return 'Partly cloudy';
  if (code === 3) return 'Cloudy';
  if ([45, 48].includes(code)) return 'Fog';
  if ([51, 53, 55, 56, 57].includes(code)) return 'Drizzle';
  if ([61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return 'Rain';
  if ([71, 73, 75, 77, 85, 86].includes(code)) return 'Snow';
  if ([95, 96, 99].includes(code)) return 'Thunderstorm';
  return 'Current weather';
};

const runWhenIdle = (callback, timeout = 2500) => {
  if (typeof window === 'undefined') return null;
  if ('requestIdleCallback' in window) {
    return window.requestIdleCallback(callback, { timeout });
  }
  return window.setTimeout(callback, Math.min(timeout, 1000));
};

const cancelIdleRun = handle => {
  if (!handle || typeof window === 'undefined') return;
  if ('cancelIdleCallback' in window) {
    window.cancelIdleCallback(handle);
  } else {
    window.clearTimeout(handle);
  }
};

const getCalendarGrid = (year, month) => {
  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const grid = [];
  let week = Array(firstDay).fill(null);

  for (let day = 1; day <= daysInMonth; day++) {
    week.push(day);
    if (week.length === 7) {
      grid.push(week);
      week = [];
    }
  }
  while (week.length && week.length < 7) week.push(null);
  if (week.length) grid.push(week);

  return grid;
};

const getValueId = value => {
  if (!value) return '';
  if (typeof value === 'object') return String(value._id || value.id || value.userId || '');
  return String(value);
};

const getDisplayName = value => {
  if (!value) return '';
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(getDisplayName).filter(Boolean).join(', ');
  if (typeof value === 'object') return value.name || value.email || value.title || getValueId(value);
  return String(value);
};

const getCurrentUserId = user => getValueId(user?._id || user?.id || user?.userId || user?.user?._id || user?.user?.id);

const normalizeRoleValue = value => String(
  typeof value === 'object' ? value?.name || value?.role || value?.code || '' : value || ''
).trim().toLowerCase().replace(/[\s-]+/g, '_');

const dashboardMemoryCache = new Map();

const getDashboardCacheKey = () => {
  try {
    const storedUser = JSON.parse(accountStorage.getItem('user') || 'null');
    const userId = getCurrentUserId(storedUser);
    if (userId) {
      accountStorage.removeItem(`ciis-user-dashboard:${userId}`);
    }
    return userId ? `ciis-user-dashboard:${userId}` : '';
  } catch {
    return '';
  }
};

const readDashboardCache = () => {
  const key = getDashboardCacheKey();
  if (!key) return {};
  return dashboardMemoryCache.get(key) || {};
};

const writeDashboardCache = patch => {
  const key = getDashboardCacheKey();
  if (!key) return;
  const current = readDashboardCache();
  dashboardMemoryCache.set(key, { ...current, ...patch, updatedAt: Date.now() });
};

const formatActivityStatusLabel = status => {
  const raw = String(status || '').trim();
  if (!raw) return 'Pending';
  const key = raw.toLowerCase().replace(/[\s-]+/g, '_');
  const labelMap = {
    status_updated: 'Status Updated',
    task_completed: 'Completed',
    completed: 'Completed',
    in_progress: 'In Progress',
    inprogress: 'In Progress',
    on_hold: 'On Hold',
    onhold: 'On Hold',
    pending: 'Pending',
    overdue: 'Overdue',
    task_created: 'Created',
    created: 'Created',
    assigned: 'Assigned',
    reassigned: 'Reassigned',
    comment_added: 'Commented',
    present: 'Present',
    late: 'Late',
    half_day: 'Half Day',
    halfday: 'Half Day',
    absent: 'Absent',
    holiday: 'Holiday',
    leave: 'Leave',
    missed_punch: 'Missed Punch',
  };
  if (labelMap[key]) return labelMap[key];
  return raw
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, char => char.toUpperCase());
};

const formatActivityDateLabel = dateValue => {
  const date = new Date(dateValue);
  if (Number.isNaN(date.getTime())) return '';
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return 'Today';
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
};

const getActivityTimeText = item => {
  if (item?.displayTime) return item.displayTime;
  if (item?.type === 'holiday') return 'All Day';
  const date = new Date(item?.date);
  if (Number.isNaN(date.getTime())) return '--:--';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
};

const getActivityStatusClass = item => {
  if (item?.type === 'holiday') return 'status-holiday';
  const key = String(item?.status || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (['present', 'completed', 'task_completed'].includes(key)) return 'status-present';
  if (['late'].includes(key)) return 'status-late';
  if (['half_day', 'halfday', 'on_hold', 'onhold'].includes(key)) return 'status-halfday';
  if (['absent', 'missed_punch', 'overdue'].includes(key)) return 'status-absent';
  if (['holiday'].includes(key)) return 'status-holiday';
  return 'status-default';
};

const renderActivityIcon = item => {
  if (item?.type === 'break') return <Coffee size={14} />;
  if (item?.type === 'clock-in') return <Play size={14} />;
  if (item?.type === 'clock-out') return <LogOut size={14} />;
  if (item?.type === 'lunch') return <Coffee size={14} />;
  if (item?.type === 'holiday') return <CalendarDays size={14} />;
  if (item?.type === 'task' || item?.type === 'project-task') return <ClipboardCheck size={14} />;
  const normalized = String(item?.status || '').trim().toUpperCase();
  if (normalized === 'PRESENT') return <CheckCircle2 size={14} />;
  if (normalized === 'LATE') return <CalendarClock size={14} />;
  if (normalized === 'HALF DAY') return <Coffee size={14} />;
  if (normalized === 'ABSENT') return <LogOut size={14} />;
  return <FiClock size={14} />;
};

const getIndiaDateKey = value => {
  const date = value ? new Date(value) : new Date();
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
};

const isAttendanceFlagTrue = value => value === true || value === 1 || String(value).trim().toLowerCase() === 'true';

const getActiveClockState = record => {
  if (!record?.inTime || record?.outTime || !isAttendanceFlagTrue(record?.isClockedIn)) return null;
  const inTime = new Date(record.inTime);
  if (Number.isNaN(inTime.getTime()) || getIndiaDateKey(inTime) !== getIndiaDateKey()) return null;
  return {
    inTime: inTime.toISOString(),
    isClockedIn: true,
  };
};

const normalizeAttendanceStatus = status => {
  const normalized = String(status || '').trim().toUpperCase().replace(/[-_]/g, ' ');
  if (normalized === 'HALFDAY' || normalized === 'HALF DAY') return 'HALF DAY';
  if (normalized.replace(/\s+/g, '') === 'SHORTLEAVE') return 'SHORT LEAVE';
  return normalized;
};

const getAttendanceStatusMeta = status => {
  const normalized = normalizeAttendanceStatus(status);
  const statusMap = {
    PRESENT: { label: 'Present', className: 'present' },
    'SHORT LEAVE': { label: 'Present (Short Leave)', className: 'present' },
    LATE: { label: 'Late', className: 'late' },
    'HALF DAY': { label: 'Half Day', className: 'halfday' },
    LEAVE: { label: 'Leave', className: 'leave' },
    ABSENT: { label: 'Absent', className: 'absent' },
    WEEKEND: { label: 'Weekly Off', className: 'weekend' },
    HOLIDAY: { label: 'Holiday 🎉', className: 'holiday' },
    'BEFORE JOINING': { label: 'Before Joining', className: 'before-join' },
  };

  return statusMap[normalized] || { label: normalized || 'Pending', className: 'pending' };
};

const normalizeAttendanceRecord = record => {
  const rawStatus = String(record?.status || '').trim();

  return {
    ...record,
    // An incomplete/placeholder response must not be presented as an absence.
    // Only the API is allowed to mark an attendance record as ABSENT.
    status: rawStatus ? normalizeAttendanceStatus(rawStatus) : '',
  };
};

const pickTaskRecords = data => {
  if (Array.isArray(data?.tasks)) return data.tasks;
  if (Array.isArray(data?.data?.tasks)) return data.data.tasks;
  if (Array.isArray(data?.data)) return data.data;
  if (Array.isArray(data)) return data;
  return [];
};


const mapTaskToActivity = task => ({
  ...task,
  type: 'task',
  date: task.updatedAt || task.createdAt || task.dueDateTime || task.dueDate,
  title: task.title || task.name || 'Task activity',
  status: task.userStatus || task.overallStatus || task.status || (task.completed ? 'completed' : 'pending'),
  assignedTo: Array.isArray(task.assignedUsers)
    ? task.assignedUsers.map(item => item?.name || item?.email).filter(Boolean).join(', ')
    : getDisplayName(task.assignee || task.assignedTo || ''),
});

const formatClockTime = value => {
  if (!value) return '--:--';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '--:--';
  return date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
};

const getTrackedBreakSeconds = attendance => {
  const minutes = attendance?.breakMinutes ?? attendance?.breakTime ?? attendance?.totalBreakTime ?? attendance?.breakDuration;
  if (minutes !== undefined && minutes !== null && minutes !== '') {
    const numericMinutes = Number(minutes);
    if (Number.isFinite(numericMinutes)) return Math.max(0, Math.round(numericMinutes * 60));
  }

  // Older attendance records may only contain the individual break entries.
  if (Array.isArray(attendance?.breaks)) {
    return attendance.breaks.reduce((total, entry) => {
      const entryMinutes = Number(entry?.minutes);
      if (Number.isFinite(entryMinutes)) return total + Math.max(0, Math.round(entryMinutes * 60));
      const start = new Date(entry?.start).getTime();
      const end = new Date(entry?.end).getTime();
      return Number.isFinite(start) && Number.isFinite(end) && end > start ? total + Math.floor((end - start) / 1000) : total;
    }, 0);
  }
  return null;
};

const formatBreakTime = seconds => {
  if (seconds === null || seconds === undefined) return 'Not tracked';
  const totalMinutes = Math.max(0, Math.floor(Number(seconds) / 60));
  return totalMinutes < 60 ? `${totalMinutes}m` : `${Math.floor(totalMinutes / 60)}h ${totalMinutes % 60}m`;
};

// `/attendance/list` returns `dateKey` in the attendance timezone (Asia/Kolkata).
// Prefer it over parsing `date` in the browser: a Date is rendered in the viewer's
// timezone and can otherwise move a record to the adjacent calendar day.
const getAttendanceRecordDateKey = record => {
  const apiDateKey = String(record?.dateKey || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(apiDateKey)) return apiDateKey;
  return getIndiaDateKey(record?.date || record?.inTime || record?.createdAt);
};

const getAttendanceCalendarKey = record => {
  const dateKey = getAttendanceRecordDateKey(record);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  return match ? `${Number(match[1])}-${Number(match[2]) - 1}-${Number(match[3])}` : '';
};

const formatTotalTimeValue = value => {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return formatTime(value);
  }
  if (typeof value === 'string' && value.trim()) {
    return value.trim();
  }
  return '';
};

const getTotalTimeSeconds = value => {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.max(0, Math.floor(value));
  if (typeof value !== 'string') return 0;

  const parts = value.trim().split(':').map(Number);
  if (parts.length !== 3 || parts.some(part => !Number.isFinite(part))) return 0;
  return Math.max(0, parts[0] * 3600 + parts[1] * 60 + parts[2]);
};


const StatsLoader = () => (
  <div className="stats-loader-container">
    {[1, 2, 3, 4, 5].map((i) => (
      <div key={i} className="stat-skeleton-card">
        <div className="stat-skeleton-header">
          <div className="skeleton-icon-large"></div>
          <div className="skeleton-badge"></div>
        </div>
        <div className="skeleton-value"></div>
        <div className="skeleton-label"></div>
        <div className="skeleton-footer"></div>
      </div>
    ))}
  </div>
);

const CalendarLoader = () => (
  <div className="calendar-loader">
    <div className="calendar-spinner"></div>
    <p>Loading calendar data...</p>
  </div>
);

const ActivityLoader = () => (
  <div className="activity-loader-container">
    <div className="activity-loader-wrapper">
      <div className="activity-spinner"></div>
      <div className="activity-loader-text">
        <span className="loader-main-text">Fetching attendance records...</span>
        <span className="loader-sub-text">Please wait while we load your data</span>
      </div>
    </div>
  </div>
);

const RefreshOverlay = () => (
  <div className="activity-refresh-overlay">
    <div className="refresh-spinner-small"></div>
    <span>Updating...</span>
  </div>
);

// The running work timer ticks here, so only these few characters re-render every second
// instead of the whole dashboard. `seconds` is the elapsed time at the last (re)load.
const LiveTime = ({ seconds, running }) => {
  const [extra, setExtra] = useState(0);
  useEffect(() => {
    setExtra(0);
    if (!running) return undefined;
    const startedAt = Date.now();
    const id = window.setInterval(() => setExtra(Math.floor((Date.now() - startedAt) / 1000)), 1000);
    return () => window.clearInterval(id);
  }, [seconds, running]);
  return <>{formatTime((Number(seconds) || 0) + extra)}</>;
};

const UserDashboard = () => {
  const navigate = useNavigate();

  // If the user's Job Role or company has Dynamic Dashboard Overview configured, auto open it instead of user-dashboard
  useEffect(() => {
    let isCancelled = false;

    const checkAssignedDashboard = async () => {
      try {
        let rawSidebar = accountStorage.getItem('sidebarConfig');
        let cfg = rawSidebar ? JSON.parse(rawSidebar) : null;

        // If sidebar config is not yet cached in accountStorage, fetch it immediately (with
        // company and role: without them the API answers 400).
        if (!cfg) {
          try {
            const storedUser = JSON.parse(accountStorage.getItem('user') || 'null');
            const storedCompany = JSON.parse(accountStorage.getItem('companyDetails') || 'null');
            const sidebarParams = getSidebarConfigParams(storedUser, storedCompany);
            const res = sidebarParams ? await axios.get('/sidebar/config', { params: sidebarParams }) : null;
            if (res?.data?.data) {
              cfg = saveSidebarConfig(res.data.data, storedUser?._id || storedUser?.id, sidebarParams);
            }
          } catch {
            // Keep the default landing page when the config cannot be read.
          }
        }

        if (cfg) {
          const menuItems = Array.isArray(cfg?.menuItems) ? cfg.menuItems : (Array.isArray(cfg?.items) ? cfg.items : []);
          const hasOverview = menuItems.some(item => {
            const id = String(item?.id || '').toLowerCase();
            const p = String(item?.path || '').toLowerCase();
            return id === 'dashboard-overview' || p.includes('dashboard-overview');
          });
          if (hasOverview && !isCancelled) {
            navigate('/ciisUser/dashboard-overview', { replace: true });
            return;
          }
        }

        const company = JSON.parse(accountStorage.getItem('company') || accountStorage.getItem('companyDetails') || '{}');
        const allowedPages = Array.isArray(company?.allowedPages) ? company.allowedPages : [];
        if (allowedPages.includes('dashboard-overview') && !allowedPages.includes('user-dashboard') && !isCancelled) {
          navigate('/ciisUser/dashboard-overview', { replace: true });
          return;
        }
      } catch (e) {
        console.warn('Dashboard auto-redirect note:', e);
      }
    };

    checkAssignedDashboard();
    return () => { isCancelled = true; };
  }, [navigate]);

  const initialDashboardSnapshot = useMemo(readDashboardCache, []);
  const initialActiveClock = useMemo(
    () => getActiveClockState(initialDashboardSnapshot.activeClock),
    [initialDashboardSnapshot.activeClock]
  );

  const [timer, setTimer] = useState(() => initialActiveClock
    ? Math.max(0, Math.floor((Date.now() - new Date(initialActiveClock.inTime).getTime()) / 1000))
    : 0);
  const [isRunning, setIsRunning] = useState(Boolean(initialActiveClock));
  const intervalRef = useRef(null);
  const dashboardRootRef = useRef(null);

  useEffect(() => {
    const frameId = requestAnimationFrame(() => {
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;

      let parent = dashboardRootRef.current?.parentElement;
      while (parent) {
        if (parent.scrollTop) parent.scrollTop = 0;
        parent = parent.parentElement;
      }
    });

    return () => cancelAnimationFrame(frameId);
  }, []);

  const [calendarMonth, setCalendarMonth] = useState(new Date().getMonth());
  const [calendarYear, setCalendarYear] = useState(new Date().getFullYear());
  const [selectedCalendarDate, setSelectedCalendarDate] = useState(() => new Date());

  const [attendanceData, setAttendanceData] = useState([]);
  const [breakStatus, setBreakStatus] = useState(null);
  const [leaveData, setLeaveData] = useState([]);
  const [taskActivity, setTaskActivity] = useState([]);
  const [recentTaskEvents, setRecentTaskEvents] = useState([]);


  const [holidays, setHolidays] = useState([]);
  const [holidaysLoading, setHolidaysLoading] = useState(false);

  const [loading, setLoading] = useState({
    attendance: true,
    leaves: true,
    status: true,
    jobRoles: false
  });
  const [recentActivity, setRecentActivity] = useState(() => Array.isArray(initialDashboardSnapshot.recentActivity) ? initialDashboardSnapshot.recentActivity : []);
  const activityWithBreaks = useMemo(() => {
    const breaks = (breakStatus?.breaks || []).flatMap((entry, index) => {
      const label = entry.label || entry.reason || entry.type || 'Break';
      return [
        entry.start && { id: `break-start-${index}-${entry.start}`, type: 'break', date: entry.start, title: 'Break started', subtitle: label, status: 'Started' },
        entry.end && { id: `break-end-${index}-${entry.end}`, type: 'break', date: entry.end, title: 'Break ended', subtitle: label, status: 'Ended' },
      ].filter(Boolean);
    });
    return [...recentActivity, ...breaks].sort((a, b) => new Date(b.date) - new Date(a.date));
  }, [recentActivity, breakStatus]);
  const [showAllActivities, setShowAllActivities] = useState(false);
  const [upcomingMeetings, setUpcomingMeetings] = useState([]);
  const [dashboardProjects, setDashboardProjects] = useState(() => Array.isArray(initialDashboardSnapshot.projects) ? initialDashboardSnapshot.projects : []);
  const [projectsLoading, setProjectsLoading] = useState(false);
  const [activeQuickAction, setActiveQuickAction] = useState(null);
  const [quickForm, setQuickForm] = useState({});
  const [quickSubmitting, setQuickSubmitting] = useState(false);
  const [quickLeaveReasonError, setQuickLeaveReasonError] = useState('');
  const [quickLeavePolicies, setQuickLeavePolicies] = useState([]);
  const [quickLeavePoliciesLoading, setQuickLeavePoliciesLoading] = useState(false);
  const [quickLeavePolicyError, setQuickLeavePolicyError] = useState('');
  const [quickTaskType, setQuickTaskType] = useState('personal');
  const [quickClients, setQuickClients] = useState([]);
  const [quickClientsLoading, setQuickClientsLoading] = useState(false);
  const [quickAssets, setQuickAssets] = useState([]);
  const [quickAssetsLoading, setQuickAssetsLoading] = useState(false);
  const [quickAssetOpen, setQuickAssetOpen] = useState(false);
  const [quickTeamMembers, setQuickTeamMembers] = useState([]);
  const [quickTeamLoading, setQuickTeamLoading] = useState(false);
  const [quickBranches, setQuickBranches] = useState([]);
  const [quickBranchesLoading, setQuickBranchesLoading] = useState(false);
  const [quickDepartments, setQuickDepartments] = useState([]);
  const [quickDepartmentsLoading, setQuickDepartmentsLoading] = useState(false);
  const [quickAssigneeOpen, setQuickAssigneeOpen] = useState(false);
  const WEATHER_CACHE_KEY = 'ciis_weather_cache_v1';
  const COORDS_CACHE_KEY = 'ciis_coords_cache_v1';
  const [weather, setWeather] = useState(() => {
    try {
      const raw = localStorage.getItem('ciis_weather_cache_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Date.now() - Number(parsed.timestamp || 0) < 20 * 60 * 1000 && Number.isFinite(parsed.temperature)) {
          return {
            loading: false,
            temperature: parsed.temperature,
            feelsLike: parsed.feelsLike ?? null,
            label: parsed.label || 'Current weather'
          };
        }
      }
    } catch { /* ignore cache read errors */ }
    return { loading: false, temperature: null, feelsLike: null, label: 'Weather' };
  });
  // Bumped by the "Enable location for weather" button to ask for location again (QA B16).
  const [weatherRequest, setWeatherRequest] = useState(0);
  const requestWeatherLocation = useCallback(async () => {
    try {
      const permission = await navigator.permissions?.query?.({ name: 'geolocation' });
      if (permission?.state === 'denied') {
        toast.info('Location is blocked for this site. Allow it from the lock icon in the address bar, then try again.');
        return;
      }
    } catch { /* permissions API not available: just try */ }
    setWeather(current => ({ ...current, loading: true }));
    setWeatherRequest(count => count + 1);
  }, []);
  const [focusStats, setFocusStats] = useState(() => {
    const cached = initialDashboardSnapshot.focusStats;
    if (cached?.date === getIndiaDateKey(new Date())) {
      return { ...cached, loading: false };
    }
    return { loading: true, dueToday: 0, inProgress: 0, completedToday: 0, dailyProgress: 0 };
  });
  const focusStatsRequestId = useRef(0);
  const [dashboardTaskStats, setDashboardTaskStats] = useState({ loading: false, total: 0, completed: 0, inProgress: 0, pending: 0, overdue: 0, onHold: 0 });
  const [hoveredProductivityDay, setHoveredProductivityDay] = useState(null);
  const [productivityPeriod, setProductivityPeriod] = useState('today');
  const [productivityData, setProductivityData] = useState({ loading: true, refreshing: false, error: '', score: 0, label: 'No tasks', tone: 'muted', counts: { tasks: 0, completed: 0 }, series: [] });
  const productivityRequestRef = useRef(0);
  const summaryProductivityHydratedRef = useRef(false);
  const [jobRoles, setJobRoles] = useState([]);
  const [jobRolesLoading, setJobRolesLoading] = useState(false);
  const [dashboardUser, setDashboardUser] = useState(null);

  const [showClockOutConfirm, setShowClockOutConfirm] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [attendanceMode, setAttendanceMode] = useState('normal');
  const [dashboardWidgets, setDashboardWidgets] = useState([]);
  const widgetVisible = id => dashboardWidgets.find(item => item.componentId === id)?.isEnabled !== false;
  const [showCameraModal, setShowCameraModal] = useState(false);
  const [modalMode, setModalMode] = useState(null);
  const [cameraStream, setCameraStream] = useState(null);
  const [capturedImage, setCapturedImage] = useState(null);
  const [selfieUploading, setSelfieUploading] = useState(false);
  const videoRef = useRef(null);

  const [userJoinDate, setUserJoinDate] = useState(null);
  const [formattedJoinDate, setFormattedJoinDate] = useState('');

  const upsertAttendanceRecord = useCallback((record) => {
    if (!record) return;

    const normalizedRecord = normalizeAttendanceRecord(record);
    const recordDateKey = getAttendanceRecordDateKey(normalizedRecord);

    setAttendanceData(prev => {
      const filteredRecords = prev.filter(item => getAttendanceRecordDateKey(item) !== recordDateKey);
      return [normalizedRecord, ...filteredRecords].sort((a, b) => {
        const aTime = new Date(a.date || a.inTime || a.createdAt || 0).getTime();
        const bTime = new Date(b.date || b.inTime || b.createdAt || 0).getTime();
        return bTime - aTime;
      });
    });
  }, []);
  const [initialLoadDone, setInitialLoadDone] = useState(false);


  const user = useMemo(() => {
    try {
      const userData = accountStorage.getItem('user');
      return userData ? JSON.parse(userData) : null;
    } catch {
      return null;
    }
  }, []);

  const isWorkFromHomeUser = useMemo(() => {
    const employeeType = String(dashboardUser?.employeeType || user?.employeeType || '').trim().toLowerCase();
    return ['work-from-home', 'work from home', 'wfh'].includes(employeeType);
  }, [dashboardUser?.employeeType, user?.employeeType]);

  const token = useMemo(() => accountStorage.getItem('token'), []);

  const canAssignQuickTasks = useMemo(() => {
    const roleSources = [user, dashboardUser].filter(Boolean);
    if (roleSources.some(source => source.isSuperAdmin === true || source.superAdmin === true)) return true;

    const roleValues = [
      user?.companyRole,
      user?.role,
      user?.jobRole,
      user?.userRole,
      user?.userType,
      dashboardUser?.companyRole,
      dashboardUser?.role,
      dashboardUser?.jobRole,
      dashboardUser?.userRole,
      dashboardUser?.userType,
    ].map(normalizeRoleValue);
    return roleValues.some(role => ['owner', 'company_owner', 'super_admin', 'superadmin', 'super_administrator'].includes(role));
  }, [dashboardUser, user]);

  const fetchProductivity = useCallback(async (period = productivityPeriod) => {
    if (!token) {
      setProductivityData(current => ({ ...current, loading: false }));
      return;
    }
    const requestId = ++productivityRequestRef.current;
    setProductivityData(current => ({ ...current, loading: !current.series.length, refreshing: Boolean(current.series.length), error: '' }));
    try {
      const response = await axios.get('/dashboard/productivity', {
        headers: { Authorization: `Bearer ${token}` },
        params: { period },
        timeout: 12000,
        cache: false,
      });
      if (requestId === productivityRequestRef.current) {
        const data = response.data?.data || {};
        setProductivityData({
          ...data,
          series: Array.isArray(data.series) ? data.series : [],
          loading: false,
          refreshing: false,
          error: ''
        });
      }
    } catch (error) {
      if (requestId === productivityRequestRef.current) {
        setProductivityData(current => ({
          ...current,
          loading: false,
          refreshing: false,
          error: error.response?.data?.message || 'Unable to load productivity.'
        }));
      }
    }
  }, [productivityPeriod, token]);

  useEffect(() => {
    if (!initialLoadDone) return;
    if (summaryProductivityHydratedRef.current && productivityPeriod === 'today') return;
    fetchProductivity(productivityPeriod);
  }, [fetchProductivity, initialLoadDone, productivityPeriod]);

  // Failsafe: Productivity loading state must never remain stuck indefinitely
  useEffect(() => {
    if (!productivityData.loading) return;
    const safetyTimer = window.setTimeout(() => {
      setProductivityData(current => current.loading ? { ...current, loading: false } : current);
    }, 10000);
    return () => window.clearTimeout(safetyTimer);
  }, [productivityData.loading]);

  const companyDetails = useMemo(() => {
    try {
      const details = accountStorage.getItem('companyDetails');
      return details ? JSON.parse(details) : null;
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    if (!initialLoadDone) return undefined;
    let active = true;
    const controller = new AbortController();

    const saveCachedCoords = (latitude, longitude) => {
      try {
        localStorage.setItem(COORDS_CACHE_KEY, JSON.stringify({ latitude, longitude, timestamp: Date.now() }));
      } catch { /* ignore storage quota */ }
    };

    const readCachedCoords = () => {
      try {
        const raw = localStorage.getItem(COORDS_CACHE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (
          parsed &&
          Date.now() - Number(parsed.timestamp || 0) < 24 * 60 * 60 * 1000 &&
          Number.isFinite(Number(parsed.latitude)) &&
          Number.isFinite(Number(parsed.longitude))
        ) {
          return { latitude: Number(parsed.latitude), longitude: Number(parsed.longitude) };
        }
      } catch { /* ignore cache errors */ }
      return null;
    };

    const fetchWeatherForCoords = async (latitude, longitude) => {
      const response = await fetch(
        `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&current=temperature_2m,apparent_temperature,weather_code&temperature_unit=celsius&timezone=auto`,
        { signal: controller.signal }
      );
      if (!response.ok) throw new Error('Weather request failed');
      const data = await response.json();
      const actualTemperature = Number(data.current?.temperature_2m);
      const apparentTemperature = Number(data.current?.apparent_temperature);
      if (!Number.isFinite(actualTemperature)) throw new Error('Weather response is incomplete');
      const nextWeather = {
        loading: false,
        temperature: Math.round(actualTemperature),
        feelsLike: Number.isFinite(apparentTemperature) ? Math.round(apparentTemperature) : null,
        label: getWeatherLabel(data.current?.weather_code)
      };
      try {
        localStorage.setItem(WEATHER_CACHE_KEY, JSON.stringify({ ...nextWeather, timestamp: Date.now() }));
      } catch { /* ignore storage quota */ }
      if (active) setWeather(nextWeather);
    };

    const fetchApproxCoordsFromIp = async () => {
      const providers = [
        {
          url: 'https://get.geojs.io/v1/ip/geo.json',
          parse: data => ({ latitude: Number(data?.latitude), longitude: Number(data?.longitude) })
        },
        {
          url: 'https://ipwho.is/',
          parse: data => (data?.success === false ? null : { latitude: Number(data?.latitude), longitude: Number(data?.longitude) })
        }
      ];
      for (const provider of providers) {
        try {
          const response = await fetch(provider.url, { signal: controller.signal });
          if (!response.ok) continue;
          const coords = provider.parse(await response.json());
          if (coords && Number.isFinite(coords.latitude) && Number.isFinite(coords.longitude)) {
            return coords;
          }
        } catch {
          if (controller.signal.aborted) return null;
        }
      }
      return null;
    };

    const resolveFallbackWeather = async (permissionDenied = false) => {
      if (!active) return;
      const fallbackCoords = (await fetchApproxCoordsFromIp()) || readCachedCoords();
      if (!active) return;
      if (fallbackCoords) {
        try {
          await fetchWeatherForCoords(fallbackCoords.latitude, fallbackCoords.longitude);
          return;
        } catch {
          if (active) setWeather({ loading: false, temperature: null, label: 'Weather unavailable' });
          return;
        }
      }
      setWeather({
        loading: false,
        temperature: null,
        label: permissionDenied ? 'Enable location for weather' : 'Weather unavailable'
      });
    };

    if (!navigator.geolocation) {
      resolveFallbackWeather(false);
      return () => {
        active = false;
        controller.abort();
      };
    }

    const stopLoadingTimer = window.setTimeout(() => {
      if (!active) return;
      resolveFallbackWeather(false);
    }, 12000);

    navigator.geolocation.getCurrentPosition(
      async position => {
        window.clearTimeout(stopLoadingTimer);
        if (!active) return;
        try {
          const { latitude, longitude } = position.coords;
          saveCachedCoords(latitude, longitude);
          await fetchWeatherForCoords(latitude, longitude);
        } catch {
          if (active) setWeather({ loading: false, temperature: null, label: 'Weather unavailable' });
        }
      },
      async error => {
        window.clearTimeout(stopLoadingTimer);
        if (!active) return;
        let isDenied = error?.code === 1;
        if (isDenied) {
          try {
            const permission = await navigator.permissions?.query?.({ name: 'geolocation' });
            if (permission?.state === 'granted') isDenied = false;
          } catch { /* ignore permissions API errors */ }
        }
        await resolveFallbackWeather(isDenied);
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 15 * 60 * 1000 }
    );

    return () => {
      active = false;
      window.clearTimeout(stopLoadingTimer);
      controller.abort();
    };
  }, [initialLoadDone, weatherRequest]);

  const [currentDate, setCurrentDate] = useState(() => new Date());
  const currentMonth = currentDate.getMonth();
  const currentYear = currentDate.getFullYear();
  const scheduleMonthKey = (year, month) => `${year}-${String(month + 1).padStart(2, '0')}`;
  const previousMonthDate = new Date(currentYear, currentMonth - 1, 1);
  const { isWeeklyOff } = useWeekOffSchedule([
    scheduleMonthKey(calendarYear, calendarMonth),
    scheduleMonthKey(currentYear, currentMonth),
    scheduleMonthKey(previousMonthDate.getFullYear(), previousMonthDate.getMonth()),
  ]);

  useEffect(() => {
    const refreshCurrentDate = () => setCurrentDate(new Date());
    const dateRefreshInterval = window.setInterval(refreshCurrentDate, 30000);

    return () => window.clearInterval(dateRefreshInterval);
  }, []);


  const fetchInProgress = useRef({
    attendance: false,
    leaves: false,
    status: false,
    jobRoles: false,
    holidays: false,
    taskActivity: false
  });

  const abortControllerRef = useRef(null);
  const attendanceTimeoutRef = useRef(null);
  const leavesTimeoutRef = useRef(null);
  const statusTimeoutRef = useRef(null);
  const holidaysTimeoutRef = useRef(null);
  const initialLoadRef = useRef(false);


  useEffect(() => {
    if (user?.createdAt) {
      const joinDate = new Date(user.createdAt);
      setUserJoinDate(joinDate);

      const formatted = joinDate.toLocaleDateString('en-US', {
        weekday: 'long',
        month: 'long',
        day: 'numeric',
        year: 'numeric'
      });
      setFormattedJoinDate(formatted);
    }
  }, [user?.createdAt]);

  const getCompanyId = useCallback(() => {
    return companyDetails?._id ||
      companyDetails?.id ||
      user?.company ||
      user?.companyId ||
      user?.companyDetails?._id;
  }, [companyDetails, user]);

  const isUserInCurrentCompany = useMemo(() => {
    if (!user) return false;
    if (!companyDetails) return Boolean(user.company || user.companyId || user.companyCode);

    const userCompanyCode = String(user.companyCode || user?.company?.companyCode || '').trim().toLowerCase();
    const selectedCompanyCode = String(companyDetails.companyCode || companyDetails.code || '').trim().toLowerCase();
    const userCompanyId = getValueId(user.company || user.companyId || user?.companyDetails);
    const selectedCompanyId = getValueId(companyDetails);

    if (userCompanyCode && selectedCompanyCode) return userCompanyCode === selectedCompanyCode;
    if (userCompanyId && selectedCompanyId) return userCompanyId === selectedCompanyId;
    return true;
  }, [user, companyDetails]);

  const isBeforeJoinDate = useCallback((date) => {
    if (!userJoinDate) return false;
    const compareDate = new Date(date);
    compareDate.setHours(0, 0, 0, 0);
    const joinDate = new Date(userJoinDate);
    joinDate.setHours(0, 0, 0, 0);
    return compareDate < joinDate;
  }, [userJoinDate]);

  const isMonthBeforeJoin = useCallback((year, month) => {
    if (!userJoinDate) return false;
    const joinYear = userJoinDate.getFullYear();
    const joinMonth = userJoinDate.getMonth();
    if (year < joinYear) return true;
    if (year === joinYear && month < joinMonth) return true;
    return false;
  }, [userJoinDate]);

  const cancelPendingRequests = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }

    [attendanceTimeoutRef, leavesTimeoutRef, statusTimeoutRef, holidaysTimeoutRef].forEach(ref => {
      if (ref.current) {
        clearTimeout(ref.current);
        ref.current = null;
      }
    });
  }, []);


  const fetchJobRoles = useCallback(async () => {
    if (!isUserInCurrentCompany) return [];
    if (fetchInProgress.current.jobRoles) return [];

    const companyId = getCompanyId();
    if (!companyId) return [];

    setJobRolesLoading(true);
    fetchInProgress.current.jobRoles = true;

    try {
      const response = await axios.get(`/job-roles?company=${companyId}`, {
        headers: { Authorization: `Bearer ${token}` },
        timeout: 10000
      });

      let jobRolesData = [];
      if (response.data) {
        if (Array.isArray(response.data.jobRoles)) jobRolesData = response.data.jobRoles;
        else if (Array.isArray(response.data.data)) jobRolesData = response.data.data;
        else if (Array.isArray(response.data)) jobRolesData = response.data;
      }

      const formattedJobRoles = jobRolesData.map(role => ({
        _id: role._id || role.id || role.roleId,
        roleName: role.roleName || role.name || role.jobRole || role.title || '',
        roleNumber: role.roleNumber || role.roleNo || role.code || '',
      })).filter(role => role.roleName);

      setJobRoles(formattedJobRoles);

    } catch (error) {
      console.error('Job roles fetch error:', error);
      setJobRoles([]);
    } finally {
      setJobRolesLoading(false);
      fetchInProgress.current.jobRoles = false;
    }
  }, [getCompanyId, token, isUserInCurrentCompany]);


  const fetchHolidays = useCallback(async () => {
    if (!isUserInCurrentCompany) return;
    if (fetchInProgress.current.holidays) return;

    if (holidaysTimeoutRef.current) {
      clearTimeout(holidaysTimeoutRef.current);
    }

    holidaysTimeoutRef.current = setTimeout(async () => {
      if (fetchInProgress.current.holidays) return;

      fetchInProgress.current.holidays = true;
      setHolidaysLoading(true);

      try {

        const response = await axios.get('/holidays', {
          headers: { Authorization: `Bearer ${token}` },
          timeout: 10000
        });


        if (response.data.success) {
          let holidaysData = response.data.holidays || [];


          if (userJoinDate) {
            holidaysData = holidaysData.filter(holiday =>
              !isBeforeJoinDate(new Date(holiday.date))
            );
          }

          setHolidays(holidaysData);
        }
      } catch (error) {
        console.error('Failed to load holidays:', error);
      } finally {
        setHolidaysLoading(false);
        fetchInProgress.current.holidays = false;
        holidaysTimeoutRef.current = null;
      }
    }, 300);

  }, [token, isUserInCurrentCompany, userJoinDate, isBeforeJoinDate]);


  const fetchAttendanceData = useCallback(async (force = false) => {
    if (!isUserInCurrentCompany) {
      setLoading(prev => ({ ...prev, attendance: false }));
      return;
    }
    if (!force && fetchInProgress.current.attendance) return;

    if (attendanceTimeoutRef.current) {
      clearTimeout(attendanceTimeoutRef.current);
    }

    const loadAttendance = async () => {
      if (fetchInProgress.current.attendance) return;

      fetchInProgress.current.attendance = true;
      setLoading(prev => ({ ...prev, attendance: true }));

      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }

      abortControllerRef.current = new AbortController();

      try {
        const response = await axios.get('/attendance/list', {
          headers: { Authorization: `Bearer ${token}` },
          signal: abortControllerRef.current.signal,
          timeout: 15000
        });

        let data = response.data?.data || [];

        if (userJoinDate) {
          data = data.filter(record => !isBeforeJoinDate(record.date));
        }

        const normalizedData = data.map(normalizeAttendanceRecord);
        setAttendanceData(normalizedData);


        updateRecentActivity(
          normalizedData.filter(record => record.inTime || record.outTime || record.isClockedIn),
          holidays
        );

      } catch (error) {
        if (error.name === 'AbortError' || error.code === 'ERR_CANCELED') return;
        console.error('Failed to load attendance data:', error);
      } finally {
        setLoading(prev => ({ ...prev, attendance: false }));
        fetchInProgress.current.attendance = false;
        attendanceTimeoutRef.current = null;
      }
    };

    if (force) {
      await loadAttendance();
      return;
    }

    attendanceTimeoutRef.current = setTimeout(loadAttendance, 300);

  }, [token, isUserInCurrentCompany, userJoinDate, isBeforeJoinDate, holidays]);


  const fetchLeaveData = useCallback(async () => {
    if (!isUserInCurrentCompany) {
      setLoading(prev => ({ ...prev, leaves: false }));
      return;
    }
    if (fetchInProgress.current.leaves) return;

    if (leavesTimeoutRef.current) {
      clearTimeout(leavesTimeoutRef.current);
    }

    leavesTimeoutRef.current = setTimeout(async () => {
      if (fetchInProgress.current.leaves) return;

      fetchInProgress.current.leaves = true;
      setLoading(prev => ({ ...prev, leaves: true }));

      try {
        const response = await axios.get('/leaves/status', {
          headers: { Authorization: `Bearer ${token}` },
          timeout: 10000
        });

        let leaves = response.data?.leaves || [];

        if (userJoinDate) {
          leaves = leaves.filter(leave =>
            !isBeforeJoinDate(leave.startDate) && !isBeforeJoinDate(leave.endDate)
          );
        }

        setLeaveData(leaves);

      } catch (error) {
        console.error('Failed to load leave data:', error);
      } finally {
        setLoading(prev => ({ ...prev, leaves: false }));
        fetchInProgress.current.leaves = false;
        leavesTimeoutRef.current = null;
      }
    }, 300);

  }, [token, isUserInCurrentCompany, userJoinDate, isBeforeJoinDate]);


  const fetchCurrentStatus = useCallback(async () => {
    if (!isUserInCurrentCompany) {
      setIsRunning(false);
      setLoading(prev => ({ ...prev, status: false }));
      return;
    }

    if (fetchInProgress.current.status) return;

    if (statusTimeoutRef.current) {
      clearTimeout(statusTimeoutRef.current);
    }

    statusTimeoutRef.current = setTimeout(async () => {
      if (fetchInProgress.current.status) return;

      fetchInProgress.current.status = true;
      setLoading(prev => ({ ...prev, status: true }));

      try {
        const response = await axios.get('/attendance/status', {
          headers: { Authorization: `Bearer ${token}` },
          timeout: 10000
        });

        if (isAttendanceFlagTrue(response.data?.isClockedIn)) {
          const inTime = new Date(response.data.inTime);
          if (!Number.isNaN(inTime.getTime())) {
            setTimer(Math.max(0, Math.floor((Date.now() - inTime.getTime()) / 1000)));
            setIsRunning(true);
            writeDashboardCache({
              activeClock: { inTime: inTime.toISOString(), isClockedIn: true },
            });
          } else {
            setIsRunning(false);
            setTimer(0);
            writeDashboardCache({ activeClock: null });
          }
        } else {
          setIsRunning(false);
          setTimer(0);
          writeDashboardCache({ activeClock: null });
        }

      } catch (error) {
        console.error('Failed to load status:', error);
        setIsRunning(false);
        setTimer(0);
      } finally {
        setLoading(prev => ({ ...prev, status: false }));
        fetchInProgress.current.status = false;
        statusTimeoutRef.current = null;
      }
    }, 300);

  }, [token, isUserInCurrentCompany]);

  // The attendance list persists completed breaks as `breakMinutes`; this endpoint also
  // tells us about a currently running break so the dashboard can count it live.
  const fetchBreakStatus = useCallback(async () => {
    if (!isUserInCurrentCompany) {
      setBreakStatus(null);
      return;
    }
    try {
      const response = await axios.get('/breaks/today', {
        cache: false,
        headers: { Authorization: `Bearer ${token}` },
        timeout: 10000
      });
      setBreakStatus(response.data?.success ? response.data : null);
    } catch (error) {
      // Break tracking can be disabled for a company; the attendance record remains the fallback.
      if (![401, 403, 404].includes(error?.response?.status)) console.error('Failed to load break status:', error);
      setBreakStatus(null);
    }
  }, [token, isUserInCurrentCompany]);

  const fetchRecentTaskActivity = useCallback(async () => {
    if (!isUserInCurrentCompany) return;
    if (fetchInProgress.current.taskActivity) return;

    const userId = getCurrentUserId(user);
    if (!userId) {
      setTaskActivity([]);
      setRecentTaskEvents([]);
      return;
    }

    fetchInProgress.current.taskActivity = true;

    try {
      const config = { headers: { Authorization: `Bearer ${token}` }, timeout: 30000 };
      const [tasksResult, logsResult] = await Promise.allSettled([
        axios.get(`/task/user/${userId}/all-tasks`, { ...config, params: { page: 1, limit: 50, period: 'all', scope: 'assigned' } }),
        axios.get(`/task/user-activity/${userId}`, config)
      ]);

      const tasks = tasksResult.status === 'fulfilled'
        ? pickTaskRecords(tasksResult.value.data).map(mapTaskToActivity)
        : [];
      const logsData = logsResult.status === 'fulfilled'
        ? logsResult.value.data?.logs || logsResult.value.data?.data?.logs || []
        : [];
      const logs = logsData.map(log => ({
        type: 'task',
        taskId: log.task?._id || log.task || log.taskId,
        title: log.task?.title || log.description || log.action || 'Task activity',
        date: log.createdAt || log.updatedAt,
        assignedTo: log.user?.name || user?.name || '',
        status: log.action || log.status || ''
      }));

      if (tasksResult.status === 'rejected') console.error('Failed to load user tasks:', tasksResult.reason);
      if (logsResult.status === 'rejected') console.error('Failed to load task activity logs:', logsResult.reason);

      const todayKey = new Date().toDateString();
      const isToday = activity => {
        const date = new Date(activity.date);
        return !Number.isNaN(date.getTime()) && date.toDateString() === todayKey;
      };
      const allTaskEvents = [...logs, ...tasks]
        .sort((a, b) => new Date(b.date) - new Date(a.date))
        .filter((event, index, events) => index === events.findIndex(candidate =>
          String(candidate.taskId || candidate._id || '') === String(event.taskId || event._id || '')
          && candidate.title === event.title
          && candidate.status === event.status
        ));
      const todayEvents = allTaskEvents.filter(isToday);

      setTaskActivity(tasks);
      setRecentTaskEvents(previous => {
        const combined = [...previous, ...(todayEvents.length ? todayEvents : allTaskEvents)]
          .filter(item => item.date && !Number.isNaN(new Date(item.date).getTime()))
          .sort((a, b) => new Date(b.date) - new Date(a.date));
        return combined.filter((item, index) => index === combined.findIndex(candidate =>
          String(candidate.taskId || candidate._id || '') === String(item.taskId || item._id || '') &&
          candidate.title === item.title && candidate.status === item.status
        )).slice(0, 10);
      });
    } catch (error) {
      console.error('Failed to load recent task activity:', error);
      setTaskActivity([]);
    } finally {
      fetchInProgress.current.taskActivity = false;
    }
  }, [token, isUserInCurrentCompany, user]);

  const fetchFocusStats = useCallback(async () => {
    const requestId = ++focusStatsRequestId.current;
    if (!getCurrentUserId(user) || !isUserInCurrentCompany) return;

    try {
      const date = getIndiaDateKey(new Date());
      const { data } = await axios.get('/tasks/counts', {
        headers: { Authorization: `Bearer ${token}` },
        timeout: 15000,
        noCache: true,
        params: { period: 'today', taskType: 'all', dateField: 'reportDate' }
      });
      if (focusStatsRequestId.current !== requestId) return;
      if (!data?.success || !data.stats) throw new Error('Task counts unavailable');

      const dueToday = Number(data.stats.total) || 0;
      const completedToday = Number(data.stats.completed?.count) || 0;
      const nextFocusStats = {
        date,
        loading: false,
        dueToday,
        inProgress: Number(data.stats.inProgress?.count) || 0,
        completedToday,
        dailyProgress: dueToday ? Math.floor((completedToday / dueToday) * 100) : 0
      };
      setFocusStats(nextFocusStats);
      writeDashboardCache({ focusStats: nextFocusStats });
    } catch (error) {
      if (focusStatsRequestId.current !== requestId) return;
      console.error('Failed to load dashboard focus stats:', error);
      setFocusStats(current => ({ ...current, loading: false }));
    }
  }, [isUserInCurrentCompany, token, user]);

  const fetchDashboardTaskStats = useCallback(async () => {
    const userId = getCurrentUserId(user);
    if (!userId || !isUserInCurrentCompany) {
      setDashboardTaskStats({ loading: false, total: 0, completed: 0, inProgress: 0, pending: 0, overdue: 0, onHold: 0 });
      return;
    }

    try {
      const config = { headers: { Authorization: `Bearer ${token}` }, timeout: 15000, cache: false, noCache: true };
      const allResponse = await axios.get(`/task/user/${userId}/stats`, { ...config, params: { period: 'all', scope: 'assigned', _t: Date.now() } });
      const all = allResponse.data?.statusCounts || {};
      const apiTotal = Number(all.total) || 0;
      const completed = Number(all.completed?.count) || 0;
      const inProgress = Number(all.inProgress?.count) || 0;
      const pending = Number(all.pending?.count) || 0;
      const overdue = Number(all.overdue?.count) || 0;
      const explicitOnHold = Number(all.onHold?.count ?? all.on_hold?.count ?? all.onHold ?? all.on_hold ?? 0) || 0;
      const cancelled = (Number(all.cancelled?.count) || 0) + (Number(all.rejected?.count) || 0);
      const onHold = explicitOnHold || Math.max(0, apiTotal - (completed + inProgress + pending + overdue + cancelled));
      const resolvedCounts = {
        total: Math.max(apiTotal, completed + inProgress + pending + overdue + onHold + cancelled),
        completed,
        inProgress,
        pending,
        overdue,
        onHold,
        cancelled
      };
      setDashboardTaskStats({
        loading: false,
        ...resolvedCounts
      });
    } catch (error) {
      console.error('Failed to load dashboard task stats:', error);
      setDashboardTaskStats(current => ({ ...current, loading: false }));
    }
  }, [isUserInCurrentCompany, token, user]);

  const fetchUpcomingMeetings = useCallback(async () => {
    const userId = getCurrentUserId(user);
    if (!userId || !isUserInCurrentCompany) return;
    try {
      const response = await axios.get(`/meetings/user/${userId}`, {
        params: { page: 1, limit: 5 },
        headers: { Authorization: `Bearer ${token}` },
        timeout: 15000
      });
      const records = Array.isArray(response.data)
        ? response.data
        : response.data?.data || response.data?.meetings || [];
      const now = new Date();
      const scheduled = records
        .map(meeting => ({
          ...meeting,
          scheduledAt: new Date(`${meeting.date}T${meeting.time || '00:00'}`)
        }))
        .filter(meeting => !Number.isNaN(meeting.scheduledAt.getTime()) && meeting.scheduledAt >= now && String(meeting.status || '').toLowerCase() !== 'cancelled')
        .sort((a, b) => a.scheduledAt - b.scheduledAt);
      setUpcomingMeetings(scheduled);
    } catch (error) {
      console.error('Failed to load upcoming meetings:', error);
      setUpcomingMeetings([]);
    }
  }, [user, token, isUserInCurrentCompany]);

  const fetchDashboardProjects = useCallback(async () => {
    if (!isUserInCurrentCompany) return;
    const companyCode = String(companyDetails?.companyCode || user?.companyCode || accountStorage.getItem('companyCode') || '').trim();
    if (!companyCode) {
      setDashboardProjects([]);
      return;
    }

    setProjectsLoading(true);
    try {
      const response = await axios.get('/projects', {
        params: { companyCode, page: 1, limit: 12 },
        headers: { Authorization: `Bearer ${token}` },
        timeout: 15000
      });
      const data = response.data;
      const projects = Array.isArray(data) ? data
        : data?.items || data?.projects || data?.data?.items || data?.data?.projects || (Array.isArray(data?.data) ? data.data : []);
      const nextProjects = Array.isArray(projects) ? projects : [];
      setDashboardProjects(nextProjects);
      writeDashboardCache({ projects: nextProjects });
    } catch (error) {
      console.error('Failed to load dashboard projects:', error);
    } finally {
      setProjectsLoading(false);
    }
  }, [companyDetails, isUserInCurrentCompany, token, user]);


  const updateRecentActivity = useCallback((attendance, holidayList, tasks = recentTaskEvents) => {

    const allActivities = [];
    const todayKey = new Date().toDateString();


    attendance.filter(record => {
      const recordDate = new Date(record.date || record.inTime || record.createdAt);
      return !Number.isNaN(recordDate.getTime()) && recordDate.toDateString() === todayKey;
    }).forEach(record => {
      const clockIn = record.inTime || record.checkInTime || record.clockIn || record.punchIn;
      const clockOut = record.outTime || record.checkOutTime || record.clockOut || record.punchOut;
      const isAutoOut = Boolean(
        record.clockOutMode === 'AUTO' ||
        record.isAutoClockOut ||
        record.autoClockout ||
        /auto/i.test(String(record.notes || record.remarks || record.outNote || ''))
      );
      if (clockIn) allActivities.push({ ...record, type: 'clock-in', date: clockIn, title: 'Clock In', subtitle: 'Checked in from Web', status: 'PRESENT' });
      if (clockOut) allActivities.push({
        ...record,
        type: 'clock-out',
        date: clockOut,
        title: isAutoOut ? 'Auto Clock Out' : 'Clock Out',
        subtitle: isAutoOut ? 'Auto (System)' : 'Checked out from Web',
        status: isAutoOut ? 'MISSED PUNCH' : 'PRESENT'
      });
      if (!clockIn && !clockOut) allActivities.push({ ...record, type: 'attendance', date: record.date, status: record.status, displayDate: new Date(record.date) });
    });

    holidayList.filter(holiday => {
      const holidayDate = new Date(holiday.date);
      return !Number.isNaN(holidayDate.getTime()) && holidayDate.toDateString() === todayKey;
    }).forEach(holiday => {
      allActivities.push({
        ...holiday,
        type: 'holiday',
        date: holiday.date,
        status: 'HOLIDAY',
        title: holiday.title,
        displayDate: new Date(holiday.date)
      });
    });

    tasks.forEach(task => {
      const taskDate = new Date(task.date);
      if (Number.isNaN(taskDate.getTime())) return;
      allActivities.push({
        ...task,
        type: 'task',
        date: task.date,
        status: task.status || 'pending',
        displayDate: new Date(task.date || Date.now())
      });
    });


    allActivities.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

    let hasClockIn = false;
    const deduplicatedActivities = allActivities.filter(activity => {
      if (activity.type !== 'clock-in') return true;
      if (hasClockIn) return false;
      hasClockIn = true;
      return true;
    });

    setRecentActivity(deduplicatedActivities);
    writeDashboardCache({ recentActivity: deduplicatedActivities });
  }, []);

  const fetchDashboardConfig = useCallback(async () => {
    const companyId = getCompanyId();
    if (!companyId) return;

    try {
      const response = await axios.get(`/company/${companyId}/dashboard-config`, {
        headers: { Authorization: `Bearer ${token}` }
      });

      const dashboardConfig = response.data?.dashboardConfig || [];
      const clockConfig = dashboardConfig.find(item => item.componentId === 'clock-in');
      setAttendanceMode(clockConfig?.settings?.attendanceMode || 'normal');
    } catch (err) {
      console.error("Failed to load dashboard config:", err);
      setAttendanceMode('normal');
    }
  }, [getCompanyId, token]);

  const fetchDashboardSummary = useCallback(async () => {
    if (!isUserInCurrentCompany) return false;

    try {
      setJobRolesLoading(true);
      setHolidaysLoading(true);
      setLoading(prev => ({ ...prev, attendance: true, leaves: true, status: true }));

      const response = await axios.get('/dashboard/employee-summary', {
        headers: { Authorization: `Bearer ${token}` },
        cache: false,
        timeout: 15000
      });

      const summary = response.data?.data;
      if (!response.data?.success || !summary) return false;

      const dashboardConfig = summary.dashboardConfig || [];
      setDashboardWidgets(dashboardConfig);
      const clockConfig = dashboardConfig.find(item => item.componentId === 'clock-in');
      setAttendanceMode(clockConfig?.settings?.attendanceMode || 'normal');

      const formattedJobRoles = (summary.jobRoles || []).map(role => ({
        _id: role._id || role.id || role.roleId,
        roleName: role.roleName || role.name || role.jobRole || role.title || '',
        roleNumber: role.roleNumber || role.roleNo || role.code || '',
        shiftSettings: role.shiftSettings,
        shifts: role.shifts || [],
      })).filter(role => role.roleName);
      setJobRoles(formattedJobRoles);
      if (summary.currentUser) {
        setDashboardUser(summary.currentUser);
      }

      if (summary.taskStats) {
        setDashboardTaskStats({ loading: false, ...summary.taskStats });
      }

      if (summary.productivity) {
        summaryProductivityHydratedRef.current = true;
        setProductivityData({ ...summary.productivity, loading: false, refreshing: false, error: '' });
      } else {
        summaryProductivityHydratedRef.current = false;
        setProductivityData(current => ({ ...current, loading: false }));
      }

      if (Array.isArray(summary.upcomingMeetings)) {
        setUpcomingMeetings(summary.upcomingMeetings.map(meeting => ({
          ...meeting,
          scheduledAt: new Date(meeting.scheduledAt || `${meeting.date}T${meeting.time || '00:00'}`)
        })));
      }

      if (Array.isArray(summary.projects)) {
        setDashboardProjects(summary.projects);
        writeDashboardCache({ projects: summary.projects });
      }

      let holidaysData = summary.holidays || [];
      if (userJoinDate) {
        holidaysData = holidaysData.filter(holiday => !isBeforeJoinDate(new Date(holiday.date)));
      }
      setHolidays(holidaysData);

      let attendanceRecords = (summary.attendance || []).map(normalizeAttendanceRecord);
      if (userJoinDate) {
        attendanceRecords = attendanceRecords.filter(record => !isBeforeJoinDate(record.date));
      }
      setAttendanceData(attendanceRecords);

      const activeAttendance = attendanceRecords
        .map(getActiveClockState)
        .find(Boolean);
      if (activeAttendance) {
        const inTime = new Date(activeAttendance.inTime);
        setTimer(Math.max(0, Math.floor((Date.now() - inTime.getTime()) / 1000)));
        setIsRunning(true);
        writeDashboardCache({ activeClock: activeAttendance });
      } else {
        setIsRunning(false);
        setTimer(0);
        writeDashboardCache({ activeClock: null });
      }

      let leaves = summary.leaves || [];
      if (userJoinDate) {
        leaves = leaves.filter(leave =>
          !isBeforeJoinDate(leave.startDate) && !isBeforeJoinDate(leave.endDate)
        );
      }
      setLeaveData(leaves);

      const tasks = Array.isArray(summary.recentActivity) && summary.recentActivity.length
        ? summary.recentActivity
        : (summary.recentTasks?.length ? summary.recentTasks : pickTaskRecords(summary))
          .slice(0, 8)
          .map(mapTaskToActivity);
      setTaskActivity(tasks);
      setRecentTaskEvents(tasks);
      updateRecentActivity(
        attendanceRecords.filter(record => record.inTime || record.outTime || record.isClockedIn),
        holidaysData,
        tasks
      );

      return true;
    } catch (error) {
      console.error('Dashboard summary fetch error:', error);
      return false;
    } finally {
      setJobRolesLoading(false);
      setHolidaysLoading(false);
      setLoading(prev => ({ ...prev, attendance: false, leaves: false, status: false }));
    }
  }, [isUserInCurrentCompany, token, userJoinDate, isBeforeJoinDate, updateRecentActivity]);


  useEffect(() => {
    if (initialLoadRef.current) return;
    if (!isUserInCurrentCompany) {
      return;
    }

    initialLoadRef.current = true;

    const loadData = async () => {
      cancelPendingRequests();

      try {
        const summaryLoaded = await fetchDashboardSummary();
        fetchBreakStatus();
        if (!summaryLoaded) {
          fetchCurrentStatus();
          fetchDashboardTaskStats();
          await Promise.allSettled([
            fetchDashboardConfig(),
            fetchJobRoles(),
            fetchHolidays(),
            fetchAttendanceData(true),
            fetchLeaveData(),
            fetchProductivity('today'),
            fetchDashboardProjects(),
          ]);
        }
      } catch (error) {
        console.error('Error loading dashboard data:', error);
      } finally {
        setInitialLoadDone(true);
        setProductivityData(prev => prev.loading ? { ...prev, loading: false } : prev);
        setProjectsLoading(false);
      }
    };

    loadData();

    return () => cancelPendingRequests();
  }, [fetchDashboardSummary, fetchDashboardConfig, fetchJobRoles, fetchHolidays, fetchAttendanceData, fetchLeaveData, fetchCurrentStatus, fetchBreakStatus, fetchDashboardTaskStats, fetchProductivity, fetchDashboardProjects, cancelPendingRequests, isUserInCurrentCompany]);

  useEffect(() => {
    fetchFocusStats();
    return () => { focusStatsRequestId.current += 1; };
  }, [fetchFocusStats]);

  useEffect(() => {
    if (!initialLoadDone || !isUserInCurrentCompany) return undefined;

    const timers = [];
    const idleHandle = runWhenIdle(() => {
      if (!upcomingMeetings.length) timers.push(window.setTimeout(fetchUpcomingMeetings, 600));
      if (!dashboardProjects.length) timers.push(window.setTimeout(fetchDashboardProjects, 1200));
      timers.push(window.setTimeout(fetchRecentTaskActivity, 1800));
    });

    return () => {
      cancelIdleRun(idleHandle);
      timers.forEach(timer => window.clearTimeout(timer));
    };
  }, [
    initialLoadDone,
    isUserInCurrentCompany,
    fetchUpcomingMeetings,
    fetchDashboardProjects,
    fetchRecentTaskActivity,
    upcomingMeetings.length,
    dashboardProjects.length,
    recentTaskEvents.length > 0
  ]);


  useEffect(() => {
    if (attendanceData.length > 0 || holidays.length > 0 || recentTaskEvents.length > 0) {
      updateRecentActivity(
        attendanceData.filter(record => record.inTime || record.outTime || record.isClockedIn),
        holidays,
        recentTaskEvents
      );
    }
  }, [attendanceData, holidays, recentTaskEvents, updateRecentActivity]);

  useEffect(() => {
    const handleTaskCreated = () => {
      fetchRecentTaskActivity();
      fetchFocusStats();
      fetchDashboardSummary();
    };

    window.addEventListener('ciis:task-created', handleTaskCreated);
    window.addEventListener('task:created', handleTaskCreated);
    window.addEventListener('ciis:task-updated', fetchFocusStats);
    return () => {
      window.removeEventListener('ciis:task-created', handleTaskCreated);
      window.removeEventListener('task:created', handleTaskCreated);
      window.removeEventListener('ciis:task-updated', fetchFocusStats);
    };
  }, [fetchRecentTaskActivity, fetchFocusStats, fetchDashboardSummary]);

  useEffect(() => {
    const refreshBreakStatus = () => {
      fetchBreakStatus();
      fetchAttendanceData(true);
    };
    window.addEventListener('ciis-break-updated', refreshBreakStatus);
    return () => window.removeEventListener('ciis-break-updated', refreshBreakStatus);
  }, [fetchBreakStatus, fetchAttendanceData]);



  useEffect(() => {
    if (!initialLoadDone || !isUserInCurrentCompany) return undefined;

    const syncAttendanceStatus = () => {
      if (document.visibilityState === 'visible') {
        fetchCurrentStatus();
      }
    };

    document.addEventListener('visibilitychange', syncAttendanceStatus);

    return () => {
      document.removeEventListener('visibilitychange', syncAttendanceStatus);
    };
  }, [initialLoadDone, isUserInCurrentCompany, fetchCurrentStatus]);


  useEffect(() => {
    return () => {
      cancelPendingRequests();
      if (cameraStream) {
        cameraStream.getTracks().forEach(track => track.stop());
      }
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
      }
    };
  }, [cancelPendingRequests, cameraStream]);

  const getJobRoleDisplayName = useCallback(() => {
    const directRoleName = dashboardUser?.jobRoleName || user?.jobRoleName;
    if (directRoleName) return directRoleName;

    const userJobRole = dashboardUser?.jobRole || user?.jobRole;
    if (!userJobRole) return '';
    if (typeof userJobRole === 'object' && (userJobRole?.roleName || userJobRole?.name)) {
      return userJobRole.roleName || userJobRole.name;
    }
    if (typeof userJobRole === 'string' && userJobRole && !userJobRole.match(/^[0-9a-fA-F]{24}$/)) {
      return userJobRole.charAt(0).toUpperCase() + userJobRole.slice(1);
    }
    if (jobRolesLoading) return 'Loading...';
    if (!jobRoles.length) return typeof userJobRole === 'string' ? userJobRole : '';

    const foundRole = jobRoles.find(role =>
      role._id === userJobRole ||
      role.roleNumber === userJobRole ||
      role.roleName === userJobRole ||
      role.name === userJobRole
    );

    return foundRole?.roleName || foundRole?.name || (typeof userJobRole === 'string' ? userJobRole : '');
  }, [dashboardUser?.jobRole, dashboardUser?.jobRoleName, jobRoles, jobRolesLoading, user?.jobRole, user?.jobRoleName]);

  const filteredAttendanceData = useMemo(() => {
    if (!userJoinDate) return attendanceData;
    return attendanceData.filter(record => !isBeforeJoinDate(record.date));
  }, [attendanceData, userJoinDate, isBeforeJoinDate]);

  const filteredLeaveData = useMemo(() => {
    if (!userJoinDate) return leaveData;
    return leaveData.filter(leave =>
      !isBeforeJoinDate(leave.startDate) && !isBeforeJoinDate(leave.endDate)
    );
  }, [leaveData, userJoinDate, isBeforeJoinDate]);

  const markedDates = useMemo(() => {
    return filteredAttendanceData
      .filter(record => record.status === 'PRESENT' || record.status === 'SHORT LEAVE')
      .map(getAttendanceCalendarKey)
      .filter(Boolean);
  }, [filteredAttendanceData]);

  const lateDates = useMemo(() => {
    return filteredAttendanceData
      .filter(record => record.status === 'LATE')
      .map(getAttendanceCalendarKey)
      .filter(Boolean);
  }, [filteredAttendanceData]);

  const halfDayDates = useMemo(() => {
    return filteredAttendanceData
      .filter(record => record.status === 'HALF DAY')
      .map(getAttendanceCalendarKey)
      .filter(Boolean);
  }, [filteredAttendanceData]);

  const absentDates = useMemo(() => {
    return filteredAttendanceData
      .filter(record => record.status === 'ABSENT')
      .map(getAttendanceCalendarKey)
      .filter(Boolean);
  }, [filteredAttendanceData]);

  const weekendDates = useMemo(() => {
    return filteredAttendanceData
      .filter(record => record.status === 'WEEKEND')
      .map(getAttendanceCalendarKey)
      .filter(Boolean);
  }, [filteredAttendanceData]);

  const approvedLeaveDates = useMemo(() => {
    const approved = [];

    filteredLeaveData.forEach(leave => {
      const leaveStatus = String(leave.status || '').trim().toUpperCase();
      if (leaveStatus !== 'APPROVED') return;

      const start = new Date(leave.startDate);
      const end = new Date(leave.endDate);
      start.setHours(0, 0, 0, 0);
      end.setHours(23, 59, 59, 999);
      const current = new Date(start);

      while (current <= end) {
        if (!isBeforeJoinDate(current)) {
          const key = `${current.getFullYear()}-${current.getMonth()}-${current.getDate()}`;
          approved.push(key);
        }
        current.setDate(current.getDate() + 1);
      }
    });

    return [...new Set(approved)];
  }, [filteredLeaveData, isBeforeJoinDate]);

  const leaveDateSet = useMemo(() => new Set(approvedLeaveDates), [approvedLeaveDates]);
  const absentDateSet = useMemo(() => new Set(absentDates), [absentDates]);


  const holidayDates = useMemo(() => {
    return holidays.map(holiday => {
      const date = new Date(holiday.date);
      return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
    });
  }, [holidays]);
  const holidayDateSet = useMemo(() => new Set(holidayDates), [holidayDates]);


  const holidayTitles = useMemo(() => {
    const map = {};
    holidays.forEach(holiday => {
      const date = new Date(holiday.date);
      const key = `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
      map[key] = holiday.title;
    });
    return map;
  }, [holidays]);

  const resolveDayStatus = useCallback((year, month, day) => {
    if (!day) return null;

    const dateObj = new Date(year, month, day);
    const key = `${year}-${month}-${day}`;
    const scheduledOff = isWeeklyOff(`${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`);
    const isWeekend = scheduledOff ?? isConfiguredWeekend(dateObj, getDepartmentSettings(dashboardUser, user));

    if (holidayDateSet.has(key)) return "holiday";
    if (isBeforeJoinDate(dateObj)) return "before-join";
    if (((scheduledOff === null && weekendDates.includes(key)) || isWeekend) && !lateDates.includes(key) && !halfDayDates.includes(key) && !markedDates.includes(key)) return "weekend";
    if (lateDates.includes(key)) return "late";
    if (halfDayDates.includes(key)) return "halfday";
    if (markedDates.includes(key)) return "present";
    if (leaveDateSet.has(key)) return "leave";
    if (absentDateSet.has(key)) return "absent";
    if (loading.attendance) return null;

    const todayStart = new Date(currentDate);
    todayStart.setHours(0, 0, 0, 0);
    if (dateObj < todayStart) return "absent";

    return null;
  }, [currentDate, isBeforeJoinDate, markedDates, lateDates, halfDayDates, leaveDateSet, absentDateSet, holidayDateSet, weekendDates, dashboardUser, user, loading.attendance, isWeeklyOff]);

  const { monthlyStats, previousMonthlyStats, previousMonthLabel } = useMemo(() => {
    const calculateMonth = (year, month, maxDay = null) => {
      const daysInMonth = new Date(year, month + 1, 0).getDate();
      const limitDay = maxDay ? Math.min(daysInMonth, maxDay) : daysInMonth;
      let presentDays = 0;
      let lateDays = 0;
      let halfDays = 0;
      let absentDays = 0;
      let leavesTaken = 0;

      for (let day = 1; day <= limitDay; day += 1) {
        const status = resolveDayStatus(year, month, day);
        if (status === 'present') presentDays += 1;
        else if (status === 'late') lateDays += 1;
        else if (status === 'halfday') halfDays += 1;
        else if (status === 'leave') leavesTaken += 1;
        else if (status === 'absent') absentDays += 1;
      }

      return {
        presentDays,
        lateDays,
        halfDays,
        absentDays,
        leavesTaken
      };
    };

    const previousDate = new Date(currentYear, currentMonth - 1, 1);
    return {
      monthlyStats: calculateMonth(currentYear, currentMonth),
      previousMonthlyStats: calculateMonth(previousDate.getFullYear(), previousDate.getMonth(), currentDate.getDate()),
      previousMonthLabel: previousDate.toLocaleDateString('en-US', { month: 'short' })
    };
  }, [resolveDayStatus, currentMonth, currentYear, currentDate]);

  const getMonthlyChange = useCallback((currentValue, previousValue) => {
    if (!previousValue) return currentValue ? 100 : 0;
    return Math.round(((currentValue - previousValue) / previousValue) * 100);
  }, []);


  const getDayStatus = useCallback((day) => {
    return resolveDayStatus(calendarYear, calendarMonth, day);
  }, [resolveDayStatus, calendarYear, calendarMonth]);

  const isToday = useCallback((day) => {
    return day === currentDate.getDate() &&
      calendarMonth === currentDate.getMonth() &&
      calendarYear === currentDate.getFullYear();
  }, [currentDate, calendarMonth, calendarYear]);

  const isSelectedDay = useCallback((day) => {
    if (!day || !selectedCalendarDate) return false;
    return day === selectedCalendarDate.getDate() &&
      calendarMonth === selectedCalendarDate.getMonth() &&
      calendarYear === selectedCalendarDate.getFullYear();
  }, [selectedCalendarDate, calendarMonth, calendarYear]);


  const getDayIcon = useCallback((day) => {
    const status = getDayStatus(day);
    switch (status) {
      case 'holiday': return '🎉';
      case 'present': return '✓';
      case 'late': return 'L';
      case 'halfday': return '½';
      case 'leave': return 'L';
      case 'absent': return 'A';
      case 'weekend': return '⚭';
      default: return '';
    }
  }, [getDayStatus]);

  const getCoordinates = () => {
    return new Promise((resolve) => {
      if (!navigator.geolocation) {
        resolve({ error: "Geolocation is not supported by your browser." });
        return;
      }

      const onSuccess = (position) => {
        resolve({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude
        });
      };

      navigator.geolocation.getCurrentPosition(
        onSuccess,
        (error) => {
          if (error?.code === 2 || error?.code === 3) {
            navigator.geolocation.getCurrentPosition(
              onSuccess,
              (fallbackError) => resolve({ error: fallbackError.message }),
              { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 }
            );
            return;
          }
          resolve({ error: error.message });
        },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
      );
    });
  };

  const stopCamera = () => {
    if (cameraStream) {
      cameraStream.getTracks().forEach(track => track.stop());
      setCameraStream(null);
    }
  };

  const startCamera = async () => {
    try {
      setCapturedImage(null);
      const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 400, height: 300 } });
      setCameraStream(stream);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
    } catch (err) {
      console.error("Camera access error:", err);
      toast.error("Unable to access camera. Please check permissions.");
    }
  };

  const capturePhoto = () => {
    if (!videoRef.current) return;
    const canvas = document.createElement('canvas');
    canvas.width = 400;
    canvas.height = 300;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);
    setCapturedImage(canvas.toDataURL('image/jpeg'));
    stopCamera();
  };

  const uploadSelfie = async (dataUrl) => {
    try {
      setSelfieUploading(true);
      const res = await fetch(dataUrl);
      const blob = await res.blob();
      const formData = new FormData();
      formData.append('selfie', blob, 'selfie.jpg');

      const uploadRes = await axios.post('/attendance/upload-selfie', formData, {
        headers: {
          'Content-Type': 'multipart/form-data',
          Authorization: `Bearer ${token}`
        }
      });

      if (uploadRes.data.success) return uploadRes.data.selfieUrl;
      throw new Error("Selfie upload failed");
    } catch (err) {
      console.error(err);
      toast.error("Failed to upload image. Please try again.");
      return null;
    } finally {
      setSelfieUploading(false);
    }
  };

  const handleCancelCameraModal = () => {
    stopCamera();
    setShowCameraModal(false);
    setCapturedImage(null);
    setModalMode(null);
  };

  const buildAttendancePayload = async (selfieUrl = null) => {
    const payload = {};
    if (selfieUrl) payload.selfieUrl = selfieUrl;

    if ((attendanceMode === 'location' || attendanceMode === 'both') && !isWorkFromHomeUser) {
      toast.info("Fetching location...");
      const coords = await getCoordinates();
      if (coords.error) {
        toast.error(`Location error: ${coords.error}`);
        return null;
      }
      payload.latitude = coords.latitude;
      payload.longitude = coords.longitude;
      if (coords.accuracy) payload.accuracy = coords.accuracy;

      try {
        const placeName = await getPlaceNameFromCoords(coords.latitude, coords.longitude);
        if (placeName) {
          payload.placeName = placeName;
          payload.address = placeName;
        }
      } catch (e) {}
    }

    return payload;
  };

  const handleIn = async (payload = {}) => {
    if (!isUserInCurrentCompany || isProcessing) return;

    setIsProcessing(true);
    try {
      await axios.post('/attendance/in', payload, {
        headers: { Authorization: `Bearer ${token}` },
        timeout: 10000
      });

      setIsRunning(true);
      const clockedInAt = new Date();
      setTimer(0);
      writeDashboardCache({
        activeClock: { inTime: clockedInAt.toISOString(), isClockedIn: true },
      });
      upsertAttendanceRecord({
        date: clockedInAt.toISOString(),
        inTime: clockedInAt.toISOString(),
        outTime: null,
        totalTime: '00:00:00',
        isClockedIn: true,
        status: 'PRESENT'
      });
      window.dispatchEvent(new Event('ciis-attendance-updated'));
      toast.success('Clocked in successfully!');

      setTimeout(() => {
        fetchCurrentStatus();
        fetchAttendanceData(true);
      }, 500);

    } catch (error) {
      toast.error(error.response?.data?.message || 'Clock-in failed');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleClockOut = async (payload = {}) => {
    if (!isUserInCurrentCompany || isProcessing) return;

    setIsProcessing(true);
    try {
      const response = await axios.post("/attendance/out", payload, {
        headers: { Authorization: `Bearer ${token}` },
        timeout: 10000
      });

      const attendanceRecord = response?.data?.data || response?.data?.attendance || response?.data || null;
      if (attendanceRecord) {
        upsertAttendanceRecord(attendanceRecord);
      }

      setIsRunning(false);
      setTimer(0);
      writeDashboardCache({ activeClock: null });
      setShowClockOutConfirm(false);
      window.dispatchEvent(new Event('ciis-attendance-updated'));
      window.dispatchEvent(new Event('ciis-break-updated'));
      toast.success("Clocked out successfully!");

      setTimeout(() => {
        fetchCurrentStatus();
        fetchBreakStatus();
        fetchAttendanceData(true);
      }, 500);

    } catch (error) {
      toast.error(error.response?.data?.message || "Clock-out failed");
    } finally {
      setIsProcessing(false);
    }
  };

  const runAttendanceFlow = async (mode, selfieUrl = null) => {
    const payload = await buildAttendancePayload(selfieUrl);
    if (!payload) return;

    if (mode === 'in') {
      await handleIn(payload);
    } else {
      await handleClockOut(payload);
    }

    setShowCameraModal(false);
    setCapturedImage(null);
    setModalMode(null);
  };

  const handleActionClick = (mode) => {
    setModalMode(mode);
    if (mode === 'out') setShowClockOutConfirm(false);

    if (attendanceMode === 'image' || attendanceMode === 'both') {
      setShowCameraModal(true);
      setTimeout(() => startCamera(), 100);
      return;
    }

    runAttendanceFlow(mode);
  };

  const handleConfirmCaptured = async () => {
    if (!capturedImage) return;
    const selfieUrl = await uploadSelfie(capturedImage);
    if (!selfieUrl) return;
    await runAttendanceFlow(modalMode, selfieUrl);
  };

  const handlePrevMonth = useCallback(() => {
    if (calendarMonth === 0) {
      const prevYear = calendarYear - 1;
      if (isMonthBeforeJoin(prevYear, 11)) {
        toast.info('Cannot view months before your joining date');
        return;
      }
      setCalendarYear(prevYear);
      setCalendarMonth(11);
    } else {
      if (isMonthBeforeJoin(calendarYear, calendarMonth - 1)) {
        toast.info('Cannot view months before your joining date');
        return;
      }
      setCalendarMonth(prev => prev - 1);
    }
  }, [calendarMonth, calendarYear, isMonthBeforeJoin]);

  const handleNextMonth = useCallback(() => {
    if (calendarMonth === 11) {
      setCalendarYear(prev => prev + 1);
      setCalendarMonth(0);
    } else {
      setCalendarMonth(prev => prev + 1);
    }
  }, [calendarMonth]);

  const resetToCurrentMonth = useCallback(() => {
    setCalendarMonth(currentDate.getMonth());
    setCalendarYear(currentDate.getFullYear());
    setSelectedCalendarDate(new Date(currentDate));
  }, [currentDate]);

  const handleRefresh = useCallback(() => {
    if (loading.attendance) return;
    fetchAttendanceData(true);
    fetchRecentTaskActivity();
    fetchFocusStats();
    fetchDashboardTaskStats();
  }, [loading.attendance, fetchAttendanceData, fetchRecentTaskActivity, fetchFocusStats, fetchDashboardTaskStats]);

  const getStatusColor = useCallback((status) => {
    switch (status) {
      case 'PRESENT': return 'status-present';
      case 'LATE': return 'status-late';
      case 'HALF DAY': return 'status-halfday';
      case 'ABSENT': return 'status-absent';
      case 'HOLIDAY': return 'status-holiday';
      default: return 'status-default';
    }
  }, []);

  const calendarDays = useMemo(() => getCalendarGrid(calendarYear, calendarMonth), [calendarYear, calendarMonth]);
  const isMobile = useIsMobile(1200);
  // Phones and tablets (up to 1023px) get the app-style dashboard below.
  // 1024-1200px keeps the existing compact layout; desktop is unchanged.
  const isAppView = useIsMobile(1023);
  const shouldBlockMobileDashboard = false;
  const displayUser = dashboardUser || user;
  const dashboardShift = displayUser?.shift || null;
  const dashboardShiftLabel = dashboardShift?.shiftName || displayUser?.shiftName || '';
  const dashboardShiftTime = dashboardShift?.shiftStart && dashboardShift?.shiftEnd
    ? `${dashboardShift.shiftStart} - ${dashboardShift.shiftEnd}`
    : '';
  const userJobRoleDisplay = getJobRoleDisplayName();

  const taskSummary = useMemo(() => {
    const completed = Number(dashboardTaskStats.completed) || 0;
    const inProgress = Number(dashboardTaskStats.inProgress) || 0;
    const pending = Number(dashboardTaskStats.pending) || 0;
    const overdue = Number(dashboardTaskStats.overdue) || 0;
    const rawOnHold = Number(dashboardTaskStats.onHold ?? dashboardTaskStats.on_hold ?? 0) || 0;
    const cancelled = Number(dashboardTaskStats.cancelled) || 0;
    const apiTotal = Number(dashboardTaskStats.total) || 0;
    const onHold = rawOnHold || Math.max(0, apiTotal - (completed + inProgress + pending + overdue + cancelled));
    const total = Math.max(apiTotal, completed + inProgress + pending + overdue + onHold + cancelled);
    return {
      total,
      completed,
      inProgress,
      pending,
      overdue,
      onHold,
      cancelled
    };
  }, [dashboardTaskStats]);

  const taskDonutGradient = useMemo(() => {
    if (!taskSummary.total) {
      return 'conic-gradient(#edf0f6 0deg 360deg)';
    }
    const doneDeg = (taskSummary.completed / taskSummary.total) * 360;
    const inProgressDeg = doneDeg + (taskSummary.inProgress / taskSummary.total) * 360;
    const pendingDeg = inProgressDeg + (taskSummary.pending / taskSummary.total) * 360;
    const onHoldDeg = pendingDeg + (taskSummary.onHold / taskSummary.total) * 360;
    const overdueDeg = onHoldDeg + (taskSummary.overdue / taskSummary.total) * 360;
    return `conic-gradient(#19b978 0deg ${doneDeg}deg, #4b8ff0 ${doneDeg}deg ${inProgressDeg}deg, #f6aa2c ${inProgressDeg}deg ${pendingDeg}deg, #8b5cf6 ${pendingDeg}deg ${onHoldDeg}deg, #ef496d ${onHoldDeg}deg ${overdueDeg}deg, #94a3b8 ${overdueDeg}deg 360deg)`;
  }, [taskSummary]);

  const productivityScore = productivityData.score || 0;
  const productivityLabel = productivityData.label || 'No tasks';
  const productivityTone = productivityData.tone || 'muted';

  const todayAttendance = useMemo(() => {
    if (loading.attendance) return null;
    const todayKey = getIndiaDateKey();
    return attendanceData.find(record => getAttendanceRecordDateKey(record) === todayKey) || null;
  }, [attendanceData, loading.attendance, currentDate]);

  const isClockedOutToday = Boolean(todayAttendance?.outTime && (todayAttendance?.inTime || todayAttendance?.checkIn));
  const isWorkingToday = Boolean(isRunning || (todayAttendance?.inTime && !todayAttendance?.outTime));
  const todayCalendarStatus = resolveDayStatus(currentYear, currentMonth, currentDate.getDate());
  const isWeekendOrHolidayToday = Boolean(
    holidayDateSet.has(`${currentYear}-${currentMonth}-${currentDate.getDate()}`) ||
    ['weekend', 'holiday', 'leave'].includes(todayCalendarStatus)
  );
  const hasTodayAttendance = Boolean(todayAttendance);
  // Daily progress is only meaningful on a working day: on leave or absent there is nothing to track.
  const awayTodayLabel = todayCalendarStatus === 'leave' ? 'On leave today' : todayCalendarStatus === 'absent' ? 'Absent today' : '';
  const dailyProgressValue = awayTodayLabel ? 0 : Math.max(0, Math.min(100, focusStats.dailyProgress));
  const dailyProgressText = focusStats.loading ? '—' : awayTodayLabel ? '—' : `${dailyProgressValue}%`;
  const dailyProgressNote = focusStats.loading
    ? 'Loading…'
    : awayTodayLabel || (focusStats.dueToday ? getDailyProgressMessage(dailyProgressValue) : 'No tasks today');
  const totalWorkingDisplay = isRunning
    ? <LiveTime seconds={timer} running />
    : formatTotalTimeValue(todayAttendance?.totalTime) || '00:00:00';
  const displayTimer = isRunning ? timer : getTotalTimeSeconds(todayAttendance?.totalTime);
  const recordedBreakSeconds = getTrackedBreakSeconds(todayAttendance);
  const activeBreakStartedAt = breakStatus?.onBreak ? new Date(breakStatus?.runningBreak?.start).getTime() : NaN;
  const activeBreakSeconds = Number.isFinite(activeBreakStartedAt)
    ? Math.max(0, Math.floor((Date.now() - activeBreakStartedAt) / 1000))
    : 0;
  const breakSeconds = breakStatus
    ? Math.max(0, Math.round(Number(breakStatus.breakMinutes) || 0) * 60) + activeBreakSeconds
    : recordedBreakSeconds;

  const isSelectedDateToday = useMemo(
    () => getIndiaDateKey(selectedCalendarDate) === getIndiaDateKey(currentDate),
    [selectedCalendarDate, currentDate]
  );

  const selectedDateAttendance = useMemo(() => {
    if (loading.attendance || !selectedCalendarDate) return null;
    const targetKey = getIndiaDateKey(selectedCalendarDate);
    return attendanceData.find(record => getAttendanceRecordDateKey(record) === targetKey) || null;
  }, [attendanceData, loading.attendance, selectedCalendarDate]);

  const selectedDateStatusMeta = useMemo(() => {
    if (loading.attendance) return { label: 'Loading…', className: 'pending' };
    if (!selectedCalendarDate) return getAttendanceStatusMeta(todayAttendance?.status);
    const resolved = resolveDayStatus(
      selectedCalendarDate.getFullYear(),
      selectedCalendarDate.getMonth(),
      selectedCalendarDate.getDate()
    );
    const statusFromDay = {
      holiday: 'HOLIDAY',
      'before-join': 'BEFORE JOINING',
      weekend: 'WEEKEND',
      leave: 'LEAVE',
      late: 'LATE',
      halfday: 'HALF DAY',
      present: 'PRESENT',
      absent: 'ABSENT'
    }[resolved];
    return getAttendanceStatusMeta(statusFromDay || selectedDateAttendance?.status);
  }, [loading.attendance, selectedCalendarDate, resolveDayStatus, selectedDateAttendance, todayAttendance]);

  const productivityTrend = useMemo(() => (productivityData.series || []).map((item, index, series) => {
    const scoreVal = Number(item.score) || 0;
    return {
      ...item,
      date: new Date(item.date),
      total: item.counts?.tasks || 0,
      completed: item.counts?.completed || 0,
      attendanceScore: item.breakdown?.attendance,
      x: series.length === 1 ? 170 : 12 + index * (316 / (series.length - 1)),
      y: scoreVal === 0 ? 116 : Math.round(116 - (scoreVal * 1.04))
    };
  }), [productivityData.series]);

  const productivityAxisLabels = useMemo(() => {
    if (productivityData.granularity === 'monthly') return productivityTrend;
    const step = Math.max(1, Math.ceil(productivityTrend.length / 7));
    return productivityTrend.filter((item, index) => index === 0 || index === productivityTrend.length - 1 || index % step === 0);
  }, [productivityData.granularity, productivityTrend]);

  const topProjects = useMemo(() => dashboardProjects.map(project => {
    const tasks = Array.isArray(project.tasks) ? project.tasks : [];
    const completed = tasks.filter(task => {
      const status = String(task.userStatus || task.overallStatus || task.status || '').toLowerCase();
      return status.includes('complete') || status === 'done';
    }).length;
    // Past its end date and not finished = overdue, even if the stored status still says "active" (QA B12).
    const endDate = project.endDate ? new Date(project.endDate) : null;
    const storedStatus = String(project.status || '').toLowerCase();
    const finished = ['completed', 'done', 'finished', 'cancelled'].includes(storedStatus) || (tasks.length > 0 && completed === tasks.length);
    const endOfEndDate = endDate && !Number.isNaN(endDate.getTime()) ? new Date(endDate.getFullYear(), endDate.getMonth(), endDate.getDate(), 23, 59, 59, 999) : null;
    return {
      ...project,
      taskCount: tasks.length,
      progress: tasks.length ? Math.round((completed / tasks.length) * 100) : 0,
      isOverdue: Boolean(endOfEndDate && endOfEndDate < new Date() && !finished)
    };
  }).sort((a, b) => {
    const progressDifference = b.progress - a.progress;
    if (progressDifference) return progressDifference;
    const aName = String(a.projectName || a.name || a.title || '');
    const bName = String(b.projectName || b.name || b.title || '');
    return aName.localeCompare(bName, undefined, { sensitivity: 'base' });
  }).slice(0, 6), [dashboardProjects]);

  const quickActions = [
    { label: 'New Task', icon: <CirclePlus />, tone: 'purple', fields: [['title', 'Task title', 'text'], ['description', 'Description', 'textarea'], ['dueDateTime', 'Due date', 'datetime-local']] },
    { label: 'Apply Leave', icon: <Umbrella />, tone: 'green', fields: [['type', 'Leave type', 'select'], ['startDate', 'Start date', 'date'], ['endDate', 'End date', 'date'], ['reason', 'Reason', 'textarea']] },
    { label: 'Request Asset', icon: <BriefcaseBusiness />, tone: 'orange', fields: [['assetId', 'Asset ID', 'text'], ['reason', 'Reason', 'textarea']] },
    { label: 'Add Client', icon: <UserPlus />, tone: 'blue', fields: [['client', 'Client name', 'text'], ['company', 'Company', 'text'], ['email', 'Email', 'email'], ['phone', 'Phone', 'tel']] },
    { label: 'New Project', icon: <Folder />, tone: 'purple', fields: [['projectName', 'Project name', 'text'], ['description', 'Description', 'textarea'], ['startDate', 'Start date', 'date'], ['endDate', 'End date', 'date']] },
    { label: 'Meetings', icon: <CalendarDays />, tone: 'red', fields: [] },
    { label: 'My Attendance', icon: <ClipboardCheck />, tone: 'green', route: '/ciisUser/attendance', fields: [] },
    { label: 'My Notes', icon: <NotebookPen />, tone: 'blue', fields: null },
    { label: 'Timesheet', icon: <Clock3 />, tone: 'green', fields: null },
  ];

  const enabledQuickActionLabels = ['New Task', 'Apply Leave', 'Request Asset', 'Meetings', 'My Attendance', 'My Notes'];
  // Actions without a form ("coming soon", e.g. My Notes) are hidden until they work (QA B19).
  const visibleQuickActions = quickActions.filter(action => enabledQuickActionLabels.includes(action.label) && action.fields);
  const selectedQuickLeavePolicy = useMemo(
    () => quickLeavePolicies.find(policy => String(policy?.leaveType || '').trim() === quickForm.type) || null,
    [quickForm.type, quickLeavePolicies]
  );
  const quickLeaveChoices = quickLeavePolicies.length
    ? quickLeavePolicies.map(policy => ({
        type: String(policy?.leaveType || '').trim(),
        hint: policy?.policyName || policy?.payType || 'Leave policy',
        policy,
      })).filter(choice => choice.type)
    : [
        { type: 'Casual', hint: 'Personal work' },
        { type: 'Sick', hint: 'Health & recovery' },
        { type: 'Paid', hint: 'Paid time off' },
        { type: 'Unpaid', hint: 'Unpaid leave' },
      ];

  const openQuickAction = action => {
    if (action.route) {
      navigate(action.route);
      return;
    }
    setActiveQuickAction(action);
    setQuickLeaveReasonError('');
    if (action.label === 'New Task') {
      setQuickTaskType('personal');
      setQuickForm({ priority: 'medium' });
      return;
    }
    setQuickForm(action.label === 'Apply Leave' ? { type: 'Casual' } : action.label === 'Timesheet' ? { date: new Date().toISOString().slice(0, 10) } : {});
  };

  useEffect(() => {
    if (activeQuickAction?.label !== 'Apply Leave') return;
    let active = true;
    const loadQuickLeavePolicies = async () => {
      setQuickLeavePoliciesLoading(true);
      setQuickLeavePolicyError('');
      try {
        const response = await axios.get('/leave-policies/applicable', {
          _skipErrorNotify: true,
          cache: false,
          noCache: true,
        });
        const policies = Array.isArray(response?.data?.policies) ? response.data.policies : [];
        if (!active) return;
        setQuickLeavePolicies(policies);
        const availableTypes = policies.map(policy => String(policy?.leaveType || '').trim()).filter(Boolean);
        if (availableTypes.length) {
          setQuickForm(current => ({
            ...current,
            type: availableTypes.includes(current.type) ? current.type : availableTypes[0],
          }));
        } else if (response?.data?.hasConfiguredPolicies) {
          setQuickLeavePolicyError('No leave policy is assigned to your department and job role.');
        }
      } catch (error) {
        console.error('Failed to load quick leave policies:', error);
        if (active) setQuickLeavePolicyError('Unable to load leave balance. Please try again.');
      } finally {
        if (active) setQuickLeavePoliciesLoading(false);
      }
    };
    loadQuickLeavePolicies();
    return () => { active = false; };
  }, [activeQuickAction]);

  useEffect(() => {
    if (activeQuickAction?.label !== 'New Task' || quickTaskType !== 'client' || quickClients.length) return;
    let active = true;
    const loadClients = async () => {
      setQuickClientsLoading(true);
      try {
        const companyCode = companyDetails?.companyCode || user?.companyCode || accountStorage.getItem('companyCode');
        const response = await axios.get('/clientsservice', { params: { companyCode, limit: 500 } });
        const rows = Array.isArray(response.data?.data) ? response.data.data
          : Array.isArray(response.data?.clients) ? response.data.clients
            : Array.isArray(response.data) ? response.data : [];
        if (active) setQuickClients(rows.filter(Boolean));
      } catch (error) {
        console.error('Failed to load clients for quick task:', error);
        if (active) {
          setQuickClients([]);
          toast.error('Unable to load clients');
        }
      } finally {
        if (active) setQuickClientsLoading(false);
      }
    };
    loadClients();
    return () => { active = false; };
  }, [activeQuickAction, companyDetails, quickClients.length, quickTaskType, user]);

  useEffect(() => {
    if (activeQuickAction?.label !== 'Request Asset') return;
    let active = true;
    const loadAssets = async () => {
      setQuickAssetsLoading(true);
      try {
        let response;
        try {
          response = await axios.get('/asset-requests/available', {
            headers: token ? { Authorization: `Bearer ${token}` } : {}
          });
        } catch (err) {
          if (err.response?.status === 404 || err.response?.status === 403) {
            response = await axios.get('/company-assets', {
              headers: token ? { Authorization: `Bearer ${token}` } : {}
            });
          } else {
            throw err;
          }
        }
        const rows = Array.isArray(response?.data?.assets) ? response.data.assets
          : Array.isArray(response?.data?.data) ? response.data.data
            : Array.isArray(response?.data) ? response.data : [];
        if (active) {
          setQuickAssets(rows.filter(asset => asset.quantity === undefined || asset.quantity === null || Number(asset.quantity) > 0 || String(asset.status || '').toLowerCase() === 'available'));
        }
      } catch (error) {
        console.error('Failed to load company assets:', error);
        if (active) {
          setQuickAssets([]);
          toast.error('Unable to load available assets');
        }
      } finally {
        if (active) setQuickAssetsLoading(false);
      }
    };
    loadAssets();
    return () => { active = false; };
  }, [activeQuickAction, token]);

  useEffect(() => {
    if (activeQuickAction?.label !== 'New Task' || quickTaskType !== 'assigned' || !canAssignQuickTasks) return;
    let active = true;
    const loadBranches = async () => {
      const companyId = getValueId(user?.company || user?.companyId || companyDetails?._id || companyDetails?.id);
      if (!companyId) {
        setQuickBranches([]);
        return toast.error('Company information is missing');
      }
      setQuickBranchesLoading(true);
      try {
        const response = await axios.get(`/branches/company/${companyId}`);
        const rows = response.data?.branches || response.data?.data || [];
        if (active) setQuickBranches(Array.isArray(rows) ? rows.filter(Boolean) : []);
      } catch (error) {
        console.error('Failed to load branches for quick task:', error);
        if (active) setQuickBranches([]);
        toast.error('Unable to load branches');
      } finally {
        if (active) setQuickBranchesLoading(false);
      }
    };
    loadBranches();
    return () => { active = false; };
  }, [activeQuickAction, canAssignQuickTasks, companyDetails, quickTaskType, user]);

  useEffect(() => {
    if (activeQuickAction?.label !== 'New Task' || quickTaskType !== 'assigned' || !quickForm.branchId) {
      setQuickDepartments([]);
      return;
    }
    let active = true;
    const loadDepartments = async () => {
      setQuickDepartmentsLoading(true);
      try {
        const companyId = getValueId(user?.company || user?.companyId || companyDetails?._id || companyDetails?.id);
        const response = await axios.get('/departments', { params: { company: companyId || undefined, branch: quickForm.branchId } });
        const rows = response.data?.departments || response.data?.data || [];
        if (active) setQuickDepartments(Array.isArray(rows) ? rows.filter(Boolean) : []);
      } catch (error) {
        console.error('Failed to load departments for quick task:', error);
        if (active) setQuickDepartments([]);
        toast.error('Unable to load departments');
      } finally {
        if (active) setQuickDepartmentsLoading(false);
      }
    };
    loadDepartments();
    return () => { active = false; };
  }, [activeQuickAction, companyDetails, quickForm.branchId, quickTaskType, user]);

  useEffect(() => {
    const needsTeamMembers = activeQuickAction?.label === 'Add Client'
      || (activeQuickAction?.label === 'New Task' && quickTaskType === 'assigned' && canAssignQuickTasks && quickForm.branchId && quickForm.departmentId);
    if (!needsTeamMembers) return;
    let active = true;
    const loadTeam = async () => {
      setQuickTeamLoading(true);
      try {
        const response = await axios.get('/users/company-users', {
          headers: { Authorization: `Bearer ${token}` },
          params: quickTaskType === 'assigned' ? { branchId: quickForm.branchId } : undefined
        });
        const data = response.data;
        const rows = Array.isArray(data) ? data
          : Array.isArray(data?.users) ? data.users
            : Array.isArray(data?.data) ? data.data
              : Array.isArray(data?.message?.users) ? data.message.users : [];
        const activeMembers = rows.filter(member => member && member.isActive !== false);
        const filteredMembers = quickTaskType === 'assigned'
          ? activeMembers.filter(member => getValueId(member.department || member.departmentId) === String(quickForm.departmentId))
          : activeMembers;
        if (active) setQuickTeamMembers(filteredMembers);
      } catch (error) {
        console.error('Failed to load team members for client:', error);
        if (active) {
          setQuickTeamMembers([]);
          toast.error('Unable to load team members');
        }
      } finally {
        if (active) setQuickTeamLoading(false);
      }
    };
    loadTeam();
    return () => { active = false; };
  }, [activeQuickAction, canAssignQuickTasks, quickForm.branchId, quickForm.departmentId, quickTaskType, token]);

  const submitQuickAction = async event => {
    event.preventDefault();
    if (!activeQuickAction) return;
    const trimmedLeaveReason = activeQuickAction.label === 'Apply Leave'
      ? String(quickForm.reason || '').trim()
      : '';
    if (activeQuickAction.label === 'Apply Leave' && trimmedLeaveReason.length < 20) {
      setQuickLeaveReasonError('Please enter at least 20 characters.');
      return;
    }
    const requiredFields = activeQuickAction.label === 'Add Client'
      ? ['client', 'company', 'city', 'projectManagerId']
      : activeQuickAction.fields.map(([name]) => name);
    if (requiredFields.some(name => !String(quickForm[name] || '').trim())) {
      return toast.error('Please fill all fields');
    }
    setQuickSubmitting(true);
    try {
      const companyCode = companyDetails?.companyCode || user?.companyCode;
      switch (activeQuickAction.label) {
        case 'Apply Leave': {
          const start = new Date(quickForm.startDate); const end = new Date(quickForm.endDate);
          if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) throw new Error('Please select valid leave dates');
          if (end < start) throw new Error('End date cannot be before start date');
          const days = Math.floor((end - start) / 86400000) + 1;
          const remaining = Number(selectedQuickLeavePolicy?.balance?.remaining);
          const remainingThisMonth = Number(selectedQuickLeavePolicy?.balance?.remainingThisMonth);
          const isCurrentMonth = start.getFullYear() === new Date().getFullYear() && start.getMonth() === new Date().getMonth();
          if (selectedQuickLeavePolicy && Number.isFinite(remaining) && days > remaining) {
            throw new Error(`Only ${remaining} annual leave day(s) remaining.`);
          }
          if (selectedQuickLeavePolicy && isCurrentMonth && Number.isFinite(remainingThisMonth) && days > remainingThisMonth) {
            throw new Error(`Only ${remainingThisMonth} leave day(s) remaining this month.`);
          }
          await axios.post('/leaves/apply', { ...quickForm, reason: trimmedLeaveReason, days }); break;
        }
        case 'Request Asset': {
          const asset = quickAssets.find(item => String(item._id || item.id) === String(quickForm.assetId));
          if (!asset) throw new Error('Please select an available asset');
          await axios.post('/asset-requests/request', { assetId: asset._id || asset.id, reason: quickForm.reason.trim() });
          break;
        }
        case 'Add Client': {
          if (!companyCode) throw new Error('Company code is missing. Please login again.');
          if (quickForm.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(quickForm.email.trim())) throw new Error('Please enter a valid email address');
          const manager = quickTeamMembers.find(member => String(member._id || member.id) === String(quickForm.projectManagerId));
          if (!manager) throw new Error('Please select a project manager');
          await axios.post('/clientsservice', {
            client: quickForm.client.trim(),
            company: quickForm.company.trim(),
            city: quickForm.city.trim(),
            companyCode,
            projectManager: [manager.name],
            services: [],
            status: 'Active',
            progress: 0,
            email: quickForm.email?.trim() || '',
            phone: quickForm.phone?.trim() || '',
            address: quickForm.address?.trim() || '',
            notes: quickForm.notes?.trim() || ''
          });
          break;
        }
        case 'New Project': {
          const body = new FormData(); Object.entries({ ...quickForm, companyCode, status: 'pending', priority: 'medium', users: '[]' }).forEach(([key, value]) => body.append(key, value));
          await axios.post('/projects', body, { headers: { 'Content-Type': 'multipart/form-data' } }); break;
        }
        case 'Schedule Meeting': await axios.post('/meetings/create', { ...quickForm, attendees: [getCurrentUserId(user)], companyCode, createdBy: getCurrentUserId(user), dates: [quickForm.date] }); break;
        case 'New Task': {
          // QA B13: title and a future due date are required before anything is sent.
          if (!String(quickForm.title || '').trim()) throw new Error('Please enter a task title');
          if (!quickForm.dueDateTime) throw new Error('Please select a due date');
          const dueDate = new Date(quickForm.dueDateTime);
          if (Number.isNaN(dueDate.getTime())) throw new Error('Please enter a valid due date');
          if (dueDate.getTime() < Date.now() - 60 * 1000) throw new Error('Due date cannot be in the past');
          quickForm.title = String(quickForm.title || '');
          quickForm.description = String(quickForm.description || '');
          if (quickTaskType === 'personal') {
            const body = new FormData();
            body.append('title', quickForm.title.trim());
            body.append('description', quickForm.description.trim());
            body.append('dueDateTime', dueDate.toISOString());
            body.append('priority', quickForm.priority || 'medium');
            body.append('priorityDays', '1');
            body.append('reminderSettings', JSON.stringify(buildReminderPayload(quickForm.reminderSettings)));
            await axios.post('/tasks/self/create', body, { headers: { 'Content-Type': 'multipart/form-data' } });
          } else if (quickTaskType === 'client') {
            const client = quickClients.find(item => String(item._id || item.id) === String(quickForm.clientId));
            if (!client) throw new Error('Please select a client');
            if (!quickForm.service) throw new Error('Please select a service');
            await axios.post(`/tasks/client-tasks/client/${client._id || client.id}/service/${encodeURIComponent(quickForm.service)}`, {
              name: quickForm.title.trim(),
              description: quickForm.description.trim(),
              dueDate: dueDate.toISOString(),
              dueDateTime: dueDate.toISOString(),
              assignee: user?.name || '',
              assigneeId: getCurrentUserId(user),
              priority: (() => {
                const value = String(quickForm.priority || 'medium').trim().toLowerCase();
                return value === 'high' ? 'High' : value === 'low' ? 'Low' : 'Medium';
              })(),
              reminderSettings: buildReminderPayload(quickForm.reminderSettings),
            });
          } else {
            if (!canAssignQuickTasks) throw new Error('You do not have permission to assign tasks');
            if (!quickForm.branchId) throw new Error('Please select a branch');
            if (!quickForm.departmentId) throw new Error('Please select a department');
            const assignee = quickTeamMembers.find(member => String(member._id || member.id) === String(quickForm.assigneeId));
            if (!assignee) throw new Error('Please select a user');
            const body = new FormData();
            body.append('title', quickForm.title.trim());
            body.append('description', quickForm.description.trim());
            body.append('dueDateTime', dueDate.toISOString());
            body.append('priority', quickForm.priority || 'medium');
            body.append('priorityDays', '1');
            body.append('assignedUsers', JSON.stringify([assignee._id || assignee.id]));
            body.append('assignedGroups', JSON.stringify([]));
            body.append('branchId', quickForm.branchId);
            body.append('reminderSettings', JSON.stringify(buildReminderPayload(quickForm.reminderSettings)));
            await axios.post('/tasks/assigned/create', body, { headers: { 'Content-Type': 'multipart/form-data' } });
          }
          break;
        }
        default: break;
      }
      toast.success(`${activeQuickAction.label} saved successfully`);
      if (activeQuickAction.label === 'Schedule Meeting') fetchUpcomingMeetings();
      if (activeQuickAction.label === 'New Project') fetchDashboardProjects();
      if (activeQuickAction.label === 'Add Client') setQuickClients([]);
      if (activeQuickAction.label === 'New Task') {
        fetchRecentTaskActivity();
        fetchFocusStats();
        fetchDashboardTaskStats();
      }
      if (activeQuickAction.label === 'Apply Leave') fetchLeaveData();
      setActiveQuickAction(null); setQuickForm({});
    } catch (error) {
      if (activeQuickAction.label === 'Apply Leave') {
        const validationErrors = error.response?.data?.validationErrors;
        const reasonValidationError = Array.isArray(validationErrors)
          ? validationErrors.find(item => item?.field === 'reason' || item?.path === 'reason' || item?.param === 'reason')
          : null;
        const apiMessage = reasonValidationError?.message
          || reasonValidationError?.msg
          || error.response?.data?.message
          || error.response?.data?.error;
        if (reasonValidationError || /reason|20 characters|500 characters/i.test(String(apiMessage || ''))) {
          setQuickLeaveReasonError(apiMessage || 'Please enter at least 20 characters.');
        }
      }
      toast.error(error.response?.data?.message || error.response?.data?.error || error.message || `Unable to save ${activeQuickAction.label.toLowerCase()}`);
    } finally { setQuickSubmitting(false); }
  };


  if (!user || !token) {
    navigate('/login');
    return null;
  }

  if (!isUserInCurrentCompany) {
    return (
      <div className="dashboard-container">
        <div className="access-denied-message">
          <div className="access-denied-icon">🔒</div>
          <h2>Access Denied</h2>
          <p>You do not have access to this company's dashboard.</p>
          <button className="btn-primary" onClick={() => navigate("/login")}>
            Go to Login
          </button>
        </div>
      </div>
    );
  }

  if (shouldBlockMobileDashboard && isMobile) {
    return (
      <div style={{
        height: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        textAlign: "center",
        padding: "20px"
      }}>
        <h2>
          😄 Hi {user?.name || "User"}, <br /><br />
          This dashboard does not work on mobile devices. <br /><br />
          Please use a Desktop or Laptop for the best experience
        </h2>
      </div>
    );
  }

  return (
    <div ref={dashboardRootRef} className="dashboard-container">
      <ToastContainer position="top-right" autoClose={3000} theme="colored" pauseOnHover />

      {showClockOutConfirm && (
        <div
          className="confirmation-overlay clockout-overlay"
          onClick={() => !isProcessing && setShowClockOutConfirm(false)}
        >
          <div
            className="clockout-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="clockout-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="clockout-header">
              <div className="clockout-header-left">
                <div className="clockout-icon-box">
                  <LogOut size={18} strokeWidth={2.1} />
                </div>
                <div>
                  <h3 id="clockout-modal-title" className="clockout-title">Confirm Clock Out</h3>
                  <p className="clockout-subtitle">End your shift and sign out of CIIS Network</p>
                </div>
              </div>
              <button
                type="button"
                className="clockout-close-btn"
                onClick={() => setShowClockOutConfirm(false)}
                disabled={isProcessing}
                aria-label="Close modal"
              >
                <FiX size={17} />
              </button>
            </div>

            <div className="clockout-body">
              <div className="clockout-kpi-grid">
                <div className="clockout-kpi-card">
                  <span className="clockout-kpi-label">
                    <span className={`clockout-live-dot ${isRunning ? 'is-live' : ''}`} />
                    Session
                  </span>
                  <strong className="clockout-kpi-value">
                    <LiveTime seconds={displayTimer} running={isRunning} />
                  </strong>
                </div>

                <div className="clockout-kpi-card">
                  <span className="clockout-kpi-label">Clock In</span>
                  <strong className="clockout-kpi-value">
                    {formatClockTime(todayAttendance?.inTime || todayAttendance?.checkIn)}
                  </strong>
                </div>

                <div className="clockout-kpi-card">
                  <span className="clockout-kpi-label">Break</span>
                  <strong className="clockout-kpi-value">
                    {formatBreakTime(breakSeconds)}
                  </strong>
                </div>
              </div>

              <div className="clockout-note">
                <FiAlertCircle size={15} className="clockout-note-icon" />
                <span>Your attendance will be saved and you&apos;ll be signed out immediately.</span>
              </div>
            </div>

            <div className="clockout-footer">
              <button
                type="button"
                className="clockout-btn clockout-btn-cancel"
                onClick={() => setShowClockOutConfirm(false)}
                disabled={isProcessing}
              >
                Cancel
              </button>
              <button
                type="button"
                className="clockout-btn clockout-btn-confirm"
                onClick={() => handleActionClick('out')}
                disabled={isProcessing || selfieUploading}
              >
                <LogOut size={15} strokeWidth={2.1} />
                <span>{isProcessing ? 'Clocking Out...' : 'Confirm Clock Out'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {showCameraModal && (
        <div className="confirmation-overlay" style={{ zIndex: 1000 }}>
          <div className="confirmation-popup" style={{ maxWidth: '450px' }}>
            <button className="confirmation-close-btn" onClick={handleCancelCameraModal} disabled={selfieUploading}>
              <FiX size={20} />
            </button>
            <h3 className="confirmation-title">{modalMode === 'in' ? 'Clock In Verification' : 'Clock Out Verification'}</h3>
            <p className="confirmation-message" style={{ marginBottom: '15px' }}>
              Your company requires a selfie to verify attendance.
            </p>

            <div style={{ width: '100%', height: '300px', backgroundColor: '#000', borderRadius: '8px', overflow: 'hidden', position: 'relative', marginBottom: '20px' }}>
              {capturedImage ? (
                <img src={capturedImage} alt="Captured" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              ) : (
                <video ref={videoRef} autoPlay playsInline style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              )}
            </div>

            <div className="confirmation-buttons" style={{ justifyContent: 'center', gap: '15px' }}>
              {capturedImage ? (
                <>
                  <button className="confirmation-btn confirmation-btn-cancel" onClick={startCamera} disabled={selfieUploading}>
                    Retake
                  </button>
                  <button className="confirmation-btn confirmation-btn-confirm" onClick={handleConfirmCaptured} disabled={selfieUploading}>
                    {selfieUploading ? 'Uploading...' : 'Confirm & Submit'}
                  </button>
                </>
              ) : (
                <>
                  <button className="confirmation-btn confirmation-btn-cancel" onClick={handleCancelCameraModal} disabled={selfieUploading}>
                    Cancel
                  </button>
                  <button className="confirmation-btn confirmation-btn-confirm" onClick={capturePhoto} disabled={selfieUploading}>
                    <FiCamera style={{ marginRight: '8px' }} /> Capture Photo
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {showAllActivities && (
        <div className="activity-modal-backdrop" onMouseDown={() => setShowAllActivities(false)}>
          <section className="activity-modal" onMouseDown={event => event.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="all-activities-title">
            <header className="activity-modal-header">
              <div><span>Activity timeline</span><h2 id="all-activities-title">Recent Activities</h2></div>
              <button onClick={() => setShowAllActivities(false)} aria-label="Close recent activities"><FiX /></button>
            </header>
            <div className="activity-modal-list">
              {activityWithBreaks.map((item, index) => {
                const title = item.title || (item.type === 'attendance' ? `${formatActivityStatusLabel(item.status || 'Attendance')} recorded` : 'Activity');
                const subtitle = item.subtitle || item.assignedTo || item.totalTime || 'Your workspace';
                const statusClass = getActivityStatusClass(item);
                const activityTarget = item.targetPath || (item.type === 'attendance' ? '/ciisUser/attendance' : item.type === 'task' || item.type === 'project-task' ? '/ciisUser/task-management?period=all' : '');
                const openActivity = () => { if (!activityTarget) return; setShowAllActivities(false); navigate(activityTarget); };
                return <article className={`activity-modal-row activity-type-${item.type}${item.status === 'MISSED PUNCH' ? ' is-missed' : ''}${activityTarget ? ' is-clickable' : ''}`} key={item._id || item.id || `${item.type}-${index}`} role={activityTarget ? 'button' : undefined} tabIndex={activityTarget ? 0 : undefined} onClick={openActivity} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openActivity(); } }} style={activityTarget ? { cursor: 'pointer' } : undefined}>
                  <time><strong>{getActivityTimeText(item)}</strong><span>{formatActivityDateLabel(item.date)}</span></time>
                  <i className={statusClass} aria-hidden="true">{renderActivityIcon(item)}</i>
                  <div><strong>{title}</strong><span>{subtitle}</span></div>
                  <em className={statusClass}>{formatActivityStatusLabel(item.status || item.type)}</em>
                </article>;
              })}
              {!activityWithBreaks.length && <div className="activity-modal-empty">No activity recorded yet.</div>}
            </div>
          </section>
        </div>
      )}

      {activeQuickAction && (
        <div className="quick-modal-backdrop" onMouseDown={() => !quickSubmitting && setActiveQuickAction(null)}>
          <section className="quick-modal" onMouseDown={event => event.stopPropagation()} role="dialog" aria-modal="true">
            <header><div className={`quick-modal-icon ${activeQuickAction.tone}`}>{activeQuickAction.icon}</div><div><span>Quick action</span><h2>{activeQuickAction.label}</h2></div><button type="button" onClick={() => setActiveQuickAction(null)} disabled={quickSubmitting}><FiX /></button></header>
            <form onSubmit={submitQuickAction}>
              <div className="quick-modal-body">
                {activeQuickAction.label === 'Meetings' ? (
                <div className="quick-meetings-view">
                  <div className="quick-meetings-summary"><div><strong>Upcoming meetings</strong><span>Your scheduled meetings in chronological order.</span></div><em>{upcomingMeetings.length}</em></div>
                  {upcomingMeetings.length ? <div className="quick-meetings-list">
                    {upcomingMeetings.map((meeting, index) => <article key={meeting._id || meeting.id || index}>
                      <time><strong>{meeting.scheduledAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</strong><span>{meeting.scheduledAt.toLocaleDateString([], { day: 'numeric', month: 'short' })}</span></time>
                      <i>{meeting.meetingLink || meeting.link || String(meeting.mode || '').toLowerCase().includes('online') ? <Video /> : <CalendarClock />}</i>
                      <div><strong>{meeting.title || meeting.subject || meeting.agenda || 'Scheduled Meeting'}</strong><span>{meeting.description || meeting.mode || 'Meeting scheduled'}</span></div>
                      {(meeting.meetingLink || meeting.link) && <a href={meeting.meetingLink || meeting.link} target="_blank" rel="noreferrer">Join</a>}
                    </article>)}
                  </div> : <div className="quick-meetings-empty"><CheckCircle2 /><strong>No meetings scheduled</strong><span>Your schedule is clear for now.</span></div>}
                  <button type="button" className="quick-meetings-view-all" onClick={() => { setActiveQuickAction(null); navigate('/ciisUser/employee-meeting'); }}>View all meetings</button>
                </div>
              ) : activeQuickAction.label === 'My Notes' ? (
                <div className="quick-notes-coming-soon">
                  <div className="quick-notes-visual"><NotebookPen /></div>
                  <em>Coming Soon</em>
                  <strong>My Notes is coming soon</strong>
                  <p>Save personal notes, ideas and reminders in one secure place.</p>
                  <div><span><CheckCircle2 /> Private</span><span><CheckCircle2 /> Quick access</span><span><CheckCircle2 /> Organized</span></div>
                </div>
              ) : activeQuickAction.label === 'New Task' ? (
                <>
                  <div className={`quick-task-type-switch ${canAssignQuickTasks ? 'has-assign-option' : ''}`} role="tablist" aria-label="Task type">
                    <button type="button" role="tab" aria-selected={quickTaskType === 'personal'} className={quickTaskType === 'personal' ? 'active' : ''} onClick={() => { setQuickTaskType('personal'); setQuickForm({ priority: 'medium' }); }}><FiUser /><span>Personal Task</span></button>
                    <button type="button" role="tab" aria-selected={quickTaskType === 'client'} className={quickTaskType === 'client' ? 'active' : ''} onClick={() => { setQuickTaskType('client'); setQuickForm({ priority: 'medium' }); }}><FiBriefcase /><span>Client Task</span></button>
                    {canAssignQuickTasks && <button type="button" role="tab" aria-selected={quickTaskType === 'assigned'} className={quickTaskType === 'assigned' ? 'active' : ''} onClick={() => { setQuickTaskType('assigned'); setQuickAssigneeOpen(false); setQuickForm({ priority: 'medium' }); }}><FiUserPlus /><span>Assign Task</span></button>}
                  </div>
                  <div className="quick-task-type-note">{quickTaskType === 'personal' ? 'Create a private task assigned to you.' : quickTaskType === 'client' ? 'Create and assign a task for one of your clients.' : 'Create a task and assign it to any company user.'}</div>
                  <div className="quick-modal-fields">
                    {quickTaskType === 'client' && <>
                      <label><span>Client</span><select value={quickForm.clientId || ''} disabled={quickClientsLoading} onChange={e => setQuickForm(current => ({ ...current, clientId: e.target.value, service: '' }))}><option value="">{quickClientsLoading ? 'Loading clients…' : 'Select client'}</option>{quickClients.map(client => <option key={client._id || client.id} value={client._id || client.id}>{client.company || client.client || client.name || client.email}</option>)}</select></label>
                      <label><span>Service</span><select value={quickForm.service || ''} disabled={!quickForm.clientId} onChange={e => setQuickForm(current => ({ ...current, service: e.target.value }))}><option value="">Select service</option>{(quickClients.find(client => String(client._id || client.id) === String(quickForm.clientId))?.services || []).map(service => { const value = typeof service === 'string' ? service : service?.service || service?.name || ''; return value ? <option key={value} value={value}>{value}</option> : null; })}</select></label>
                    </>}
                    {quickTaskType === 'assigned' && <>
                      <label><span>Branch</span><select value={quickForm.branchId || ''} disabled={quickBranchesLoading} onChange={e => { setQuickAssigneeOpen(false); setQuickTeamMembers([]); setQuickForm(current => ({ ...current, branchId: e.target.value, departmentId: '', assigneeId: '' })); }}><option value="">{quickBranchesLoading ? 'Loading branches…' : 'Select branch'}</option>{quickBranches.map(branch => { const branchId = branch._id || branch.id; return branchId ? <option key={branchId} value={branchId}>{branch.name || branch.branchName || branch.branchCode || 'Branch'}</option> : null; })}</select></label>
                      <label><span>Department</span><select value={quickForm.departmentId || ''} disabled={!quickForm.branchId || quickDepartmentsLoading} onChange={e => { setQuickAssigneeOpen(false); setQuickTeamMembers([]); setQuickForm(current => ({ ...current, departmentId: e.target.value, assigneeId: '' })); }}><option value="">{!quickForm.branchId ? 'Select branch first' : quickDepartmentsLoading ? 'Loading departments…' : 'Select department'}</option>{quickDepartments.map(department => { const departmentId = department._id || department.id; return departmentId ? <option key={departmentId} value={departmentId}>{department.name || department.departmentName || department.title || 'Department'}</option> : null; })}</select></label>
                      <div className="wide quick-assignee-field">
                        <span><FiUserPlus /> Assign to company user</span>
                        <div className={`quick-user-picker ${quickAssigneeOpen ? 'open' : ''}`}>
                          <button type="button" className="quick-user-picker-trigger" disabled={!quickForm.departmentId || quickTeamLoading || !quickTeamMembers.length} aria-haspopup="listbox" aria-expanded={quickAssigneeOpen} onClick={() => setQuickAssigneeOpen(open => !open)}>
                            {(() => { const selected = quickTeamMembers.find(member => String(member._id || member.id) === String(quickForm.assigneeId)); return selected ? <><i>{String(selected.name || selected.fullName || selected.email || 'U').charAt(0).toUpperCase()}</i><span><strong>{selected.name || selected.fullName || 'User'}</strong>{selected.email && <small>{selected.email}</small>}</span></> : <span className="placeholder">{!quickForm.departmentId ? 'Select department first' : quickTeamLoading ? 'Loading users…' : quickTeamMembers.length ? 'Select a user' : 'No users found'}</span>; })()}
                            <FiChevronDown />
                          </button>
                          {quickAssigneeOpen && <div className="quick-user-picker-menu" role="listbox">{quickTeamMembers.map(member => { const memberId = member._id || member.id; const name = member.name || member.fullName || 'User'; return memberId ? <button type="button" role="option" aria-selected={String(quickForm.assigneeId) === String(memberId)} key={memberId} onClick={() => { setQuickForm(current => ({ ...current, assigneeId: memberId })); setQuickAssigneeOpen(false); }}><i>{String(name).charAt(0).toUpperCase()}</i><span><strong>{name}</strong>{member.email && <small>{member.email}</small>}</span>{String(quickForm.assigneeId) === String(memberId) && <FiCheckCircle />}</button> : null; })}</div>}
                        </div>
                        <small>The selected user will receive this task.</small>
                      </div>
                    </>}
                    <label><span>Task title *</span><input type="text" required maxLength={200} placeholder="e.g. Prepare weekly report" value={quickForm.title || ''} onChange={e => setQuickForm(current => ({ ...current, title: e.target.value }))} /></label>
                    <label><span>Due date *</span><input type="datetime-local" required min={(() => { const now = new Date(); now.setSeconds(0, 0); return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16); })()} value={quickForm.dueDateTime || ''} onChange={e => {
                      const input = e.currentTarget;
                      const value = input.value;
                      setQuickForm(current => ({ ...current, dueDateTime: value }));
                      if (value.includes('T') && value.split('T')[1]) {
                        requestAnimationFrame(() => input.blur());
                      }
                    }} /></label>
                    <label><span>Priority</span><select value={quickForm.priority || 'medium'} onChange={e => setQuickForm(current => ({ ...current, priority: e.target.value }))}><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option></select></label>
                    <label className="wide"><span>Description</span><textarea value={quickForm.description || ''} onChange={e => setQuickForm(current => ({ ...current, description: e.target.value }))} rows="3" /></label>
                    <div className="wide">
                      <TaskReminderControl
                        settings={quickForm.reminderSettings}
                        dueDateTime={quickForm.dueDateTime}
                        onChange={(nextSettings) => setQuickForm(current => ({ ...current, reminderSettings: nextSettings }))}
                        taskTitle={quickForm.title || 'Task'}
                      />
                    </div>
                  </div>
                </>
              ) : activeQuickAction.label === 'Apply Leave' ? (
                <div className="quick-leave-form">
                  <div className="quick-leave-types">
                    {quickLeaveChoices.map(({ type, hint, policy }) => {
                      const remaining = policy?.balance?.remaining;
                      return <button type="button" key={type} className={quickForm.type === type ? 'active' : ''} onClick={() => setQuickForm(current => ({ ...current, type }))}>
                        <span>{type.charAt(0)}</span>
                        <strong>{type}</strong>
                        <small>{hint}</small>
                        {policy && <em>{remaining ?? policy.entitledDays ?? 0} left</em>}
                      </button>;
                    })}
                  </div>
                  {quickLeavePoliciesLoading ? (
                    <div className="quick-leave-balance-state">Loading your leave balance...</div>
                  ) : quickLeavePolicyError ? (
                    <div className="quick-leave-balance-state error">{quickLeavePolicyError}</div>
                  ) : selectedQuickLeavePolicy ? (
                    <div className="quick-leave-balance" aria-live="polite">
                      <div><span>Annual balance</span><strong>{selectedQuickLeavePolicy.balance?.remaining ?? selectedQuickLeavePolicy.entitledDays ?? 0} days left</strong></div>
                      <div><span>Used</span><strong>{selectedQuickLeavePolicy.balance?.used ?? 0} days</strong></div>
                      <div><span>This month</span><strong>{selectedQuickLeavePolicy.balance?.remainingThisMonth ?? selectedQuickLeavePolicy.monthlyAllowed ?? 0} days left</strong></div>
                    </div>
                  ) : null}
                  <div className="quick-leave-date-card">
                    <label><span>Start date</span><input type="date" min={new Date().toISOString().slice(0, 10)} value={quickForm.startDate || ''} onChange={e => {
                      const input = e.currentTarget;
                      const value = input.value;
                      setQuickForm(current => ({ ...current, startDate: value, endDate: current.endDate && current.endDate < value ? '' : current.endDate }));
                      if (value) requestAnimationFrame(() => input.blur());
                    }} /></label>
                    <div className="quick-leave-date-line"><i /><span>{quickForm.startDate && quickForm.endDate ? `${Math.floor((new Date(quickForm.endDate) - new Date(quickForm.startDate)) / 86400000) + 1} day(s)` : 'Select dates'}</span><i /></div>
                    <label><span>End date</span><input type="date" min={quickForm.startDate || new Date().toISOString().slice(0, 10)} value={quickForm.endDate || ''} onChange={e => {
                      const input = e.currentTarget;
                      const value = input.value;
                      setQuickForm(current => ({ ...current, endDate: value }));
                      if (value) requestAnimationFrame(() => input.blur());
                    }} /></label>
                  </div>
                  <label className="quick-leave-reason">
                    <span>Reason for leave</span>
                    <textarea
                      value={quickForm.reason || ''}
                      onChange={e => {
                        const value = e.target.value;
                        setQuickForm(current => ({ ...current, reason: value }));
                        if (value.trim().length >= 20) setQuickLeaveReasonError('');
                      }}
                      rows="3"
                      maxLength={500}
                      className={quickLeaveReasonError ? 'quick-leave-reason-error-input' : ''}
                      aria-invalid={Boolean(quickLeaveReasonError)}
                      aria-describedby={quickLeaveReasonError ? 'quick-leave-reason-error' : undefined}
                      placeholder="Briefly explain your leave request…"
                    />
                    <small>{String(quickForm.reason || '').trim().length}/500 (minimum 20 characters)</small>
                    {quickLeaveReasonError && <span id="quick-leave-reason-error" className="quick-leave-reason-error">{quickLeaveReasonError}</span>}
                  </label>
                  <div className="quick-leave-note"><FiCheckCircle /> Your request will be sent through the configured approval workflow.</div>
                </div>
              ) : activeQuickAction.label === 'Request Asset' ? (
                <div className="quick-asset-form">
                  <div className="quick-asset-heading"><div><strong>Company assets</strong><span>Select the asset you need for your work.</span></div></div>
                  {quickAssetsLoading ? <div className="quick-asset-loading"><span /> Loading available assets…</div> : quickAssets.length ? (
                    <div className="quick-asset-select">
                      <span>Choose asset</span>
                      <div className={`quick-asset-dropdown${quickAssetOpen ? ' open' : ''}`} onBlur={event => {
                        if (!event.currentTarget.contains(event.relatedTarget)) setQuickAssetOpen(false);
                      }}>
                        <button type="button" className="quick-asset-dropdown-trigger" aria-haspopup="listbox" aria-expanded={quickAssetOpen} onClick={() => setQuickAssetOpen(open => !open)}>
                          <FiBox className="quick-asset-dropdown-box" />
                          <span>{quickAssets.find(asset => String(asset._id || asset.id) === String(quickForm.assetId || ''))?.name || quickAssets.find(asset => String(asset._id || asset.id) === String(quickForm.assetId || ''))?.assetName || 'Select an available asset'}</span>
                          <FiChevronDown className="quick-asset-dropdown-chevron" />
                        </button>
                        {quickAssetOpen && <div className="quick-asset-dropdown-menu" role="listbox" aria-label="Available assets">
                          {quickAssets.map(asset => {
                            const assetId = asset._id || asset.id;
                            const assetName = asset.name || asset.assetName || 'Asset';
                            const assetDetails = [asset.category || asset.type, asset.model].filter(Boolean).join(' · ');
                            return (
                              <button type="button" role="option" aria-selected={String(quickForm.assetId || '') === String(assetId)} className={String(quickForm.assetId || '') === String(assetId) ? 'selected' : ''} key={assetId} onClick={() => {
                                setQuickForm(current => ({ ...current, assetId }));
                                setQuickAssetOpen(false);
                              }}>
                                <i><FiBox /></i>
                                <span><strong>{assetName}</strong>{assetDetails && <small>{assetDetails}</small>}</span>
                                {String(quickForm.assetId || '') === String(assetId) && <FiCheckCircle />}
                              </button>
                            );
                          })}
                        </div>}
                      </div>
                    </div>
                  ) : <div className="quick-asset-empty"><FiBox /><strong>No assets available</strong><span>Please check again later or contact your administrator.</span></div>}
                  <label className="quick-asset-reason"><span>Why do you need this asset?</span><textarea value={quickForm.reason || ''} onChange={e => setQuickForm(current => ({ ...current, reason: e.target.value }))} rows="3" placeholder="Describe how this asset will help with your work…" /></label>
                  <div className="quick-asset-note"><FiCheckCircle /> The asset team will review your request and update its status.</div>
                </div>
              ) : activeQuickAction.label === 'Add Client' ? (
                <div className="quick-client-form">
                  <div className="quick-client-intro"><i><UserPlus /></i><div><strong>Client information</strong><span>Add essential details now. Services and plans can be configured from Client Management.</span></div></div>
                  <div className="quick-modal-fields">
                    <label><span>Contact person *</span><input type="text" value={quickForm.client || ''} onChange={e => setQuickForm(current => ({ ...current, client: e.target.value }))} placeholder="Client name" /></label>
                    <label><span>Company name *</span><input type="text" value={quickForm.company || ''} onChange={e => setQuickForm(current => ({ ...current, company: e.target.value }))} placeholder="Company or business" /></label>
                    <label><span>City *</span><input type="text" value={quickForm.city || ''} onChange={e => setQuickForm(current => ({ ...current, city: e.target.value }))} placeholder="Client city" /></label>
                    <label><span>Project manager *</span><select value={quickForm.projectManagerId || ''} disabled={quickTeamLoading} onChange={e => setQuickForm(current => ({ ...current, projectManagerId: e.target.value }))}><option value="">{quickTeamLoading ? 'Loading team…' : 'Select team member'}</option>{quickTeamMembers.map(member => <option key={member._id || member.id} value={member._id || member.id}>{member.name}{member.email ? ` · ${member.email}` : ''}</option>)}</select></label>
                    <label><span>Email</span><input type="email" value={quickForm.email || ''} onChange={e => setQuickForm(current => ({ ...current, email: e.target.value }))} placeholder="client@company.com" /></label>
                    <label><span>Phone</span><input type="tel" maxLength={10} inputMode="numeric" pattern="[0-9]*" value={quickForm.phone || ''} onKeyDown={e => { if (!/[0-9]/.test(e.key) && !['Backspace', 'Delete', 'ArrowLeft', 'ArrowRight', 'Tab', 'Enter', 'Home', 'End'].includes(e.key) && !e.ctrlKey && !e.metaKey) { e.preventDefault(); } }} onChange={e => setQuickForm(current => ({ ...current, phone: e.target.value.replace(/\D/g, '').slice(0, 10) }))} placeholder="10-digit contact number" /></label>
                    <label className="wide"><span>Address</span><input type="text" value={quickForm.address || ''} onChange={e => setQuickForm(current => ({ ...current, address: e.target.value }))} placeholder="Office address (optional)" /></label>
                    <label className="wide"><span>Notes</span><textarea value={quickForm.notes || ''} onChange={e => setQuickForm(current => ({ ...current, notes: e.target.value }))} rows="2" placeholder="Additional information (optional)" /></label>
                  </div>
                  <div className="quick-client-note"><FiCheckCircle /> Client will be created as Active under your current company.</div>
                </div>
              ) : (
                <div className="quick-modal-fields">
                  {activeQuickAction.fields.map(([name, label, type]) => <label key={name} className={type === 'textarea' ? 'wide' : ''}><span>{label}</span>
                    {type === 'textarea' ? <textarea value={quickForm[name] || ''} onChange={e => setQuickForm(current => ({ ...current, [name]: e.target.value }))} rows="3" /> : type === 'select' ? <select value={quickForm[name] || 'Casual'} onChange={e => setQuickForm(current => ({ ...current, [name]: e.target.value }))}><option>Casual</option><option>Sick</option><option>Paid</option><option>Unpaid</option></select> : <input type={type} min={type === 'number' ? '0.5' : undefined} step={type === 'number' ? '0.5' : undefined} value={quickForm[name] || ''} onChange={e => setQuickForm(current => ({ ...current, [name]: e.target.value }))} />}
                  </label>)}
                </div>
              )}
              </div>
              {['Meetings', 'My Notes'].includes(activeQuickAction.label) ? <footer><button type="button" onClick={() => setActiveQuickAction(null)}>Close</button></footer> : <footer><button type="button" onClick={() => setActiveQuickAction(null)} disabled={quickSubmitting}>Cancel</button><button type="submit" disabled={quickSubmitting}>{quickSubmitting ? 'Saving…' : activeQuickAction.label === 'New Task' ? `Create ${quickTaskType === 'personal' ? 'Personal' : quickTaskType === 'client' ? 'Client' : 'Assigned'} Task` : activeQuickAction.label === 'Add Client' ? 'Create Client' : `Save ${activeQuickAction.label}`}</button></footer>}
            </form>
          </section>
        </div>
      )}

      {isMobile && isAppView && (() => {
        const greeting = new Date().getHours() < 12 ? 'Good morning' : new Date().getHours() < 18 ? 'Good afternoon' : 'Good evening';
        const userName = displayUser?.name || 'Welcome back';
        const initials = String(displayUser?.name || 'U').trim().split(/\s+/).slice(0, 2).map(part => part[0] || '').join('').toUpperCase();
        const dayStatusLabel = loading.attendance ? 'Checking…' : isWorkingToday ? 'Live' : isClockedOutToday ? 'Completed' : isWeekendOrHolidayToday ? 'Weekly off' : 'Not clocked in';
        const ringValue = Number.isFinite(dailyProgressValue) ? dailyProgressValue : 0;
        const monthTiles = [
          ['Present', monthlyStats.presentDays, 'green'],
          ['Late', monthlyStats.lateDays, 'amber'],
          ['Half day', monthlyStats.halfDays, 'blue'],
          ['Leave', monthlyStats.leavesTaken, 'violet'],
          ['Absent', monthlyStats.absentDays, 'red'],
        ];
        const taskParts = [
          ['Completed', taskSummary.completed, 'green'],
          ['In progress', taskSummary.inProgress, 'blue'],
          ['Pending', taskSummary.pending, 'amber'],
          ['On hold', taskSummary.onHold, 'violet'],
          ['Overdue', taskSummary.overdue, 'red'],
          ...(taskSummary.cancelled > 0 ? [['Cancelled', taskSummary.cancelled, 'grey']] : []),
        ];
        return (
          <main className="AppDash">
            <header className="AppDash-bar" hidden={!widgetVisible('header')}>
              <span className="AppDash-avatar" aria-hidden="true">{initials || 'U'}</span>
              <div className="AppDash-hello">
                <small>{greeting}</small>
                <strong>{userName}</strong>
              </div>
              <span className={`AppDash-status ${isWorkingToday ? 'is-live' : isClockedOutToday ? 'is-done' : ''}`}>
                <i />{dayStatusLabel}
              </span>
            </header>

            <section className="AppDash-session" hidden={!widgetVisible('header') && !widgetVisible('clock-in')}>
              <div className="AppDash-chips">
                <span><FiCalendar /> {currentDate.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}</span>
                {weather.temperature === null && weather.label === 'Enable location for weather' && !weather.loading
                  ? <button type="button" onClick={requestWeatherLocation}><FiSun /> Weather</button>
                  : <span><FiSun /> {weather.loading ? 'Weather…' : weather.temperature === null ? weather.label : `${weather.temperature}°C ${weather.label}`}</span>}
                {dashboardShiftLabel && <span><FiClock /> {dashboardShiftLabel}{dashboardShiftTime ? ` · ${dashboardShiftTime}` : ''}</span>}
              </div>

              <div className="AppDash-sessionMain">
                <div className="AppDash-timer">
                  <small>{isWorkingToday ? 'Working for' : isClockedOutToday ? 'Worked today' : 'Work session'}</small>
                  <strong><LiveTime seconds={displayTimer} running={isRunning} /></strong>
                  <span>{awayTodayLabel || `${focusStats.completedToday} of ${focusStats.dueToday} tasks done today`}</span>
                </div>
                <div className="AppDash-ring" role="img" aria-label={`Today's progress ${dailyProgressText}`}>
                  <svg viewBox="0 0 72 72" aria-hidden="true">
                    <circle className="AppDash-ringTrack" cx="36" cy="36" r="30" />
                    <circle className="AppDash-ringBar" cx="36" cy="36" r="30" pathLength="100" style={{ strokeDasharray: `${ringValue} 100` }} />
                  </svg>
                  <span><strong>{dailyProgressText}</strong><small>today</small></span>
                </div>
              </div>

              {widgetVisible('clock-in') && (
                <button
                  type="button"
                  className={`AppDash-clockBtn ${isRunning ? 'is-stop' : isClockedOutToday ? 'is-done' : ''}`}
                  onClick={() => isRunning ? setShowClockOutConfirm(true) : (!isClockedOutToday && handleActionClick('in'))}
                  disabled={isClockedOutToday || loading.attendance || !isUserInCurrentCompany || isProcessing || selfieUploading}
                >
                  {isRunning ? <FiSquare /> : isClockedOutToday ? <FiCheckCircle /> : <FiPlay />}
                  {isRunning ? 'Clock out' : isClockedOutToday ? 'Done for today' : 'Clock in'}
                </button>
              )}
            </section>

            {visibleQuickActions.length > 0 && (
              <section className="AppDash-quick" hidden={!widgetVisible('quick-actions')} aria-label="Quick actions">
                {visibleQuickActions.map(action => (
                  <button key={action.label} type="button" onClick={() => openQuickAction(action)}>
                    <i className={`tone-${action.tone}`}>{action.icon}</i>
                    <span>{action.label === 'My Attendance' ? 'Attendance' : action.label}</span>
                  </button>
                ))}
              </section>
            )}

            <section className="AppDash-card" hidden={!widgetVisible('focus')}>
              <div className="AppDash-head">
                <h3><FiZap /> Today’s focus</h3>
                <span className="AppDash-tag">{focusStats.dueToday + focusStats.inProgress} active</span>
              </div>
              <div className="AppDash-focus">
                <div className="tone-violet"><i><FiCheckCircle /></i><strong>{focusStats.dueToday}</strong><small>Due today</small></div>
                <div className="tone-blue"><i><FiActivity /></i><strong>{focusStats.inProgress}</strong><small>In progress</small></div>
                <div className="tone-green"><i><FiTrendingUp /></i><strong>{focusStats.completedToday}</strong><small>Done today</small></div>
              </div>
            </section>

            {widgetVisible('break') && <BreakCard variant="dashboard" initialData={breakStatus} />}

            <section className="AppDash-card" hidden={!widgetVisible('stats')}>
              <div className="AppDash-head">
                <h3>This month</h3>
                <button type="button" onClick={() => navigate('/ciisUser/attendance')}>Details <FiChevronRight /></button>
              </div>
              <div className="AppDash-month">
                {monthTiles.map(([label, value, tone]) => (
                  <div className={`tone-${tone}`} key={label}>
                    <strong>{String(value).padStart(2, '0')}</strong>
                    <small>{label}</small>
                  </div>
                ))}
              </div>
            </section>

            <section className="AppDash-card AppDash-calendar" hidden={!widgetVisible('calendar')}>
              <div className="AppDash-head">
                <h3>{monthNames[calendarMonth]} {calendarYear}</h3>
                <div className="AppDash-calNav">
                  <button type="button" aria-label="Previous month" onClick={handlePrevMonth} disabled={isMonthBeforeJoin(calendarYear, calendarMonth)}><FiChevronLeft /></button>
                  <button type="button" className="is-today" onClick={resetToCurrentMonth}>Today</button>
                  <button type="button" aria-label="Next month" onClick={handleNextMonth}><FiChevronRight /></button>
                </div>
              </div>
              <div className="AppDash-weekdays">{daysOfWeek.map(day => <span key={day}>{day.slice(0, 1)}</span>)}</div>
              <div className="AppDash-days">
                {calendarDays.flat().map((day, index) => (
                  <span
                    key={`${day || 'empty'}-${index}`}
                    onClick={() => day && setSelectedCalendarDate(new Date(calendarYear, calendarMonth, day))}
                    className={day ? `${getDayStatus(day) || 'empty'} ${isToday(day) ? 'today' : ''} ${isSelectedDay(day) ? 'day-selected' : ''}` : 'blank'}
                  >
                    {day || ''}
                  </span>
                ))}
              </div>
              <div className="AppDash-legend">
                <span><i className="present" /> Present</span>
                <span><i className="late" /> Late</span>
                <span><i className="leave" /> Leave</span>
                <span><i className="absent" /> Absent</span>
              </div>
            </section>

            <section className="AppDash-card" hidden={!widgetVisible('activity')}>
              <div className="AppDash-head">
                <h3>Recent activity</h3>
                <button type="button" onClick={() => setShowAllActivities(true)}>View all <FiChevronRight /></button>
              </div>
              <div className="AppDash-timeline">
                {activityWithBreaks.slice(0, 5).map((item, index) => {
                  const statusClass = getActivityStatusClass(item);
                  const statusLabel = formatActivityStatusLabel(item.status || item.type);
                  const title = item.title || (item.type === 'attendance' ? `${statusLabel} recorded` : 'Activity');
                  return (
                    <article key={item._id || item.id || `${item.type}-${index}`} className={item.status === 'MISSED PUNCH' ? 'is-missed' : ''}>
                      <i className={`AppDash-dot type-${item.type || 'default'}`} aria-hidden="true">{renderActivityIcon(item)}</i>
                      <div>
                        <strong>{title}</strong>
                        <p>
                          <span>{getActivityTimeText(item)} · {formatActivityDateLabel(item.date)}</span>
                          <em className={statusClass}>{statusLabel}</em>
                        </p>
                      </div>
                    </article>
                  );
                })}
                {!activityWithBreaks.length && <p className="AppDash-empty">No recent activity yet.</p>}
              </div>
            </section>

            <section className="AppDash-card" hidden={!widgetVisible('tasks')}>
              <div className="AppDash-head">
                <h3>Task overview</h3>
                <button type="button" onClick={() => navigate('/ciisUser/task-management?period=all')}>Open <FiChevronRight /></button>
              </div>
              <div className="AppDash-taskTotal"><strong>{taskSummary.total}</strong><span>tasks in total</span></div>
              <div className="AppDash-stack" aria-hidden="true">
                {taskParts.map(([label, value, tone]) => (
                  value > 0 ? <em key={label} className={`tone-${tone}`} style={{ flexGrow: value }} /> : null
                ))}
              </div>
              <div className="AppDash-taskLegend">
                {taskParts.map(([label, value, tone]) => (
                  <div key={label} className={`tone-${tone}`}><i /><span>{label}</span><b>{value}</b></div>
                ))}
              </div>
            </section>

            <section className="AppDash-card" hidden={!widgetVisible('projects')}>
              <div className="AppDash-head">
                <h3>Top projects</h3>
                <button type="button" onClick={() => navigate('/ciisUser/project')}>View all <FiChevronRight /></button>
              </div>
              <div className="AppDash-projects">
                {topProjects.map((project, index) => {
                  const projectName = project.projectName || project.name || project.title || 'Untitled project';
                  return (
                    <article key={project._id || project.id || index}>
                      <i aria-hidden="true">{projectName.slice(0, 1).toUpperCase()}</i>
                      <div>
                        <p><strong>{projectName}</strong><b>{project.progress}%</b></p>
                        <span className="AppDash-progress"><em style={{ width: `${project.progress}%` }} /></span>
                        <small>
                          {project.taskCount} task{project.taskCount === 1 ? '' : 's'}
                          {project.isOverdue && <em className="AppDash-overdue">Overdue</em>}
                        </small>
                      </div>
                    </article>
                  );
                })}
                {projectsLoading && <p className="AppDash-empty">Loading projects...</p>}
                {!projectsLoading && !topProjects.length && <p className="AppDash-empty">No project data available</p>}
              </div>
            </section>
          </main>
        );
      })()}

      {isMobile && !isAppView && (
        <main className="MobileDashV2-shell">
          <section className="MobileDashV2-hero" hidden={!widgetVisible('header')}>
            <div className="MobileDashV2-heroTop">
              <span className="MobileDashV2-eyebrow">
                {new Date().getHours() < 12 ? 'Good morning' : new Date().getHours() < 18 ? 'Good afternoon' : 'Good evening'}
              </span>
              <span className={`MobileDashV2-live ${isWorkingToday ? 'is-active' : ''}`}>
                <i /> {isWorkingToday ? 'Live' : isClockedOutToday ? 'Completed' : isWeekendOrHolidayToday ? 'Weekly Off' : 'Not Clocked In'}
              </span>
            </div>
            <h1>{displayUser?.name || 'Welcome back'}</h1>
            {dashboardShiftLabel && (
              <div className="dashboard-shift-chip MobileDashV2-shift-chip">
                <FiClock size={14} />
                <span>{dashboardShiftLabel}</span>
                {dashboardShiftTime && <small>{dashboardShiftTime}</small>}
              </div>
            )}
            <p>Here’s what’s happening with your work today.</p>
            <div className="MobileDashV2-date">
              <span><FiCalendar /> {currentDate.toLocaleDateString('en-US', { weekday: 'short', month: 'long', day: 'numeric' })}</span>
              {weather.temperature === null && weather.label === 'Enable location for weather' && !weather.loading
                ? <button type="button" className="dashboard-weather-enable" onClick={requestWeatherLocation}><FiSun /> {weather.label}</button>
                : <span><FiSun /> {weather.loading ? 'Weather…' : weather.temperature === null ? weather.label : `${weather.temperature}°C ${weather.label}`}</span>}
            </div>
            <div className="MobileDashV2-progress">
              <div>
                <span>Today’s progress</span>
                <strong>{dailyProgressText}</strong>
              </div>
              <i><span style={{ width: `${dailyProgressValue}%` }} /></i>
              <small>{awayTodayLabel || `${focusStats.completedToday} of ${focusStats.dueToday} tasks completed today`}</small>
            </div>
          </section>

          <section className="MobileDashV2-clock" hidden={!widgetVisible('clock-in')}>
            <div>
              <span>Work session</span>
              <strong><LiveTime seconds={displayTimer} running={isRunning} /></strong>
              <small>{isWorkingToday ? 'Timer is running' : isClockedOutToday ? 'Session completed for today' : 'Start when you’re ready'}</small>
            </div>
            <button
              type="button"
              className={isRunning ? 'is-stop' : isClockedOutToday ? 'btn-disabled' : ''}
              onClick={() => isRunning ? setShowClockOutConfirm(true) : (!isClockedOutToday && handleActionClick('in'))}
              disabled={isClockedOutToday || loading.attendance || !isUserInCurrentCompany || isProcessing || selfieUploading}
            >
              {isRunning ? <FiSquare /> : isClockedOutToday ? <FiCheckCircle /> : <FiPlay />}
              {isRunning ? 'Clock out' : isClockedOutToday ? 'Completed' : 'Clock in'}
            </button>
          </section>

          <section className="MobileDashV2-focus" hidden={!widgetVisible('focus')}>
            <header><div><FiZap /><span>Today’s focus</span></div><b>{focusStats.dueToday + focusStats.inProgress}</b></header>
            <div>
              <article><i className="violet"><FiCheckCircle /></i><span><strong>{focusStats.dueToday}</strong><small>Tasks today</small></span></article>
              <article><i className="blue"><FiActivity /></i><span><strong>{focusStats.inProgress}</strong><small>In progress</small></span></article>
              <article><i className="green"><FiClock /></i><span><strong>{loading.attendance ? 'Loading…' : isClockedOutToday ? 'Done' : isWorkingToday ? 'In Progress' : isWeekendOrHolidayToday ? 'Weekly Off' : 'Clock In Pending'}</strong><small>Attendance</small></span></article>
            </div>
          </section>

          {widgetVisible('break') && <BreakCard variant="dashboard" initialData={breakStatus} />}

          <section className="MobileDashV2-stats" hidden={!widgetVisible('stats')}>
            {[
              ['Present', monthlyStats.presentDays, 'green'],
              ['Late', monthlyStats.lateDays, 'amber'],
              ['Half day', monthlyStats.halfDays, 'blue'],
              ['Leave', monthlyStats.leavesTaken, 'violet'],
              ['Absent', monthlyStats.absentDays, 'red']
            ].map(([label, value, tone]) => (
              <article className={tone} key={label}>
                <span>{label}</span>
                <strong>{String(value).padStart(2, '0')}</strong>
                <small>days this month</small>
              </article>
            ))}
          </section>

          <section className="MobileDashV2-card MobileDashV2-calendar" hidden={!widgetVisible('calendar')}>
            <header>
              <div><i><FiCalendar /></i><span><strong>Attendance</strong><small>{monthNames[calendarMonth]} {calendarYear}</small></span></div>
              <button type="button" onClick={() => navigate('/ciisUser/attendance')}>View all</button>
            </header>
            <nav>
              <button type="button" aria-label="Previous month" onClick={handlePrevMonth} disabled={isMonthBeforeJoin(calendarYear, calendarMonth)}><FiChevronLeft /></button>
              <strong>{monthNames[calendarMonth]} {calendarYear}</strong>
              <button type="button" onClick={resetToCurrentMonth}>Today</button>
              <button type="button" aria-label="Next month" onClick={handleNextMonth}><FiChevronRight /></button>
            </nav>
            <div className="MobileDashV2-weekdays">{daysOfWeek.map(day => <span key={day}>{day.slice(0, 1)}</span>)}</div>
            <div className="MobileDashV2-days">
              {calendarDays.flat().map((day, index) => (
                <span
                  key={`${day || 'empty'}-${index}`}
                  onClick={() => day && setSelectedCalendarDate(new Date(calendarYear, calendarMonth, day))}
                  className={day ? `${getDayStatus(day) || 'empty'} ${isToday(day) ? 'today' : ''} ${isSelectedDay(day) ? 'day-selected' : ''}` : 'blank'}
                >
                  {day || ''}
                </span>
              ))}
            </div>
            <footer>
              <span><i className="present" /> Present</span>
              <span><i className="late" /> Late</span>
              <span><i className="leave" /> Leave</span>
              <span><i className="absent" /> Absent</span>
            </footer>
          </section>

          <section className="MobileDashV2-card MobileDashV2-recent" hidden={!widgetVisible('activity')}>
            <header>
              <div><i><FiActivity /></i><span><strong>Recent activity</strong><small>Your latest updates</small></span></div>
              <button type="button" onClick={() => setShowAllActivities(true)}>View all</button>
            </header>
            <div className="MobileDashV2-recentList">
              {activityWithBreaks.slice(0, 5).map((item, index) => {
                const statusClass = getActivityStatusClass(item);
                const statusLabel = formatActivityStatusLabel(item.status || item.type);
                const title = item.title || (item.type === 'attendance' ? `${statusLabel} recorded` : 'Activity');
                const subtitle = item.subtitle || item.assignedTo || item.totalTime || (item.type === 'holiday' ? 'Company Holiday' : 'Your workspace');
                return (
                  <article key={item._id || item.id || `${item.type}-${index}`} className={`type-${item.type || 'default'}${item.status === 'MISSED PUNCH' ? ' is-missed' : ''}`}>
                    <time>
                      <span>{getActivityTimeText(item)}</span>
                      <small>{formatActivityDateLabel(item.date)}</small>
                    </time>
                    <i className={`MobileDashV2-recentIcon type-${item.type || 'default'}${item.status === 'MISSED PUNCH' ? ' is-missed' : ''}`} aria-hidden="true">
                      {renderActivityIcon(item)}
                    </i>
                    <div className="MobileDashV2-recentBody">
                      <strong>{title}</strong>
                      <div className="MobileDashV2-recentMeta">
                        <small>{subtitle}</small>
                        <em className={`MobileDashV2-recentStatus ${statusClass}`}>{statusLabel}</em>
                      </div>
                    </div>
                  </article>
                );
              })}
              {!activityWithBreaks.length && <p className="MobileDashV2-empty">No recent activity yet.</p>}
            </div>
          </section>

          <section className="MobileDashV2-card MobileDashV2-tasks" hidden={!widgetVisible('tasks')}>
            <header>
              <div><i><FiCheckCircle /></i><span><strong>Task overview</strong><small>All time</small></span></div>
              <button type="button" onClick={() => navigate('/ciisUser/task-management?period=all')}>Open tasks</button>
            </header>
            <div className="MobileDashV2-taskTotal"><strong>{taskSummary.total}</strong><span>Total tasks</span></div>
            <div className="MobileDashV2-taskBars">
              {[
                ['Completed', taskSummary.completed, 'green'],
                ['In progress', taskSummary.inProgress, 'blue'],
                ['Pending', taskSummary.pending, 'amber'],
                ['On hold', taskSummary.onHold, 'violet'],
                ['Overdue', taskSummary.overdue, 'red'],
                ...(taskSummary.cancelled > 0 ? [['Cancelled', taskSummary.cancelled, 'grey']] : [])
              ].map(([label, value, tone]) => (
                <div key={label}><span>{label}<b>{value}</b></span><i><em className={tone} style={{ width: `${taskSummary.total ? value / taskSummary.total * 100 : 0}%` }} /></i></div>
              ))}
            </div>
          </section>

          <section className="MobileDashV2-card MobileDashV2-projects" hidden={!widgetVisible('projects')}>
            <header>
              <div><i><FiBriefcase /></i><span><strong>Top projects</strong><small>Progress overview</small></span></div>
              <button type="button" onClick={() => navigate('/ciisUser/project')}>View all</button>
            </header>
            <div className="MobileDashV2-projectList">
              {topProjects.map((project, index) => {
                const icons = [BriefcaseBusiness, Smartphone, LayoutDashboard];
                const ProjectIcon = icons[index % icons.length];
                const projectName = project.projectName || project.name || project.title || 'Untitled project';
                return (
                  <article key={project._id || project.id || index}>
                    <div><ProjectIcon /><strong>{projectName}</strong><b>{project.progress}%</b></div>
                    <i><em style={{ width: `${project.progress}%` }} /></i>
                    <small>{project.taskCount} task{project.taskCount === 1 ? '' : 's'}{project.isOverdue && <em style={{ marginLeft: 6, color: '#dc2626', fontStyle: 'normal', fontWeight: 700 }}>· Overdue</em>}</small>
                  </article>
                );
              })}
              {projectsLoading && <p className="MobileDashV2-empty">Loading projects...</p>}
              {!projectsLoading && !topProjects.length && <p className="MobileDashV2-empty">No project data available</p>}
            </div>
          </section>
        </main>
      )}

      <div className={`dashboard-reference-grid ${isMobile ? 'MobileDashV2-legacyHidden' : ''}`}>
        <main className="dashboard-main-column">

          <div className="dashboard-header" hidden={!widgetVisible('header')}>
            <div className="dashboard-header-content">
              <div className="dashboard-user-details">
                <p className="dashboard-greeting">
                  {new Date().getHours() < 12 ? 'Good Morning' : new Date().getHours() < 18 ? 'Good Afternoon' : 'Good Evening'}, <span>👋</span>
                </p>
                <h1 className="dashboard-user-name">{displayUser?.name || ''}</h1>
                <p className="dashboard-user-welcome">Stay focused and make today productive!</p>
                <div className="dashboard-user-tags">
                  {userJobRoleDisplay && <span className="dashboard-tag dashboard-tag-role">
                    <FiBriefcase size={14} /> {userJobRoleDisplay}
                  </span>}
                  {user?.employeeType && <span className="dashboard-tag dashboard-tag-type">
                    <FiUser size={14} /> {user.employeeType}
                  </span>}
                  {companyDetails?.companyName && <span className="dashboard-tag dashboard-tag-company">
                    <FiBriefcase size={14} /> {companyDetails.companyName}
                  </span>}
                </div>
                <div className="dashboard-date-info">
                  <MdToday size={14} />
                  {currentDate.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}
                  {weather.temperature === null && weather.label === 'Enable location for weather' && !weather.loading
                    ? <button type="button" className="dashboard-weather dashboard-weather-enable" onClick={requestWeatherLocation}><FiSun /> {weather.label}</button>
                    : <span className="dashboard-weather" title={weather.temperature === null ? weather.label : `Actual ${weather.temperature}°C${weather.feelsLike === null ? '' : ` · Feels like ${weather.feelsLike}°C`}`}><FiSun /> {weather.loading ? 'Loading weather…' : weather.temperature === null ? weather.label : `${weather.temperature}°C\u00A0 ${weather.label}`}</span>}
                </div>
              </div>

              {dashboardShiftLabel && (
                <div className="dashboard-shift-slot" aria-label="Current shift">
                  <div className="dashboard-shift-chip dashboard-shift-chip-desktop">
                    <FiClock size={14} />
                    <span>{dashboardShiftLabel}</span>
                    {dashboardShiftTime && <small>{dashboardShiftTime}</small>}
                  </div>
                </div>
              )}

              <div className="dashboard-focus-card" hidden={!widgetVisible('focus')}>
                <strong>Today's Focus</strong>
                <span><FiCheckCircle /> {focusStats.loading ? 'Loading tasks…' : `${focusStats.dueToday} Tasks Today`}</span>
                <span><FiCheckCircle /> {loading.attendance ? 'Attendance Loading…' : isClockedOutToday ? 'Attendance Completed' : isWorkingToday ? 'In Progress' : isWeekendOrHolidayToday ? 'Weekly Off / Holiday' : 'Clock In Pending'}</span>
                <span><FiCalendar /> {focusStats.loading ? 'Loading tasks…' : `${focusStats.inProgress} Tasks In Progress`}</span>
              </div>

              <div className="dashboard-progress-dial" style={{ '--score': `${dailyProgressValue * 3.6}deg` }}>
                <svg className="dashboard-progress-ring" viewBox="0 0 120 120" aria-hidden="true">
                  <defs><linearGradient id="dashboard-progress-gradient" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stopColor="#7357ee" /><stop offset="100%" stopColor="#5b38e5" /></linearGradient></defs>
                  <circle className="dashboard-progress-track" cx="60" cy="60" r="51" pathLength="100" />
                  <circle className="dashboard-progress-value" cx="60" cy="60" r="51" pathLength="100" strokeDasharray={`${dailyProgressValue} 100`} />
                </svg>
                <div>
                  <span className="progress-title">Daily Progress</span>
                  <strong>{dailyProgressText}</strong>
                  <small>{dailyProgressNote}</small>
                </div>
              </div>

              <div className="dashboard-clock-section dashboard-clock-inline" hidden={!widgetVisible('clock-in')}>
                <div className="dashboard-timer-display">
                  <div className="dashboard-timer-value"><LiveTime seconds={displayTimer} running={isRunning} /></div>
                  <div className={`dashboard-timer-status ${isWorkingToday ? 'status-active-text' : 'status-inactive-text'}`}>
                    <div className={`dashboard-timer-dot ${isWorkingToday ? 'dot-active' : 'dot-inactive'}`}></div>
                    {isWorkingToday ? 'Active Timer • Live' : isClockedOutToday ? 'Attendance Completed' : 'Timer Stopped'}
                  </div>
                </div>
                <div className="dashboard-clock-buttons">
                  <button
                    onClick={() => handleActionClick('in')}
                    disabled={isRunning || isClockedOutToday || loading.attendance || !isUserInCurrentCompany || isProcessing || selfieUploading}
                    className={`dashboard-btn dashboard-btn-clockin ${(isRunning || isClockedOutToday) ? 'btn-disabled' : ''}`}
                  >
                    {isClockedOutToday ? <><FiCheckCircle size={20} /> Completed</> : <><FiPlay size={20} /> Clock In</>}
                  </button>
                  <button
                    onClick={() => setShowClockOutConfirm(true)}
                    disabled={!isRunning || loading.attendance || !isUserInCurrentCompany || isProcessing || selfieUploading}
                    className={`dashboard-btn dashboard-btn-clockout ${!isRunning ? 'btn-disabled' : ''}`}
                  >
                    <FiSquare size={20} /> Clock Out
                  </button>
                </div>
              </div>
            </div>
          </div>


          <div className="dashboard-stats-grid" hidden={!widgetVisible('stats')}>
            <div className="dashboard-stat-card stat-card-present" role="button" tabIndex={0} style={{ cursor: 'pointer' }} onClick={() => navigate('/ciisUser/attendance')} onKeyDown={event => { if (event.key === 'Enter') navigate('/ciisUser/attendance'); }}>
              <div className="stat-card-header">
                <div className="stat-icon-container icon-present"><span className="stat-image-icon stat-image-present" aria-hidden="true" /></div>
                <div className="stat-current-month">Current Month</div>
              </div>
              <div className="stat-value">{String(monthlyStats.presentDays).padStart(2, '0')} <small>Days</small></div>
              <div className="stat-label">Present</div>
              <div className="stat-footer">
                <FiTrendingUp className="stat-trend-icon" />
                <span className="stat-month-text">{getMonthlyChange(monthlyStats.presentDays, previousMonthlyStats.presentDays)}% vs {previousMonthLabel}</span>
              </div>
              <svg className="dashboard-mini-spark" viewBox="0 0 120 28"><polyline points={monthlyStats.presentDays > 0 ? "0,22 14,10 28,18 42,7 56,20 70,12 84,23 100,5 120,16" : "0,24 120,24"} /></svg>
            </div>

            <div className="dashboard-stat-card stat-card-late" role="button" tabIndex={0} style={{ cursor: 'pointer' }} onClick={() => navigate('/ciisUser/attendance')} onKeyDown={event => { if (event.key === 'Enter') navigate('/ciisUser/attendance'); }}>
              <div className="stat-card-header">
                <div className="stat-icon-container icon-late"><span className="stat-image-icon stat-image-late" aria-hidden="true" /></div>
                <div className="stat-current-month">Current Month</div>
              </div>
              <div className="stat-value">{String(monthlyStats.lateDays).padStart(2, '0')} <small>Days</small></div>
              <div className="stat-label">Late</div>
              <div className="stat-footer">
                {monthlyStats.lateDays === 0 || getMonthlyChange(monthlyStats.lateDays, previousMonthlyStats.lateDays) <= 0 ? (
                  <FiCheckCircle className="stat-trend-icon" style={{ color: '#10b981' }} />
                ) : (
                  <FiAlertTriangle className="stat-trend-icon" />
                )}
                <span className="stat-month-text">
                  {monthlyStats.lateDays === 0 ? '0 Days — On time' : `${getMonthlyChange(monthlyStats.lateDays, previousMonthlyStats.lateDays)}% vs ${previousMonthLabel}`}
                </span>
              </div>
              <svg className="dashboard-mini-spark" viewBox="0 0 120 28"><polyline points={monthlyStats.lateDays > 0 ? "0,8 14,23 28,14 42,19 56,10 70,21 84,13 100,24 120,7" : "0,24 120,24"} /></svg>
            </div>

            <div className="dashboard-stat-card stat-card-halfday" role="button" tabIndex={0} style={{ cursor: 'pointer' }} onClick={() => navigate('/ciisUser/attendance')} onKeyDown={event => { if (event.key === 'Enter') navigate('/ciisUser/attendance'); }}>
              <div className="stat-card-header">
                <div className="stat-icon-container icon-halfday"><span className="stat-image-icon stat-image-halfday" aria-hidden="true" /></div>
                <div className="stat-current-month">Current Month</div>
              </div>
              <div className="stat-value">{String(monthlyStats.halfDays).padStart(2, '0')} <small>Days</small></div>
              <div className="stat-label">Half Day</div>
              <div className="stat-footer">
                <FiActivity className="stat-trend-icon" />
                <span className="stat-month-text">{getMonthlyChange(monthlyStats.halfDays, previousMonthlyStats.halfDays)}% vs {previousMonthLabel}</span>
              </div>
              <svg className="dashboard-mini-spark" viewBox="0 0 120 28"><polyline points={monthlyStats.halfDays > 0 ? "0,19 14,7 28,13 42,9 56,22 70,15 84,20 100,10 120,12" : "0,24 120,24"} /></svg>
            </div>

            <div className="dashboard-stat-card stat-card-leave" role="button" tabIndex={0} style={{ cursor: 'pointer' }} onClick={() => navigate('/ciisUser/attendance')} onKeyDown={event => { if (event.key === 'Enter') navigate('/ciisUser/attendance'); }}>
              <div className="stat-card-header">
                <div className="stat-icon-container icon-leave"><span className="stat-image-icon stat-image-leave" aria-hidden="true" /></div>
                <div className="stat-current-month">Current Month</div>
              </div>
              <div className="stat-value">{String(monthlyStats.leavesTaken).padStart(2, '0')} <small>Days</small></div>
              <div className="stat-label">Leave</div>
              <div className="stat-footer">
                <FiCheckCircle className="stat-trend-icon" />
                <span className="stat-month-text">{getMonthlyChange(monthlyStats.leavesTaken, previousMonthlyStats.leavesTaken)}% vs {previousMonthLabel}</span>
              </div>
              <svg className="dashboard-mini-spark" viewBox="0 0 120 28"><polyline points={monthlyStats.leavesTaken > 0 ? "0,6 14,8 28,22 42,13 56,24 70,11 84,20 100,9 120,18" : "0,24 120,24"} /></svg>
            </div>

            <div className="dashboard-stat-card stat-card-absent" role="button" tabIndex={0} style={{ cursor: 'pointer' }} onClick={() => navigate('/ciisUser/attendance')} onKeyDown={event => { if (event.key === 'Enter') navigate('/ciisUser/attendance'); }}>
              <div className="stat-card-header">
                <div className="stat-icon-container icon-absent"><span className="stat-image-icon stat-image-absent" aria-hidden="true" /></div>
                <div className="stat-current-month">Current Month</div>
              </div>
              <div className="stat-value">{String(monthlyStats.absentDays).padStart(2, '0')} <small>Days</small></div>
              <div className="stat-label">Absent</div>
              <div className="stat-footer">
                {monthlyStats.absentDays === 0 || getMonthlyChange(monthlyStats.absentDays, previousMonthlyStats.absentDays) <= 0 ? (
                  <FiCheckCircle className="stat-trend-icon" style={{ color: '#10b981' }} />
                ) : (
                  <FiAlertCircle className="stat-trend-icon" />
                )}
                <span className="stat-month-text">
                  {monthlyStats.absentDays === 0 ? '0 Days — No absences' : `${getMonthlyChange(monthlyStats.absentDays, previousMonthlyStats.absentDays)}% vs ${previousMonthLabel}`}
                </span>
              </div>
              <svg className="dashboard-mini-spark" viewBox="0 0 120 28"><polyline points={monthlyStats.absentDays > 0 ? "0,7 14,9 28,24 42,19 56,22 70,11 84,25 100,18 120,20" : "0,24 120,24"} /></svg>
            </div>
          </div>

          <div className="dashboard-content-grid">

            <div className="dashboard-calendar-card" hidden={!widgetVisible('calendar')}>
              <div className="calendar-header">
                <div className="calendar-title-section">
                  <div className="calendar-icon-container"><FiCalendar className="calendar-icon" /></div>
                  <div>
                    <h2 className="calendar-title">Attendance Calendar</h2>
                  </div>
                </div>
                <div className="calendar-controls">
                  <button onClick={handlePrevMonth} className="calendar-nav-btn" aria-label="Previous month" disabled={isMonthBeforeJoin(calendarYear, calendarMonth)}>
                    <FiChevronLeft className="nav-icon" />
                  </button>
                  <strong className="calendar-current-month">{monthNames[calendarMonth]} {calendarYear}</strong>
                  <button onClick={resetToCurrentMonth} className="calendar-today-btn">Today</button>
                  <button onClick={handleNextMonth} className="calendar-nav-btn" aria-label="Next month">
                    <FiChevronRight className="nav-icon" />
                  </button>
                </div>
              </div>

              {isMonthBeforeJoin(calendarYear, calendarMonth) && (
                <div className="calendar-before-join-message">
                  <FiClock size={16} />
                  <span>You joined on {formattedJoinDate}. No attendance records before this date.</span>
                </div>
              )}

              <div className="calendar-body">
                <div className="calendar-week-header">
                  {daysOfWeek.map(day => <div key={day} className="calendar-day-header">{day}</div>)}
                </div>
                <div className="calendar-grid">
                  {calendarDays.map((week, weekIndex) => (
                    <div key={weekIndex} className="calendar-week">
                      {week.map((day, dayIndex) => (
                        <div key={dayIndex} className="calendar-day-wrapper">
                          {day ? (
                            <div className="calendar-day-container">
                              <div
                                onClick={() => setSelectedCalendarDate(new Date(calendarYear, calendarMonth, day))}
                                className={`calendar-day ${getDayStatus(day) || 'empty'} ${isToday(day) ? 'day-today' : ''} ${isSelectedDay(day) ? 'day-selected' : ''}`}
                                title={
                                  getDayStatus(day) === 'holiday'
                                    ? `🎉 Holiday: ${holidayTitles[`${calendarYear}-${calendarMonth}-${day}`] || 'Holiday'}`
                                    : isBeforeJoinDate(new Date(calendarYear, calendarMonth, day))
                                      ? 'Before joining date'
                                      : getDayStatus(day) === 'weekend' ? 'Weekly Off'
                                      : getDayStatus(day)?.charAt(0).toUpperCase() + getDayStatus(day)?.slice(1) || 'No Record'
                                }
                                data-holiday-title={getDayStatus(day) === 'holiday' ? holidayTitles[`${calendarYear}-${calendarMonth}-${day}`] : ''}
                              >
                                <span className="day-number">{day}</span>
                                {getDayStatus(day) && <span className="day-status-icon" aria-hidden="true" />}
                              </div>
                              {isToday(day) && <div className="today-indicator"></div>}
                            </div>
                          ) : <div className="calendar-empty-day"></div>}
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              </div>

              <div className="attendance-day-summary">
                <div className="attendance-summary-head">
                  <strong>{(selectedCalendarDate || currentDate).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' })}</strong>
                  <span className={`attendance-summary-status attendance-summary-status--${selectedDateStatusMeta.className}`}>
                    {selectedDateStatusMeta.label}
                  </span>
                </div>
                <dl>
                  <div><dt>Check In</dt><dd>{formatClockTime(selectedDateAttendance?.inTime)}</dd></div>
                  <div><dt>Check Out</dt><dd>{isSelectedDateToday && isRunning ? 'In progress' : formatClockTime(selectedDateAttendance?.outTime)}</dd></div>
                  <div><dt>Total Working</dt><dd>{isSelectedDateToday ? totalWorkingDisplay : (formatTotalTimeValue(selectedDateAttendance?.totalTime) || (selectedDateAttendance?.inTime ? '00:00:00' : '—'))}</dd></div>
                  <div><dt>Late</dt><dd>{selectedDateAttendance ? (['LATE', 'HALF DAY'].includes(normalizeAttendanceStatus(selectedDateAttendance.status)) ? `Yes${selectedDateAttendance.lateBy && selectedDateAttendance.lateBy !== '00:00:00' ? ` (${selectedDateAttendance.lateBy})` : ''}` : 'No') : '--'}</dd></div>
                  <div><dt>Break Time</dt><dd>{isSelectedDateToday && breakStatus?.onBreak ? <LiveTime seconds={breakSeconds} running /> : formatBreakTime(isSelectedDateToday ? breakSeconds : getTrackedBreakSeconds(selectedDateAttendance))}</dd></div>
                  <div><dt>Tasks Completed</dt><dd>{isSelectedDateToday ? (focusStats.loading ? '—' : focusStats.completedToday) : taskActivity.filter(t => getIndiaDateKey(t.date) === getIndiaDateKey(selectedCalendarDate) && String(t.status || '').toLowerCase().includes('complete')).length}</dd></div>
                </dl>
                <button onClick={() => navigate('/ciisUser/attendance')}>View Full Attendance</button>
              </div>

              <div className="calendar-legend">
                <div className="legend-item"><div className="legend-color color-present"></div><span>Present</span></div>
                <div className="legend-item"><div className="legend-color color-late"></div><span>Late</span></div>
                <div className="legend-item"><div className="legend-color color-halfday"></div><span>Half Day</span></div>
                <div className="legend-item"><div className="legend-color color-leave"></div><span>Leave</span></div>
                <div className="legend-item"><div className="legend-color color-absent"></div><span>Absent</span></div>
                <div className="legend-item"><div className="legend-color color-weekend"></div><span>Weekly Off</span></div>
                <div className="legend-item"><div className="legend-color color-holiday"></div><span>Holiday 🎉</span></div>
                <div className="legend-item"><div className="legend-color color-before-join"></div><span>Before Joining</span></div>
              </div>
            </div>


            <div className="dashboard-activity-card" hidden={!widgetVisible('activity')}>
              <div className="activity-header">
                <div className="activity-title-section">
                  <div className="activity-icon-container"><span className="activity-header-image-icon" aria-hidden="true" /></div>
                  <div>
                    <h2 className="activity-title">Recent Activity</h2>
                  </div>
                </div>
                <button onClick={() => setShowAllActivities(true)} className="activity-view-all">View All</button>
              </div>

              <div className="activity-list">

                {loading.attendance && recentActivity.length > 0 && <RefreshOverlay />}


                {activityWithBreaks.slice(0, 5).map((item, index) => {
                  if (['clock-in', 'clock-out', 'lunch', 'break'].includes(item.type)) {
                    const date = new Date(item.date);
                    return (
                      <div key={`${item.type}-${index}`} className={`activity-item timeline-activity activity-type-${item.type}`}>
                        <time className="activity-timeline-time">
                          {item.displayTime || (Number.isNaN(date.getTime()) ? '--:--' : date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))}
                          <small style={{ display: 'block', fontSize: '7.5px', color: '#8b96aa', fontWeight: 600 }}>{formatActivityDateLabel(item.date)}</small>
                        </time>
                        <div className="activity-item-content">
                          <div className="activity-status-icon status-default"><span className="timeline-css-icon" /></div>
                          <div className="activity-details"><div className="activity-title">{item.title}</div><div className="activity-time">{item.subtitle}</div></div>
                        </div>
                        <div className={`activity-status ${item.status === 'MISSED PUNCH' ? 'status-absent' : 'status-present'}`}>{formatActivityStatusLabel(item.status || 'PRESENT')}</div>
                      </div>
                    );
                  }

                  if (item.type === 'holiday') {
                    const date = new Date(item.date);
                    return (
                      <div key={`holiday-${index}`} className="activity-item holiday-item">
                        <div className="activity-item-content">
                          <div className="activity-status-icon status-holiday">
                            <CalendarDays className="status-icon" />
                          </div>
                          <div className="activity-details">
                            <div className="activity-date">
                              {date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}
                              <span className="holiday-badge">🎉 Holiday</span>
                            </div>
                            <div className="activity-title">{item.title}</div>
                          </div>
                        </div>
                        <div className="activity-status status-holiday">Holiday</div>
                      </div>
                    );
                  }

                  if (item.type === 'task') {
                    const date = new Date(item.date);
                    return (
                      <div key={`task-${index}`} className="activity-item timeline-activity activity-type-task">
                        <time className="activity-timeline-time">
                          {Number.isNaN(date.getTime()) ? '--:--' : date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          <small style={{ display: 'block', fontSize: '7.5px', color: '#8b96aa', fontWeight: 600 }}>{formatActivityDateLabel(item.date)}</small>
                        </time>
                        <div className="activity-item-content">
                          <div className="activity-status-icon status-default">
                            <span className="timeline-css-icon" />
                          </div>
                          <div className="activity-details">
                            <div className="activity-title">{item.title}</div>
                            {item.assignedTo && (
                              <div className="activity-time">
                                <FiUser size={12} /> {item.assignedTo}
                              </div>
                            )}
                          </div>
                        </div>
                        <div className="activity-status status-default">{formatActivityStatusLabel(item.status || 'pending')}</div>
                      </div>
                    );
                  }


                  const date = new Date(item.date);
                  return (
                    <div key={index} className="activity-item">
                      <div className="activity-item-content">
                        <div className={`activity-status-icon ${getStatusColor(item.status)}`}>
                          {item.status === 'PRESENT' && <CheckCircle2 className="status-icon" />}
                          {item.status === 'LATE' && <CalendarClock className="status-icon" />}
                          {item.status === 'HALF DAY' && <Coffee className="status-icon" />}
                          {item.status === 'ABSENT' && <LogOut className="status-icon" />}
                          {!['PRESENT', 'LATE', 'HALF DAY', 'ABSENT'].includes(item.status) && <Play className="status-icon" />}
                        </div>
                        <div className="activity-details">
                          <div className="activity-date">
                            {date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}
                          </div>
                          <div className="activity-time">
                            <MdAccessTime size={12} /> {item.totalTime || '--:--:--'}
                          </div>
                        </div>
                      </div>
                      <div className={`activity-status ${getStatusColor(item.status)}`}>{formatActivityStatusLabel(item.status)}</div>
                    </div>
                  );
                })}


                {!activityWithBreaks.length && (
                  <div className="activity-empty-state">
                    <div className="empty-icon-container"><FiClock className="empty-icon" /></div>
                    <p className="empty-title">No activity found</p>
                    <p className="empty-subtitle">
                      {userJoinDate ? `You joined on ${formattedJoinDate}. Records will appear after this date.` : 'Your activity will appear here'}
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="dashboard-month-info">
            <div className="month-info-content">
              <div className="month-info-left">
                <div className="month-info-title">
                  <div className="month-info-icon"><FiCalendar /></div>
                  <h3>Current Month: {monthNames[currentMonth]} {currentYear}</h3>
                </div>
                <p className="month-info-description">
                  Stats show only this month's data. Calendar displays complete attendance history from your join date.
                  {userJoinDate && <span className="month-info-note"> Dates before {formattedJoinDate} are shown in white.</span>}
                </p>
              </div>
              <div className="month-info-right">
                <div className="month-current-day">{new Date().getDate()}</div>
                <div className="month-current-info">{monthNames[currentMonth].substring(0, 3)} • Today</div>
                <div className="month-day-count">Day {currentDate.getDate()} of {new Date(currentYear, currentMonth + 1, 0).getDate()}</div>
              </div>
            </div>
          </div>
          <section className="dashboard-insights-row">
            <article className="dashboard-insight-card dashboard-task-overview" hidden={!widgetVisible('tasks')}>
              <div className="dashboard-section-heading"><strong>Task Overview</strong><button onClick={() => navigate('/ciisUser/task-management?period=all')}>View all</button></div>
              {dashboardTaskStats.loading ? <div className="dashboard-empty-schedule">Loading task overview...</div> : <div className="task-overview-body">
                <div className="task-donut" style={{ background: taskDonutGradient }}><span><b>{taskSummary.total}</b>Total Tasks</span></div>
                <div className="task-legend">
                  <span><i className="green" />Completed <b>{taskSummary.completed} ({taskSummary.total ? Math.round(taskSummary.completed / taskSummary.total * 100) : 0}%)</b></span>
                  <span><i className="blue" />In Progress <b>{taskSummary.inProgress} ({taskSummary.total ? Math.round(taskSummary.inProgress / taskSummary.total * 100) : 0}%)</b></span>
                  <span><i className="orange" />Pending <b>{taskSummary.pending} ({taskSummary.total ? Math.round(taskSummary.pending / taskSummary.total * 100) : 0}%)</b></span>
                  <span><i className="purple" />On Hold <b>{taskSummary.onHold} ({taskSummary.total ? Math.round(taskSummary.onHold / taskSummary.total * 100) : 0}%)</b></span>
                  <span><i className="red" />Overdue <b>{taskSummary.overdue} ({taskSummary.total ? Math.round(taskSummary.overdue / taskSummary.total * 100) : 0}%)</b></span>
                  {taskSummary.cancelled > 0 && <span><i className="grey" style={{ background: '#94a3b8' }} />Cancelled <b>{taskSummary.cancelled} ({taskSummary.total ? Math.round(taskSummary.cancelled / taskSummary.total * 100) : 0}%)</b></span>}
                </div>
              </div>}
            </article>
            <article className={`dashboard-insight-card dashboard-productivity-card ${hoveredProductivityDay ? 'has-active-tooltip' : ''}`} hidden={!widgetVisible('productivity')}>
              <div className="dashboard-section-heading productivity-heading">
                <strong>Productivity Score</strong>
                <div className="productivity-heading-actions">
                  <select
                    value={productivityPeriod}
                    onChange={event => {
                      setHoveredProductivityDay(null);
                      setProductivityPeriod(event.target.value);
                    }}
                    aria-label="Productivity period"
                  >
                    <option value="today">Today</option>
                    <option value="week">This Week</option>
                    <option value="month">This Month</option>
                    <option value="sixMonths">Last 6 Months</option>
                  </select>
                  <em className={`productivity-score-value productivity-score-${productivityTone}`}>
                    {productivityData.loading ? '—' : (
                      <>
                        <b>{productivityScore}%</b>
                        <small>
                          {productivityData.grade ? `Grade ${productivityData.grade} · ` : ''}
                          {productivityData.counts?.tasks > 0
                            ? `${productivityData.counts.completed || 0}/${productivityData.counts.tasks} tasks`
                            : productivityLabel}
                        </small>
                      </>
                    )}
                  </em>
                </div>
              </div>
              {productivityData.error && <div className="productivity-filter-error">{productivityData.error}</div>}
              {productivityData.loading ? <div className="dashboard-empty-schedule">Loading productivity...</div> : productivityTrend.some(day => day.hasData) ? (
                <div className={`productivity-chart ${productivityData.refreshing ? 'is-refreshing' : ''}`}>
                  <div className="productivity-axis"><span>100</span><span>50</span><span>0</span></div>
                  <svg viewBox="0 0 340 120" preserveAspectRatio="none">
                    <polyline points={productivityScore === 0 && productivityTrend.every(d => (d.score || 0) === 0)
                      ? '12,116 328,116'
                      : productivityTrend.length === 1
                        ? `12,${productivityTrend[0].y} 328,${productivityTrend[0].y}`
                        : productivityTrend.map(day => `${day.x},${day.y}`).join(' ')} />
                    <g>{productivityTrend.map((day, index) => <circle
                      key={`${day.date.toISOString()}-${day.label || 'point'}-${index}`}
                      cx={day.x}
                      cy={day.y}
                      r="5"
                      tabIndex="0"
                      onMouseEnter={() => setHoveredProductivityDay(day)}
                      onMouseLeave={() => setHoveredProductivityDay(null)}
                      onFocus={() => setHoveredProductivityDay(day)}
                      onBlur={() => setHoveredProductivityDay(null)}
                    />)}</g>
                  </svg>
                  {hoveredProductivityDay && (
                    <div
                      className={[
                        'productivity-tooltip',
                        hoveredProductivityDay.x >= 235
                          ? 'productivity-tooltip--right'
                          : hoveredProductivityDay.x <= 105
                            ? 'productivity-tooltip--left'
                            : '',
                        hoveredProductivityDay.y < 62 ? 'productivity-tooltip--below' : '',
                      ].filter(Boolean).join(' ')}
                      style={{
                        left: `${Math.min(96, Math.max(4, (hoveredProductivityDay.x / 340) * 100))}%`,
                        top: hoveredProductivityDay.y < 62
                          ? `${Math.min(95, hoveredProductivityDay.y + 10)}px`
                          : `${Math.max(4, hoveredProductivityDay.y - 10)}px`,
                      }}
                    >
                      <strong>{hoveredProductivityDay.label}</strong>
                      <span>Performance <b>{hoveredProductivityDay.score}%</b></span>
                      <span>Tasks <b>{hoveredProductivityDay.completed}/{hoveredProductivityDay.total} completed</b></span>
                      <span>Attendance <b>{hoveredProductivityDay.attendanceScore === null || hoveredProductivityDay.attendanceScore === undefined ? 'No record' : `${hoveredProductivityDay.attendanceScore}%`}</b></span>
                      {hoveredProductivityDay.breakdown?.onTimeDelivery !== null && hoveredProductivityDay.breakdown?.onTimeDelivery !== undefined && (
                        <span>On-Time SLA <b>{hoveredProductivityDay.breakdown.onTimeDelivery}%</b></span>
                      )}
                    </div>
                  )}
                  <div className={`productivity-x-axis ${productivityData.granularity === 'monthly' ? 'is-monthly' : ''}`}>{productivityAxisLabels.map((day, index) => {
                    const [primary, secondary] = String(day.label || '').split(' ');
                    return <span key={`${day.date.toISOString()}-${index}`} style={{ left: `${(day.x / 340) * 100}%` }}><b>{primary}</b>{secondary && <small>{secondary}</small>}</span>;
                  })}</div>
                </div>
              ) : <div className="dashboard-empty-schedule">No tasks recorded for this period</div>}
              {productivityData.refreshing && <div className="productivity-refreshing" aria-label="Refreshing productivity" />}
            </article>
            <article className="dashboard-insight-card dashboard-projects-card" hidden={!widgetVisible('projects')}>
              <div className="dashboard-section-heading"><strong>Top Projects</strong><button onClick={() => navigate('/ciisUser/project')}>View All</button></div>
              <div className="project-progress-list">
                {topProjects.map((project, index) => {
                  const icons = [BriefcaseBusiness, Smartphone, LayoutDashboard];
                  const ProjectIcon = icons[index % icons.length];
                  const projectName = project.projectName || project.name || project.title || 'Untitled project';
                  return <div key={project._id || project.id || index}><span><ProjectIcon /><strong title={projectName}>{projectName}</strong><b>{project.progress}%</b></span><i><em style={{ width: `${project.progress}%` }} /></i><small>{project.taskCount} task{project.taskCount === 1 ? '' : 's'}{project.isOverdue && <em className="project-overdue-flag" style={{ marginLeft: 6, color: '#dc2626', fontStyle: 'normal', fontWeight: 700 }}>· Overdue</em>}</small></div>;
                })}
                {projectsLoading && <div className="dashboard-empty-schedule">Loading projects...</div>}
                {!projectsLoading && !topProjects.length && <div className="dashboard-empty-schedule">No project data available</div>}
              </div>
            </article>
          </section>
        </main>

        <aside className="dashboard-right-rail">
          <section className="dashboard-clock-section dashboard-clock-rail" hidden={!widgetVisible('clock-in')}>
            <div className={`dashboard-live-label ${isWorkingToday ? 'is-live' : isClockedOutToday ? 'is-done' : 'is-idle'}`}><i /> {isWorkingToday ? 'Live' : isClockedOutToday ? 'Completed' : isWeekendOrHolidayToday ? 'Weekly Off' : 'Not Clocked In'}</div>
            <div className="dashboard-timer-display">
              <div className="dashboard-timer-value"><LiveTime seconds={displayTimer} running={isRunning} /> <small>hrs</small></div>
              <div className="dashboard-clock-date">{currentDate.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' })}</div>
            </div>
            <div className="dashboard-clock-buttons">
              <button
                onClick={() => handleActionClick('in')}
                disabled={isRunning || isClockedOutToday || loading.attendance || !isUserInCurrentCompany || isProcessing || selfieUploading}
                className={`dashboard-btn dashboard-btn-clockin ${(isRunning || isClockedOutToday) ? 'btn-disabled' : ''}`}
              >
                {isClockedOutToday ? <><FiCheckCircle size={17} /> Completed</> : <><FiPlay size={17} /> Clock In</>}
              </button>
              <button onClick={() => setShowClockOutConfirm(true)} disabled={!isRunning || loading.attendance || !isUserInCurrentCompany || isProcessing || selfieUploading} className={`dashboard-btn dashboard-btn-clockout ${!isRunning ? 'btn-disabled' : ''}`}><FiSquare size={15} /> Clock Out</button>
            </div>
          </section>

          {widgetVisible('break') && <BreakCard variant="dashboard" initialData={breakStatus} />}

          <section className="dashboard-side-panel dashboard-schedule-panel" hidden={!widgetVisible('schedule')}>
            <div className="dashboard-section-heading"><strong>Upcoming Schedule</strong><button onClick={() => navigate('/ciisUser/employee-meeting')}>View All</button></div>
            {upcomingMeetings.slice(0, 3).map((meeting, index) => (
              <button className="schedule-row" key={meeting._id || meeting.id || index} onClick={() => navigate('/ciisUser/employee-meeting')}>
                <time>{meeting.scheduledAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time>
                <span>
                  <strong>{meeting.title || meeting.subject || meeting.agenda || 'Scheduled Meeting'}</strong>
                  <small>{meeting.scheduledAt.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })}{meeting.description ? ` • ${meeting.description}` : ''}</small>
                </span>
                {meeting.meetingLink || meeting.link || String(meeting.mode || '').toLowerCase().includes('online') ? <Video className="schedule-channel-icon" /> : <CalendarClock className="schedule-channel-icon" />}
              </button>
            ))}
            {!upcomingMeetings.length && (
              <div className="schedule-empty-state">
                <div className="schedule-empty-visual" aria-hidden="true">
                  <CheckCircle2 />
                  <span />
                </div>
                <div className="schedule-empty-copy">
                  <strong>No meetings scheduled</strong>
                  <p>Your schedule is clear for now.</p>
                </div>
              </div>
            )}
          </section>

          <section className="dashboard-side-panel dashboard-quick-actions-panel" hidden={!widgetVisible('quick-actions')}>
            <div className="dashboard-section-heading"><strong>Quick Actions</strong></div>
            <div className="dashboard-quick-grid">
              {visibleQuickActions.map(action => <button key={action.label} onClick={() => openQuickAction(action)} className={!action.fields ? 'quick-action-static' : ''} title={!action.fields ? 'Coming soon' : action.label}><i className={action.tone}>{action.icon}</i><span>{action.label}</span></button>)}
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
};

export default UserDashboard;
