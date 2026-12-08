import { accountStorage } from '../../utils/authSession';
import { hasOverdueStatus, OVERDUE_STATUS_MESSAGE } from '../../utils/taskStatusAccess';
import React, { useState, useEffect, useRef, useMemo } from "react";
import { createPortal } from "react-dom";
import { useParams, useNavigate, useLocation } from "react-router-dom";
import axios from "../../utils/axiosConfig";
import { FALLBACK_API_URL } from "../../config";
import "../Css/ProjectDetailsPage.css";
import TaskReminderControl, { buildReminderPayload, createDefaultReminderSettings, normalizeReminderSettings } from '../components/TaskReminderControl';
import ProjectBulkImportModal from '../components/ProjectBulkImportModal';
import ExtensionRequestModal from '../components/ExtensionRequestModal';
import { ExtensionStatusPill } from '../components/ExtensionStatusPill';
import { canViewManageProjects } from '../components/PageAccessGate';
import { downloadBackendReport, exportToPdf } from '../../utils/exportUtils';
import {
  FiUploadCloud, FiPlus, FiPaperclip, FiMessageSquare, FiCalendar, FiAlertTriangle, FiUser,
  FiCheckCircle, FiClock, FiXCircle, FiRotateCcw, FiEdit2, FiTrash2, FiDownload, FiEye, FiFileText,
  FiFile, FiX, FiCheckSquare, FiFolder, FiArrowLeft, FiArrowRight, FiUsers, FiImage, FiZap, FiBell,
  FiSearch, FiInbox, FiGrid, FiTrendingUp, FiPause, FiPlay, FiLock, FiChevronDown, FiChevronLeft,
  FiChevronRight, FiUserCheck, FiCheck,
} from "react-icons/fi";
import "../Css/ProjectDetailsV2.css";
import {
  TASK_FILTER_OPTIONS, getTaskStatusMeta, getStatusMetaByValue, getEffectiveTaskStatus, getTaskNextSteps,
  getPendingExtensionRequest, isTaskLate, isTaskOpen, getDaysLate, getDaysSince, formatTaskDue, formatShortDate,
  getProjectHealth, getInitials, getAvatarColor, canTickCheckpoints,
} from "../../utils/projectTaskStatus";

const SHOW_TASK_DOCUMENTS = false;
const NO_IMPORT_PROJECTS = [];
const EXISTING_PROJECT_IMPORT_MODE = ["existing"];

const parseStoredJson = (key) => {
  try {
    const value = accountStorage.getItem(key);
    return value ? JSON.parse(value) : null;
  } catch {
    return null;
  }  
};

const getObjectIdTime = (id) => {
  const value = String(id || "");
  if (!/^[a-f\d]{24}$/i.test(value)) return 0;
  return parseInt(value.slice(0, 8), 16) * 1000;
};

const getTaskCreatedTime = (task) => {
  const creationLog = Array.isArray(task?.activityLogs)
    ? task.activityLogs.find((log) => log?.type === "creation")
    : null;
  const date = new Date(
    task?.createdAt ||
    task?.createdDate ||
    creationLog?.performedAt ||
    creationLog?.createdAt ||
    0
  );
  const parsedTime = Number.isNaN(date.getTime()) ? 0 : date.getTime();
  if (parsedTime) return parsedTime;
  return getObjectIdTime(task?._id || task?.id) || getObjectIdTime(task?.projectTaskId);
};

const getTaskCreatedTieBreaker = (task) => {
  const date = new Date(task?.updatedAt || task?.dueDate || 0);
  return Number.isNaN(date.getTime()) ? 0 : date.getTime();
};

const getMinDateTimeLocal = () => {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  const hours = String(now.getHours()).padStart(2, "0");
  const minutes = String(now.getMinutes()).padStart(2, "0");
  return `${year}-${month}-${day}T${hours}:${minutes}`;
};

const getAttachmentPath = (fileObj) => {
  if (!fileObj) return "";
  if (typeof fileObj === "string") return fileObj.trim();
  return String(
    fileObj.path || fileObj.url || fileObj.fileUrl || fileObj.location || ""
  ).trim();
};

const hasAttachmentFile = (fileObj) => Boolean(getAttachmentPath(fileObj));

const normalizeTaskAttachment = (task = {}) => {
  if (hasAttachmentFile(task.pdfFile)) return task;
  const attachment = [
    ...(Array.isArray(task.files) ? task.files : []),
    ...(Array.isArray(task.attachments) ? task.attachments : []),
    task.attachment,
    task.image,
  ].find(hasAttachmentFile);
  if (!attachment) return task;

  if (typeof attachment === "string") {
    return {
      ...task,
      pdfFile: {
        path: attachment,
        filename: attachment.replace(/\\/g, "/").split("/").pop() || "Task attachment",
      },
    };
  }

  const attachmentPath =
    attachment.path ||
    attachment.url ||
    attachment.fileUrl ||
    attachment.location;
  if (!attachmentPath) return task;
  return {
    ...task,
    pdfFile: {
      ...attachment,
      path: attachmentPath,
      filename:
        attachment.originalName ||
        attachment.originalname ||
        attachment.filename ||
        attachmentPath.replace(/\\/g, "/").split("/").pop(),
      mimetype: attachment.mimetype || attachment.mimeType || attachment.type,
    },
  };
};

const sortTasksByCreatedAt = (tasks = []) =>
  Array.isArray(tasks)
    ? tasks.map(normalizeTaskAttachment).sort((a, b) => {
        const createdDiff = getTaskCreatedTime(b) - getTaskCreatedTime(a);
        if (createdDiff !== 0) return createdDiff;
        return getTaskCreatedTieBreaker(b) - getTaskCreatedTieBreaker(a);
      })
    : [];

const createEmptyCheckpoint = () => ({ title: "", completed: false });

const getCleanCheckpoints = (checkpoints = []) =>
  Array.isArray(checkpoints)
    ? checkpoints
        .map((item) => ({
          _id: item?._id || item?.id,
          title: String(item?.title || "").trim(),
          completed: Boolean(item?.completed),
        }))
        .filter((item) => item.title)
    : [];

const normalizeTaskStatus = (status) =>
  String(status || "pending").trim().toLowerCase().replace(/[-_]+/g, " ").replace(/^inprogress$/, "in progress");

const getTaskDueDate = (task) => {
  const rawDueDate = task?.dueDateTime || task?.dueDate;
  if (!rawDueDate) return null;
  const dueDate = new Date(rawDueDate);
  return Number.isNaN(dueDate.getTime()) ? null : dueDate;
};

const isTaskOverdue = (task) => Boolean(task) && isTaskLate(task);

const LIVE_UPLOAD_BASE = `${FALLBACK_API_URL}/uploads`;

// Statuses a new task may start in. Other changes go through the step buttons.
const TASK_STATUS_OPTIONS = [
  { value: "pending", label: "Pending", color: "#64748b" },
  { value: "in progress", label: "In Progress", color: "#2563eb" },
];

const DAY_MS = 24 * 60 * 60 * 1000;

const ACTION_ICONS = {
  start: <FiPlay />,
  resume: <FiPlay />,
  pause: <FiPause />,
  done: <FiCheck />,
  "manager-done": <FiCheck />,
  reopen: <FiRotateCcw />,
  assign: <FiUserCheck />,
  "ask-time": <FiClock />,
  extend: <FiCalendar />,
  delegate: <FiUsers />,
};

const toDateInputValue = (value) => {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 10);
};

const Icons = {
  Add: () => <FiPlus className="pdp-icon" />,
  AttachFile: () => <FiPaperclip className="pdp-icon" />,
  Comment: () => <FiMessageSquare className="pdp-icon" />,
  CalendarToday: () => <FiCalendar className="pdp-icon" />,
  PriorityHigh: () => <FiAlertTriangle className="pdp-icon" />,
  Person: () => <FiUser className="pdp-icon" />,
  CheckCircle: () => <FiCheckCircle className="pdp-icon" />,
  Schedule: () => <FiClock className="pdp-icon" />,
  Cancel: () => <FiXCircle className="pdp-icon" />,
  History: () => <FiClock className="pdp-icon" />,
  Update: () => <FiRotateCcw className="pdp-icon" />,
  ClearAll: () => <FiTrash2 className="pdp-icon" />,
  Pause: () => <FiPause className="pdp-icon" />,
  Replay: () => <FiRotateCcw className="pdp-icon" />,
  Edit: () => <FiEdit2 className="pdp-icon" />,
  Delete: () => <FiTrash2 className="pdp-icon" />,
  Download: () => <FiDownload className="pdp-icon" />,
  Visibility: () => <FiEye className="pdp-icon" />,
  PictureAsPdf: () => <FiFileText className="pdp-icon" />,
  InsertDriveFile: () => <FiFile className="pdp-icon" />,
  Close: () => <FiX className="pdp-icon" />,
  Task: () => <FiCheckSquare className="pdp-icon" />,
  Description: () => <FiFileText className="pdp-icon" />,
  Dashboard: () => <FiGrid className="pdp-icon" />,
  TrendingUp: () => <FiTrendingUp className="pdp-icon" />,
  ArrowForward: () => <FiArrowRight className="pdp-icon" />,
  ArrowBack: () => <FiArrowLeft className="pdp-icon" />,
  Star: () => <FiCheckCircle className="pdp-icon" />,
  FiberNew: () => <FiPlus className="pdp-icon" />,
  AccessTime: () => <FiClock className="pdp-icon" />,
  Group: () => <FiUsers className="pdp-icon" />,
  Folder: () => <FiFolder className="pdp-icon" />,
  CloudUpload: () => <FiUploadCloud className="pdp-icon" />,
  Upload: () => <FiUploadCloud className="pdp-icon" />,
  Image: () => <FiImage className="pdp-icon" />,
  Bolt: () => <FiZap className="pdp-icon" />,
  Notifications: () => <FiBell className="pdp-icon" />,
  Search: () => <FiSearch className="pdp-icon" />,
  NoProjects: () => <FiInbox className="pdp-icon" />,
};

