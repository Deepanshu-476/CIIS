import { accountStorage, endTabSession } from '../../utils/authSession';
import { hasOverdueStatus, OVERDUE_STATUS_MESSAGE } from '../../utils/taskStatusAccess';
import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import axios from '../../utils/axiosConfig';
import { createTaskStatusSaver } from '../../utils/taskStatusSave';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  FiPlus, FiCalendar, FiInfo, FiPaperclip, FiMic, FiFileText,
  FiCheck, FiX, FiAlertCircle, FiUser, FiBell, FiRefreshCw,
  FiMessageSquare, FiActivity, FiDownload, FiClock, FiCheckCircle,
  FiXCircle, FiFilter, FiSearch, FiLogOut, FiMessageCircle,
  FiBarChart2, FiTrendingUp, FiList, FiPause, FiTarget, FiUsers,
  FiSlash, FiImage, FiCamera, FiTrash2, FiZoomIn, FiCheckSquare,
  FiGlobe, FiSun, FiRotateCcw, FiAlertTriangle, FiFlag, FiArrowDownCircle,
  FiRepeat
} from 'react-icons/fi';
import "../Css/TaskManagement.css";

// Meeting tasks carry their CIIS Meet link in the description ("Join here: .../ciisUser/meet/abc-defg-hij").
const meetingCodeFromTask = (task) => {
  const match = String(task?.description || '').match(/\/ciisUser\/meet\/([a-z]{3}-[a-z]{4}-[a-z]{3})/i);
  return match ? match[1].toLowerCase() : '';
};
const meetingJoinButtonStyle = {
  marginTop: '6px',
  padding: '4px 10px',
  border: 0,
  borderRadius: '6px',
  background: '#2563eb',
  color: '#fff',
  fontSize: '12px',
  fontWeight: 600,
  cursor: 'pointer',
};
import "../Css/TaskManagementPolish.css";
import TaskDetailsModal from '../components/TaskDetailsModal';
import CheckpointTimeSummary from '../components/CheckpointTimeSummary';
import ExtensionRequestModal from '../components/ExtensionRequestModal';
import { ExtensionStatusPill, ExtensionStatusNote } from '../components/ExtensionStatusPill';
import DownwardStatusSelect from '../components/DownwardStatusSelect';
import API_URL, { UPLOAD_FALLBACK_ORIGINS } from '../../config';
import { getCompanyScopedClientParams } from '../utils/clientPortalData';
import { getStoredUploadUrl } from '../utils/storedUploadUrl';
import { useSocket } from '../../context/SocketContext';
import useTaskRealtime, { invalidateTaskManagementCache } from '../../hooks/useTaskRealtime';


const getImageUrl = (imagePath) => {
  if (!imagePath) return '';
  const rawPath = typeof imagePath === 'string' ? imagePath : getRemarkImagePath(imagePath);
  if (!rawPath) return '';

  if (rawPath.startsWith('http://') || rawPath.startsWith('https://')) {
    return rawPath;
  }

  const storedUploadUrl = getStoredUploadUrl(rawPath, API_URL);
  if (storedUploadUrl) return storedUploadUrl;

  const baseUrl = API_URL;
  const baseUrlWithoutApi = baseUrl.replace(/\/api$/, '');

  let cleanPath = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
  
  if (cleanPath.startsWith('client-remarks/')) {
    return `${baseUrlWithoutApi}/uploads/${cleanPath}`;
  }
  
  if (cleanPath.startsWith('remarks/')) {
    return `${baseUrlWithoutApi}/uploads/${cleanPath}`;
  }
  
  if (cleanPath.includes('client-remarks')) {
    return `${baseUrlWithoutApi}/${cleanPath}`;
  }
  
  const filename = cleanPath.split('/').pop();
  
  const possiblePaths = [
    `${baseUrlWithoutApi}/uploads/${filename}`,
    `${baseUrl}/uploads/${filename}`,
    `${baseUrlWithoutApi}/uploads/tasks/${filename}`,
    `${baseUrlWithoutApi}/uploads/client-remarks/${filename}`,
    `${baseUrlWithoutApi}/uploads/remarks/client-remarks/${filename}`,
    `${baseUrlWithoutApi}/client-remarks/${filename}`
  ];
  
  return possiblePaths[0];
};

// Same upload path on every known backend origin; app uploads live on the app backend.
const getImageUrlCandidates = (primaryUrl) => {
  if (!primaryUrl) return [];
  const match = primaryUrl.match(/^https?:\/\/[^/]+\/(?:api\/)?(uploads\/[^?#]*)/i);
  if (!match) return [primaryUrl];
  const uploadPath = match[1];
  const filename = uploadPath.split('/').pop();
  const urls = [primaryUrl];
  UPLOAD_FALLBACK_ORIGINS.filter(Boolean).forEach(origin => {
    const base = origin.replace(/\/+$/, '');
    urls.push(`${base}/${uploadPath}`);
  });
  UPLOAD_FALLBACK_ORIGINS.filter(Boolean).forEach(origin => {
    const base = origin.replace(/\/+$/, '');
    urls.push(
      `${base}/uploads/tasks/${filename}`,
      `${base}/uploads/remarks/${filename}`,
      `${base}/uploads/client-remarks/${filename}`,
      `${base}/uploads/remarks/client-remarks/${filename}`,
      `${base}/uploads/${filename}`
    );
  });
  return [...new Set(urls)];
};

const getAttachmentPath = (file) => {
  if (!file) return '';
  if (typeof file === 'string') return file;
  return file.path || file.url || file.filename || '';
};

const downloadTaskAttachment = async (attachment) => {
  const primaryUrl = getImageUrl(getAttachmentPath(attachment));
  if (!primaryUrl) return;
  const fileName = getAttachmentName(attachment);
  const candidates = getImageUrlCandidates(primaryUrl);

  for (const url of candidates) {
    try {
      const response = await fetch(url);
      if (!response.ok) continue;
      const blob = await response.blob();
      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 2000);
      return;
    } catch {
      // Try next fallback origin/path
    }
  }

  const fallbackLink = document.createElement('a');
  fallbackLink.href = primaryUrl;
  fallbackLink.download = fileName;
  fallbackLink.target = '_blank';
  fallbackLink.rel = 'noopener noreferrer';
  document.body.appendChild(fallbackLink);
  fallbackLink.click();
  fallbackLink.remove();
};

const formatFileSize = (bytes = 0) => {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(0.1, bytes / 1024).toFixed(1)} KB`;
};

const createEmptyCheckpoint = () => ({
  title: '',
  completed: false
});

const getCleanCheckpoints = (checkpoints = []) => (
  Array.isArray(checkpoints)
    ? checkpoints
        .map(item => ({
          _id: item?._id || item?.id,
          title: String(item?.title || '').trim(),
          completed: Boolean(item?.completed)
        }))
        .filter(item => item.title)
    : []
);

const REMINDER_OPTIONS = [
  { value: 'hourly', label: 'Every 1 hour' },
  { value: 'halfHourly', label: 'Every 30 minutes' },
  { value: 'oneHourBefore', label: '1 hour before due time' },
];

const createDefaultReminderSettings = () => ({
  enabled: false,
  options: [],
  reminderTime: null,
  customTime: '',
  repeatIntervalMinutes: '',
  minutesBeforeDue: '',
});

const normalizeReminderSettings = (settings = {}) => {
  const options = Array.isArray(settings?.options) ? settings.options.filter(Boolean) : [];
  const reminderTime = settings?.reminderTime || null;
  const customTime = settings?.customTime || (reminderTime ? new Date(reminderTime).toISOString().slice(0, 16) : '');
  const repeatIntervalMinutes = settings?.repeatIntervalMinutes ? Number(settings.repeatIntervalMinutes) : null;
  const minutesBeforeDue = settings?.minutesBeforeDue ? Number(settings.minutesBeforeDue) : null;
  const hasOptionsOrCustom = options.length > 0 || Boolean(reminderTime || customTime || repeatIntervalMinutes || minutesBeforeDue);
  return {
    enabled: Boolean(settings?.enabled) && hasOptionsOrCustom,
    options,
    reminderTime,
    customTime,
    repeatIntervalMinutes: repeatIntervalMinutes || '',
    minutesBeforeDue: minutesBeforeDue || '',
  };
};

const formatActiveReminderLabels = (settings) => {
  if (!settings || !settings.enabled) return 'None';
  const labels = [];
  if (Array.isArray(settings.options)) {
    settings.options.forEach(opt => {
      const found = REMINDER_OPTIONS.find(o => o.value === opt);
      if (found) labels.push(found.label);
    });
  }
  if (settings.repeatIntervalMinutes) {
    labels.push(`Repeats every ${settings.repeatIntervalMinutes} min`);
  }
  if (settings.minutesBeforeDue) {
    labels.push(`${settings.minutesBeforeDue} min before due`);
  }
  if (settings.customTime) {
    labels.push(`One-time: ${format12HourDateTime(settings.customTime)}`);
  }
  return labels.length ? labels.join(' • ') : 'Enabled';
};

const format12HourTime = (dateInput) => {
  if (!dateInput) return '';
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
};

const format12HourDateTime = (dateInput) => {
  if (!dateInput) return '';
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '';
  const dateStr = d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const timeStr = d.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
  return `${dateStr}, ${timeStr}`;
};

const formatReminderPreviewTime = (dueDateTime, option) => {
  if (!dueDateTime) return '';
  const dueDate = new Date(dueDateTime);
  if (Number.isNaN(dueDate.getTime())) return '';
  const dueTime12h = format12HourTime(dueDate);

  if (option === 'oneHourBefore') {
    const preview = new Date(dueDate.getTime() - 60 * 60 * 1000);
    return `Reminder: ${format12HourDateTime(preview)} (Due time: ${dueTime12h})`;
  }
  if (option === 'hourly') {
    return `Popup & notification every 1 hour before due time (${dueTime12h})`;
  }
  if (option === 'halfHourly') {
    return `Popup & notification every 30 minutes before due time (${dueTime12h})`;
  }
  return '';
};

const playReminderChime = () => {
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;
    const ctx = new AudioContextClass();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.type = 'sine';
    const now = ctx.currentTime;
    osc.frequency.setValueAtTime(587.33, now);
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.15);
    gain.gain.setValueAtTime(0.2, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
    osc.start(now);
    osc.stop(now + 0.5);
  } catch (e) {
    // Ignore audio restrictions
  }
};

const triggerBrowserNotification = async (title, body) => {
  try {
    if (typeof window !== 'undefined' && window.__ciisSpeakNotification) {
      window.__ciisSpeakNotification({ title, message: body, type: 'task_due_reminder' });
    }
    if (!('Notification' in window)) return;
    if (Notification.permission === 'granted') {
      new Notification(title, { body, icon: '/favicon.ico' });
      return;
    }
    if (Notification.permission !== 'denied') {
      const permission = await Notification.requestPermission();
      if (permission === 'granted') {
        new Notification(title, { body, icon: '/favicon.ico' });
      }
    }
  } catch (e) {
    // Ignore notification error
  }
};

const getAttachmentName = (file) => {
  if (!file) return 'Attachment';
  if (typeof file === 'string') return file.split('/').pop() || 'Attachment';
  return file.originalName || file.filename || getAttachmentPath(file).split('/').pop() || 'Attachment';
};

const isImageAttachment = (file) => {
  const value = `${file?.mimeType || file?.mimetype || getAttachmentPath(file) || getAttachmentName(file)}`.toLowerCase();
  return /\.(png|jpe?g|webp|gif)$/i.test(value) || value.startsWith('image/');
};

const getRemarkImagePath = (image) => {
  if (!image) return '';
  if (typeof image === 'string') return image;
  return image.url || image.path || image.image || image.filename || '';
};

const getRemarkImages = (remark) => {
  const paths = [];
  if (Array.isArray(remark?.images)) {
    remark.images.forEach(image => {
      const path = getRemarkImagePath(image);
      if (path) paths.push(path);
    });
  }
  if (remark?.image) paths.push(remark.image);
  return [...new Set(paths)];
};

const normalizeRemark = (remark = {}) => {
  const images = getRemarkImages(remark).map(path => ({
    url: path,
    filename: path.split('/').pop(),
    originalName: path.split('/').pop(),
    size: 0,
    mimeType: 'image/jpeg'
  }));

  return {
    ...remark,
    text: remark.text || remark.remark || remark.message || remark.remarks || '',
    userName: remark.userName || remark.user?.name || remark.createdBy?.name || '',
    images
  };
};


const getClientNameFromTask = (task) => {
  if (task.clientName && task.clientName !== 'Unknown Client') {
    return task.clientName;
  }
  
  if (task.clientId && typeof task.clientId === 'object') {
    if (task.clientId.company) {
      return task.clientId.company;
    }
    if (task.clientId.email) {
      return task.clientId.email.split('@')[0];
    }
  }
  
  if (task.clientCompany) {
    return task.clientCompany;
  }
  
  return 'N/A';
};

const getUserDisplayName = (value, fallback = 'Unknown') => {
  if (!value) return fallback;
  if (typeof value === 'string') return value;
  return value.name || value.email || value._id || value.id || fallback;
};

const getValueId = (value) => {
  if (!value) return '';
  if (typeof value === 'string') return value;
  return value._id || value.id || '';
};


const normalizeStatus = (status) => {
  if (!status) return 'pending';
  
  const statusMap = {
    'In Progress': 'in-progress',
    'In-Progress': 'in-progress',
    'inprogress': 'in-progress',
    'in progress': 'in-progress',
    'in_progress': 'in-progress',
    'Pending': 'pending',
    'Completed': 'completed',
    'Overdue': 'overdue',
    'Rejected': 'rejected',
    'On Hold': 'onhold',
    'OnHold': 'onhold',
    'on hold': 'onhold',
    'onhold': 'onhold',
    'Reopen': 'reopen',
    'Cancelled': 'cancelled',   
    'cancelled': 'cancelled'
  };
  
  return statusMap[status] || status.toLowerCase();
};

const OVERDUE_LOCKED_STATUSES = new Set([
  'completed',
  'approved',
  'rejected',
  'cancelled',
  'onhold',
  'overdue'
]);

const canMoveToOverdue = (status) => {
  const normalized = normalizeStatus(status);
  return !OVERDUE_LOCKED_STATUSES.has(normalized);
};

const getLocalDateStart = (value = new Date()) => {
  const date = value instanceof Date ? new Date(value) : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  date.setHours(0, 0, 0, 0);
  return date;
};

const parseLocalDateInput = (value) => {
  if (!value) return null;
  if (value instanceof Date) return getLocalDateStart(value);
  const match = String(value).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (match) {
    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  }
  return getLocalDateStart(value);
};

const isSameLocalDay = (left, right) => {
  const leftDate = getLocalDateStart(left);
  const rightDate = getLocalDateStart(right);
  if (!leftDate || !rightDate) return false;
  return leftDate.getTime() === rightDate.getTime();
};


const formatDueDateOnly = (dueDate) => {
  if (!dueDate) return '—';
  const dateObj = new Date(dueDate);
  if (Number.isNaN(dateObj.getTime())) return '—';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  }).format(dateObj);
};

const formatDueTimeOnly = (dueDate) => {
  if (!dueDate) return '';
  const dateObj = new Date(dueDate);
  if (Number.isNaN(dateObj.getTime())) return '';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  }).format(dateObj);
};

const formatDueDateTime = (dueDate) => {
  if (!dueDate) return '—';
  const dateObj = new Date(dueDate);
  if (Number.isNaN(dateObj.getTime())) return '—';

  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  }).format(dateObj).replace(',', '');
};


const getRemainingCountdown = (dueDate, now) => {
  if (!dueDate) return null;
  const due = new Date(dueDate).getTime();
  if (Number.isNaN(due)) return null;

  const diffMs = due - now;
  const isPast = diffMs <= 0;

  // 1. If overdue: timer stops immediately, display static Overdue badge
  if (isPast) {
    return {
      isPast: true,
      diffMs,
      text: 'Overdue',
      color: '#991b1b',
      bg: '#fee2e2',
      border: '#f87171'
    };
  }

  // 2. Active countdown: calculate days, hours, minutes, seconds
  const absDiff = diffMs;
  const seconds = Math.floor((absDiff / 1000) % 60);
  const minutes = Math.floor((absDiff / (1000 * 60)) % 60);
  const hours = Math.floor((absDiff / (1000 * 60 * 60)) % 24);
  const days = Math.floor(absDiff / (1000 * 60 * 60 * 24));

  let timeString = '';
  const pad = (n) => String(n).padStart(2, '0');
  if (days > 0) {
    timeString = `${days}d ${hours}h ${minutes}m`;
  } else if (hours > 0) {
    timeString = `${hours}h ${pad(minutes)}m ${pad(seconds)}s`;
  } else if (minutes > 0) {
    timeString = `${minutes}m ${pad(seconds)}s`;
  } else {
    timeString = `${seconds}s`;
  }

  // 3. Dynamic colors matching office timeline stages:
  let color = '#15803d'; // Default > 5 Hours: Soft Green (Safe / Plenty of time)
  let bg = '#f0fdf4';
  let border = '#bbf7d0';

  if (diffMs < 1 * 60 * 60 * 1000) {
    // Under 1 Hour: Rose Red (Critical / Ending soon)
    color = '#e11d48';
    bg = '#fff1f2';
    border = '#fecdd3';
  } else if (diffMs < 2 * 60 * 60 * 1000) {
    // 1 to 2 Hours: Orange (Urgent / Wrap up)
    color = '#c2410c';
    bg = '#fff7ed';
    border = '#fed7aa';
  } else if (diffMs < 5 * 60 * 60 * 1000) {
    // 2 to 5 Hours: Warm Amber / Yellow (In progress / Half-day passed)
    color = '#b45309';
    bg = '#fffbeb';
    border = '#fde68a';
  }

  return {
    isPast: false,
    diffMs,
    text: `Due in ${timeString}`,
    color,
    bg,
    border
  };
};

const StatCard = ({ color = 'primary', clickable = true, active = false, children, onClick }) => {
  const cardColor = getColorValue(color);
  return (
    <div 
      className={`user-create-task-stat-card ${active ? 'active' : ''}`}
      style={{
        borderLeftColor: cardColor,
        borderTopColor: `${cardColor}38`,
        borderRightColor: `${cardColor}38`,
        borderBottomColor: `${cardColor}38`,
        background: `linear-gradient(135deg, #ffffff 12%, ${cardColor}${active ? '1F' : '12'} 100%)`
      }}
      onClick={clickable ? onClick : undefined}
    >
      {children}
    </div>
  );
};

const StatusChip = ({ status, label }) => {
  const normalizedStatus = normalizeStatus(status);
  const statusLabel = label || normalizedStatus;
  return (
    <div className={`user-create-task-status-chip ${normalizedStatus}`} title={normalizedStatus === 'onhold' ? 'Overdue check after 24 hours. If the employee is absent on the deadline day, the next check is 24 hours later.' : undefined}>
      {statusLabel.charAt(0).toUpperCase() + statusLabel.slice(1).replace('-', ' ')}
    </div>
  );
};

const PriorityChip = ({ priority }) => {
  const priorityLabel = priority || 'medium';
  return (
    <div className={`user-create-task-priority-chip ${priorityLabel}`}>
      {priorityLabel.charAt(0).toUpperCase() + priorityLabel.slice(1)}
    </div>
  );
};

const getColorValue = (color) => {
  const colors = {   
    primary: '#1976d2',
    success: '#4caf50',
    warning: '#ff9800',
    info: '#2196f3',
    error: '#f44336',
    secondary: '#9c27b0',
    grey: '#9e9e9e',
    orange: '#ff9800'
  };
  return colors[color] || '#1976d2';
};

const emptyExternalStats = () => ({
  total: 0,
  highPriority: { count: 0, completed: 0, percentage: 0 },
  mediumPriority: { count: 0, completed: 0, percentage: 0 },
  lowPriority: { count: 0, completed: 0, percentage: 0 },
  pending: { count: 0, percentage: 0 },
  inProgress: { count: 0, percentage: 0 },
  completed: { count: 0, percentage: 0 },
  onHold: { count: 0, percentage: 0 },
  approved: { count: 0, percentage: 0 },
  rejected: { count: 0, percentage: 0 },
  reopen: { count: 0, percentage: 0 },
  cancelled: { count: 0, percentage: 0 },
  overdue: { count: 0, percentage: 0 }
});

const getLatestTaskActivityDate = (task, predicate) => (
  (Array.isArray(task?.activityLogs) ? task.activityLogs : [])
    .filter(predicate)
    .map(log => log?.performedAt || log?.createdAt)
    .filter(Boolean)
    .sort((a, b) => new Date(b) - new Date(a))[0] || null
);

const getProjectTaskDueDate = task => task?.dueDateTime || task?.dueDate || null;

const getProjectTaskCompletedAt = task => (
  task?.completedAt ||
  task?.statusUpdatedAt ||
  getLatestTaskActivityDate(
    task,
    log => (
      (log?.type === 'status_change' || log?.type === 'status_changed') &&
      normalizeStatus(log?.newValue) === 'completed'
    )
  ) ||
  null
);

const getTaskSourceAwareDate = (task) => {
  if (!task) return null;

  const source = task.__taskSource || task.taskSource || task.source;
  if (source === 'project') {
    const status = normalizeStatus(task.userStatus || task.status || 'pending');
    const dueDate = getProjectTaskDueDate(task);
    const completedAt = getProjectTaskCompletedAt(task);

    if (status === 'completed') {
      return completedAt || dueDate || task.updatedAt || task.createdAt || task.createdDate;
    }

    return dueDate || completedAt || task.assignedAt || task.statusUpdatedAt || task.updatedAt || task.createdAt || task.createdDate;
  }

  return task.dueDateTime || task.dueDate || task.createdAt || task.createdDate || task.updatedAt;
};

const TASK_PAGE_LIMIT = 10;
const STATUS_NEEDS_REMARK = ['pending', 'onhold'];
const API_PERIOD_BY_FILTER = {
  today: 'today',
  yesterday: 'yesterday',
  'this-week': 'this-week',
  'last-week': 'last-week',
  'this-month': 'this-month',
  'last-month': 'last-month',
};

const formatActivityTimestamp = (value) => {
  if (!value) return 'Date not available';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Date not available';
  return `${date.toLocaleDateString()} at ${date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
};

const formatActivityAction = (value) => {
  if (value === 'task_break') return 'Break';
  if (!value) return 'Update';
  return String(value)
    .replace(/_/g, ' ')
    .replace(/\b\w/g, char => char.toUpperCase());
};

const formatDateTimeInputToIso = (value) => {
  if (!value) return null;
  const normalizedValue = value.includes('T') && value.split(':').length === 2 ? `${value}:00` : value;
  // datetime-local has no timezone; client task dates are entered in IST.
  const date = new Date(`${normalizedValue}+05:30`);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
};

const getIndiaDateTimeLocalValue = () => (
  new Date(Date.now() + (5.5 * 60 * 60 * 1000)).toISOString().slice(0, 16)
);

const readStoredObject = (key) => {
  try {
    return JSON.parse(accountStorage.getItem(key) || 'null') || {};
  } catch {
    return {};
  }
};

const taskFeatureAliases = {
  project: ['adminproject', 'manage-projects', 'manage projects', 'ciisuser/adminproject'],
  client: ['emp-client', 'client', 'client-management', 'client management', 'active-clients', 'ciisuser/emp-client'],
};

const normalizeAccessKey = value => String(value || '')
  .trim()
  .replace(/^\/+/, '')
  .replace(/^ciisuser\//i, '')
  .toLowerCase();

const getAccessKeysFromItem = item => {
  if (!item) return [];
  if (typeof item === 'string') return [normalizeAccessKey(item)];
  return [
    item.id,
    item.key,
    item.path,
    item.name,
    item.label,
    item.webPage,
    item.appScreen,
  ].map(normalizeAccessKey).filter(Boolean);
};

const hasAnyAccessKey = (keys, aliases) => aliases.some(alias => keys.has(normalizeAccessKey(alias)));

const getTaskFeatureAccessFromStorage = () => {
  const user = readStoredObject('user');
  const companyDetails = readStoredObject('companyDetails');
  const company = readStoredObject('company');
  const sidebarConfig = readStoredObject('sidebarConfig');
  const planPages = [
    ...(Array.isArray(companyDetails.allowedPages) ? companyDetails.allowedPages : []),
    ...(Array.isArray(company.allowedPages) ? company.allowedPages : []),
    ...(Array.isArray(user.allowedPages) ? user.allowedPages : []),
    ...(Array.isArray(user.company?.allowedPages) ? user.company.allowedPages : []),
    ...(Array.isArray(user.companyDetails?.allowedPages) ? user.companyDetails.allowedPages : []),
  ];
  const sidebarItems = Array.isArray(sidebarConfig.menuItems) ? sidebarConfig.menuItems : [];
  const sourceItems = planPages.length ? planPages : sidebarItems;
  if (!sourceItems.length) return { project: true, client: true };

  const keys = new Set(sourceItems.flatMap(getAccessKeysFromItem));
  return {
    project: hasAnyAccessKey(keys, taskFeatureAliases.project),
    client: hasAnyAccessKey(keys, taskFeatureAliases.client),
  };
};

const getSourceForPlanAccess = task => (
  task?.__taskSource || task?.taskSource || task?.source || (task?.projectId ? 'project' : task?.clientId || task?.isClientTask ? 'client' : '')
);

const filterGroupedTasksByFeatureAccess = (grouped, access) => {
  const filtered = {};
  Object.entries(grouped || {}).forEach(([key, tasks]) => {
    const nextTasks = (tasks || []).filter(task => {
      const source = String(getSourceForPlanAccess(task)).toLowerCase();
      if (source === 'project') return access.project;
      if (source === 'client') return access.client;
      return true;
    });
    if (nextTasks.length) filtered[key] = nextTasks;
  });
  return filtered;
};

const firstNonEmptyString = (values) => (
  values.map(value => String(value || '').trim()).find(Boolean) || ''
);

const getTaskManagementCompanyContext = (user = {}, storedClient = {}) => {
  const companyDetails = readStoredObject('companyDetails');
  const storedCompany = readStoredObject('company');
  const userCompany = user.company && typeof user.company === 'object' ? user.company : {};
  const clientCompany = storedClient.company && typeof storedClient.company === 'object' ? storedClient.company : {};

  const companyCode = firstNonEmptyString([
    user.companyCode,
    userCompany.companyCode,
    user.companyDetails?.companyCode,
    companyDetails.companyCode,
    companyDetails.code,
    storedCompany.companyCode,
    storedCompany.code,
    storedClient.companyCode,
    clientCompany.companyCode,
    accountStorage.getItem('companyCode')
  ]);

  const companyIdentifier = firstNonEmptyString([
    user.companyIdentifier,
    user.companyId,
    userCompany._id,
    userCompany.id,
    user.companyDetails?._id,
    user.companyDetails?.id,
    companyDetails._id,
    companyDetails.id,
    storedCompany._id,
    storedCompany.id,
    storedClient.companyIdentifier,
    clientCompany._id,
    clientCompany.id,
    accountStorage.getItem('companyIdentifier')
  ]);

  return { companyCode, companyIdentifier };
};

const isClientInCompany = (client, companyCode) => {
  if (!companyCode) return true;
  return String(client?.companyCode || '').trim().toUpperCase() === String(companyCode).trim().toUpperCase();
};

const renderActivityDescription = (description = '') => {
  const statusPattern = /(in progress|pending|completed|cancelled|on hold)/gi;
  return String(description).split(statusPattern).map((part, index) => {
    const statusClass = part.toLowerCase().replace(/\s+/g, '-');
    return /^(in progress|pending|completed|cancelled|on hold)$/i.test(part)
      ? <span className={`activity-status-text ${statusClass}`} key={`${part}-${index}`}>{part}</span>
      : <React.Fragment key={`${part}-${index}`}>{part}</React.Fragment>;
  });
};

const getStoredTaskUser = () => {
  try {
    const rawUser = accountStorage.getItem('user');
    if (!rawUser) return null;
    const user = JSON.parse(rawUser);
    const id = user.id || user._id;
    const role = user.role || user.jobRole;
    const name = user.name;
    return id && role && name ? {
      id,
      role,
      name,
      jobRole: user.jobRole || '',
      companyCode: user.companyCode || '',
      shiftId: user.shiftId || '',
      shiftName: user.shiftName || '',
      shiftType: user.shiftType || '',
      shift: user.shift || null,
    } : null;
  } catch {
    return null;
  }
};

const parseShiftTime = (value) => {
  const match = String(value || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (Number.isNaN(hours) || Number.isNaN(minutes) || hours < 0 || hours > 23 || minutes < 0 || minutes > 59) {
    return null;
  }
  return { hours, minutes };
};

const formatDateTimeLocalValue = (date) => {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return '';
  const pad = (num) => String(num).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

const formatDateInputValue = (value) => {
  const date = value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return '';
  const pad = (num) => String(num).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

const getEndOfLocalDayIso = (value) => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  date.setHours(23, 59, 59, 999);
  return date.toISOString();
};

// Repeat tasks may run at most one year past the due date (same rule as the app and backend).
const getMaxRepeatEndDate = (dueDate) => {
  const max = new Date(dueDate);
  max.setDate(max.getDate() + 365);
  max.setHours(23, 59, 59, 999);
  return max;
};

const extractShiftWindow = (user = null) => {
  const candidates = [
    {
      start: user?.shift?.shiftStart,
      end: user?.shift?.shiftEnd,
    },
    {
      start: user?.shiftStart,
      end: user?.shiftEnd,
    },
    {
      start: user?.shift?.start,
      end: user?.shift?.end,
    },
    {
      start: user?.shift?.shiftStartTime,
      end: user?.shift?.shiftEndTime,
    },
  ];

  for (const candidate of candidates) {
    const start = parseShiftTime(candidate?.start);
    const end = parseShiftTime(candidate?.end);
    if (start || end) {
      return {
        start: start ? `${String(start.hours).padStart(2, '0')}:${String(start.minutes).padStart(2, '0')}` : '',
        end: end ? `${String(end.hours).padStart(2, '0')}:${String(end.minutes).padStart(2, '0')}` : '',
      };
    }
  }

  return { start: '', end: '' };
};

const normalizeDateTimeToShiftTime = (value, shiftTimeValue) => {
  if (!value) return value;
  const parsed = value instanceof Date ? new Date(value) : new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;

  const shiftTime = parseShiftTime(shiftTimeValue);
  if (shiftTime) {
    parsed.setHours(shiftTime.hours, shiftTime.minutes, 0, 0);
  }

  return formatDateTimeLocalValue(parsed);
};

const formatShiftTimeLabel = (shiftTimeValue, fallbackLabel = 'your shift') => {
  const shiftTime = parseShiftTime(shiftTimeValue);
  if (!shiftTime) return fallbackLabel;

  const displayDate = new Date();
  displayDate.setHours(shiftTime.hours, shiftTime.minutes, 0, 0);
  return new Intl.DateTimeFormat('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(displayDate);
};

let taskManagementMemoryCache = null;
const saveTaskStatus = createTaskStatusSaver(axios);

const TASK_MANAGEMENT_SESSION_CACHE_KEY = 'ciis-task-management-cache-v1';

const getTaskManagementSessionCache = () => {
  try {
    return JSON.parse(
      sessionStorage.getItem(TASK_MANAGEMENT_SESSION_CACHE_KEY) ||
      'null'
    );
  } catch {
    return null;
  }
};

const persistTaskManagementCache = (cache) => {
  try {
    sessionStorage.setItem(TASK_MANAGEMENT_SESSION_CACHE_KEY, JSON.stringify(cache));
  } catch {
    // Large task attachments can exceed browser storage; memory cache still works.
  }
};

const AnimatedStatValue = ({ value }) => {
  const numericValue = Number(value);
  const [displayValue, setDisplayValue] = useState(Number.isFinite(numericValue) ? numericValue : value);
  const previousValueRef = useRef(Number.isFinite(numericValue) ? numericValue : null);

  useEffect(() => {
    if (!Number.isFinite(numericValue)) {
      setDisplayValue(value);
      previousValueRef.current = null;
      return undefined;
    }

    const startValue = Number.isFinite(previousValueRef.current) ? previousValueRef.current : numericValue;
    const startedAt = performance.now();
    const duration = 450;
    let frameId;

    const animate = (now) => {
      const progress = Math.min(1, (now - startedAt) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplayValue(Math.round(startValue + (numericValue - startValue) * eased));
      if (progress < 1) {
        frameId = requestAnimationFrame(animate);
      }
    };

    frameId = requestAnimationFrame(animate);
    previousValueRef.current = numericValue;

    return () => cancelAnimationFrame(frameId);
  }, [numericValue, value]);

  return <>{displayValue}</>;
};

const UserCreateTask = () => {
  const storedTaskUser = useMemo(() => getStoredTaskUser(), []);
  // Links such as the dashboard's "View all" pass ?period=all so the page shows the same tasks the
  // dashboard counted instead of opening on "Today" with 0 tasks (QA B05).
  const requestedTaskPeriod = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('period') : '';
  const initialTaskPeriod = ['all', ...Object.keys(API_PERIOD_BY_FILTER)].includes(requestedTaskPeriod) ? requestedTaskPeriod : 'today';
  const cachedTaskData = useMemo(() => {
    const availableCache = [
      taskManagementMemoryCache,
      getTaskManagementSessionCache()
    ].find(cache => cache && cache.userId === storedTaskUser?.id &&
      cache.period === initialTaskPeriod);
    if (!availableCache) return null;
    // Expire cache after 45 seconds to ensure fresh tasks are loaded
    if (availableCache.cachedAt && (Date.now() - availableCache.cachedAt > 45 * 1000)) {
      return null;
    }
    taskManagementMemoryCache = availableCache;
    return availableCache;
  }, [storedTaskUser?.id]);
  
  const [openDialog, setOpenDialog] = useState(false);
  const [openClientTaskDialog, setOpenClientTaskDialog] = useState(false);
  const [isCreatingTask, setIsCreatingTask] = useState(false);
  const [priorityMenuOpen, setPriorityMenuOpen] = useState(false);
  const [snackbar, setSnackbar] = useState({ open: false, message: '', severity: 'success' });
  const [userRole, setUserRole] = useState(storedTaskUser?.role || '');
  const [userId, setUserId] = useState(storedTaskUser?.id || '');
  const [userName, setUserName] = useState(storedTaskUser?.name || '');
  const [liveNow, setLiveNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setLiveNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const [userShiftWindow, setUserShiftWindow] = useState(extractShiftWindow(storedTaskUser));
  const [authError, setAuthError] = useState(!storedTaskUser);
  const [savingTaskIds, setSavingTaskIds] = useState(() => new Set());
  const savingTaskIdsRef = useRef(new Set());
  useEffect(() => {
    if (savingTaskIds.size === 0) return undefined;
    const protectPendingSave = event => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', protectPendingSave);
    return () => window.removeEventListener('beforeunload', protectPendingSave);
  }, [savingTaskIds]);
  const [loading, setLoading] = useState(false);
  const [loadingAssigned, setLoadingAssigned] = useState(false);
  const [loadingClientTasks, setLoadingClientTasks] = useState(false);
  const [loadingProjectTasks, setLoadingProjectTasks] = useState(false);
  const [loadingAllTasks, setLoadingAllTasks] = useState(false);
  const [openProjectTaskDialog, setOpenProjectTaskDialog] = useState(false);
  const [isCreatingProjectTask, setIsCreatingProjectTask] = useState(false);
  const [taskViewsLoaded, setTaskViewsLoaded] = useState(cachedTaskData?.taskViewsLoaded || {
    all: false,
    self: false,
    assigned: false,
    client: false,
    project: false
  });

  
  const [myTasksGrouped, setMyTasksGrouped] = useState(cachedTaskData?.myTasksGrouped || {});
  
  
  const [assignedToMeTasksGrouped, setAssignedToMeTasksGrouped] = useState(cachedTaskData?.assignedToMeTasksGrouped || {});
  const [clientTasksGrouped, setClientTasksGrouped] = useState(cachedTaskData?.clientTasksGrouped || {});
  const [clients, setClients] = useState([]);
  const [loadingClients, setLoadingClients] = useState(false);
  const [selectedClientId, setSelectedClientId] = useState('');
  const [assignableUsers, setAssignableUsers] = useState([]);
  const [loadingAssignableUsers, setLoadingAssignableUsers] = useState(false);
  const [selectedAssigneeId, setSelectedAssigneeId] = useState('');
  const [clientTaskForm, setClientTaskForm] = useState({
    _id: null,
    name: '',
    description: '',
    service: '',
    dueDateTime: '',
    priority: 'Medium',
    checkpoints: [],
    reminderSettings: createDefaultReminderSettings()
  });
  const [servicePendingTasks, setServicePendingTasks] = useState([]);
  const [loadingServiceTasks, setLoadingServiceTasks] = useState(false);
  const [isCreatingClientTask, setIsCreatingClientTask] = useState(false);
  const [projects, setProjects] = useState([]);
  const [loadingProjects, setLoadingProjects] = useState(false);
  const [loadingProjectMembers, setLoadingProjectMembers] = useState(false);
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [projectTaskForm, setProjectTaskForm] = useState({
    title: '',
    description: '',
    dueDateTime: '',
    priority: 'medium',
    assignedTo: '',
    checkpoints: [],
    reminderSettings: createDefaultReminderSettings()
  });
  const [projectTasksGrouped, setProjectTasksGrouped] = useState(cachedTaskData?.projectTasksGrouped || {});
  const [allTasksGrouped, setAllTasksGrouped] = useState(cachedTaskData?.allTasksGrouped || {});
  const [allTasksStatsGrouped, setAllTasksStatsGrouped] = useState(cachedTaskData?.allTasksStatsGrouped || {});
  const allTasksStatsLoadedRef = useRef(Boolean(cachedTaskData));
  const allTasksLoadedRef = useRef(Boolean(cachedTaskData));
  const clientsLoadAttemptedRef = useRef(false);
  const autoOverdueTaskIdsRef = useRef(new Set());
  const [allTasksPagination, setAllTasksPagination] = useState(cachedTaskData?.allTasksPagination || {
    page: 1,
    limit: 10,
    total: 0,
    pages: 1,
    hasNext: false,
    hasPrev: false
  });
  
  
  const [taskViewMode, setTaskViewMode] = useState('all');
  const [taskFeatureAccess, setTaskFeatureAccess] = useState(() => getTaskFeatureAccessFromStorage());

  const [statusFilter, setStatusFilter] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearchTerm, setDebouncedSearchTerm] = useState('');

  useEffect(() => {
    setTaskFeatureAccess(getTaskFeatureAccessFromStorage());
  }, []);

  useEffect(() => {
    if ((taskViewMode === 'project' && !taskFeatureAccess.project) || (taskViewMode === 'client' && !taskFeatureAccess.client)) {
      setTaskViewMode('all');
      setStatusFilter('');
    }
  }, [taskFeatureAccess, taskViewMode]);
  
  
  const [taskStats, setTaskStats] = useState({
    total: 0,
    pending: { count: 0, percentage: 0 },
    inProgress: { count: 0, percentage: 0 },
    completed: { count: 0, percentage: 0 },
    rejected: { count: 0, percentage: 0 },
    onHold: { count: 0, percentage: 0 },
    reopen: { count: 0, percentage: 0 },
    cancelled: { count: 0, percentage: 0 },
    overdue: { count: 0, percentage: 0 }
  });

  
  const [assignedTaskStats, setAssignedTaskStats] = useState({
    total: 0,
    pending: { count: 0, percentage: 0 },
    inProgress: { count: 0, percentage: 0 },
    completed: { count: 0, percentage: 0 },
    overdue: { count: 0, percentage: 0 }
  });

  const [clientTaskStats, setClientTaskStats] = useState({
    total: 0,
    pending: { count: 0, percentage: 0 },
    inProgress: { count: 0, percentage: 0 },
    completed: { count: 0, percentage: 0 },
    overdue: { count: 0, percentage: 0 }
  });

  const [projectTaskStats, setProjectTaskStats] = useState({
    total: 0,
    pending: { count: 0, percentage: 0 },
    inProgress: { count: 0, percentage: 0 },
    completed: { count: 0, percentage: 0 },
    overdue: { count: 0, percentage: 0 }
  });

  const [allTaskStats, setAllTaskStats] = useState(emptyExternalStats());

  const [timeFilter, setTimeFilter] = useState(initialTaskPeriod);
  const [trendHoverIndex, setTrendHoverIndex] = useState(null);
  const [trendPeriod, setTrendPeriod] = useState('weekly');
  // The list holds one page (10 tasks), so the graph loads its own period.
  const [trendTasksGrouped, setTrendTasksGrouped] = useState(null);
  const [notifications, setNotifications] = useState([]);
  const [unreadNotificationCount, setUnreadNotificationCount] = useState(0);
  const [remarksDialog, setRemarksDialog] = useState({ open: false, taskId: null, remarks: [], source: null });
  const [isLoadingRemarks, setIsLoadingRemarks] = useState(false);
  const [newRemark, setNewRemark] = useState('');
  const [remarkImages, setRemarkImages] = useState([]);
  const [isUploadingRemark, setIsUploadingRemark] = useState(false);
  const [isSavingRemarkStatus, setIsSavingRemarkStatus] = useState(false);
  const [activityLogs, setActivityLogs] = useState([]);
  const [activityDialog, setActivityDialog] = useState({ open: false, taskId: null });
  const [isLoadingActivity, setIsLoadingActivity] = useState(false);
  const remarksCacheRef = useRef(new Map());
  const activityCacheRef = useRef(new Map());
  const remarksRequestRef = useRef(0);
  const activityRequestRef = useRef(0);
  const allTasksRefreshTimerRef = useRef(null);
  const allTasksRequestRef = useRef(0);
  const allTaskCountsRequestRef = useRef(0);
  const allTaskCountsAbortRef = useRef(null);
  const allTasksAbortRef = useRef(null);
  const allTasksPageCacheRef = useRef(new Map());
  const allTasksPrefetchAbortRef = useRef(null);
  // Query string of the list currently on screen (filters + page + view).
  const displayedAllTasksQueryRef = useRef('');
  const allTasksPrefetchKeyRef = useRef('');
  const lastLongLivedRefreshRef = useRef(0);
  // Prevent an older list request from replacing a task status that the user
  // has just changed optimistically.
  const lastTaskStatusMutationAtRef = useRef(0);
  
  const [zoomImage, setZoomImage] = useState(null);
  const [selectedTaskDetails, setSelectedTaskDetails] = useState(null);
  const [taskReminderModal, setTaskReminderModal] = useState({
    open: false,
    task: null,
    settings: createDefaultReminderSettings(),
    saving: false,
  });
  const [extensionModal, setExtensionModal] = useState({ open: false, task: null });
  const [myExtensionByTarget, setMyExtensionByTarget] = useState({});
  const extensionStatusLoadedRef = useRef(false);
  const seenApprovedExtensionsRef = useRef(null);
  const [reminderConfirmPopup, setReminderConfirmPopup] = useState({
    open: false,
    title: '',
    message: '',
    optionLabel: '',
    time12h: '',
    taskTitle: '',
  });
  const [newCheckpointTitle, setNewCheckpointTitle] = useState('');
  const [isAddingCheckpoint, setIsAddingCheckpoint] = useState(false);
  const [deletingCheckpointId, setDeletingCheckpointId] = useState(null);
  const [updatingCheckpointId, setUpdatingCheckpointId] = useState(null);

  const [calendarFilterOpen, setCalendarFilterOpen] = useState(false);
  const [selectedDate, setSelectedDate] = useState(null);
  const [dateFilterType, setDateFilterType] = useState('dueDate');
  const [dateRange, setDateRange] = useState({
    start: null,
    end: null
  });

  const [newTask, setNewTask] = useState({
    title: '',
    description: '',
    dueDateTime: '',
    priority: 'medium',
    priorityDays: '1',
    files: null,
    voiceNote: null,
    checkpoints: [],
    repeatPattern: 'none',
    repeatDays: [],
    recurrenceEndDate: '',
    reminderSettings: createDefaultReminderSettings(),
  });

  const [pendingStatusChange, setPendingStatusChange] = useState({ taskId: null, status: '', source: null });
  const [isRecording, setIsRecording] = useState(false);
  const [voicePreviewUrl, setVoicePreviewUrl] = useState('');
  const [filePreviews, setFilePreviews] = useState([]);
  const mediaRecorderRef = useRef(null);
  const fileUploadInputRef = useRef(null);
  const personalTaskContentRef = useRef(null);
  const chunks = useRef([]);

  const [overdueTasks, setOverdueTasks] = useState([]);
  const [showOverdueOnly, setShowOverdueOnly] = useState(false);
  const [loadingOverdue, setLoadingOverdue] = useState(false);

  const navigate = useNavigate();
  const location = useLocation();
  const socketContext = useSocket();
  const snackbarTimerRef = useRef(null);
  const [isMobile, setIsMobile] = useState(window.innerWidth < 768);
  const [isTablet, setIsTablet] = useState(window.innerWidth >= 768 && window.innerWidth < 1024);
  // The page's own width decides table vs cards (not the window), because the sidebar,
  // a small Mac window or Windows display scaling eat into it. Laptops (MacBook included)
  // get the compact table; only really narrow pages fall back to the task cards.
  const [isNarrowContent, setIsNarrowContent] = useState(false);
  const pageResizeObserverRef = useRef(null);
  const pageContainerRef = useCallback((node) => {
    if (pageResizeObserverRef.current) {
      pageResizeObserverRef.current.disconnect();
      pageResizeObserverRef.current = null;
    }
    if (!node || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect?.width || node.clientWidth;
      setIsNarrowContent(width < 960);
    });
    observer.observe(node);
    pageResizeObserverRef.current = observer;
  }, []);
  const selectedTaskFiles = useMemo(() => Array.from(newTask.files || []), [newTask.files]);
  const recurringRepeatDays = [
    { value: 'monday', label: 'Mon' },
    { value: 'tuesday', label: 'Tue' },
    { value: 'wednesday', label: 'Wed' },
    { value: 'thursday', label: 'Thu' },
    { value: 'friday', label: 'Fri' },
    { value: 'saturday', label: 'Sat' },
    { value: 'sunday', label: 'Sun' }
  ];
  const repeatPatternLabels = {
    none: 'No repeat',
    daily: 'Repeat Task'
  };
  const repeatPatternDescriptions = {
    none: 'Create one task only.',
    daily: 'Auto-create a repeat task every day, or only on selected weekdays. Tasks will not repeat on days you are absent.'
  };
  const updateRepeatPattern = (value) => {
    setNewTask(prev => ({
      ...prev,
      repeatPattern: value,
      repeatDays: value === 'daily' ? prev.repeatDays : [],
      recurrenceEndDate: value !== 'none' ? prev.recurrenceEndDate : '',
      dueDateTime: value !== 'none' ? normalizeDateTimeToShiftTime(prev.dueDateTime, userShiftWindow?.end) : prev.dueDateTime
    }));
  };
  const toggleRepeatDay = (value) => {
    setNewTask(prev => {
      const currentDays = prev.repeatDays || [];
      return {
        ...prev,
        repeatDays: currentDays.includes(value)
          ? currentDays.filter(day => day !== value)
          : [...currentDays, value]
      };
    });
  };
  const updatePersonalCheckpoint = (index, title) => {
    setNewTask(prev => ({
      ...prev,
      checkpoints: (prev.checkpoints || []).map((item, itemIndex) => itemIndex === index ? { ...item, title } : item)
    }));
  };
  const addPersonalCheckpoint = () => {
    setNewTask(prev => ({ ...prev, checkpoints: [...(prev.checkpoints || []), createEmptyCheckpoint()] }));
  };
  const removePersonalCheckpoint = (index) => {
    setNewTask(prev => ({ ...prev, checkpoints: (prev.checkpoints || []).filter((_, itemIndex) => itemIndex !== index) }));
  };
  const updateClientCheckpoint = (index, title) => {
    setClientTaskForm(prev => ({
      ...prev,
      checkpoints: (prev.checkpoints || []).map((item, itemIndex) => itemIndex === index ? { ...item, title } : item)
    }));
  };
  const addClientCheckpoint = () => {
    setClientTaskForm(prev => ({ ...prev, checkpoints: [...(prev.checkpoints || []), createEmptyCheckpoint()] }));
  };
  const removeClientCheckpoint = (index) => {
    setClientTaskForm(prev => ({ ...prev, checkpoints: (prev.checkpoints || []).filter((_, itemIndex) => itemIndex !== index) }));
  };
  const updateProjectCheckpoint = (index, title) => {
    setProjectTaskForm(prev => ({
      ...prev,
      checkpoints: (prev.checkpoints || []).map((item, itemIndex) => itemIndex === index ? { ...item, title } : item)
    }));
  };
  const addProjectCheckpoint = () => {
    setProjectTaskForm(prev => ({ ...prev, checkpoints: [...(prev.checkpoints || []), createEmptyCheckpoint()] }));
  };
  const removeProjectCheckpoint = (index) => {
    setProjectTaskForm(prev => ({ ...prev, checkpoints: (prev.checkpoints || []).filter((_, itemIndex) => itemIndex !== index) }));
  };

  
  useEffect(() => {
    const handleResize = () => {
      setIsMobile(window.innerWidth < 768);
      setIsTablet(window.innerWidth >= 768 && window.innerWidth < 1024);
    };

    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    if (openDialog) {
      requestAnimationFrame(() => {
        if (personalTaskContentRef.current) personalTaskContentRef.current.scrollTop = 0;
      });
    }
  }, [openDialog]);

  useEffect(() => {
    if (!selectedTaskDetails) return undefined;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [selectedTaskDetails]);

  useEffect(() => {
    if (openClientTaskDialog && selectedClientId && clientTaskForm.service) {
      const fetchServiceTasks = async () => {
        setLoadingServiceTasks(true);
        try {
          // Fetch this client's full task list and match the service locally.
          // Older plan data can have harmless casing/spacing differences (for
          // example "Web development" vs "Web Development"), while the
          // service endpoint performs an exact database match.
          const res = await axios.get(`/tasks/client-tasks/client/${selectedClientId}`, {
            params: { all: true, compact: true }
          });
          if (res.data?.success) {
            const allClientTasks = Array.isArray(res.data?.data?.tasks) ? res.data.data.tasks : [];
            const selectedService = String(clientTaskForm.service || '').trim().toLowerCase();
            // Plan-created tasks can already be marked overdue when their due
            // date has passed. They still need to be visible here so the user
            // can select/assign them instead of appearing as if no task exists.
            const tasks = allClientTasks.filter(t => {
              const taskService = String(t.service || '').trim().toLowerCase();
              const isAssigned = t.assigneeId || (t.assignee && t.assignee !== 'Unassigned');
              const status = t.status ? t.status.toLowerCase() : 'pending';
              return taskService === selectedService
                && !isAssigned
                && !t.completed
                && !['completed', 'cancelled'].includes(status);
            });
            setServicePendingTasks(tasks);
          }
        } catch (err) {
          console.error('Failed to fetch service pending tasks:', err);
        } finally {
          setLoadingServiceTasks(false);
        }
      };
      fetchServiceTasks();
    } else {
      setServicePendingTasks([]);
    }
  }, [openClientTaskDialog, selectedClientId, clientTaskForm.service]);

  
  const showSnackbar = (message, severity = 'info') => {
    if (snackbarTimerRef.current) {
      clearTimeout(snackbarTimerRef.current);
    }

    setSnackbar({
      open: true,
      message,
      severity
    });

    snackbarTimerRef.current = setTimeout(() => {
      setSnackbar(prev => ({ ...prev, open: false }));
    }, 3000);
  };

  const buildReminderPayload = (settings = {}) => {
    const normalized = normalizeReminderSettings(settings);
    return {
      enabled: normalized.enabled,
      options: normalized.options,
      reminderTime: normalized.reminderTime,
      customTime: normalized.customTime || null,
      repeatIntervalMinutes: normalized.repeatIntervalMinutes ? Number(normalized.repeatIntervalMinutes) : null,
      minutesBeforeDue: normalized.minutesBeforeDue ? Number(normalized.minutesBeforeDue) : null,
    };
  };

  const toggleReminderOption = (settings = {}, option) => {
    const currentOptions = Array.isArray(settings.options) ? settings.options : [];
    const options = currentOptions.includes(option)
      ? currentOptions.filter(item => item !== option)
      : [...currentOptions, option];
    const hasTriggers = options.length > 0 || Boolean(settings.reminderTime || settings.customTime || settings.repeatIntervalMinutes || settings.minutesBeforeDue);
    return {
      ...settings,
      enabled: hasTriggers,
      options,
    };
  };

  const handleReminderOptionSelection = useCallback((optionLabel, scheduledTime, taskTitle, dueDateTime) => {
    setReminderConfirmPopup({
      open: true,
      title: 'Reminder Option Selected',
      message: `"${optionLabel}" reminder option has been selected.`,
      optionLabel,
      time12h: scheduledTime,
      taskTitle: taskTitle || 'Task',
    });

    triggerBrowserNotification(
      'Task Reminder Selected',
      `"${optionLabel}" selected (${scheduledTime})`
    );

    playReminderChime();
    showSnackbar(`Reminder selected: ${optionLabel} (${scheduledTime})`, 'success');
  }, [showSnackbar]);

  const renderReminderSettings = (settings, dueDateTime, onChange, taskTitle = 'Task') => {
    const normalized = normalizeReminderSettings(settings);
    return (
      <div className="user-create-task-form-control task-reminder-settings">
        <div className="task-reminder-header">
          <label style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <FiBell style={{ color: normalized.enabled ? '#2563eb' : '#64748b' }} />
            <span>Reminder Settings</span>
          </label>
          <label className="task-reminder-switch">
            <input
              type="checkbox"
              checked={normalized.enabled}
              onChange={(event) => {
                const isChecked = event.target.checked;
                const hasExisting = normalized.options.length > 0 || Boolean(normalized.repeatIntervalMinutes || normalized.minutesBeforeDue || normalized.customTime);
                const nextOptions = isChecked ? (hasExisting ? normalized.options : ['oneHourBefore']) : [];
                onChange({
                  ...normalized,
                  enabled: isChecked,
                  options: nextOptions,
                });
                if (isChecked) {
                  const firstOpt = nextOptions[0] || 'oneHourBefore';
                  const label = REMINDER_OPTIONS.find(o => o.value === firstOpt)?.label || '1 hour before due time';
                  const preview = formatReminderPreviewTime(dueDateTime, firstOpt);
                  handleReminderOptionSelection(label, preview || 'Reminder ON', taskTitle, dueDateTime);
                }
              }}
            />
            <span>Reminder ON</span>
          </label>
        </div>
        {normalized.enabled && (
          <div className="task-reminder-options">
            {REMINDER_OPTIONS.map(option => {
              const checked = normalized.options.includes(option.value);
              const preview = formatReminderPreviewTime(dueDateTime, option.value);
              return (
                <label key={option.value} className="task-reminder-option">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => {
                      const next = toggleReminderOption(normalized, option.value);
                      onChange(next);
                      if (!checked) {
                        handleReminderOptionSelection(
                          option.label,
                          preview || 'Reminder Set',
                          taskTitle,
                          dueDateTime
                        );
                      }
                    }}
                  />
                  <span>{option.label}</span>
                  {preview && (
                    <small className="task-reminder-preview-12h">{preview}</small>
                  )}
                </label>
              );
            })}

            {/* Recurring interval option */}
            <div className="task-reminder-field-block">
              <label className="task-reminder-field-label">
                <FiRepeat className="tm-date-icon" size={13} />Repeat Reminder Every (Interval in Minutes):
              </label>
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                  <input
                    type="number"
                    min="1"
                    max="1440"
                    placeholder="e.g. 15, 30, 45"
                    className="user-create-task-input task-reminder-num-input"
                    value={normalized.repeatIntervalMinutes || ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      const num = val ? Math.max(1, parseInt(val, 10)) : '';
                      const next = {
                        ...normalized,
                        enabled: Boolean(num || normalized.options.length || normalized.reminderTime || normalized.minutesBeforeDue),
                        repeatIntervalMinutes: num,
                      };
                      onChange(next);
                      if (num) {
                        const due12 = dueDateTime ? format12HourTime(dueDateTime) : '';
                        handleReminderOptionSelection(
                          `Every ${num} minutes`,
                          due12 ? `Repeats every ${num} minutes until ${due12}` : `Repeats every ${num} minutes`,
                          taskTitle,
                          dueDateTime
                        );
                      }
                    }}
                  />
                  <span className="task-reminder-unit-tag">min</span>
                </div>
                <div className="task-reminder-preset-chips">
                  {[10, 15, 30, 45, 60].map((mins) => (
                    <button
                      key={mins}
                      type="button"
                      className={`task-reminder-chip ${Number(normalized.repeatIntervalMinutes) === mins ? 'active' : ''}`}
                      onClick={() => {
                        const next = {
                          ...normalized,
                          enabled: true,
                          repeatIntervalMinutes: mins,
                        };
                        onChange(next);
                        const due12 = dueDateTime ? format12HourTime(dueDateTime) : '';
                        handleReminderOptionSelection(
                          `Every ${mins} minutes`,
                          due12 ? `Repeats every ${mins} minutes until ${due12}` : `Repeats every ${mins} minutes`,
                          taskTitle,
                          dueDateTime
                        );
                      }}
                    >
                      {mins}m
                    </button>
                  ))}
                </div>
                {normalized.repeatIntervalMinutes && (
                  <button
                    type="button"
                    className="user-create-task-button user-create-task-button-outlined"
                    style={{ padding: '4px 8px', fontSize: '11px', height: '32px' }}
                    onClick={() => {
                      onChange({ ...normalized, repeatIntervalMinutes: '' });
                    }}
                  >
                    Clear
                  </button>
                )}
              </div>
              {normalized.repeatIntervalMinutes && (
                <div className="task-reminder-preview-12h" style={{ marginTop: '6px' }}>
                  <FiRepeat className="tm-date-icon" size={13} />Repeats every <strong>{normalized.repeatIntervalMinutes} minutes</strong> until due time {dueDateTime ? `(${format12HourTime(dueDateTime)})` : ''}
                </div>
              )}
            </div>

            {/* Minutes before due time option */}
            <div className="task-reminder-field-block">
              <label className="task-reminder-field-label">
                ⏳ Remind Before Due Time (Minutes Before Due):
              </label>
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                  <input
                    type="number"
                    min="1"
                    max="10080"
                    placeholder="e.g. 15, 30, 60"
                    className="user-create-task-input task-reminder-num-input"
                    value={normalized.minutesBeforeDue || ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      const num = val ? Math.max(1, parseInt(val, 10)) : '';
                      const next = {
                        ...normalized,
                        enabled: Boolean(num || normalized.options.length || normalized.reminderTime || normalized.repeatIntervalMinutes),
                        minutesBeforeDue: num,
                      };
                      onChange(next);
                      if (num && dueDateTime) {
                        const dueDate = new Date(dueDateTime);
                        if (!Number.isNaN(dueDate.getTime())) {
                          const targetTime = new Date(dueDate.getTime() - num * 60 * 1000);
                          handleReminderOptionSelection(
                            `${num} minutes before due time`,
                            `${format12HourDateTime(targetTime)} (${num} mins before due)`,
                            taskTitle,
                            dueDateTime
                          );
                        }
                      }
                    }}
                  />
                  <span className="task-reminder-unit-tag">min</span>
                </div>
                <div className="task-reminder-preset-chips">
                  {[15, 30, 45, 60, 120].map((mins) => (
                    <button
                      key={mins}
                      type="button"
                      className={`task-reminder-chip ${Number(normalized.minutesBeforeDue) === mins ? 'active' : ''}`}
                      onClick={() => {
                        const next = {
                          ...normalized,
                          enabled: true,
                          minutesBeforeDue: mins,
                        };
                        onChange(next);
                        if (dueDateTime) {
                          const dueDate = new Date(dueDateTime);
                          if (!Number.isNaN(dueDate.getTime())) {
                            const targetTime = new Date(dueDate.getTime() - mins * 60 * 1000);
                            handleReminderOptionSelection(
                              `${mins} minutes before due time`,
                              `${format12HourDateTime(targetTime)} (${mins} mins before due)`,
                              taskTitle,
                              dueDateTime
                            );
                          }
                        }
                      }}
                    >
                      {mins >= 60 ? `${mins / 60}h` : `${mins}m`}
                    </button>
                  ))}
                </div>
                {normalized.minutesBeforeDue && (
                  <button
                    type="button"
                    className="user-create-task-button user-create-task-button-outlined"
                    style={{ padding: '4px 8px', fontSize: '11px', height: '32px' }}
                    onClick={() => {
                      onChange({ ...normalized, minutesBeforeDue: '' });
                    }}
                  >
                    Clear
                  </button>
                )}
              </div>
              {normalized.minutesBeforeDue && (
                <div className="task-reminder-preview-12h" style={{ marginTop: '6px' }}>
                  {dueDateTime && !Number.isNaN(new Date(dueDateTime).getTime()) ? (
                    <>
                      ⏰ Scheduled at: <strong>{format12HourDateTime(new Date(new Date(dueDateTime).getTime() - Number(normalized.minutesBeforeDue) * 60 * 1000))}</strong> ({normalized.minutesBeforeDue} minutes before due time)
                    </>
                  ) : (
                    <>⏰ Remind <strong>{normalized.minutesBeforeDue} minutes</strong> before task due time</>
                  )}
                </div>
              )}
            </div>

            {/* One-time specific date & time */}
            <div className="task-custom-reminder-block">
              <label className="task-custom-reminder-label">
                <FiCalendar className="tm-date-icon" size={13} />Set One-Time Specific Reminder Date & Time:
              </label>
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                <input
                  type="datetime-local"
                  className="user-create-task-input"
                  style={{ flex: 1, minWidth: '220px', fontSize: '13px', padding: '6px 10px' }}
                  value={normalized.customTime || ''}
                  max={dueDateTime ? new Date(dueDateTime).toISOString().slice(0, 16) : undefined}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (!val) {
                      onChange({ ...normalized, customTime: '', reminderTime: null });
                      return;
                    }
                    if (dueDateTime && new Date(val).getTime() >= new Date(dueDateTime).getTime()) {
                      showSnackbar('Reminder time must be before the due date!', 'warning');
                      return;
                    }
                    const updated = {
                      ...normalized,
                      enabled: true,
                      customTime: val,
                      reminderTime: new Date(val).toISOString(),
                    };
                    onChange(updated);
                    handleReminderOptionSelection(
                      'One-Time Specific Reminder',
                      format12HourDateTime(val),
                      taskTitle,
                      dueDateTime
                    );
                  }}
                />
                {normalized.customTime && (
                  <button
                    type="button"
                    className="user-create-task-button user-create-task-button-outlined"
                    style={{ padding: '6px 10px', fontSize: '12px' }}
                    onClick={() => {
                      onChange({ ...normalized, customTime: '', reminderTime: null });
                      showSnackbar('One-time reminder removed', 'info');
                    }}
                  >
                    Remove
                  </button>
                )}
              </div>
              {normalized.customTime && (
                <div style={{ marginTop: '6px', fontSize: '12px', color: '#166534', fontWeight: 500 }}>
                  ⏰ Scheduled (12-Hour): <strong>{format12HourDateTime(normalized.customTime)}</strong>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    );
  };

  const openTaskReminderModal = useCallback((task) => {
    if (!task) return;
    const existing = normalizeReminderSettings(task.reminderSettings);
    setTaskReminderModal({
      open: true,
      task,
      settings: existing,
      saving: false,
    });
  }, []);

  const handleSaveTaskReminder = async () => {
    if (!taskReminderModal.task) return;
    const task = taskReminderModal.task;
    const taskId = task._id || task.id;
    const source = getTaskSource(task);
    const projectId = task.projectId || task.project?._id || task.project;

    setTaskReminderModal(prev => ({ ...prev, saving: true }));
    try {
      const payload = {
        reminderSettings: buildReminderPayload(taskReminderModal.settings),
        reminderEnabled: taskReminderModal.settings.enabled,
        reminderOptions: taskReminderModal.settings.options,
        reminderTime: taskReminderModal.settings.reminderTime || null,
        customTime: taskReminderModal.settings.customTime || null,
        repeatIntervalMinutes: taskReminderModal.settings.repeatIntervalMinutes ? Number(taskReminderModal.settings.repeatIntervalMinutes) : null,
        minutesBeforeDue: taskReminderModal.settings.minutesBeforeDue ? Number(taskReminderModal.settings.minutesBeforeDue) : null,
      };

      let res;
      if (source === 'self') {
        res = await axios.patch(`/tasks/self/${taskId}/reminder`, payload);
      } else if (source === 'client') {
        res = await axios.patch(`/tasks/client-tasks/${taskId}/reminder`, payload);
      } else if (source === 'project') {
        res = await axios.patch(`/tasks/project/${projectId}/tasks/${taskId}/reminder`, payload);
      } else {
        res = await axios.patch(`/tasks/${taskId}/reminder`, payload);
      }

      const updatedSettings = res?.data?.reminderSettings || res?.data?.data?.reminderSettings || payload.reminderSettings;
      const updater = t => {
        if (String(t._id || t.id) === String(taskId)) {
          return { ...t, reminderSettings: updatedSettings };
        }
        return t;
      };

      setMyTasksGrouped(prev => patchGroupedTasksById(prev, taskId, updater));
      setAssignedToMeTasksGrouped(prev => patchGroupedTasksById(prev, taskId, updater));
      setClientTasksGrouped(prev => patchGroupedTasksById(prev, taskId, updater));
      setProjectTasksGrouped(prev => patchGroupedTasksById(prev, taskId, updater));
      setAllTasksGrouped(prev => patchGroupedTasksById(prev, taskId, updater));

      if (selectedTaskDetails && String(selectedTaskDetails._id || selectedTaskDetails.id) === String(taskId)) {
        setSelectedTaskDetails(prev => ({ ...prev, reminderSettings: updatedSettings }));
      }

      setTaskReminderModal({ open: false, task: null, settings: createDefaultReminderSettings(), saving: false });
      
      const dueTime12h = format12HourDateTime(getDueDateForTask(task));
      setReminderConfirmPopup({
        open: true,
        title: 'Reminder Saved Successfully',
        message: updatedSettings.enabled
          ? `Reminder enabled for task "${task.title || task.name}".`
          : `Reminder disabled for task "${task.title || task.name}".`,
        optionLabel: formatActiveReminderLabels(updatedSettings),
        time12h: dueTime12h,
        taskTitle: task.title || task.name,
      });

      triggerBrowserNotification(
        'Reminder Updated',
        `Task "${task.title || task.name}" reminder settings have been updated successfully.`
      );
      showSnackbar('Reminder settings saved successfully!', 'success');
      playReminderChime();
    } catch (err) {
      console.error('Failed to update task reminder:', err);
      showSnackbar(err.response?.data?.message || 'Failed to save reminder settings', 'error');
      setTaskReminderModal(prev => ({ ...prev, saving: false }));
    }
  };


  const fetchUserData = useCallback(() => {
    try {
      const userStr = accountStorage.getItem('user');
      if (!userStr) {
        setAuthError(true);
        showSnackbar('Please log in to access tasks', 'error');
        return;
      }

      const user = JSON.parse(userStr);
      
      const userId = user.id || user._id;
      const userRole = user.role || user.jobRole;
      const userName = user.name;
      
      if (!userId || !userRole || !userName) {
        setAuthError(true);
        showSnackbar('Invalid user data. Please log in again.', 'error');
        return;
      }
 
      setUserRole(userRole);
      setUserId(userId);
      setUserName(userName);
      setAuthError(false);
      
      void 0;
      
    } catch (error) {
      console.error('Error parsing user data:', error);
      setAuthError(true);
      showSnackbar('Error loading user data. Please log in again.', 'error');
    }
  }, []);

  
  const getUserStatusForTask = useCallback((task, userId) => {
    if (!task || !userId) return 'pending';
    const currentUserId = String(userId);
    if (task.completed === true || normalizeStatus(task.overallStatus) === 'completed') return 'completed';

    const canonicalStatus = normalizeStatus(task.userStatus || task.overallStatus || task.status || '');
    if (canonicalStatus && canonicalStatus !== 'pending') return canonicalStatus;

    const latestStatusLog = (Array.isArray(task.activityLogs) ? task.activityLogs : [])
      .filter(log => log?.type === 'status_change' || log?.type === 'status_changed')
      .sort((a, b) => new Date(b?.performedAt || b?.createdAt || 0) - new Date(a?.performedAt || a?.createdAt || 0))[0];
    const activityValue = typeof latestStatusLog?.newValue === 'object'
      ? latestStatusLog.newValue?.status
      : latestStatusLog?.newValue;
    const activityStatus = normalizeStatus(activityValue || latestStatusLog?.status || '');
    if (activityStatus && activityStatus !== 'pending') return activityStatus;
    
    const userStatus = task.statusByUser?.find(s => {
      if (typeof s.user === 'string') return String(s.user) === currentUserId;
      if (s.user && typeof s.user === 'object') return String(s.user._id || s.user.id || '') === currentUserId;
      return false;
    });
    
    if (userStatus) return normalizeStatus(userStatus.status);
    
    const statusInfo = task.statusInfo?.find(s => String(s.userId?._id || s.userId?.id || s.userId || '') === currentUserId);
    if (statusInfo) return normalizeStatus(statusInfo.status);

    return canonicalStatus || 'pending';
  }, []);

  
  const getAssignedTaskStatus = useCallback((task) => {
    if (!task) return 'pending';
    
    
    if (task.completed === true) return 'completed';
    
    
    if (task.status) {
      return normalizeStatus(task.status);
    }
    
    return 'pending';
  }, []);

  
  const getEffectiveOverdueDate = useCallback((dueDateTime, task) => {
    if (task?.onHoldReleasedAt) {
      const releasedAt = new Date(task.onHoldReleasedAt);
      if (!Number.isNaN(releasedAt.getTime())) {
        return new Date(releasedAt.getTime() + 24 * 60 * 60 * 1000);
      }
    }

    if (!dueDateTime) return null;
    const dueDate = new Date(dueDateTime);
    if (Number.isNaN(dueDate.getTime())) return null;

    return dueDate;
  }, []);

  const isOverdue = useCallback((dueDateTime, status, task = null) => {
    const normalized = normalizeStatus(status);
    if (OVERDUE_LOCKED_STATUSES.has(normalized) && normalized !== 'overdue') return false;
    if (normalized === 'overdue') return true;

    const dueDate = getEffectiveOverdueDate(dueDateTime, task);
    if (!dueDate) return false;

    const isPastDue = dueDate < new Date();
    return isPastDue && canMoveToOverdue(status);
  }, [getEffectiveOverdueDate]);

  const syncOverdueTaskStatuses = useCallback(async (tasks = [], source) => {
    if (!Array.isArray(tasks) || tasks.length === 0) return false;

    const updateRequests = tasks
      .filter(task => {
        const taskId = task?._id || task?.id;
        const dueDate = task?.dueDateTime || task?.dueDate;
        const status = source === 'self'
          ? getUserStatusForTask(task, userId)
          : getAssignedTaskStatus(task);
        const syncKey = `${source}:${taskId}`;

        return (
          taskId &&
          dueDate &&
          !autoOverdueTaskIdsRef.current.has(syncKey) &&
          isOverdue(dueDate, status, task)
        );
      })
      .map(task => {
        const taskId = task._id || task.id;
        const syncKey = `${source}:${taskId}`;
        autoOverdueTaskIdsRef.current.add(syncKey);

        const payload = {
          status: 'overdue',
          remarks: 'Automatically marked overdue after due time passed'
        };

        if (source === 'client') {
          return saveTaskStatus(`/tasks/client-tasks/assigned/${taskId}/status`, payload);
        }

        if (source === 'project') {
          const projectId = getValueId(task.projectId) || task.projectId;
          if (!projectId) return Promise.resolve();
          return saveTaskStatus(`/tasks/project/${projectId}/tasks/${taskId}/status`, {
            status: 'overdue',
            remark: payload.remarks
          });
        }

        if (source === 'assigned') {
          return saveTaskStatus(`/tasks/assigned/${taskId}/status`, payload);
        }

        return saveTaskStatus(`/tasks/self/${taskId}/status`, payload);
      });

    if (updateRequests.length === 0) return false;

    const results = await Promise.allSettled(updateRequests);
    results.forEach((result) => {
      if (result.status === 'rejected') {
        console.warn('Failed to auto-mark task overdue:', result.reason);
      }
    });

    return results.some(result => result.status === 'fulfilled');
  }, [getAssignedTaskStatus, getUserStatusForTask, isOverdue, userId]);

  
  const groupTasksByDate = useCallback((tasks) => {
    const grouped = {};
    const getTaskCompletionDate = task => {
      if (task?.completedAt || task?.completionDate) return task.completedAt || task.completionDate;
      const statusHistory = Array.isArray(task?.statusHistory) ? task.statusHistory : [];
      const historyDate = statusHistory
        .filter(entry => normalizeStatus(entry?.status || entry?.newValue || entry?.newValues?.status) === 'completed')
        .map(entry => entry.changedAt || entry.createdAt || entry.updatedAt)
        .filter(Boolean)
        .sort((a, b) => new Date(b) - new Date(a))[0];
      if (historyDate) return historyDate;
      const activityLogs = Array.isArray(task?.activityLogs) ? task.activityLogs : [];
      return activityLogs
        .filter(entry => normalizeStatus(entry?.newValue || entry?.newValues?.status || entry?.status) === 'completed')
        .map(entry => entry.performedAt || entry.changedAt || entry.createdAt || entry.updatedAt)
        .filter(Boolean)
        .sort((a, b) => new Date(b) - new Date(a))[0];
    };
    // Every task type is listed on the day its status was last changed, otherwise on
    // its due date (not the day it was created). The server sends this as reportDate.
    const getTaskGroupDate = task => {
      if (task?.reportDate) return task.reportDate;
      const status = normalizeStatus(task?.userStatus || task?.status || task?.overallStatus);
      if (status === 'completed') {
        return getTaskCompletionDate(task) || task?.statusChangedAt || task?.updatedAt || task?.dueDateTime || task?.dueDate || task?.createdAt || task?.createdDate || task?.created_on;
      }
      return task?.statusChangedAt || task?.dueDateTime || task?.dueDate || task?.createdAt || task?.createdDate || task?.created_on;
    };
    const getTaskSortTime = task => {
      const dateToUse = getTaskGroupDate(task);
      const date = new Date(dateToUse || 0);
      return Number.isNaN(date.getTime()) ? 0 : date.getTime();
    };
    
    tasks.forEach(task => {
      const dateToUse = getTaskGroupDate(task);
      
      if (dateToUse) {
        const dateKey = new Date(dateToUse).toLocaleDateString('en-IN', {
          timeZone: 'Asia/Kolkata',
          year: 'numeric',
          month: 'long',
          day: 'numeric'
        });
        
        if (!grouped[dateKey]) {
          grouped[dateKey] = [];
        }
        grouped[dateKey].push(task);
      } else {
        const fallbackKey = 'No Date';
        if (!grouped[fallbackKey]) {
          grouped[fallbackKey] = [];
        }
        grouped[fallbackKey].push(task);
      }
    });
    
    const sortedGrouped = {};
    Object.keys(grouped)
      .sort((a, b) => {
        if (a === 'No Date') return 1;
        if (b === 'No Date') return -1;
        return new Date(b) - new Date(a);
      })
      .forEach(key => {
        sortedGrouped[key] = [...grouped[key]].sort((a, b) => {
          const dateDiff = getTaskSortTime(b) - getTaskSortTime(a);
          if (dateDiff !== 0) return dateDiff;
          return new Date(b?.createdAt || 0) - new Date(a?.createdAt || 0);
        });
      });
    
    return sortedGrouped;
  }, []);

  
  const calculateStatsFromTasks = useCallback((tasks) => {
    if (!tasks || Object.keys(tasks).length === 0) {
      setTaskStats({
        total: 0,
        pending: { count: 0, percentage: 0 },
        inProgress: { count: 0, percentage: 0 },
        completed: { count: 0, percentage: 0 },
        rejected: { count: 0, percentage: 0 },
        onHold: { count: 0, percentage: 0 },
        reopen: { count: 0, percentage: 0 },
        cancelled: { count: 0, percentage: 0 },
        overdue: { count: 0, percentage: 0 }
      });
      return;
    }
    
    let total = 0;
    const statusCounts = {
      pending: 0,
      'in-progress': 0,
      completed: 0,
      rejected: 0,
      onhold: 0,
      reopen: 0,
      cancelled: 0,
      overdue: 0
    };

    Object.values(tasks).forEach(dateTasks => {
      dateTasks.forEach(task => {
        total++;
        const myStatus = getUserStatusForTask(task, userId);

        // Each task is counted in exactly one bucket, so the cards add up to the total (QA B04).
        // A late open task counts as overdue only, not also as pending.
        if (myStatus !== 'overdue' && isOverdue(task.dueDateTime || task.dueDate, myStatus, task)) {
          statusCounts.overdue++;
        } else if (statusCounts[myStatus] !== undefined) {
          statusCounts[myStatus]++;
        }
      });
    });

    const calculatePercentage = (count) => total > 0 ? Math.round((count / total) * 100) : 0;

    setTaskStats({
      total,
      pending: { count: statusCounts.pending, percentage: calculatePercentage(statusCounts.pending) },
      inProgress: { count: statusCounts['in-progress'], percentage: calculatePercentage(statusCounts['in-progress']) },
      completed: { count: statusCounts.completed, percentage: calculatePercentage(statusCounts.completed) },
      rejected: { count: statusCounts.rejected, percentage: calculatePercentage(statusCounts.rejected) },
      onHold: { count: statusCounts.onhold, percentage: calculatePercentage(statusCounts.onhold) },
      reopen: { count: statusCounts.reopen, percentage: calculatePercentage(statusCounts.reopen) },
      cancelled: { count: statusCounts.cancelled, percentage: calculatePercentage(statusCounts.cancelled) },
      overdue: { count: statusCounts.overdue, percentage: calculatePercentage(statusCounts.overdue) }
    });
  }, [userId, getUserStatusForTask, isOverdue]);

  
  const calculateExternalStatsFromTasks = useCallback((tasks) => {
    if (!tasks || Object.keys(tasks).length === 0) {
      return emptyExternalStats();
    }
    
    let total = 0;
    let highPriority = 0;
    let highPriorityCompleted = 0;
    let pending = 0;
    let inProgress = 0;
    let completed = 0;
    let onHold = 0;
    let cancelled = 0;
    let overdue = 0;

    Object.values(tasks).forEach(dateTasks => {
      dateTasks.forEach(task => {
        total++;
        
        
        let status = getAssignedTaskStatus(task);
        const isHighPriority = String(task?.priority || '').toLowerCase() === 'high';

        if (isHighPriority) {
          highPriority++;
          if (status === 'completed') {
            highPriorityCompleted++;
          }
        }
        
        
        const dueDate = task.dueDate || task.dueDateTime;
        const isTaskOverdue = dueDate && isOverdue(dueDate, status, task);

        if (status === 'completed') {
          completed++;
        } else if (status === 'overdue' || isTaskOverdue) {
          overdue++;
        } else if (status === 'in-progress') {
          inProgress++;
        } else if (status === 'pending') {
          pending++;
        } else if (status === 'onhold') {
          onHold++;
        } else if (status === 'cancelled') {
          cancelled++;
        }
      });
    });

    const calculatePercentage = (count) => total > 0 ? Math.round((count / total) * 100) : 0;

    return {
      total,
      highPriority: {
        count: highPriority,
        completed: highPriorityCompleted,
        percentage: highPriority > 0 ? Math.round((highPriorityCompleted / highPriority) * 100) : 0
      },
      pending: { count: pending, percentage: calculatePercentage(pending) },
      inProgress: { count: inProgress, percentage: calculatePercentage(inProgress) },
      completed: { count: completed, percentage: calculatePercentage(completed) },
      onHold: { count: onHold, percentage: calculatePercentage(onHold) },
      cancelled: { count: cancelled, percentage: calculatePercentage(cancelled) },
      overdue: { count: overdue, percentage: calculatePercentage(overdue) }
    };
  }, [getAssignedTaskStatus, isOverdue]);

  const calculateAssignedStatsFromTasks = useCallback((tasks) => {
    setAssignedTaskStats(calculateExternalStatsFromTasks(tasks));
  }, [calculateExternalStatsFromTasks]);

  const calculateClientStatsFromTasks = useCallback((tasks) => {
    setClientTaskStats(calculateExternalStatsFromTasks(tasks));
  }, [calculateExternalStatsFromTasks]);

  const calculateProjectStatsFromTasks = useCallback((tasks) => {
    setProjectTaskStats(calculateExternalStatsFromTasks(tasks));
  }, [calculateExternalStatsFromTasks]);

  const getTaskSource = useCallback((task) => {
    return task?.__taskSource || (taskViewMode === 'all' ? 'assigned' : taskViewMode);
  }, [taskViewMode]);

  const fetchMyExtensionStatuses = useCallback(async () => {
    try {
      const res = await axios.get('/tasks/all/extension-requests/my-status', {
        noCache: true,
        _skipErrorNotify: true,
      });
      if (res.data?.byTarget) {
        extensionStatusLoadedRef.current = true;
        setMyExtensionByTarget(res.data.byTarget);
      }
    } catch {
      // ignore optional extension badge sync errors
    }
  }, []);

  // Re-check when the user comes back to the tab, so an approval made meanwhile shows up.
  useEffect(() => {
    fetchMyExtensionStatuses();
    let lastFetchAt = Date.now();
    const refetchIfStale = () => {
      if (document.visibilityState === 'hidden' || Date.now() - lastFetchAt < 3 * 1000) return;
      lastFetchAt = Date.now();
      fetchMyExtensionStatuses();
    };
    window.addEventListener('focus', refetchIfStale);
    document.addEventListener('visibilitychange', refetchIfStale);
    return () => {
      window.removeEventListener('focus', refetchIfStale);
      document.removeEventListener('visibilitychange', refetchIfStale);
    };
  }, [fetchMyExtensionStatuses]);

  const getTaskExtensionKey = useCallback((task) => {
    if (!task) return '';
    const source = getTaskSource(task);
    const tid = String(task._sourceTaskId || task._id || task.id || '').trim();
    if (!tid) return '';
    if (source === 'project') {
      const pid = String(task.projectId || task.project?._id || task.project || '').trim();
      return `project_task:${pid}:${tid}`;
    }
    return `${source}:${tid}`;
  }, [getTaskSource]);

  const canRequestExtensionForTask = useCallback((task) => {
    if (!task) return false;
    const status = String(
      task.userStatus || task.overallStatus || task.status || ''
    ).trim().toLowerCase();
    return !['completed', 'approved', 'cancelled'].includes(status);
  }, []);

  const openExtensionModal = useCallback((task) => {
    if (!task || !canRequestExtensionForTask(task)) return;
    setExtensionModal({ open: true, task });
  }, [canRequestExtensionForTask]);

  // A task card deliberately contains only the fields needed for the list.  Load
  // the two detail streams when the sidebar opens, so remarks and audit history
  // never depend on whichever list happened to render the card.
  const openTaskDetails = useCallback(async (task) => {
    const taskId = task?._id || task?.id;
    const apiTaskId = task?._sourceTaskId || taskId;
    if (!taskId) return;

    setSelectedTaskDetails({ ...task, detailsLoading: true });
    const source = getTaskSource(task);
    const projectId = task.projectId || task.project?._id || task.project;
    const routes = source === 'project' && projectId
      ? { remarks: `/tasks/project/${projectId}/tasks/${apiTaskId}/remarks`, activity: `/tasks/project/${projectId}/tasks/${apiTaskId}/activity` }
      : source === 'client'
        ? { remarks: `/tasks/client-tasks/${apiTaskId}/client-remarks`, activity: `/tasks/client-tasks/${apiTaskId}/client-activity-logs` }
        : source === 'self'
          ? { remarks: `/tasks/self/${apiTaskId}/remarks`, activity: `/tasks/self/${apiTaskId}/activity-logs` }
          : { remarks: `/tasks/assigned/${apiTaskId}/remarks`, activity: `/tasks/assigned/${apiTaskId}/activity-logs` };

    const [remarksResult, activityResult] = await Promise.allSettled([
      axios.get(routes.remarks),
      axios.get(routes.activity)
    ]);
    const remarks = remarksResult.status === 'fulfilled'
      ? (remarksResult.value.data?.remarks || remarksResult.value.data?.data || [])
      : (task.remarks || []);
    const activityLogs = activityResult.status === 'fulfilled'
      ? (activityResult.value.data?.logs || activityResult.value.data?.data || activityResult.value.data?.activityLogs || [])
      : (task.activityLogs || task.statusHistory || []);

    setSelectedTaskDetails(current => String(current?._id || current?.id) === String(taskId)
      ? { ...current, remarks, activityLogs, detailsLoading: false }
      : current);
  }, [getTaskSource]);

  const getTaskId = useCallback((taskOrId) => {
    if (!taskOrId) return null;
    return typeof taskOrId === 'object' ? (taskOrId._id || taskOrId.id) : taskOrId;
  }, []);

  const findTaskInGroups = useCallback((taskId) => {
    const allGroups = [myTasksGrouped, assignedToMeTasksGrouped, clientTasksGrouped, projectTasksGrouped, allTasksGrouped];
    for (const group of allGroups) {
      for (const dateTasks of Object.values(group || {})) {
        const found = (dateTasks || []).find(task => (task._id || task.id)?.toString() === taskId?.toString());
        if (found) return found;
      }
    }
    return null;
  }, [myTasksGrouped, assignedToMeTasksGrouped, clientTasksGrouped, projectTasksGrouped, allTasksGrouped]);

  const searchTaskId = useMemo(() => {
    try {
      const params = new URLSearchParams(location?.search || '');
      return params.get('taskId') || params.get('id');
    } catch {
      return null;
    }
  }, [location?.search]);

  useEffect(() => {
    if (!searchTaskId) return;
    const task = findTaskInGroups(searchTaskId);
    if (task && (!selectedTaskDetails || String(selectedTaskDetails._id || selectedTaskDetails.id) !== String(searchTaskId))) {
      openTaskDetails(task);
    }
  }, [searchTaskId, findTaskInGroups, openTaskDetails, selectedTaskDetails]);

  const getProjectTaskContext = useCallback((taskOrId) => {
    const taskId = getTaskId(taskOrId);
    const task = typeof taskOrId === 'object' ? taskOrId : findTaskInGroups(taskId);
    return {
      task,
      taskId,
      projectId: task?.projectId
    };
  }, [getTaskId, findTaskInGroups]);

  const getStatusForTask = useCallback((task) => {
    return getTaskSource(task) === 'self'
      ? getUserStatusForTask(task, userId)
      : getAssignedTaskStatus(task);
  }, [getTaskSource, getUserStatusForTask, getAssignedTaskStatus, userId]);

  const getStatusOptionsForTask = useCallback((status, taskSource) => {
    const normalizedStatus = normalizeStatus(status);

    if (normalizedStatus === 'overdue') {
      return [
        { value: 'overdue', label: 'Overdue' },
        { value: 'in-progress', label: 'In Progress' },
        { value: 'completed', label: 'Completed' },
        { value: 'onhold', label: 'On Hold' }
      ];
    }

    if (normalizedStatus === 'onhold' && taskSource !== 'client') {
      return [
        { value: 'in-progress', label: 'In Progress' },
        { value: 'completed', label: 'Completed' }
      ];
    }

    if (normalizedStatus === 'completed' && taskSource !== 'client') {
      return [
        { value: 'completed', label: 'Completed' },
        { value: 'reopen', label: 'Reopen' }
      ];
    }

    if (normalizedStatus === 'reopen' && taskSource !== 'client') {
      return [
        { value: 'reopen', label: 'Reopen' },
        { value: 'in-progress', label: 'In Progress' },
        { value: 'completed', label: 'Completed' }
      ];
    }

    if (taskSource === 'project') {
      return [
        { value: 'pending', label: 'Pending' },
        { value: 'in-progress', label: 'In Progress' },
        { value: 'completed', label: 'Completed' },
        { value: 'onhold', label: 'On Hold' },
        { value: 'cancelled', label: 'Cancelled' }
      ];
    }

    if (taskSource === 'client') {
      return [
        { value: 'pending', label: 'Pending' },
        { value: 'in-progress', label: 'In Progress' },
        { value: 'onhold', label: 'On Hold' },
        { value: 'completed', label: 'Completed' },
        { value: 'overdue', label: 'Overdue' }
      ];
    }

    if (taskSource !== 'self') {
      return [
        { value: 'pending', label: 'Pending' },
        { value: 'in-progress', label: 'In Progress' },
        { value: 'completed', label: 'Completed' },
        { value: 'overdue', label: 'Overdue' }
      ];
    }

    return [
      { value: 'pending', label: 'Pending' },
      { value: 'in-progress', label: 'In Progress' },
      { value: 'completed', label: 'Completed' },
      { value: 'overdue', label: 'Overdue' },
      { value: 'rejected', label: 'Rejected' },
      { value: 'onhold', label: 'On Hold' },
      { value: 'reopen', label: 'Reopen' },
      { value: 'cancelled', label: 'Cancelled' }
    ];
  }, []);

  const getProjectAssignmentDisplay = useCallback((task) => {
    const assignedBy = task?.assignedByName || getUserDisplayName(task?.assignedBy || task?.createdBy);
    const assignedTo = task?.assignedToName || getUserDisplayName(task?.assignedTo);
    const assignedById = getValueId(task?.assignedBy || task?.createdBy);
    const assignedToId = getValueId(task?.assignedTo);

    if (assignedById && assignedById.toString() === userId.toString()) {
      return `Assigned to: ${assignedTo}`;
    }

    if (assignedToId && assignedToId.toString() === userId.toString()) {
      return `Assigned by: ${assignedBy}`;
    }

    return `Assigned by: ${assignedBy} • To: ${assignedTo}`;
  }, [userId]);

  const getDueDateForTask = useCallback((task) => {
    if (task?.onHoldReleasedAt) {
      const releasedAt = new Date(task.onHoldReleasedAt);
      if (!Number.isNaN(releasedAt.getTime())) {
        return new Date(releasedAt.getTime() + 24 * 60 * 60 * 1000);
      }
    }
    return task?.dueDateTime || task?.dueDate;
  }, []);

  const getSourceAwareDateForTask = useCallback((task) => {
    return getTaskSourceAwareDate(task);
  }, []);

  const getTaskTimeFilterDates = useCallback((task) => {
    const dateToFilter = getSourceAwareDateForTask(task);
    return [dateToFilter]
      .map(date => getLocalDateStart(date))
      .filter(Boolean);
  }, [getSourceAwareDateForTask]);

  const matchesTimeFilter = useCallback((task) => {
    if (!timeFilter || timeFilter === 'all') return true;

    const taskDates = getTaskTimeFilterDates(task);
    if (taskDates.length === 0) return false;

    const today = getLocalDateStart();
    const startOfThisWeek = new Date(today);
    const day = startOfThisWeek.getDay();
    startOfThisWeek.setDate(startOfThisWeek.getDate() - day);

    const endOfThisWeek = new Date(startOfThisWeek);
    endOfThisWeek.setDate(endOfThisWeek.getDate() + 6);
    endOfThisWeek.setHours(23, 59, 59, 999);

    const startOfLastWeek = new Date(startOfThisWeek);
    startOfLastWeek.setDate(startOfLastWeek.getDate() - 7);

    const endOfLastWeek = new Date(startOfThisWeek);
    endOfLastWeek.setMilliseconds(-1);

    const startOfThisMonth = new Date(today.getFullYear(), today.getMonth(), 1);
    const startOfNextMonth = new Date(today.getFullYear(), today.getMonth() + 1, 1);
    const startOfLastMonth = new Date(today.getFullYear(), today.getMonth() - 1, 1);

    switch (timeFilter) {
      case 'today':
        return taskDates.some(taskDate => isSameLocalDay(taskDate, today));
      case 'yesterday': {
        const yesterday = new Date(today);
        yesterday.setDate(yesterday.getDate() - 1);
        return taskDates.some(taskDate => isSameLocalDay(taskDate, yesterday));
      }
      case 'this-week':
        return taskDates.some(taskDate => taskDate >= startOfThisWeek && taskDate <= endOfThisWeek);
      case 'last-week':
        return taskDates.some(taskDate => taskDate >= startOfLastWeek && taskDate <= endOfLastWeek);
      case 'this-month':
        return taskDates.some(taskDate => taskDate >= startOfThisMonth && taskDate < startOfNextMonth);
      case 'last-month':
        return taskDates.some(taskDate => taskDate >= startOfLastMonth && taskDate < startOfThisMonth);
      default:
        return true;
    }
  }, [timeFilter, getTaskTimeFilterDates]);

  const matchesStatusFilter = useCallback((task) => {
    if (!statusFilter || statusFilter === 'all') return true;

    const status = getStatusForTask(task);
    const priorityFilterMap = {
      'high-priority': 'high',
      'medium-priority': 'medium',
      'low-priority': 'low'
    };
    if (priorityFilterMap[statusFilter]) {
      return String(task?.priority || '').toLowerCase() === priorityFilterMap[statusFilter];
    }
    if (statusFilter === 'overdue') {
      return status === 'overdue' || isOverdue(getDueDateForTask(task), status, task);
    }
    if (statusFilter === 'pending') {
      return status === 'pending' && !isOverdue(getDueDateForTask(task), status, task);
    }

    return status === statusFilter;
  }, [statusFilter, getStatusForTask, getDueDateForTask, isOverdue]);

  const matchesSearchFilter = useCallback((task) => {
    const query = searchTerm.trim().toLowerCase();
    if (!query) return true;

    return [
      task?.title,
      task?.name,
      task?.description,
      task?.priority,
      getClientNameFromTask(task)
    ].some(value => String(value || '').toLowerCase().includes(query));
  }, [searchTerm]);

  const applyLocalFilters = useCallback((tasks, { includeStatus = true } = {}) => {
    return tasks || {};
  }, []);

  const calculateUnifiedStatsFromTasks = useCallback((tasks) => {
    if (!tasks || Object.keys(tasks).length === 0) {
      return emptyExternalStats();
    }

    let total = 0;
    const counts = {
      highPriority: 0,
      highPriorityCompleted: 0,
      mediumPriority: 0,
      mediumPriorityCompleted: 0,
      lowPriority: 0,
      lowPriorityCompleted: 0,
      pending: 0,
      'in-progress': 0,
      completed: 0,
      onhold: 0,
      approved: 0,
      rejected: 0,
      reopen: 0,
      cancelled: 0,
      overdue: 0
    };

    Object.values(tasks).forEach(dateTasks => {
      dateTasks.forEach(task => {
        total++;
        const status = getStatusForTask(task);
        const dueDate = getDueDateForTask(task);
        const taskIsOverdue = isOverdue(dueDate, status, task);
        const priority = String(task?.priority || '').toLowerCase();
        const isCompleted = status === 'completed';

        if (priority === 'high') {
          counts.highPriority++;
          if (isCompleted) counts.highPriorityCompleted++;
        } else if (priority === 'medium') {
          counts.mediumPriority++;
          if (isCompleted) counts.mediumPriorityCompleted++;
        } else if (priority === 'low') {
          counts.lowPriority++;
          if (isCompleted) counts.lowPriorityCompleted++;
        }

        if (status === 'completed') {
          counts.completed++;
        } else if (['approved', 'rejected', 'cancelled'].includes(status)) {
          counts[status]++;
        } else if (status === 'onhold') {
          counts.onhold++;
        } else if (status === 'overdue' || taskIsOverdue) {
          counts.overdue++;
        } else if (status === 'in-progress') {
          counts['in-progress']++;
        } else if (status === 'reopen') {
          counts.reopen++;
        } else {
          counts.pending++;
        }
      });
    });

    const calculatePercentage = (count) => total > 0 ? Math.round((count / total) * 100) : 0;

    return {
      total,
      highPriority: {
        count: counts.highPriority,
        completed: counts.highPriorityCompleted,
        percentage: counts.highPriority > 0 ? Math.round((counts.highPriorityCompleted / counts.highPriority) * 100) : 0
      },
      mediumPriority: {
        count: counts.mediumPriority,
        completed: counts.mediumPriorityCompleted,
        percentage: counts.mediumPriority > 0 ? Math.round((counts.mediumPriorityCompleted / counts.mediumPriority) * 100) : 0
      },
      lowPriority: {
        count: counts.lowPriority,
        completed: counts.lowPriorityCompleted,
        percentage: counts.lowPriority > 0 ? Math.round((counts.lowPriorityCompleted / counts.lowPriority) * 100) : 0
      },
      pending: { count: counts.pending, percentage: calculatePercentage(counts.pending) },
      inProgress: { count: counts['in-progress'], percentage: calculatePercentage(counts['in-progress']) },
      completed: { count: counts.completed, percentage: calculatePercentage(counts.completed) },
      onHold: { count: counts.onhold, percentage: calculatePercentage(counts.onhold) },
      approved: { count: counts.approved, percentage: calculatePercentage(counts.approved) },
      rejected: { count: counts.rejected, percentage: calculatePercentage(counts.rejected) },
      reopen: { count: counts.reopen, percentage: calculatePercentage(counts.reopen) },
      cancelled: { count: counts.cancelled, percentage: calculatePercentage(counts.cancelled) },
      overdue: { count: counts.overdue, percentage: calculatePercentage(counts.overdue) }
    };
  }, [getStatusForTask, getDueDateForTask, isOverdue]);

  const visibleAllTasksGrouped = useMemo(
    () => filterGroupedTasksByFeatureAccess(allTasksGrouped, taskFeatureAccess),
    [allTasksGrouped, taskFeatureAccess],
  );
  const visibleAllTasksStatsGrouped = useMemo(
    () => filterGroupedTasksByFeatureAccess(allTasksStatsGrouped, taskFeatureAccess),
    [allTasksStatsGrouped, taskFeatureAccess],
  );
  const visibleClientTasksGrouped = taskFeatureAccess.client ? clientTasksGrouped : {};
  const visibleProjectTasksGrouped = taskFeatureAccess.project ? projectTasksGrouped : {};

  const selectedClient = useMemo(() => {
    return clients.find(client => String(client._id || client.id) === String(selectedClientId)) || null;
  }, [clients, selectedClientId]);

  const selectedClientServices = useMemo(() => {
    return Array.isArray(selectedClient?.services) ? selectedClient.services.filter(Boolean) : [];
  }, [selectedClient]);

  const isClientPlanExpired = useMemo(() => {
    if (!selectedClient) return false;
    if (String(selectedClient.status).toLowerCase() === 'expired') {
      return true;
    }
    if (Array.isArray(selectedClient.subscriptions) && selectedClient.subscriptions.length > 0) {
      const hasActive = selectedClient.subscriptions.some(sub => String(sub.status).toLowerCase() === 'active');
      if (!hasActive) return true;
    }
    return false;
  }, [selectedClient]);

  const selectedProject = useMemo(() => {
    return projects.find(project => String(project._id || project.id) === String(selectedProjectId)) || null;
  }, [projects, selectedProjectId]);

  const selectedProjectUsers = useMemo(() => {
    return Array.isArray(selectedProject?.users) ? selectedProject.users.filter(Boolean) : [];
  }, [selectedProject]);

  const currentLoggedInAssignee = useMemo(() => {
    if (!userId) return null;
    return {
      _id: userId,
      id: userId,
      name: userName || 'Logged-in employee',
      email: ''
    };
  }, [userId, userName]);

  const selectedAssignee = useMemo(() => {
    const matchedUser = assignableUsers.find(user => String(user._id || user.id) === String(selectedAssigneeId)) || null;
    if (matchedUser) return matchedUser;
    if (String(selectedAssigneeId) === String(userId)) return currentLoggedInAssignee;
    return null;
  }, [assignableUsers, selectedAssigneeId, userId, currentLoggedInAssignee]);

  const countGroupedTasks = useCallback((tasksGrouped) => {
    return Object.values(tasksGrouped || {}).reduce((count, dateTasks) => count + (dateTasks?.length || 0), 0);
  }, []);

  const patchGroupedTasksById = useCallback((groupedTasks, taskId, updater) => {
    const targetId = String(taskId || '');
    if (!targetId || typeof updater !== 'function') return groupedTasks;

    let changed = false;
    const nextGrouped = {};

    Object.entries(groupedTasks || {}).forEach(([dateKey, dateTasks]) => {
      const nextTasks = (dateTasks || []).map(task => {
        const currentId = String(task?._id || task?.id || '');
        if (currentId !== targetId) return task;
        changed = true;
        return updater(task);
      });

      nextGrouped[dateKey] = nextTasks;
    });

    return changed ? nextGrouped : groupedTasks;
  }, []);

  const patchTaskStatusLocally = useCallback((taskId, taskSource, nextStatus, remarks = '') => {
    lastTaskStatusMutationAtRef.current = Date.now();
    // A counts response started before this click must not revert local counters.
    allTaskCountsRequestRef.current += 1;
    if (allTaskCountsAbortRef.current) allTaskCountsAbortRef.current.abort();
    // A cached list can still contain the old status. If it is reused on a
    // later focus/refresh it overwrites the optimistic patch and the card
    // appears to disappear or jump back to its prior state.
    allTasksPageCacheRef.current.clear();
    allTasksPrefetchKeyRef.current = '';
    if (allTasksAbortRef.current) allTasksAbortRef.current.abort();
    if (allTasksPrefetchAbortRef.current) allTasksPrefetchAbortRef.current.abort();
    const normalizedStatus = normalizeStatus(nextStatus);
    const timestamp = new Date().toISOString();
    const sourceKey = String(taskSource || '').toLowerCase();
    const currentTask = findTaskInGroups(taskId);

    const updateTask = (task) => {
      const updatedTask = {
        ...task,
        status: normalizedStatus,
        userStatus: normalizedStatus,
        completed: normalizedStatus === 'completed',
        statusUpdatedAt: timestamp,
        updatedAt: timestamp,
        lastActivityAt: timestamp
      };

      if (remarks) {
        updatedTask.remarks = task?.remarks || [];
      }

      const prevStatus = normalizeStatus(task?.status || task?.userStatus || task?.overallStatus || '');
      if (prevStatus === 'onhold' && normalizedStatus === 'in-progress') {
        const releasedAt = new Date();
        const newDue = new Date(releasedAt.getTime() + 24 * 60 * 60 * 1000).toISOString();
        updatedTask.onHoldReleasedAt = releasedAt.toISOString();
        updatedTask.dueDateTime = newDue;
        updatedTask.dueDate = newDue;
      } else if (normalizedStatus === 'onhold') {
        updatedTask.onHoldReleasedAt = null;
      }

      if (normalizedStatus === 'completed') {
        const wasCompleted = normalizeStatus(task?.status || task?.userStatus || task?.overallStatus || '') === 'completed' || task?.completed === true;
        updatedTask.completedAt = wasCompleted
          ? task?.completedAt || task?.statusUpdatedAt || timestamp
          : timestamp;
      }

      // A status change lists the task on today's date (automatic overdue does not).
      if (normalizedStatus !== 'overdue') {
        updatedTask.statusChangedAt = timestamp;
        updatedTask.reportDate = normalizedStatus === 'completed' ? updatedTask.completedAt : timestamp;
      }

      if (sourceKey === 'self') {
        const existingStatusByUser = Array.isArray(task?.statusByUser) ? task.statusByUser : [];
        const currentUserId = String(userId || '');
        let foundCurrentUser = false;
        updatedTask.statusByUser = existingStatusByUser.map(entry => {
          const entryUserId = String(entry?.user?._id || entry?.user || '');
          if (entryUserId === currentUserId) {
            foundCurrentUser = true;
            return {
              ...entry,
              status: normalizedStatus,
              updatedAt: timestamp
            };
          }
          return entry;
        });

        if (!foundCurrentUser && currentUserId) {
          updatedTask.statusByUser = [
            ...updatedTask.statusByUser,
            { user: currentUserId, status: normalizedStatus, updatedAt: timestamp }
          ];
        }

        updatedTask.overallStatus = normalizedStatus;
      }

      if (sourceKey === 'client') {
        updatedTask.completed = normalizedStatus === 'completed';
      }

      if (sourceKey === 'project') {
        updatedTask.status = normalizedStatus;
      }

      return updatedTask;
    };

    // Regroup so the changed task moves under its new date.
    const patchAndRegroup = grouped => {
      const patched = patchGroupedTasksById(grouped, taskId, updateTask);
      return patched === grouped ? grouped : groupTasksByDate(Object.values(patched || {}).flat());
    };
    const nextAllTasksGrouped = patchAndRegroup(allTasksGrouped);
    const nextAllTasksStatsGrouped = patchAndRegroup(allTasksStatsGrouped);
    const nextMyTasksGrouped = sourceKey === 'self' ? patchAndRegroup(myTasksGrouped) : myTasksGrouped;
    const nextAssignedTasksGrouped = sourceKey === 'assigned' ? patchAndRegroup(assignedToMeTasksGrouped) : assignedToMeTasksGrouped;
    const nextClientTasksGrouped = sourceKey === 'client' ? patchAndRegroup(clientTasksGrouped) : clientTasksGrouped;
    const nextProjectTasksGrouped = sourceKey === 'project' ? patchAndRegroup(projectTasksGrouped) : projectTasksGrouped;

    setAllTasksGrouped(nextAllTasksGrouped);
    setAllTasksStatsGrouped(nextAllTasksStatsGrouped);
    if (sourceKey === 'self') {
      setMyTasksGrouped(nextMyTasksGrouped);
    } else if (sourceKey === 'assigned') {
      setAssignedToMeTasksGrouped(nextAssignedTasksGrouped);
    } else if (sourceKey === 'client') {
      setClientTasksGrouped(nextClientTasksGrouped);
    } else if (sourceKey === 'project') {
      setProjectTasksGrouped(nextProjectTasksGrouped);
    }

    calculateStatsFromTasks(nextMyTasksGrouped);
    calculateAssignedStatsFromTasks(nextAssignedTasksGrouped);
    calculateClientStatsFromTasks(nextClientTasksGrouped);
    calculateProjectStatsFromTasks(nextProjectTasksGrouped);

    taskManagementMemoryCache = {
      ...(taskManagementMemoryCache || {}),
      userId,
      cachedAt: Date.now(),
      allTasksGrouped: nextAllTasksGrouped,
      allTasksStatsGrouped: nextAllTasksStatsGrouped,
      myTasksGrouped: nextMyTasksGrouped,
      assignedToMeTasksGrouped: nextAssignedTasksGrouped,
      clientTasksGrouped: nextClientTasksGrouped,
      projectTasksGrouped: nextProjectTasksGrouped
    };
    persistTaskManagementCache(taskManagementMemoryCache);

    if (selectedTaskDetails && String(selectedTaskDetails._id || selectedTaskDetails.id || '') === String(taskId || '')) {
      setSelectedTaskDetails(prev => prev ? updateTask(prev) : prev);
    }

    return {
      currentTask,
      nextAllTasksGrouped,
      nextAllTasksStatsGrouped,
      nextMyTasksGrouped,
      nextAssignedTasksGrouped,
      nextClientTasksGrouped,
      nextProjectTasksGrouped
    };
  }, [
    allTasksGrouped,
    allTasksStatsGrouped,
    assignedToMeTasksGrouped,
    calculateAssignedStatsFromTasks,
    calculateClientStatsFromTasks,
    calculateProjectStatsFromTasks,
    calculateStatsFromTasks,
    calculateUnifiedStatsFromTasks,
    clientTasksGrouped,
    findTaskInGroups,
    groupTasksByDate,
    myTasksGrouped,
    projectTasksGrouped,
    selectedTaskDetails,
    setAllTaskStats,
    setAllTasksGrouped,
    setAllTasksStatsGrouped,
    setAssignedToMeTasksGrouped,
    setClientTasksGrouped,
    setMyTasksGrouped,
    setProjectTasksGrouped,
    setSelectedTaskDetails,
    userId,
    patchGroupedTasksById
  ]);

  const takeTaskStateSnapshot = useCallback(() => ({
    allTasksGrouped,
    allTasksStatsGrouped,
    myTasksGrouped,
    assignedToMeTasksGrouped,
    clientTasksGrouped,
    projectTasksGrouped,
    allTaskStats,
    assignedTaskStats,
    clientTaskStats,
    projectTaskStats,
    selectedTaskDetails
  }), [
    allTaskStats,
    allTasksGrouped,
    allTasksStatsGrouped,
    assignedTaskStats,
    assignedToMeTasksGrouped,
    clientTaskStats,
    clientTasksGrouped,
    myTasksGrouped,
    projectTaskStats,
    projectTasksGrouped,
    selectedTaskDetails
  ]);

  const restoreTaskStateSnapshot = useCallback((snapshot) => {
    if (!snapshot) return;
    setAllTasksGrouped(snapshot.allTasksGrouped);
    setAllTasksStatsGrouped(snapshot.allTasksStatsGrouped);
    setMyTasksGrouped(snapshot.myTasksGrouped);
    setAssignedToMeTasksGrouped(snapshot.assignedToMeTasksGrouped);
    setClientTasksGrouped(snapshot.clientTasksGrouped);
    setProjectTasksGrouped(snapshot.projectTasksGrouped);
    setAllTaskStats(snapshot.allTaskStats);
    setAssignedTaskStats(snapshot.assignedTaskStats);
    setClientTaskStats(snapshot.clientTaskStats);
    setProjectTaskStats(snapshot.projectTaskStats);
    setSelectedTaskDetails(snapshot.selectedTaskDetails);
    // Roll back persisted optimistic data as well as React state.
    allTasksPageCacheRef.current.clear();
    taskManagementMemoryCache = {
      ...(taskManagementMemoryCache || {}),
      allTasksGrouped: snapshot.allTasksGrouped,
      allTasksStatsGrouped: snapshot.allTasksStatsGrouped,
      myTasksGrouped: snapshot.myTasksGrouped,
      assignedToMeTasksGrouped: snapshot.assignedToMeTasksGrouped,
      clientTasksGrouped: snapshot.clientTasksGrouped,
      projectTasksGrouped: snapshot.projectTasksGrouped,
      cachedAt: Date.now()
    };
    persistTaskManagementCache(taskManagementMemoryCache);
  }, []);

  const getActiveTasksGrouped = useCallback(() => {
    if (taskViewMode === 'all') {
      return visibleAllTasksGrouped;
    }
    if (taskViewMode === 'self') return myTasksGrouped;
    if (taskViewMode === 'client') return visibleClientTasksGrouped;
    if (taskViewMode === 'project') return visibleProjectTasksGrouped;
    return assignedToMeTasksGrouped;
  }, [taskViewMode, visibleAllTasksGrouped, myTasksGrouped, visibleClientTasksGrouped, visibleProjectTasksGrouped, assignedToMeTasksGrouped]);

  const getStatsTasksGrouped = useCallback(() => {
    if (taskViewMode === 'all') return visibleAllTasksStatsGrouped;
    return getActiveTasksGrouped();
  }, [taskViewMode, visibleAllTasksStatsGrouped, getActiveTasksGrouped]);

  
  const enrichAssignedTasks = useCallback((tasks) => {
    return tasks.map(task => {
      let clientDisplayName = 'Unknown Client';
      
      if (task.clientId && typeof task.clientId === 'object') {
        if (task.clientId.company) {
          clientDisplayName = task.clientId.company;
        } else if (task.clientId.email) {
          clientDisplayName = task.clientId.email.split('@')[0];
        }
      }
      
      
      let normalizedStatus = normalizeStatus(task.status);
      
      
      if (task.completed === true && normalizedStatus !== 'completed') {
        normalizedStatus = 'completed';
      }
      
      return {
        ...task,
        clientName: clientDisplayName,
        clientCompany: task.clientId?.company || task.clientCompany,
        clientEmail: task.clientId?.email || task.clientEmail,
        status: normalizedStatus
      };
    });
  }, []);

  const extractTasksFromResponse = useCallback((data) => {
    if (data?.groupedTasks) return Object.values(data.groupedTasks).flat();
    if (Array.isArray(data?.tasks)) return data.tasks;
    if (Array.isArray(data?.data)) return data.data;
    if (Array.isArray(data)) return data;
    return [];
  }, []);

  const extractProjectsFromResponse = useCallback((data) => {
    if (Array.isArray(data)) return data;
    if (Array.isArray(data?.items)) return data.items;
    if (Array.isArray(data?.projects)) return data.projects;
    if (Array.isArray(data?.data)) return data.data;
    return [];
  }, []);

  const extractAssignedProjectTasksFromProjects = useCallback((projects) => {
    const currentUserId = userId?.toString();
    if (!currentUserId) return [];

    return (projects || []).flatMap(project => (
      (project.tasks || [])
        .filter(task => getValueId(task.assignedTo)?.toString() === currentUserId)
        .map(task => {
          const assignedBy = task.createdBy || task.activityLogs?.find(log => log.type === 'creation')?.performedBy || project.createdBy;
          const status = normalizeStatus(task.status || 'pending');
          const assignedAt = getLatestTaskActivityDate(task, log => log?.type === 'assignment');
          const statusUpdatedAt = getLatestTaskActivityDate(
            task,
            log => log?.type === 'status_change' || log?.type === 'status_changed'
          );
          const completedAt = getLatestTaskActivityDate(
            task,
            log => (
              (log?.type === 'status_change' || log?.type === 'status_changed') &&
              normalizeStatus(log?.newValue) === 'completed'
            )
          );

          return {
            _id: task._id || task.id,
            projectId: project._id || project.id,
            title: task.title || 'Untitled Project Task',
            name: task.title || 'Untitled Project Task',
            description: task.description || project.description || '',
            dueDate: task.dueDate,
            dueDateTime: task.dueDate,
            priority: String(task.priority || 'medium').toLowerCase(),
            status,
            userStatus: status,
            assignedTo: task.assignedTo,
            createdBy: assignedBy,
            assignedBy,
            assignedByName: getUserDisplayName(assignedBy),
            assignedToName: getUserDisplayName(task.assignedTo),
            projectName: project.projectName,
            projectTaskId: task._id || task.id,
            files: task.pdfFile?.path ? [{
              filename: task.pdfFile.filename,
              originalName: task.pdfFile.filename,
              path: task.pdfFile.path
            }] : [],
            remarks: task.remarks || [],
            activityLogs: task.activityLogs || [],
            createdAt: task.createdAt || project.createdAt,
            updatedAt: task.updatedAt || project.updatedAt,
            lastActivityAt: task.updatedAt || task.createdAt || project.updatedAt || project.createdAt,
            assignedAt,
            statusUpdatedAt,
            completedAt,
            source: 'project',
            taskSource: 'project',
            __taskSource: 'project'
          };
        })
    ));
  }, [userId]);

  const buildTaskQueryParams = useCallback(({ includeAll = true, page = 1, view = taskViewMode } = {}) => {
    const params = new URLSearchParams();
    params.append('page', String(page));
    params.append('limit', String(TASK_PAGE_LIMIT));
    if (includeAll) params.append('all', 'true');
    params.append('view', view);
    params.append('taskType', view);
    if (statusFilter) params.append('status', statusFilter);
    if (debouncedSearchTerm.trim()) params.append('search', debouncedSearchTerm.trim());
    if (showOverdueOnly) params.append('overdue', 'true');
    params.append('dateField', dateFilterType === 'createdAt' ? 'createdAt' : 'reportDate');
    if (selectedDate) {
      params.append('fromDate', selectedDate);
      params.append('toDate', selectedDate);
    } else if (dateRange.start || dateRange.end) {
      if (dateRange.start) params.append('fromDate', dateRange.start);
      if (dateRange.end) params.append('toDate', dateRange.end);
    } else if (timeFilter && timeFilter !== 'all') {
      params.append('period', timeFilter);
    }
    return params.toString();
  }, [dateFilterType, dateRange.end, dateRange.start, debouncedSearchTerm, selectedDate, showOverdueOnly, statusFilter, taskViewMode, timeFilter]);

  const getAllTasksPageCacheKey = useCallback((page = 1, view = taskViewMode) => {
    return buildTaskQueryParams({ includeAll: false, page, view });
  }, [buildTaskQueryParams, taskViewMode]);

  const getUserTaskApiPeriod = useCallback(() => {
    if (selectedDate || dateRange.start || dateRange.end) return 'all';
    return timeFilter || initialTaskPeriod;
  }, [dateRange.end, dateRange.start, selectedDate, timeFilter]);

  const fetchAllTaskCounts = useCallback(async (viewOverride = taskViewMode) => {
    if (authError || !userId) return;

    const requestId = allTaskCountsRequestRef.current + 1;
    allTaskCountsRequestRef.current = requestId;

    try {
      const query = buildTaskQueryParams({ includeAll: false, page: 1, view: viewOverride });
      if (allTaskCountsAbortRef.current) allTaskCountsAbortRef.current.abort();
      const controller = new AbortController();
      allTaskCountsAbortRef.current = controller;
      const responseData = (await axios.get(`/tasks/all/stats?${query}`, { signal: controller.signal, noCache: true })).data;

      if (allTaskCountsRequestRef.current !== requestId) return;

      setAllTaskStats(responseData?.stats || emptyExternalStats());
      allTasksStatsLoadedRef.current = true;
    } catch (err) {
      const requestWasCanceled = err.name === 'CanceledError' || err.code === 'ERR_CANCELED';
      if (!requestWasCanceled) {
        console.error('❌ Error in fetchAllTaskCounts:', err);
      }
    } finally {
      if (allTaskCountsRequestRef.current === requestId) {
        allTaskCountsAbortRef.current = null;
      }
    }
  }, [authError, userId, buildTaskQueryParams, taskViewMode]);

  const buildUserTaskQueryParams = useCallback((period = 'all') => {
    const params = new URLSearchParams();
    params.append('page', '1');
    params.append('limit', String(TASK_PAGE_LIMIT));
    params.append('period', period);
    params.append('status', 'all');
    params.append('priority', 'all');
    params.append('all', 'true');
    return params.toString();
  }, []);

  const tagTasksWithSource = useCallback((tasks, source) => {
    return tasks.map(task => ({ ...task, __taskSource: source }));
  }, []);

  
  const fetchAssignedToMeTasks = useCallback(async () => {
    if (authError || !userId) {
      void 0;
      return;
    }

    void 0;
    setLoadingAssigned(true);
    
    try {
      const query = buildTaskQueryParams();
      const url = `/tasks/assigned/to-me${query ? `?${query}` : ''}`;
      
      void 0;
      
      const res = await axios.get(url);
      
      void 0;
      void 0;

      if (res.data && (res.data.success || res.data.groupedTasks || Array.isArray(res.data))) {
        let tasksArray = extractTasksFromResponse(res.data)
          .filter(task => {
            const createdBy = typeof task.createdBy === 'object' ? task.createdBy?._id || task.createdBy?.id : task.createdBy;
            return !createdBy || createdBy.toString() !== userId.toString();
          });
        if (await syncOverdueTaskStatuses(tasksArray, 'assigned')) {
          const refreshedRes = await axios.get(url);
          tasksArray = extractTasksFromResponse(refreshedRes.data)
            .filter(task => {
              const createdBy = typeof task.createdBy === 'object' ? task.createdBy?._id || task.createdBy?.id : task.createdBy;
              return !createdBy || createdBy.toString() !== userId.toString();
            });
        }
        tasksArray = tagTasksWithSource(enrichAssignedTasks(tasksArray), 'assigned');
        const groupedTasks = groupTasksByDate(tasksArray);
        setAssignedToMeTasksGrouped(groupedTasks);
        calculateAssignedStatsFromTasks(groupedTasks);
        
        const totalTasks = tasksArray.length;
        void 0;
        
        if (totalTasks > 0) {
          void 0;
        } else {
          void 0;
        }
        
      } else {
        void 0;
        if (countGroupedTasks(assignedToMeTasksGrouped) === 0) {
          setAssignedToMeTasksGrouped({});
          calculateAssignedStatsFromTasks({});
        }
      }

    } catch (err) {
      console.error('❌ Error in fetchAssignedToMeTasks:', err);
      
      if (err.response) {
        console.error('❌ Error response:', {
          status: err.response.status,
          data: err.response.data,
        });
        
        if (err.response.status === 401) {
          setAuthError(true);
          showSnackbar('Session expired. Please log in again.', 'error');
        } else if (err.response.status === 404) {
          console.warn('⚠️ Assigned tasks API endpoint not found (404)');
          showSnackbar('Assigned tasks feature is not available', 'warning');
          if (countGroupedTasks(assignedToMeTasksGrouped) === 0) {
            setAssignedToMeTasksGrouped({});
            calculateAssignedStatsFromTasks({});
          }
        } else {
          showSnackbar(`Failed to load assigned tasks: ${err.response.data?.message || err.response.status}`, 'error');
        }
      } else if (err.request) {
        console.error('❌ No response received:', err.request);
        showSnackbar('Network error - server not responding', 'error');
      } else {
        console.error('❌ Error setting up request:', err.message);
        showSnackbar('Failed to load assigned tasks', 'error');
      }
      
      if (countGroupedTasks(assignedToMeTasksGrouped) === 0) {
        setAssignedToMeTasksGrouped({});
        calculateAssignedStatsFromTasks({});
      }
      
    } finally {
      setLoadingAssigned(false);
      setTaskViewsLoaded(prev => ({ ...prev, assigned: true }));
      void 0;
    }
  }, [authError, userId, assignedToMeTasksGrouped, countGroupedTasks, enrichAssignedTasks, extractTasksFromResponse, groupTasksByDate, calculateAssignedStatsFromTasks, tagTasksWithSource, buildTaskQueryParams, syncOverdueTaskStatuses]);

  const fetchClientTasks = useCallback(async () => {
    if (authError || !userId) return;

    setLoadingClientTasks(true);
    const requestStartedAt = Date.now();
    try {
      const query = buildTaskQueryParams();
      const url = `/tasks/client-tasks/assigned-to-me${query ? `?${query}` : ''}`;
      const res = await axios.get(url);
      let rawTasksArray = extractTasksFromResponse(res.data);
      if (await syncOverdueTaskStatuses(rawTasksArray, 'client')) {
        const refreshedRes = await axios.get(url);
        rawTasksArray = extractTasksFromResponse(refreshedRes.data);
      }
      const tasksArray = tagTasksWithSource(enrichAssignedTasks(rawTasksArray), 'client');
      const groupedTasks = groupTasksByDate(tasksArray);

      // Do not let an older list request overwrite a status the user just changed.
      if (lastTaskStatusMutationAtRef.current > requestStartedAt) return;

      setClientTasksGrouped(groupedTasks);
      calculateClientStatsFromTasks(groupedTasks);
    } catch (err) {
      console.error('❌ Error in fetchClientTasks:', err);
      if (countGroupedTasks(clientTasksGrouped) === 0) {
        setClientTasksGrouped({});
        calculateClientStatsFromTasks({});
      }
      if (err.response?.status !== 404) {
        showSnackbar('Failed to load client tasks', 'error');
      }
    } finally {
      setLoadingClientTasks(false);
      setTaskViewsLoaded(prev => ({ ...prev, client: true }));
    }
  }, [authError, userId, clientTasksGrouped, countGroupedTasks, enrichAssignedTasks, extractTasksFromResponse, groupTasksByDate, calculateClientStatsFromTasks, tagTasksWithSource, buildTaskQueryParams, syncOverdueTaskStatuses]);

  const fetchClients = useCallback(async () => {
    if (authError || !userId) return;

    clientsLoadAttemptedRef.current = true;
    setLoadingClients(true);
    try {
      const user = readStoredObject('user');
      const storedClient = readStoredObject('client');
      const companyContext = getTaskManagementCompanyContext(user, storedClient);
      const companyParams = getCompanyScopedClientParams(companyContext);

      if (!companyParams.companyCode && !companyParams.companyIdentifier) {
        setClients([]);
        showSnackbar('Company information missing. Please login again from company portal.', 'error');
        return;
      }

      const response = await axios.get('/clientsservice', {
        params: { ...companyParams, limit: 500 }
      });
      const clientRows = Array.isArray(response.data?.data)
        ? response.data.data
        : Array.isArray(response.data?.clients)
          ? response.data.clients
          : Array.isArray(response.data)
            ? response.data
            : [];

      const activeClients = clientRows
        .filter(Boolean)
        .filter(client => isClientInCompany(client, companyParams.companyCode));
      setClients(activeClients);

      if (!selectedClientId && activeClients.length > 0) {
        const firstClient = activeClients[0];
        const firstService = Array.isArray(firstClient.services) ? firstClient.services.find(Boolean) || '' : '';
        setSelectedClientId(firstClient._id || firstClient.id || '');
        setClientTaskForm(prev => ({ ...prev, service: firstService }));
      }
    } catch (err) {
      console.error('Error loading clients:', err);
      showSnackbar(err.response?.data?.message || 'Failed to load clients', 'error');
      setClients([]);
    } finally {
      setLoadingClients(false);
    }
  }, [authError, userId, selectedClientId]);

  const handleOpenClientTaskDialog = useCallback(async () => {
    setSelectedAssigneeId(userId || '');
    setAssignableUsers(userId ? [currentLoggedInAssignee].filter(Boolean) : []);
    setOpenClientTaskDialog(true);
    await fetchClients();
  }, [currentLoggedInAssignee, fetchClients, userId]);

  const fetchProjectsForTaskCreation = useCallback(async () => {
    if (authError || !userId) return [];

    setLoadingProjects(true);
    try {
      const response = await axios.get('/projects', {
        params: { page: 1, limit: 500, summary: 1 }
      });
      const projectRows = extractProjectsFromResponse(response.data);
      setProjects(projectRows);

      if (!selectedProjectId && projectRows.length > 0) {
        setSelectedProjectId(String(projectRows[0]._id || projectRows[0].id || ''));
      }

      return projectRows;
    } catch (err) {
      console.error('Error loading projects:', err);
      showSnackbar(err.response?.data?.message || 'Failed to load projects', 'error');
      setProjects([]);
      return [];
    } finally {
      setLoadingProjects(false);
    }
  }, [authError, extractProjectsFromResponse, selectedProjectId, showSnackbar, userId]);

  const fetchProjectWithMembers = useCallback(async (projectId) => {
    if (!projectId) return null;

    setLoadingProjectMembers(true);
    try {
      const response = await axios.get(`/projects/${projectId}/users`);
      if (!response.data?.success || !Array.isArray(response.data?.users)) {
        throw new Error('Project members are unavailable');
      }
      const projectWithMembers = {
        _id: projectId,
        projectName: response.data.projectName,
        users: response.data.users
      };

      setProjects(current => current.map(project =>
        String(project._id || project.id) === String(projectId)
          ? { ...project, ...projectWithMembers }
          : project
      ));
      return projectWithMembers;
    } catch (err) {
      console.error('Error loading project members:', err);
      showSnackbar(err.response?.data?.message || 'Failed to load project members', 'error');
      return null;
    } finally {
      setLoadingProjectMembers(false);
    }
  }, [showSnackbar]);

  const handleOpenProjectTaskDialog = useCallback(async () => {
    const projectRows = await fetchProjectsForTaskCreation();
    if (!projectRows.length) {
      showSnackbar('No projects available to create a task', 'warning');
      return;
    }

    const firstProjectSummary = projectRows[0];
    const firstProjectId = String(firstProjectSummary._id || firstProjectSummary.id || '');
    setSelectedProjectId(firstProjectId);
    setProjectTaskForm(prev => ({
      ...prev,
      assignedTo: ''
    }));
    setOpenProjectTaskDialog(true);
    await fetchProjectWithMembers(firstProjectId);
  }, [fetchProjectWithMembers, fetchProjectsForTaskCreation, showSnackbar]);

  const handleClientSelection = useCallback((clientId) => {
    const nextClient = clients.find(client => String(client._id || client.id) === String(clientId));
    const firstService = Array.isArray(nextClient?.services) ? nextClient.services.find(Boolean) || '' : '';

    setSelectedClientId(clientId);
    setClientTaskForm(prev => ({
      ...prev,
      service: firstService
    }));
  }, [clients]);

  const handleSelectPendingTask = useCallback((task) => {
    let formattedDate = '';
    if (task.dueDate || task.dueDateTime) {
      const dateVal = task.dueDate || task.dueDateTime;
      const date = new Date(dateVal);
      if (!Number.isNaN(date.getTime())) {
        formattedDate = new Date(date.getTime() + (5.5 * 60 * 60 * 1000)).toISOString().slice(0, 16);
      }
    }
    
    setClientTaskForm(prev => ({
      ...prev,
      _id: task._id || task.id,
      name: task.name || task.title || '',
      description: task.description || '',
      dueDateTime: formattedDate,
      priority: task.priority || 'Medium',
      checkpoints: task.checkpoints || [],
      reminderSettings: normalizeReminderSettings(task.reminderSettings || createDefaultReminderSettings())
    }));
  }, []);

  const handleUpdateAndAssignClientTask = useCallback(async () => {
    if (isCreatingClientTask) return;
    if (!clientTaskForm._id) return;
    
    const assigneeToUse = selectedAssignee || currentLoggedInAssignee;
    if (!assigneeToUse) {
      showSnackbar('Please log in again to assign tasks', 'error');
      return;
    }
    
    if (!clientTaskForm.name.trim() || !clientTaskForm.description.trim() || !clientTaskForm.dueDateTime) {
      showSnackbar('Please fill task title, description, and due date', 'error');
      return;
    }

    const dueDateIso = formatDateTimeInputToIso(clientTaskForm.dueDateTime);
    if (!dueDateIso) {
      showSnackbar('Invalid due date', 'error');
      return;
    }

    setIsCreatingClientTask(true);
    try {
      const payload = {
        name: clientTaskForm.name.trim(),
        description: clientTaskForm.description.trim(),
        dueDate: dueDateIso,
        dueDateTime: dueDateIso,
        priority: clientTaskForm.priority,
        checkpoints: getCleanCheckpoints(clientTaskForm.checkpoints),
        reminderSettings: buildReminderPayload(clientTaskForm.reminderSettings),
        assignee: assigneeToUse.name || assigneeToUse.email || String(assigneeToUse._id || assigneeToUse.id),
        assigneeId: String(assigneeToUse._id || assigneeToUse.id),
      };

      const response = await axios.put(`/tasks/client-tasks/${clientTaskForm._id}`, payload);
      
      if (!response.data?.success) {
        throw new Error(response.data?.message || 'Failed to update and assign task');
      }

      showSnackbar('Task assigned to you successfully', 'success');
      
      // Remove from the pending list
      setServicePendingTasks(prev => prev.filter(t => (t._id || t.id) !== clientTaskForm._id));
      
      const updatedTask = {
        ...(servicePendingTasks.find(t => (t._id || t.id) === clientTaskForm._id) || {}),
        ...payload,
        ...(response.data.data || {}),
        dueDate: dueDateIso,
        dueDateTime: dueDateIso,
        clientId: selectedClient || response.data.data?.clientId,
        clientName: selectedClient?.company || selectedClient?.client || selectedClient?.name || 'Client',
        clientCompany: selectedClient?.company,
        service: clientTaskForm.service,
        title: clientTaskForm.name.trim(),
        status: normalizeStatus(response.data.data?.status || 'pending'),
        __taskSource: 'client',
        taskSource: 'client'
      };
      
      setClientTasksGrouped(prev => {
        const existingTasks = Object.values(prev || {}).flat();
        const filteredTasks = existingTasks.filter(t => (t._id || t.id) !== clientTaskForm._id);
        const updatedGrouped = groupTasksByDate([updatedTask, ...filteredTasks]);
        calculateClientStatsFromTasks(updatedGrouped);
        return updatedGrouped;
      });

      setAllTasksGrouped(prev => {
        const existingTasks = Object.values(prev || {}).flat();
        const filteredTasks = existingTasks.filter(t => (t._id || t.id) !== clientTaskForm._id);
        const updatedGrouped = groupTasksByDate([updatedTask, ...filteredTasks]);
        return updatedGrouped;
      });

      setAllTasksStatsGrouped(prev => {
        const existingTasks = Object.values(prev || {}).flat();
        const filteredTasks = existingTasks.filter(t => (t._id || t.id) !== clientTaskForm._id);
        const updatedGrouped = groupTasksByDate([updatedTask, ...filteredTasks]);
        return updatedGrouped;
      });

      setClientTaskForm(prev => ({
        ...prev,
        _id: null,
        name: '',
        description: '',
        dueDateTime: '',
        priority: 'Medium',
        checkpoints: [],
        reminderSettings: createDefaultReminderSettings()
      }));
      setSelectedAssigneeId(userId || '');
      setTaskViewsLoaded(prev => ({ ...prev, client: true }));
      setOpenClientTaskDialog(false);
      fetchClientTasks();
      
    } catch (err) {
      console.error('Error assigning task:', err);
      showSnackbar(err.response?.data?.message || err.message || 'Failed to assign task', 'error');
    } finally {
      setIsCreatingClientTask(false);
    }
  }, [clientTaskForm, currentLoggedInAssignee, servicePendingTasks, selectedAssignee, groupTasksByDate, calculateClientStatsFromTasks, selectedClient, userId, fetchClientTasks, showSnackbar, isCreatingClientTask]);

  const handleCreateClientTask = useCallback(async () => {
    if (isCreatingClientTask) return;
    if (!selectedClient) {
      showSnackbar('Please select a client', 'error');
      return;
    }

    const assigneeToUse = selectedAssignee || currentLoggedInAssignee;
    if (!assigneeToUse) {
      showSnackbar('Please log in again to create client tasks', 'error');
      return;
    }

    if (!clientTaskForm.service) {
      showSnackbar('Please select a service', 'error');
      return;
    }

    if (!clientTaskForm.name.trim() || !clientTaskForm.description.trim() || !clientTaskForm.dueDateTime) {
      showSnackbar('Please fill task title, description, and due date', 'error');
      return;
    }

    const dueDateIso = formatDateTimeInputToIso(clientTaskForm.dueDateTime);
    if (!dueDateIso) {
      showSnackbar('Invalid due date', 'error');
      return;
    }

    setIsCreatingClientTask(true);
    try {
      const payload = {
        name: clientTaskForm.name.trim(),
        description: clientTaskForm.description.trim(),
        dueDate: dueDateIso,
        dueDateTime: dueDateIso,
        assignee: assigneeToUse.name || assigneeToUse.email || String(assigneeToUse._id || assigneeToUse.id),
        assigneeId: String(assigneeToUse._id || assigneeToUse.id),
        priority: clientTaskForm.priority,
        checkpoints: getCleanCheckpoints(clientTaskForm.checkpoints),
        reminderSettings: buildReminderPayload(clientTaskForm.reminderSettings)
      };

      const encodedService = encodeURIComponent(clientTaskForm.service);
      const response = await axios.post(`/tasks/client-tasks/client/${selectedClient._id || selectedClient.id}/service/${encodedService}`, payload);

      if (!response.data?.success) {
        throw new Error(response.data?.message || 'Client task creation failed');
      }

      const createdTask = {
        ...payload,
        ...(response.data.data || {}),
        dueDate: dueDateIso,
        dueDateTime: dueDateIso,
        clientId: response.data.data?.clientId || selectedClient,
        clientName: selectedClient.company || selectedClient.client || selectedClient.name || 'Client',
        clientCompany: selectedClient.company,
        clientEmail: selectedClient.email,
        service: clientTaskForm.service,
        title: response.data.data?.name || payload.name,
        status: normalizeStatus(response.data.data?.status || 'pending'),
        __taskSource: 'client',
        taskSource: 'client'
      };

      setClientTasksGrouped(prev => {
        const existingTasks = Object.values(prev || {}).flat();
        const updatedGrouped = groupTasksByDate([createdTask, ...existingTasks]);
        calculateClientStatsFromTasks(updatedGrouped);
        return updatedGrouped;
      });

      setAllTasksGrouped(prev => {
        const existingTasks = Object.values(prev || {}).flat();
        const updatedGrouped = groupTasksByDate([createdTask, ...existingTasks]);
        return updatedGrouped;
      });

      setAllTasksStatsGrouped(prev => {
        const existingTasks = Object.values(prev || {}).flat();
        const updatedGrouped = groupTasksByDate([createdTask, ...existingTasks]);
        return updatedGrouped;
      });

      setClientTaskForm(prev => ({
        ...prev,
        name: '',
        description: '',
        dueDateTime: '',
        priority: 'Medium',
        checkpoints: [],
        reminderSettings: createDefaultReminderSettings()
      }));
      setSelectedAssigneeId(userId || '');
      setTaskViewsLoaded(prev => ({ ...prev, client: true }));
      setOpenClientTaskDialog(false);
      showSnackbar(`Client task created for ${selectedClient.company || selectedClient.client || 'client'}`, 'success');
    } catch (err) {
      console.error('Error creating client task:', err);
      showSnackbar(err.response?.data?.message || err.message || 'Client task creation failed', 'error');
    } finally {
      setIsCreatingClientTask(false);
    }
  }, [calculateClientStatsFromTasks, clientTaskForm, currentLoggedInAssignee, groupTasksByDate, selectedAssignee, selectedClient, userId, showSnackbar, isCreatingClientTask]);

  useEffect(() => {
    if (!selectedProjectId) return;

    const projectUserIds = selectedProjectUsers.map(user => String(getValueId(user) || '')).filter(Boolean);
    setProjectTaskForm(prev => {
      if (!prev.assignedTo || projectUserIds.includes(String(prev.assignedTo))) {
        return prev;
      }
      return { ...prev, assignedTo: '' };
    });
  }, [selectedProjectId, selectedProjectUsers]);

  const fetchProjectTasks = useCallback(async () => {
    if (authError || !userId) return;

    setLoadingProjectTasks(true);
    try {
      const query = buildTaskQueryParams();
      const url = `/tasks/project/assigned-to-me${query ? `?${query}` : ''}`;
      const res = await axios.get(url);
      let tasksArray = tagTasksWithSource(extractTasksFromResponse(res.data), 'project');

      if (tasksArray.length === 0) {
        const fallbackRes = await axios.get('/projects', {
          params: { page: 1, limit: TASK_PAGE_LIMIT }
        });
        tasksArray = tagTasksWithSource(
          extractAssignedProjectTasksFromProjects(extractProjectsFromResponse(fallbackRes.data)),
          'project'
        );
      }

      if (await syncOverdueTaskStatuses(tasksArray, 'project')) {
        const refreshedRes = await axios.get(url);
        let refreshedTasksArray = tagTasksWithSource(extractTasksFromResponse(refreshedRes.data), 'project');

        if (refreshedTasksArray.length === 0) {
          const fallbackRes = await axios.get('/projects', {
            params: { page: 1, limit: TASK_PAGE_LIMIT }
          });
          refreshedTasksArray = tagTasksWithSource(
            extractAssignedProjectTasksFromProjects(extractProjectsFromResponse(fallbackRes.data)),
            'project'
          );
        }

        tasksArray = refreshedTasksArray;
      }

      const groupedTasks = groupTasksByDate(tasksArray);
      setProjectTasksGrouped(groupedTasks);
      calculateProjectStatsFromTasks(groupedTasks);
    } catch (err) {
      console.error('❌ Error in fetchProjectTasks:', err);
      if (countGroupedTasks(projectTasksGrouped) === 0) {
        setProjectTasksGrouped({});
        calculateProjectStatsFromTasks({});
      }
      if (err.response?.status !== 404) {
        showSnackbar('Failed to load project tasks', 'error');
      }
    } finally {
      setLoadingProjectTasks(false);
      setTaskViewsLoaded(prev => ({ ...prev, project: true }));
    }
  }, [authError, userId, projectTasksGrouped, countGroupedTasks, extractTasksFromResponse, extractProjectsFromResponse, extractAssignedProjectTasksFromProjects, groupTasksByDate, calculateProjectStatsFromTasks, tagTasksWithSource, buildTaskQueryParams, syncOverdueTaskStatuses]);

  const fetchAllTasks = useCallback(async (targetPage = 1, viewOverride = taskViewMode) => {
    if (authError || !userId) return;
    // Do not read pre-save state during a route remount/background refresh.
    await saveTaskStatus.whenIdle();

    const requestId = allTasksRequestRef.current + 1;
    allTasksRequestRef.current = requestId;
    const requestStartedAt = Date.now();
    let didLoadTasks = false;
    const params = new URLSearchParams(buildTaskQueryParams({ includeAll: false, page: targetPage, view: viewOverride }));
    const query = params.toString();
    // A refresh of the list already on screen may fail quietly. A different filter or
    // page must not: keeping the old list made "Today" show the All Time tasks.
    const isSameListRefresh = allTasksLoadedRef.current && displayedAllTasksQueryRef.current === query;
    const shouldShowLoader = !isSameListRefresh;
    if (shouldShowLoader) setLoadingAllTasks(true);
    try {
      const cachedPage = allTasksPageCacheRef.current.get(query);
      let responseData = cachedPage?.data;

      if (!responseData) {
        if (allTasksAbortRef.current) allTasksAbortRef.current.abort();
        const controller = new AbortController();
        allTasksAbortRef.current = controller;
        responseData = (await axios.get(`/tasks/all?${query}`, { signal: controller.signal, noCache: true })).data;
        allTasksPageCacheRef.current.set(query, { data: responseData, cachedAt: Date.now() });
      }
      let responseTasks = Array.isArray(responseData?.tasks) ? responseData.tasks : extractTasksFromResponse(responseData);
      const fallbackSource = viewOverride === 'self' || viewOverride === 'client' || viewOverride === 'project' || viewOverride === 'assigned'
        ? viewOverride
        : null;
      const tasksArray = responseTasks.map(task => ({
        ...task,
        __taskSource: task.__taskSource || task.taskSource || fallbackSource || (task.clientId ? 'client' : 'assigned')
      }));
      const groupedTasks = groupTasksByDate(tasksArray);
      const selfGrouped = groupTasksByDate(tasksArray.filter(task => task.__taskSource === 'self'));
      const assignedGrouped = groupTasksByDate(enrichAssignedTasks(tasksArray.filter(task => task.__taskSource === 'assigned')));
      const clientGrouped = groupTasksByDate(enrichAssignedTasks(tasksArray.filter(task => task.__taskSource === 'client')));
      const projectGrouped = groupTasksByDate(tasksArray.filter(task => task.__taskSource === 'project'));

      // This response was requested before a local status change. Applying it
      // would briefly put a completed task back into its previous status.
      if (allTasksRequestRef.current !== requestId) return;
      if (lastTaskStatusMutationAtRef.current > requestStartedAt) return;

      didLoadTasks = true;
      displayedAllTasksQueryRef.current = query;
      setAllTasksGrouped(groupedTasks);
      setAllTasksStatsGrouped(groupedTasks);
      setMyTasksGrouped(selfGrouped);
      setAssignedToMeTasksGrouped(assignedGrouped);
      setClientTasksGrouped(clientGrouped);
      setProjectTasksGrouped(projectGrouped);
      calculateStatsFromTasks(selfGrouped);
      calculateAssignedStatsFromTasks(assignedGrouped);
      calculateClientStatsFromTasks(clientGrouped);
      calculateProjectStatsFromTasks(projectGrouped);
      const pagination = responseData?.pagination || {};
      const nextPagination = {
        page: Number(pagination.page || targetPage),
        limit: Number(pagination.limit || TASK_PAGE_LIMIT),
        total: Number(pagination.total ?? responseData?.total ?? tasksArray.length),
        pages: Number(pagination.pages || 1),
        hasNext: Boolean(pagination.hasNext),
        hasPrev: Boolean(pagination.hasPrev)
      };
      setAllTasksPagination(nextPagination);
      taskManagementMemoryCache = {
        userId,
        cachedAt: Date.now(),
        allTasksGrouped: groupedTasks,
        allTasksStatsGrouped: groupedTasks,
        myTasksGrouped: selfGrouped,
        assignedToMeTasksGrouped: assignedGrouped,
        clientTasksGrouped: clientGrouped,
        projectTasksGrouped: projectGrouped,
        allTasksPagination: nextPagination,
        taskViewsLoaded: { all: true, self: true, assigned: true, client: true, project: true },
        period: timeFilter || initialTaskPeriod
      };
      persistTaskManagementCache(taskManagementMemoryCache);

      if (nextPagination.hasNext) {
        const nextPage = nextPagination.page + 1;
        const nextQuery = buildTaskQueryParams({ includeAll: false, page: nextPage, view: viewOverride });
        if (!allTasksPageCacheRef.current.has(nextQuery) && allTasksPrefetchKeyRef.current !== nextQuery) {
          if (allTasksPrefetchAbortRef.current) allTasksPrefetchAbortRef.current.abort();
          const prefetchController = new AbortController();
          allTasksPrefetchAbortRef.current = prefetchController;
          allTasksPrefetchKeyRef.current = nextQuery;
          axios.get(`/tasks/all?${nextQuery}`, { signal: prefetchController.signal })
            .then(res => {
              allTasksPageCacheRef.current.set(nextQuery, { data: res.data, cachedAt: Date.now() });
            })
            .catch(err => {
              const requestWasCanceled = err.name === 'CanceledError' || err.code === 'ERR_CANCELED';
              if (!requestWasCanceled) {
                console.warn('Could not prefetch next task page:', err);
              }
            })
            .finally(() => {
              if (allTasksPrefetchKeyRef.current === nextQuery) {
                allTasksPrefetchKeyRef.current = '';
                allTasksPrefetchAbortRef.current = null;
              }
            });
        }
      }
    } catch (err) {
      const requestWasCanceled = err.name === 'CanceledError' || err.code === 'ERR_CANCELED';
      if (requestWasCanceled) {
        return;
      }

      console.error('❌ Error in fetchAllTasks:', err);
      if (allTasksRequestRef.current === requestId) {
        // Preserve already-rendered tasks if only a background refresh fails.
        if (shouldShowLoader) {
          setAllTasksGrouped({});
          setAllTasksStatsGrouped({});
          allTasksStatsLoadedRef.current = false;
          setAllTaskStats(emptyExternalStats());
          setAllTasksPagination(prev => ({ ...prev, total: 0, pages: 1, hasNext: false, hasPrev: false }));
        }
        // A background reconciliation failure must not interrupt the user when
        // task data is already rendered. Show this only when the initial load
        // itself fails and there is no usable task list on screen.
        if (shouldShowLoader && err.response?.status !== 404) {
          displayedAllTasksQueryRef.current = '';
          showSnackbar(err.response?.data?.error || err.response?.data?.message || 'Failed to load tasks for this filter', 'error');
        }
      }
    } finally {
      if (allTasksRequestRef.current === requestId) {
        allTasksAbortRef.current = null;
        setLoadingAllTasks(false);
        if (didLoadTasks) {
          allTasksLoadedRef.current = true;
          setTaskViewsLoaded({ all: true, self: true, assigned: true, client: true, project: true });
        }
      }
    }
  }, [authError, userId, buildTaskQueryParams, taskViewMode, extractTasksFromResponse, groupTasksByDate, enrichAssignedTasks, calculateStatsFromTasks, calculateAssignedStatsFromTasks, calculateClientStatsFromTasks, calculateProjectStatsFromTasks]);

  const scheduleAllTasksRefresh = useCallback((delay = 350) => {
    if (allTasksRefreshTimerRef.current) {
      clearTimeout(allTasksRefreshTimerRef.current);
    }

    allTasksRefreshTimerRef.current = setTimeout(() => {
      allTasksRefreshTimerRef.current = null;
      void fetchAllTasks(allTasksPagination.page || 1);
      void fetchAllTaskCounts(taskViewMode);
    }, delay);
  }, [allTasksPagination.page, fetchAllTaskCounts, fetchAllTasks, taskViewMode]);

  const handleCreateProjectTask = useCallback(async () => {
    if (isCreatingProjectTask) return;
    if (!selectedProject) {
      showSnackbar('Please select a project', 'error');
      return;
    }

    if (!projectTaskForm.title.trim() || !projectTaskForm.description.trim() || !projectTaskForm.dueDateTime) {
      showSnackbar('Please fill task title, description, and due date', 'error');
      return;
    }

    const dueDateIso = formatDateTimeInputToIso(projectTaskForm.dueDateTime);
    if (!dueDateIso) {
      showSnackbar('Invalid due date', 'error');
      return;
    }
    if (new Date(dueDateIso).getTime() < Date.now() - 60000) {
      showSnackbar('Due date cannot be in the past', 'error');
      return;
    }

    const assignedToId = String(projectTaskForm.assignedTo || '').trim();
    if (assignedToId && selectedProjectUsers.length > 0) {
      const isValidAssignee = selectedProjectUsers.some(user => String(getValueId(user)) === assignedToId);
      if (!isValidAssignee) {
        showSnackbar('Selected assignee is not part of this project', 'error');
        return;
      }
    }

    setIsCreatingProjectTask(true);
    const previousProjectTaskForm = projectTaskForm;
    const tempTaskId = `temp-project-task-${Date.now()}`;
    const optimisticTask = {
      _id: tempTaskId,
      projectTaskId: tempTaskId,
      projectId: selectedProject._id || selectedProject.id,
      title: projectTaskForm.title.trim(),
      description: projectTaskForm.description.trim(),
      dueDate: dueDateIso,
      dueDateTime: dueDateIso,
      priority: String(projectTaskForm.priority || 'medium').toLowerCase(),
      status: 'pending',
      userStatus: 'pending',
      projectName: selectedProject.projectName,
      assignedTo: assignedToId || null,
      assignedUsers: assignedToId ? [assignedToId] : [],
      checkpoints: getCleanCheckpoints(projectTaskForm.checkpoints),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      __taskSource: 'project',
      taskSource: 'project',
      source: 'project',
      isOptimistic: true
    };

    setOpenProjectTaskDialog(false);
    setProjectTaskForm({
      title: '',
      description: '',
      dueDateTime: '',
      priority: 'medium',
      assignedTo: '',
      checkpoints: [],
      reminderSettings: createDefaultReminderSettings()
    });
    setTaskViewsLoaded(prev => ({ ...prev, project: true }));
    setProjectTasksGrouped(prev => {
      const existingTasks = Object.values(prev || {}).flat();
      const updatedGrouped = groupTasksByDate([optimisticTask, ...existingTasks]);
      calculateProjectStatsFromTasks(updatedGrouped);
      return updatedGrouped;
    });
    setAllTasksGrouped(prev => {
      const existingTasks = Object.values(prev || {}).flat();
      return groupTasksByDate([optimisticTask, ...existingTasks]);
    });
    setAllTasksStatsGrouped(prev => {
      const existingTasks = Object.values(prev || {}).flat();
      return groupTasksByDate([optimisticTask, ...existingTasks]);
    });
    showSnackbar('Creating project task...', 'success');

    try {
      const payload = {
        title: projectTaskForm.title.trim(),
        description: projectTaskForm.description.trim(),
        dueDate: dueDateIso,
        priority: projectTaskForm.priority,
        status: 'pending',
        checkpoints: getCleanCheckpoints(projectTaskForm.checkpoints),
        reminderSettings: buildReminderPayload(projectTaskForm.reminderSettings)
      };

      if (assignedToId) {
        payload.assignedTo = assignedToId;
        payload.assignedUsers = [assignedToId];
      }

      const response = await axios.post(`/projects/${selectedProject._id || selectedProject.id}/tasks`, payload);

      if (!response.data?.success) {
        throw new Error(response.data?.message || 'Project task creation failed');
      }

      const responseTask = response.data?.task || response.data?.data || {};
      const createdTask = {
        ...responseTask,
        title: responseTask.title || payload.title,
        description: responseTask.description || payload.description,
        dueDate: responseTask.dueDate || dueDateIso,
        priority: responseTask.priority || payload.priority,
        status: normalizeStatus(responseTask.status || 'pending'),
        projectId: selectedProject._id || selectedProject.id,
        projectName: selectedProject.projectName,
        __taskSource: 'project',
        taskSource: 'project',
        createdAt: responseTask.createdAt || new Date().toISOString()
      };

      const replaceOptimisticTask = (prev) => {
        const existingTasks = Object.values(prev || {}).flat();
        const withoutTemp = existingTasks.filter(task => String(task._id || task.projectTaskId) !== tempTaskId);
        return groupTasksByDate([createdTask, ...withoutTemp]);
      };

      setProjectTasksGrouped(prev => {
        const updatedGrouped = replaceOptimisticTask(prev);
        calculateProjectStatsFromTasks(updatedGrouped);
        return updatedGrouped;
      });

      setAllTasksGrouped(replaceOptimisticTask);

      setAllTasksStatsGrouped(replaceOptimisticTask);

      Promise.allSettled([
        fetchProjectTasks(),
        fetchAllTasks(allTasksPagination.page || 1)
      ]).catch(() => {});

      showSnackbar(`Project task created in ${selectedProject.projectName || 'project'}`, 'success');
    } catch (err) {
      console.error('Error creating project task:', err);
      const removeOptimisticTask = (prev) => groupTasksByDate(
        Object.values(prev || {}).flat().filter(task => String(task._id || task.projectTaskId) !== tempTaskId)
      );
      setProjectTasksGrouped(prev => {
        const updatedGrouped = removeOptimisticTask(prev);
        calculateProjectStatsFromTasks(updatedGrouped);
        return updatedGrouped;
      });
      setAllTasksGrouped(removeOptimisticTask);
      setAllTasksStatsGrouped(removeOptimisticTask);
      setProjectTaskForm(previousProjectTaskForm);
      showSnackbar(err.response?.data?.message || err.message || 'Project task creation failed', 'error');
    } finally {
      setIsCreatingProjectTask(false);
    }
  }, [allTasksPagination.page, fetchAllTasks, fetchProjectTasks, getCleanCheckpoints, projectTaskForm, selectedProject, selectedProjectUsers, showSnackbar, isCreatingProjectTask, groupTasksByDate, calculateProjectStatsFromTasks]);

  
  const fetchMyTasks = useCallback(async () => {
    if (authError || !userId) {
      setLoading(false);
      return;
    }

    setLoading(true);
    const requestStartedAt = Date.now();
    try {
      const query = buildUserTaskQueryParams(getUserTaskApiPeriod());
      const url = `/tasks/self?${query}`;
      void 0;
      
      const res = await axios.get(url);
      let selfTasks = extractTasksFromResponse(res.data);
      if (await syncOverdueTaskStatuses(selfTasks, 'self')) {
        const refreshedRes = await axios.get(url);
        selfTasks = extractTasksFromResponse(refreshedRes.data);
      }
      const tasks = groupTasksByDate(tagTasksWithSource(selfTasks, 'self'));

      // Do not let an older list request overwrite a status the user just changed.
      if (lastTaskStatusMutationAtRef.current > requestStartedAt) return;
      
      void 0;
      
      setMyTasksGrouped(tasks);
      calculateStatsFromTasks(tasks);

    } catch (err) {
      console.error('Error fetching my tasks:', err);
      if (err.response?.status === 401) {
        setAuthError(true);
        showSnackbar('Session expired. Please log in again.', 'error');
      } else {
        showSnackbar('Failed to load tasks', 'error');
        if (countGroupedTasks(myTasksGrouped) === 0) {
          setMyTasksGrouped({});
          calculateStatsFromTasks({});
        }
      }
    } finally {
      setLoading(false);
      setTaskViewsLoaded(prev => ({ ...prev, self: true }));
    }
  }, [authError, userId, myTasksGrouped, countGroupedTasks, calculateStatsFromTasks, extractTasksFromResponse, groupTasksByDate, tagTasksWithSource, buildUserTaskQueryParams, getUserTaskApiPeriod, syncOverdueTaskStatuses]);

  
  const fetchOverdueTasks = useCallback(async () => {
    if (authError || !userId) {
      return;
    }

    setLoadingOverdue(true);
    try {
      const res = await axios.get('/task/overdue');
      setOverdueTasks(res.data.overdueTasks || {});
    } catch (err) {
      console.error('Error fetching overdue tasks:', err);
    } finally {
      setLoadingOverdue(false);
    }
  }, [authError, userId]);

  
  const handleTimeFilterChange = (period) => {
    setTimeFilter(period);
    setSelectedDate(null);
    setDateRange({ start: null, end: null });
  };

  
  const handleViewModeChange = (mode) => {
    if (mode === taskViewMode) {
      fetchAllTasks(allTasksPagination.page || 1, mode);
      fetchAllTaskCounts(mode);
      if (mode === 'client' && (!clientsLoadAttemptedRef.current || clients.length === 0)) {
        fetchClients();
      }
      return;
    }

    setTaskViewMode(mode);
    setStatusFilter('');
    setAllTasksPagination(prev => ({ ...prev, page: 1, total: 0, pages: 1, hasNext: false, hasPrev: false }));
    if (mode === 'client') {
      if (!clientsLoadAttemptedRef.current || clients.length === 0) {
        fetchClients();
      }
    }
  };

  // Avoid firing an expensive backend request for every search keystroke.
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearchTerm(searchTerm), 350);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  
  const handleStatsCardClick = (status) => {
    if (status) {
      const newStatusFilter = status === 'all' || statusFilter === status ? '' : status;
      const statusLabels = {
        completed: 'Completed',
        'high-priority': 'High Priority',
        'medium-priority': 'Medium Priority',
        'low-priority': 'Low Priority',
        'in-progress': 'In Progress',
        pending: 'Pending',
        onhold: 'On Hold'
      };
      setStatusFilter(newStatusFilter);
      
      showSnackbar(
        newStatusFilter 
          ? `Filtering ${taskViewMode === 'all' ? 'all' : taskViewMode === 'self' ? 'personal' : taskViewMode === 'client' ? 'client' : taskViewMode === 'project' ? 'project' : 'assigned'} tasks by: ${statusLabels[status] || status.replace('-', ' ')}` 
          : 'Cleared status filter',
        'info'
      );
    }
  };

  
  const clearAllFilters = () => {
    setStatusFilter('');
    setTimeFilter(initialTaskPeriod);
    setSelectedDate(null);
    setDateRange({ start: null, end: null });
    setSearchTerm('');
    setShowOverdueOnly(false);
    showSnackbar('All filters cleared', 'info');
  };

  
  const fetchTaskRemarks = async (taskOrId, taskSource = taskViewMode) => {
    const requestId = ++remarksRequestRef.current;
    try {
      const { task, taskId, projectId } = getProjectTaskContext(taskOrId);
      const source = taskSource || getTaskSource(task);
      const isClientTask = source === 'client';
      const isProjectTask = source === 'project';
      const isSelfTask = source === 'self';
      const isAssignedTask = source === 'assigned';

      const endpoint = isProjectTask
        ? `/tasks/project/${projectId}/tasks/${taskId}/remarks`
        : isClientTask 
        ? `/tasks/client-tasks/${taskId}/client-remarks`
        : isSelfTask
        ? `/tasks/self/${taskId}/remarks`
        : isAssignedTask
        ? `/tasks/assigned/${taskId}/remarks`
        : `/task/${taskId}/remarks`;

      if (isProjectTask && !projectId) {
        showSnackbar('Project task details are missing. Please refresh and try again.', 'error');
        return;
      }

      const cacheKey = `${source}:${projectId || ''}:${taskId}`;
      const cachedRemarks = remarksCacheRef.current.get(cacheKey);
      setRemarksDialog({
        open: true,
        taskId,
        remarks: cachedRemarks || [],
        source
      });
      setIsLoadingRemarks(!cachedRemarks);
      
      const res = await axios.get(endpoint);
      
      let remarks = [];
      if (res.data.success && res.data.data) {
        if (Array.isArray(res.data.data)) {
          remarks = res.data.data;
        } else if (res.data.data.remarks) {
          remarks = res.data.data.remarks;
        } else if (res.data.data.data && Array.isArray(res.data.data.data)) {
          remarks = res.data.data.data;
        }
      } else if (res.data.remarks) {
        remarks = res.data.remarks;
      } else if (Array.isArray(res.data)) {
        remarks = res.data;
      }
      
      remarks = remarks.map(normalizeRemark);

      remarksCacheRef.current.set(cacheKey, remarks);
      if (requestId !== remarksRequestRef.current) return;
      
      setRemarksDialog({ 
        open: true, 
        taskId, 
        remarks: remarks,
        source
      });
      
    } catch (error) {
      console.error('Error fetching remarks:', error);
      showSnackbar('Failed to load remarks', 'error');
    } finally {
      if (requestId === remarksRequestRef.current) setIsLoadingRemarks(false);
    }
  };

  
  const handleRemarkImageUpload = (event) => {
    const files = Array.from(event.target.files);
    const imageFiles = files.filter(file => file.type.startsWith('image/'));
    
    if (imageFiles.length === 0) {
      showSnackbar('Please select valid image files', 'warning');
      return;
    }

    remarkImages.forEach(image => {
      if (image.preview) URL.revokeObjectURL(image.preview);
    });

    const filesToUse = remarksDialog.source === 'client' || taskViewMode === 'client' ? imageFiles : imageFiles.slice(0, 1);
    const newImages = filesToUse.map(file => ({
      file: file,
      preview: URL.createObjectURL(file),
      name: file.name,
      size: file.size
    }));

    setRemarkImages(newImages);
  };

  
  const handleRemoveRemarkImage = (index) => {
    setRemarkImages(prev => {
      const newImages = [...prev];
      if (newImages[index].preview) {
        URL.revokeObjectURL(newImages[index].preview);
      }
      newImages.splice(index, 1);
      return newImages;
    });
  };

  const updateRemarksDialogLocally = useCallback((taskId, source, savedRemark, projectId = '') => {
    const normalizedRemark = normalizeRemark(savedRemark);
    const cacheKey = `${source || taskViewMode}:${projectId || ''}:${taskId}`;

    remarksCacheRef.current.set(cacheKey, [
      normalizedRemark,
      ...(remarksCacheRef.current.get(cacheKey) || []).filter(item => String(item?._id || item?.id || '') !== String(normalizedRemark?._id || normalizedRemark?.id || ''))
    ]);

    setRemarksDialog(prev => {
      if (!prev.open || String(prev.taskId || '') !== String(taskId || '')) return prev;
      return {
        ...prev,
        remarks: [
          normalizedRemark,
          ...(prev.remarks || []).filter(item => String(item?._id || item?.id || '') !== String(normalizedRemark?._id || normalizedRemark?.id || ''))
        ]
      };
    });
  }, [remarksCacheRef, setRemarksDialog, taskViewMode]);

  
  const handleDragOver = (event) => {
    event.preventDefault();
  };

  
  const handleDrop = (event) => {
    event.preventDefault();
    const files = Array.from(event.dataTransfer.files);
    if (files.length > 0) {
      const inputEvent = {
        target: {
          files: event.dataTransfer.files
        }
      };
      handleRemarkImageUpload(inputEvent);
    }
  };

  
  const addRemark = async (taskOrId, taskSource = taskViewMode) => {
    if (!newRemark.trim() && remarkImages.length === 0) {
      showSnackbar('Please enter a remark or upload an image', 'warning');
      return false;
    }
    
    setIsUploadingRemark(true);
    
    try {
      const { task, taskId, projectId } = getProjectTaskContext(taskOrId);
      const source = taskSource || getTaskSource(task);
      const isClientTask = source === 'client';
      const isProjectTask = source === 'project';
      const isSelfTask = source === 'self';
      const isAssignedTask = source === 'assigned';
      
      let endpoint;
      let formData = new FormData();
      
      if (isProjectTask) {
        if (!projectId) {
          showSnackbar('Project task details are missing. Please refresh and try again.', 'error');
          return false;
        }

        endpoint = `/tasks/project/${projectId}/tasks/${taskId}/remarks`;
        if (remarkImages.length > 0) {
          formData.append('text', newRemark.trim());
          formData.append('image', remarkImages[0].file);
          const response = await axios.post(endpoint, formData, {
            headers: {
              'Content-Type': 'multipart/form-data',
            }
          });
          updateRemarksDialogLocally(taskId, source, response?.data?.remark || response?.data?.data || response?.data || {}, projectId);
        } else {
          const response = await axios.post(endpoint, { text: newRemark.trim() }, {
            headers: {
              'Content-Type': 'application/json',
            }
          });
          updateRemarksDialogLocally(taskId, source, response?.data?.remark || response?.data?.data || response?.data || {}, projectId);
        }

        setNewRemark('');
        remarkImages.forEach(image => {
          if (image.preview) URL.revokeObjectURL(image.preview);
        });
        setRemarkImages([]);
        showSnackbar(`Remark added successfully${remarkImages.length > 0 ? ' with image' : ''}`, 'success');
        return true;
      } else if (isClientTask) {
        if (remarkImages.length > 0) {
          endpoint = `/tasks/client-tasks/${taskId}/client-remarks/upload-images`;
          formData.append('text', newRemark.trim());
          
          remarkImages.forEach((image) => {
            void 0;
            formData.append('images', image.file);
          });
          
          const response = await axios.post(endpoint, formData, {
            headers: {
              'Content-Type': 'multipart/form-data',
            }
          });
          
          void 0;
          
          updateRemarksDialogLocally(taskId, source, response?.data?.data || response?.data?.remark || response?.data || {});
          setNewRemark('');
          remarkImages.forEach(image => {
            if (image.preview) URL.revokeObjectURL(image.preview);
          });
          setRemarkImages([]);
          
          showSnackbar('Remark added successfully with images', 'success');
          return true;
        } else {
          endpoint = `/tasks/client-tasks/${taskId}/client-remarks`;
          void 0;
          void 0;
          
          const response = await axios.post(endpoint, { text: newRemark.trim() }, {
            headers: {
              'Content-Type': 'application/json',
            }
          });
          
          void 0;
          
          updateRemarksDialogLocally(taskId, source, response?.data?.data || response?.data?.remark || response?.data || {});
          setNewRemark('');
          remarkImages.forEach(image => {
            if (image.preview) URL.revokeObjectURL(image.preview);
          });
          setRemarkImages([]);
          
          showSnackbar('Remark added successfully', 'success');
          return true;
        }
      } else {
        if (isSelfTask) {
          endpoint = `/tasks/self/${taskId}/remarks`;
        } else if (isAssignedTask) {
          endpoint = `/tasks/assigned/${taskId}/remarks`;
        } else {
          endpoint = `/task/${taskId}/remarks`;
        }
        formData.append('text', newRemark.trim());
        
        if (remarkImages.length > 0) {
          formData.append('image', remarkImages[0].file);
        }
        
        void 0;
        void 0;
        
        const response = await axios.post(endpoint, formData, {
          headers: {
            'Content-Type': 'multipart/form-data',
          }
        });

        void 0;
        
        updateRemarksDialogLocally(taskId, source, response?.data?.remark || response?.data?.data || response?.data || {});
        setNewRemark('');
        remarkImages.forEach(image => {
          if (image.preview) URL.revokeObjectURL(image.preview);
        });
        setRemarkImages([]);
        
        showSnackbar(
          `Remark added successfully${remarkImages.length > 0 ? ' with image' : ''}`, 
          'success'
        );

        return true;
      }

    } catch (error) {
      console.error('❌ Error adding remark:', error);
      console.error('❌ Error details:', error.response?.data);
      showSnackbar('Failed to add remark: ' + (error.response?.data?.message || error.message), 'error');
      return false;
      
    } finally {
      setIsUploadingRemark(false);
    }
  };

  
  const handleSaveRemarkWithStatus = async () => {
    if (isSavingRemarkStatus || isUploadingRemark) return;
    setIsSavingRemarkStatus(true);
    try {
      const taskId = remarksDialog.taskId;
      const activeRemarkSource = pendingStatusChange.source || remarksDialog.source || taskViewMode;
      const statusToApply = pendingStatusChange.status;
      const statusTaskId = pendingStatusChange.taskId || taskId;
      const hasRemarkContent = Boolean(newRemark.trim() || remarkImages.length > 0);

      if (!hasRemarkContent && !statusToApply) {
        setRemarksDialog({ open: false, taskId: null, remarks: [], source: null });
        return;
      }

      if (statusToApply && STATUS_NEEDS_REMARK.includes(normalizeStatus(statusToApply)) && !newRemark.trim()) {
        showSnackbar(`Please enter a remark to mark this task ${normalizeStatus(statusToApply) === 'onhold' ? 'On Hold' : 'Pending'}.`, 'error');
        return;
      }

      const statusSource = pendingStatusChange.source || taskViewMode;
      // Project and client tasks post status + remark as one message in their group chat,
      // so the remark and image travel with the status request.
      const remarkGoesWithStatus = Boolean(statusToApply) && ['project', 'client'].includes(statusSource);
      const statusRemark = remarkGoesWithStatus ? newRemark.trim() : '';
      const statusImages = remarkGoesWithStatus ? remarkImages.map(image => image.file).filter(Boolean) : [];

      setRemarksDialog({ open: false, taskId: null, remarks: [], source: null });
      if (statusToApply) {
        setPendingStatusChange({ taskId: null, status: "", source: null });
      }

      const remarkAdded = hasRemarkContent && !remarkGoesWithStatus ? await addRemark(taskId, activeRemarkSource) : false;

      if (hasRemarkContent && !remarkGoesWithStatus && !remarkAdded) return;

      if (statusToApply) {
        const shouldSuppressLoader = normalizeStatus(statusToApply) === 'completed' && hasRemarkContent;
        let statusUpdated = false;

        if (statusSource === 'self') {
          statusUpdated = await handleStatusChange(
            statusTaskId,
            statusToApply,
            newRemark.trim() || "Status changed",
            { showLoader: !shouldSuppressLoader, showSuccess: false }
          );
        } else if (statusSource === 'client') {
          statusUpdated = await handleClientTaskStatusChange(
            statusTaskId,
            statusToApply,
            "",
            { showLoader: !shouldSuppressLoader, showSuccess: false, statusRemark, images: statusImages }
          );
        } else if (statusSource === 'project') {
          statusUpdated = await handleProjectTaskStatusChange(
            statusTaskId,
            statusToApply,
            "Status changed",
            { showLoader: !shouldSuppressLoader, showSuccess: false, statusRemark, images: statusImages }
          );
        } else {
          statusUpdated = await handleAssignedTaskStatusChange(
            statusTaskId,
            statusToApply,
            newRemark.trim() || "Status changed",
            { showLoader: !shouldSuppressLoader, showSuccess: false }
          );
        }
        if (!statusUpdated) return;
      }

      setNewRemark("");
      remarkImages.forEach(image => {
        if (image.preview) URL.revokeObjectURL(image.preview);
      });
      setRemarkImages([]);
      
      if (statusToApply) {
        showSnackbar(hasRemarkContent ? 'Status updated and remark added successfully' : 'Status updated successfully', 'success');
      } else if (hasRemarkContent) {
        showSnackbar('Remark added successfully', 'success');
      }
    } catch (error) {
      console.error("Error saving remark:", error);
      showSnackbar('Failed to save remark', 'error');
    } finally {
      setIsSavingRemarkStatus(false);
    }
  };

  
  const fetchActivityLogs = async (taskOrId, taskSource = taskViewMode, refresh = false, taskForTiming = null) => {
    const requestId = ++activityRequestRef.current;
    try {
      const { task, taskId, projectId } = getProjectTaskContext(taskOrId);
      const source = taskSource || getTaskSource(task);
      const projectEndpoint = projectId ? `/tasks/project/${projectId}/tasks/${taskId}/activity` : null;
      const clientEndpoint = `/tasks/client-tasks/${taskId}/client-activity-logs`;
      const taskEndpoint = `/task/${taskId}/activity-logs`;
      // The row's source can be guessed wrong (e.g. a task tagged by clientId), so the
      // other endpoints are tried before giving up.
      const endpoints = (source === 'project'
        ? [projectEndpoint, taskEndpoint]
        : source === 'client'
        ? [clientEndpoint, taskEndpoint, projectEndpoint]
        : [taskEndpoint, clientEndpoint, projectEndpoint]
      ).filter(Boolean);

      const cacheKey = `${source}:${projectId || ''}:${taskId}`;
      const cachedLogs = activityCacheRef.current.get(cacheKey);
      if (!refresh) {
        setActivityLogs(cachedLogs || []);
        setActivityDialog({ open: true, taskId, taskOrId, source, task: taskForTiming || task });
        setIsLoadingActivity(!cachedLogs);
      }

      const extractLogs = (data) => {
        if (data?.success && data.data) {
          if (Array.isArray(data.data)) return data.data;
          if (Array.isArray(data.data.logs)) return data.data.logs;
          if (Array.isArray(data.data.data)) return data.data.data;
        }
        if (Array.isArray(data?.logs)) return data.logs;
        if (Array.isArray(data?.activityLogs)) return data.activityLogs;
        if (Array.isArray(data)) return data;
        return [];
      };

      let logs = null;
      let lastError = null;
      for (const endpoint of endpoints) {
        try {
          const res = await axios.get(endpoint, { noCache: true, _skipErrorNotify: refresh });
          logs = extractLogs(res.data);
          if (logs.length) break;
        } catch (requestError) {
          lastError = requestError;
        }
      }

      if (!logs?.length && !refresh) {
        const embeddedLogs = [
          ...(Array.isArray(task?.activityLogs) ? task.activityLogs : []),
          ...(Array.isArray(task?.statusHistory) ? task.statusHistory.map(entry => ({
            ...entry,
            action: 'status_updated',
            user: entry.changedBy,
            description: entry.remarks || `Status updated to ${entry.status}`,
            createdAt: entry.changedAt || entry.createdAt
          })) : [])
        ];
        if (embeddedLogs.length) logs = embeddedLogs;
      }

      if (logs === null) throw lastError || new Error('Activity logs unavailable');

      const normalizedLogs = logs.map((log) => {
        const actor = log.user || log.performedBy || log.createdBy || null;
        const actorName = log.userName || actor?.name || actor?.fullName || actor?.email || '';
        const rawDate = log.createdAt || log.performedAt || log.updatedAt || log.timestamp || null;

        return {
          ...log,
          user: typeof actor === 'object' ? actor : null,
          userName: actorName,
          action: log.action || log.type || 'update',
          createdAt: rawDate
        };
      });

      activityCacheRef.current.set(cacheKey, normalizedLogs);
      if (requestId !== activityRequestRef.current) return;
      setActivityLogs(normalizedLogs);
      
    } catch (error) {
      console.error('Error fetching activity logs:', error);
      if (!refresh) showSnackbar('Failed to load activity logs', 'error');
    } finally {
      if (requestId === activityRequestRef.current) setIsLoadingActivity(false);
    }
  };

  useEffect(() => {
    if (!activityDialog.open) return undefined;
    const refresh = () => fetchActivityLogs(activityDialog.taskOrId, activityDialog.source, true);
    const socket = socketContext?.socket;
    socket?.on('presence:break', refresh);
    const timer = setInterval(refresh, 15000);
    return () => {
      clearInterval(timer);
      socket?.off('presence:break', refresh);
    };
  }, [activityDialog, socketContext?.socket]);

  
  const applyDateFilter = useCallback((tasks) => {
    return tasks || {};
  }, []);

  
  const clearDateFilter = () => {
    setSelectedDate(null);
    setDateRange({ start: null, end: null });
    setCalendarFilterOpen(false);
  };

  
  const getDateFilterSummary = () => {
    if (selectedDate) {
      return `Date: ${new Date(selectedDate).toLocaleDateString('en-IN')}`;
    }
    if (dateRange.start && dateRange.end) {
      return `Range: ${new Date(dateRange.start).toLocaleDateString('en-IN')} - ${new Date(dateRange.end).toLocaleDateString('en-IN')}`;
    }
    if (dateRange.start) {
      return `From: ${new Date(dateRange.start).toLocaleDateString('en-IN')}`;
    }
    if (dateRange.end) {
      return `Until: ${new Date(dateRange.end).toLocaleDateString('en-IN')}`;
    }
    return null;
  };

  
  const filteredTasks = useMemo(() => {
    const tasksToFilter = applyLocalFilters(getActiveTasksGrouped());
    return applyDateFilter(tasksToFilter);
  }, [getActiveTasksGrouped, applyLocalFilters, applyDateFilter]);

  const statsBaseTasks = useMemo(() => {
    const tasksToFilter = applyLocalFilters(getStatsTasksGrouped(), { includeStatus: false });
    return applyDateFilter(tasksToFilter);
  }, [getStatsTasksGrouped, applyLocalFilters, applyDateFilter]);

  const filteredTaskStats = useMemo(() => {
    return calculateUnifiedStatsFromTasks(statsBaseTasks);
  }, [statsBaseTasks, calculateUnifiedStatsFromTasks]);

  const filteredTasksForExport = useMemo(() => {
    if (!showOverdueOnly) return filteredTasks;

    const overdueFiltered = {};
    Object.entries(filteredTasks).forEach(([dateKey, tasks]) => {
      const overdueTasksForDate = tasks.filter(task => {
        const status = getStatusForTask(task);
        return status === 'overdue' || isOverdue(getDueDateForTask(task), status, task);
      });

      if (overdueTasksForDate.length > 0) {
        overdueFiltered[dateKey] = overdueTasksForDate;
      }
    });

    return overdueFiltered;
  }, [filteredTasks, showOverdueOnly, getStatusForTask, getDueDateForTask, isOverdue]);

  const exportTaskCount = useMemo(() => countGroupedTasks(filteredTasksForExport), [countGroupedTasks, filteredTasksForExport]);

  const getTaskViewLabel = useCallback(() => ({
    all: 'All Tasks',
    self: 'My Personal Tasks',
    assigned: 'Assigned to Me',
    client: 'Client Tasks',
    project: 'Project Tasks'
  }[taskViewMode] || 'Tasks'), [taskViewMode]);

  const getTimeFilterLabel = useCallback(() => ({
    all: 'All Time',
    today: 'Today',
    yesterday: 'Yesterday',
    'this-week': 'This Week',
    'last-week': 'Last Week',
    'this-month': 'This Month',
    'last-month': 'Last Month'
  }[timeFilter] || timeFilter), [timeFilter]);

  const getStatusFilterLabel = useCallback(() => ({
    completed: 'Completed',
    'high-priority': 'High Priority',
    'medium-priority': 'Medium Priority',
    'low-priority': 'Low Priority',
    'in-progress': 'In Progress',
    pending: 'Pending',
    onhold: 'On Hold',
    overdue: 'Overdue'
  }[statusFilter] || statusFilter.replace('-', ' ')), [statusFilter]);

  const exportFilteredTasksPdf = useCallback(() => {
    const rows = Object.entries(filteredTasksForExport).flatMap(([dateKey, tasks]) => (
      tasks.map(task => {
        const taskSource = getTaskSource(task);
        const status = getStatusForTask(task);
        const dueDate = getDueDateForTask(task);
        const displayStatus = isOverdue(dueDate, status, task) ? 'overdue' : status;
        const checkpoints = Array.isArray(task.checkpoints) && task.checkpoints.length > 0
          ? `${task.checkpoints.filter(item => item.completed).length}/${task.checkpoints.length}`
          : '-';
        const typeLabel = taskSource === 'client'
          ? getClientNameFromTask(task)
          : taskSource === 'project'
          ? `Project: ${task.projectName || 'Project Task'}`
          : taskSource === 'self'
          ? 'Personal'
          : 'Assigned';
        const assignedInfo = taskSource === 'project' ? getProjectAssignmentDisplay(task) : '';

        return [
          dateKey,
          task.title || task.name || 'Untitled',
          task.description || task.name || '-',
          formatDueDateTime(dueDate),
          String(task.priority || 'medium').replace(/\b\w/g, char => char.toUpperCase()),
          displayStatus.replace('-', ' ').replace(/\b\w/g, char => char.toUpperCase()),
          checkpoints,
          assignedInfo ? `${typeLabel} (${assignedInfo})` : typeLabel
        ];
      })
    ));

    if (rows.length === 0) {
      showSnackbar('No tasks available for selected filters', 'warning');
      return;
    }

    const pdf = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
    const pageWidth = pdf.internal.pageSize.getWidth();
    const exportedAt = new Date();
    const filterSummary = [
      `View: ${getTaskViewLabel()}`,
      `Time: ${getTimeFilterLabel()}`,
      statusFilter ? `Status/Priority: ${getStatusFilterLabel()}` : '',
      searchTerm.trim() ? `Search: ${searchTerm.trim()}` : '',
      getDateFilterSummary(),
      showOverdueOnly ? 'Overdue Only' : ''
    ].filter(Boolean).join(' | ');

    pdf.setFillColor(80, 70, 235);
    pdf.rect(0, 0, pageWidth, 82, 'F');
    pdf.setTextColor(255, 255, 255);
    pdf.setFontSize(18);
    pdf.text(`${getTaskViewLabel()} Report`, 34, 34);
    pdf.setFontSize(9);
    pdf.text(`Exported: ${exportedAt.toLocaleString('en-IN')} | Total: ${rows.length}`, 34, 54);
    pdf.text(filterSummary.slice(0, 160), 34, 69);

    autoTable(pdf, {
      startY: 104,
      head: [['Date Group', 'Title', 'Description', 'Due Date', 'Priority', 'Status', 'Checkpoints', 'Type']],
      body: rows,
      theme: 'grid',
      headStyles: { fillColor: [80, 70, 235], textColor: 255, fontSize: 8 },
      bodyStyles: { fontSize: 7, textColor: [35, 47, 71], cellPadding: 5 },
      alternateRowStyles: { fillColor: [248, 249, 255] },
      margin: { left: 24, right: 24 },
      styles: { overflow: 'linebreak', valign: 'top' },
      columnStyles: {
        0: { cellWidth: 74 },
        1: { cellWidth: 120 },
        2: { cellWidth: 190 },
        3: { cellWidth: 92 },
        4: { cellWidth: 62 },
        5: { cellWidth: 70 },
        6: { cellWidth: 66 },
        7: { cellWidth: 150 }
      }
    });

    const fileDate = exportedAt.toISOString().slice(0, 10);
    const fileView = getTaskViewLabel().replace(/[^a-z0-9]+/gi, '-').toLowerCase();
    pdf.save(`${fileView}-filtered-tasks-${fileDate}.pdf`);
    showSnackbar('Filtered tasks PDF exported successfully', 'success');
  }, [
    filteredTasksForExport,
    getTaskSource,
    getStatusForTask,
    getDueDateForTask,
    isOverdue,
    getProjectAssignmentDisplay,
    getTaskViewLabel,
    getTimeFilterLabel,
    getStatusFilterLabel,
    statusFilter,
    searchTerm,
    showOverdueOnly,
    getDateFilterSummary,
    showSnackbar
  ]);

  const getOverdueCount = useMemo(() => {
    let count = 0;

    Object.values(filteredTasks).forEach(tasks => {
      tasks.forEach(task => {
        const status = getStatusForTask(task);
        const dueDate = getDueDateForTask(task);
        if (isOverdue(dueDate, status, task) || status === 'overdue') {
          count++;
        }
      });
    });

    return count;
  }, [filteredTasks, getStatusForTask, getDueDateForTask, isOverdue]);

  
  const handleStatusChange = async (taskId, newStatus, remarks = '', options = {}) => {
    if (authError || !userId) {
      showSnackbar('Please log in to update task status', 'error');
      return;
    }

    const task = findTaskInGroups(taskId);
    const currentStatus = task ? getStatusForTask(task) : '';
    const isResumedFromHold = currentStatus === 'onhold' && normalizeStatus(newStatus) === 'in-progress';
    const isOverdueTransitionAllowed = ['in-progress', 'completed', 'onhold', 'cancelled', 'rejected'].includes(normalizeStatus(newStatus));
    if (
      normalizeStatus(newStatus) !== 'overdue' &&
      !isResumedFromHold &&
      !isOverdueTransitionAllowed &&
      (currentStatus === 'overdue' || isOverdue(getDueDateForTask(task), currentStatus, task))
    ) {
      showSnackbar('Overdue task status cannot be changed', 'error');
      return;
    }

    const snapshot = takeTaskStateSnapshot();
    const normalizedStatus = normalizeStatus(newStatus);
    const taskSource = getTaskSource(task || { __taskSource: 'self' });
    patchTaskStatusLocally(taskId, taskSource, normalizedStatus, remarks);
    try {
      await saveTaskStatus(`/tasks/self/${taskId}/status`, {
        status: normalizedStatus,
        remarks: remarks || `Status changed to ${normalizedStatus}`
      });
      // The optimistic patch already updates this card and its local counters.
      // Reloading every task source after each selection made status changes
      // feel slow, particularly for accounts with a long task history.
      void fetchAllTaskCounts(taskViewMode);
      if (options.showSuccess !== false) showSnackbar('Status updated successfully', 'success');
      return true;
    } catch (err) {
      console.error("Error in handleStatusChange:", err.response || err);
      restoreTaskStateSnapshot(snapshot);
      if (err.response?.status === 401) {
        setAuthError(true);
        showSnackbar('Session expired. Please log in again.', 'error');
      } else {
        showSnackbar(err?.response?.data?.error || 'Failed to update status', 'error');
      }
      return false;
    }
  };

  
  const handleAssignedTaskStatusChange = async (taskId, newStatus, remarks = '', options = {}) => {
    if (authError || !userId) {
      showSnackbar('Please log in to update task status', 'error');
      return;
    }

    const task = findTaskInGroups(taskId);
    const currentStatus = task ? getStatusForTask(task) : '';
    const isResumedFromHold = currentStatus === 'onhold' && normalizeStatus(newStatus) === 'in-progress';
    const isOverdueTransitionAllowed = ['in-progress', 'completed', 'onhold', 'cancelled', 'rejected'].includes(normalizeStatus(newStatus));
    if (
      normalizeStatus(newStatus) !== 'overdue' &&
      !isResumedFromHold &&
      !isOverdueTransitionAllowed &&
      (currentStatus === 'overdue' || isOverdue(getDueDateForTask(task), currentStatus, task))
    ) {
      showSnackbar('Overdue task status cannot be changed', 'error');
      return;
    }

    const snapshot = takeTaskStateSnapshot();
    const normalizedStatus = normalizeStatus(newStatus);
    const taskSource = getTaskSource(task || { __taskSource: 'assigned' });
    patchTaskStatusLocally(taskId, taskSource, normalizedStatus, remarks);
    try {
      await saveTaskStatus(`/tasks/assigned/${taskId}/status`, {
        status: normalizedStatus,
        remarks: remarks || `Status changed to ${normalizedStatus}`
      });
      // Keep the optimistic status visible; a full list reload is unnecessary
      // after a successful, persisted status update.
      void fetchAllTaskCounts(taskViewMode);
      if (options.showSuccess !== false) showSnackbar(`Task status changed to ${normalizedStatus} successfully`, 'success');
      return true;
    } catch (err) {
      console.error("❌ Error updating assigned task:", err);
      console.error("Error details:", err.response?.data);
      restoreTaskStateSnapshot(snapshot);
      
      let errorMessage = 'Failed to update task status';
      if (err.response?.data?.message) {
        errorMessage = err.response.data.message;
      } else if (err.response?.data?.error) {
        errorMessage = err.response.data.error;
      }
      
      showSnackbar(errorMessage, 'error');
      return false;
    }
  };

  const handleClientTaskStatusChange = async (taskId, newStatus, remarks = '', options = {}) => {
    if (authError || !userId) {
      showSnackbar('Please log in to update task status', 'error');
      return;
    }

    const task = findTaskInGroups(taskId);
    const currentStatus = task ? getStatusForTask(task) : '';
    const isResumedFromHold = currentStatus === 'onhold' && normalizeStatus(newStatus) === 'in-progress';
    const isOverdueTransitionAllowed = ['in-progress', 'completed', 'onhold', 'cancelled', 'rejected'].includes(normalizeStatus(newStatus));
    if (
      normalizeStatus(newStatus) !== 'overdue' &&
      !isResumedFromHold &&
      !isOverdueTransitionAllowed &&
      (currentStatus === 'overdue' || isOverdue(getDueDateForTask(task), currentStatus, task))
    ) {
      showSnackbar('Overdue task status cannot be changed', 'error');
      return;
    }

    const snapshot = takeTaskStateSnapshot();
    const normalizedStatus = normalizeStatus(newStatus);
    const taskSource = getTaskSource(task || { __taskSource: 'client' });
    patchTaskStatusLocally(taskId, taskSource, normalizedStatus, remarks);
    try {
        const statusPayload = {
          status: normalizedStatus,
          completed: normalizedStatus === 'completed',
          ...(options.statusRemark ? { statusRemark: options.statusRemark } : {})
        };

        await saveTaskStatus(
          `/tasks/client-tasks/assigned/${taskId}/status`,
          statusPayload,
          options.images?.length ? { images: options.images } : null
        );
        // The list was patched before this request, so avoid an expensive
        // full refresh that can momentarily stall the task screen.
        void fetchAllTaskCounts(taskViewMode);
        if (options.showSuccess !== false) showSnackbar(`Task status changed to ${normalizedStatus} successfully`, 'success');
        return true;
      } catch (err) {
        console.error("❌ Error updating client task:", err);
        restoreTaskStateSnapshot(snapshot);
        showSnackbar(err.response?.data?.message || err.response?.data?.error || 'Failed to update task status', 'error');
        return false;
      }
  };

  const refreshCurrentTaskView = useCallback(async (source = taskViewMode) => {
    const viewToRefresh = taskViewMode || source || 'all';
    allTasksPageCacheRef.current.clear();
    await Promise.all([
      fetchAllTasks(allTasksPagination.page || 1, viewToRefresh),
      fetchAllTaskCounts(viewToRefresh)
    ]);
  }, [allTasksPagination.page, fetchAllTaskCounts, fetchAllTasks, taskViewMode]);

  useEffect(() => {
    const unsubscribe = socketContext?.onNewNotification?.(notification => {
      if (notification?.type === 'task_overdue') void refreshCurrentTaskView();
    });
    return () => { if (typeof unsubscribe === 'function') unsubscribe(); };
  }, [socketContext, refreshCurrentTaskView]);

  const handleExternalTaskCreated = useCallback((eventOrTask) => {
    taskManagementMemoryCache = null;
    invalidateTaskManagementCache(userId);

    const taskObj = eventOrTask?.detail?.task || eventOrTask?.task || eventOrTask;
    if (taskObj && (taskObj._id || taskObj.id)) {
      const taskSource = eventOrTask?.detail?.source || getTaskSource(taskObj) || (taskObj.taskFor === 'self' ? 'self' : 'assigned');
      const createdTask = tagTasksWithSource([{
        ...taskObj,
        status: normalizeStatus(taskObj.status || taskObj.overallStatus || 'pending'),
        overallStatus: normalizeStatus(taskObj.overallStatus || taskObj.status || 'pending'),
        createdAt: taskObj.createdAt || new Date().toISOString()
      }], taskSource)[0];

      const createdId = String(createdTask._id || createdTask.id || '');
      const insertCreatedTask = grouped => {
        const existing = Object.values(grouped || {}).flat();
        const withoutDuplicate = createdId
          ? existing.filter(task => String(task._id || task.id || '') !== createdId)
          : existing;
        return groupTasksByDate([createdTask, ...withoutDuplicate]);
      };

      if (taskSource === 'self') {
        setMyTasksGrouped(prev => {
          const next = insertCreatedTask(prev);
          calculateStatsFromTasks(next);
          return next;
        });
      } else if (taskSource === 'assigned') {
        setAssignedToMeTasksGrouped(prev => {
          const next = insertCreatedTask(prev);
          calculateAssignedStatsFromTasks(next);
          return next;
        });
      }

      setAllTasksGrouped(prev => {
        const next = insertCreatedTask(prev);
        return next;
      });
      setAllTasksStatsGrouped(prev => insertCreatedTask(prev));
      setTaskViewsLoaded(prev => ({ ...prev, [taskSource]: true, all: true }));
    }

    void refreshCurrentTaskView();
  }, [userId, tagTasksWithSource, getTaskSource, groupTasksByDate, calculateStatsFromTasks, calculateAssignedStatsFromTasks, calculateUnifiedStatsFromTasks, refreshCurrentTaskView]);

  useTaskRealtime({
    onNewTask: (newTask) => {
      handleExternalTaskCreated(newTask);
    }
  });

  useEffect(() => {
    const onCustomCreated = (e) => handleExternalTaskCreated(e);
    const onCustomUpdated = () => {
      invalidateTaskManagementCache(userId);
      void refreshCurrentTaskView(taskViewMode);
    };
    window.addEventListener('ciis:task-created', onCustomCreated);
    window.addEventListener('task:created', onCustomCreated);
    window.addEventListener('ciis:task-updated', onCustomUpdated);
    window.addEventListener('task:updated', onCustomUpdated);
    return () => {
      window.removeEventListener('ciis:task-created', onCustomCreated);
      window.removeEventListener('task:created', onCustomCreated);
      window.removeEventListener('ciis:task-updated', onCustomUpdated);
      window.removeEventListener('task:updated', onCustomUpdated);
    };
  }, [handleExternalTaskCreated, refreshCurrentTaskView, taskViewMode, userId]);

  useEffect(() => {
    if (!userId || authError) return undefined;

    const refreshIfVisible = (force = false) => {
      if (document.visibilityState === 'hidden') return;

      const now = Date.now();
      if (!force && now - lastLongLivedRefreshRef.current < 5 * 60 * 1000) return;

      lastLongLivedRefreshRef.current = now;
      void refreshCurrentTaskView(taskViewMode);
    };

    const handleVisibilityChange = () => refreshIfVisible(false);
    const handleWindowFocus = () => refreshIfVisible(false);
    const intervalId = window.setInterval(() => refreshIfVisible(false), 10 * 60 * 1000);

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', handleWindowFocus);
    window.addEventListener('online', handleWindowFocus);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', handleWindowFocus);
      window.removeEventListener('online', handleWindowFocus);
    };
  }, [authError, userId, taskViewMode, refreshCurrentTaskView]);

  // When a request gets approved, the server has already moved the task's due date.
  // Reload the task list once so the new date shows without a manual refresh.
  useEffect(() => {
    if (!extensionStatusLoadedRef.current) return;
    const approvedKeys = Object.values(myExtensionByTarget)
      .filter((request) => request?.status === 'approved')
      .map((request) => `${request._id}:${request.decidedAt || ''}`);
    if (seenApprovedExtensionsRef.current === null) {
      seenApprovedExtensionsRef.current = new Set(approvedKeys);
      return;
    }
    const seen = seenApprovedExtensionsRef.current;
    const hasNewApproval = approvedKeys.some((key) => !seen.has(key));
    approvedKeys.forEach((key) => seen.add(key));
    if (hasNewApproval) void refreshCurrentTaskView(taskViewMode);
  }, [myExtensionByTarget, refreshCurrentTaskView, taskViewMode]);

  const canToggleCheckpoint = (task) => {
    const status = getStatusForTask(task);
    return normalizeStatus(status) === 'in-progress' &&
      (!task.overallStatus || normalizeStatus(task.overallStatus) === 'in-progress');
  };

  const handleCheckpointToggle = async (task, checkpoint) => {
    const taskId = task?._id || task?.id;
    const checkpointId = checkpoint?._id || checkpoint?.id;
    if (!taskId || !checkpointId || updatingCheckpointId || !canToggleCheckpoint(task)) return;

    const taskSource = getTaskSource(task);
    const nextCompleted = !checkpoint.completed;
    setUpdatingCheckpointId(checkpointId);
    try {
      const endpoint = taskSource === 'client'
        ? `/tasks/client-tasks/${taskId}/checkpoints/${checkpointId}`
        : taskSource === 'project'
          ? `/tasks/project/${task.projectId}/tasks/${taskId}/checkpoints/${checkpointId}`
          : taskSource === 'self'
          ? `/tasks/self/${taskId}/checkpoints/${checkpointId}`
          : `/tasks/assigned/${taskId}/checkpoints/${checkpointId}`;

      const { data } = await axios.patch(endpoint, { completed: nextCompleted });
      const savedTask = data.task || data.data;
      setSelectedTaskDetails(current => {
        if (String(current?._id || current?.id) !== String(taskId)) return current;
        const status = savedTask.overallStatus || savedTask.status;
        return {
          ...current,
          checkpoints: savedTask.checkpoints,
          ...(normalizeStatus(status) === 'completed'
            ? { status, overallStatus: status, userStatus: status, completed: true }
            : {}),
        };
      });
      showSnackbar(nextCompleted ? 'Checkpoint completed' : 'Checkpoint reopened', 'success');
      void Promise.allSettled([refreshCurrentTaskView(taskSource), fetchOverdueTasks()]);
    } catch (err) {
      console.error('Error updating checkpoint:', err);
      showSnackbar(err.response?.data?.message || err.response?.data?.error || 'Failed to update checkpoint', 'error');
    } finally {
      setUpdatingCheckpointId(null);
    }
  };

  const handleAddCheckpoint = async (task) => {
    const title = newCheckpointTitle.trim();
    const taskId = task?._id || task?.id;
    const taskSource = getTaskSource(task);
    const currentStatus = normalizeStatus(getStatusForTask(task));
    const existingCheckpoints = Array.isArray(task?.checkpoints) ? task.checkpoints : [];

    if (!title || !taskId || isAddingCheckpoint) return;
    if (currentStatus !== 'in-progress') {
      showSnackbar('Checkpoints can only be added to in-progress tasks', 'warning');
      return;
    }
    if (existingCheckpoints.some(item => String(item.title || '').trim().toLowerCase() === title.toLowerCase())) {
      showSnackbar('This checkpoint already exists', 'warning');
      return;
    }

    setIsAddingCheckpoint(true);
    try {
      let response;
      const checkpoints = [
        ...existingCheckpoints.map(item => ({ _id: item._id || item.id, title: item.title })),
        { title, completed: false }
      ];

      if (taskSource === 'client') {
        response = await axios.put(`/tasks/client-tasks/${taskId}`, { checkpoints });
      } else if (taskSource === 'project') {
        response = await axios.patch(`/tasks/project/${task.projectId}/tasks/${taskId}`, { checkpoints });
      } else if (taskSource === 'self') {
        response = await axios.put(`/tasks/self/${taskId}`, { checkpoints });
      } else {
        response = await axios.post(`/tasks/assigned/${taskId}/checkpoints`, { title });
      }

      const savedTask = response.data?.task || response.data?.data;
      setSelectedTaskDetails(prev => String(prev?._id || prev?.id) === String(taskId)
        ? { ...prev, checkpoints: savedTask.checkpoints }
        : prev);
      setNewCheckpointTitle('');
      await refreshCurrentTaskView(taskSource);
      showSnackbar('Checkpoint added successfully', 'success');
    } catch (err) {
      console.error('Error adding checkpoint:', err);
      showSnackbar(err.response?.data?.message || err.response?.data?.error || 'Failed to add checkpoint', 'error');
    } finally {
      setIsAddingCheckpoint(false);
    }
  };

  const handleDeleteCheckpoint = async (task, checkpoint) => {
    const taskId = task?._id || task?.id;
    const checkpointId = checkpoint?._id || checkpoint?.id;
    const taskSource = getTaskSource(task);
    const existingCheckpoints = Array.isArray(task?.checkpoints) ? task.checkpoints : [];
    const deleteKey = checkpointId || checkpoint?.title;

    if (!taskId || !deleteKey || deletingCheckpointId) return;
    if (!window.confirm(`Delete checkpoint "${checkpoint.title}"?`)) return;

    setDeletingCheckpointId(deleteKey);
    try {
      const checkpoints = existingCheckpoints
        .filter(item => String(item._id || item.id || item.title) !== String(deleteKey))
        .map(item => ({ _id: item._id || item.id, title: item.title }));

      if (taskSource === 'client') {
        await axios.put(`/tasks/client-tasks/${taskId}`, { checkpoints });
      } else if (taskSource === 'project') {
        await axios.patch(`/tasks/project/${task.projectId}/tasks/${taskId}`, { checkpoints });
      } else if (taskSource === 'self') {
        await axios.put(`/tasks/self/${taskId}`, { checkpoints });
      } else {
        await axios.delete(`/tasks/assigned/${taskId}/checkpoints/${checkpointId}`);
      }

      setSelectedTaskDetails(prev => prev ? {
        ...prev,
        checkpoints: (prev.checkpoints || []).filter(
          item => String(item._id || item.id || item.title) !== String(deleteKey)
        )
      } : prev);
      await refreshCurrentTaskView(taskSource);
      showSnackbar('Checkpoint deleted successfully', 'success');
    } catch (err) {
      console.error('Error deleting checkpoint:', err);
      showSnackbar(err.response?.data?.message || err.response?.data?.error || 'Failed to delete checkpoint', 'error');
    } finally {
      setDeletingCheckpointId(null);
    }
  };

  const toProjectApiStatus = (status) => {
    const normalized = normalizeStatus(status);
    if (normalized === 'in-progress') return 'in progress';
    if (normalized === 'onhold') return 'on hold';
    return normalized;
  };

  const handleProjectTaskStatusChange = async (taskOrId, newStatus, remarks = '', options = {}) => {
    if (authError || !userId) {
      showSnackbar('Please log in to update task status', 'error');
      return;
    }

    const { taskId, projectId } = getProjectTaskContext(taskOrId);
    if (!projectId || !taskId) {
      showSnackbar('Project task details are missing. Please refresh and try again.', 'error');
      return;
    }

    const task = typeof taskOrId === 'object' ? taskOrId : findTaskInGroups(taskId);
    const currentStatus = task ? getStatusForTask(task) : '';
    const isResumedFromHold = currentStatus === 'onhold' && normalizeStatus(newStatus) === 'in-progress';
    const isOverdueTransitionAllowed = ['in-progress', 'completed', 'onhold', 'cancelled', 'rejected'].includes(normalizeStatus(newStatus));
    if (
      normalizeStatus(newStatus) !== 'overdue' &&
      !isResumedFromHold &&
      !isOverdueTransitionAllowed &&
      (currentStatus === 'overdue' || isOverdue(getDueDateForTask(task), currentStatus, task))
    ) {
      showSnackbar('Overdue task status cannot be changed', 'error');
      return;
    }

    const snapshot = takeTaskStateSnapshot();
    const normalizedStatus = normalizeStatus(newStatus);
    const taskSource = getTaskSource(task || { __taskSource: 'project' });
    patchTaskStatusLocally(taskId, taskSource, normalizedStatus, remarks);
    try {
      await saveTaskStatus(`/tasks/project/${projectId}/tasks/${taskId}/status`, {
        status: toProjectApiStatus(normalizedStatus),
        remark: options.statusRemark || remarks || `Status changed to ${toProjectApiStatus(normalizedStatus)}`,
        ...(options.statusRemark ? { statusRemark: options.statusRemark } : {})
      }, options.images?.length ? { image: options.images.slice(0, 1) } : null);
      // Do not refetch every task after a single project-status update.
      void fetchAllTaskCounts(taskViewMode);
      if (options.showSuccess !== false) showSnackbar(`Project task status changed to ${normalizedStatus} successfully`, 'success');
      return true;
    } catch (err) {
      console.error("❌ Error updating project task:", err);
      restoreTaskStateSnapshot(snapshot);
      showSnackbar(err.response?.data?.message || err.response?.data?.error || 'Failed to update project task status', 'error');
      return false;
    }
  };

  // A status selection is an explicit action. Previously, every option except
  // "in progress" was only staged in the remarks dialog, so closing that
  // dialog left the task unchanged and made the selector appear broken.
  const handleTaskStatusSelection = async (task, nextStatus, taskSource) => {
    const taskId = task?._id || task?.id;
    if (!taskId || !nextStatus) return;
    const currentStatus = getStatusForTask(task);
    if (hasOverdueStatus(task, currentStatus) || isOverdue(getDueDateForTask(task), currentStatus, task)) {
      showSnackbar(OVERDUE_STATUS_MESSAGE, 'warning');
      return;
    }
    // Pending and On Hold need a reason: the remark dialog saves remark (+ optional image) and status together.
    if (STATUS_NEEDS_REMARK.includes(normalizeStatus(nextStatus))) {
      setNewRemark('');
      setRemarkImages([]);
      setPendingStatusChange({ taskId, status: normalizeStatus(nextStatus), source: taskSource });
      void fetchTaskRemarks(task, taskSource);
      return;
    }
    const saveKey = `${taskSource}:${taskId}`;
    if (savingTaskIdsRef.current.has(saveKey)) return;
    savingTaskIdsRef.current.add(saveKey);
    setSavingTaskIds(new Set(savingTaskIdsRef.current));
    const remark = nextStatus === 'in-progress' ? 'Started working on task' : `Status changed to ${nextStatus}`;
    try {
      if (taskSource === 'self') {
        await handleStatusChange(taskId, nextStatus, remark);
      } else if (taskSource === 'client') {
        await handleClientTaskStatusChange(taskId, nextStatus, remark);
      } else if (taskSource === 'project') {
        await handleProjectTaskStatusChange(task, nextStatus, remark);
      } else {
        await handleAssignedTaskStatusChange(taskId, nextStatus, remark);
      }
    } finally {
      savingTaskIdsRef.current.delete(saveKey);
      setSavingTaskIds(new Set(savingTaskIdsRef.current));
    }
  };

  
  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaRecorderRef.current = new MediaRecorder(stream);
      chunks.current = [];
      setNewTask(prev => ({ ...prev, voiceNote: null }));

      mediaRecorderRef.current.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.current.push(e.data);
      };

      mediaRecorderRef.current.onstop = () => {
        const mimeType = mediaRecorderRef.current?.mimeType || "audio/webm";
        const blob = new Blob(chunks.current, { type: mimeType });
        chunks.current = [];

        const extension = mimeType.includes('ogg') ? 'ogg' : 'webm';
        const file = new File([blob], `voice-note.${extension}`, { type: mimeType });
        setNewTask(prev => ({ ...prev, voiceNote: file }));
        
        stream.getTracks().forEach(track => track.stop());
      };

      mediaRecorderRef.current.start();
      setIsRecording(true);
    } catch (err) {
      console.error("Error:", err);
      showSnackbar('Microphone access denied', 'error');
    }
  };

  useEffect(() => {
    if (!newTask.voiceNote) {
      setVoicePreviewUrl('');
      return undefined;
    }

    const previewUrl = URL.createObjectURL(newTask.voiceNote);
    setVoicePreviewUrl(previewUrl);
    return () => URL.revokeObjectURL(previewUrl);
  }, [newTask.voiceNote]);

  useEffect(() => {
    const files = Array.from(newTask.files || []);
    const previews = files.map((file) => ({
      file,
      url: URL.createObjectURL(file),
      isImage: file.type?.startsWith('image/'),
      isPdf: file.type === 'application/pdf' || file.name?.toLowerCase().endsWith('.pdf'),
      isAudio: file.type?.startsWith('audio/'),
      isVideo: file.type?.startsWith('video/'),
    }));

    setFilePreviews(previews);
    return () => previews.forEach(({ url }) => URL.revokeObjectURL(url));
  }, [newTask.files]);

  const removeSelectedFile = (fileIndex) => {
    setNewTask(prev => ({
      ...prev,
      files: Array.from(prev.files || []).filter((_, index) => index !== fileIndex),
    }));
  };

  const handleTaskFileSelect = (event) => {
    const files = Array.from(event.target.files || []);
    setNewTask(prev => ({ ...prev, files }));
    event.target.value = '';
  };

  
  const stopRecording = () => {
    if (mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
    }
  };

  
  const handleCreateTask = async () => {
    if (isCreatingTask) return;
    if (authError || !userId) {
      showSnackbar('Please log in to create tasks', 'error');
      return;
    }

    if (!newTask.title || !newTask.description || !newTask.dueDateTime) {
      showSnackbar('Please fill all required fields', 'error');
      return;
    }

    setIsCreatingTask(true);

    try {
      const dueDateTimeValue = newTask.repeatPattern !== 'none'
        ? normalizeDateTimeToShiftTime(newTask.dueDateTime, userShiftWindow?.end)
        : newTask.dueDateTime;

      let dueDate;
      
      if (dueDateTimeValue instanceof Date) {
        dueDate = dueDateTimeValue;
      } else if (typeof dueDateTimeValue === 'string') {
        if (dueDateTimeValue.includes('T')) {
          const dateStr = dueDateTimeValue.includes(':') && dueDateTimeValue.split(':').length === 2 
            ? `${dueDateTimeValue}:00` 
            : dueDateTimeValue;
          dueDate = new Date(dateStr);
        } else {
          dueDate = new Date(dueDateTimeValue);
        }
      }

      if (isNaN(dueDate.getTime())) {
        showSnackbar('Invalid date format', 'error');
        setIsCreatingTask(false);
        return;
      }
      if (dueDate.getTime() < Date.now() - 60000) {
        showSnackbar('Due date cannot be in the past', 'error');
        setIsCreatingTask(false);
        return;
      }

      const recurrenceEndDate = newTask.repeatPattern !== 'none'
        ? getEndOfLocalDayIso(newTask.recurrenceEndDate)
        : '';
      if (newTask.repeatPattern !== 'none') {
        if (!recurrenceEndDate) {
          showSnackbar('Please select repeat end date.', 'error');
          setIsCreatingTask(false);
          return;
        }
        if (new Date(recurrenceEndDate) < dueDate) {
          showSnackbar('Repeat end date cannot be before due date.', 'error');
          setIsCreatingTask(false);
          return;
        }
        if (new Date(recurrenceEndDate) > getMaxRepeatEndDate(dueDate)) {
          showSnackbar('Repeat end date can be at most 1 year after due date.', 'error');
          setIsCreatingTask(false);
          return;
        }
      }

      const formData = new FormData();
      formData.append('title', newTask.title);
      formData.append('description', newTask.description);
      formData.append('dueDateTime', dueDate.toISOString());
      formData.append('priorityDays', newTask.priorityDays || '1');
      formData.append('priority', newTask.priority);
      formData.append('repeatPattern', newTask.repeatPattern || 'none');
      formData.append('repeatDays', JSON.stringify(newTask.repeatDays || []));
      formData.append('recurrenceEndDate', recurrenceEndDate);
      formData.append('checkpoints', JSON.stringify(getCleanCheckpoints(newTask.checkpoints)));
      formData.append('reminderSettings', JSON.stringify(buildReminderPayload(newTask.reminderSettings)));

      if (newTask.files) {
        for (let i = 0; i < newTask.files.length; i++) {
          formData.append('files', newTask.files[i]);
        }
      }

      if (newTask.voiceNote) {
        formData.append('voiceNote', newTask.voiceNote);
      }

      const response = await axios.post('/tasks/self/create', formData, {
        headers: {
          'Content-Type': 'multipart/form-data',
        }
      });

      const responseTaskCandidate = response.data?.task
        || response.data?.newTask
        || response.data?.createdTask
        || response.data?.data?.task
        || response.data?.data?.newTask
        || response.data?.data;
      const responseTask = responseTaskCandidate
        && typeof responseTaskCandidate === 'object'
        && !Array.isArray(responseTaskCandidate)
        && (responseTaskCandidate._id || responseTaskCandidate.id)
        ? responseTaskCandidate
        : { _id: `local-${Date.now()}` };
      {
        const createdTask = tagTasksWithSource([{
          ...responseTask,
          title: responseTask.title || newTask.title,
          description: responseTask.description || newTask.description,
          dueDateTime: responseTask.dueDateTime || dueDate.toISOString(),
          priority: responseTask.priority || newTask.priority,
          status: normalizeStatus(responseTask.status || responseTask.overallStatus || 'pending'),
          overallStatus: normalizeStatus(responseTask.overallStatus || responseTask.status || 'pending'),
          createdAt: responseTask.createdAt || new Date().toISOString()
        }], 'self')[0];
        const createdId = String(createdTask._id || createdTask.id || '');
        const insertCreatedTask = grouped => {
          const existing = Object.values(grouped || {}).flat();
          const withoutDuplicate = createdId
            ? existing.filter(task => String(task._id || task.id || '') !== createdId)
            : existing;
          return groupTasksByDate([createdTask, ...withoutDuplicate]);
        };

        setMyTasksGrouped(prev => {
          const next = insertCreatedTask(prev);
          calculateStatsFromTasks(next);
          return next;
        });
        setAllTasksGrouped(prev => {
          const next = insertCreatedTask(prev);
          return next;
        });
        setAllTasksStatsGrouped(prev => insertCreatedTask(prev));
        setTaskViewsLoaded(prev => ({ ...prev, self: true, all: true }));
      // Do not allow a previously cached page to replace this just-created
      // task during a focus refresh or the next list fetch.
      allTasksPageCacheRef.current.clear();
      allTasksPrefetchKeyRef.current = '';
      if (allTasksAbortRef.current) allTasksAbortRef.current.abort();
      if (allTasksPrefetchAbortRef.current) allTasksPrefetchAbortRef.current.abort();
      void fetchAllTaskCounts(taskViewMode);
      }

      setOpenDialog(false);
      showSnackbar('Task created successfully', 'success');
      
      setNewTask({
        title: '', 
        description: '', 
        dueDateTime: '',
        priority: 'medium', 
        priorityDays: '1', 
        files: null, 
        voiceNote: null,
        checkpoints: [],
        repeatPattern: 'none',
        repeatDays: [],
        recurrenceEndDate: '',
        reminderSettings: createDefaultReminderSettings(),
      });

    } catch (err) {
      console.error('❌ Error creating task:', err);
      showSnackbar(err?.response?.data?.error || 'Task creation failed', 'error');
    } finally {
      setIsCreatingTask(false);
    }
  };

  const handleStopRecurringTask = async (task) => {
    const taskId = task?._sourceTaskId || task?.recurrenceSourceId || task?._id || task?.id;
    if (!taskId) {
      showSnackbar('Task details are missing. Please refresh and try again.', 'error');
      return;
    }

    try {
      const isSelf = (task.__taskSource || task.taskSource) === 'self' || task.taskFor === 'self';
      const endpoint = isSelf ? `/tasks/self/${taskId}/stop-recurring` : `/task/${taskId}/stop-recurring`;
      const response = await axios.patch(endpoint);
      const stoppedTask = response.data?.task || {};
      const timestamp = stoppedTask.updatedAt || new Date().toISOString();
      const updateTask = current => ({
        ...current,
        ...stoppedTask,
        isRecurring: false,
        repeatPattern: 'none',
        recurringPattern: 'none',
        repeatDays: [],
        nextRecurringDate: null,
        recurrenceEndDate: null,
        recurrenceStoppedAt: stoppedTask.recurrenceStoppedAt || timestamp,
      });

      setMyTasksGrouped(prev => patchGroupedTasksById(prev, taskId, updateTask));
      setAllTasksGrouped(prev => patchGroupedTasksById(prev, taskId, updateTask));
      setAllTasksStatsGrouped(prev => patchGroupedTasksById(prev, taskId, updateTask));
      setSelectedTaskDetails(prev => prev && String(prev._id || prev.id) === String(taskId) ? updateTask(prev) : prev);
      showSnackbar('Repeat task stopped successfully', 'success');
      window.setTimeout(() => void refreshCurrentTaskView(isSelf ? 'self' : 'assigned'), 1000);
    } catch (error) {
      showSnackbar(error?.response?.data?.error || error?.response?.data?.message || 'Failed to stop repeat task', 'error');
    }
  };

  
  const handleLogout = () => {
    taskManagementMemoryCache = null;
    endTabSession();
    navigate('/', { replace: true });
  };

  
  useEffect(() => {
    const loadData = async () => {
      void 0;
      
      try {
        const userStr = accountStorage.getItem('user');
        if (userStr) {
          const user = JSON.parse(userStr);
          const userIdFromStorage = user.id || user._id;
          const userRoleFromStorage = user.role || user.jobRole;
          const userNameFromStorage = user.name;
          
          if (userIdFromStorage && userRoleFromStorage && userNameFromStorage) {
            void 0;
            
            setUserRole(userRoleFromStorage);
            setUserId(userIdFromStorage);
            setUserName(userNameFromStorage);
            setAuthError(false);
            
            void 0;
          } else {
            console.error('❌ Invalid user data in accountStorage');
            setAuthError(true);
          }
        } else {
          console.error('❌ No user data in accountStorage');
          setAuthError(true);
        }
      } catch (error) {
        console.error('❌ Error loading data:', error);
        setAuthError(true);
      } finally {
        void 0;
      }
    };
    
    loadData();
  }, []);

  useEffect(() => {
    let cancelled = false;

    if (!openDialog) return undefined;

    const resolveShiftEndTime = async () => {
      try {
        const response = await axios.get('/dashboard/employee-summary');
        const summaryShiftWindow = extractShiftWindow(response.data?.data?.currentUser);
        if (!cancelled) {
          setUserShiftWindow(summaryShiftWindow);
        }
      } catch (error) {
        console.warn('Could not resolve shift window for personal task recurrence:', error);
      }
    };

    resolveShiftEndTime();

    return () => {
      cancelled = true;
    };
  }, [openDialog, storedTaskUser]);

  useEffect(() => {
    if (!userId || authError) return;
    allTasksPageCacheRef.current.clear();
    allTasksPrefetchKeyRef.current = '';
    if (allTasksPrefetchAbortRef.current) {
      allTasksPrefetchAbortRef.current.abort();
      allTasksPrefetchAbortRef.current = null;
    }
    setAllTasksPagination(prev => ({ ...prev, page: 1 }));
    fetchAllTasks(1);
  }, [
    taskViewMode,
    statusFilter,
    debouncedSearchTerm,
    timeFilter,
    selectedDate,
    dateRange.start,
    dateRange.end,
    dateFilterType,
    showOverdueOnly,
    userId,
    authError,
    fetchAllTasks
  ]);

  useEffect(() => {
    if (!userId || authError) return;
    fetchAllTaskCounts(taskViewMode);
  }, [
    taskViewMode,
    statusFilter,
    debouncedSearchTerm,
    timeFilter,
    selectedDate,
    dateRange.start,
    dateRange.end,
    dateFilterType,
    showOverdueOnly,
    userId,
    authError,
    fetchAllTaskCounts
  ]);

  useEffect(() => {
    if (taskViewMode === 'client' && clients.length === 0 && !loadingClients && !clientsLoadAttemptedRef.current) {
      fetchClients();
    }
  }, [clients.length, fetchClients, loadingClients, taskViewMode]);

  
  useEffect(() => {
    return () => {
      if (snackbarTimerRef.current) {
        clearTimeout(snackbarTimerRef.current);
      }
      if (allTasksRefreshTimerRef.current) {
        clearTimeout(allTasksRefreshTimerRef.current);
      }
      if (allTasksAbortRef.current) {
        allTasksAbortRef.current.abort();
      }
      if (allTaskCountsAbortRef.current) {
        allTaskCountsAbortRef.current.abort();
      }
      if (allTasksPrefetchAbortRef.current) {
        allTasksPrefetchAbortRef.current.abort();
      }
      
      remarkImages.forEach(image => {
        if (image.preview) {
          URL.revokeObjectURL(image.preview);
        }
      });
    };
  }, [remarkImages]);

  useEffect(() => {
    if (authError || !userId) return undefined;
    const today = getLocalDateStart();
    let rangeStart;
    if (trendPeriod === 'monthly') {
      rangeStart = new Date(today);
      rangeStart.setDate(rangeStart.getDate() - 29);
    } else if (trendPeriod === 'six-months' || trendPeriod === 'one-year') {
      rangeStart = new Date(today.getFullYear(), today.getMonth() - (trendPeriod === 'six-months' ? 5 : 11), 1);
    } else {
      rangeStart = new Date(today);
      rangeStart.setDate(rangeStart.getDate() - 6);
    }
    const dateKey = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    const params = new URLSearchParams({
      all: 'true',
      view: taskViewMode,
      taskType: taskViewMode,
      dateField: 'reportDate',
      fromDate: dateKey(rangeStart),
      toDate: dateKey(today),
    });
    const controller = new AbortController();
    setTrendTasksGrouped(null);
    axios.get(`/tasks/all?${params}`, { signal: controller.signal, noCache: true, _skipErrorNotify: true })
      .then(response => {
        const tasks = Array.isArray(response.data?.tasks) ? response.data.tasks : extractTasksFromResponse(response.data);
        const tagged = tasks.map(task => ({
          ...task,
          __taskSource: task.__taskSource || task.taskSource || (task.clientId ? 'client' : 'assigned')
        }));
        setTrendTasksGrouped(filterGroupedTasksByFeatureAccess({ all: tagged }, taskFeatureAccess));
      })
      .catch(() => {});
    return () => controller.abort();
    // allTaskStats changes after every reload and status change, so the graph follows them.
  }, [authError, userId, trendPeriod, taskViewMode, allTaskStats, taskFeatureAccess, extractTasksFromResponse]);

  if (authError && !accountStorage.getItem('token')) {
    return (
      <div className="user-create-task-error-container">
        <div className="user-create-task-error-card">
          <FiAlertCircle size={isMobile ? 36 : 48} color="#f44336" />
          <div style={{ marginTop: '16px', color: '#f44336', fontWeight: 600, fontSize: isMobile ? '18px' : '20px' }}>
            Authentication Required
          </div>
          <div style={{ marginTop: '8px', color: '#666', marginBottom: '24px', fontSize: isMobile ? '14px' : '16px' }}>
            Please log in to access tasks.
          </div>
          <button
            className="user-create-task-button user-create-task-button-contained"
            onClick={handleLogout}
            style={{ width: '100%', padding: isMobile ? '10px' : '12px' }}
          >
            <FiUser />
            {isMobile ? 'Login' : 'Go to Login'}
          </button>
        </div>
      </div>
    );
  }

  const activeStats = allTaskStats || filteredTaskStats;
  const statusChartItems = [
    { label: 'Completed', value: activeStats.completed?.count || 0, color: '#22a95c' },
    { label: 'In Progress', value: activeStats.inProgress?.count || 0, color: '#3478e5' },
    { label: 'Pending', value: activeStats.pending?.count || 0, color: '#f3a51f' },
    { label: 'On Hold', value: activeStats.onHold?.count || 0, color: '#7553cf' },
    { label: 'Overdue', value: activeStats.overdue?.count || 0, color: '#e34850' }
  ];
  const trendToday = getLocalDateStart();
  const createTrendBucket = (key, timestamp, label, dateLabel) => ({
    key, timestamp, label, dateLabel, total: 0, completed: 0, inProgress: 0, pending: 0, overdue: 0
  });
  let getTrendBucketKey;
  let trendBuckets;

  if (trendPeriod === 'monthly') {
    const rangeStart = new Date(trendToday);
    rangeStart.setDate(rangeStart.getDate() - 29);
    trendBuckets = Array.from({ length: 6 }, (_, index) => {
      const bucketStart = new Date(rangeStart);
      bucketStart.setDate(bucketStart.getDate() + index * 5);
      const bucketEnd = new Date(bucketStart);
      bucketEnd.setDate(bucketEnd.getDate() + 4);
      const shortDate = date => date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
      return createTrendBucket(
        `period-${index}`,
        bucketStart.getTime(),
        shortDate(bucketStart),
        `${shortDate(bucketStart)} - ${shortDate(bucketEnd)}`
      );
    });
    getTrendBucketKey = date => {
      const normalizedDate = getLocalDateStart(date);
      if (!normalizedDate) return null;
      const dayOffset = Math.floor((normalizedDate.getTime() - rangeStart.getTime()) / 86400000);
      return dayOffset >= 0 && dayOffset < 30 ? `period-${Math.floor(dayOffset / 5)}` : null;
    };
  } else if (trendPeriod === 'six-months' || trendPeriod === 'one-year') {
    const monthCount = trendPeriod === 'six-months' ? 6 : 12;
    const rangeStart = new Date(trendToday.getFullYear(), trendToday.getMonth() - monthCount + 1, 1);
    trendBuckets = Array.from({ length: monthCount }, (_, index) => {
      const date = new Date(rangeStart.getFullYear(), rangeStart.getMonth() + index, 1);
      const key = `${date.getFullYear()}-${date.getMonth()}`;
      return createTrendBucket(key, date.getTime(), date.toLocaleDateString('en-IN', { month: 'short' }), date.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }));
    });
    getTrendBucketKey = date => `${date.getFullYear()}-${date.getMonth()}`;
  } else {
    const weekStart = new Date(trendToday);
    weekStart.setDate(weekStart.getDate() - 6);
    trendBuckets = Array.from({ length: 7 }, (_, index) => {
      const date = new Date(weekStart);
      date.setDate(date.getDate() + index);
      const key = `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
      return createTrendBucket(key, date.getTime(), date.toLocaleDateString('en-IN', { weekday: 'short' }), date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }));
    });
    getTrendBucketKey = date => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
  }

  const trendGraphBuckets = Object.fromEntries(trendBuckets.map(bucket => [bucket.key, bucket]));
  Object.values(trendTasksGrouped || getStatsTasksGrouped()).flat().forEach(task => {
    // Same day the task list groups it under.
    const rawDate = task.reportDate || getSourceAwareDateForTask(task);
    const taskDate = rawDate ? new Date(rawDate) : null;
    if (!taskDate || Number.isNaN(taskDate.getTime())) return;
    const bucket = trendGraphBuckets[getTrendBucketKey(taskDate)];
    if (!bucket) return;

    bucket.total += 1;
    const status = getStatusForTask(task);
    if (status === 'completed') bucket.completed += 1;
    if (status === 'in-progress') bucket.inProgress += 1;
    if (['pending', 'onhold', 'on-hold'].includes(status)) bucket.pending += 1;
    if (status === 'overdue') bucket.overdue += 1;
  });
  const trendGraphData = trendBuckets.map(bucket => ({
    ...bucket,
    completedPercent: bucket.total ? Math.round((bucket.completed / bucket.total) * 100) : 0,
    inProgressPercent: bucket.total ? Math.round((bucket.inProgress / bucket.total) * 100) : 0,
    pendingPercent: bucket.total ? Math.round((bucket.pending / bucket.total) * 100) : 0,
    overduePercent: bucket.total ? Math.round((bucket.overdue / bucket.total) * 100) : 0
  }));
  const trendTotalTasks = trendGraphData.reduce((total, day) => total + day.total, 0);
  const trendSeries = [
    { key: 'completedPercent', label: 'Completed', color: '#2db36c' },
    { key: 'inProgressPercent', label: 'In Progress', color: '#3478e5' },
    { key: 'pendingPercent', label: 'Pending', color: '#f3a51f' },
    { key: 'overduePercent', label: 'Overdue', color: '#ef4d5a' }
  ];
  const trendGraphMax = 100;
  const trendGraphWidth = 600;
  const trendGraphHeight = 170;
  const trendGraphPadding = { top: 14, right: 14, bottom: 34, left: 34 };
  const trendGraphPlotWidth = trendGraphWidth - trendGraphPadding.left - trendGraphPadding.right;
  const trendGraphPlotHeight = trendGraphHeight - trendGraphPadding.top - trendGraphPadding.bottom;
  const trendGraphIntervals = Math.max(1, trendGraphData.length - 1);
  const overviewItems = [
    { label: 'Completed', value: activeStats.completed?.count || 0, color: '#22a95c' },
    { label: 'In Progress', value: activeStats.inProgress?.count || 0, color: '#3478e5' },
    { label: 'Pending', value: activeStats.pending?.count || 0, color: '#f3a51f' },
    { label: 'Overdue', value: activeStats.overdue?.count || 0, color: '#e34850' },
    { label: 'On Hold', value: activeStats.onHold?.count || 0, color: '#7553cf' },
    ...[
      { label: 'Approved', value: activeStats.approved?.count || 0, color: '#0d9488' },
      { label: 'Rejected', value: activeStats.rejected?.count || 0, color: '#be123c' },
      { label: 'Reopened', value: activeStats.reopen?.count || 0, color: '#0284c7' },
      { label: 'Cancelled', value: activeStats.cancelled?.count || 0, color: '#64748b' }
    ].filter(item => item.value > 0)
  ];
  const overviewAccounted = overviewItems.reduce((total, item) => total + item.value, 0);
  const overviewOther = Math.max(0, (activeStats.total || 0) - overviewAccounted);
  if (overviewOther > 0) {
    overviewItems.push({ label: 'Other', value: overviewOther, color: '#94a3b8' });
  }
  let overviewEnd = 0;
  const overviewGradient = overviewItems.map(item => {
    const start = overviewEnd;
    overviewEnd += activeStats.total ? (item.value / activeStats.total) * 100 : 0;
    return `${item.color} ${start}% ${overviewEnd}%`;
  }).join(', ');
  const summaryCards = [
    { label: 'Total Tasks', value: activeStats.total || 0, icon: FiList, tone: 'total' },
    { label: 'Pending', value: activeStats.pending?.count || 0, icon: FiClock, tone: 'pending' },
    { label: 'In Progress', value: activeStats.inProgress?.count || 0, icon: FiTrendingUp, tone: 'progress' },
    { label: 'Completed', value: activeStats.completed?.count || 0, icon: FiCheckCircle, tone: 'completed' },
    { label: 'Overdue', value: activeStats.overdue?.count || 0, icon: FiXCircle, tone: 'overdue' },
    { label: 'On Hold', value: activeStats.onHold?.count || 0, icon: FiPause, tone: 'progress' },
    ...[
      { label: 'Approved', value: activeStats.approved?.count || 0, icon: FiCheckCircle, tone: 'completed' },
      { label: 'Rejected', value: activeStats.rejected?.count || 0, icon: FiXCircle, tone: 'overdue' },
      { label: 'Reopened', value: activeStats.reopen?.count || 0, icon: FiClock, tone: 'progress' },
      { label: 'Cancelled', value: activeStats.cancelled?.count || 0, icon: FiXCircle, tone: 'pending' }
    ].filter(card => card.value > 0)
  ];

  
  return (
    <div className="user-create-task-container" ref={pageContainerRef}>
      {snackbar.open && (
        <div className="user-create-task-snackbar-top">
          <div className={`user-create-task-snackbar-content user-create-task-snackbar-${snackbar.severity}`}>
            <div className="user-create-task-snackbar-message">
              {snackbar.message}
            </div>
            <button
              className="user-create-task-snackbar-close"
              onClick={() => setSnackbar({ ...snackbar, open: false })}
            >
              <FiX size={isMobile ? 16 : 18} />
            </button>
          </div>
        </div>
      )}

      
      <div className="user-create-task-header">
        <div className={`user-create-task-header-row ${isMobile ? 'user-create-task-flex-column' : ''}`}>
          
          
          <div className="user-create-task-header-left" style={isMobile ? { marginBottom: '16px' } : {}}>
            <div className="user-create-task-title" style={{ fontSize: isMobile ? '24px' : isTablet ? '28px' : '32px' }}>
              Task Management
            </div>

            <div className="user-create-task-subtitle" style={{ fontSize: isMobile ? '14px' : '16px' }}>
              Manage your personal, client, assigned, and project tasks
            </div>

          </div>

          
          {taskViewMode === 'self' && (
            <div className={`user-create-task-header-actions ${isMobile ? 'user-create-task-flex-row user-create-task-justify-between' : ''}`}>
              <button
                className="user-create-task-button user-create-task-button-contained"
                onClick={() => setOpenDialog(true)}
                style={{ padding: isMobile ? '10px 14px' : '12px 20px' }}
              >
                <FiPlus size={isMobile ? 16 : 18} />
                {isMobile ? 'Create Task' : 'Create Task'}
              </button>
            </div>
          )}

          {taskViewMode === 'client' && taskFeatureAccess.client && (
            <div className={`user-create-task-header-actions ${isMobile ? 'user-create-task-flex-row user-create-task-justify-between' : ''}`}>
              <button
                className="user-create-task-button user-create-task-button-contained"
                onClick={handleOpenClientTaskDialog}
                style={{ padding: isMobile ? '10px 14px' : '12px 20px' }}
              >
                <FiPlus size={isMobile ? 16 : 18} />
                {isMobile ? 'Client Task' : 'Create Client Task'}
              </button>
            </div>
          )}

          {taskViewMode === 'project' && taskFeatureAccess.project && (
            <div className={`user-create-task-header-actions ${isMobile ? 'user-create-task-flex-row user-create-task-justify-between' : ''}`}>
              <button
                className="user-create-task-button user-create-task-button-contained"
                onClick={handleOpenProjectTaskDialog}
                style={{ padding: isMobile ? '10px 14px' : '12px 20px' }}
                disabled={loadingProjects}
              >
                <FiPlus size={isMobile ? 16 : 18} />
                {loadingProjects ? '' : (isMobile ? 'Project Task' : 'Create Project Task')}
              </button>
            </div>
          )}
        </div>
        <div className="task-reference-summary">
          {summaryCards.map(card => (
            <article className={`task-reference-summary-card ${card.tone}`} key={card.label}>
              <span>{React.createElement(card.icon)}</span>
              <div><small>{card.label}</small><strong>{card.value}</strong></div>
              <p>{card.label === 'Total Tasks' ? 'Current filtered view' : `${activeStats.total ? Math.round((card.value / activeStats.total) * 100) : 0}% of filtered tasks`}</p>
            </article>
          ))}
        </div>
      </div>

      
      <div className="user-create-task-paper" style={{ marginBottom: '16px' }}>
        <div className="user-create-task-paper-content">
          <div className="user-create-task-view-toggle">
            <button
              className={`user-create-task-view-toggle-btn ${taskViewMode === 'all' ? 'active' : ''}`}
              onClick={() => handleViewModeChange('all')}
            >
              <FiGlobe size={16} />
              All Tasks
              {taskViewMode === 'all' && allTasksPagination.total > 0 && (
                <span className="view-toggle-count">{allTasksPagination.total}</span>
              )}
            </button>
            <button
              className={`user-create-task-view-toggle-btn ${taskViewMode === 'self' ? 'active' : ''}`}
              onClick={() => handleViewModeChange('self')}
            >
              <FiUser size={16} />
              My Personal Tasks
              {taskViewMode === 'self' && allTasksPagination.total > 0 && (
                <span className="view-toggle-count">{allTasksPagination.total}</span>
              )}
            </button>
            <button
              className={`user-create-task-view-toggle-btn ${taskViewMode === 'assigned' ? 'active' : ''}`}
              onClick={() => handleViewModeChange('assigned')}
            >
              <FiUsers size={16} />
              Assigned to Me
              {taskViewMode === 'assigned' && allTasksPagination.total > 0 && (
                <span className="view-toggle-count">{allTasksPagination.total}</span>
              )}
            </button>
            {taskFeatureAccess.client && (
              <button
                className={`user-create-task-view-toggle-btn ${taskViewMode === 'client' ? 'active' : ''}`}
                onClick={() => handleViewModeChange('client')}
              >
                <FiUsers size={16} />
                Client Tasks
                {taskViewMode === 'client' && allTasksPagination.total > 0 && (
                  <span className="view-toggle-count">{allTasksPagination.total}</span>
                )}
              </button>
            )}
            {taskFeatureAccess.project && (
              <button
                className={`user-create-task-view-toggle-btn ${taskViewMode === 'project' ? 'active' : ''}`}
                onClick={() => handleViewModeChange('project')}
              >
                <FiTarget size={16} />
                Project Tasks
                {taskViewMode === 'project' && allTasksPagination.total > 0 && (
                  <span className="view-toggle-count">{allTasksPagination.total}</span>
                )}
              </button>
            )}
          </div>
        </div>
      </div>

      
      <div className="user-create-task-paper task-statistics-panel">
        <div className="user-create-task-paper-content">
          <div className="task-statistics-panel-title">
            {taskViewMode === 'all' ? 'All Task Statistics' : taskViewMode === 'self' ? 'Personal Task Statistics' : taskViewMode === 'client' ? 'Client Task Statistics' : taskViewMode === 'project' ? 'Project Task Statistics' : 'Assigned Task Statistics'}
          </div>
          
          <div className="user-create-task-time-filter">
            <div className="user-create-task-time-filter-header">
              <div>
                <div className="user-create-task-time-filter-title">Filter by Time Period</div>
                <div className="user-create-task-time-filter-subtitle">Select a timeframe to view task statistics</div>
              </div>
              <div className="user-create-task-time-filter-actions">
                <button
                  className="user-create-task-button user-create-task-button-outlined user-create-task-export-pdf-button"
                  onClick={exportFilteredTasksPdf}
                  disabled={exportTaskCount === 0}
                  title={exportTaskCount === 0 ? 'No filtered tasks to export' : `Export ${exportTaskCount} filtered tasks`}
                >
                  <FiDownload size={14} />
                  Export Pdf
                </button>
                {(timeFilter !== initialTaskPeriod || selectedDate || dateRange.start || dateRange.end) && (
                  <button
                    className="user-create-task-button user-create-task-button-text"
                    onClick={() => handleTimeFilterChange(initialTaskPeriod)}
                  >
                    <FiRotateCcw size={14} />
                    {!isMobile && "Reset"}
                  </button>
                )}
              </div>
            </div>

            <div className="user-create-task-time-filter-buttons">
              {[
                { value: "all", label: "All Time", icon: FiGlobe },
                { value: "today", label: "Today", icon: FiSun },
                { value: "yesterday", label: "Yesterday", icon: FiCalendar },
                { value: "this-week", label: "This Week", icon: FiClock },
                { value: "last-week", label: "Last Week", icon: FiCalendar },
                { value: "this-month", label: "This Month", icon: FiCalendar },
                { value: "last-month", label: "Last Month", icon: FiCalendar },
              ].map((period) => {
                const isActive = timeFilter === period.value;
                
                return (
                  <button
                    key={period.value}
                    className={`user-create-task-time-filter-button ${isActive ? 'active' : ''}`}
                    onClick={() => handleTimeFilterChange(period.value)}
                  >
                    {React.createElement(period.icon, { size: isMobile ? 12 : 14 })}
                    {isMobile ? period.label.split(' ')[0] : period.label}
                  </button>
                );
              })}
            </div>

            <div className="user-create-task-date-range-filter">
              <div className="user-create-task-date-range-field">
                <label>Start Date</label>
                <input
                  type="date"
                  className="user-create-task-input"
                  value={dateRange.start || ''}
                  onChange={(event) => {
                    setSelectedDate(null);
                    setTimeFilter('all');
                    setDateRange(prev => ({ ...prev, start: event.target.value }));
                  }}
                  max={dateRange.end || undefined}
                />
              </div>
              <div className="user-create-task-date-range-field">
                <label>End Date</label>
                <input
                  type="date"
                  className="user-create-task-input"
                  value={dateRange.end || ''}
                  onChange={(event) => {
                    setSelectedDate(null);
                    setTimeFilter('all');
                    setDateRange(prev => ({ ...prev, end: event.target.value }));
                  }}
                  min={dateRange.start || undefined}
                />
              </div>
              {(selectedDate || dateRange.start || dateRange.end) && (
                <button
                  type="button"
                  className="user-create-task-button user-create-task-button-text user-create-task-date-clear"
                  onClick={clearDateFilter}
                >
                  <FiX size={14} />
                  Clear Date
                </button>
              )}
            </div>
          </div>

          <div className="user-create-task-grid-container">
            {(() => {
              const statsToShow = activeStats;
              const fallbackStats = filteredTaskStats || emptyExternalStats();
              const getStat = (key, fallback = { count: 0, percentage: 0 }) => statsToShow?.[key] || fallbackStats?.[key] || fallback;
              const completed = getStat('completed');
              const highPriority = getStat('highPriority', { count: 0, completed: 0, percentage: 0 });
              const mediumPriority = getStat('mediumPriority', { count: 0, completed: 0, percentage: 0 });
              const lowPriority = getStat('lowPriority', { count: 0, completed: 0, percentage: 0 });
              const highPriorityCompleted = Number.isFinite(Number(highPriority.completed)) ? highPriority.completed : fallbackStats?.highPriority?.completed || 0;
              const highPriorityTotal = Number.isFinite(Number(highPriority.count)) ? highPriority.count : fallbackStats?.highPriority?.count || 0;
              const highPriorityPercentage = Number.isFinite(Number(highPriority.percentage)) ? highPriority.percentage : fallbackStats?.highPriority?.percentage || 0;
              const mediumPriorityCompleted = Number.isFinite(Number(mediumPriority.completed)) ? mediumPriority.completed : fallbackStats?.mediumPriority?.completed || 0;
              const mediumPriorityTotal = Number.isFinite(Number(mediumPriority.count)) ? mediumPriority.count : fallbackStats?.mediumPriority?.count || 0;
              const mediumPriorityPercentage = Number.isFinite(Number(mediumPriority.percentage)) ? mediumPriority.percentage : fallbackStats?.mediumPriority?.percentage || 0;
              const lowPriorityCompleted = Number.isFinite(Number(lowPriority.completed)) ? lowPriority.completed : fallbackStats?.lowPriority?.completed || 0;
              const lowPriorityTotal = Number.isFinite(Number(lowPriority.count)) ? lowPriority.count : fallbackStats?.lowPriority?.count || 0;
              const lowPriorityPercentage = Number.isFinite(Number(lowPriority.percentage)) ? lowPriority.percentage : fallbackStats?.lowPriority?.percentage || 0;
              const inProgress = getStat('inProgress');
              const pending = getStat('pending');
              const onHold = getStat('onHold');
              const totalDescription = taskViewMode === 'self'
                ? `All tasks (${timeFilter})`
                : `${taskViewMode === 'all' ? 'All tasks' : taskViewMode === 'client' ? 'All client tasks' : taskViewMode === 'project' ? 'All project tasks' : 'All assigned tasks'} (${timeFilter})`;
              const statsData = [
                { title: 'Total Tasks', value: statsToShow?.total || 0, icon: FiList, color: 'primary', description: totalDescription, clickable: true, status: 'all' },
                { title: 'Completed', value: completed.count, percentage: completed.percentage, icon: FiCheckCircle, color: 'success', description: `${completed.percentage}% of total`, status: 'completed', clickable: true },
                { title: 'High Priority', value: `${highPriorityCompleted}/${highPriorityTotal}`, percentage: highPriorityPercentage, icon: FiAlertTriangle, color: 'error', description: `${highPriorityPercentage}% of high`, status: 'high-priority', clickable: true },
                { title: 'Medium Priority', value: `${mediumPriorityCompleted}/${mediumPriorityTotal}`, percentage: mediumPriorityPercentage, icon: FiFlag, color: 'warning', description: `${mediumPriorityPercentage}% of medium`, status: 'medium-priority', clickable: true },
                { title: 'Low Priority', value: `${lowPriorityCompleted}/${lowPriorityTotal}`, percentage: lowPriorityPercentage, icon: FiArrowDownCircle, color: 'info', description: `${lowPriorityPercentage}% of low`, status: 'low-priority', clickable: true },
                { title: 'In Progress', value: inProgress.count, percentage: inProgress.percentage, icon: FiTrendingUp, color: 'info', description: `${inProgress.percentage}% of total`, status: 'in-progress', clickable: true },
                { title: 'Pending', value: pending.count, percentage: pending.percentage, icon: FiClock, color: 'warning', description: `${pending.percentage}% of total`, status: 'pending', clickable: true },
                { title: 'On Hold', value: onHold.count, percentage: onHold.percentage, icon: FiPause, color: 'secondary', description: `${onHold.percentage}% of total`, status: 'onhold', clickable: true },
                ...[
                  { key: 'overdue', title: 'Overdue', icon: FiAlertTriangle, color: 'error' },
                  { key: 'approved', title: 'Approved', icon: FiCheckCircle, color: 'success' },
                  { key: 'rejected', title: 'Rejected', icon: FiXCircle, color: 'error' },
                  { key: 'reopen', title: 'Reopened', icon: FiClock, color: 'info' },
                  { key: 'cancelled', title: 'Cancelled', icon: FiXCircle, color: 'secondary' }
                ].map(({ key, title, icon, color }) => {
                  const stat = getStat(key);
                  return { title, value: stat.count, percentage: stat.percentage, icon, color, description: `${stat.percentage}% of total`, status: key, clickable: true };
                }).filter(stat => stat.value > 0)
              ];

              return statsData.map((stat, index) => {
                  const isActive = stat.status === 'all' ? !statusFilter || statusFilter === 'all' : stat.status === statusFilter;
                  
                  return (
                    <StatCard
                      key={index}
                      color={stat.color}
                      clickable={stat.clickable}
                      active={isActive}
                      onClick={() => stat.clickable && handleStatsCardClick(stat.status)}
                    >
                      <div className="user-create-task-stat-card-content">
                        <div className="user-create-task-stat-card-header">
                          <div>
                            <div className="user-create-task-stat-card-value"><AnimatedStatValue value={stat.value} /></div>
                            <div className="user-create-task-stat-card-title">{stat.title}</div>
                          </div>
                          <div 
                            className="user-create-task-stat-card-icon"
                            style={{
                              backgroundColor: `${getColorValue(stat.color)}15`,
                              color: getColorValue(stat.color)
                            }}
                          >
                            {React.createElement(stat.icon, { size: isMobile ? 16 : 18 })}
                          </div>
                        </div>

                        <div className="user-create-task-stat-card-description">{stat.description}</div>
                      </div>
                    </StatCard>
                  );
                });
            })()}
          </div>

          {(statusFilter || timeFilter !== 'all' || selectedDate || dateRange.start || dateRange.end || showOverdueOnly) && (
            <div className="user-create-task-alert info" style={{ marginTop: '16px', padding: isMobile ? '12px' : '16px' }}>
              <div style={{ fontSize: isMobile ? '13px' : '14px' }}>
                Active Filters:
                {statusFilter && (
                  <div className="user-create-task-status-chip" style={{ display: 'inline-flex', margin: '0 4px', padding: '2px 8px' }}>
                    {{
                      completed: 'Completed',
                      'high-priority': 'High Priority',
                      'medium-priority': 'Medium Priority',
                      'low-priority': 'Low Priority',
                      'in-progress': 'In Progress',
                      pending: 'Pending',
                      onhold: 'On Hold',
                      overdue: 'Overdue'
                    }[statusFilter] || statusFilter.replace('-', ' ')}
                    <button
                      onClick={() => setStatusFilter('')}
                      style={{ marginLeft: '4px', background: 'none', border: 'none', cursor: 'pointer' }}
                    >
                      ×
                    </button>
                  </div>
                )}
                {timeFilter !== 'all' && (
                  <div className="user-create-task-priority-chip" style={{ display: 'inline-flex', margin: '0 4px', padding: '2px 8px' }}>
                    Time: {timeFilter}
                    <button
                      onClick={() => setTimeFilter('all')}
                      style={{ marginLeft: '4px', background: 'none', border: 'none', cursor: 'pointer' }}
                    >
                      ×
                    </button>
                  </div>
                )}
                {getDateFilterSummary() && (
                  <div className="user-create-task-priority-chip" style={{ display: 'inline-flex', margin: '0 4px', padding: '2px 8px' }}>
                    {getDateFilterSummary()}
                    <button
                      onClick={clearDateFilter}
                      style={{ marginLeft: '4px', background: 'none', border: 'none', cursor: 'pointer' }}
                    >
                      ×
                    </button>
                  </div>
                )}
                {showOverdueOnly && (
                  <div className="user-create-task-priority-chip" style={{ 
                    display: 'inline-flex', 
                    margin: '0 4px', 
                    padding: '2px 8px',
                    backgroundColor: '#f44336',
                    color: 'white'
                  }}>
                    Overdue Only
                    <button
                      onClick={() => setShowOverdueOnly(false)}
                      style={{ marginLeft: '4px', background: 'none', border: 'none', cursor: 'pointer', color: 'white' }}
                    >
                      ×
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="task-reference-charts">
        <section className="task-reference-chart-card">
          <h2>Task Overview</h2>
          <div className="task-reference-overview">
            <div className="task-reference-donut">
              <div
                className="task-reference-donut-ring"
                style={{ background: activeStats.total ? `conic-gradient(${overviewGradient})` : '#edf0f5' }}
              />
              <span><strong>{activeStats.total || 0}</strong><small>Total Tasks</small></span>
            </div>
            <div className="task-reference-legend">
              {overviewItems.map(item => (
                <div key={item.label}>
                  <i style={{ background: item.color }} />
                  <span>{item.label}</span>
                  <strong>{item.value} ({activeStats.total ? Math.round((item.value / activeStats.total) * 100) : 0}%)</strong>
                </div>
              ))}
            </div>
          </div>
        </section>
        <section className="task-reference-chart-card">
          <div className="task-reference-chart-heading">
            <h2>Task Trends</h2>
            <select
              className="task-reference-trend-period"
              value={trendPeriod}
              onChange={(event) => {
                setTrendPeriod(event.target.value);
                setTrendHoverIndex(null);
              }}
              aria-label="Select task trend period"
            >
              <option value="weekly">1 Week</option>
              <option value="monthly">1 Month</option>
              <option value="six-months">6 Months</option>
              <option value="one-year">1 Year</option>
            </select>
          </div>
          {trendTotalTasks > 0 ? (
            <div className="task-reference-trends-chart">
              <div className="task-reference-line-legend">
                {trendSeries.map(series => (
                  <span key={series.key}><i style={{ background: series.color }} />{series.label}</span>
                ))}
              </div>
              <div className="task-reference-line-chart" role="img" aria-label={`Task performance for ${trendPeriod}`}>
                {trendHoverIndex !== null && (
                  <div
                    className="task-trend-tooltip"
                    style={{ left: `${Math.min(90, Math.max(10, ((trendGraphPadding.left + (trendHoverIndex * trendGraphPlotWidth) / trendGraphIntervals) / trendGraphWidth) * 100))}%` }}
                  >
                    <strong>{trendGraphData[trendHoverIndex].label}, {trendGraphData[trendHoverIndex].dateLabel}</strong>
                    {trendSeries.map(series => (
                      <span key={series.key}>
                        <i style={{ background: series.color }} />
                        {series.label}
                        <b>{trendGraphData[trendHoverIndex][series.key]}%</b>
                      </span>
                    ))}
                  </div>
                )}
                <svg
                  viewBox={`0 0 ${trendGraphWidth} ${trendGraphHeight}`}
                  preserveAspectRatio="none"
                  onMouseLeave={() => setTrendHoverIndex(null)}
                >
                  {[0, 1, 2, 3, 4, 5].map(gridIndex => {
                    const y = trendGraphPadding.top + (gridIndex * trendGraphPlotHeight) / 5;
                    const value = 100 - gridIndex * 20;
                    return (
                      <g key={gridIndex}>
                        <line x1={trendGraphPadding.left} y1={y} x2={trendGraphWidth - trendGraphPadding.right} y2={y} className="task-trend-grid-line" />
                        <text x={trendGraphPadding.left - 9} y={y + 3} textAnchor="end" className="task-trend-y-label">{value}</text>
                      </g>
                    );
                  })}
                  {trendHoverIndex !== null && (
                    <line
                      x1={trendGraphPadding.left + (trendHoverIndex * trendGraphPlotWidth) / trendGraphIntervals}
                      y1={trendGraphPadding.top}
                      x2={trendGraphPadding.left + (trendHoverIndex * trendGraphPlotWidth) / trendGraphIntervals}
                      y2={trendGraphPadding.top + trendGraphPlotHeight}
                      className="task-trend-focus-line"
                    />
                  )}
                  {trendSeries.map(series => {
                    const points = trendGraphData.map((point, pointIndex) => {
                      const x = trendGraphPadding.left + (pointIndex * trendGraphPlotWidth) / trendGraphIntervals;
                      const y = trendGraphPadding.top + trendGraphPlotHeight - (point[series.key] / trendGraphMax) * trendGraphPlotHeight;
                      return { x, y, value: point[series.key] };
                    });
                    return (
                      <g key={series.key}>
                        <polyline
                          points={points.map(point => `${point.x},${point.y}`).join(' ')}
                          fill="none"
                          stroke={series.color}
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          vectorEffect="non-scaling-stroke"
                        />
                        {points.map((point, pointIndex) => (
                          <circle
                            key={pointIndex}
                            className="task-trend-point"
                            cx={point.x}
                            cy={point.y}
                            r={trendHoverIndex === pointIndex ? '3.6' : '2.5'}
                            fill="#fff"
                            stroke={series.color}
                            strokeWidth="2"
                            vectorEffect="non-scaling-stroke"
                          >
                            <title>{`${trendGraphData[pointIndex].dateLabel} • ${series.label}: ${point.value}%`}</title>
                          </circle>
                        ))}
                      </g>
                    );
                  })}
                  {trendGraphData.map((point, index) => {
                    const x = trendGraphPadding.left + (index * trendGraphPlotWidth) / trendGraphIntervals;
                    return (
                      <text key={point.timestamp} x={x} y={trendGraphHeight - 13} textAnchor="middle" className="task-trend-axis-label">
                        <tspan x={x}>{point.label}</tspan>
                      </text>
                    );
                  })}
                  {trendGraphData.map((point, index) => {
                    const x = trendGraphPadding.left + (index * trendGraphPlotWidth) / trendGraphIntervals;
                    const hitWidth = trendGraphPlotWidth / trendGraphIntervals;
                    return (
                      <rect
                        key={`hit-${point.timestamp}`}
                        x={x - hitWidth / 2}
                        y={trendGraphPadding.top}
                        width={hitWidth}
                        height={trendGraphPlotHeight}
                        fill="transparent"
                        onMouseEnter={() => setTrendHoverIndex(index)}
                      />
                    );
                  })}
                </svg>
              </div>
            </div>
          ) : (
            <div className="task-reference-trends-empty">
              <FiTrendingUp />
              <strong>No task activity for this period</strong>
              <span>Performance will appear here when tasks are available.</span>
            </div>
          )}
        </section>
      </div>

      
      {(statusFilter === 'overdue' || showOverdueOnly) && getOverdueCount > 0 && (
        <div className="user-create-task-paper" style={{ 
          marginTop: '16px',
          borderLeft: '4px solid #f44336'
        }}>
          <div style={{ 
            padding: isMobile ? '12px 16px' : '16px 24px', 
            borderBottom: '1px solid #ffcdd2',
            backgroundColor: '#fff5f5'
          }}>
            <div className="user-create-task-flex user-create-task-align-center user-create-task-gap-1.5">
              <FiAlertTriangle size={isMobile ? 18 : 20} color="#f44336" />
              <div style={{ fontSize: isMobile ? '18px' : '20px', fontWeight: 700, color: '#f44336' }}>
                ⚠️ Overdue Tasks ({getOverdueCount})
              </div>
            </div>
            <div style={{ fontSize: isMobile ? '13px' : '14px', color: '#d32f2f', marginTop: '4px' }}>
              {OVERDUE_STATUS_MESSAGE}
            </div>
          </div>

          <div className="user-create-task-paper-content">
            {Object.keys(filteredTasks).map(dateKey => {
              const tasksToCheck = filteredTasks;
              
              const overdueTasksForDate = tasksToCheck[dateKey]?.filter(task => {
                const status = getStatusForTask(task);
                return isOverdue(getDueDateForTask(task), status, task);
              }) || [];

              if (overdueTasksForDate.length === 0) return null;

              return (
                <div key={dateKey} style={{ marginTop: '16px' }}>
                  <div style={{ 
                    padding: isMobile ? '10px 12px' : '12px 16px',
                    backgroundColor: '#ffebee',
                    borderRadius: '4px',
                    fontSize: isMobile ? '13px' : '14px',
                    fontWeight: '600',
                    color: '#c62828'
                  }}>
                    <FiCalendar className="tm-date-icon" size={14} />{dateKey} - {overdueTasksForDate.length} overdue task(s)
                  </div>
                  <div className="user-create-task-flex user-create-task-flex-column user-create-task-gap-2" style={{ marginTop: '8px' }}>
                    {overdueTasksForDate.map(task => {
                      const taskSource = getTaskSource(task);
                      const status = getStatusForTask(task);
                      const dueDate = getDueDateForTask(task);
                      
                      return (
                        <div 
                          key={task._id} 
                          className="user-create-task-overdue-item"
                          style={{
                            borderLeft: '3px solid #f44336',
                            backgroundColor: '#fff5f5',
                            padding: isMobile ? '12px' : '16px',
                            borderRadius: '4px'
                          }}
                        >
                          <div className="user-create-task-flex user-create-task-justify-between user-create-task-align-start">
                            <div style={{ flex: 1 }}>
                              <div style={{ fontWeight: 600, fontSize: isMobile ? '14px' : '15px', color: '#333' }}>
                                {task.title || task.name}
                              </div>
                              <div style={{ fontSize: isMobile ? '12px' : '13px', color: '#666', marginTop: '4px' }}>
                                {(task.description || '').length > 80 
                                  ? (task.description || '').substring(0, 80) + '...' 
                                  : task.description || ''}
                              </div>
                              {taskSource === 'client' && getClientNameFromTask(task) !== 'N/A' && (
                                <div style={{ 
                                  fontSize: isMobile ? '11px' : '12px', 
                                  color: '#1976d2', 
                                  marginTop: '4px',
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: '4px'
                                }}>
                                  <FiUsers size={10} />
                                  Client: {getClientNameFromTask(task)}
                                </div>
                              )}
                              {taskSource === 'client' && task.service && (
                                <div className="user-create-task-service-chip">Service: {task.service}</div>
                              )}
                            </div>
                          </div>
                          <div className="user-create-task-flex user-create-task-justify-between user-create-task-align-center" style={{ marginTop: '8px' }}>
                            <div style={{ fontSize: isMobile ? '11px' : '12px', color: '#666' }}>
                              Due: {dueDate ? formatDueDateTime(dueDate) : 'No date'}
                            </div>
                            <StatusChip status={status} label={status} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {openClientTaskDialog && (
        <div className="user-create-task-dialog-overlay personal-task-overlay">
          <div className={`user-create-task-dialog personal-task-dialog client-task-dialog create-client-task-dialog ${isMobile ? 'mobile-dialog' : ''}`} style={{ 
            maxWidth: isMobile ? '95%' : isTablet ? '550px' : '600px',
            width: isMobile ? '95%' : 'auto'
          }}>
          <div className="user-create-task-dialog-title">
            <div className="personal-task-heading">
              <span className="personal-task-heading-icon"><FiUsers /></span>
              <div>
                <div className="personal-task-heading-text">Create Client Task</div>
                <div className="personal-task-heading-subtitle">
                  Assign this task to the employee who should receive it
                </div>
              </div>
            </div>
            <button
              type="button"
              className="personal-task-close"
              onClick={() => {
                setSelectedAssigneeId('');
                setOpenClientTaskDialog(false);
              }}
              aria-label="Close dialog"
            >
              <FiX />
            </button>
          </div>

          <div className="user-create-task-dialog-content client-task-dialog-content">
            <div className="user-create-task-flex user-create-task-flex-column user-create-task-gap-3">
              <div className="user-create-task-alert info personal-task-info">
                <FiInfo /> <span>Please choose the employee who should see this client task in their assigned list.</span>
              </div>

              <div className="user-create-task-form-control">
                <div className="client-task-label-row">
                  <label>Client *</label>
                  <button
                    type="button"
                    className="client-task-refresh-link"
                    onClick={fetchClients}
                    disabled={loadingClients}
                  >
                    <FiRefreshCw size={12} />
                    {loadingClients ? 'Loading' : 'Refresh'}
                  </button>
                </div>
                <select
                  className="user-create-task-select"
                  value={selectedClientId}
                  onChange={(event) => handleClientSelection(event.target.value)}
                  disabled={loadingClients || clients.length === 0}
                >
                  <option value="">{loadingClients ? 'Loading clients...' : 'Select Client'}</option>
                  {clients.map(client => {
                    const clientId = client._id || client.id;
                    const clientName = client.client || client.company || 'Client';
                    const clientMeta = client.company && client.company !== clientName ? ` - ${client.company}` : '';
                    return (
                      <option value={clientId} key={clientId}>
                        {clientName}{clientMeta}
                      </option>
                    );
                  })}
                </select>
                {!loadingClients && clients.length === 0 && (
                  <small className="client-task-field-help">No clients found. Refresh clients or check company login.</small>
                )}
              </div>

              <div className="user-create-task-form-control">
                <label>Service *</label>
                <select
                  className="user-create-task-select"
                  value={clientTaskForm.service}
                  onChange={(event) => setClientTaskForm(prev => ({ ...prev, service: event.target.value }))}
                  disabled={!selectedClient || selectedClientServices.length === 0}
                >
                  <option value="">Select Service</option>
                  {selectedClientServices.map(service => (
                    <option value={service} key={service}>{service}</option>
                  ))}
                </select>
              </div>

              {clientTaskForm.service && (
                <div className="user-create-task-form-control">
                  <label style={{ fontSize: '13px', fontWeight: 600, color: '#333', marginBottom: '8px', display: 'block' }}>
                    Available Tasks for {clientTaskForm.service}
                  </label>
                  {loadingServiceTasks ? (
                    <div style={{ fontSize: '13px', color: '#666', padding: '8px', backgroundColor: '#f5f5f5', borderRadius: '4px' }}>Loading tasks...</div>
                  ) : servicePendingTasks.length > 0 ? (
                    <div style={{ 
                      maxHeight: '180px', 
                      overflowY: 'auto', 
                      border: '1px solid #e0e0e0', 
                      borderRadius: '6px',
                      backgroundColor: '#fafafa'
                    }}>
                      {servicePendingTasks.map((task, index) => (
                        <div key={task._id || index} style={{
                          padding: '10px 12px',
                          borderBottom: index < servicePendingTasks.length - 1 ? '1px solid #eee' : 'none',
                        }}>
                          <div style={{ fontWeight: 500, color: '#333', fontSize: '13px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <span>{task.name || task.title}</span>
                            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                              <StatusChip status={task.status || 'pending'} />
                              <button
                                type="button"
                                onClick={() => handleSelectPendingTask(task)}
                                style={{
                                  padding: '4px 8px',
                                  fontSize: '11px',
                                  backgroundColor: clientTaskForm._id === (task._id || task.id) ? '#4caf50' : '#1976d2',
                                  color: 'white',
                                  border: 'none',
                                  borderRadius: '4px',
                                  cursor: 'pointer'
                                }}
                              >
                                {clientTaskForm._id === (task._id || task.id) ? 'Selected' : 'Select for Edit'}
                              </button>
                            </div>
                          </div>
                          <div style={{ color: '#666', marginTop: '4px', fontSize: '11px' }}>
                            Due: {task.dueDate || task.dueDateTime ? formatDueDateTime(task.dueDate || task.dueDateTime) : 'No date'}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div style={{ fontSize: '13px', color: '#666', padding: '10px', backgroundColor: '#f9f9f9', borderRadius: '4px', border: '1px dashed #ccc' }}>
                      No unassigned tasks found for this service.
                    </div>
                  )}
                </div>
              )}

              <div className="user-create-task-form-control">
                <label>Assign To</label>
                <select
                  className="user-create-task-select"
                  value={selectedAssigneeId}
                  disabled
                >
                  <option value={userId || ''}>
                    {userName
                      ? `${userName} (Logged-in employee)`
                      : 'Logged-in employee'}
                  </option>
                </select>
              </div>

              <div className="user-create-task-form-control">
                <label>Task Title *</label>
                <input
                  className="user-create-task-input"
                  value={clientTaskForm.name}
                  placeholder="Enter client task title"
                  onChange={(event) => setClientTaskForm(prev => ({ ...prev, name: event.target.value }))}
                />
              </div>

              <div className="user-create-task-form-control">
                <label>Description *</label>
                <textarea
                  className="user-create-task-input"
                  rows={isMobile ? 3 : 4}
                  value={clientTaskForm.description}
                  placeholder="Enter task description"
                  onChange={(event) => setClientTaskForm(prev => ({ ...prev, description: event.target.value }))}
                />
              </div>

              <div className={`user-create-task-flex ${isMobile ? 'user-create-task-flex-column' : 'user-create-task-gap-2'}`}>
                <div className="user-create-task-form-control" style={{ flex: 1 }}>
                  <label>Due Date & Time *</label>
                  <input
                    type="datetime-local"
                    className="user-create-task-input"
                    value={clientTaskForm.dueDateTime}
                    min={getIndiaDateTimeLocalValue()}
                    onChange={(event) => setClientTaskForm(prev => ({ ...prev, dueDateTime: event.target.value }))}
                  />
                </div>

                <div className="user-create-task-form-control" style={{ flex: 1 }}>
                  <label>Priority</label>
                  <select
                    className="user-create-task-select"
                    value={clientTaskForm.priority}
                    onChange={(event) => setClientTaskForm(prev => ({ ...prev, priority: event.target.value }))}
                  >
                    <option value="Low">Low</option>
                    <option value="Medium">Medium</option>
                    <option value="High">High</option>
                  </select>
                </div>
              </div>

              {renderReminderSettings(
                clientTaskForm.reminderSettings,
                clientTaskForm.dueDateTime,
                (nextSettings) => setClientTaskForm(prev => ({ ...prev, reminderSettings: nextSettings }))
              )}

              <div className="user-create-task-form-control">
                <div className="task-checkpoint-header">
                  <label>Checkpoints (Optional)</label>
                  <button type="button" className="task-checkpoint-add" onClick={addClientCheckpoint}>
                    <FiPlus size={14} /> Add
                  </button>
                </div>
                {(clientTaskForm.checkpoints || []).length > 0 && (
                  <div className="task-checkpoint-input-list">
                    {clientTaskForm.checkpoints.map((checkpoint, index) => (
                      <div className="task-checkpoint-input-row" key={`client-checkpoint-${index}`}>
                        <FiCheckSquare size={16} />
                        <input
                          className="user-create-task-input"
                          value={checkpoint.title}
                          placeholder={`Checkpoint ${index + 1}`}
                          onChange={(event) => updateClientCheckpoint(index, event.target.value)}
                        />
                        <button type="button" className="task-checkpoint-remove" onClick={() => removeClientCheckpoint(index)} aria-label="Remove checkpoint">
                          <FiX size={16} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="user-create-task-dialog-actions client-task-create-actions">
            {isClientPlanExpired ? (
              <span className="client-task-create-warning" style={{ color: 'red' }}>Client plan expired. You cannot create or assign tasks.</span>
            ) : selectedClient && selectedClientServices.length === 0 && (
              <span className="client-task-create-warning">Selected client has no services.</span>
            )}
            <button
              type="button"
              className="user-create-task-button user-create-task-button-outlined"
              onClick={() => {
                setSelectedAssigneeId('');
                setOpenClientTaskDialog(false);
              }}
              style={{ padding: isMobile ? '8px 12px' : '10px 16px' }}
            >
              Cancel
            </button>
            <button
              type="button"
              className="user-create-task-button user-create-task-button-contained"
              onClick={clientTaskForm._id ? handleUpdateAndAssignClientTask : handleCreateClientTask}
              disabled={
                isCreatingClientTask ||
                !selectedClient ||
                isClientPlanExpired ||
                !clientTaskForm.service ||
                !clientTaskForm.name.trim() ||
                !clientTaskForm.description.trim() ||
                !clientTaskForm.dueDateTime
              }
            >
              {isCreatingClientTask ? (clientTaskForm._id ? 'Updating...' : 'Creating...') : <><FiCheck size={16} /> {clientTaskForm._id ? 'Assign Task' : 'Create Task'}</>}
            </button>
          </div>
          </div>
        </div>
      )}

      {openProjectTaskDialog && (
        <div className="user-create-task-dialog-overlay personal-task-overlay">
          <div className={`user-create-task-dialog personal-task-dialog client-task-dialog ${isMobile ? 'mobile-dialog' : ''}`} style={{
            maxWidth: isMobile ? '95%' : isTablet ? '560px' : '640px',
            width: isMobile ? '95%' : 'auto'
          }}>
            <div className="user-create-task-dialog-title">
              <div className="personal-task-heading">
                <span className="personal-task-heading-icon"><FiTarget /></span>
                <div>
                  <div className="personal-task-heading-text">Create Project Task</div>
                  <div className="personal-task-heading-subtitle">
                    Create a task inside a project and assign it to a project member
                  </div>
                </div>
              </div>
              <button
                type="button"
                className="personal-task-close"
                onClick={() => {
                  setOpenProjectTaskDialog(false);
                  setProjectTaskForm({
                    title: '',
                    description: '',
                    dueDateTime: '',
                    priority: 'medium',
                    assignedTo: '',
                    checkpoints: [],
                    reminderSettings: createDefaultReminderSettings()
                  });
                }}
                aria-label="Close dialog"
              >
                <FiX />
              </button>
            </div>

            <div className="user-create-task-dialog-content client-task-dialog-content">
              <div className="user-create-task-flex user-create-task-flex-column user-create-task-gap-3">
                <div className="user-create-task-alert info personal-task-info">
                  <FiInfo /> <span>Select a project first, then create and assign the task from here.</span>
                </div>

                <div className="user-create-task-form-control">
                  <label>Project *</label>
                  <select
                    className="user-create-task-select"
                    value={selectedProjectId}
                    onChange={async (event) => {
                      const nextProjectId = event.target.value;
                      setSelectedProjectId(nextProjectId);
                      setProjectTaskForm(prev => ({ ...prev, assignedTo: '' }));
                      if (!nextProjectId) return;

                      await fetchProjectWithMembers(nextProjectId);
                    }}
                    disabled={loadingProjects || projects.length === 0}
                  >
                    <option value="">{loadingProjects ? 'Loading projects...' : 'Select Project'}</option>
                    {projects.map(project => {
                      const projectId = project._id || project.id;
                      return (
                        <option key={projectId} value={projectId}>
                          {project.projectName || project.name || 'Untitled Project'}
                        </option>
                      );
                    })}
                  </select>
                </div>

                <div className="user-create-task-form-control">
                  <label>Task Title *</label>
                  <input
                    className="user-create-task-input"
                    value={projectTaskForm.title}
                    placeholder="Enter project task title"
                    onChange={(event) => setProjectTaskForm(prev => ({ ...prev, title: event.target.value }))}
                  />
                </div>

                <div className="user-create-task-form-control">
                  <label>Description *</label>
                  <textarea
                    className="user-create-task-input"
                    rows={isMobile ? 3 : 4}
                    value={projectTaskForm.description}
                    placeholder="Enter project task description"
                    onChange={(event) => setProjectTaskForm(prev => ({ ...prev, description: event.target.value }))}
                  />
                </div>

                <div className={`user-create-task-flex ${isMobile ? 'user-create-task-flex-column' : 'user-create-task-gap-2'}`}>
                  <div className="user-create-task-form-control" style={{ flex: 1 }}>
                    <label>Due Date & Time *</label>
                    <input
                      type="datetime-local"
                      className="user-create-task-input"
                      value={projectTaskForm.dueDateTime || ''}
                      onChange={(event) => {
                        const value = event.target.value;
                        let formattedValue = value;
                        if (value && value.includes('T') && value.split(':').length === 2) {
                          formattedValue = `${value}:00`;
                        }
                        setProjectTaskForm(prev => ({ ...prev, dueDateTime: formattedValue }));
                      }}
                      min={getIndiaDateTimeLocalValue()}
                    />
                  </div>

                  <div className="user-create-task-form-control" style={{ flex: 1 }}>
                    <label>Priority</label>
                    <select
                      className="user-create-task-select"
                      value={projectTaskForm.priority}
                      onChange={(event) => setProjectTaskForm(prev => ({ ...prev, priority: event.target.value }))}
                    >
                      <option value="low">Low</option>
                      <option value="medium">Medium</option>
                      <option value="high">High</option>
                    </select>
                  </div>
                </div>

                {renderReminderSettings(
                  projectTaskForm.reminderSettings,
                  projectTaskForm.dueDateTime,
                  (nextSettings) => setProjectTaskForm(prev => ({ ...prev, reminderSettings: nextSettings }))
                )}

                <div className="user-create-task-form-control">
                  <label>Assign To</label>
                  <select
                    className="user-create-task-select"
                    value={projectTaskForm.assignedTo}
                    onChange={(event) => setProjectTaskForm(prev => ({ ...prev, assignedTo: event.target.value }))}
                    disabled={loadingProjectMembers || !selectedProjectUsers.length}
                  >
                    <option value="">
                      {loadingProjectMembers
                        ? 'Loading project members...'
                        : selectedProjectUsers.length
                          ? 'Select project member'
                          : 'No project members available'}
                    </option>
                    {selectedProjectUsers.map(user => {
                      const userIdValue = getValueId(user);
                      return (
                        <option key={userIdValue} value={userIdValue}>
                          {getUserDisplayName(user)}
                        </option>
                      );
                    })}
                  </select>
                </div>

                <div className="user-create-task-form-control">
                  <div className="task-checkpoint-header">
                    <label>Checkpoints (Optional)</label>
                    <button type="button" className="task-checkpoint-add" onClick={addProjectCheckpoint}>
                      <FiPlus size={14} /> Add
                    </button>
                  </div>
                  {(projectTaskForm.checkpoints || []).length > 0 && (
                    <div className="task-checkpoint-input-list">
                      {projectTaskForm.checkpoints.map((checkpoint, index) => (
                        <div className="task-checkpoint-input-row" key={`project-checkpoint-${index}`}>
                          <FiCheckSquare size={16} />
                          <input
                            className="user-create-task-input"
                            value={checkpoint.title}
                            placeholder={`Checkpoint ${index + 1}`}
                            onChange={(event) => updateProjectCheckpoint(index, event.target.value)}
                          />
                          <button
                            type="button"
                            className="task-checkpoint-remove"
                            onClick={() => removeProjectCheckpoint(index)}
                            aria-label="Remove checkpoint"
                          >
                            <FiX size={16} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="user-create-task-dialog-actions client-task-create-actions">
              <button
                type="button"
                className="user-create-task-button user-create-task-button-outlined"
                onClick={() => {
                  setOpenProjectTaskDialog(false);
                  setProjectTaskForm({
                    title: '',
                    description: '',
                    dueDateTime: '',
                    priority: 'medium',
                    assignedTo: '',
                    checkpoints: [],
                    reminderSettings: createDefaultReminderSettings()
                  });
                }}
                style={{ padding: isMobile ? '8px 12px' : '10px 16px' }}
              >
                Cancel
              </button>
              <button
                type="button"
                className="user-create-task-button user-create-task-button-contained"
                onClick={handleCreateProjectTask}
                disabled={
                  isCreatingProjectTask ||
                  loadingProjects ||
                  !selectedProjectId ||
                  !projectTaskForm.title.trim() ||
                  !projectTaskForm.description.trim() ||
                  !projectTaskForm.dueDateTime
                }
              >
                {isCreatingProjectTask ? 'Creating...' : <><FiCheck size={16} /> Create Task</>}
              </button>
            </div>
          </div>
        </div>
      )}

      
      <div className="user-create-task-paper">
        <div style={{ 
          padding: isMobile ? '12px 16px' : '16px 24px', 
          borderBottom: '1px solid #e0e0e0' 
        }}>
          <div className="user-create-task-flex user-create-task-flex-column user-create-task-gap-2">
            <div className="user-create-task-flex user-create-task-align-center user-create-task-gap-1.5">
              {taskViewMode === 'self' ? <FiUser size={isMobile ? 18 : 20} /> : taskViewMode === 'all' ? <FiGlobe size={isMobile ? 18 : 20} /> : taskViewMode === 'project' ? <FiTarget size={isMobile ? 18 : 20} /> : <FiUsers size={isMobile ? 18 : 20} />}
              <div style={{ fontSize: isMobile ? '18px' : '20px', fontWeight: 700 }}>
                {taskViewMode === 'all' ? 'All Tasks' : taskViewMode === 'self' ? 'My Personal Tasks' : taskViewMode === 'client' ? 'Client Tasks' : taskViewMode === 'project' ? 'Project Tasks' : 'Tasks Assigned to Me'}
              </div>
              {getOverdueCount > 0 && (
                <div style={{
                  backgroundColor: '#f44336',
                  color: 'white',
                  padding: '2px 8px',
                  borderRadius: '12px',
                  fontSize: '12px',
                  fontWeight: '600'
                }}>
                  {getOverdueCount} Overdue
                </div>
              )}
            </div>
            
            <div className={`user-create-task-flex ${isMobile ? 'user-create-task-flex-column user-create-task-gap-2' : 'user-create-task-justify-between user-create-task-align-center'}`}>
              <div className="user-create-task-flex user-create-task-gap-1.5 user-create-task-align-center user-create-task-flex-wrap">
                <button
                  className="user-create-task-button user-create-task-button-outlined"
                  onClick={() => setCalendarFilterOpen(true)}
                  style={{ padding: isMobile ? '8px 12px' : '10px 16px' }}
                >
                  <FiCalendar size={isMobile ? 14 : 16} />
                  {getDateFilterSummary() || 'Date Filter'}
                </button>

                <div style={{ minWidth: isMobile ? '125px' : '145px', flex: isMobile ? '1 1 135px' : '0 0 auto' }}>
                  <DownwardStatusSelect
                    value={statusFilter}
                    placeholder="All Status"
                    title="Filter by Status"
                    minWidth={isMobile ? '125px' : '145px'}
                    options={[
                      { value: '', label: 'All Status' },
                      { value: 'pending', label: 'Pending' },
                      { value: 'in-progress', label: 'In Progress' },
                      { value: 'completed', label: 'Completed' },
                      { value: 'overdue', label: 'Overdue' },
                      ...(taskViewMode === 'self'
                        ? [
                            { value: 'rejected', label: 'Rejected' },
                            { value: 'onhold', label: 'On Hold' },
                            { value: 'reopen', label: 'Reopen' },
                            { value: 'cancelled', label: 'Cancelled' },
                          ]
                        : []),
                    ]}
                    onChange={(nextStatus) => setStatusFilter(nextStatus)}
                  />
                </div>

                <button
                  className={`user-create-task-button ${showOverdueOnly ? 'user-create-task-button-contained' : 'user-create-task-button-outlined'}`}
                  onClick={() => setShowOverdueOnly(!showOverdueOnly)}
                  style={{ 
                    padding: isMobile ? '8px 12px' : '10px 16px',
                    backgroundColor: showOverdueOnly ? '#f44336' : undefined,
                    borderColor: showOverdueOnly ? '#f44336' : undefined,
                    color: showOverdueOnly ? 'white' : undefined
                  }}
                >
                  <FiAlertTriangle size={isMobile ? 12 : 14} />
                  {isMobile ? 'Overdue' : 'Overdue Only'}
                </button>

                <button
                  className="user-create-task-action-button"
                  onClick={() => {
                    fetchAllTasks(allTasksPagination.page || 1, taskViewMode);
                    fetchAllTaskCounts(taskViewMode);
                  }}
                >
                  <FiRefreshCw size={isMobile ? 14 : 16} />
                </button>
              </div>

              {(statusFilter || selectedDate || dateRange.start || dateRange.end || showOverdueOnly) && (
                <button
                  className="user-create-task-button user-create-task-button-outlined"
                  onClick={clearAllFilters}
                  style={{ padding: isMobile ? '8px 12px' : '10px 16px' }}
                >
                  <FiRotateCcw size={isMobile ? 12 : 14} />
                  {isMobile ? 'Clear All' : 'Clear All Filters'}
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="user-create-task-paper-content">
          {(((taskViewMode === 'all' && loadingAllTasks) || (taskViewMode === 'self' && loading) || (taskViewMode === 'assigned' && loadingAssigned) || (taskViewMode === 'client' && loadingClientTasks) || (taskViewMode === 'project' && loadingProjectTasks)) && !taskViewsLoaded[taskViewMode]) ? (
            <div className="user-create-task-loading">
              <div className="spinner"></div>
              <p>Loading {taskViewMode === 'all' ? 'all' : taskViewMode === 'self' ? 'personal' : taskViewMode === 'client' ? 'client' : taskViewMode === 'project' ? 'project' : 'assigned'} tasks...</p>
            </div>
          ) : (
            (() => {
              let tasksToDisplay = filteredTasks;
              
              if (showOverdueOnly) {
                const filtered = {};
                Object.entries(tasksToDisplay).forEach(([dateKey, tasks]) => {
                  const overdueTasks = tasks.filter(task => {
                    const status = getStatusForTask(task);
                    return isOverdue(getDueDateForTask(task), status, task);
                  });
                  if (overdueTasks.length > 0) {
                    filtered[dateKey] = overdueTasks;
                  }
                });
                tasksToDisplay = filtered;
              }
              
              const hasData = tasksToDisplay && Object.keys(tasksToDisplay).length > 0;
              
              if (!hasData) {
                return (
                  <div className="user-create-task-empty-state">
                    <div className="user-create-task-empty-state-icon">
                      {taskViewMode === 'self' ? <FiUser size={48} /> : <FiUsers size={48} />}
                    </div>
                    <div className="user-create-task-empty-state-title">
                      {taskViewMode === 'self' 
                        ? 'No personal tasks found' 
                        : showOverdueOnly 
                          ? 'No overdue tasks found'
                          : taskViewMode === 'all'
                            ? 'No tasks found'
                          : taskViewMode === 'client'
                            ? 'No client tasks found'
                          : taskViewMode === 'project'
                            ? 'No project tasks found'
                            : 'No tasks assigned to you'}
                    </div>
                    <div className="user-create-task-empty-state-subtitle">
                      {taskViewMode === 'self'
                        ? 'Create a personal task to get started'
                        : showOverdueOnly
                          ? 'Great job! You have no overdue tasks.'
                          : taskViewMode === 'all'
                            ? 'No personal, assigned, client, or project tasks are available'
                          : taskViewMode === 'client'
                            ? 'You have no tasks assigned from clients'
                          : taskViewMode === 'project'
                            ? 'You have no project tasks assigned right now'
                            : 'You have no assigned tasks right now'}
                    </div>
                  </div>
                );
              }

              
              if (isMobile || isTablet || isNarrowContent) {
                return Object.entries(tasksToDisplay).map(([dateKey, tasks]) => (
                  <div key={dateKey} style={{ marginTop: '16px' }}>
                    <div style={{ 
                      padding: '12px',
                      backgroundColor: '#f5f5f5',
                      marginBottom: '10px',
                      borderRadius: '10px',
                      fontSize: '14px',
                      fontWeight: 'bold'
                    }}>
                      <FiCalendar className="tm-date-icon" size={14} />{dateKey} ({tasks.length} {tasks.length === 1 ? 'task' : 'tasks'})
                    </div>
                    <div className="user-create-task-responsive-cards-grid">
                      {tasks.map((task) => {
                        const taskSource = getTaskSource(task);
                        const status = getStatusForTask(task);
                        const dueDate = getDueDateForTask(task);
                        
                        const taskIsOverdue = isOverdue(dueDate, status, task);
                        const shouldHighlightOverdue = (statusFilter === 'overdue' || showOverdueOnly) && taskIsOverdue;
                        const priority = task.priority || 'medium';
                        const clientName = getClientNameFromTask(task);
                        const attachment = task.files?.[0];
                        const attachmentUrl = getImageUrl(getAttachmentPath(attachment));
                        const attachmentName = getAttachmentName(attachment);
                        const attachmentIsImage = isImageAttachment(attachment);
                        const effectiveStatus = taskIsOverdue ? 'overdue' : status;
                        const statusOptions = getStatusOptionsForTask(effectiveStatus, taskSource);
                        const isOnHoldActionSelect = normalizeStatus(status) === 'onhold' && taskSource !== 'client';
                        const selectValue = isOnHoldActionSelect ? '' : status;
                        const displayStatusOptions = taskIsOverdue && !statusOptions.some(option => option.value === 'overdue')
                          ? [{ value: 'overdue', label: 'Overdue' }, ...statusOptions]
                          : statusOptions;
                        const displayedSelectValue = taskIsOverdue ? 'overdue' : selectValue;
                        const displayedStatus = taskIsOverdue ? 'overdue' : status;

                        return (
                          <div 
                            key={task._id} 
                            className={`user-create-task-mobile-card ${shouldHighlightOverdue ? 'overdue-task' : ''}`}
                            role="button"
                            tabIndex={0}
                            aria-label={`Open details for ${task.title || task.name || 'task'}`}
                            onClick={(event) => {
                              if (event.target.closest('button, a, input, select, textarea, label')) return;
                              void openTaskDetails(task);
                            }}
                            onKeyDown={(event) => {
                              if (event.key === 'Enter' || event.key === ' ') {
                                event.preventDefault();
                                void openTaskDetails(task);
                              }
                            }}
                            style={shouldHighlightOverdue ? { 
                              borderLeft: '4px solid #f44336',
                              backgroundColor: '#fff5f5'
                            } : {}}
                          >
                            <div className="user-create-task-mobile-card-content">
                              <div className="user-create-task-flex user-create-task-flex-column user-create-task-gap-2">
                                <div className="user-create-task-mobile-card-header">
                                  <div style={{ flex: 1 }}>
                                    <div className="user-create-task-mobile-card-title" title={task.title || task.name || 'Untitled'}>
                                      {task.title || task.name || 'Untitled'}
                                    </div>
                                    {meetingCodeFromTask(task) && !['completed', 'cancelled'].includes(String(task.status || '').toLowerCase()) && (
                                      <button
                                        type="button"
                                        style={meetingJoinButtonStyle}
                                        onClick={(event) => { event.stopPropagation(); navigate(`/ciisUser/meet/${meetingCodeFromTask(task)}`); }}
                                      >
                                        🎥 Join meeting
                                      </button>
                                    )}
                                    {Boolean(task.isRecurring || (task.repeatPattern && task.repeatPattern !== 'none')) && (
                                      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px', marginTop: '4px', fontSize: '11px', color: '#15803d', fontWeight: 600 }}>
                                        {task.isRecurringPreview && (
                                          <span style={{ background: '#ede9fe', color: '#5b21b6', padding: '2px 7px', borderRadius: '999px', fontSize: '10px', fontWeight: 700 }}>
                                            Scheduled Repeat
                                          </span>
                                        )}
                                        <span>Repeat until {formatDateInputValue(task.recurrenceEndDate) || 'not set'}</span>
                                      </div>
                                    )}
                                    <div className="user-create-task-mobile-card-description">
                                      {task.description || ''}
                                    </div>
                                    {taskSource === 'client' && clientName !== 'N/A' && (
                                      <div className="user-create-task-mobile-card-client" style={{ 
                                        fontSize: '12px', 
                                        color: '#1976d2', 
                                        marginTop: '4px',
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '4px'
                                      }}>
                                        <FiUsers size={10} />
                                        Client: {clientName}
                                      </div>
                                    )}
                                    {taskSource === 'client' && task.service && (
                                      <div className="user-create-task-service-chip">Service: {task.service}</div>
                                    )}
                                    {taskSource === 'project' && task.projectName && (
                                      <div className="user-create-task-mobile-card-client" style={{ marginTop: '4px' }}>
                                        <div style={{ 
                                          fontSize: '12px', 
                                          color: '#7c3aed', 
                                          display: 'flex',
                                          alignItems: 'center',
                                          gap: '4px'
                                        }}>
                                          <FiTarget size={10} />
                                          Project: {task.projectName}
                                        </div>
                                        <div style={{
                                          fontSize: '12px',
                                          color: '#64748b',
                                          marginTop: '3px'
                                        }}>
                                          {getProjectAssignmentDisplay(task)}
                                        </div>
                                      </div>
                                    )}
                                  </div>
                                  {taskViewMode === 'assigned' ? (
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'flex-end' }}>
                                      <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                        <span style={{ fontSize: '11px', color: '#666' }}>User:</span>
                                        <StatusChip status={displayedStatus} label={displayedStatus} />
                                      </div>
                                      <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                        <span style={{ fontSize: '11px', color: '#666' }}>Admin:</span>
                                         <StatusChip status={typeof task.creatorStatus === 'object' ? (task.creatorStatus?.status || 'pending') : (task.creatorStatus || 'pending')} label={typeof task.creatorStatus === 'object' ? (task.creatorStatus?.status || 'pending') : (task.creatorStatus || 'pending')} />
                                      </div>
                                    </div>
                                  ) : (
                                    <StatusChip status={displayedStatus} label={displayedStatus} />
                                  )}
                                </div>

                                <div className="user-create-task-mobile-card-details">
                                  <div className="user-create-task-flex user-create-task-align-center user-create-task-gap-1">
                                    <FiCalendar size={12} />
                                    <div style={{ 
                                      fontSize: '13px', 
                                      color: shouldHighlightOverdue ? '#f44336' : '#333',
                                      fontWeight: shouldHighlightOverdue ? '600' : '400'
                                    }}>
                                      {dueDate ? formatDueDateTime(dueDate) : 'No date'}
                                    </div>
                                    {shouldHighlightOverdue && (
                                      <div 
                                        style={{
                                          backgroundColor: '#f44336',
                                          color: 'white',
                                          padding: '2px 8px',
                                          borderRadius: '12px',
                                          fontSize: '10px',
                                          fontWeight: '600',
                                          marginLeft: '4px'
                                        }}
                                      >
                                        OVERDUE
                                      </div>
                                    )}
                                  </div>
                                  <PriorityChip priority={priority} />
                                </div>
                                {myExtensionByTarget[getTaskExtensionKey(task)] && (
                                  <div style={{ marginTop: 4 }}>
                                    <ExtensionStatusPill request={myExtensionByTarget[getTaskExtensionKey(task)]} />
                                  </div>
                                )}

                                {Array.isArray(task.checkpoints) && task.checkpoints.length > 0 && (
                                  <div className="task-checkpoint-progress">
                                    {task.checkpoints.filter(item => item.completed).length}/{task.checkpoints.length} checkpoints
                                  </div>
                                )}

                                <div className="user-create-task-mobile-card-actions">
                                  <div className="user-create-task-flex user-create-task-gap-1">
                                    {canRequestExtensionForTask(task) && (() => {
                                      const extReq = myExtensionByTarget[getTaskExtensionKey(task)];
                                      if (extReq?.status === 'pending') return null;
                                      return (
                                        <button
                                          type="button"
                                          className="user-create-task-action-button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            openExtensionModal(task);
                                          }}
                                          title="Request Due Date Extension"
                                        >
                                          <FiCalendar size={14} />
                                        </button>
                                      );
                                    })()}
                                    <button 
                                      className={`user-create-task-action-button task-reminder-action-btn ${task.reminderSettings?.enabled ? 'active-reminder' : ''}`}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        openTaskReminderModal(task);
                                      }}
                                      title={task.reminderSettings?.enabled ? "Reminder Active - Click to edit" : "Set Reminder"}
                                    >
                                      <FiBell size={14} />
                                      {task.reminderSettings?.enabled && <span className="reminder-dot-badge" />}
                                    </button>
                                    <button 
                                      className="user-create-task-action-button"
                                      onClick={() => fetchTaskRemarks(taskSource === 'project' ? task : task._id, taskSource)}
                                      title="View Remarks"
                                    >
                                      <FiMessageSquare size={14} />
                                    </button>

                                    <button 
                                      className="user-create-task-action-button"
                                      onClick={() => fetchActivityLogs(taskSource === 'project' ? task : task._id, taskSource, false, task)}
                                      title="Activity Logs"
                                    >
                                      <FiActivity size={14} />
                                    </button>

                                    {attachment && !attachmentIsImage && (
                                      <button
                                        type="button"
                                        className="user-create-task-action-button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          void downloadTaskAttachment(attachment);
                                        }}
                                        title="Download Files"
                                        aria-label="Download Files"
                                      >
                                        <FiDownload size={14} />
                                      </button>
                                    )}
                                  </div>
                                  <div style={{ minWidth: '120px', flex: '1 1 130px', maxWidth: '100%' }}>
                                    <DownwardStatusSelect
                                      value={displayedSelectValue}
                                      options={displayStatusOptions}
                                      placeholder={isOnHoldActionSelect ? 'Change Status' : 'Select Status'}
                                      disabled={Boolean(task.isRecurringPreview) || taskIsOverdue || hasOverdueStatus(task, status) || savingTaskIds.has(`${taskSource}:${task._id || task.id}`)}
                                      title={task.isRecurringPreview ? 'Scheduled repeat task — updates once created on this date' : (taskIsOverdue || hasOverdueStatus(task, status) ? OVERDUE_STATUS_MESSAGE : 'Change Status')}
                                      isOverdue={taskIsOverdue}
                                      minWidth="120px"
                                      onChange={(selectedStatus) => {
                                        handleTaskStatusSelection(task, selectedStatus, taskSource);
                                      }}
                                    />
                                  </div>
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ));
              }
              
              
              return Object.entries(tasksToDisplay).map(([dateKey, tasks]) => (
                <div key={dateKey} style={{ marginTop: '24px' }}>
                  <div style={{ 
                    padding: isMobile ? '12px' : '16px',
                    borderRadius: isMobile ? '6px' : '8px',
                    backgroundColor: '#f5f5f5',
                    marginBottom: '16px',
                    fontSize: isMobile ? '14px' : '16px',
                    fontWeight: 'bold'
                  }}>
                    <FiCalendar className="tm-date-icon" size={14} />{dateKey} ({tasks.length} {tasks.length === 1 ? 'task' : 'tasks'})
                  </div>
                  <div className="user-create-task-table-container">
                    <table className="user-create-task-table">
                      <thead>
                        <tr style={{ backgroundColor: '#f5f5f5' }}>
                          <th className="tm-col-title" style={{ padding: isMobile ? '8px' : '12px' }}>Title</th>
                          {!isMobile && <th className="tm-col-desc" style={{ padding: isMobile ? '8px' : '12px' }}>Description</th>}
                          <th className="tm-col-due" style={{ padding: isMobile ? '8px' : '10px', width: '150px', minWidth: '145px' }}>Due Date</th>
                          <th className="tm-col-priority" style={{ padding: isMobile ? '8px' : '12px' }}>Priority</th>
                          <th className="tm-col-status" style={{ padding: isMobile ? '8px' : '12px' }}>Status</th>
                          <th className="tm-col-checks" style={{ padding: isMobile ? '8px' : '12px' }}>Checkpoints</th>
                          {(taskViewMode === 'client' || taskViewMode === 'project' || taskViewMode === 'all') && <th className="tm-col-type" style={{ padding: isMobile ? '8px' : '12px' }}>Type</th>}
                          <th className="tm-col-files" style={{ padding: isMobile ? '8px' : '12px' }}>Files</th>
                          <th className="tm-col-actions" style={{ padding: isMobile ? '8px' : '12px' }}>Actions</th>
                          <th className="tm-col-change" style={{ padding: isMobile ? '8px' : '12px 14px', width: '152px', minWidth: '148px' }}>Change Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {tasks.map((task) => {
                          const taskSource = getTaskSource(task);
                          const status = getStatusForTask(task);
                          const dueDate = getDueDateForTask(task);
                          
                          const taskIsOverdue = isOverdue(dueDate, status, task);
                          const shouldHighlightOverdue = (statusFilter === 'overdue' || showOverdueOnly) && taskIsOverdue;
                          const priority = task.priority || 'medium';
                          const clientName = getClientNameFromTask(task);
                          const attachment = task.files?.[0];
                          const attachmentUrl = getImageUrl(getAttachmentPath(attachment));
                          const attachmentName = getAttachmentName(attachment);
                          const attachmentIsImage = isImageAttachment(attachment);
                          const effectiveStatus = taskIsOverdue ? 'overdue' : status;
                          const statusOptions = getStatusOptionsForTask(effectiveStatus, taskSource);
                          const isOnHoldActionSelect = normalizeStatus(status) === 'onhold' && taskSource !== 'client';
                          const selectValue = isOnHoldActionSelect ? '' : status;
                          const displayStatusOptions = taskIsOverdue && !statusOptions.some(option => option.value === 'overdue')
                            ? [{ value: 'overdue', label: 'Overdue' }, ...statusOptions]
                            : statusOptions;
                          const displayedSelectValue = taskIsOverdue ? 'overdue' : selectValue;
                          const displayedStatus = taskIsOverdue ? 'overdue' : status;

                          return (
                            <tr 
                              key={task._id} 
                              className={`user-create-task-table-row ${shouldHighlightOverdue ? 'overdue-task' : ''}`}
                              role="button"
                              tabIndex={0}
                              onClick={(event) => {
                                if (event.target.closest('button, a, input, select, label')) return;
                                void openTaskDetails(task);
                              }}
                              onKeyDown={(event) => {
                                if (event.key === 'Enter' || event.key === ' ') {
                                  event.preventDefault();
                                  void openTaskDetails(task);
                                }
                              }}
                              style={shouldHighlightOverdue ? { 
                                borderLeft: '4px solid #f44336',
                                backgroundColor: '#fff5f5'
                              } : {}}
                            >
                              <td style={{ padding: isMobile ? '8px' : '12px' }}>
                                <div className="task-table-title" title={task.title || task.name || 'Untitled'} style={{ fontWeight: 600, fontSize: isMobile ? '13px' : '14px' }}>
                                  {task.title || task.name || 'Untitled'}
                                </div>
                                {meetingCodeFromTask(task) && !['completed', 'cancelled'].includes(String(task.status || '').toLowerCase()) && (
                                  <button
                                    type="button"
                                    style={meetingJoinButtonStyle}
                                    onClick={(event) => { event.stopPropagation(); navigate(`/ciisUser/meet/${meetingCodeFromTask(task)}`); }}
                                  >
                                    🎥 Join meeting
                                  </button>
                                )}
                                {isMobile && (
                                  <div style={{ fontSize: '12px', color: '#666', marginTop: '4px' }}>
                                    {(task.description || '').length > 50 
                                      ? (task.description || '').substring(0, 50) + '...' 
                                      : task.description || ''}
                                  </div>
                                )}
                                {isMobile && Array.isArray(task.checkpoints) && task.checkpoints.length > 0 && (
                                  <div className="task-checkpoint-progress">
                                    {task.checkpoints.filter(item => item.completed).length}/{task.checkpoints.length} checkpoints
                                  </div>
                                )}
                                {Boolean(task.isRecurring || (task.repeatPattern && task.repeatPattern !== 'none')) && (
                                  <div className="task-checkpoint-progress" style={{ color: '#15803d', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px' }}>
                                    {task.isRecurringPreview && (
                                      <span style={{ background: '#ede9fe', color: '#5b21b6', padding: '2px 7px', borderRadius: '999px', fontSize: '10px', fontWeight: 700 }}>
                                        Scheduled Repeat
                                      </span>
                                    )}
                                    <span>Repeat until {formatDateInputValue(task.recurrenceEndDate) || 'not set'}</span>
                                    {(taskSource === 'self' || task.taskFor === 'self' || String(task.createdBy?._id || task.createdBy) === String(userId)) && (
                                      <button
                                        type="button"
                                        className="user-create-task-action-button"
                                        title="Stop repeat"
                                        onClick={(event) => {
                                          event.stopPropagation();
                                          handleStopRecurringTask(task);
                                        }}
                                        style={{ marginLeft: '4px', color: '#b91c1c' }}
                                      >
                                        <FiSlash size={12} />
                                      </button>
                                    )}
                                  </div>
                                )}
                              </td>
                              {!isMobile && (
                                <td className="tm-col-desc" style={{ padding: '12px', maxWidth: '200px' }}>
                                  <div title={task.description || task.name || '-'} style={{ fontSize: '14px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                    {task.description || task.name || '-'}
                                  </div>
                                </td>
                              )}
                              <td style={{ padding: isMobile ? '6px 6px' : '8px 8px', width: '165px', minWidth: '165px' }}>
                                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '3px' }}>
                                  <div style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '5px',
                                    fontSize: '12px',
                                    fontWeight: shouldHighlightOverdue ? 600 : 500,
                                    color: shouldHighlightOverdue ? '#dc2626' : '#1e293b',
                                    whiteSpace: 'nowrap',
                                    lineHeight: 1.2
                                  }}>
                                    <FiCalendar size={12} style={{ flexShrink: 0, color: shouldHighlightOverdue ? '#dc2626' : '#64748b' }} />
                                    <span>{formatDueDateOnly(dueDate)}</span>
                                  </div>
                                  {formatDueTimeOnly(dueDate) && (
                                    <div style={{
                                      display: 'flex',
                                      alignItems: 'center',
                                      gap: '5px',
                                      fontSize: '11px',
                                      color: '#64748b',
                                      fontWeight: 500,
                                      whiteSpace: 'nowrap',
                                      lineHeight: 1.2
                                    }}>
                                      <FiClock size={12} style={{ flexShrink: 0, color: '#94a3b8' }} />
                                      <span>{formatDueTimeOnly(dueDate)}</span>
                                    </div>
                                  )}
                                  {!['completed', 'cancelled'].includes(normalizeStatus(displayedStatus)) && (() => {
                                    const countdown = getRemainingCountdown(dueDate, liveNow);
                                    if (!countdown) return null;
                                    return (
                                      <div style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '3px',
                                        padding: '2px 6px',
                                        borderRadius: '4px',
                                        fontSize: '9.5px',
                                        fontWeight: 600,
                                        lineHeight: 1.2,
                                        marginTop: '2px',
                                        whiteSpace: 'nowrap',
                                        boxSizing: 'border-box',
                                        width: 'fit-content',
                                        backgroundColor: countdown.bg,
                                        color: countdown.color,
                                        border: `1px solid ${countdown.border}`
                                      }}>
                                        <FiClock size={9} style={{ flexShrink: 0 }} />
                                        <span style={{ whiteSpace: 'nowrap' }}>{countdown.text}</span>
                                      </div>
                                    );
                                  })()}
                                  {myExtensionByTarget[getTaskExtensionKey(task)] && (
                                    <div style={{ marginTop: '3px' }}>
                                      <ExtensionStatusPill request={myExtensionByTarget[getTaskExtensionKey(task)]} compact />
                                    </div>
                                  )}
                                </div>
                              </td>
                              <td style={{ padding: isMobile ? '8px' : '12px' }}>
                                <PriorityChip priority={priority} />
                              </td>
                              <td style={{ padding: isMobile ? '8px' : '12px' }}>
                                {taskViewMode === 'assigned' ? (
                                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                      <span style={{ fontSize: '11px', color: '#666', fontWeight: 600 }}>User:</span>
                                      <StatusChip status={displayedStatus} label={displayedStatus} />
                                    </div>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                      <span style={{ fontSize: '11px', color: '#666', fontWeight: 600 }}>Admin:</span>
                                      <StatusChip status={typeof task.creatorStatus === 'object' ? (task.creatorStatus?.status || 'pending') : (task.creatorStatus || 'pending')} label={typeof task.creatorStatus === 'object' ? (task.creatorStatus?.status || 'pending') : (task.creatorStatus || 'pending')} />
                                    </div>
                                  </div>
                                ) : (
                                  <StatusChip status={displayedStatus} label={displayedStatus} />
                                )}
                              </td>
                              <td style={{ padding: isMobile ? '8px' : '12px', minWidth: '130px' }}>
                                {Array.isArray(task.checkpoints) && task.checkpoints.length > 0 ? (
                                  <div className="task-checkpoint-progress">
                                    {task.checkpoints.filter(item => item.completed).length}/{task.checkpoints.length} checkpoints
                                  </div>
                                ) : (
                                  <span className="task-checkpoint-empty">No checkpoints</span>
                                )}
                              </td>
                              
                              {(taskViewMode === 'client' || taskViewMode === 'project' || taskViewMode === 'all') && (
                                <td style={{ padding: isMobile ? '8px' : '12px' }}>
                                  <div style={{ 
                                    color: '#1976d2'
                                  }}>
                                    <div style={{ 
                                      display: 'flex', 
                                      alignItems: 'center', 
                                      gap: '4px'
                                    }}>
                                      {taskSource === 'project' ? <FiTarget size={12} /> : taskSource === 'self' ? <FiUser size={12} /> : <FiUsers size={12} />}
                                      {taskSource === 'client' ? clientName : taskSource === 'project' ? `Project: ${task.projectName || 'Project Task'}` : taskSource === 'self' ? 'Personal' : 'Assigned'}
                                    </div>
                                    {taskSource === 'client' && task.service && (
                                      <div className="user-create-task-service-chip">Service: {task.service}</div>
                                    )}
                                    {taskSource === 'project' && (
                                      <div style={{
                                        color: '#64748b',
                                        fontSize: '12px',
                                        marginTop: '4px',
                                        lineHeight: 1.35
                                      }}>
                                        {getProjectAssignmentDisplay(task)}
                                      </div>
                                    )}
                                  </div>
                                </td>
                              )}
                              
                              <td style={{ padding: isMobile ? '8px' : '12px' }}>
                                {attachment && (
                                  attachmentIsImage ? (
                                    <button
                                      type="button"
                                      onClick={() => setZoomImage(attachmentUrl)}
                                      style={{
                                        border: '1px solid #dbe4ff',
                                        background: '#f8fbff',
                                        padding: 0,
                                        borderRadius: '6px',
                                        overflow: 'hidden',
                                        cursor: 'pointer',
                                        width: '56px',
                                        height: '42px'
                                      }}
                                      title={attachmentName}
                                    >
                                      <img
                                        src={attachmentUrl}
                                        alt={attachmentName}
                                        style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                                      />
                                    </button>
                                  ) : (
                                    <a
                                      className="user-create-task-action-button"
                                      href={attachmentUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      title={attachmentName}
                                    >
                                      <FiFileText size={isMobile ? 14 : 16} />
                                    </a>
                                  )
                                )}
                              </td>

                              <td style={{ padding: isMobile ? '8px' : '12px' }}>
                                <div className="user-create-task-action-buttons">
                                  {canRequestExtensionForTask(task) && (() => {
                                    const extReq = myExtensionByTarget[getTaskExtensionKey(task)];
                                    if (extReq?.status === 'pending') return null;
                                    return (
                                      <button
                                        type="button"
                                        className="user-create-task-action-button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          openExtensionModal(task);
                                        }}
                                        title="Request Due Date Extension"
                                      >
                                        <FiCalendar size={isMobile ? 14 : 16} />
                                      </button>
                                    );
                                  })()}
                                  <button 
                                    className={`user-create-task-action-button task-reminder-action-btn ${task.reminderSettings?.enabled ? 'active-reminder' : ''}`}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      openTaskReminderModal(task);
                                    }}
                                    title={task.reminderSettings?.enabled ? "Reminder Active - Click to edit" : "Set Reminder"}
                                  >
                                    <FiBell size={isMobile ? 14 : 16} />
                                    {task.reminderSettings?.enabled && <span className="reminder-dot-badge" />}
                                  </button>
                                  <button 
                                    className="user-create-task-action-button"
                                    onClick={() => fetchTaskRemarks(taskSource === 'project' ? task : (task._sourceTaskId || task._id), taskSource)}
                                    title="View Remarks"
                                  >
                                    <FiMessageSquare size={isMobile ? 14 : 16} />
                                  </button>

                                  <button 
                                    className="user-create-task-action-button"
                                    onClick={() => fetchActivityLogs(taskSource === 'project' ? task : (task._sourceTaskId || task._id), taskSource, false, task)}
                                    title="Activity Logs"
                                  >
                                    <FiActivity size={isMobile ? 14 : 16} />
                                  </button>

                                  {attachment && !attachmentIsImage && (
                                    <button
                                      type="button"
                                      className="user-create-task-action-button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        void downloadTaskAttachment(attachment);
                                      }}
                                      title="Download Files"
                                      aria-label="Download Files"
                                    >
                                      <FiDownload size={isMobile ? 14 : 16} />
                                    </button>
                                  )}
                                </div>
                              </td>
                              <td style={{ padding: isMobile ? '8px' : '10px 12px', width: '165px', minWidth: '165px' }}>
                                <DownwardStatusSelect
                                  value={displayedSelectValue}
                                  options={displayStatusOptions}
                                  placeholder={isOnHoldActionSelect ? 'Change Status' : 'Select Status'}
                                  disabled={Boolean(task.isRecurringPreview) || taskIsOverdue || hasOverdueStatus(task, status) || savingTaskIds.has(`${taskSource}:${task._id || task.id}`)}
                                  title={task.isRecurringPreview ? 'Scheduled repeat task — updates once created on this date' : (taskIsOverdue || hasOverdueStatus(task, status) ? OVERDUE_STATUS_MESSAGE : 'Change Status')}
                                  isOverdue={taskIsOverdue}
                                  minWidth={isMobile ? '120px' : '140px'}
                                  onChange={(selectedStatus) => {
                                    handleTaskStatusSelection(task, selectedStatus, taskSource);
                                  }}
                                />
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              ));
            })()
          )}

          {allTasksPagination.total > allTasksPagination.limit && (
            <div className="user-create-task-pagination">
              <button
                className="user-create-task-button user-create-task-button-outlined"
                disabled={!allTasksPagination.hasPrev}
                onClick={() => fetchAllTasks(Math.max(1, allTasksPagination.page - 1))}
              >
                Previous
              </button>
              <div className="user-create-task-pagination-info">
                Page {allTasksPagination.page} of {allTasksPagination.pages} • {allTasksPagination.total} tasks
              </div>
              <button
                className="user-create-task-button user-create-task-button-outlined"
                disabled={!allTasksPagination.hasNext}
                onClick={() => fetchAllTasks(allTasksPagination.page + 1)}
              >
                Next
              </button>
            </div>
          )}
        </div>
      </div>

      
      {openDialog && (
        <div className="user-create-task-dialog-overlay personal-task-overlay">
        <div className={`user-create-task-dialog personal-task-dialog ${isMobile ? 'mobile-dialog' : ''}`} style={{ 
          maxWidth: isMobile ? '95%' : isTablet ? '550px' : '600px',
          width: isMobile ? '95%' : 'auto'
        }}>
          <div className="user-create-task-dialog-title">
            <div className="personal-task-heading">
              <span className="personal-task-heading-icon"><FiFileText /></span>
              <div>
                <div className="personal-task-heading-text">Create Personal Task</div>
                <div className="personal-task-heading-subtitle">
                  This task will be automatically assigned to you ({userName})
                </div>
              </div>
            </div>
            <button type="button" className="personal-task-close" onClick={() => setOpenDialog(false)} aria-label="Close dialog"><FiX /></button>
          </div>
          
          <div className="user-create-task-dialog-content" ref={personalTaskContentRef}>
            <div className="user-create-task-flex user-create-task-flex-column user-create-task-gap-3">
              <div className="user-create-task-alert info personal-task-info">
                <FiInfo /> <span>This task will be automatically assigned to you ({userName})</span>
              </div>

              <div className="user-create-task-form-control">
                <label>Task Title *</label>
                <input
                  type="text"
                  className="user-create-task-input"
                  placeholder="Enter a descriptive task title"
                  value={newTask.title}
                  onChange={(e) => setNewTask({ ...newTask, title: e.target.value })}
                />
              </div>

              <div className="user-create-task-form-control">
                <label>Description *</label>
                <textarea
                  className="user-create-task-input"
                  rows={isMobile ? 3 : 4}
                  placeholder="Provide detailed description of the task..."
                  value={newTask.description}
                  onChange={(e) => setNewTask({ ...newTask, description: e.target.value })}
                />
              </div>

              <div className={`user-create-task-flex ${isMobile ? 'user-create-task-flex-column' : 'user-create-task-gap-2'}`}>
                <div className="user-create-task-form-control" style={{ flex: 1 }}>
                  <label>Due Date & Time *</label>
                  <input
                    type="datetime-local"
                    className="user-create-task-input"
                    value={newTask.dueDateTime || ''}
                    onChange={(e) => {
                      const value = e.target.value;
                      let formattedValue = value;
                      if (value && value.includes('T') && value.split(':').length === 2) {
                        formattedValue = `${value}:00`;
                      }
                      if (newTask.repeatPattern !== 'none' && userShiftWindow?.end) {
                        formattedValue = normalizeDateTimeToShiftTime(formattedValue, userShiftWindow.end);
                      }
                      setNewTask({ ...newTask, dueDateTime: formattedValue });
                    }}
                    min={new Date().toISOString().slice(0, 16)}
                  />
                  {newTask.repeatPattern !== 'none' && (
                    <div className="personal-task-recurring-helper personal-task-shift-note">
                      Recurring tasks will use your shift window {formatShiftTimeLabel(userShiftWindow?.start)} - {formatShiftTimeLabel(userShiftWindow?.end, 'shift end')}.
                    </div>
                  )}
                </div>

                <div className="user-create-task-form-control" style={{ flex: 1 }}>
                  <label>Priority</label>
                  <div className={`personal-task-priority-select ${priorityMenuOpen ? 'is-open' : ''}`}>
                    <button
                      type="button"
                      className="personal-task-priority-trigger"
                      onClick={() => setPriorityMenuOpen(open => !open)}
                      aria-haspopup="listbox"
                      aria-expanded={priorityMenuOpen}
                    >
                      <FiFlag className={`priority-flag ${newTask.priority}`} />
                      <span>{newTask.priority.charAt(0).toUpperCase() + newTask.priority.slice(1)}</span>
                      <span className="priority-chevron">⌄</span>
                    </button>
                    {priorityMenuOpen && (
                      <div className="personal-task-priority-menu" role="listbox">
                        {[
                          { value: 'low', label: 'Low', description: 'Low priority task' },
                          { value: 'medium', label: 'Medium', description: 'Medium priority task' },
                          { value: 'high', label: 'High', description: 'High priority task' }
                        ].map(option => (
                          <button
                            type="button"
                            role="option"
                            aria-selected={newTask.priority === option.value}
                            className={`personal-task-priority-option ${newTask.priority === option.value ? 'selected' : ''}`}
                            key={option.value}
                            onClick={() => {
                              setNewTask({ ...newTask, priority: option.value });
                              setPriorityMenuOpen(false);
                            }}
                          >
                            <span className={`priority-option-icon ${option.value}`}><FiFlag /></span>
                            <span className="priority-option-copy"><strong>{option.label}</strong><small>{option.description}</small></span>
                            {newTask.priority === option.value && <FiCheck className="priority-option-check" />}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {renderReminderSettings(
                newTask.reminderSettings,
                newTask.dueDateTime,
                (nextSettings) => setNewTask(prev => ({ ...prev, reminderSettings: nextSettings }))
              )}

              <div className="user-create-task-form-control">
                <label>Priority Days</label>
                <input
                  type="number"
                  className="user-create-task-input"
                  placeholder="Enter priority days"
                  value={newTask.priorityDays}
                  onChange={(e) => setNewTask({ ...newTask, priorityDays: e.target.value })}
                />
              </div>

              <div className="user-create-task-form-control personal-task-recurring-section">
                <div className="personal-task-recurring-header">
                  <div>
                    <label>Repeat Task</label>
                    <div className="personal-task-recurring-note">
                      Set how this personal task should auto-create itself later.
                    </div>
                  </div>
                  <span className={`personal-task-recurring-badge repeat-${newTask.repeatPattern || 'none'}`}>
                    {repeatPatternLabels[newTask.repeatPattern] || 'No repeat'}
                  </span>
                </div>

                <div className="personal-task-recurring-grid">
                  <div className="user-create-task-form-control personal-task-recurring-control">
                    <select
                      className="user-create-task-select"
                      value={newTask.repeatPattern}
                      onChange={(e) => updateRepeatPattern(e.target.value)}
                    >
                      <option value="none">No Repeat</option>
                      <option value="daily">Repeat Task</option>
                    </select>
                    <div className="personal-task-recurring-helper">
                      {repeatPatternDescriptions[newTask.repeatPattern] || repeatPatternDescriptions.none}
                    </div>
                  </div>

                  <div className="personal-task-recurring-summary">
                    <div className="personal-task-recurring-summary-label">Current Setup</div>
                    <div className="personal-task-recurring-summary-value">
                      {newTask.repeatPattern === 'daily'
                        ? `${repeatPatternLabels[newTask.repeatPattern] || 'No repeat'}${newTask.repeatDays?.length ? ` on ${newTask.repeatDays.map(day => day.slice(0, 3).toUpperCase()).join(', ')}` : ''}`
                        : (repeatPatternLabels[newTask.repeatPattern] || 'No repeat')}
                    </div>
                    <div className="personal-task-recurring-summary-text">
                      Auto-created tasks keep the same due time as the source task. Tasks will not repeat on days when you are marked absent.
                    </div>
                  </div>
                </div>

                {newTask.repeatPattern !== 'none' && (
                  <div className="user-create-task-form-control">
                    <label>Repeat End Date *</label>
                    <input
                      type="date"
                      className="user-create-task-input"
                      value={formatDateInputValue(newTask.recurrenceEndDate)}
                      min={(newTask.dueDateTime || new Date().toISOString()).slice(0, 10)}
                      max={formatDateInputValue(getMaxRepeatEndDate(newTask.dueDateTime || new Date()))}
                      onChange={(e) => setNewTask({ ...newTask, recurrenceEndDate: e.target.value })}
                    />
                  </div>
                )}

                {newTask.repeatPattern === 'daily' && (
                  <div className="personal-task-week-days">
                    <div className="personal-task-week-days-label">
                      Select Days
                    </div>
                    <div className="personal-task-week-grid">
                      {recurringRepeatDays.map(day => (
                        <button
                          key={day.value}
                          type="button"
                          className={`personal-task-week-chip ${newTask.repeatDays?.includes(day.value) ? 'selected' : ''}`}
                          onClick={() => toggleRepeatDay(day.value)}
                        >
                          {day.label}
                        </button>
                      ))}
                    </div>
                    <div className="personal-task-recurring-helper">
                      Pick one or more weekdays. If you leave them blank, Repeat Task runs every day.
                    </div>
                  </div>
                )}
              </div>

              <div className="user-create-task-form-control">
                <div className="task-checkpoint-header">
                  <label>Checkpoints (Optional)</label>
                  <button type="button" className="task-checkpoint-add" onClick={addPersonalCheckpoint}>
                    <FiPlus size={14} /> Add
                  </button>
                </div>
                {(newTask.checkpoints || []).length > 0 && (
                  <div className="task-checkpoint-input-list">
                    {newTask.checkpoints.map((checkpoint, index) => (
                      <div className="task-checkpoint-input-row" key={`personal-checkpoint-${index}`}>
                        <FiCheckSquare size={16} />
                        <input
                          className="user-create-task-input"
                          value={checkpoint.title}
                          placeholder={`Checkpoint ${index + 1}`}
                          onChange={(event) => updatePersonalCheckpoint(index, event.target.value)}
                        />
                        <button type="button" className="task-checkpoint-remove" onClick={() => removePersonalCheckpoint(index)} aria-label="Remove checkpoint">
                          <FiX size={16} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <div style={{ marginBottom: '8px', fontWeight: 600, fontSize: isMobile ? '14px' : '16px' }}>Attachments (Optional)</div>

                {selectedTaskFiles.length > 0 && (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '10px',
                      padding: '10px',
                      marginBottom: '10px',
                      border: '1px solid #c7d2fe',
                      borderRadius: '8px',
                      background: '#eef2ff',
                    }}
                  >
                    <div style={{ display: 'flex', gap: '6px', flexShrink: 0 }}>
                      {filePreviews.slice(0, 3).map(({ file, url, isImage }, index) => (
                        <div
                          key={`${file.name}-${file.lastModified}-${index}`}
                          title={file.name}
                          style={{
                            width: '40px',
                            height: '40px',
                            borderRadius: '6px',
                            overflow: 'hidden',
                            background: '#fff',
                            border: '1px solid #cbd5e1',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          {isImage ? (
                            <img
                              src={url}
                              alt={file.name}
                              style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                            />
                          ) : (
                            <FiFileText size={18} />
                          )}
                        </div>
                      ))}
                    </div>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontWeight: 600, fontSize: '13px', color: '#1e293b' }}>
                        {selectedTaskFiles.length} file{selectedTaskFiles.length !== 1 ? 's' : ''} selected
                      </div>
                      <div
                        title={selectedTaskFiles.map(file => file.name).join(', ')}
                        style={{
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                          fontSize: '12px',
                          color: '#475569',
                        }}
                      >
                        {selectedTaskFiles.map(file => file.name).join(', ')}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="user-create-task-button user-create-task-button-outlined"
                      onClick={() => setNewTask(prev => ({ ...prev, files: [] }))}
                      style={{ padding: '6px 8px', color: '#dc2626', flexShrink: 0 }}
                      title="Remove selected files"
                    >
                      <FiX />
                    </button>
                  </div>
                )}
                
                <div className={`user-create-task-flex ${isMobile ? 'user-create-task-flex-column user-create-task-gap-2' : 'user-create-task-gap-2'}`}>
                  <label
                    htmlFor="file-upload"
                    className="user-create-task-button user-create-task-button-outlined"
                    style={{
                      flex: 1,
                      padding: isMobile ? '10px' : '12px',
                      minWidth: 0,
                      cursor: 'pointer',
                      justifyContent: selectedTaskFiles.length > 0 ? 'flex-start' : 'center',
                    }}
                  >
                    {selectedTaskFiles.length > 0 ? (
                      <>
                        <span
                          style={{
                            width: '26px',
                            height: '26px',
                            borderRadius: '6px',
                            overflow: 'hidden',
                            background: '#eef2ff',
                            border: '1px solid #c7d2fe',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                          }}
                        >
                          {filePreviews[0]?.isImage ? (
                            <img
                              src={filePreviews[0].url}
                              alt={selectedTaskFiles[0].name}
                              style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                            />
                          ) : (
                            <FiFileText size={14} />
                          )}
                        </span>
                        <span
                          title={selectedTaskFiles.map(file => file.name).join(', ')}
                          style={{
                            minWidth: 0,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                            textAlign: 'left',
                          }}
                        >
                          {selectedTaskFiles[0].name}
                          {selectedTaskFiles.length > 1 ? ` +${selectedTaskFiles.length - 1}` : ''}
                        </span>
                      </>
                    ) : (
                      <span className="personal-task-attachment-content">
                        <span className="personal-task-attachment-icon"><FiFileText /></span>
                        <span><strong>{isMobile ? 'Upload' : 'Upload Files'}</strong><small>Drag & drop or click to upload</small></span>
                      </span>
                    )}
                    <input
                      ref={fileUploadInputRef}
                      id="file-upload"
                      type="file"
                      multiple
                      style={{ display: 'none' }}
                      onChange={handleTaskFileSelect}
                    />
                  </label>

                  <button
                    className={`user-create-task-button ${isRecording ? 'user-create-task-button-contained' : 'user-create-task-button-outlined'}`}
                    onClick={isRecording ? stopRecording : startRecording}
                    type="button"
                    style={{ 
                      flex: 1,
                      padding: isMobile ? '10px' : '12px',
                      backgroundColor: isRecording ? '#f44336' : undefined,
                      borderColor: isRecording ? '#f44336' : undefined
                    }}
                  >
                    <span className="personal-task-attachment-content">
                      <span className="personal-task-attachment-icon"><FiMic /></span>
                      <span><strong>{isRecording ? "Stop" : (isMobile ? "Record" : "Record Voice")}</strong><small>{isRecording ? 'Recording in progress' : 'Record a voice note'}</small></span>
                    </span>
                  </button>
                </div>

                {filePreviews.length > 0 && (
                  <div
                    className="user-create-task-paper"
                    style={{ marginTop: '12px', padding: isMobile ? '12px' : '16px' }}
                  >
                    <div style={{ display: 'grid', gap: '10px' }}>
                      {filePreviews.map(({ file, url, isImage, isPdf, isAudio, isVideo }, index) => (
                        <div
                          key={`${file.name}-${file.lastModified}-${index}`}
                          style={{
                            display: 'grid',
                            gridTemplateColumns: isMobile ? '56px minmax(0, 1fr) auto' : '56px minmax(0, 1fr) auto auto',
                            alignItems: 'center',
                            gap: '10px',
                            padding: '10px',
                            border: '1px solid #e2e8f0',
                            borderRadius: '8px',
                            background: '#fff',
                          }}
                        >
                          {isImage ? (
                            <img
                              src={url}
                              alt={file.name}
                              style={{ width: '56px', height: '56px', objectFit: 'cover', borderRadius: '6px' }}
                            />
                          ) : (
                            <div
                              style={{
                                width: '56px',
                                height: '56px',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                borderRadius: '6px',
                                background: '#f1f5f9',
                              }}
                            >
                              <FiFileText size={24} />
                            </div>
                          )}

                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div
                              title={file.name}
                              style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 600 }}
                            >
                              {file.name}
                            </div>
                            <div style={{ marginTop: '3px', color: '#64748b', fontSize: '12px' }}>
                              {formatFileSize(file.size)}
                            </div>
                          </div>

                          <a
                            href={url}
                            target="_blank"
                            rel="noreferrer"
                            className="user-create-task-button user-create-task-button-outlined"
                            style={{ padding: '8px 10px', textDecoration: 'none', gridColumn: isMobile ? '1 / 3' : 'auto' }}
                            title="Preview file"
                          >
                            <FiZoomIn /> {!isMobile && 'Preview'}
                          </a>
                          <button
                            type="button"
                            className="user-create-task-button user-create-task-button-outlined"
                            onClick={() => removeSelectedFile(index)}
                            style={{ padding: '8px 10px', color: '#dc2626' }}
                            title="Remove file"
                          >
                            <FiTrash2 />
                          </button>

                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {isRecording && (
                  <div
                    className="user-create-task-alert info"
                    style={{ marginTop: '12px', padding: isMobile ? '10px' : '12px' }}
                  >
                    <FiMic /> Recording in progress... Press Stop to preview your voice note.
                  </div>
                )}

                {!isRecording && voicePreviewUrl && (
                  <div
                    className="user-create-task-paper"
                    style={{ marginTop: '12px', padding: isMobile ? '12px' : '16px' }}
                  >
                    <div style={{ marginBottom: '10px', fontWeight: 600 }}>
                      Voice Note Preview
                    </div>
                    <audio
                      controls
                      preload="metadata"
                      src={voicePreviewUrl}
                      style={{ width: '100%', display: 'block' }}
                    >
                      Your browser does not support audio playback.
                    </audio>
                    <button
                      type="button"
                      className="user-create-task-button user-create-task-button-outlined"
                      onClick={() => setNewTask(prev => ({ ...prev, voiceNote: null }))}
                      style={{ marginTop: '10px', padding: isMobile ? '8px 10px' : '9px 12px' }}
                    >
                      <FiTrash2 /> Remove Voice Note
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="user-create-task-dialog-actions">
            <button
              className="user-create-task-button user-create-task-button-outlined"
              onClick={() => setOpenDialog(false)}
              style={{ padding: isMobile ? '8px 12px' : '10px 16px' }}
            >
              Cancel
            </button>

            <button
              className="user-create-task-button user-create-task-button-contained"
              onClick={handleCreateTask}
              disabled={!newTask.title || !newTask.description || !newTask.dueDateTime || isCreatingTask || isRecording}
              style={{ padding: isMobile ? '8px 12px' : '10px 16px' }}
            >
              {isCreatingTask ? (
                'Creating...'
              ) : (
                <>
                  <FiCheck size={isMobile ? 14 : 16} />
                  {isMobile ? 'Create' : 'Create Task'}
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    )}

      {/* Task Details Modal */}
      {selectedTaskDetails && (() => {
        const detailStatus = getStatusForTask(selectedTaskDetails);
        const detailDueDate = getDueDateForTask(selectedTaskDetails);
        const detailSource = getTaskSource(selectedTaskDetails);
        const detailCheckpoints = Array.isArray(selectedTaskDetails.checkpoints) ? selectedTaskDetails.checkpoints : [];
        const completedCheckpoints = detailCheckpoints.filter(item => item.completed).length;
        const detailFiles = Array.isArray(selectedTaskDetails.files) ? selectedTaskDetails.files : [];
        const detailIsOverdue = normalizeStatus(detailStatus) !== 'in-progress' &&
          isOverdue(detailDueDate, detailStatus, selectedTaskDetails);
        const checkpointUpdatesLocked = !canToggleCheckpoint(selectedTaskDetails);

        return (
          <div
            className="user-create-task-dialog-overlay task-details-overlay"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) setSelectedTaskDetails(null);
            }}
          >
            <div className="user-create-task-dialog task-details-modal" onMouseDown={(event) => event.stopPropagation()}>
              <div className="user-create-task-dialog-title task-details-modal-header">
                <div className="task-details-heading">
                  <span className="task-details-heading-icon"><FiFileText /></span>
                  <div>
                    <div className="task-details-eyebrow">Task</div>
                    <div>Task Details</div>
                  </div>
                </div>
                <button type="button" className="personal-task-close" onClick={() => setSelectedTaskDetails(null)} aria-label="Close task details">
                  <FiX />
                </button>
              </div>

              <div className="task-details-modal-content">
                <div className="task-details-badges">
                  <StatusChip status={detailIsOverdue ? 'overdue' : detailStatus} label={detailIsOverdue ? 'overdue' : detailStatus} />
                  <PriorityChip priority={selectedTaskDetails.priority || 'medium'} />
                </div>

                <div className="task-details-description task-details-title-card">
                  <span>Title</span>
                  <p>{selectedTaskDetails.title || selectedTaskDetails.name || 'Untitled Task'}</p>
                </div>

                <div className="task-details-description">
                  <span>Description</span>
                  <p>{selectedTaskDetails.description || 'No description provided.'}</p>
                </div>

                <div className="task-details-description task-details-reminder-section">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}><FiBell /> Reminder settings</span>
                    <button
                      type="button"
                      className="user-create-task-button user-create-task-button-outlined"
                      style={{ padding: '4px 10px', fontSize: '12px' }}
                      onClick={() => openTaskReminderModal(selectedTaskDetails)}
                    >
                      <FiBell size={12} /> {selectedTaskDetails.reminderSettings?.enabled ? 'Edit Reminder' : 'Set Reminder'}
                    </button>
                  </div>
                  {selectedTaskDetails.reminderSettings?.enabled ? (
                    <div style={{ marginTop: '8px', fontSize: '13px', color: '#166534', background: '#f0fdf4', padding: '8px 12px', borderRadius: '6px' }}>
                      🔔 <strong>Active:</strong> {formatActiveReminderLabels(selectedTaskDetails.reminderSettings)}
                    </div>
                  ) : (
                    <p style={{ margin: '4px 0 0', color: '#6b7280', fontSize: '13px' }}>Reminder is OFF</p>
                  )}
                </div>

                <div className="task-details-grid">
                  <div>
                    <FiCalendar />
                    <span>Due Date</span>
                    <strong>{formatDueDateTime(detailDueDate)}</strong>
                  </div>
                  <div><FiUser /><span>Task Type</span><strong>{detailSource === 'self' ? 'Personal' : detailSource === 'client' ? 'Client Task' : detailSource === 'project' ? 'Project Task' : 'Assigned Task'}</strong></div>
                  <div><FiCheckSquare /><span>Checkpoints</span><strong>{completedCheckpoints}/{detailCheckpoints.length}</strong></div>
                  <div><FiPaperclip /><span>Files</span><strong>{detailFiles.length}</strong></div>
                </div>

                {(() => {
                  const extReq = myExtensionByTarget[getTaskExtensionKey(selectedTaskDetails)];
                  const canRequest = canRequestExtensionForTask(selectedTaskDetails);
                  if (!extReq && !canRequest) return null;
                  return (
                    <div className="task-details-description task-details-extension-section">
                      <div className="task-details-extension-header">
                        <span className="task-details-extension-title">
                          <FiCalendar size={13} /> Due Date Extension
                        </span>
                        {canRequest && extReq?.status !== 'pending' && (
                          <button
                            type="button"
                            className="user-create-task-button user-create-task-button-outlined"
                            style={{ padding: '4px 10px', fontSize: '12px' }}
                            onClick={() => openExtensionModal(selectedTaskDetails)}
                          >
                            <FiCalendar size={12} /> {extReq ? 'Request Again' : 'Extend Date'}
                          </button>
                        )}
                      </div>
                      {extReq ? (
                        <ExtensionStatusNote request={extReq} />
                      ) : (
                        <p style={{ margin: '4px 0 0', color: '#6b7280', fontSize: '13px' }}>
                          No extension requested yet
                        </p>
                      )}
                    </div>
                  );
                })()}

                {Boolean(selectedTaskDetails.isRecurring || (selectedTaskDetails.repeatPattern && selectedTaskDetails.repeatPattern !== 'none')) && (
                  <div className="task-details-info-row">
                    <span>Repeat Ends</span>
                    <strong>{formatDateInputValue(selectedTaskDetails.recurrenceEndDate) || 'Not set'}</strong>
                    {(detailSource === 'self' || selectedTaskDetails.taskFor === 'self' || String(selectedTaskDetails.createdBy?._id || selectedTaskDetails.createdBy) === String(userId)) && (
                      <button
                        type="button"
                        className="user-create-task-button user-create-task-button-outlined"
                        onClick={() => handleStopRecurringTask(selectedTaskDetails)}
                      >
                        <FiSlash /> Stop Repeat
                      </button>
                    )}
                  </div>
                )}

                {detailSource === 'client' && (
                  <div className="task-details-info-row"><span>Client</span><strong>{getClientNameFromTask(selectedTaskDetails) || 'Not specified'}</strong></div>
                )}
                {detailSource === 'client' && (
                  <div className="task-details-info-row"><span>Service</span><strong>{selectedTaskDetails.service || 'Not specified'}</strong></div>
                )}
                {detailSource === 'project' && (
                  <div className="task-details-info-row"><span>Project</span><strong>{selectedTaskDetails.projectName || 'Not specified'}</strong></div>
                )}

                {normalizeStatus(detailStatus) === 'in-progress' && (
                  <form
                    className="task-details-add-checkpoint"
                    onSubmit={(event) => {
                      event.preventDefault();
                      handleAddCheckpoint(selectedTaskDetails);
                    }}
                  >
                    <div className="task-details-add-checkpoint-heading">
                      <div>
                        <div className="task-details-section-title">Add Checkpoint</div>
                        <small>Break this task into a clear, trackable step.</small>
                      </div>
                    </div>
                    <div className="task-details-add-checkpoint-row">
                      <input
                        type="text"
                        className="user-create-task-input"
                        value={newCheckpointTitle}
                        onChange={(event) => setNewCheckpointTitle(event.target.value)}
                        placeholder="Enter checkpoint title"
                        maxLength={160}
                        autoComplete="off"
                      />
                      <button
                        type="submit"
                        className="user-create-task-button user-create-task-button-contained"
                        disabled={!newCheckpointTitle.trim() || isAddingCheckpoint}
                      >
                        <FiPlus />
                        {isAddingCheckpoint ? 'Adding...' : 'Add'}
                      </button>
                    </div>
                  </form>
                )}

                {detailCheckpoints.length > 0 && (
                  <div className="task-details-checkpoints">
                    <div className="task-details-section-title">Checkpoints</div>
                    {checkpointUpdatesLocked && <small>Checkpoints can be updated while the task is In Progress.</small>}
                    {detailCheckpoints.map(checkpoint => (
                      <div className={checkpoint.completed ? 'completed' : ''} key={checkpoint._id || checkpoint.id || checkpoint.title}>
                        <label className="task-details-checkpoint-label">
                          <input
                            type="checkbox"
                            checked={Boolean(checkpoint.completed)}
                            disabled={checkpointUpdatesLocked || Boolean(updatingCheckpointId) || !(checkpoint._id || checkpoint.id)}
                            onChange={() => handleCheckpointToggle(selectedTaskDetails, checkpoint)}
                          />
                          <span>{checkpoint.title}</span>
                        </label>
                        {normalizeStatus(detailStatus) === 'in-progress' && (
                          <button
                            type="button"
                            className="task-details-checkpoint-delete"
                            onClick={() => handleDeleteCheckpoint(selectedTaskDetails, checkpoint)}
                            disabled={deletingCheckpointId === (checkpoint._id || checkpoint.id || checkpoint.title)}
                            aria-label={`Delete checkpoint ${checkpoint.title}`}
                            title="Delete checkpoint"
                          >
                            <FiTrash2 />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="task-details-modal-actions">
                <button
                  type="button"
                  className="user-create-task-button user-create-task-button-contained"
                  onClick={() => setSelectedTaskDetails(null)}
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {calendarFilterOpen && (
        <div className="user-create-task-dialog-overlay">
          <div className={`user-create-task-dialog ${isMobile ? 'mobile-dialog' : ''}`} style={{ 
            maxWidth: isMobile ? '95%' : isTablet ? '450px' : '500px',
            width: isMobile ? '95%' : 'auto'
          }}>
            <div className="user-create-task-dialog-title">
              <div className="user-create-task-flex user-create-task-align-center user-create-task-gap-1">
                <FiCalendar />
                <div>Filter by Date</div>
              </div>
            </div>
            
            <div className="user-create-task-dialog-content">
              {isLoadingRemarks && (
                <div className="task-dialog-loading" role="status">
                  <span className="task-dialog-loading-spinner" />
                  <span>Loading remarks...</span>
                </div>
              )}
              <div className="user-create-task-flex user-create-task-flex-column user-create-task-gap-3">
                <div className="user-create-task-form-control">
                  <label>Filter By</label>
                  <select
                    className="user-create-task-select"
                    value={dateFilterType}
                    onChange={(e) => setDateFilterType(e.target.value)}
                  >
                    <option value="createdDate">Created Date</option>
                    <option value="dueDate">Due Date</option>
                  </select>
                </div>

                <div>
                  <div style={{ marginBottom: '8px', fontWeight: 600, fontSize: isMobile ? '14px' : '16px' }}>Select Specific Date</div>
                  <input
                    type="date"
                    className="user-create-task-input"
                    value={selectedDate || ''}
                    onChange={(e) => {
                      setSelectedDate(e.target.value);
                      setDateRange({ start: null, end: null });
                      setTimeFilter('all');
                    }}
                  />
                </div>

                <div>
                  <div style={{ marginBottom: '8px', fontWeight: 600, fontSize: isMobile ? '14px' : '16px' }}>Or Select Date Range</div>
                  <div className="user-create-task-flex user-create-task-gap-2">
                    <div style={{ flex: 1 }}>
                      <input
                        type="date"
                        className="user-create-task-input"
                        placeholder="Start Date"
                        value={dateRange.start || ''}
                        onChange={(e) => {
                          setSelectedDate(null);
                          setTimeFilter('all');
                          setDateRange(prev => ({ ...prev, start: e.target.value }));
                        }}
                      />
                    </div>
                    <div style={{ flex: 1 }}>
                      <input
                        type="date"
                        className="user-create-task-input"
                        placeholder="End Date"
                        value={dateRange.end || ''}
                        onChange={(e) => {
                          setSelectedDate(null);
                          setTimeFilter('all');
                          setDateRange(prev => ({ ...prev, end: e.target.value }));
                        }}
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <div style={{ marginBottom: '8px', fontWeight: 600, fontSize: isMobile ? '14px' : '16px' }}>Quick Filters</div>
                  <div className="user-create-task-flex user-create-task-gap-1 user-create-task-flex-wrap">
                    <button
                      className="user-create-task-button user-create-task-button-outlined"
                      onClick={() => {
                        const today = new Date();
                        setSelectedDate(today.toISOString().split('T')[0]);
                        setDateRange({ start: null, end: null });
                        setTimeFilter('all');
                      }}
                      style={{ padding: isMobile ? '8px 12px' : '10px 16px' }}
                    >
                      Today
                    </button>
                    <button
                      className="user-create-task-button user-create-task-button-outlined"
                      onClick={() => {
                        const tomorrow = new Date();
                        tomorrow.setDate(tomorrow.getDate() + 1);
                        setSelectedDate(tomorrow.toISOString().split('T')[0]);
                        setDateRange({ start: null, end: null });
                        setTimeFilter('all');
                      }}
                      style={{ padding: isMobile ? '8px 12px' : '10px 16px' }}
                    >
                      Tomorrow
                    </button>
                    <button
                      className="user-create-task-button user-create-task-button-outlined"
                      onClick={() => {
                        const start = new Date();
                        const end = new Date();
                        end.setDate(end.getDate() + 7);
                        setSelectedDate(null);
                        setDateRange({ 
                          start: start.toISOString().split('T')[0], 
                          end: end.toISOString().split('T')[0] 
                        });
                        setTimeFilter('all');
                      }}
                      style={{ padding: isMobile ? '8px 12px' : '10px 16px' }}
                    >
                      Next 7 Days
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <div className="user-create-task-dialog-actions">
              <button
                className="user-create-task-button user-create-task-button-outlined"
                onClick={clearDateFilter}
                style={{ padding: isMobile ? '8px 12px' : '10px 16px' }}
              >
                Clear Filter
              </button>
              <button
                className="user-create-task-button user-create-task-button-contained"
                onClick={() => setCalendarFilterOpen(false)}
                style={{ padding: isMobile ? '8px 12px' : '10px 16px' }}
              >
                Apply Filter
              </button>
            </div>
          </div>
        </div>
      )}

      
      {remarksDialog.open && (
        <div className="user-create-task-dialog-overlay remarks-dialog-overlay">
        <div className={`user-create-task-dialog task-remarks-dialog ${isMobile ? 'mobile-dialog' : ''}`} style={{ maxWidth: isMobile ? '95%' : isTablet ? '700px' : '800px', width: isMobile ? '95%' : 'auto' }}>
          <div className="user-create-task-dialog-title">
            <div className="remarks-heading">
              <span className="remarks-heading-icon"><FiMessageSquare /></span>
              <div><div>Task Remarks</div><small>Add remarks, notes or feedback related to this task.</small></div>
            </div>
            <button type="button" className="personal-task-close" onClick={() => setRemarksDialog({ open: false, taskId: null, remarks: [], source: null })}><FiX /></button>
          </div>
          
          <div className="user-create-task-dialog-content">
            <div className="user-create-task-flex user-create-task-flex-column user-create-task-gap-3">
              
              <div className="user-create-task-paper remarks-compose-card">
                <div className="user-create-task-paper-content">
                  {pendingStatusChange.status && (
                    <div className="remarks-status-change-note" role="note">
                      Changing status to <strong>{String(normalizeStatus(pendingStatusChange.status)).replace('onhold', 'on hold').replace(/-/g, ' ').replace(/\b\w/g, letter => letter.toUpperCase())}</strong>
                      {STATUS_NEEDS_REMARK.includes(normalizeStatus(pendingStatusChange.status)) ? '. Please add a remark (image optional).' : '.'}
                    </div>
                  )}
                  <div className="remarks-section-title"><i className="remarks-add-dot" aria-hidden="true" />
                    {STATUS_NEEDS_REMARK.includes(normalizeStatus(pendingStatusChange.status)) ? 'Remark (required)' : 'Add New Remark'}
                  </div>
                  
                  <textarea
                    className="user-create-task-input"
                    rows={isMobile ? 2 : 3}
                    placeholder="Enter your remark here..."
                    value={newRemark}
                    maxLength={1000}
                    onChange={(e) => setNewRemark(e.target.value)}
                    style={{ marginBottom: isMobile ? '12px' : '16px', width: '100%' }}
                  />
                  <div className="remarks-character-count">{newRemark.length}/1000</div>

                  
                  <div style={{ marginBottom: isMobile ? '12px' : '16px' }}>
                    <div className="remarks-section-title"><svg className="remarks-title-dot" viewBox="0 0 10 10" aria-hidden="true"><circle cx="5" cy="5" r="5" /></svg>
                      Attach Images (Optional)
                      {(remarksDialog.source === 'client' || taskViewMode === 'client') && (
                        <span style={{ fontSize: isMobile ? '10px' : '11px', color: '#666', marginLeft: '8px' }}>
                          (Multiple images supported)
                        </span>
                      )}
                    </div>
                    
                    <div
                      onDragOver={handleDragOver}
                      onDrop={handleDrop}
                      onClick={() => document.getElementById('remark-image-upload').click()}
                      className="remarks-upload-zone"
                      style={{
                        border: '2px dashed #ccc',
                        borderRadius: isMobile ? '6px' : '8px',
                        padding: isMobile ? '16px' : '24px',
                        textAlign: 'center',
                        backgroundColor: 'white',
                        cursor: 'pointer',
                        transition: 'all 0.3s ease'
                      }}
                    >
                      <div className="user-create-task-flex user-create-task-flex-column user-create-task-align-center user-create-task-gap-1">
                        <FiImage size={isMobile ? 24 : 32} color="#666" />
                        <div style={{ fontSize: isMobile ? '12px' : '14px', color: '#666' }}>
                          Drag and drop images here, or click to browse
                        </div>
                        <div style={{ fontSize: isMobile ? '10px' : '12px', color: '#999' }}>
                          {(remarksDialog.source === 'client' || taskViewMode === 'client')
                            ? 'Supports JPG, PNG, GIF (up to 5MB each)'
                            : 'Supports JPG, PNG, GIF (single image)'}
                        </div>
                        <button
                          type="button"
                          className="user-create-task-button user-create-task-button-outlined"
                          style={{ marginTop: '8px', padding: isMobile ? '8px 12px' : '10px 16px' }}
                          onClick={(e) => {
                            e.stopPropagation();
                            document.getElementById('remark-image-upload')?.click();
                          }}
                        >
                          <FiCamera />
                          {!isMobile && "Choose Image"}
                        </button>
                      </div>
                      
                      <input
                        id="remark-image-upload"
                        type="file"
                        accept="image/*"
                        multiple={remarksDialog.source === 'client' || taskViewMode === 'client'}
                        onChange={handleRemarkImageUpload}
                        style={{ display: 'none' }}
                      />
                    </div>

                    
                    {remarkImages.length > 0 && (
                      <div style={{ marginTop: isMobile ? '12px' : '16px' }}>
                        <div style={{ marginBottom: isMobile ? '6px' : '8px', fontWeight: 600 }}>
                          Selected Images ({remarkImages.length})
                        </div>
                        <div style={{ 
                          display: 'grid', 
                          gridTemplateColumns: 'repeat(auto-fill, minmax(80px, 1fr))', 
                          gap: isMobile ? '6px' : '8px' 
                        }}>
                          {remarkImages.map((image, index) => (
                            <div key={index} style={{ position: 'relative' }}>
                              <img
                                src={image.preview}
                                alt={`Preview ${index + 1}`}
                                style={{
                                  width: '100%',
                                  height: isMobile ? '60px' : '80px',
                                  objectFit: 'cover',
                                  borderRadius: '4px',
                                  border: '1px solid #eee'
                                }}
                                onClick={() => setZoomImage(image.preview)}
                              />
                              <button
                                style={{
                                  position: 'absolute',
                                  top: '4px',
                                  right: '4px',
                                  backgroundColor: '#f44336',
                                  color: 'white',
                                  border: 'none',
                                  borderRadius: '50%',
                                  width: isMobile ? '20px' : '24px',
                                  height: isMobile ? '20px' : '24px',
                                  cursor: 'pointer',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  fontSize: isMobile ? '12px' : '14px'
                                }}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleRemoveRemarkImage(index);
                                }}
                              >
                                <FiX size={isMobile ? 12 : 14} />
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              
              <div>
                <div className="remarks-section-title remarks-history-title"><svg className="remarks-history-dot" viewBox="0 0 10 10" aria-hidden="true"><circle cx="5" cy="5" r="5" /></svg>Remarks History</div>
                
                {remarksDialog.remarks.length > 0 ? (
                  <div className="user-create-task-flex user-create-task-flex-column user-create-task-gap-2">
                    {remarksDialog.remarks.map((remark, index) => {
                      const remarkImages = getRemarkImages(remark);

                      return (
                      <div key={index} className="user-create-task-paper remark-history-card">
                        <div className="user-create-task-paper-content">
                          <div className="user-create-task-flex user-create-task-flex-column user-create-task-gap-1.5">
                            <div className="user-create-task-flex user-create-task-justify-between user-create-task-align-center user-create-task-gap-1">
                              <div className="user-create-task-flex user-create-task-align-center user-create-task-gap-1.5">
                                <div style={{
                                  width: isMobile ? '32px' : '36px',
                                  height: isMobile ? '32px' : '36px',
                                  borderRadius: '50%',
                                  backgroundColor: '#f0f0f0',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  fontWeight: 600,
                                  fontSize: isMobile ? '14px' : '16px'
                                }}>
                                  {remark.userName?.charAt(0)?.toUpperCase() || remark.user?.name?.charAt(0)?.toUpperCase() || 'U'}
                                </div>
                                <div>
                                  <div style={{ fontWeight: 600, fontSize: isMobile ? '14px' : '16px' }}>
                                    {remark.userName || remark.user?.name || 'Unknown User'}
                                  </div>
                                  <div style={{ fontSize: isMobile ? '11px' : '12px', color: '#666' }}>
                                    {new Date(remark.createdAt).toLocaleDateString()} at {' '}
                                    {new Date(remark.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                  </div>
                                </div>
                              </div>
                            </div>

                            {remark.text && (
                              <div style={{ 
                                padding: isMobile ? '8px' : '12px',
                                backgroundColor: '#fafafa',
                                borderRadius: '4px',
                                fontSize: isMobile ? '13px' : '14px'
                              }}>
                                {remark.text}
                              </div>
                            )}

                            
                            {remarkImages.length > 0 && (
                              <div style={{ marginTop: isMobile ? '6px' : '8px' }}>
                                <div style={{ fontSize: isMobile ? '11px' : '12px', marginBottom: '4px' }}>
                                  Attached Images ({remarkImages.length}):
                                </div>
                                <div style={{ 
                                  display: 'grid', 
                                  gridTemplateColumns: 'repeat(auto-fill, minmax(100px, 1fr))', 
                                  gap: isMobile ? '6px' : '8px' 
                                }}>
                                  {remarkImages.map((imagePath, imgIndex) => {
                                    const imageUrl = getImageUrl(imagePath);
                                    
                                    return (
                                      <div 
                                        key={imgIndex}
                                        onClick={(e) => setZoomImage(e.currentTarget.querySelector('img')?.src || imageUrl)}
                                        style={{ cursor: 'pointer', position: 'relative' }}
                                      >
                                        <img
                                          src={imageUrl}
                                          alt={`Remark image ${imgIndex + 1}`}
                                          style={{
                                            width: '100%',
                                            height: '100px',
                                            objectFit: 'cover',
                                            borderRadius: '4px',
                                            border: '1px solid #eee'
                                          }}
                                          onError={(e) => {
                                            const alternativeUrls = getImageUrlCandidates(imageUrl);
                                            // onError fires once per failed URL, so keep the position on the element.
                                            const tryNextUrl = () => {
                                              const nextIndex = Number(e.target.dataset.fallbackIndex || 0) + 1;
                                              if (nextIndex < alternativeUrls.length) {
                                                e.target.dataset.fallbackIndex = String(nextIndex);
                                                e.target.src = alternativeUrls[nextIndex];
                                              } else {
                                                e.target.style.display = 'none';
                                                const parent = e.target.parentElement;
                                                if (parent && !parent.querySelector('.image-error-fallback')) {
                                                  const fallback = document.createElement('div');
                                                  fallback.className = 'image-error-fallback';
                                                  fallback.style.cssText = `
                                                    width: 100%;
                                                    height: 100px;
                                                    background: #fff3f3;
                                                    border: 1px solid #ffcdd2;
                                                    border-radius: 4px;
                                                    text-align: center;
                                                    color: #d32f2f;
                                                    font-size: 12px;
                                                    display: flex;
                                                    align-items: center;
                                                    justify-content: center;
                                                    flex-direction: column;
                                                    gap: 4px;
                                                  `;
                                                  fallback.innerHTML = `
                                                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                                      <circle cx="12" cy="12" r="10"></circle>
                                                      <line x1="12" y1="8" x2="12" y2="12"></line>
                                                      <line x1="12" y1="16" x2="12.01" y2="16"></line>
                                                    </svg>
                                                    <span>Image not available</span>
                                                  `;
                                                  parent.appendChild(fallback);
                                                }
                                              }
                                            };
                                            
                                            tryNextUrl();
                                          }}
                                        />
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="user-create-task-paper" style={{ textAlign: 'center', padding: isMobile ? '24px' : '32px' }}>
                    <div style={{ marginTop: isMobile ? '12px' : '16px', color: '#666', fontWeight: 600 }}>
                      No remarks yet
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
          
          
          <div className="user-create-task-dialog-actions">
            <div className="user-create-task-flex user-create-task-justify-between user-create-task-align-center" style={{ width: '100%' }}>
              <button
                className="user-create-task-button user-create-task-button-contained"
                onClick={handleSaveRemarkWithStatus}
                disabled={isUploadingRemark || isSavingRemarkStatus}
                style={{ 
                  padding: isMobile ? '8px 12px' : '10px 16px',
                  minWidth: isMobile ? '120px' : '160px',
                  marginRight: 'auto'
                }}
              >
                {isUploadingRemark || isSavingRemarkStatus ? (
                  "Saving..."
                ) : pendingStatusChange.status ? (
                  isMobile ? "Save & Update" : "Save Remark & Update Status"
                ) : (
                  <>
                    <FiMessageSquare />
                    {isMobile ? "Add Remark" : "Add Remark"}
                  </>
                )}
              </button>

              <button
                className="user-create-task-button user-create-task-button-outlined"
                onClick={() => {
                  setRemarksDialog({ open: false, taskId: null, remarks: [], source: null });
                  remarkImages.forEach(image => {
                    if (image.preview) URL.revokeObjectURL(image.preview);
                  });
                  setRemarkImages([]);
                  setNewRemark('');
                  setPendingStatusChange({ taskId: null, status: "", source: null });
                }}
                style={{ 
                  padding: isMobile ? '8px 12px' : '10px 16px',
                  marginLeft: 'auto'
                }}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      </div>
    )}

      
      {activityDialog.open && (
        <div className="user-create-task-dialog-overlay activity-logs-overlay">
          <div className={`user-create-task-dialog activity-logs-dialog ${isMobile ? 'mobile-dialog' : ''}`} style={{ 
            maxWidth: isMobile ? '95%' : isTablet ? '700px' : '800px',
            width: isMobile ? '95%' : 'auto'
          }}>
            <div className="user-create-task-dialog-title">
              <div className="activity-logs-heading">
                <span className="activity-logs-heading-icon"><FiActivity /></span>
                <div><div>Activity Logs</div><small>View recent activities and actions performed in the system.</small></div>
              </div>
              <button type="button" className="personal-task-close" onClick={() => setActivityDialog({ open: false, taskId: null })}><FiX /></button>
            </div>
            <div className="user-create-task-dialog-content">
              <CheckpointTimeSummary task={activityDialog.task} logs={activityLogs} />
              {isLoadingActivity ? (
                <div className="task-dialog-loading task-dialog-loading-centered" role="status">
                  <span className="task-dialog-loading-spinner" />
                  <span>Loading activity...</span>
                </div>
              ) : activityLogs.length > 0 ? (
                <div className="activity-logs-timeline">
                  {activityLogs.map((log, index) => (
                    <div key={log._id || index} className="user-create-task-paper activity-log-card">
                      <span className="activity-timeline-dot" />
                      <div className="user-create-task-paper-content">
                        <div className="activity-log-card-header">
                          <div className="activity-log-user">
                            <div className="activity-log-avatar">
                              {(log.userName || log.user?.name || '?').split(/\s+/).slice(0, 2).map(part => part.charAt(0).toUpperCase()).join('')}
                            </div>
                            <div className="activity-log-user-copy">
                              <strong>{log.userName || log.user?.name || 'User details unavailable'}</strong>
                              <span className={`activity-action-badge ${(log.action || '').toLowerCase().replace(/_/g, '-')}`}>
                                {formatActivityAction(log.action)}
                              </span>
                            </div>
                          </div>
                          <div className="activity-log-date">
                            {formatActivityTimestamp(log.createdAt)} <FiCalendar />
                          </div>
                        </div>
                        <div className="activity-log-description">{renderActivityDescription(log.description)}</div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div style={{ color: '#666', textAlign: 'center', padding: isMobile ? '20px' : '24px' }}>
                  No activity logs found for this task
                </div>
              )}
            </div>
            
            <div className="user-create-task-dialog-actions">
              <button
                className="user-create-task-button user-create-task-button-outlined"
                onClick={() => {
                  activityRequestRef.current += 1;
                  setActivityDialog({ open: false, taskId: null });
                }}
                style={{ padding: isMobile ? '8px 12px' : '10px 16px' }}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      
      {Boolean(zoomImage) && (
        <div className="user-create-task-dialog-overlay" onClick={() => setZoomImage(null)}>
          <div 
            onClick={(e) => e.stopPropagation()}
            style={{ 
              position: 'relative',
              maxWidth: '90vw',
              maxHeight: '90vh',
            }}
          >
            <button
              onClick={() => setZoomImage(null)}
              style={{
                position: 'absolute',
                top: '16px',
                right: '13px',
                backgroundColor: 'rgba(0,0,0,0.6)',
                color: 'white',
                border: 'none',
                borderRadius: '50%',
                width: isMobile ? '32px' : '36px',
                height: isMobile ? '32px' : '36px',
                cursor: 'pointer',
                zIndex: 1,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}
            >
              <FiX size={isMobile ? 16 : 20} />
            </button>
            <img
              src={zoomImage}
              alt="Zoomed view"
              style={{
                width: '100%',
                height: 'auto',
                maxHeight: '77vh',
                objectFit: 'contain',
              }}
              onError={(e) => {
                console.error('Zoom image failed to load:', e.target.src);
              }}
            />
          </div>
        </div>
      )}
      {/* Reminder Confirmation Popup Modal */}
      {reminderConfirmPopup.open && (
        <div className="user-create-task-dialog-overlay task-reminder-overlay" style={{ zIndex: 99999 }}>
          <div className="user-create-task-dialog task-reminder-confirm-dialog" style={{ maxWidth: '440px', width: '90%', textAlign: 'center', padding: '24px' }}>
            <div style={{ width: '56px', height: '56px', borderRadius: '50%', background: '#ecfdf5', color: '#059669', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 16px', fontSize: '28px' }}>
              ⏰
            </div>
            <h3 style={{ margin: '0 0 8px', fontSize: '18px', fontWeight: 600, color: '#0f172a' }}>
              {reminderConfirmPopup.title}
            </h3>
            <p style={{ margin: '0 0 16px', fontSize: '14px', color: '#475569', lineHeight: 1.5 }}>
              {reminderConfirmPopup.message}
            </p>
            <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '12px', marginBottom: '20px', textAlign: 'left', fontSize: '13px' }}>
              <div style={{ marginBottom: '6px' }}>
                <strong style={{ color: '#334155' }}>Task:</strong> {reminderConfirmPopup.taskTitle || 'Current task'}
              </div>
              <div style={{ marginBottom: '6px' }}>
                <strong style={{ color: '#334155' }}>Selected option:</strong> <span style={{ color: '#2563eb', fontWeight: 600 }}>{reminderConfirmPopup.optionLabel}</span>
              </div>
              <div>
                <strong style={{ color: '#334155' }}>12-hour time:</strong> <span style={{ color: '#059669', fontWeight: 600 }}>{reminderConfirmPopup.time12h}</span>
              </div>
            </div>
            <button
              type="button"
              className="user-create-task-button user-create-task-button-contained"
              style={{ width: '100%', padding: '10px 0', fontSize: '14px' }}
              onClick={() => setReminderConfirmPopup(prev => ({ ...prev, open: false }))}
            >
              Got it
            </button>
          </div>
        </div>
      )}

      {/* Quick Task Reminder Configuration Modal for ANY task */}
      {extensionModal.open && extensionModal.task && (() => {
        const t = extensionModal.task;
        const src = getTaskSource(t);
        const entType = src === 'project' ? 'project_task' : src;
        const tid = t._sourceTaskId || t._id || t.id;
        const pid = t.projectId || t.project?._id || t.project || null;
        return (
          <ExtensionRequestModal
            open={extensionModal.open}
            onClose={() => setExtensionModal({ open: false, task: null })}
            entityType={entType}
            taskId={tid}
            projectId={pid}
            title={t.title || t.name || 'Untitled Task'}
            subtitle={t.projectName ? `Project: ${t.projectName}` : ''}
            currentDueDate={getDueDateForTask(t)}
            onSubmitted={(created) => {
              const key = getTaskExtensionKey(t);
              if (key && created) {
                setMyExtensionByTarget((prev) => ({ ...prev, [key]: created }));
              }
              fetchMyExtensionStatuses();
              showSnackbar('Extension request sent to Company All Task approvers!', 'success');
            }}
          />
        );
      })()}

      {taskReminderModal.open && taskReminderModal.task && (
        <div 
          className="user-create-task-dialog-overlay task-reminder-overlay" 
          style={{ zIndex: 99998 }}
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setTaskReminderModal({ open: false, task: null, settings: createDefaultReminderSettings(), saving: false });
            }
          }}
        >
          <div 
            className="user-create-task-dialog task-reminder-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="task-reminder-modal-title"
          >
            {/* 1. FIXED HEADER */}
            <div className="task-reminder-modal-header">
              <div className="task-reminder-modal-header-left">
                <div className="task-reminder-bell-icon">
                  <FiBell />
                </div>
                <div>
                  <h3 id="task-reminder-modal-title" className="task-reminder-modal-title">Set Task Reminder</h3>
                  <p className="task-reminder-modal-subtitle">Configure alerts & notifications before due time</p>
                </div>
              </div>
              <button
                type="button"
                className="personal-task-close task-reminder-close-btn"
                onClick={() => setTaskReminderModal({ open: false, task: null, settings: createDefaultReminderSettings(), saving: false })}
                title="Close"
                aria-label="Close"
              >
                <FiX />
              </button>
            </div>

            {/* 2. SCROLLABLE BODY */}
            <div className="task-reminder-modal-body">
              <div className="task-reminder-task-summary">
                <div className="task-reminder-summary-title">
                  {taskReminderModal.task.title || taskReminderModal.task.name || 'Untitled task'}
                </div>
                <div className="task-reminder-summary-meta">
                  <span className="task-reminder-meta-tag">
                    <strong>Type:</strong> {getTaskSource(taskReminderModal.task)}
                  </span>
                  <span className="task-reminder-meta-tag">
                    <strong>Due:</strong> {format12HourDateTime(getDueDateForTask(taskReminderModal.task)) || 'No due date'}
                  </span>
                </div>
              </div>

              {renderReminderSettings(
                taskReminderModal.settings,
                getDueDateForTask(taskReminderModal.task),
                (nextSettings) => setTaskReminderModal(prev => ({ ...prev, settings: nextSettings })),
                taskReminderModal.task.title || taskReminderModal.task.name
              )}
            </div>

            {/* 3. FIXED FOOTER */}
            <div className="task-reminder-modal-footer">
              <button
                type="button"
                className="user-create-task-button user-create-task-button-outlined task-reminder-cancel-btn"
                onClick={() => setTaskReminderModal({ open: false, task: null, settings: createDefaultReminderSettings(), saving: false })}
                disabled={taskReminderModal.saving}
              >
                Cancel
              </button>
              <button
                type="button"
                className="user-create-task-button user-create-task-button-contained task-reminder-save-btn"
                onClick={handleSaveTaskReminder}
                disabled={taskReminderModal.saving}
              >
                {taskReminderModal.saving ? 'Saving...' : 'Save Reminder'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
  
export default UserCreateTask;