const ProjectDetailsPage = () => {
  const { projectId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();

  const [projectDetails, setProjectDetails] = useState(
    location.state?.project || null
  );
  const [projectUsers, setProjectUsers] = useState(
    location.state?.project?.users || []
  );
  const [tasks, setTasks] = useState(
    sortTasksByCreatedAt(location.state?.project?.tasks || [])
  );
  const [taskPage, setTaskPage] = useState(1);
  const [taskLimit, setTaskLimit] = useState(25);
  const [taskPagination, setTaskPagination] = useState({ total: 0, totalPages: 1 });
  const serverStatsRef = useRef(null);
  const isSearchMountedRef = useRef(false);
  const [loading, setLoading] = useState({ project: true, tasks: false });
  const [taskFilter, setTaskFilter] = useState("all");
  const [taskAssigneeFilter, setTaskAssigneeFilter] = useState("all");
  const [taskSearchTerm, setTaskSearchTerm] = useState("");
  const [canOpenManageProjects, setCanOpenManageProjects] = useState(false);

  useEffect(() => {
    let active = true;
    const refresh = () => {
      canViewManageProjects().then((allowed) => {
        if (active) setCanOpenManageProjects(Boolean(allowed));
      }).catch(() => { if (active) setCanOpenManageProjects(false); });
    };
    refresh();
    window.addEventListener('ciis:page-permissions-refresh', refresh);
    return () => { active = false; window.removeEventListener('ciis:page-permissions-refresh', refresh); };
  }, []);

  // Modals & Drawers state
  const [file, setFile] = useState(null);
  const [fileName, setFileName] = useState("");
  const [taskImagePreviewUrl, setTaskImagePreviewUrl] = useState("");
  const [isTaskFileDragging, setIsTaskFileDragging] = useState(false);
  const [openTaskDialog, setOpenTaskDialog] = useState(false);
  const [openStatusDialog, setOpenStatusDialog] = useState(false);
  const [openActivityDrawer, setOpenActivityDrawer] = useState(false);
  const [activityLoading, setActivityLoading] = useState(false);
  const [selectedTask, setSelectedTask] = useState(null);
  const [editingTask, setEditingTask] = useState(null);
  const [statusRemark, setStatusRemark] = useState("");
  const [remarkSubmittingTaskId, setRemarkSubmittingTaskId] = useState(null);
  const [savingCheckpoint, setSavingCheckpoint] = useState(false);
  const [snackbar, setSnackbar] = useState({
    open: false,
    message: "",
    severity: "success",
  });
  const [openPdfDialog, setOpenPdfDialog] = useState(false);
  const [selectedPdfUrl, setSelectedPdfUrl] = useState("");
  const [selectedPdfPath, setSelectedPdfPath] = useState("");
  const [selectedPdfName, setSelectedPdfName] = useState("");
  const [selectedPdfContext, setSelectedPdfContext] = useState(null);
  const [pdfBlobUrl, setPdfBlobUrl] = useState(null);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [pdfError, setPdfError] = useState(null);
  const [imagePreview, setImagePreview] = useState(null);
  const [detailTaskId, setDetailTaskId] = useState(null);
  const [taskDetailToRestore, setTaskDetailToRestore] = useState(null);
  const [isBulkImportOpen, setIsBulkImportOpen] = useState(false);
  // What the viewer may do (from the server) and the project-wide numbers.
  const [viewer, setViewer] = useState({});
  const [projectSummary, setProjectSummary] = useState(null);
  const [teamSummary, setTeamSummary] = useState([]);
  const [taskView, setTaskView] = useState("list");
  const taskViewRef = useRef("list");
  const [boardPages, setBoardPages] = useState({});
  useEffect(() => {
    setBoardPages({});
  }, [projectId, taskFilter, taskAssigneeFilter, taskSearchTerm]);
  const [showDoneGroup, setShowDoneGroup] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [exportingTasks, setExportingTasks] = useState("");
  // One dialog for: ask-time, extend, delegate, manager-done, set-end-date, close-project
  const [actionDialog, setActionDialog] = useState(null);
  const [actionSaving, setActionSaving] = useState(false);
  const [extensionModal, setExtensionModal] = useState(null); // { entityType, taskId?, projectId, title, currentDueDate }
  const [myExtensionByTarget, setMyExtensionByTarget] = useState({});

  const loadMyExtensions = async () => {
    try {
      const res = await axios.get("/tasks/all/extension-requests/my-status", { noCache: true, _skipErrorNotify: true });
      if (res.data?.byTarget) setMyExtensionByTarget(res.data.byTarget);
    } catch {
      // non-fatal
    }
  };

  useEffect(() => {
    loadMyExtensions();
    let lastFetchAt = Date.now();
    const refetchIfStale = () => {
      if (document.visibilityState === "hidden" || Date.now() - lastFetchAt < 3 * 1000) return;
      lastFetchAt = Date.now();
      loadMyExtensions();
    };
    window.addEventListener("focus", refetchIfStale);
    document.addEventListener("visibilitychange", refetchIfStale);
    return () => {
      window.removeEventListener("focus", refetchIfStale);
      document.removeEventListener("visibilitychange", refetchIfStale);
    };
  }, [projectId]);

  const [stats, setStats] = useState({
    totalTasks: 0,
    completedTasks: 0,
    pendingTasks: 0,
    inProgressTasks: 0,
    overdueTasks: 0,
    onHoldTasks: 0,
    reopenedTasks: 0,
    cancelledTasks: 0,
  });

  const [newTask, setNewTask] = useState({
    title: "",
    description: "",
    assignedUsers: [],
    dueDate: "",
    priority: "Medium",
    status: "pending",
    checkpoints: [],
    reminderSettings: createDefaultReminderSettings(),
  });

  const [taskErrors, setTaskErrors] = useState({});
  const projectRequestRef = useRef(0);

  // Esc key for activity drawer
  useEffect(() => {
    if (!openActivityDrawer) return undefined;
    const handleActivityKeyDown = (event) => {
      if (event.key === "Escape") setOpenActivityDrawer(false);
    };
    window.addEventListener("keydown", handleActivityKeyDown);
    return () => window.removeEventListener("keydown", handleActivityKeyDown);
  }, [openActivityDrawer]);

  // Object URLs cleanup
  useEffect(() => {
    if (!file || !String(file.type || "").startsWith("image/")) {
      setTaskImagePreviewUrl("");
      return undefined;
    }
    const previewUrl = URL.createObjectURL(file);
    setTaskImagePreviewUrl(previewUrl);
    return () => URL.revokeObjectURL(previewUrl);
  }, [file]);

  useEffect(() => {
    return () => {
      if (pdfBlobUrl) URL.revokeObjectURL(pdfBlobUrl);
    };
  }, [pdfBlobUrl]);

  // Fetch project details on mount or when projectId changes
  useEffect(() => {
    if (!projectId) return;
    loadProjectDetails(projectId);
  }, [projectId]);

  // Real-time synchronization when CIIS AI or another user creates or updates tasks
  useEffect(() => {
    const handleTaskChange = () => {
      if (projectId) {
        loadProjectDetails(projectId);
      }
    };
    window.addEventListener('ciis:task-updated', handleTaskChange);
    window.addEventListener('task:updated', handleTaskChange);
    window.addEventListener('ciis:task-created', handleTaskChange);
    window.addEventListener('task:new', handleTaskChange);
    return () => {
      window.removeEventListener('ciis:task-updated', handleTaskChange);
      window.removeEventListener('task:updated', handleTaskChange);
      window.removeEventListener('ciis:task-created', handleTaskChange);
      window.removeEventListener('task:new', handleTaskChange);
    };
  }, [projectId]);

  // Debounced search for tasks
  useEffect(() => {
    if (!isSearchMountedRef.current) {
      isSearchMountedRef.current = true;
      return;
    }
    if (!projectId) return;
    const timer = setTimeout(() => {
      setTaskPage(1);
      loadProjectDetails(projectId, 1, taskLimit, { taskSearchTerm });
    }, 450);
    return () => clearTimeout(timer);
  }, [taskSearchTerm]);

  // Update task stats whenever tasks change (fallback if server stats not provided)
  useEffect(() => {
    if (serverStatsRef.current) return;
    const completed = tasks.filter(
      (t) => normalizeTaskStatus(t.status) === "completed"
    ).length;
    const pending = tasks.filter(
      (t) => normalizeTaskStatus(t.status) === "pending" && !isTaskOverdue(t)
    ).length;
    const inProgress = tasks.filter(
      (t) => normalizeTaskStatus(t.status) === "in progress"
    ).length;
    const overdue = tasks.filter((task) => isTaskOverdue(task)).length;
    const onHold = tasks.filter(
      (t) => normalizeTaskStatus(t.status) === "on hold"
    ).length;
    const cancelled = tasks.filter(
      (t) => normalizeTaskStatus(t.status) === "cancelled"
    ).length;
    const reopened = tasks.filter((t) => ["reopen", "reopened"].includes(normalizeTaskStatus(t.status))).length;

    setStats({
      totalTasks: tasks.length,
      completedTasks: completed,
      pendingTasks: pending,
      inProgressTasks: inProgress,
      overdueTasks: overdue,
      onHoldTasks: onHold,
      reopenedTasks: reopened,
      cancelledTasks: cancelled,
    });
  }, [tasks]);

  const loadProjectDetails = async (id, page = taskPage, limit = taskLimit, filterOverrides = {}) => {
    const requestId = projectRequestRef.current + 1;
    projectRequestRef.current = requestId;
    setLoading((prev) => ({ ...prev, project: true, tasks: true }));

    try {
      const activeFilter = filterOverrides.taskFilter !== undefined ? filterOverrides.taskFilter : taskFilter;
      const activeAssignee = filterOverrides.taskAssigneeFilter !== undefined ? filterOverrides.taskAssigneeFilter : taskAssigneeFilter;
      const activeSearch = filterOverrides.taskSearchTerm !== undefined ? filterOverrides.taskSearchTerm : taskSearchTerm;

      const params = {
        page,
        limit,
      };
      if ((filterOverrides.taskView || taskViewRef.current) === "board") params.all = 1;
      if (activeFilter && activeFilter !== "all") params.status = activeFilter;
      if (activeAssignee && activeAssignee !== "all") params.assignee = activeAssignee;
      if (activeSearch && activeSearch.trim()) params.search = activeSearch.trim();

      const res = await axios.get(`/projects/${id}`, { params });
      if (projectRequestRef.current !== requestId) return;

      const sortedTasks = sortTasksByCreatedAt(res.data.tasks || []);
      setProjectDetails({ ...res.data, tasks: sortedTasks });
      setProjectUsers(res.data.users || []);
      setTasks(sortedTasks);
      setViewer(res.data.viewer || {});
      setProjectSummary(res.data.summary || null);
      setTeamSummary(Array.isArray(res.data.userTaskSummary) ? res.data.userTaskSummary : []);

      if (res.data.stats) {
        serverStatsRef.current = res.data.stats;
        setStats(res.data.stats);
      }
      if (res.data.pagination) {
        setTaskPagination(res.data.pagination);
        setTaskPage(res.data.pagination.page || page);
        setTaskLimit(res.data.pagination.limit || limit);
      }
    } catch (error) {
      if (projectRequestRef.current !== requestId) return;
      console.error("Error loading project details:", error);
      showSnackbar(
        error.response?.data?.message || "Error loading project details",
        "error"
      );
    } finally {
      if (projectRequestRef.current === requestId) {
        setLoading((prev) => ({ ...prev, project: false, tasks: false }));
      }
    }
  };

  const getApiUploadBase = () => {
    const baseUrl = axios.defaults.baseURL || "";
    if (!baseUrl) return "/api/uploads";
    if (baseUrl === "/api" || baseUrl.endsWith("/api")) {
      return `${baseUrl.replace(/\/$/, "")}/uploads`;
    }
    return `${baseUrl.replace(/\/$/, "")}/api/uploads`;
  };

  const getUploadCleanPath = (filePath) => {
    if (!filePath) return "";
    const rawPath = String(filePath).replace(/\\/g, "/").trim();
    if (/^https?:\/\//i.test(rawPath)) return rawPath;

    let cleanPath = rawPath.replace(/^\/+/, "");
    const uploadsIndex = cleanPath.indexOf("uploads/");
    if (uploadsIndex >= 0) {
      cleanPath = cleanPath.slice(uploadsIndex + "uploads/".length);
    } else {
      cleanPath = cleanPath.replace(/^api\/uploads\//, "");
    }
    return cleanPath;
  };

  const getUploadUrl = (filePath) => {
    if (!filePath) return "";
    const rawPath = String(filePath).replace(/\\/g, "/").trim();
    if (/^https?:\/\//i.test(rawPath)) return rawPath;

    const cleanPath = getUploadCleanPath(filePath);
    return `${getApiUploadBase()}/${cleanPath}`.replace(/([^:]\/)\/+/g, "$1");
  };

  const getLiveUploadUrl = (filePath) => {
    if (!filePath) return "";
    const cleanPath = getUploadCleanPath(filePath);
    if (!cleanPath || /^https?:\/\//i.test(cleanPath)) return "";
    return `${LIVE_UPLOAD_BASE}/${cleanPath}`.replace(/([^:]\/)\/+/g, "$1");
  };

  const resolveApiPreviewUrl = (url) => {
    const rawUrl = String(url || "").trim();
    if (!rawUrl) return "";
    if (/^https?:\/\//i.test(rawUrl) || rawUrl.startsWith("blob:")) return rawUrl;
    const baseUrl = String(axios.defaults?.baseURL || "").replace(/\/+$/, "");
    if (!baseUrl) return rawUrl;
    return `${baseUrl}/${rawUrl.replace(/^\/+/, "")}`;
  };

  const handlePreviewImageError = (event) => {
    const liveUrl = getLiveUploadUrl(selectedPdfPath);
    if (!liveUrl || event.currentTarget.src === liveUrl) return;
    event.currentTarget.src = liveUrl;
  };

  const sanitizeDocName = (value, fallback = "Document") => {
    const clean = String(value || "")
      .trim()
      .replace(/[\\/:*?"<>|]+/g, "")
      .replace(/\s+/g, "_")
      .slice(0, 60);
    return clean || fallback;
  };

  const getProjectDocumentDisplayName = (project) => {
    const safeName = sanitizeDocName(
      project?.projectName || project?.name || "Project"
    );
    const rawFileName =
      project?.pdfFile?.filename ||
      project?.pdfFile?.originalName ||
      project?.pdfFile?.path ||
      "";
    const extMatch = rawFileName.match(/\.[a-zA-Z0-9]+$/);
    const ext = extMatch ? extMatch[0].toLowerCase() : ".pdf";
    return `${safeName}_Document${ext}`;
  };

  const getTaskDocumentDisplayName = (task, project = null) => {
    const safeTask = sanitizeDocName(task?.title || "Task");
    const rawFileName =
      task?.pdfFile?.filename ||
      task?.pdfFile?.originalName ||
      task?.pdfFile?.path ||
      "";
    const extMatch = rawFileName.match(/\.[a-zA-Z0-9]+$/);
    const ext = extMatch ? extMatch[0].toLowerCase() : ".pdf";
    return `${safeTask}_Document${ext}`;
  };

  const getFileDisplayName = (fileObj, fallback = "Attachment") => {
    if (!fileObj) return fallback;
    if (typeof fileObj === "string") return fileObj.split("/").pop() || fallback;
    return (
      fileObj.filename ||
      fileObj.originalname ||
      fileObj.path?.split("/").pop() ||
      fallback
    );
  };

  const isImagePath = (fileObj) => {
    if (!hasAttachmentFile(fileObj)) return false;
    const value =
      typeof fileObj === "string"
        ? fileObj
        : `${fileObj?.filename || ""} ${fileObj?.path || ""} ${
            fileObj?.mimetype || ""
          }`;
    return /\.(png|jpe?g|webp|gif)$/i.test(value) || /image\//i.test(value);
  };

  const getTaskAssigneeNames = (task) => {
    const users =
      Array.isArray(task?.assignedUsers) && task.assignedUsers.length
        ? task.assignedUsers
        : task?.assignedTo
        ? [task.assignedTo]
        : [];
    return (
      users
        .map((user) => user?.name || user?.email)
        .filter(Boolean)
        .join(", ") || "Unassigned"
    );
  };

  const getTaskRemarkCount = (task) => {
    if (Array.isArray(task?.remarks)) return task.remarks.length;
    if (typeof task?.remarksCount === "number") return task.remarksCount;
    if (typeof task?.remarkCount === "number") return task.remarkCount;
    if (typeof task?.commentsCount === "number") return task.commentsCount;
    return 0;
  };

  const getUserId = (user) => String(user?._id || user?.id || user || "");

  const getTaskAssignedUserIds = (task) => {
    const users =
      Array.isArray(task?.assignedUsers) && task.assignedUsers.length
        ? task.assignedUsers
        : task?.assignedTo
        ? [task.assignedTo]
        : [];
    return users.map(getUserId).filter(Boolean);
  };

  const hasTaskAssignees = (task) => getTaskAssignedUserIds(task).length > 0;

  // A task has one owner. Picking a person replaces the previous one; picking them again clears it.
  const toggleTaskAssignedUser = (userId) => {
    setNewTask((prev) => ({
      ...prev,
      assignedUsers: (prev.assignedUsers || [])[0] === userId ? [] : [userId],
    }));
    setTaskErrors((prev) => ({ ...prev, assignedTo: "" }));
  };

  const addTaskCheckpoint = () => {
    setNewTask((prev) => ({
      ...prev,
      checkpoints: [...(prev.checkpoints || []), createEmptyCheckpoint()],
    }));
  };

  const updateTaskCheckpointTitle = (index, title) => {
    setNewTask((prev) => ({
      ...prev,
      checkpoints: (prev.checkpoints || []).map((checkpoint, itemIndex) =>
        itemIndex === index ? { ...checkpoint, title } : checkpoint
      ),
    }));
  };

  const removeTaskCheckpoint = (index) => {
    setNewTask((prev) => ({
      ...prev,
      checkpoints: (prev.checkpoints || []).filter(
        (_, itemIndex) => itemIndex !== index
      ),
    }));
  };

  const formatDateTimeForInput = (value) => {
    if (!value) return "";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    const timezoneOffsetMs = date.getTimezoneOffset() * 60000;
    return new Date(date.getTime() - timezoneOffsetMs).toISOString().slice(0, 16);
  };

  const toDueDateISOString = (value) => {
    if (!value) return "";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "" : date.toISOString();
  };

  const formatDueDateTime = (value) => formatTaskDue(value, { withYear: true });

  const getPriorityInputValue = (priority) => {
    const normalized = String(priority || "Medium").trim().toLowerCase();
    if (normalized === "low") return "Low";
    if (normalized === "high") return "High";
    return "Medium";
  };

  const resetTaskForm = () => {
    setNewTask({
      title: "",
      description: "",
      assignedUsers: [],
      dueDate: "",
      priority: "Medium",
      status: "pending",
      checkpoints: [],
      reminderSettings: createDefaultReminderSettings(),
    });
    setFile(null);
    setFileName("");
    setTaskImagePreviewUrl("");
    setTaskErrors({});
    setEditingTask(null);
  };

  const handleOpenCreateTaskDialog = () => {
    resetTaskForm();
    setOpenTaskDialog(true);
  };

  const handleCloseTaskDialog = () => {
    resetTaskForm();
    setOpenTaskDialog(false);
  };

  const handleOpenEditTaskDialog = (task) => {
    if (!["pending", "overdue"].includes(normalizeTaskStatus(task?.status))) {
      showSnackbar("Only pending or overdue tasks can be edited", "warning");
      return;
    }

    setEditingTask(task);
    setNewTask({
      title: task?.title || "",
      description: task?.description || "",
      assignedUsers: getTaskAssignedUserIds(task).slice(0, 1),
      dueDate: formatDateTimeForInput(task?.dueDate || task?.dueDateTime),
      priority: getPriorityInputValue(task?.priority),
      status: normalizeTaskStatus(task?.status),
      checkpoints: getCleanCheckpoints(task?.checkpoints),
      reminderSettings: normalizeReminderSettings(task?.reminderSettings),
    });
    setFile(null);
    setFileName("");
    setTaskErrors({});
    setOpenTaskDialog(true);
  };

  const validateTaskForm = () => {
    const errors = {};
    if (!newTask.title?.trim()) {
      errors.title = "Task title is required.";
    }
    if (
      normalizeTaskStatus(newTask.status) === "in progress" &&
      !(newTask.assignedUsers || []).length
    ) {
      errors.assignedTo = "Assign someone before starting this task.";
    }
    if (newTask.dueDate) {
      const dueDateVal = new Date(newTask.dueDate).getTime();
      if (Number.isNaN(dueDateVal)) {
        errors.dueDate = "Please select a valid date/time.";
      } else if (!editingTask && dueDateVal < Date.now() - 60000) {
        errors.dueDate = "Due date cannot be in the past.";
      }
    }
    setTaskErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const hydrateProjectTaskForState = (task) => {
    const assignedUserIds = Array.isArray(task?.assignedUsers)
      ? task.assignedUsers.map(getUserId).filter(Boolean)
      : task?.assignedTo
      ? [getUserId(task.assignedTo)].filter(Boolean)
      : [];
    const projectUserById = new Map(projectUsers.map((user) => [getUserId(user), user]));
    const assignedUsers = assignedUserIds.map((id) => projectUserById.get(id) || id);

    return normalizeTaskAttachment({
      ...task,
      assignedUsers,
      assignedTo: assignedUsers[0] || task?.assignedTo || "",
    });
  };

  const handleUpdateTaskStatus = async (taskId, newStatus) => {
    const taskForStatus = tasks.find((task) => task._id === taskId) || selectedTask;
    if (hasOverdueStatus(taskForStatus) || (normalizeTaskStatus(taskForStatus?.status) === "pending" && isTaskOverdue(taskForStatus))) {
      showSnackbar(OVERDUE_STATUS_MESSAGE, "warning");
      return;
    }
    if (
      normalizeTaskStatus(newStatus) === "in progress" &&
      !hasTaskAssignees(taskForStatus)
    ) {
      showSnackbar("Assign someone before starting this task.", "warning");
      return;
    }

    setLoading((prev) => ({ ...prev, tasks: true }));
    try {
      await axios.patch(`/projects/${projectId}/tasks/${taskId}/status`, {
        status: newStatus,
        remark: statusRemark,
      });

      await loadProjectDetails(projectId);
      setStatusRemark("");
      setOpenStatusDialog(false);
      setSelectedTask(null);
      showSnackbar("Task status updated successfully!", "success");
    } catch (error) {
      console.error("Error updating task status:", error);
      if (error.response?.data?.code === "TASK_ATTENDANCE_REQUIRED") {
        setViewer((prev) => ({ ...prev, hasAttendanceToday: false }));
      }
      showSnackbar(
        error.response?.data?.message || "Error updating task status",
        "error"
      );
    } finally {
      setLoading((prev) => ({ ...prev, tasks: false }));
    }
  };

  const handleToggleCheckpoint = async (task, checkpoint) => {
    const checkpointId = checkpoint._id || checkpoint.id;
    if (!checkpointId || savingCheckpoint || normalizeTaskStatus(task.status) !== "in progress") return;

    setSavingCheckpoint(true);
    try {
      const { data } = await axios.patch(
        `/projects/${projectId}/tasks/${task._id}/checkpoints/${checkpointId}`,
        { completed: !checkpoint.completed }
      );
      setTasks((items) => items.map((item) => item._id === task._id
        ? { ...item, status: data.task.status, checkpoints: data.task.checkpoints }
        : item));
    } catch (error) {
      showSnackbar(error.response?.data?.message || "Unable to update checkpoint.", "error");
    } finally {
      setSavingCheckpoint(false);
    }
  };

  const handleOpenStatusDialog = (task, nextStatus) => {
    const firstStep = getTaskNextSteps(task, viewer).actions.find((action) => action.status);
    setSelectedTask({ ...task, nextStatus: nextStatus || firstStep?.status || "" });
    setStatusRemark("");
    setOpenStatusDialog(true);
  };

  const handleTaskAction = (task, action) => {
    if (!task || !action) return;
    if (action.key === "assign") {
      handleOpenEditTaskDialog(task);
      return;
    }
    if (action.key === "ask-time") {
      // Same request flow as every other task: goes to Company All Task approvers + project managers.
      setExtensionModal({
        entityType: "project_task",
        taskId: task._id,
        projectId,
        title: task.title || "Project Task",
        currentDueDate: getTaskDueDate(task),
      });
      return;
    }
    if (action.key === "extend") {
      setActionDialog({
        type: "extend",
        task,
        dueDate: formatDateTimeForInput(new Date(Date.now() + 3 * DAY_MS)),
      });
      return;
    }
    if (action.key === "delegate") {
      setActionDialog({ type: "delegate", task, userId: getTaskAssignedUserIds(task)[0] || "" });
      return;
    }
    if (action.key === "manager-done") {
      setActionDialog({ type: "manager-done", task, remark: "" });
      return;
    }
    if (action.status) handleOpenStatusDialog(task, action.status);
  };

  const runProjectAction = async (request, successMessage) => {
    setActionSaving(true);
    try {
      const response = await request();
      setActionDialog(null);
      await loadProjectDetails(projectId);
      showSnackbar(response?.data?.message || successMessage, "success");
    } catch (error) {
      console.error("Project action failed:", error);
      showSnackbar(error.response?.data?.message || "Could not save. Try again.", "error");
    } finally {
      setActionSaving(false);
    }
  };

  // ---- Project manager: set / change / remove from this page ----
  const [managerPicker, setManagerPicker] = useState(null); // { users, value, loading }
  const openManagerPicker = async () => {
    const current = String(getUserId((projectDetails?.managers || [])[0]) || "");
    setManagerPicker({ users: [], value: current, loading: true });
    try {
      const res = await axios.get("/users/company-users", { timeout: 10000 });
      const list = res.data?.message?.users || res.data?.users || (Array.isArray(res.data) ? res.data : []);
      setManagerPicker((prev) => (prev ? { ...prev, users: list, loading: false } : prev));
    } catch {
      setManagerPicker((prev) => (prev ? { ...prev, users: projectUsers, loading: false } : prev));
    }
  };
  const saveManager = (managerId) =>
    runProjectAction(
      () => axios.patch(`/projects/${projectId}/managers`, { managerId: managerId || null }),
      managerId ? "Manager saved." : "Manager removed."
    ).then(() => setManagerPicker(null));

  const handleDecideExtension = (task, request, approve) =>
    runProjectAction(
      () =>
        axios.patch(`/projects/${projectId}/tasks/${task._id}/extension-requests/${request._id}`, { approve }),
      approve ? "New due date saved." : "Request rejected."
    );

  const submitActionDialog = () => {
    const dialog = actionDialog;
    if (!dialog) return;
    const task = dialog.task;
    // Company All Task holders keep using the company routes. A project manager without that
    // permission uses this project's own routes, which the backend allows for its manager only.
    const useCompanyRoutes = viewer.hasCompanyTaskGrant === undefined ? true : Boolean(viewer.hasCompanyTaskGrant);
    const companyTaskUrl = task
      ? useCompanyRoutes
        ? `/tasks/all/company/project/${projectId}/tasks/${task._id}`
        : `/projects/${projectId}/tasks/${task._id}`
      : "";
    const writeTask = (body) => (useCompanyRoutes ? axios.put(companyTaskUrl, body) : axios.patch(companyTaskUrl, body));

    if (dialog.type === "ask-time") {
      runProjectAction(
        () =>
          axios.post(`/projects/${projectId}/tasks/${task._id}/extension-requests`, {
            days: Number(dialog.days) || 1,
            reason: dialog.reason || "",
          }),
        "Your manager has been asked for more time."
      );
    } else if (dialog.type === "extend") {
      const due = new Date(dialog.dueDate);
      if (!dialog.dueDate || Number.isNaN(due.getTime()) || due < new Date()) {
        showSnackbar("Pick a new due date in the future.", "warning");
        return;
      }
      runProjectAction(() => writeTask({ dueDate: due.toISOString() }), "Due date extended.");
    } else if (dialog.type === "delegate") {
      if (!dialog.userId) {
        showSnackbar("Choose who should do this task.", "warning");
        return;
      }
      runProjectAction(
        () => writeTask({ assignedUsers: [dialog.userId], assignedTo: dialog.userId }),
        "Task handed over."
      );
    } else if (dialog.type === "manager-done") {
      runProjectAction(
        () => axios.patch(`${companyTaskUrl}/status`, { status: "completed", remark: dialog.remark || "" }),
        "Task marked done."
      );
    } else if (dialog.type === "set-end-date") {
      if (!dialog.endDate) {
        showSnackbar("Pick the new end date.", "warning");
        return;
      }
      runProjectAction(
        () => axios.patch(`/projects/${projectId}/schedule`, { endDate: dialog.endDate }),
        "End date updated."
      );
    } else if (dialog.type === "close-project") {
      runProjectAction(() => axios.patch(`/projects/${projectId}/schedule`, { close: true }), "Project closed.");
    }
  };

  const handleExportExcel = async () => {
    if (exportingTasks) return;
    setExportingTasks("Excel");
    showSnackbar("Preparing Excel download...", "info");
    try {
      const started = await downloadBackendReport(
        `/export-reports/project/${projectId}/tasks?format=xlsx`,
        `Project_${(projectDetails?.projectName || "Tasks").replace(/\s+/g, "_")}_Tasks.xlsx`
      );
      showSnackbar(started ? "Excel download started. Check your browser downloads." : "Excel download failed. Please try again.", started ? "success" : "error");
    } finally {
      setExportingTasks("");
    }
  };

  const handleExportPdf = async () => {
    if (exportingTasks) return;
    setExportingTasks("PDF");
    showSnackbar("Preparing PDF download...", "info");
    try {
      const { data } = await axios.get(`/projects/${projectId}`, { params: { all: 1 }, cache: false });
      if (!Array.isArray(data?.tasks)) throw new Error("Project tasks could not be loaded.");
      const exportTasks = data.tasks;
      const headers = ["Task Title", "Description", "Due Date", "Priority", "Status"];
      const rows = exportTasks.length > 0
        ? exportTasks.map((t) => [
            t.title || "Untitled",
            t.description || "-",
            t.dueDate ? formatTaskDue(t.dueDate, { withYear: true }) : "-",
            (t.priority || "medium").toUpperCase(),
            getTaskStatusMeta(t).label,
          ])
        : [["No tasks created yet for this project", "-", "-", "-", "-"]];
      await exportToPdf({
        title: `PROJECT REPORT - ${(projectDetails?.projectName || "Project").toUpperCase()}`,
        subtitle: `Total Tasks: ${exportTasks.length} | Generated: ${new Date().toLocaleDateString()}`,
        headers,
        rows,
        filename: `Project_${(projectDetails?.projectName || "Tasks").replace(/\s+/g, "_")}_Report`,
      });
      showSnackbar("PDF download started. Check your browser downloads.", "success");
    } catch (error) {
      showSnackbar(error.response?.data?.message || error.message || "Could not export project tasks.", "error");
    } finally {
      setExportingTasks("");
    }
  };

  const handleLoadActivityLogs = async (taskId) => {
    const task = tasks.find((t) => t._id === taskId);
    setSelectedTask({
      ...task,
      activityLogs: Array.isArray(task?.activityLogs) ? task.activityLogs : [],
    });
    setOpenActivityDrawer(true);
    setActivityLoading(true);

    try {
      const res = await axios.get(
        `/projects/${projectId}/tasks/${taskId}/activity`
      );
      const activityLogs = res.data.activityLogs || [];
      setSelectedTask({
        ...task,
        activityLogs,
      });
      setTasks((currentTasks) =>
        sortTasksByCreatedAt(
          currentTasks.map((item) =>
            item._id === taskId ? { ...item, activityLogs } : item
          )
        )
      );
    } catch (error) {
      console.error("Error loading activity logs:", error);
      showSnackbar("Error loading activity logs", "error");
    } finally {
      setActivityLoading(false);
    }
  };

  const handleAddTask = async () => {
    if (!validateTaskForm()) return;

    setLoading((prev) => ({ ...prev, tasks: true }));
    try {
      const formData = new FormData();
      Object.keys(newTask).forEach((key) => {
        if (key === "assignedUsers") {
          newTask.assignedUsers.forEach((userId) =>
            formData.append("assignedUsers", userId)
          );
        } else if (key === "checkpoints") {
          formData.append(
            "checkpoints",
            JSON.stringify(getCleanCheckpoints(newTask.checkpoints))
          );
        } else if (key === "dueDate") {
          formData.append("dueDate", toDueDateISOString(newTask.dueDate));
        } else if (key === "reminderSettings") {
          formData.append("reminderSettings", JSON.stringify(buildReminderPayload(newTask.reminderSettings)));
        } else {
          formData.append(key, newTask[key]);
        }
      });

      if (file) {
        const ext = file.name
          ? file.name.substring(file.name.lastIndexOf("."))
          : ".pdf";
        const safeTaskTitle = sanitizeDocName(newTask.title, "Task");
        const customFileName = `${safeTaskTitle}_Document${(
          ext || ".pdf"
        ).toLowerCase()}`;
        formData.append("pdfFile", file, customFileName);
      }

      const response = await axios.post(`/projects/${projectId}/tasks`, formData, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      const createdTask = hydrateProjectTaskForState(response.data?.task || {});

      resetTaskForm();
      setOpenTaskDialog(false);
      setTaskPage(1);
      await loadProjectDetails(projectId, 1, taskLimit);
      showSnackbar("Task added successfully!", "success");
    } catch (error) {
      console.error("Error adding task:", error);
      showSnackbar(error.response?.data?.message || "Error adding task", "error");
    } finally {
      setLoading((prev) => ({ ...prev, tasks: false }));
    }
  };

  const handleUpdateTask = async () => {
    if (!editingTask?._id || !validateTaskForm()) return;

    setLoading((prev) => ({ ...prev, tasks: true }));
    try {
      const assignedTo = newTask.assignedUsers[0] || "";
      const dueDate = toDueDateISOString(newTask.dueDate);
      const payload = {
        title: newTask.title,
        description: newTask.description,
        assignedUsers: newTask.assignedUsers,
        assignedTo,
        dueDate,
        priority: newTask.priority,
        ...(hasOverdueStatus(editingTask) ? {} : { status: newTask.status }),
        checkpoints: getCleanCheckpoints(newTask.checkpoints),
        reminderSettings: buildReminderPayload(newTask.reminderSettings),
      };

      await axios.patch(
        `/projects/${projectId}/tasks/${editingTask._id}`,
        payload
      );

      resetTaskForm();
      setOpenTaskDialog(false);
      setDetailTaskId(null);

      await loadProjectDetails(projectId);
      showSnackbar("Task updated successfully!", "success");
    } catch (error) {
      console.error("Error updating task:", error);
      showSnackbar(
        error.response?.data?.message || "Error updating task",
        "error"
      );
    } finally {
      setLoading((prev) => ({ ...prev, tasks: false }));
    }
  };

  const handleAddRemark = async (taskId, text) => {
    if (remarkSubmittingTaskId === taskId) return;

    const task = tasks.find((item) => item._id === taskId);
    const remarkImage = task?._newRemarkImage || null;
    const remarkText = text?.trim() || "";

    if (!remarkText && !remarkImage) {
      showSnackbar("Please enter a remark or attach an image", "warning");
      return;
    }

    const storedUser = parseStoredJson("user") || {};
    const optimisticRemarkId = `pending-${Date.now()}`;
    const optimisticRemark = {
      _id: optimisticRemarkId,
      text: remarkText || (remarkImage ? "Image attachment" : ""),
      createdAt: new Date().toISOString(),
      createdBy: {
        _id: storedUser._id || storedUser.id,
        name: storedUser.name || "You",
        email: storedUser.email,
      },
      _isPending: true,
    };
    const addOptimisticRemark = (taskItem) =>
      taskItem._id === taskId
        ? {
            ...taskItem,
            remarks: [...(taskItem.remarks || []), optimisticRemark],
            _newRemark: "",
            _newRemarkImage: null,
            _newRemarkImageName: "",
          }
        : taskItem;

    setTasks((prev) => prev.map(addOptimisticRemark));
    setProjectDetails((prev) =>
      prev
        ? { ...prev, tasks: (prev.tasks || []).map(addOptimisticRemark) }
        : prev
    );
    setRemarkSubmittingTaskId(taskId);

    try {
      let response;
      if (remarkImage) {
        const formData = new FormData();
        formData.append("text", remarkText);
        formData.append("image", remarkImage);
        response = await axios.post(
          `/projects/${projectId}/tasks/${taskId}/remarks`,
          formData,
          { headers: { "Content-Type": "multipart/form-data" } }
        );
      } else {
        response = await axios.post(
          `/projects/${projectId}/tasks/${taskId}/remarks`,
          { text: remarkText }
        );
      }

      const savedRemark = response.data?.remark;
      const confirmRemark = (taskItem) =>
        taskItem._id === taskId
          ? {
              ...taskItem,
              remarks: (taskItem.remarks || []).map((item) =>
                item._id === optimisticRemarkId ? savedRemark || item : item
              ),
            }
          : taskItem;

      setTasks((prev) => prev.map(confirmRemark));
      setProjectDetails((prev) =>
        prev
          ? { ...prev, tasks: (prev.tasks || []).map(confirmRemark) }
          : prev
      );
      showSnackbar("Remark added successfully!", "success");
    } catch (error) {
      console.error("Error adding remark:", error);
      const rollbackRemark = (taskItem) =>
        taskItem._id === taskId
          ? {
              ...taskItem,
              remarks: (taskItem.remarks || []).filter(
                (item) => item._id !== optimisticRemarkId
              ),
              _newRemark: remarkText,
              _newRemarkImage: remarkImage,
              _newRemarkImageName: remarkImage?.name || "",
            }
          : taskItem;

      setTasks((prev) => prev.map(rollbackRemark));
      setProjectDetails((prev) =>
        prev
          ? { ...prev, tasks: (prev.tasks || []).map(rollbackRemark) }
          : prev
      );
      showSnackbar("Error adding remark", "error");
    } finally {
      setRemarkSubmittingTaskId(null);
    }
  };

  const viewPdf = async (pdfPath, filename, context = {}) => {
    const rawPath = pdfPath || context?.path;
    const currentProjId =
      context?.projectId ||
      (context?.project ? context.project._id || context.project.id : null) ||
      projectId;
    const taskId =
      context?.taskId ||
      (context?.task ? context.task._id || context.task.id : null);

    if (!rawPath && !currentProjId) {
      showSnackbar("No file available", "warning");
      return;
    }

    const pathParts = rawPath ? String(rawPath).split("/") : [];
    const pdfFilename = pathParts[pathParts.length - 1];
    const displayName = filename || pdfFilename || "document.pdf";
    const fallbackUrl = rawPath
      ? getUploadUrl(rawPath) || getLiveUploadUrl(rawPath)
      : "";

    setSelectedPdfContext(context);

    if (isImagePath(displayName || rawPath)) {
      if (detailTaskId) {
        setTaskDetailToRestore(detailTaskId);
      } else {
        setTaskDetailToRestore(null);
      }
      setImagePreview({
        url: fallbackUrl,
        path: rawPath || "",
        name: displayName,
        context,
      });
      setOpenPdfDialog(false);
      setDetailTaskId(null);
      return;
    }

    if (detailTaskId) {
      setTaskDetailToRestore(detailTaskId);
      setDetailTaskId(null);
    } else {
      setTaskDetailToRestore(null);
    }

    if (pdfBlobUrl) {
      URL.revokeObjectURL(pdfBlobUrl);
      setPdfBlobUrl(null);
    }

    setSelectedPdfUrl(fallbackUrl);
    setSelectedPdfPath(rawPath || "");
    setSelectedPdfName(displayName);
    setPdfLoading(true);
    setPdfError(null);
    setOpenPdfDialog(true);

    const candidateUrls = [];
    if (currentProjId && taskId) {
      candidateUrls.push(
        `/projects/${currentProjId}/tasks/${taskId}/document?view=true`
      );
    } else if (currentProjId) {
      candidateUrls.push(`/projects/${currentProjId}/document?view=true`);
    }
    if (fallbackUrl) {
      candidateUrls.push(fallbackUrl);
    }

    try {
      let response = null;
      for (const url of candidateUrls) {
        try {
          response = await axios.get(url, { responseType: "blob" });
          break;
        } catch (error) {
          if (url === candidateUrls[candidateUrls.length - 1]) throw error;
        }
      }

      if (!response || !response.data) throw new Error("No data received");

      const contentType =
        response.data.type ||
        response.headers?.["content-type"] ||
        "application/pdf";
      const fileBlob = new Blob([response.data], { type: contentType });
      const objectUrl = URL.createObjectURL(fileBlob);
      setPdfBlobUrl(objectUrl);
      setSelectedPdfUrl(objectUrl);
    } catch (err) {
      console.error("Error loading PDF preview:", err);
      const directPreviewUrl = resolveApiPreviewUrl(
        fallbackUrl || candidateUrls[0]
      );
      if (directPreviewUrl) {
        setSelectedPdfUrl(directPreviewUrl);
        setPdfError(null);
      } else {
        setPdfError(
          "Document preview cannot be displayed directly. Please use the Download button below."
        );
      }
    } finally {
      setPdfLoading(false);
    }
  };

  const closePdfPreview = () => {
    setOpenPdfDialog(false);
    if (pdfBlobUrl) {
      URL.revokeObjectURL(pdfBlobUrl);
      setPdfBlobUrl(null);
    }
    setSelectedPdfContext(null);
    setPdfLoading(false);
    setPdfError(null);
    if (taskDetailToRestore) {
      setDetailTaskId(taskDetailToRestore);
      setTaskDetailToRestore(null);
    }
  };

  const closeImagePreview = () => {
    setImagePreview(null);
    if (taskDetailToRestore) {
      setDetailTaskId(taskDetailToRestore);
      setTaskDetailToRestore(null);
    }
  };

  const downloadImage = async (preview) => {
    if (!preview || (!preview.path && !preview.url)) {
      showSnackbar("No image file available", "warning");
      return;
    }

    const rawPath = preview.path || "";
    const filename = preview.name || (rawPath ? rawPath.split("/").pop() : "image.png") || "image.png";
    const activeContext = preview.context || selectedPdfContext || {};
    const currentProjId = activeContext?.projectId || (activeContext?.project ? activeContext.project._id || activeContext.project.id : null) || projectId;
    const taskId = activeContext?.taskId || (activeContext?.task ? activeContext.task._id || activeContext.task.id : null);

    let downloaded = false;

    if (currentProjId && taskId && rawPath) {
      try {
        const response = await axios.get(
          `/projects/${currentProjId}/tasks/${taskId}/files?path=${encodeURIComponent(rawPath)}&name=${encodeURIComponent(filename)}`,
          { responseType: "blob", cache: false, noCache: true }
        );
        if (response.data && response.data.size > 0) {
          const type = response.data.type || "";
          if (!type.startsWith("application/pdf")) {
            const blobUrl = URL.createObjectURL(response.data);
            const link = document.createElement("a");
            link.href = blobUrl;
            link.download = filename;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
            downloaded = true;
          }
        }
      } catch (err) {
        console.warn("Protected task file download fallback to fetch:", err);
      }
    }

    const directUrl = preview.url || (rawPath ? getUploadUrl(rawPath) || getLiveUploadUrl(rawPath) : "");
    if (!downloaded && directUrl) {
      try {
        const res = await fetch(directUrl, { mode: "cors" });
        if (res.ok) {
          const blob = await res.blob();
          if (blob && blob.size > 0 && !blob.type.startsWith("application/pdf")) {
            const blobUrl = URL.createObjectURL(blob);
            const link = document.createElement("a");
            link.href = blobUrl;
            link.download = filename;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
            downloaded = true;
          }
        }
      } catch (err) {
        console.warn("Direct image fetch failed:", err);
      }
    }

    if (!downloaded) {
      if (directUrl) {
        window.open(directUrl, "_blank");
      } else {
        showSnackbar("Unable to download image", "error");
      }
    }
  };

  const downloadPdf = async (pdfPath, filename, context = null) => {
    const activeContext = context || selectedPdfContext || {};
    const rawPath = pdfPath || activeContext?.path;
    const currentProjId =
      activeContext?.projectId ||
      (activeContext?.project
        ? activeContext.project._id || activeContext.project.id
        : null) ||
      projectId;
    const taskId =
      activeContext?.taskId ||
      (activeContext?.task
        ? activeContext.task._id || activeContext.task.id
        : null);

    if (!rawPath && !currentProjId) {
      showSnackbar("No file available", "warning");
      return;
    }

    const pathParts = rawPath ? String(rawPath).split("/") : [];
    const pdfFilename = pathParts[pathParts.length - 1];
    const downloadName = filename || pdfFilename || "document.pdf";

    if (isImagePath(downloadName || rawPath)) {
      return downloadImage({ path: rawPath, name: downloadName, context: activeContext });
    }

    const candidateUrls = [];
    if (currentProjId && taskId) {
      candidateUrls.push(
        `/projects/${currentProjId}/tasks/${taskId}/document`
      );
    } else if (currentProjId) {
      candidateUrls.push(`/projects/${currentProjId}/document`);
    }
    if (rawPath) {
      const uploadUrl = getUploadUrl(rawPath);
      if (uploadUrl) candidateUrls.push(uploadUrl);
    }

    try {
      let response = null;
      for (const url of candidateUrls) {
        try {
          response = await axios.get(url, { responseType: "blob" });
          break;
        } catch (error) {
          if (url === candidateUrls[candidateUrls.length - 1]) throw error;
        }
      }
      if (!response) throw new Error("No download URL available");

      const blobUrl = URL.createObjectURL(response.data);
      const link = document.createElement("a");
      link.href = blobUrl;
      link.download = downloadName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(blobUrl);
    } catch (error) {
      console.error("Error downloading file:", error);
      const directUrl = resolveApiPreviewUrl(
        (rawPath ? getUploadUrl(rawPath) : "") || candidateUrls[0]
      );
      if (directUrl) {
        const link = document.createElement("a");
        link.href = directUrl;
        link.download = downloadName;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      } else {
        showSnackbar("Unable to download file", "error");
      }
    }
  };

  const handleTaskFileSelect = (selectedFile) => {
    if (selectedFile) {
      const allowedTypes = [
        "application/pdf",
        "image/jpeg",
        "image/png",
        "image/webp",
        "image/gif",
      ];
      if (!allowedTypes.includes(selectedFile.type)) {
        showSnackbar("Only PDF or image files are allowed", "error");
        setIsTaskFileDragging(false);
        return;
      }
      setFile(selectedFile);
      setFileName(selectedFile.name);
    }
  };

  const handleFileChange = (e) => {
    handleTaskFileSelect(e.target.files[0]);
    e.target.value = "";
  };

  const handleTaskFileDrop = (e) => {
    e.preventDefault();
    setIsTaskFileDragging(false);
    handleTaskFileSelect(e.dataTransfer.files[0]);
  };

  const handleRemarkImageSelect = (taskId, selectedFile) => {
    if (!selectedFile) return;
    const allowedTypes = [
      "image/jpeg",
      "image/png",
      "image/jpg",
      "image/webp",
      "image/gif",
    ];
    if (!allowedTypes.includes(selectedFile.type)) {
      showSnackbar("Only image files are allowed for remarks", "error");
      return;
    }
    setTasks((prev) =>
      prev.map((task) =>
        task._id === taskId
          ? {
              ...task,
              _newRemarkImage: selectedFile,
              _newRemarkImageName: selectedFile.name,
            }
          : task
      )
    );
  };

  const clearRemarkImage = (taskId) => {
    setTasks((prev) =>
      prev.map((task) =>
        task._id === taskId
          ? { ...task, _newRemarkImage: null, _newRemarkImageName: "" }
          : task
      )
    );
  };

  const showSnackbar = (message, severity) => {
    setSnackbar({ open: true, message, severity });
  };

  const handleCloseSnackbar = () => {
    setSnackbar((prev) => ({ ...prev, open: false }));
  };

  const getPriorityColor = (priority) => {
    switch (priority?.toLowerCase()) {
      case "high":
        return "#EF5350";
      case "medium":
        return "#FFA726";
      case "low":
        return "#66BB6A";
      default:
        return "#9E9E9E";
    }
  };

  const getStatusColor = (status) => {
    switch (normalizeTaskStatus(status)) {
      case "completed":
        return "#66BB6A";
      case "in progress":
        return "#29B6F6";
      case "pending":
        return "#FFA726";
      case "overdue":
        return "#D32F2F";
      case "cancelled":
        return "#EF5350";
      case "on hold":
        return "#AB47BC";
      default:
        return "#9E9E9E";
    }
  };

  const getTaskProgress = () => {
    if (stats.totalTasks > 0) {
      return Math.round(((stats.completedTasks || 0) / stats.totalTasks) * 100);
    }
    if (tasks.length === 0) return 0;
    const completed = tasks.filter(
      (t) => normalizeTaskStatus(t.status) === "completed"
    ).length;
    return Math.round((completed / tasks.length) * 100);
  };

  const highPriorityTasks = useMemo(
    () =>
      sortTasksByCreatedAt(
        tasks.filter(
          (task) =>
            String(task?.priority || "").trim().toLowerCase() === "high"
        )
      ),
    [tasks]
  );

  const overdueTasks = useMemo(
    () => tasks.filter((task) => isTaskOverdue(task)),
    [tasks]
  );

  const filteredTasks = useMemo(() => {
    if (taskFilter === "all") return tasks;
    if (taskFilter === "high priority") return highPriorityTasks;
    if (taskFilter === "overdue") return overdueTasks;
    return tasks.filter(
      (task) => normalizeTaskStatus(task.status) === taskFilter
    );
  }, [taskFilter, tasks, highPriorityTasks, overdueTasks]);

  const assigneeFilteredTasks = useMemo(() => {
    if (taskAssigneeFilter === "all") return filteredTasks;
    if (taskAssigneeFilter === "unassigned") {
      return filteredTasks.filter(
        (task) => getTaskAssignedUserIds(task).length === 0
      );
    }
    return filteredTasks.filter((task) =>
      getTaskAssignedUserIds(task).includes(taskAssigneeFilter)
    );
  }, [taskAssigneeFilter, filteredTasks]);

  const displayedTasks = useMemo(() => {
    if (serverStatsRef.current) return tasks;
    const q = taskSearchTerm.trim().toLowerCase();
    if (!q) return assigneeFilteredTasks;
    return assigneeFilteredTasks.filter((task) => {
      const matchTitle = (task.title || "").toLowerCase().includes(q);
      const matchDesc = (task.description || "").toLowerCase().includes(q);
      const matchAssignees = getTaskAssigneeNames(task)
        .toLowerCase()
        .includes(q);
      return matchTitle || matchDesc || matchAssignees;
    });
  }, [taskSearchTerm, assigneeFilteredTasks, tasks]);

  // The Documents tab is for project files and task documents such as PDFs.
  // Task images belong with the task/remark itself, not in this document list.
  const taskDocumentTasks = tasks.filter(
    (task) => hasAttachmentFile(task?.pdfFile) && !isImagePath(task.pdfFile)
  );
  const taskDocumentCount = taskDocumentTasks.length;
  const documentCount =
    (hasAttachmentFile(projectDetails?.pdfFile) ? 1 : 0) +
    (SHOW_TASK_DOCUMENTS ? taskDocumentCount : 0);

  const taskAssigneeOptions = useMemo(
    () => [
      { value: "all", label: "All assignees" },
      ...projectUsers
        .map((user) => ({
          value: getUserId(user),
          label: user?.name || user?.email || "Unnamed user",
        }))
        .filter((option) => option.value),
      { value: "unassigned", label: "Unassigned" },
    ],
    [projectUsers]
  );


  const detailTask = detailTaskId
    ? tasks.find((task) => task._id === detailTaskId)
    : null;
  const checkpointsEditable = Boolean(detailTask) && canTickCheckpoints(detailTask);
  const pauseTaskWorkspaceRender = openTaskDialog;

  const Chip = ({ label, color, icon, variant = "default" }) => (
    <span
      className={`pdp-chip pdp-chip-${variant}`}
      style={{
        backgroundColor:
          variant === "outlined" ? "transparent" : `${color}15`,
        color: color,
        borderColor: `${color}30`,
      }}
    >
      {icon && <span className="pdp-chip-icon">{icon}</span>}
      {label}
    </span>
  );

  const Avatar = ({ children, size = "medium" }) => (
    <div className={`pdp-avatar pdp-avatar-${size}`}>
      {children}
    </div>
  );

  const Tooltip = ({ title, children }) => (
    <div className="pdp-tooltip">
      {children}
      <span className="pdp-tooltip-text">{title}</span>
    </div>
  );

  const Alert = ({ severity, children, onClose }) => (
    <div className={`pdp-alert pdp-alert-${severity}`}>
      <div className="pdp-alert-content">{children}</div>
      {onClose && (
        <button className="pdp-alert-close" onClick={onClose}>
          <Icons.Close />
        </button>
      )}
    </div>
  );

  const LinearProgress = ({ value }) => (
    <div className="pdp-linear-progress">
      <div
        className="pdp-linear-progress-bar"
        style={{ width: `${value}%` }}
      />
    </div>
  );

  const CircularProgress = ({ size = 40, thickness = 3.6 }) => (
    <div
      className="pdp-circular-progress"
      style={{ width: size, height: size }}
    >
      <svg
        className="pdp-circular-progress-svg"
        viewBox="22 22 44 44"
      >
        <circle
          className="pdp-circular-progress-circle"
          cx="44"
          cy="44"
          r="20.2"
          fill="none"
          strokeWidth={thickness}
        />
      </svg>
    </div>
  );

  // Full Screen Image Preview
  if (imagePreview) {
    return (
      <div className="pdp-image-preview-screen">
        <div className="pdp-image-preview-shell">
          <div className="pdp-image-preview-header">
            <div className="pdp-image-preview-title">
              <Icons.Image />
              <h3>{imagePreview.name}</h3>
            </div>
            <button
              className="pdp-image-preview-close"
              onClick={closeImagePreview}
              aria-label="Close image preview"
            >
              <Icons.Close />
            </button>
          </div>
          <div className="pdp-image-preview-body">
            <div className="pdp-image-preview-frame">
              <img
                src={imagePreview.url}
                alt={imagePreview.name || "Attachment preview"}
                className="pdp-image-preview-full"
                onError={(event) => {
                  const fallbackUrl = getLiveUploadUrl(imagePreview.path);
                  if (fallbackUrl && event.currentTarget.src !== fallbackUrl) {
                    event.currentTarget.src = fallbackUrl;
                  }
                }}
              />
            </div>
          </div>
          <div className="pdp-image-preview-footer">
            <button
              className="pdp-button pdp-button-primary"
              onClick={() =>
                downloadImage(imagePreview)
              }
            >
              <Icons.Download />
              Download
            </button>
            <button
              className="pdp-button pdp-button-outline"
              onClick={closeImagePreview}
            >
              Close
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Full Screen PDF Viewer
  if (openPdfDialog) {
    return (
      <div className="pdp-container">
        {snackbar.open && (
          <div className="pdp-snackbar">
            <Alert severity={snackbar.severity} onClose={handleCloseSnackbar}>
              {snackbar.message}
            </Alert>
          </div>
        )}

        {createPortal(
          <div className="pdp-modal pdp-pdf-modal">
            <div
              className="pdp-modal-backdrop"
              onClick={closePdfPreview}
            />
            <div className="pdp-modal-content">
              <div className="pdp-modal-header pdp-modal-header-primary">
                <div className="pdp-modal-header-content">
                  <Icons.PictureAsPdf />
                  <h3>{selectedPdfName}</h3>
                </div>
                <button
                  className="pdp-modal-close"
                  onClick={closePdfPreview}
                >
                  <Icons.Close />
                </button>
              </div>
              <div className="pdp-modal-body pdp-pdf-viewer">
                {isImagePath(selectedPdfName || selectedPdfUrl) ? (
                  <img
                    src={selectedPdfUrl}
                    alt={selectedPdfName || "Attachment preview"}
                    className="pdp-file-preview-image"
                    onError={handlePreviewImageError}
                  />
                ) : pdfLoading ? (
                  <div
                    className="pdp-pdf-loading"
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      justifyContent: "center",
                      minHeight: "350px",
                      gap: "16px",
                      padding: "40px 20px",
                    }}
                  >
                    <CircularProgress size={44} />
                    <p
                      style={{
                        margin: 0,
                        color: "#64748b",
                        fontSize: "14px",
                        fontWeight: 500,
                      }}
                    >
                      Loading document preview...
                    </p>
                  </div>
                ) : pdfBlobUrl || selectedPdfUrl ? (
                  <iframe
                    src={pdfBlobUrl || selectedPdfUrl}
                    title={selectedPdfName || "File Viewer"}
                    className="pdp-pdf-frame"
                  />
                ) : (
                  <div
                    className="pdp-pdf-error"
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      justifyContent: "center",
                      minHeight: "300px",
                      padding: "32px 20px",
                      textAlign: "center",
                      gap: "12px",
                    }}
                  >
                    <p
                      style={{
                        color: "#e11d48",
                        fontWeight: 600,
                        fontSize: "15px",
                        margin: 0,
                      }}
                    >
                      {pdfError || "Document preview is unavailable"}
                    </p>
                    <p
                      style={{
                        color: "#64748b",
                        fontSize: "13px",
                        maxWidth: "420px",
                        margin: 0,
                      }}
                    >
                      You can download or open the document directly to view it
                      on your device.
                    </p>
                    <button
                      type="button"
                      className="pdp-button pdp-button-primary"
                      style={{ marginTop: "8px" }}
                      onClick={() =>
                        downloadPdf(selectedPdfPath, selectedPdfName)
                      }
                    >
                      <Icons.Download />
                      Download Document
                    </button>
                  </div>
                )}
              </div>
              <div className="pdp-modal-footer">
                {(pdfBlobUrl || selectedPdfUrl) && (
                  <button
                    type="button"
                    className="pdp-button pdp-button-outline"
                    onClick={() =>
                      window.open(
                        pdfBlobUrl || selectedPdfUrl,
                        "_blank",
                        "noopener,noreferrer"
                      )
                    }
                  >
                    <Icons.Visibility />
                    Open in New Tab
                  </button>
                )}
                <button
                  type="button"
                  className="pdp-button pdp-button-primary"
                  onClick={() =>
                    downloadPdf(selectedPdfPath, selectedPdfName)
                  }
                  disabled={!selectedPdfPath && !selectedPdfUrl}
                >
                  <Icons.Download />
                  Download
                </button>
                <button
                  type="button"
                  className="pdp-button pdp-button-outline"
                  onClick={closePdfPreview}
                >
                  Close
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
      </div>
    );
  }

  // Loading state when no project details are available yet
  if (loading.project && !projectDetails) {
    return (
      <div className="pdp-container">
        <div className="pdp-loading" style={{ minHeight: "60vh" }}>
          <CircularProgress />
          <span>Loading project details and tasks...</span>
        </div>
      </div>
    );
  }

  // Error state if project not found
  if (!projectDetails && !loading.project) {
    return (
      <div className="pdp-container">
        <div className="pdp-topbar">
          <button
            type="button"
            className="pdp-back-btn"
            onClick={() => navigate("/ciisUser/project")}
          >
            <Icons.ArrowBack />
            <span>Back to Projects</span>
          </button>
        </div>
        <div className="pdp-empty-state" style={{ marginTop: "2rem" }}>
          <Icons.NoProjects />
          <h2>Project Not Found</h2>
          <p>The requested project does not exist or you do not have permission to view it.</p>
          <button
            type="button"
            className="pdp-button pdp-button-primary"
            onClick={() => navigate("/ciisUser/project")}
          >
            Go to My Projects
          </button>
        </div>
      </div>
    );
  }

  // ---- Page-level numbers (from server stats, which cover every task, not just this page) ----
  const nowForPage = new Date();
  const totalTaskCount = stats.totalTasks || 0;
  const doneTaskCount = stats.completedTasks || 0;
  const reopenedTaskCount = stats.reopenedTasks ?? Math.max(0, totalTaskCount - (stats.completedTasks || 0) - (stats.pendingTasks || 0) - (stats.inProgressTasks || 0) - (stats.onHoldTasks || 0) - (stats.overdueTasks || 0) - (stats.cancelledTasks || 0));
  const lateTaskCount = projectSummary?.lateTasks ?? stats.overdueTasks ?? 0;
  const openTaskCount =
    projectSummary?.openTasks ??
    Math.max(0, totalTaskCount - doneTaskCount - (stats.cancelledTasks || 0));
  const openNotLateCount = Math.max(0, openTaskCount - lateTaskCount);
  const progressPct = getTaskProgress();
  const projectHealth = getProjectHealth(
    {
      status: projectDetails.status,
      endDate: projectDetails.endDate,
      totalTasks: totalTaskCount,
      openTasks: openTaskCount,
      lateTasks: lateTaskCount,
    },
    nowForPage
  );
  const endDatePassed = projectHealth.key === "overdue";
  const daysSinceEnd = getDaysSince(projectDetails.endDate, nowForPage);
  const canManageProject = Boolean(viewer.canManageProject);
  const managerNames = (projectDetails.managers || [])
    .map((manager) => manager?.name || manager?.email)
    .filter(Boolean);
  const barTotal = Math.max(1, doneTaskCount + openNotLateCount + lateTaskCount);

  const lateTasksOnPage = displayedTasks.filter((task) => isTaskLate(task));
  const openTasksOnPage = displayedTasks.filter((task) => isTaskOpen(task) && !isTaskLate(task));
  const closedTasksOnPage = displayedTasks.filter((task) => !isTaskOpen(task));

  const workloadRows = (teamSummary || [])
    .filter((row) => row.id !== "unassigned" || (row.open || 0) > 0)
    .map((row) => ({
      ...row,
      open: typeof row.open === "number" ? row.open : (row.pending || 0) + (row.inProgress || 0),
      overdue: row.overdue || 0,
    }))
    .sort((a, b) => b.open - a.open);
  const maxWorkload = Math.max(1, ...workloadRows.map((row) => row.open));
  const busiest = workloadRows[0];
  const idleMembers = workloadRows.filter((row) => row.id !== "unassigned" && row.open === 0);
  const workloadHint =
    busiest && busiest.open > 1 && busiest.id !== "unassigned" && busiest.open === openTaskCount && idleMembers.length
      ? `All ${busiest.open} open tasks are with ${String(busiest.name).split(" ")[0]}. Delegate one to ${idleMembers
          .slice(0, 2)
          .map((row) => String(row.name).split(" ")[0])
          .join(" or ")}?`
      : "";

  const totalPagesCount = Math.max(
    1,
    taskPagination?.totalPages || Math.ceil((taskPagination?.total || totalTaskCount) / taskLimit) || 1
  );
  const filteredTotal =
    typeof taskPagination?.total === "number" && taskPagination.total > 0 ? taskPagination.total : totalTaskCount;
  const pageStart = filteredTotal === 0 ? 0 : (taskPage - 1) * taskLimit + 1;
  const pageEnd = Math.min(taskPage * taskLimit, filteredTotal);

  const goToTaskPage = (nextPage) => {
    setTaskPage(nextPage);
    loadProjectDetails(projectId, nextPage, taskLimit);
  };

  const renderPager = (compact = false) => (
    <div className={`pdv-pager ${compact ? "pdv-pager-compact" : ""}`}>
      <span className="pdv-pager-info">
        {pageStart}–{pageEnd} of {filteredTotal}
      </span>
      <button
        type="button"
        className="pdv-pager-btn"
        disabled={taskPage <= 1 || loading.tasks}
        onClick={() => goToTaskPage(taskPage - 1)}
        aria-label="Previous page"
      >
        <FiChevronLeft />
      </button>
      <button
        type="button"
        className="pdv-pager-btn"
        disabled={taskPage >= totalPagesCount || loading.tasks}
        onClick={() => goToTaskPage(taskPage + 1)}
        aria-label="Next page"
      >
        <FiChevronRight />
      </button>
      {!compact && (
        <select
          className="pdv-select pdv-select-sm"
          value={taskLimit}
          aria-label="Tasks per page"
          onChange={(e) => {
            const newLimit = parseInt(e.target.value, 10) || 25;
            setTaskLimit(newLimit);
            setTaskPage(1);
            loadProjectDetails(projectId, 1, newLimit);
          }}
        >
          {[10, 25, 50, 100].map((size) => (
            <option value={size} key={size}>
              {size} per page
            </option>
          ))}
        </select>
      )}
    </div>
  );

  const renderStatusBadge = (task) => {
    const meta = getTaskStatusMeta(task);
    return <span className={`pdv-status pdv-status-${meta.tone}`} title={meta.hint}>{meta.label}</span>;
  };

  const renderDueText = (task) => {
    const due = getTaskDueDate(task);
    if (!due) return <span className="pdv-muted">No due date</span>;
    if (isTaskLate(task)) {
      const days = getDaysLate(task);
      return (
        <span className="pdv-late-text">
          Due {formatTaskDue(due)} · {days} day{days === 1 ? "" : "s"} late
        </span>
      );
    }
    return <span className="pdv-muted">Due {formatTaskDue(due)}</span>;
  };

  const renderTaskActions = (task, { size = "md" } = {}) => {
    const steps = getTaskNextSteps(task, viewer);
    const pendingRequest = getPendingExtensionRequest(task);
    const unifiedExt = myExtensionByTarget[`project_task:${projectId}:${task._id}`];
    const hasPending = Boolean(pendingRequest || unifiedExt?.status === "pending");
    const taskStatusLower = String(task?.status || "").trim().toLowerCase();
    const isTaskClosed = ["completed", "approved", "cancelled"].includes(taskStatusLower);
    return (
      <div className={`pdv-actions pdv-actions-${size}`} onClick={(e) => e.stopPropagation()}>
        {steps.lock && (
          <span className={`pdv-lock pdv-lock-${steps.lock.kind}`}>
            {steps.lock.kind === "clock" ? <FiClock /> : <FiLock />}
            {steps.lock.message}
          </span>
        )}
        {steps.actions.map((action) => (
          <button
            key={action.key}
            type="button"
            className={`pdv-btn ${action.primary ? "pdv-btn-primary" : "pdv-btn-outline"}`}
            disabled={Boolean(action.disabled) || loading.tasks || actionSaving}
            title={action.disabled ? steps.lock?.message : undefined}
            onClick={() => handleTaskAction(task, action)}
          >
            {ACTION_ICONS[action.key] || null}
            {action.label}
          </button>
        ))}
        {(unifiedExt || pendingRequest) && (
          <ExtensionStatusPill request={unifiedExt || { ...pendingRequest, status: "pending" }} />
        )}
        {!isTaskClosed && !hasPending && !steps.actions.some((a) => a.key === "ask-time" || a.key === "extend") && (
          <button
            type="button"
            className="pdv-btn pdv-btn-outline"
            disabled={loading.tasks || actionSaving}
            onClick={() =>
              setExtensionModal({
                entityType: "project_task",
                taskId: task._id,
                projectId,
                title: task.title || "Project Task",
                currentDueDate: getTaskDueDate(task),
              })
            }
          >
            <FiCalendar /> Extend Date
          </button>
        )}
        {pendingRequest && !steps.managerLate && (
          <span className="pdv-muted">Waiting for your manager</span>
        )}
        {pendingRequest && steps.managerLate && (
          <span className="pdv-request">
            <button
              type="button"
              className="pdv-link-btn"
              disabled={actionSaving}
              onClick={() => handleDecideExtension(task, pendingRequest, true)}
            >
              Approve
            </button>
            <button
              type="button"
              className="pdv-link-btn pdv-link-danger"
              disabled={actionSaving}
              onClick={() => handleDecideExtension(task, pendingRequest, false)}
            >
              Reject
            </button>
          </span>
        )}
      </div>
    );
  };

  const renderTaskRow = (task, { showStatus = true } = {}) => {
    const assigneeName = getTaskAssigneeNames(task);
    const firstAssignee = assigneeName === "Unassigned" ? "" : assigneeName.split(",")[0].trim();
    const isHigh = String(task.priority || "").toLowerCase() === "high";
    const pendingRequest = getPendingExtensionRequest(task);
    return (
      <div
        className="pdv-row"
        key={task._id}
        role="button"
        tabIndex={0}
        onClick={() => setDetailTaskId(task._id)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            setDetailTaskId(task._id);
          }
        }}
      >
        <span
          className="pdv-avatar"
          style={{ background: firstAssignee ? getAvatarColor(firstAssignee) : "#cbd5e1" }}
          title={assigneeName}
        >
          {firstAssignee ? getInitials(firstAssignee) : <FiUser />}
        </span>
        <div className="pdv-row-main">
          <div className="pdv-row-top">
            <span className="pdv-row-title">{task.title}</span>
            <span className="pdv-row-badges">
              {pendingRequest ? (
                <span className="pdv-tag pdv-tag-amber">
                  Asked for +{pendingRequest.days} day{pendingRequest.days === 1 ? "" : "s"}
                </span>
              ) : isHigh ? (
                <span className="pdv-tag pdv-tag-red">High</span>
              ) : null}
              {showStatus && renderStatusBadge(task)}
            </span>
          </div>
          <div className="pdv-row-sub">{renderDueText(task)}</div>
          <div className="pdv-row-actions">
            {renderTaskActions(task)}
            <span className="pdv-row-links" onClick={(e) => e.stopPropagation()}>
              {["pending", "overdue"].includes(normalizeTaskStatus(task.status)) && (
                <button type="button" className="pdv-link-btn" onClick={() => handleOpenEditTaskDialog(task)}>
                  <FiEdit2 /> Edit
                </button>
              )}
              <button type="button" className="pdv-link-btn" onClick={() => handleLoadActivityLogs(task._id)}>
                <FiClock /> History
              </button>
            </span>
          </div>
        </div>
      </div>
    );
  };

  const renderListView = () => {
    if (loading.tasks && displayedTasks.length === 0) {
      return (
        <div className="pdp-loading">
          <CircularProgress />
        </div>
      );
    }
    if (displayedTasks.length === 0) {
      return (
        <div className="pdv-empty">
          <FiCheckSquare />
          <h3>{tasks.length === 0 && taskFilter === "all" && !taskSearchTerm ? "No tasks yet" : "No tasks match your filters"}</h3>
          <p>
            {tasks.length === 0 && taskFilter === "all" && !taskSearchTerm
              ? "Start by creating the first task for this project."
              : "Change the filter, person or search to see tasks."}
          </p>
          <button type="button" className="pdv-btn pdv-btn-primary" onClick={handleOpenCreateTaskDialog}>
            <FiPlus /> New task
          </button>
        </div>
      );
    }
    return (
      <div className="pdv-groups">
        {lateTasksOnPage.length > 0 && (
          <section className="pdv-group">
            <div className="pdv-group-head pdv-group-late">
              <span>OVERDUE · {lateTasksOnPage.length}</span>
              <span className="pdv-group-note">
                {viewer.canManageLateTasks
                  ? "Manager view – the person doing the task sees “Ask for more time” instead"
                  : "Only your manager can change a late task"}
              </span>
            </div>
            {lateTasksOnPage.map((task) => renderTaskRow(task, { showStatus: false }))}
          </section>
        )}
        {openTasksOnPage.length > 0 && (
          <section className="pdv-group">
            <div className="pdv-group-head">
              <span>NOT OVERDUE · {openTasksOnPage.length}</span>
            </div>
            {openTasksOnPage.map((task) => renderTaskRow(task))}
          </section>
        )}
        {closedTasksOnPage.length > 0 && (
          <section className="pdv-group">
            <div className="pdv-group-done">
              <span>
                <strong>Closed · {closedTasksOnPage.length}</strong>
                {!showDoneGroup && (
                  <>
                    {" "}
                    – {closedTasksOnPage.slice(0, 2).map((task) => task.title).join(", ")}
                    {closedTasksOnPage.length > 2 ? ` and ${closedTasksOnPage.length - 2} more` : ""}
                  </>
                )}
              </span>
              <button type="button" className="pdv-link-btn" onClick={() => setShowDoneGroup((value) => !value)}>
                {showDoneGroup ? "Hide" : "Show"}
              </button>
            </div>
            {showDoneGroup && closedTasksOnPage.map((task) => renderTaskRow(task))}
          </section>
        )}
      </div>
    );
  };

  const BOARD_COLUMNS = [
    { key: "pending", label: "Pending / Reopen", match: (s) => s === "pending" || s === "reopen" },
    { key: "in progress", label: "In Progress", match: (s) => s === "in progress" },
    { key: "on hold", label: "On Hold", match: (s) => s === "on hold" },
    { key: "overdue", label: "Overdue", match: (s) => s === "overdue" },
    { key: "completed", label: "Completed / Cancelled", match: (s) => s === "completed" || s === "cancelled" },
  ];

  const renderBoardView = () => loading.tasks ? (
    <p className="pdv-muted" role="status">Loading board tasks...</p>
  ) : (
    <div className="pdv-board">
      {BOARD_COLUMNS.map((column) => {
        const items = displayedTasks.filter((task) => column.match(getEffectiveTaskStatus(task)));
        const pageCount = Math.max(1, Math.ceil(items.length / 10));
        const page = Math.min(boardPages[column.key] || 1, pageCount);
        return (
          <div className={`pdv-board-col pdv-board-${column.key.replace(" ", "-")}`} key={column.key}>
            <div className="pdv-board-head">
              <span>{column.label}</span>
              <span className="pdv-count">{items.length}</span>
            </div>
            {items.slice((page - 1) * 10, page * 10).map((task) => (
              <button type="button" className="pdv-board-card" key={task._id} onClick={() => setDetailTaskId(task._id)}>
                <span className="pdv-board-title">{task.title}</span>
                <span className="pdv-board-meta">
                  {renderDueText(task)}
                </span>
                <span className="pdv-board-meta pdv-muted">{getTaskAssigneeNames(task)}</span>
              </button>
            ))}
            {items.length === 0 && <p className="pdv-board-empty">Nothing here</p>}
            {pageCount > 1 && (
              <nav className="pdv-board-pager" aria-label={`${column.label} pages`}>
                <button type="button" onClick={() => setBoardPages(previous => ({ ...previous, [column.key]: page - 1 }))} disabled={page === 1} aria-label={`Previous ${column.label} page`}>Previous</button>
                <span>{page} / {pageCount}</span>
                <button type="button" onClick={() => setBoardPages(previous => ({ ...previous, [column.key]: page + 1 }))} disabled={page === pageCount} aria-label={`Next ${column.label} page`}>Next</button>
              </nav>
            )}
          </div>
        );
      })}
    </div>
  );

  const renderTimelineView = () => {
    const withDue = [...displayedTasks]
      .filter((task) => getTaskDueDate(task))
      .sort((a, b) => getTaskDueDate(a) - getTaskDueDate(b));
    const noDue = displayedTasks.filter((task) => !getTaskDueDate(task));
    const groups = [];
    withDue.forEach((task) => {
      const label = formatShortDate(getTaskDueDate(task), { withYear: true });
      const last = groups[groups.length - 1];
      if (last && last.label === label) last.items.push(task);
      else groups.push({ label, items: [task] });
    });
    if (noDue.length) groups.push({ label: "No due date", items: noDue });
    return (
      <div className="pdv-timeline">
        {groups.map((group) => (
          <div className="pdv-timeline-day" key={group.label}>
            <div className="pdv-timeline-date">{group.label}</div>
            <div className="pdv-timeline-items">{group.items.map((task) => renderTaskRow(task))}</div>
          </div>
        ))}
        {groups.length === 0 && <p className="pdv-muted">No tasks to show.</p>}
      </div>
    );
  };

  const VIEW_TABS = [
    { key: "list", label: "List" },
    { key: "board", label: "Board" },
    { key: "timeline", label: "Timeline" },
    { key: "files", label: "Files", count: documentCount },
    { key: "info", label: "Team & info" },
  ];
  const isTaskView = ["list", "board", "timeline"].includes(taskView);

  return (
    <div className="pdp-container pdv-page">
      {snackbar.open && (
        <div className="pdp-snackbar">
          <Alert severity={snackbar.severity} onClose={handleCloseSnackbar}>
            {snackbar.message}
          </Alert>
        </div>
      )}

      {viewer.hasAttendanceToday === false && (
        <div className="pdv-clock-bar" role="status">
          <FiClock />
          <span>
            <strong>Clock in to update your tasks.</strong> Status buttons stay off until you clock in for today.
          </span>
          <button type="button" className="pdv-btn pdv-btn-amber" onClick={() => navigate("/ciisUser/attendance")}>
            Clock in
          </button>
        </div>
      )}

      {/* Header */}
      <header className="pdv-header">
        <div className="pdv-header-main">
          <nav className="pdv-breadcrumb" aria-label="Breadcrumb">
            <button type="button" onClick={() => navigate("/ciisUser/project")}>
              Projects
            </button>
            <FiChevronRight />
            <span>{projectDetails.projectName}</span>
          </nav>
          <h1 className="pdv-title">{projectDetails.projectName}</h1>
          <div className="pdv-meta" style={{ flexWrap: "wrap", gap: 10 }}>
            <span className={`pdv-health pdv-health-${projectHealth.key}`}>{projectHealth.label}</span>
            <span className={`pdv-tag pdv-priority-${String(projectDetails.priority || "medium").toLowerCase()}`}>
              {String(projectDetails.priority || "Medium").replace(/^\w/, (c) => c.toUpperCase())} priority
            </span>
            <span className="pdv-meta-line">
              {(projectDetails.startDate || projectDetails.endDate) && (
                <>
                  {projectDetails.startDate ? formatShortDate(projectDetails.startDate) : "No start"} –{" "}
                  {projectDetails.endDate ? formatShortDate(projectDetails.endDate, { withYear: true }) : "No end date"}
                  {" · "}
                </>
              )}
              Manager:{" "}
              {managerPicker ? (
                <span className="pdv-manager-picker">
                  <select
                    aria-label="Project manager"
                    value={managerPicker.value}
                    disabled={managerPicker.loading || actionSaving}
                    onChange={(e) => setManagerPicker((prev) => ({ ...prev, value: e.target.value }))}
                  >
                    <option value="">{managerPicker.loading ? "Loading people…" : "No manager"}</option>
                    {managerPicker.users.map((user) => (
                      <option key={getUserId(user)} value={String(getUserId(user))}>
                        {user.name || user.email}
                      </option>
                    ))}
                  </select>{" "}
                  <button type="button" className="pdv-manager-btn" disabled={managerPicker.loading || actionSaving} onClick={() => saveManager(managerPicker.value)}>
                    Save
                  </button>{" "}
                  <button type="button" className="pdv-manager-btn pdv-manager-btn-muted" onClick={() => setManagerPicker(null)}>
                    Cancel
                  </button>
                </span>
              ) : managerNames.length ? (
                <>
                  <strong>{managerNames.join(", ")}</strong>
                  {viewer.canAssignManager && (
                    <>
                      {" "}
                      <button type="button" className="pdv-manager-btn" onClick={openManagerPicker}>Change</button>{" "}
                      <button type="button" className="pdv-manager-btn pdv-manager-btn-danger" disabled={actionSaving} onClick={() => saveManager(null)}>Remove</button>
                    </>
                  )}
                </>
              ) : viewer.canAssignManager ? (
                <button type="button" className="pdv-manager-btn" onClick={openManagerPicker}>
                  Set manager
                </button>
              ) : (
                <strong>not set</strong>
              )}
            </span>
            {(() => {
              const projectExt = myExtensionByTarget[`project:${projectId}`];
              const canExtendProject = !["completed", "cancelled"].includes(String(projectDetails.status || "").toLowerCase());
              return (
                <>
                  {projectExt && <ExtensionStatusPill request={projectExt} />}
                  {canExtendProject && projectExt?.status !== "pending" && (
                    <button
                      type="button"
                      className="pdv-btn pdv-btn-outline"
                      style={{ height: 30, padding: "0 10px", fontSize: 12.5 }}
                      onClick={() =>
                        setExtensionModal({
                          entityType: "project",
                          projectId,
                          title: projectDetails.projectName || "Project",
                          currentDueDate: projectDetails.endDate || null,
                        })
                      }
                    >
                      <FiCalendar /> Request End Date Extension
                    </button>
                  )}
                </>
              );
            })()}
          </div>
          {projectDetails.description && projectDetails.description.trim() !== projectDetails.projectName && (
            <p className="pdv-desc">{projectDetails.description}</p>
          )}
        </div>
      </header>

      {/* What is left */}
      <section className="pdv-summary">
        <div className="pdv-left">
          <span className={`pdv-left-number ${lateTaskCount > 0 ? "is-late" : ""}`}>{openTaskCount}</span>
          <span className="pdv-left-label">task{openTaskCount === 1 ? "" : "s"} left</span>
          <span className="pdv-left-sub">
            {openTaskCount === 0
              ? "nothing open"
              : lateTaskCount === openTaskCount
              ? `all ${lateTaskCount} ${lateTaskCount === 1 ? "is" : "are"} overdue`
              : lateTaskCount > 0
              ? `${lateTaskCount} overdue`
              : projectSummary?.nextDueDate
              ? `next due ${formatTaskDue(projectSummary.nextDueDate)}`
              : "none overdue"}
          </span>
        </div>
        <div className="pdv-progress">
          <div className="pdv-progress-head">
            <strong>
              Total: {totalTaskCount} task{totalTaskCount === 1 ? "" : "s"} · {progressPct}% completed
            </strong>
            <span className="pdv-muted">
              {doneTaskCount} Completed · {stats.pendingTasks || 0} Pending · {stats.inProgressTasks || 0} In Progress · {stats.onHoldTasks || 0} On Hold · {reopenedTaskCount} Reopen · {lateTaskCount} Overdue · {stats.cancelledTasks || 0} Cancelled
            </span>
          </div>
          <div className="pdv-bar" aria-label={`${doneTaskCount} completed, ${openNotLateCount} remaining and not overdue, ${lateTaskCount} overdue`}>
            <span className="pdv-bar-done" style={{ width: `${(doneTaskCount / barTotal) * 100}%` }} />
            <span className="pdv-bar-open" style={{ width: `${(openNotLateCount / barTotal) * 100}%` }} />
            <span className="pdv-bar-late" style={{ width: `${(lateTaskCount / barTotal) * 100}%` }} />
          </div>
          {endDatePassed && (
            <div className="pdv-end-alert">
              <span>
                <strong>
                  End date passed {daysSinceEnd} day{daysSinceEnd === 1 ? "" : "s"} ago
                </strong>{" "}
                ({formatShortDate(projectDetails.endDate, { withYear: true })}). Finish {openTaskCount} task
                {openTaskCount === 1 ? "" : "s"}, then close – or set a new date.
              </span>
              {canManageProject && (
                <span className="pdv-end-actions">
                  <button
                    type="button"
                    className="pdv-btn pdv-btn-outline"
                    onClick={() => setActionDialog({ type: "set-end-date", endDate: toDateInputValue(projectDetails.endDate) })}
                  >
                    Set new date
                  </button>
                  <button
                    type="button"
                    className="pdv-btn pdv-btn-primary"
                    onClick={() => setActionDialog({ type: "close-project" })}
                  >
                    Close when done
                  </button>
                </span>
              )}
            </div>
          )}
          {!endDatePassed && projectHealth.key === "finished" && projectHealth.label === "All done" && canManageProject && (
            <div className="pdv-end-alert pdv-end-alert-ok">
              <span>
                <strong>Every task is done.</strong> Close the project so it shows as finished.
              </span>
              <button type="button" className="pdv-btn pdv-btn-primary" onClick={() => setActionDialog({ type: "close-project" })}>
                Close project
              </button>
            </div>
          )}
        </div>
      </section>

      <div className="pdv-body">
        {/* Tasks */}
        <section className="pdv-panel">
          <div className="pdv-panel-head">
            <div className="pdv-view-tabs" role="tablist">
              {VIEW_TABS.map((tab) => (
                <button
                  type="button"
                  role="tab"
                  key={tab.key}
                  aria-selected={taskView === tab.key}
                  className={`pdv-view-tab ${taskView === tab.key ? "is-active" : ""}`}
                  onClick={() => {
                    if (tab.key === taskView) return;
                    taskViewRef.current = tab.key;
                    setTaskView(tab.key);
                    if (["list", "board", "timeline"].includes(tab.key)) {
                      setTaskPage(1);
                      loadProjectDetails(projectId, 1, taskLimit, { taskView: tab.key });
                    }
                  }}
                >
                  {tab.label}
                  {typeof tab.count === "number" && <span className="pdv-count">{tab.count}</span>}
                </button>
              ))}
            </div>
            {isTaskView && (
              <button type="button" className="pdv-btn pdv-btn-primary" onClick={handleOpenCreateTaskDialog} disabled={loading.tasks}>
                <FiPlus /> New task
              </button>
            )}
          </div>

          {isTaskView && (
            <div className="pdv-filters">
              <div className="pdv-search">
                <FiSearch />
                <input
                  type="text"
                  placeholder="Search tasks"
                  value={taskSearchTerm}
                  onChange={(e) => setTaskSearchTerm(e.target.value)}
                  aria-label="Search tasks"
                />
                {taskSearchTerm && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => {
                      setTaskSearchTerm("");
                      setTaskPage(1);
                      loadProjectDetails(projectId, 1, taskLimit, { taskSearchTerm: "" });
                    }}
                  >
                    <FiX />
                  </button>
                )}
              </div>
              <select
                className="pdv-select"
                value={taskAssigneeFilter}
                aria-label="Filter by person"
                onChange={(event) => {
                  const nextAssignee = event.target.value;
                  setTaskAssigneeFilter(nextAssignee);
                  setTaskPage(1);
                  loadProjectDetails(projectId, 1, taskLimit, { taskAssigneeFilter: nextAssignee });
                }}
              >
                {taskAssigneeOptions.map((option) => (
                  <option value={option.value} key={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              <select
                className={`pdv-select ${taskFilter !== "all" ? "is-active" : ""}`}
                value={taskFilter}
                aria-label="Filter by status"
                onChange={(e) => {
                  const nextFilter = e.target.value;
                  setTaskFilter(nextFilter);
                  setTaskPage(1);
                  loadProjectDetails(projectId, 1, taskLimit, { taskFilter: nextFilter });
                }}
              >
                {TASK_FILTER_OPTIONS.map((option) => (
                  <option value={option.value} key={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              {(taskFilter !== "all" || taskAssigneeFilter !== "all" || taskSearchTerm) && (
                <button
                  type="button"
                  className="pdv-link-btn"
                  onClick={() => {
                    setTaskFilter("all");
                    setTaskAssigneeFilter("all");
                    setTaskSearchTerm("");
                    setTaskPage(1);
                    loadProjectDetails(projectId, 1, taskLimit, {
                      taskFilter: "all",
                      taskAssigneeFilter: "all",
                      taskSearchTerm: "",
                    });
                  }}
                >
                  Reset
                </button>
              )}
              <span className="pdv-filters-spacer" />
              {taskView !== "board" && totalPagesCount > 1 && renderPager(true)}
            </div>
          )}

          <div className="pdv-panel-body">
            {pauseTaskWorkspaceRender && isTaskView ? (
              <div className="pdp-tasks-render-paused" aria-hidden="true" />
            ) : (
              <>
                {taskView === "list" && renderListView()}
                {taskView === "board" && renderBoardView()}
                {taskView === "timeline" && renderTimelineView()}
                {isTaskView && taskView !== "board" && displayedTasks.length > 0 && totalPagesCount > 1 && (
                  <div className="pdv-pager-foot">{renderPager(false)}</div>
                )}
              </>
            )}

          {/* TAB 1: DOCUMENTS */}
          {taskView === "files" && (
            <div className="pdp-documents-tab">
              <h2 className="pdp-documents-title">
                Project Documents
              </h2>
              <p className="pdp-documents-subtitle">
                Uploaded project documents
              </p>

              {hasAttachmentFile(projectDetails?.pdfFile) ? (
                <div className="pdp-document-card">
                  <div className="pdp-document-content">
                    <div className="pdp-document-info">
                      <div className="pdp-document-icon">
                        <Icons.PictureAsPdf />
                      </div>
                      <div className="pdp-document-details">
                        <h4>
                          {getProjectDocumentDisplayName(projectDetails)}
                        </h4>
                        <p>
                          Main project document • Uploaded on:{" "}
                          {projectDetails.createdAt
                            ? new Date(
                                projectDetails.createdAt
                              ).toLocaleDateString()
                            : "N/A"}
                        </p>
                      </div>
                    </div>
                    <div className="pdp-document-actions">
                      <button
                        className="pdp-button pdp-button-outline"
                        onClick={() =>
                          viewPdf(
                            getAttachmentPath(projectDetails.pdfFile),
                            getProjectDocumentDisplayName(projectDetails),
                            { projectId }
                          )
                        }
                      >
                        <Icons.Visibility />
                        Preview
                      </button>
                      <button
                        className="pdp-button pdp-button-outline"
                        onClick={() =>
                          downloadPdf(
                            getAttachmentPath(projectDetails.pdfFile),
                            getProjectDocumentDisplayName(projectDetails),
                            { projectId }
                          )
                        }
                      >
                        <Icons.Download />
                        Download
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <Alert severity="info">No project document uploaded</Alert>
              )}

              {SHOW_TASK_DOCUMENTS && (
                <>
                  <h3 className="pdp-task-documents-title">
                    Task Attachments (
                    {taskDocumentCount}
                    )
                  </h3>
                  {taskDocumentCount > 0 ? (
                    <div className="pdp-task-documents-grid">
                      {taskDocumentTasks.map((task) => (
                          <div
                            className="pdp-task-document-card"
                            key={task._id}
                          >
                            <div className="pdp-task-document-content">
                              <div className="pdp-task-document-header">
                                <div className="pdp-task-document-info">
                                  {isImagePath(task.pdfFile) ? (
                                    <Icons.Image />
                                  ) : (
                                    <Icons.InsertDriveFile />
                                  )}
                                  <div className="pdp-task-document-text">
                                    <h5>
                                      {getTaskDocumentDisplayName(
                                        task,
                                        projectDetails
                                      )}
                                    </h5>
                                    <p>From task: {task.title}</p>
                                    <p>
                                      Assigned: {getTaskAssigneeNames(task)} •
                                      Status:{" "}
                                      <Chip
                                        label={task.status}
                                        color={getStatusColor(task.status)}
                                      />
                                    </p>
                                  </div>
                                </div>
                                <div className="pdp-task-document-buttons">
                                  <button
                                    className="pdp-button pdp-button-outline pdp-button-sm"
                                    onClick={() =>
                                      viewPdf(
                                        task.pdfFile?.path,
                                        getTaskDocumentDisplayName(
                                          task,
                                          projectDetails
                                        ),
                                        { projectId, taskId: task._id }
                                      )
                                    }
                                  >
                                    <Icons.Visibility />
                                    Preview
                                  </button>
                                  <button
                                    className="pdp-button pdp-button-outline pdp-button-sm"
                                    onClick={() =>
                                      downloadPdf(
                                        task.pdfFile?.path,
                                        getTaskDocumentDisplayName(
                                          task,
                                          projectDetails
                                        ),
                                        { projectId, taskId: task._id }
                                      )
                                    }
                                  >
                                    <Icons.Download />
                                    Download
                                  </button>
                                </div>
                              </div>
                            </div>
                          </div>
                        ))}
                    </div>
                  ) : (
                    <Alert severity="info">No task documents available</Alert>
                  )}
                </>
              )}
            </div>
          )}

          {/* TAB 2: PROJECT INFO & TEAM */}
          {taskView === "info" && (
            <div className="pdp-info-tab">
              <h2 className="pdp-info-title">
                Project Information & Team
              </h2>

              <div className="pdp-info-grid">
                <div className="pdp-info-main">
                  <div className="pdp-info-card">
                    <h3 className="pdp-info-card-title">
                      Project Details
                    </h3>
                    <div className="pdp-info-details">
                      <div className="pdp-info-row">
                        <div className="pdp-info-column">
                          <div className="pdp-info-item">
                            <label>Project Name</label>
                            <p>{projectDetails.projectName}</p>
                          </div>
                          <div className="pdp-info-item">
                            <label>Status</label>
                            <Chip
                              label={projectDetails.status || "Active"}
                              color={getStatusColor(projectDetails.status)}
                            />
                          </div>
                        </div>
                        <div className="pdp-info-column">
                          <div className="pdp-info-item">
                            <label>Priority</label>
                            <Chip
                              label={projectDetails.priority || "Medium"}
                              color={getPriorityColor(projectDetails.priority)}
                            />
                          </div>
                          <div className="pdp-info-item">
                            <label>Project Timeline</label>
                            <p>
                              {projectDetails.startDate
                                ? new Date(
                                    projectDetails.startDate
                                  ).toLocaleDateString()
                                : "Not set"}{" "}
                              -{" "}
                              {projectDetails.endDate
                                ? new Date(
                                    projectDetails.endDate
                                  ).toLocaleDateString()
                                : "Not set"}
                            </p>
                          </div>
                        </div>
                        <div className="pdp-info-full">
                          <div className="pdp-info-item">
                            <label>Description</label>
                            <p>
                              {projectDetails.description ||
                                "No description provided."}
                            </p>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="pdp-info-sidebar">
                  <div className="pdp-stats-card">
                    <h3 className="pdp-stats-title">Quick Stats</h3>
                    <div className="pdp-stats-list">
                      <div className="pdp-stat-row">
                        <span>Total Tasks</span>
                        <strong>{stats.totalTasks}</strong>
                      </div>
                      <div className="pdp-stat-row">
                        <span>Completed</span>
                        <strong style={{ color: "#66BB6A" }}>
                          {stats.completedTasks}
                        </strong>
                      </div>
                      <div className="pdp-stat-row">
                        <span>In Progress</span>
                        <strong style={{ color: "#29B6F6" }}>
                          {stats.inProgressTasks}
                        </strong>
                      </div>
                      <div className="pdp-stat-row">
                        <span>Pending</span>
                        <strong style={{ color: "#FFA726" }}>
                          {stats.pendingTasks}
                        </strong>
                      </div>
                      <div className="pdp-stat-row">
                        <span>Overdue</span>
                        <strong style={{ color: "#D32F2F" }}>
                          {stats.overdueTasks}
                        </strong>
                      </div>
                      <div className="pdp-stat-row">
                        <span>On Hold</span>
                        <strong style={{ color: "#AB47BC" }}>
                          {stats.onHoldTasks}
                        </strong>
                      </div>
                      <div className="pdp-stat-row">
                        <span>Cancelled</span>
                        <strong style={{ color: "#EF5350" }}>
                          {stats.cancelledTasks}
                        </strong>
                      </div>
                      <div className="pdp-stat-divider" />
                      <div className="pdp-stat-row">
                        <span>Team Members</span>
                        <strong>{projectUsers.length}</strong>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="pdp-info-full-width">
                  <div className="pdp-team-card">
                    <h3 className="pdp-team-title">
                      <Icons.Group />
                      Team Members ({projectUsers.length})
                    </h3>
                    <div className="pdp-team-grid">
                      {projectUsers.map((user) => (
                        <div
                          className="pdp-team-member"
                          key={user._id || user.id || user.email}
                        >
                          <div className="pdp-team-member-content">
                            <div className="pdp-team-member-info">
                              <Avatar size="large">
                                {user.name?.charAt(0) || "U"}
                              </Avatar>
                              <div className="pdp-team-member-details">
                                <h5>{user.name || "Unnamed"}</h5>
                                <p>{user.email || "No email"}</p>
                                {user.role && (
                                  <Chip label={user.role} color="#9E9E9E" />
                                )}
                              </div>
                            </div>
                          </div>
                        </div>
                      ))}
                      {projectUsers.length === 0 && (
                        <div className="pdp-user-tabs-empty">
                          No team members assigned to this project yet.
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
          </div>
        </section>

        {/* Team workload */}
        <aside className="pdv-workload">
          <h3>Team workload</h3>
          {workloadRows.length === 0 && <p className="pdv-muted">No one is on this project yet.</p>}
          {workloadRows.map((row) => (
            <div className="pdv-work-row" key={row.id}>
              <span className="pdv-avatar pdv-avatar-sm" style={{ background: row.id === "unassigned" ? "#cbd5e1" : getAvatarColor(row.name) }}>
                {row.id === "unassigned" ? <FiUser /> : getInitials(row.name)}
              </span>
              <div className="pdv-work-main">
                <div className="pdv-work-top">
                  <span className="pdv-work-name">{row.name}</span>
                  <span className={row.overdue > 0 ? "pdv-late-text" : "pdv-muted"}>
                    {row.open} remaining
                  </span>
                </div>
                <div className="pdv-work-bar">
                  <span
                    className={row.overdue > 0 ? "is-late" : ""}
                    style={{ width: `${(row.open / maxWorkload) * 100}%` }}
                  />
                </div>
              </div>
            </div>
          ))}
          {workloadHint && <p className="pdv-work-hint">{workloadHint}</p>}
        </aside>
      </div>

      {/* TASK DETAIL MODAL */}
      {detailTask && !openPdfDialog && (
        <div className="pdp-modal pdp-task-detail-overlay">
          <div
            className="pdp-modal-backdrop"
            onClick={() => setDetailTaskId(null)}
          />
          <div className="pdp-modal-content pdp-modal-lg pdp-task-detail-modal">
            <div className="pdp-modal-header pdp-modal-header-primary">
              <h3>{detailTask.title}</h3>
              <button
                className="pdp-modal-close"
                onClick={() => setDetailTaskId(null)}
                aria-label="Close task details"
              >
                <Icons.Close />
              </button>
            </div>

            <div className="pdp-modal-body">
              <div className="pdp-task-detail-header">
                <span className={`pdv-status pdv-status-${getTaskStatusMeta(detailTask).tone}`}>
                  {getTaskStatusMeta(detailTask).label}
                </span>
                <span className="pdv-muted">{getTaskStatusMeta(detailTask).hint}</span>
                {String(detailTask.priority || "").toLowerCase() === "high" && (
                  <span className="pdv-tag pdv-tag-red">High priority</span>
                )}
              </div>
              <div className="pdv-detail-steps">
                <span className="pdv-detail-steps-label">Next step</span>
                {renderTaskActions(detailTask)}
                {getTaskNextSteps(detailTask, viewer).actions.length === 0 &&
                  !getTaskNextSteps(detailTask, viewer).lock && (
                    <span className="pdv-muted">Nothing to do – this task will not be worked on.</span>
                  )}
              </div>

              {detailTask.description && (
                <div className="pdp-task-detail-section">
                  <h4>Description</h4>
                  <p className="pdp-task-description">
                    {detailTask.description}
                  </p>
                </div>
              )}

              <div className="pdp-task-detail-grid">
                <div className="pdp-task-meta-item">
                  <Icons.Person />
                  <span>{getTaskAssigneeNames(detailTask)}</span>
                </div>
                {detailTask.dueDate && (
                  <div className="pdp-task-meta-item">
                    <Icons.CalendarToday />
                    <span>Due: {formatDueDateTime(detailTask.dueDate)}</span>
                  </div>
                )}
                <div className="pdp-task-meta-item">
                  <Icons.AccessTime />
                  <span>
                    Created:{" "}
                    {detailTask.createdAt
                      ? new Date(detailTask.createdAt).toLocaleString()
                      : "N/A"}
                  </span>
                </div>
              </div>

              {/* Checkpoints */}
              {Array.isArray(detailTask.checkpoints) &&
                detailTask.checkpoints.length > 0 && (
                  <div className="pdp-task-detail-section">
                    <h4>
                      Checkpoints (
                      {
                        detailTask.checkpoints.filter((cp) => cp.completed)
                          .length
                      }
                      /{detailTask.checkpoints.length})
                    </h4>
                    {!checkpointsEditable && (
                      <div className="pdv-checklist-lock">
                        <FiLock />
                        {isTaskLate(detailTask)
                          ? "This task is late – the checklist opens again when your manager gives it a new date."
                          : normalizeTaskStatus(detailTask.status) === "completed"
                          ? "Completed – reopen the task to change the checklist."
                          : "Start the task to tick these."}
                      </div>
                    )}
                    <div className="pdp-checkpoint-display-list">
                      {detailTask.checkpoints.map((cp, idx) => (
                        <label
                          key={cp._id || cp.id || idx}
                          className={`pdp-checkpoint-display-item ${
                            cp.completed ? "completed" : ""
                          }`}
                        >
                          <input
                            type="checkbox"
                            className="pdp-checkpoint-check"
                            checked={Boolean(cp.completed)}
                            disabled={!checkpointsEditable || savingCheckpoint || !(cp._id || cp.id)}
                            onChange={() => handleToggleCheckpoint(detailTask, cp)}
                          />
                          <span className="pdp-checkpoint-title">
                            {cp.title}
                          </span>
                        </label>
                      ))}
                    </div>
                  </div>
                )}

              {["pending", "overdue"].includes(
                normalizeTaskStatus(detailTask.status)
              ) && (
                <div className="pdp-task-detail-actions">
                  <button
                    className="pdp-button pdp-button-outline"
                    onClick={() => handleOpenEditTaskDialog(detailTask)}
                  >
                    <Icons.Edit />
                    Edit task
                  </button>
                </div>
              )}

              {hasAttachmentFile(detailTask.pdfFile) && (
                <div className="pdp-task-detail-section">
                  <h4>Attachment</h4>
                  <div className="pdp-detail-attachment">
                    {isImagePath(detailTask.pdfFile) && (
                      <button
                        type="button"
                        className="pdp-detail-image-button"
                        onClick={() =>
                          viewPdf(
                            getAttachmentPath(detailTask.pdfFile),
                            getTaskDocumentDisplayName(
                              detailTask,
                              projectDetails
                            ),
                            { projectId, taskId: detailTask._id }
                          )
                        }
                      >
                        <img
                          src={getUploadUrl(getAttachmentPath(detailTask.pdfFile))}
                          alt={getTaskDocumentDisplayName(
                            detailTask,
                            projectDetails
                          )}
                          className="pdp-detail-image-preview"
                          onError={(event) => {
                            const fallbackUrl = getLiveUploadUrl(
                              getAttachmentPath(detailTask.pdfFile)
                            );
                            if (
                              fallbackUrl &&
                              event.currentTarget.src !== fallbackUrl
                            )
                              event.currentTarget.src = fallbackUrl;
                          }}
                        />
                      </button>
                    )}
                    <div className="pdp-detail-attachment-info">
                      <div className="pdp-detail-attachment-name">
                        {isImagePath(detailTask.pdfFile) ? (
                          <Icons.Image />
                        ) : (
                          <Icons.InsertDriveFile />
                        )}
                        <span>
                          {getTaskDocumentDisplayName(
                            detailTask,
                            projectDetails
                          )}
                        </span>
                      </div>
                      <div className="pdp-task-detail-actions">
                        <button
                          className="pdp-button pdp-button-outline"
                          onClick={() =>
                            viewPdf(
                              getAttachmentPath(detailTask.pdfFile),
                              getTaskDocumentDisplayName(
                                detailTask,
                                projectDetails
                              ),
                              { projectId, taskId: detailTask._id }
                            )
                          }
                        >
                          <Icons.Visibility />
                          Preview
                        </button>
                        <button
                          className="pdp-button pdp-button-outline"
                          onClick={() =>
                            downloadPdf(
                              getAttachmentPath(detailTask.pdfFile),
                              getTaskDocumentDisplayName(
                                detailTask,
                                projectDetails
                              ),
                              { projectId, taskId: detailTask._id }
                            )
                          }
                        >
                          <Icons.Download />
                          Download
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Remarks Thread */}
              <div className="pdp-task-remarks">
                <h5 className="pdp-remarks-title">
                  <Icons.Comment />
                  Remarks ({detailTask.remarks?.length || 0})
                </h5>
                {detailTask.remarks?.length > 0 ? (
                  <div className="pdp-remarks-list">
                    {detailTask.remarks.map((r, idx) => (
                      <div className="pdp-remark-item" key={idx}>
                        {r.text && (
                          <p className="pdp-remark-text">{r.text}</p>
                        )}
                        {r.image && (
                          <button
                            type="button"
                            className="pdp-remark-image-button"
                            onClick={() =>
                              viewPdf(
                                r.image,
                                getFileDisplayName(r.image, "Remark image")
                              )
                            }
                          >
                            <img
                              src={getUploadUrl(r.image)}
                              alt="Remark attachment"
                              className="pdp-remark-image"
                            />
                          </button>
                        )}
                        <div className="pdp-remark-footer">
                          <div className="pdp-remark-author">
                            <Avatar size="small">
                              {r.createdBy?.name?.charAt(0) || "U"}
                            </Avatar>
                            <span>{r.createdBy?.name || "User"}</span>
                            {r._isPending && (
                              <span className="pdp-remark-saving">
                                Saving...
                              </span>
                            )}
                          </div>
                          <span className="pdp-remark-date">
                            {r.createdAt
                              ? new Date(r.createdAt).toLocaleString()
                              : ""}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <Alert severity="info">No remarks yet.</Alert>
                )}
              </div>
            </div>

            <div className="pdp-modal-footer pdp-task-detail-footer">
              <textarea
                rows={2}
                className="pdp-remark-input"
                placeholder="Add a remark..."
                value={detailTask._newRemark || ""}
                onChange={(e) =>
                  setTasks((prev) =>
                    sortTasksByCreatedAt(
                      prev.map((x) =>
                        x._id === detailTask._id
                          ? { ...x, _newRemark: e.target.value }
                          : x
                      )
                    )
                  )
                }
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    handleAddRemark(detailTask._id, detailTask._newRemark);
                  }
                }}
              />
              <input
                id={`remark-image-${detailTask._id}`}
                type="file"
                hidden
                accept="image/jpeg,image/png,image/jpg,image/webp,image/gif"
                onChange={(e) => {
                  handleRemarkImageSelect(detailTask._id, e.target.files[0]);
                  e.target.value = "";
                }}
              />
              <button
                type="button"
                className="pdp-icon-button pdp-remark-attach-button"
                onClick={() =>
                  document
                    .getElementById(`remark-image-${detailTask._id}`)
                    ?.click()
                }
                aria-label="Attach remark image"
              >
                <Icons.Image />
              </button>
              {detailTask._newRemarkImageName && (
                <div className="pdp-remark-selected-image">
                  <Icons.Image />
                  <span>{detailTask._newRemarkImageName}</span>
                  <button
                    type="button"
                    className="pdp-file-remove"
                    onClick={() => clearRemarkImage(detailTask._id)}
                  >
                    Remove
                  </button>
                </div>
              )}
              <button
                className="pdp-button pdp-button-primary"
                onClick={() =>
                  handleAddRemark(detailTask._id, detailTask._newRemark)
                }
                disabled={
                  remarkSubmittingTaskId === detailTask._id ||
                  (!detailTask._newRemark?.trim() &&
                    !detailTask._newRemarkImage)
                }
              >
                <Icons.Comment />
                {remarkSubmittingTaskId === detailTask._id
                  ? "Adding..."
                  : "Add"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* UPDATE STATUS DIALOG */}
      {openStatusDialog && (
        <div className="pdp-modal">
          <div
            className="pdp-modal-backdrop"
            onClick={() => {
              setOpenStatusDialog(false);
              setSelectedTask(null);
              setStatusRemark("");
            }}
          />
          <div className="pdp-modal-content pdp-modal-sm">
            <div className="pdp-modal-header pdp-modal-header-primary">
              <h3>Move task forward</h3>
            </div>
            <div className="pdp-modal-body">
              <div className="pdp-status-form">
                <p className="pdp-status-task-title">
                  <strong>Task:</strong> {selectedTask?.title}
                </p>
                <div className="pdp-status-current">
                  <span>Now:</span>
                  <span className={`pdv-status pdv-status-${getTaskStatusMeta(selectedTask).tone}`}>
                    {getTaskStatusMeta(selectedTask).label}
                  </span>
                </div>

                <div className="pdp-form-group">
                  <label>Change to</label>
                  <div className="pdv-step-choices" role="radiogroup">
                    {getTaskNextSteps(selectedTask, viewer)
                      .actions.filter((action) => action.status)
                      .map((action) => (
                        <button
                          type="button"
                          role="radio"
                          aria-checked={selectedTask?.nextStatus === action.status}
                          key={action.key}
                          disabled={action.disabled}
                          className={`pdv-step-choice ${selectedTask?.nextStatus === action.status ? "is-selected" : ""}`}
                          onClick={() => setSelectedTask({ ...selectedTask, nextStatus: action.status })}
                        >
                          <strong>
                            {ACTION_ICONS[action.key]} {action.label}
                          </strong>
                          <small>
                            Becomes {getStatusMetaByValue(action.status).label} – {getStatusMetaByValue(action.status).hint}
                          </small>
                        </button>
                      ))}
                  </div>
                  {getTaskNextSteps(selectedTask, viewer).lock && (
                    <span className="pdv-lock pdv-lock-clock">
                      <FiLock /> {getTaskNextSteps(selectedTask, viewer).lock.message}
                    </span>
                  )}
                </div>

                <div className="pdp-form-group">
                  <label>Remark (Optional)</label>
                  <textarea
                    className="pdp-textarea"
                    rows="3"
                    value={statusRemark}
                    onChange={(e) => setStatusRemark(e.target.value)}
                    placeholder="Add any remarks about this status change..."
                  />
                </div>
              </div>
            </div>
            <div className="pdp-modal-footer">
              <button
                className="pdp-button pdp-button-outline"
                onClick={() => {
                  setOpenStatusDialog(false);
                  setSelectedTask(null);
                  setStatusRemark("");
                }}
                disabled={loading.tasks}
              >
                Cancel
              </button>
              <button
                className="pdp-button pdp-button-primary"
                onClick={() =>
                  handleUpdateTaskStatus(
                    selectedTask._id,
                    selectedTask.nextStatus
                  )
                }
                disabled={
                  loading.tasks ||
                  !selectedTask?.nextStatus ||
                  Boolean(getTaskNextSteps(selectedTask, viewer).lock)
                }
              >
                {loading.tasks ? "Saving..." : "Save"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ACTIVITY DRAWER */}
      {openActivityDrawer && (
        <div
          className="pdp-activity-modal"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget)
              setOpenActivityDrawer(false);
          }}
        >
          <div
            className="pdp-activity-modal-content"
            role="dialog"
            aria-modal="true"
            aria-labelledby="pdp-activity-modal-title"
          >
            <div className="pdp-activity-modal-header">
              <h3 id="pdp-activity-modal-title">Activity Logs</h3>
              <button
                className="pdp-activity-modal-close"
                onClick={() => setOpenActivityDrawer(false)}
                aria-label="Close activity logs"
              >
                <Icons.Close />
              </button>
            </div>
            <div className="pdp-activity-modal-body">
              <p className="pdp-activity-task-title">
                {selectedTask?.title}
              </p>
              <div className="pdp-divider" />

              <div className="pdp-activity-list">
                {activityLoading && (
                  <div className="pdp-empty-activity">
                    <CircularProgress />
                    <p>Loading activity logs...</p>
                  </div>
                )}
                {!activityLoading && selectedTask?.activityLogs?.map((log, index) => (
                  <div className="pdp-activity-item" key={index}>
                    <div className="pdp-activity-icon">
                      <Icons.History />
                    </div>
                    <div className="pdp-activity-content">
                      <p className="pdp-activity-description">
                        {log.description}
                      </p>
                      <div className="pdp-activity-meta">
                        <div className="pdp-activity-author">
                          <Icons.Person />
                          <span>{log.user?.name || log.performedBy?.name || (String(log.performedBy?._id || log.performedBy || "") === "000000000000000000000001" ? "System" : log.userName || (log.performedBy ? "Unknown User" : "System"))}</span>
                        </div>
                        <span className="pdp-activity-date">
                          <Icons.AccessTime />
                          {log.performedAt || log.createdAt
                            ? new Date(log.performedAt || log.createdAt).toLocaleString()
                            : ""}
                        </span>
                      </div>
                      {log.remark && (
                        <div className="pdp-activity-remark">
                          <em>Remark: {log.remark}</em>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
                {!activityLoading && (!selectedTask?.activityLogs ||
                  selectedTask.activityLogs.length === 0) && (
                  <div className="pdp-empty-activity">
                    <Icons.History />
                    <p>No activity logs found.</p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* CREATE / EDIT TASK DIALOG */}
      {openTaskDialog && (
        <div className="pdp-modal">
          <div
            className="pdp-modal-backdrop"
            onClick={handleCloseTaskDialog}
          />
          <div className="pdp-modal-content pdp-modal-md pdp-create-task-modal">
            <div className="pdp-modal-header pdp-modal-header-primary">
              <div className="pdp-create-task-heading">
                <span className="pdp-create-task-heading-icon">
                  +
                </span>
                <div>
                  <h3>
                    {editingTask ? "Edit Pending Task" : "Create New Task"}
                  </h3>
                  <p>
                    {editingTask
                      ? "Update task details and assignees"
                      : "Add task details and assign to project members"}
                  </p>
                </div>
              </div>
              <button
                className="pdp-modal-close"
                onClick={handleCloseTaskDialog}
                aria-label="Close task dialog"
              >
                <Icons.Close />
              </button>
            </div>
            <div className="pdp-modal-body">
              <div className="pdp-task-form">
                <div className="pdp-form-group">
                  <label>Task Title *</label>
                  <input
                    type="text"
                    className={`pdp-input ${
                      taskErrors.title ? "pdp-input-error" : ""
                    }`}
                    value={newTask.title}
                    placeholder="Enter task title..."
                    onChange={(e) =>
                      setNewTask({ ...newTask, title: e.target.value })
                    }
                    required
                  />
                  {taskErrors.title && (
                    <span className="pdp-error-text">
                      {taskErrors.title}
                    </span>
                  )}
                </div>

                <div className="pdp-form-group">
                  <label>Description</label>
                  <textarea
                    className="pdp-textarea"
                    rows="3"
                    value={newTask.description}
                    placeholder="Enter task description..."
                    onChange={(e) =>
                      setNewTask({ ...newTask, description: e.target.value })
                    }
                  />
                </div>

                <div className="pdp-form-group">
                  <label>Assign to (one person)</label>
                  <div
                    className={`pdp-user-tabs ${
                      taskErrors.assignedTo
                        ? "pdp-user-tabs-error"
                        : ""
                    }`}
                  >
                    {projectUsers.map((u) => {
                      const userId = getUserId(u);
                      const isSelected = (newTask.assignedUsers || [])[0] === userId;
                      return (
                        <label
                          className={`pdp-user-tab ${
                            isSelected ? "pdp-user-tab-selected" : ""
                          }`}
                          key={userId}
                        >
                          <input
                            type="radio"
                            name="pdp-task-owner"
                            checked={isSelected}
                            onChange={() => toggleTaskAssignedUser(userId)}
                            onClick={() => {
                              if (isSelected) toggleTaskAssignedUser(userId);
                            }}
                          />
                          <span className="pdp-user-avatar">
                            {String(u.name || "U")
                              .trim()
                              .charAt(0)
                              .toUpperCase()}
                          </span>
                          <span className="pdp-user-tab-copy">
                            <strong>{u.name || "Unnamed User"}</strong>
                            <small>{u.email || "No email"}</small>
                          </span>
                        </label>
                      );
                    })}
                    {!projectUsers.length && (
                      <div className="pdp-user-tabs-empty">
                        No project users available.
                      </div>
                    )}
                  </div>
                  {taskErrors.assignedTo && (
                    <span className="pdp-error-text">
                      {taskErrors.assignedTo}
                    </span>
                  )}
                </div>

                <div className="pdp-form-group">
                  <label>Due Date & Time</label>
                  <input
                    type="datetime-local"
                    min={getMinDateTimeLocal()}
                    className={`pdp-input ${
                      taskErrors.dueDate ? "pdp-input-error" : ""
                    }`}
                    value={newTask.dueDate}
                    onChange={(e) => {
                      setNewTask({ ...newTask, dueDate: e.target.value });
                      if (taskErrors.dueDate) {
                        setTaskErrors((prev) => ({ ...prev, dueDate: "" }));
                      }
                    }}
                  />
                  {taskErrors.dueDate && (
                    <span className="pdp-error-text">
                      {taskErrors.dueDate}
                    </span>
                  )}
                </div>

                <div className="pdp-form-row">
                  <div className="pdp-form-group">
                    <label>Priority</label>
                    <select
                      className="pdp-select"
                      value={newTask.priority}
                      onChange={(e) =>
                        setNewTask({ ...newTask, priority: e.target.value })
                      }
                    >
                      <option value="Low">Low</option>
                      <option value="Medium">Medium</option>
                      <option value="High">High</option>
                    </select>
                  </div>

                  <div className="pdp-form-group">
                    <label>Start as</label>
                    <select
                      className="pdp-select"
                      value={hasOverdueStatus(editingTask) ? "overdue" : newTask.status}
                      disabled={hasOverdueStatus(editingTask)}
                      title={hasOverdueStatus(editingTask) ? OVERDUE_STATUS_MESSAGE : undefined}
                      onChange={(e) =>
                        setNewTask({ ...newTask, status: e.target.value })
                      }
                    >
                      {hasOverdueStatus(editingTask) && <option value="overdue">Overdue</option>}
                      {TASK_STATUS_OPTIONS.map((status) => (
                        <option
                          key={status.value}
                          value={status.value}
                          disabled={
                            status.value === "in progress" &&
                            !(newTask.assignedUsers || []).length
                          }
                        >
                          {status.label}
                        </option>
                      ))}
                    </select>
                    {taskErrors.assignedTo &&
                      normalizeTaskStatus(newTask.status) === "in progress" && (
                        <span className="pdp-error-text">
                          {taskErrors.assignedTo}
                        </span>
                      )}
                  </div>
                </div>

                <div className="pdp-form-group">
                  <div className="pdp-checkpoint-header">
                    <label>Checkpoints (Optional)</label>
                    <button
                      type="button"
                      className="pdp-checkpoint-add"
                      onClick={addTaskCheckpoint}
                    >
                      + Add
                    </button>
                  </div>
                  {(newTask.checkpoints || []).length > 0 && (
                    <div className="pdp-checkpoint-input-list">
                      {newTask.checkpoints.map((checkpoint, index) => (
                        <div
                          className="pdp-checkpoint-input-row"
                          key={`project-checkpoint-${index}`}
                        >
                          <input
                            type="text"
                            className="pdp-input"
                            value={checkpoint.title}
                            placeholder={`Checkpoint ${index + 1}`}
                            onChange={(event) =>
                              updateTaskCheckpointTitle(
                                index,
                                event.target.value
                              )
                            }
                          />
                          <button
                            type="button"
                            className="pdp-checkpoint-remove"
                            onClick={() => removeTaskCheckpoint(index)}
                          >
                            Remove
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {!editingTask ? (
                  <div className="pdp-form-group">
                    <div
                      className={`pdp-file-dropzone ${
                        isTaskFileDragging
                          ? "pdp-file-dropzone-active"
                          : ""
                      }`}
                      role="button"
                      tabIndex={0}
                      onClick={() =>
                        document.getElementById("task-file-input").click()
                      }
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          document.getElementById("task-file-input").click();
                        }
                      }}
                      onDragEnter={(e) => {
                        e.preventDefault();
                        setIsTaskFileDragging(true);
                      }}
                      onDragOver={(e) => {
                        e.preventDefault();
                        setIsTaskFileDragging(true);
                      }}
                      onDragLeave={(e) => {
                        e.preventDefault();
                        if (e.currentTarget === e.target)
                          setIsTaskFileDragging(false);
                      }}
                      onDrop={handleTaskFileDrop}
                    >
                      <Icons.CloudUpload />
                      <div className="pdp-file-dropzone-text">
                        <strong>Upload Task File</strong>
                        <span>
                          Drag & drop PDF or image here, or click to browse
                        </span>
                      </div>
                    </div>
                    <input
                      id="task-file-input"
                      type="file"
                      hidden
                      accept=".pdf,image/jpeg,image/png,image/webp,image/gif"
                      onChange={handleFileChange}
                    />
                    {fileName && (
                      <>
                        {taskImagePreviewUrl && (
                          <div className="pdp-upload-preview">
                            <img
                              src={taskImagePreviewUrl}
                              alt={`Preview of ${fileName}`}
                            />
                            <div className="pdp-upload-preview-overlay">  
                              <span title={fileName}>{fileName}</span>
                              <button
                                type="button"
                                className="pdp-upload-preview-delete"
                                onClick={() => {
                                  setFile(null);
                                  setFileName("");
                                }}
                                aria-label={`Remove ${fileName}`}
                              >
                                Remove
                              </button>
                            </div>
                          </div>
                        )}
                        {!taskImagePreviewUrl && (
                          <div className="pdp-file-info">
                            <Icons.PictureAsPdf />
                            <span>Selected: {fileName}</span>
                            <button
                              type="button"
                              className="pdp-file-remove"
                              onClick={() => {
                                setFile(null);
                                setFileName("");
                              }}
                              aria-label="Remove selected file"
                            >
                              Remove
                            </button>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                ) : editingTask.pdfFile?.filename ? (
                  <div className="pdp-existing-attachment">
                    {isImagePath(editingTask.pdfFile) && (
                      <img
                        src={getUploadUrl(editingTask.pdfFile.path)}
                        alt={editingTask.pdfFile.filename}
                        onError={(event) => {
                          const fallbackUrl = getLiveUploadUrl(
                            editingTask.pdfFile.path
                          );
                          if (
                            fallbackUrl &&
                            event.currentTarget.src !== fallbackUrl
                          ) {
                            event.currentTarget.src = fallbackUrl;
                          }
                        }}
                      />
                    )}
                    <div className="pdp-file-info">
                      {isImagePath(editingTask.pdfFile) ? (
                        <Icons.Image />
                      ) : (
                        <Icons.PictureAsPdf />
                      )}
                      <span>
                        Current file: {editingTask.pdfFile.filename}
                      </span>
                    </div>
                  </div>
                ) : null}

                <TaskReminderControl
                  settings={newTask.reminderSettings}
                  dueDateTime={newTask.dueDate}
                  onChange={(nextSettings) => setNewTask({ ...newTask, reminderSettings: nextSettings })}
                  taskTitle={newTask.title || 'Task'}
                />
              </div>
            </div>
            <div className="pdp-modal-footer">
              <button
                className="pdp-button pdp-button-outline"
                onClick={handleCloseTaskDialog}
                disabled={loading.tasks}
              >
                Cancel
              </button>
              <button
                className="pdp-button pdp-button-primary"
                onClick={editingTask ? handleUpdateTask : handleAddTask}
                disabled={loading.tasks}
              >
                {loading.tasks
                  ? editingTask
                    ? "Updating..."
                    : "Adding..."
                  : editingTask
                  ? "Update Task"
                  : "Create Task"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SMALL ACTION DIALOG: ask for time / extend / delegate / mark done / end date / close */}
      {actionDialog && (
        <div className="pdp-modal">
          <div className="pdp-modal-backdrop" onClick={() => !actionSaving && setActionDialog(null)} />
          <div className="pdp-modal-content pdp-modal-sm pdv-action-dialog" role="dialog" aria-modal="true">
            <div className="pdp-modal-header pdp-modal-header-primary">
              <h3>
                {{
                  "ask-time": "Ask for more time",
                  extend: "Extend due date",
                  delegate: "Delegate task",
                  "manager-done": "Mark late task done",
                  "set-end-date": "Set a new end date",
                  "close-project": "Close project",
                }[actionDialog.type]}
              </h3>
              <button
                type="button"
                className="pdp-modal-close"
                onClick={() => setActionDialog(null)}
                disabled={actionSaving}
                aria-label="Close"
              >
                <Icons.Close />
              </button>
            </div>
            <div className="pdp-modal-body">
              {actionDialog.task && (
                <p className="pdv-dialog-task">
                  <strong>{actionDialog.task.title}</strong>
                  <br />
                  {renderDueText(actionDialog.task)}
                </p>
              )}

              {actionDialog.type === "ask-time" && (
                <>
                  <div className="pdp-form-group">
                    <label>How many more days?</label>
                    <div className="pdv-day-choices">
                      {[1, 2, 3, 5, 7, 14].map((days) => (
                        <button
                          type="button"
                          key={days}
                          className={`pdv-day-choice ${Number(actionDialog.days) === days ? "is-selected" : ""}`}
                          onClick={() => setActionDialog((prev) => ({ ...prev, days }))}
                        >
                          +{days}
                        </button>
                      ))}
                    </div>
                    <small className="pdv-muted">
                      New due date if approved: {formatShortDate(new Date(Date.now() + (Number(actionDialog.days) || 1) * DAY_MS), { withYear: true })}
                    </small>
                  </div>
                  <div className="pdp-form-group">
                    <label>Why do you need it? (optional)</label>
                    <textarea
                      className="pdp-textarea"
                      rows="3"
                      value={actionDialog.reason}
                      onChange={(e) => setActionDialog((prev) => ({ ...prev, reason: e.target.value }))}
                      placeholder="For example: waiting for the API keys from the client"
                    />
                  </div>
                </>
              )}

              {actionDialog.type === "extend" && (
                <div className="pdp-form-group">
                  <label>New due date and time</label>
                  <input
                    type="datetime-local"
                    className="pdp-input"
                    min={getMinDateTimeLocal()}
                    value={actionDialog.dueDate}
                    onChange={(e) => setActionDialog((prev) => ({ ...prev, dueDate: e.target.value }))}
                  />
                  <small className="pdv-muted">The task goes back to Pending with this date.</small>
                </div>
              )}

              {actionDialog.type === "delegate" && (
                <div className="pdp-form-group">
                  <label>Who should do it?</label>
                  <div className="pdv-person-list" role="radiogroup">
                    {projectUsers.map((user) => {
                      const userId = getUserId(user);
                      const row = workloadRows.find((item) => item.id === userId);
                      return (
                        <label key={userId} className={`pdv-person ${actionDialog.userId === userId ? "is-selected" : ""}`}>
                          <input
                            type="radio"
                            name="pdv-delegate"
                            checked={actionDialog.userId === userId}
                            onChange={() => setActionDialog((prev) => ({ ...prev, userId }))}
                          />
                          <span className="pdv-avatar pdv-avatar-sm" style={{ background: getAvatarColor(user.name) }}>
                            {getInitials(user.name)}
                          </span>
                          <span className="pdv-person-name">{user.name || user.email}</span>
                          <span className="pdv-muted">{row ? `${row.open} remaining` : ""}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              {actionDialog.type === "manager-done" && (
                <div className="pdp-form-group">
                  <label>Note (optional)</label>
                  <textarea
                    className="pdp-textarea"
                    rows="3"
                    value={actionDialog.remark}
                    onChange={(e) => setActionDialog((prev) => ({ ...prev, remark: e.target.value }))}
                    placeholder="What was finished?"
                  />
                </div>
              )}

              {actionDialog.type === "set-end-date" && (
                <div className="pdp-form-group">
                  <label>New end date</label>
                  <input
                    type="date"
                    className="pdp-input"
                    value={actionDialog.endDate}
                    min={toDateInputValue(projectDetails.startDate) || undefined}
                    onChange={(e) => setActionDialog((prev) => ({ ...prev, endDate: e.target.value }))}
                  />
                  <small className="pdv-muted">
                    {openTaskCount} task{openTaskCount === 1 ? " is" : "s are"} still open.
                  </small>
                </div>
              )}

              {actionDialog.type === "close-project" && (
                <p>
                  {openTaskCount > 0
                    ? `${openTaskCount} task${openTaskCount === 1 ? " is" : "s are"} still open. Finish or cancel them before closing.`
                    : "Every task is done. The project will show as Finished."}
                </p>
              )}
            </div>
            <div className="pdp-modal-footer">
              <button
                type="button"
                className="pdp-button pdp-button-outline"
                onClick={() => setActionDialog(null)}
                disabled={actionSaving}
              >
                Cancel
              </button>
              <button
                type="button"
                className="pdp-button pdp-button-primary"
                onClick={submitActionDialog}
                disabled={actionSaving || (actionDialog.type === "close-project" && openTaskCount > 0)}
              >
                {actionSaving
                  ? "Saving..."
                  : {
                      "ask-time": "Send to manager",
                      extend: "Save new date",
                      delegate: "Hand over",
                      "manager-done": "Mark done",
                      "set-end-date": "Save end date",
                      "close-project": "Close project",
                    }[actionDialog.type]}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Project Bulk Import Modal */}
      {extensionModal && (
        <ExtensionRequestModal
          open={Boolean(extensionModal)}
          onClose={() => setExtensionModal(null)}
          entityType={extensionModal.entityType}
          taskId={extensionModal.taskId || null}
          projectId={extensionModal.projectId}
          title={extensionModal.title}
          subtitle={extensionModal.entityType === "project_task" ? `Project: ${projectDetails?.projectName || ""}` : ""}
          currentDueDate={extensionModal.currentDueDate}
          onSubmitted={(created) => {
            if (created) {
              const key =
                extensionModal.entityType === "project"
                  ? `project:${projectId}`
                  : `project_task:${projectId}:${extensionModal.taskId}`;
              setMyExtensionByTarget((prev) => ({ ...prev, [key]: created }));
            }
            loadMyExtensions();
            loadProjectDetails(projectId);
            showSnackbar("Extension request sent for approval.", "success");
          }}
        />
      )}

      <ProjectBulkImportModal
        isOpen={isBulkImportOpen}
        onClose={() => setIsBulkImportOpen(false)}
        onSuccess={(data) => {
          showSnackbar(data.message || "Tasks imported successfully!", "success");
          loadProjectDetails(projectId);
        }}
        allowedModes={EXISTING_PROJECT_IMPORT_MODE}
        currentProjectId={projectId}
        currentProjectName={projectDetails?.projectName || ""}
        projectsList={NO_IMPORT_PROJECTS}
        branchId={projectDetails?.branch?._id || projectDetails?.branch?.id || projectDetails?.branch}
      />
    </div>
  );
};

export default ProjectDetailsPage;
