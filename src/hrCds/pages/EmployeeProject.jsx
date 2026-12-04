import { accountStorage } from '../../utils/authSession';
import React, { useState, useEffect, useMemo, useRef } from "react";
import { useNavigate } from "react-router-dom";
import {
  FiFolder,
  FiCalendar,
  FiArrowRight,
  FiUsers,
  FiCheckSquare,
  FiFileText,
  FiSearch,
  FiX,
  FiInbox,
  FiGrid,
  FiCheckCircle,
  FiAlertTriangle,
  FiRefreshCw,
  FiTrendingUp,
  FiUploadCloud,
  FiPlus,
  FiPaperclip,
  FiTrash2,
  FiEye,
  FiImage,
  FiChevronDown,
  FiClock
} from "react-icons/fi";
import axios from "../../utils/axiosConfig";
import "../Css/EmployeeProject.css";
import "../Css/EmployeeProjectV2.css";
import {
  getProjectHealth,
  getDaysSince,
  formatShortDate,
  formatTaskDue,
  getInitials,
  getAvatarColor,
} from "../../utils/projectTaskStatus";

const DAY_MS = 24 * 60 * 60 * 1000;
const usefulDescription = (project) => {
  const text = String(project.description || '').trim();
  return text && text.toLowerCase() !== String(project.projectName || '').trim().toLowerCase() && !/^(crm|project|n\/?a)$/i.test(text) ? text : '';
};

const HEALTH_FILTERS = [
  { key: "all", label: "All" },
  { key: "overdue", label: "Overdue" },
  { key: "at-risk", label: "At risk" },
  { key: "on-track", label: "On track" },
  { key: "finished", label: "Finished" },
];

// Done / open / late numbers for one project. The server sends them; older responses fall back to counts.
const withProjectNumbers = (project, now = new Date()) => {
  const total = getProjectTaskTotalStatic(project);
  const done =
    typeof project?.completedTaskCount === "number"
      ? project.completedTaskCount
      : Array.isArray(project?.tasks)
      ? project.tasks.filter((t) => String(t?.status || "").trim().toLowerCase() === "completed").length
      : 0;
  const open = typeof project?.openTaskCount === "number" ? project.openTaskCount : Math.max(0, total - done);
  const late = typeof project?.overdueTaskCount === "number" ? project.overdueTaskCount : 0;
  return {
    ...project,
    _total: total,
    _done: done,
    _open: open,
    _late: late,
    _pct: total ? Math.round((done / total) * 100) : 0,
    _health: getProjectHealth(
      { status: project?.status, endDate: project?.endDate, totalTasks: total, openTasks: open, lateTasks: late },
      now
    ),
  };
};

function getProjectTaskTotalStatic(project) {
  if (typeof project?.taskCount === "number") return project.taskCount;
  if (typeof project?.totalTasks === "number") return project.totalTasks;
  if (Array.isArray(project?.tasks)) return project.tasks.length;
  return 0;
}
import ProjectBulkImportModal from "../components/ProjectBulkImportModal";

const getMinDateTimeLocal = () => {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  const hours = String(now.getHours()).padStart(2, "0");
  const minutes = String(now.getMinutes()).padStart(2, "0");
  return `${year}-${month}-${day}T${hours}:${minutes}`;
};

const parseStoredJson = (key) => {
  try {
    const value = accountStorage.getItem(key);
    return value ? JSON.parse(value) : null;
  } catch {
    return null;
  }
};

const getCompanyContext = () => {
  const user = parseStoredJson("user") || {};
  const companyDetails = parseStoredJson("companyDetails") || {};
  const storedCompany = parseStoredJson("company") || {};
  const userCompany =
    typeof user.company === "object" && user.company ? user.company : {};
  const rawCompany = accountStorage.getItem("company") || "";

  const companyCode = String(
    accountStorage.getItem("companyCode") ||
      user.companyCode ||
      userCompany.companyCode ||
      userCompany.code ||
      companyDetails.companyCode ||
      companyDetails.code ||
      storedCompany.companyCode ||
      storedCompany.code ||
      (!rawCompany.trim().startsWith("{") ? rawCompany : "") ||
      ""
  ).trim();

  const companyIdentifier = String(
    user.companyId ||
      userCompany._id ||
      userCompany.id ||
      companyDetails._id ||
      companyDetails.id ||
      storedCompany._id ||
      storedCompany.id ||
      accountStorage.getItem("companyIdentifier") ||
      ""
  ).trim();

  return { companyCode, companyIdentifier };
};

const getProjectsFromResponse = (data) => {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.items)) return data.items;
  if (Array.isArray(data?.projects)) return data.projects;
  if (Array.isArray(data?.data)) return data.data;
  if (Array.isArray(data?.data?.items)) return data.data.items;
  if (Array.isArray(data?.data?.projects)) return data.data.projects;
  return [];
};

const getProjectCompanyCode = (project) =>
  String(
    project?.companyCode ||
      project?.company?.companyCode ||
      project?.company?.code ||
      project?.companyId?.companyCode ||
      project?.companyDetails?.companyCode ||
      ""
  ).trim();

const Icons = {
  Folder: () => <FiFolder className="EmployeeProject-icon" />,
  CalendarToday: () => <FiCalendar className="EmployeeProject-icon" />,
  ArrowForward: () => <FiArrowRight className="EmployeeProject-icon" />,
  Group: () => <FiUsers className="EmployeeProject-icon" />,
  Task: () => <FiCheckSquare className="EmployeeProject-icon" />,
  PictureAsPdf: () => <FiFileText className="EmployeeProject-icon" />,
  Search: () => <FiSearch className="EmployeeProject-icon" />,
  Close: () => <FiX className="EmployeeProject-icon" />,
  NoProjects: () => <FiInbox className="EmployeeProject-icon" />,
  Dashboard: () => <FiGrid className="EmployeeProject-icon" />,
  CheckCircle: () => <FiCheckCircle className="EmployeeProject-icon" />,
  PriorityHigh: () => <FiAlertTriangle className="EmployeeProject-icon" />,
  Update: () => <FiRefreshCw className="EmployeeProject-icon" />,
  TrendingUp: () => <FiTrendingUp className="EmployeeProject-icon" />,
  UploadCloud: () => <FiUploadCloud className="EmployeeProject-icon" />,
  Add: () => <FiPlus className="EmployeeProject-icon" />,
  AttachFile: () => <FiPaperclip className="EmployeeProject-icon" />,
};

const EmployeeProject = () => {
  const navigate = useNavigate();
  const [projects, setProjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [projectSearchTerm, setProjectSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [projectView, setProjectView] = useState("cards");
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [snackbar, setSnackbar] = useState({
    open: false,
    message: "",
    severity: "success",
  });

  // Bulk import & single task create states
  const [isBulkImportOpen, setIsBulkImportOpen] = useState(false);
  const [selectedProjectForTask, setSelectedProjectForTask] = useState(null);
  const [isCreateTaskOpen, setIsCreateTaskOpen] = useState(false);
  const [targetProjectId, setTargetProjectId] = useState("");
  const [taskForm, setTaskForm] = useState({
    title: "",
    description: "",
    assignedUsers: [],
    dueDate: "",
    priority: "Medium",
  });
  const [taskFile, setTaskFile] = useState(null);
  const [isDraggingTaskFile, setIsDraggingTaskFile] = useState(false);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const taskFileInputRef = useRef(null);

  const taskFilePreviewUrl = useMemo(() => {
    if (!taskFile) return null;
    try {
      return URL.createObjectURL(taskFile);
    } catch {
      return null;
    }
  }, [taskFile]);

  useEffect(() => {
    return () => {
      if (taskFilePreviewUrl) {
        URL.revokeObjectURL(taskFilePreviewUrl);
      }
    };
  }, [taskFilePreviewUrl]);
  const [taskErrors, setTaskErrors] = useState({});
  const [isSubmittingTask, setIsSubmittingTask] = useState(false);
  const [companyUsers, setCompanyUsers] = useState([]);

  useEffect(() => {
    loadProjects();
  }, []);

  const fetchCompanyUsers = async () => {
    try {
      const { companyCode, companyIdentifier } = getCompanyContext();
      if (!companyCode) return;
      const res = await axios.get("/users/company-users", {
        params: { companyCode, companyIdentifier: companyIdentifier || undefined },
        timeout: 10000,
      });
      if (res.data?.success && res.data.message?.users) setCompanyUsers(res.data.message.users);
      else if (Array.isArray(res.data)) setCompanyUsers(res.data);
      else if (res.data?.data) setCompanyUsers(res.data.data);
      else if (res.data?.users) setCompanyUsers(res.data.users);
    } catch (err) {
      console.error("Error fetching company users:", err);
    }
  };

  const handleOpenCreateTask = (project = null) => {
    const defaultProjId = project?._id || project?.id || (projects[0]?._id || projects[0]?.id || "");
    setTargetProjectId(defaultProjId);
    setTaskForm({
      title: "",
      description: "",
      assignedUsers: [],
      dueDate: "",
      priority: "Medium",
    });
    setTaskFile(null);
    setIsPreviewOpen(false);
    if (taskFileInputRef.current) taskFileInputRef.current.value = "";
    setTaskErrors({});
    setIsCreateTaskOpen(true);
    if (companyUsers.length === 0) {
      fetchCompanyUsers();
    }
  };

  const handleOpenBulkImport = (project = null) => {
    setSelectedProjectForTask(project);
    setIsBulkImportOpen(true);
  };

  const assignableUsers = useMemo(() => {
    const selectedProj = projects.find((p) => (p._id || p.id) === targetProjectId);
    if (selectedProj?.users && Array.isArray(selectedProj.users) && selectedProj.users.length > 0) {
      if (typeof selectedProj.users[0] === "object" && selectedProj.users[0]?.name) {
        return selectedProj.users;
      }
      const userIds = new Set(selectedProj.users.map((u) => (typeof u === "object" ? u._id || u.id : u)));
      const matched = companyUsers.filter((u) => userIds.has(u._id || u.id));
      if (matched.length > 0) return matched;
    }
    return companyUsers;
  }, [projects, targetProjectId, companyUsers]);

  const handleCreateTaskSubmit = async (e) => {
    if (e) e.preventDefault();
    const newErrors = {};
    if (!targetProjectId) newErrors.project = "Please select a target project";
    if (!taskForm.title.trim()) newErrors.title = "Task title is required";
    if (taskForm.dueDate) {
      const selectedTime = new Date(taskForm.dueDate).getTime();
      if (Number.isNaN(selectedTime)) {
        newErrors.dueDate = "Please select a valid date/time";
      } else if (selectedTime < Date.now() - 60000) {
        newErrors.dueDate = "Due date cannot be in the past";
      }
    }

    if (Object.keys(newErrors).length > 0) {
      setTaskErrors(newErrors);
      if (newErrors.dueDate) {
        setSnackbar({ open: true, message: newErrors.dueDate, severity: "error" });
      }
      return;
    }

    try {
      setIsSubmittingTask(true);
      const formData = new FormData();
      formData.append("title", taskForm.title.trim());
      formData.append("description", taskForm.description.trim());
      formData.append("priority", taskForm.priority);
      if (taskForm.dueDate) {
        formData.append("dueDate", new Date(taskForm.dueDate).toISOString());
      }
      if (taskForm.assignedUsers.length > 0) {
        formData.append("assignedUsers", JSON.stringify(taskForm.assignedUsers));
        formData.append("assignedTo", taskForm.assignedUsers[0]);
      }
      if (taskFile) {
        const safeTaskTitle = (taskForm.title || "Task").replace(/[\\/:*?"<>|]+/g, "").replace(/\s+/g, "_");
        const ext = taskFile.name ? taskFile.name.substring(taskFile.name.lastIndexOf(".")) : ".pdf";
        formData.append("pdfFile", taskFile, `${safeTaskTitle}_Document${ext.toLowerCase()}`);
      }

      const res = await axios.post(`/projects/${targetProjectId}/tasks`, formData, {
        headers: { "Content-Type": "multipart/form-data" },
      });

      if (res.status === 200 || res.status === 201) {
        setSnackbar({
          open: true,
          message: "Task created successfully!",
          severity: "success",
        });
        setIsCreateTaskOpen(false);
        setTaskForm({ title: "", description: "", assignedUsers: [], dueDate: "", priority: "Medium" });
        setTaskFile(null);
        setTaskErrors({});
        await loadProjects();
      } else {
        setSnackbar({
          open: true,
          message: res.data?.message || "Failed to create task",
          severity: "error",
        });
      }
    } catch (err) {
      console.error("Error creating task:", err);
      setSnackbar({
        open: true,
        message: err.response?.data?.message || "Failed to create task",
        severity: "error",
      });
    } finally {
      setIsSubmittingTask(false);
    }
  };

  const loadProjects = async () => {
    setLoading(true);
    try {
      const { companyCode, companyIdentifier } = getCompanyContext();

      const res = await axios.get("/projects", {
        params: {
          companyCode,
          companyIdentifier: companyIdentifier || undefined,
          summary: 1,
          limit: 100,
        },
      });
      const loadedProjects = getProjectsFromResponse(res.data);
      const normalizedCompanyCode = (companyCode || "").trim().toLowerCase();
      const companyProjects = loadedProjects.filter((project) => {
        if (!normalizedCompanyCode) return true;
        const projectCompanyCode = getProjectCompanyCode(project).toLowerCase();
        if (!projectCompanyCode) return true;
        return (
          projectCompanyCode === normalizedCompanyCode ||
          projectCompanyCode.startsWith(normalizedCompanyCode) ||
          normalizedCompanyCode.startsWith(projectCompanyCode)
        );
      });

      setProjects(companyProjects);
    } catch (error) {
      console.error("Error loading projects:", error);
      setSnackbar({
        open: true,
        message: "Error loading projects",
        severity: "error",
      });
    } finally {
      setLoading(false);
    }
  };

  const enrichedProjects = useMemo(() => {
    const now = new Date();
    return projects.map((project) => withProjectNumbers(project, now));
  }, [projects]);

  const projectStats = useMemo(() => {
    const year = new Date().getFullYear();
    const active = enrichedProjects.filter((p) => !["finished", "cancelled"].includes(p._health.key));
    const pastEnd = enrichedProjects.filter((p) => p._health.key === "overdue");
    const mostLate = [...enrichedProjects].sort((a, b) => b._late - a._late)[0];
    return {
      active: active.length,
      finishedThisYear: enrichedProjects.filter(
        (p) => p._health.key === "finished" && new Date(p.updatedAt || p.endDate || 0).getFullYear() === year
      ).length,
      tasksLeft: enrichedProjects.reduce((sum, p) => sum + p._open, 0),
      lateTasks: enrichedProjects.reduce((sum, p) => sum + p._late, 0),
      mostLate: mostLate && mostLate._late > 0 ? mostLate : null,
      pastEnd: pastEnd.length,
      pastEndOpen: pastEnd.reduce((sum, p) => sum + p._open, 0),
    };
  }, [enrichedProjects]);

  const healthCounts = useMemo(() => {
    const counts = { all: enrichedProjects.length };
    enrichedProjects.forEach((p) => {
      counts[p._health.key] = (counts[p._health.key] || 0) + 1;
    });
    return counts;
  }, [enrichedProjects]);

  const filteredProjects = useMemo(() => {
    let result = enrichedProjects;
    if (statusFilter !== "all") result = result.filter((p) => p._health.key === statusFilter);

    const q = projectSearchTerm.trim().toLowerCase();
    if (q) {
      result = result.filter((project) =>
        [project.projectName, project.title, project.name, project.description, project._health.label, project.priority]
          .filter(Boolean)
          .join(" ")
          .toLowerCase()
          .includes(q)
      );
    }

    return result;
  }, [enrichedProjects, statusFilter, projectSearchTerm]);

  const timelineRange = useMemo(() => {
    const now = Date.now();
    const times = [now];
    filteredProjects.forEach((p) => {
      [p.startDate, p.endDate].forEach((value) => {
        const time = value ? new Date(value).getTime() : NaN;
        if (!Number.isNaN(time)) times.push(time);
      });
    });
    const start = Math.min(...times) - 3 * DAY_MS;
    const end = Math.max(...times) + 3 * DAY_MS;
    return { start, end, todayPct: ((now - start) / Math.max(1, end - start)) * 100 };
  }, [filteredProjects]);

  const getTimelineBar = (p) => {
    const startTime = p.startDate ? new Date(p.startDate).getTime() : NaN;
    const endTime = p.endDate ? new Date(p.endDate).getTime() : NaN;
    if (Number.isNaN(startTime) && Number.isNaN(endTime)) return null;
    const from = Number.isNaN(startTime) ? endTime - 7 * DAY_MS : startTime;
    const to = Number.isNaN(endTime) ? Date.now() : endTime;
    const span = Math.max(1, timelineRange.end - timelineRange.start);
    const left = ((from - timelineRange.start) / span) * 100;
    return { left, width: Math.max(1.5, ((to - from) / span) * 100) };
  };

  const renderProgress = (p) => {
    if (!p._total) return <span className="epv-muted">No tasks yet</span>;
    const openNotLate = Math.max(0, p._open - p._late);
    return (
      <span className="epv-progress">
        <span className="epv-progress-head">
          <strong>{p._pct}% completed</strong>
          <span>
            {p._open} left
            {p._late > 0 && <b className="epv-red"> · {p._late} overdue</b>}
          </span>
        </span>
        <span className="epv-bar" aria-label={`${p._pct}% completed, ${p._open} remaining, including ${p._late} overdue`}>
          <i className="epv-bar-done" style={{ width: `${(p._done / p._total) * 100}%` }} />
          <i className="epv-bar-open" style={{ width: `${(openNotLate / p._total) * 100}%` }} />
          <i className="epv-bar-late" style={{ width: `${(p._late / p._total) * 100}%` }} />
        </span>
      </span>
    );
  };

  const renderDeadline = (p) => {
    if (!p.endDate) return <span className="epv-muted">No end date</span>;
    if (p._health.key === "overdue") {
      const days = getDaysSince(p.endDate);
      return (
        <span className="epv-deadline epv-red">
          Ended {formatShortDate(p.endDate)} · {days} day{days === 1 ? "" : "s"} ago
        </span>
      );
    }
    if (p._health.key === "finished") {
      return <span className="epv-deadline epv-muted">Ended {formatShortDate(p.endDate, { withYear: true })}</span>;
    }
    const daysLeft = Math.max(0, Math.ceil((new Date(p.endDate).getTime() - Date.now()) / DAY_MS));
    return (
      <span className={`epv-deadline ${p._health.key === "at-risk" ? "epv-amber" : ""}`}>
        Due {formatShortDate(p.endDate)} · {daysLeft === 0 ? "today" : `in ${daysLeft} day${daysLeft === 1 ? "" : "s"}`}
      </span>
    );
  };

  const renderTeam = (p) => {
    const people = (Array.isArray(p.users) ? p.users : []).filter((user) => user && typeof user === "object" && user.name);
    if (!people.length) {
      const count = p.userCount ?? (Array.isArray(p.users) ? p.users.length : 0);
      return <span className="epv-muted">{count} {count === 1 ? "person" : "people"}</span>;
    }
    const shown = people.slice(0, 4);
    return (
      <span className="epv-team" title={people.map((user) => user.name).join(", ")}>
        {shown.map((user) => (
          <span key={user._id || user.id || user.name} className="epv-face" style={{ background: getAvatarColor(user.name) }}>
            {getInitials(user.name)}
          </span>
        ))}
        {people.length > shown.length && <span className="epv-face epv-face-more">+{people.length - shown.length}</span>}
      </span>
    );
  };

  // Navigate to separate Project Details / Tasks page
  const handleProjectClick = (project) => {
    navigate(`/ciisUser/project/${project._id}`, { state: { project } });
  };

  const Chip = ({ label, color, icon, variant = "default" }) => (
    <span
      className={`EmployeeProject-chip EmployeeProject-chip-${variant}`}
      style={{
        backgroundColor:
          variant === "outlined" ? "transparent" : `${color}15`,
        color: color,
        borderColor: `${color}30`,
      }}
    >
      {icon && <span className="EmployeeProject-chip-icon">{icon}</span>}
      {label}
    </span>
  );

  const StatCard = ({
    icon,
    value,
    label,
    color,
    subtext,
    active,
    onClick,
  }) => (
    <button
      type="button"
      className={`EmployeeProject-stat-card EmployeeProject-stat-card-clickable ${
        active ? "EmployeeProject-stat-card-active" : ""
      }`}
      style={{ borderLeftColor: color }}
      onClick={onClick}
    >
      <div className="EmployeeProject-stat-content">
        <div className="EmployeeProject-stat-text">
          <h3 className="EmployeeProject-stat-value" style={{ color }}>
            {value}
          </h3>
          <p className="EmployeeProject-stat-label">{label}</p>
          {subtext && (
            <p className="EmployeeProject-stat-subtext">{subtext}</p>
          )}
        </div>
        <div
          className="EmployeeProject-stat-icon"
          style={{ backgroundColor: `${color}20`, color }}
        >
          {icon}
        </div>
      </div>
    </button>
  );

  const ProjectLoader = ({ viewMode = "cards" }) => (
    <div className="epv-loading-wrapper" aria-label="Loading projects" role="status" aria-live="polite">
      <div className="epv-sync-banner">
        <div className="epv-sync-progress-track" aria-hidden="true">
          <div className="epv-sync-progress-bar" />
        </div>
        <div className="epv-sync-banner-content">
          <span className="epv-sync-spinner" aria-hidden="true" />
          <span className="epv-sync-text">Syncing your projects</span>
          <span className="epv-sync-hint">Calculating progress &amp; deadlines</span>
        </div>
      </div>

      {viewMode === "list" ? (
        <div className="epv-table epv-skeleton-table" aria-hidden="true">
          <div className="epv-tr epv-th">
            <span>Project</span>
            <span>Progress – what is left</span>
            <span>Deadline</span>
            <span>Team</span>
            <span className="epv-right">Status</span>
          </div>
          {[0, 1, 2, 3, 4].map((idx) => (
            <div className="epv-tr epv-skeleton-tr" key={idx} style={{ animationDelay: `${idx * 45}ms` }}>
              <span className="epv-project">
                <span className="epv-skeleton-shimmer epv-skel-avatar" />
                <span className="epv-project-text" style={{ gap: 6 }}>
                  <span className="epv-skeleton-shimmer epv-skel-line" style={{ width: "62%", height: 15 }} />
                  <span className="epv-skeleton-shimmer epv-skel-line" style={{ width: "86%", height: 11 }} />
                </span>
              </span>
              <span className="epv-progress">
                <span className="epv-progress-head">
                  <span className="epv-skeleton-shimmer epv-skel-line" style={{ width: 88, height: 12 }} />
                  <span className="epv-skeleton-shimmer epv-skel-line" style={{ width: 58, height: 12 }} />
                </span>
                <span className="epv-skeleton-shimmer epv-skel-bar" />
              </span>
              <span>
                <span className="epv-skeleton-shimmer epv-skel-line" style={{ width: 108, height: 13 }} />
              </span>
              <span>
                <span className="epv-team">
                  <span className="epv-skeleton-shimmer epv-skel-face" />
                  <span className="epv-skeleton-shimmer epv-skel-face" />
                  <span className="epv-skeleton-shimmer epv-skel-face" />
                </span>
              </span>
              <span className="epv-status-cell">
                <span className="epv-skeleton-shimmer epv-skel-badge" />
                <span className="epv-skeleton-shimmer epv-skel-open-btn" />
              </span>
            </div>
          ))}
        </div>
      ) : viewMode === "timeline" ? (
        <div className="epv-timeline epv-skeleton-timeline" aria-hidden="true">
          <div className="epv-timeline-scale">
            <span className="epv-skeleton-shimmer epv-skel-line" style={{ width: 78, height: 12 }} />
            <span className="epv-skeleton-shimmer epv-skel-line" style={{ width: 42, height: 12 }} />
            <span className="epv-skeleton-shimmer epv-skel-line" style={{ width: 78, height: 12 }} />
          </div>
          {[
            { left: "8%", width: "44%" },
            { left: "16%", width: "52%" },
            { left: "24%", width: "36%" },
            { left: "12%", width: "60%" },
            { left: "30%", width: "42%" },
          ].map((bar, idx) => (
            <div className="epv-timeline-row epv-skeleton-timeline-row" key={idx} style={{ animationDelay: `${idx * 45}ms` }}>
              <span className="epv-timeline-name" style={{ gap: 6 }}>
                <span className="epv-skeleton-shimmer epv-skel-line" style={{ width: "74%", height: 14 }} />
                <span className="epv-skeleton-shimmer epv-skel-line" style={{ width: "52%", height: 11 }} />
              </span>
              <span className="epv-timeline-track">
                <span className="epv-skeleton-shimmer epv-skel-timeline-bar" style={{ left: bar.left, width: bar.width }} />
              </span>
            </div>
          ))}
        </div>
      ) : (
        <div className="epv-cards epv-skeleton-cards" aria-hidden="true">
          {[0, 1, 2, 3, 4, 5].map((idx) => (
            <div className="epv-card epv-skeleton-card" key={idx} style={{ animationDelay: `${idx * 45}ms` }}>
              <div className="epv-card-top">
                <span className="epv-skeleton-shimmer epv-skel-avatar" />
                <span className="epv-project-text" style={{ gap: 7 }}>
                  <span className="epv-skeleton-shimmer epv-skel-line" style={{ width: "68%", height: 16 }} />
                  <span className="epv-skeleton-shimmer epv-skel-line" style={{ width: "90%", height: 12 }} />
                </span>
                <span className="epv-skeleton-shimmer epv-skel-badge" />
              </div>

              <div className="epv-progress">
                <div className="epv-progress-head">
                  <span className="epv-skeleton-shimmer epv-skel-line" style={{ width: 96, height: 12 }} />
                  <span className="epv-skeleton-shimmer epv-skel-line" style={{ width: 58, height: 12 }} />
                </div>
                <span className="epv-skeleton-shimmer epv-skel-bar" />
              </div>

              <div className="epv-card-foot">
                <span className="epv-skeleton-shimmer epv-skel-line" style={{ width: 112, height: 13 }} />
                <span className="epv-team">
                  <span className="epv-skeleton-shimmer epv-skel-face" />
                  <span className="epv-skeleton-shimmer epv-skel-face" />
                  <span className="epv-skeleton-shimmer epv-skel-face" />
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  const isInitialLoading = loading && projects.length === 0;

  return (
    <div className="EmployeeProject-container epv-page">
      {snackbar.open && (
        <div className="EmployeeProject-snackbar">
          <div
            className={`EmployeeProject-alert EmployeeProject-alert-${snackbar.severity}`}
          >
            <div className="EmployeeProject-alert-content">
              {snackbar.message}
            </div>
            <button
              className="EmployeeProject-alert-close"
              onClick={() => setSnackbar({ ...snackbar, open: false })}
              title="Close notification"
              aria-label="Close notification"
            >
              <Icons.Close />
            </button>
          </div>
        </div>
      )}

      {/* Page Header */}
      <header className="epv-header">
        <div>
          <h1 className="epv-title">Projects</h1>
          <p className="epv-subtitle">Every project, how much is left, and who is doing it.</p>
        </div>
        <div className="epv-header-actions">
          <div className="epv-menu-wrap">
            <button
              type="button"
              className="epv-btn epv-btn-outline"
              aria-haspopup="menu"
              aria-expanded={moreMenuOpen}
              onClick={() => setMoreMenuOpen((value) => !value)}
            >
              More <FiChevronDown />
            </button>
            {moreMenuOpen && (
              <>
                <div className="epv-menu-backdrop" onClick={() => setMoreMenuOpen(false)} />
                <div className="epv-menu" role="menu">
                  <button type="button" role="menuitem" onClick={() => { setMoreMenuOpen(false); handleOpenCreateTask(); }}>
                    <FiPlus /> Create a task
                  </button>
                  <button type="button" role="menuitem" onClick={() => { setMoreMenuOpen(false); handleOpenBulkImport(); }}>
                    <FiUploadCloud /> Import tasks (Excel)
                  </button>
                  <button type="button" role="menuitem" onClick={() => { setMoreMenuOpen(false); loadProjects(); }}>
                    <FiRefreshCw /> Refresh
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Owner numbers */}
      <div className="epv-stats">
        <div className="epv-stat">
          <span className="epv-stat-label epv-c-brand">Active projects</span>
          {isInitialLoading ? (
            <span className="epv-skeleton-shimmer epv-stat-skeleton-value" aria-hidden="true" />
          ) : (
            <strong className="epv-stat-value">{projectStats.active}</strong>
          )}
          {isInitialLoading ? (
            <span className="epv-skeleton-shimmer epv-stat-skeleton-sub" aria-hidden="true" />
          ) : (
            <span className="epv-stat-sub">{projectStats.finishedThisYear} finished this year</span>
          )}
        </div>
        <div className="epv-stat">
          <span className="epv-stat-label epv-c-amber">Tasks left</span>
          {isInitialLoading ? (
            <span className="epv-skeleton-shimmer epv-stat-skeleton-value" aria-hidden="true" />
          ) : (
            <strong className="epv-stat-value">{projectStats.tasksLeft}</strong>
          )}
          <span className="epv-stat-sub">across all projects</span>
        </div>
        <div className="epv-stat">
          <span className="epv-stat-label epv-c-red">Overdue tasks</span>
          {isInitialLoading ? (
            <span className="epv-skeleton-shimmer epv-stat-skeleton-value" aria-hidden="true" />
          ) : (
            <strong className="epv-stat-value">{projectStats.lateTasks}</strong>
          )}
          {isInitialLoading ? (
            <span className="epv-skeleton-shimmer epv-stat-skeleton-sub" aria-hidden="true" />
          ) : (
            <span className="epv-stat-sub">
              {projectStats.mostLate
                ? `${projectStats.mostLate._late} in ${projectStats.mostLate.projectName}`
                : "none overdue"}
            </span>
          )}
        </div>
        <div className="epv-stat">
          <span className="epv-stat-label epv-c-red">Past end date</span>
          {isInitialLoading ? (
            <span className="epv-skeleton-shimmer epv-stat-skeleton-value" aria-hidden="true" />
          ) : (
            <strong className="epv-stat-value">{projectStats.pastEnd}</strong>
          )}
          {isInitialLoading ? (
            <span className="epv-skeleton-shimmer epv-stat-skeleton-sub" aria-hidden="true" />
          ) : (
            <span className="epv-stat-sub">{projectStats.pastEnd ? "decide: extend or close" : "all on schedule"}</span>
          )}
        </div>
      </div>

      {projectStats.pastEnd > 0 && (
        <div className="epv-alert" role="status">
          <FiClock className="epv-alert-icon" />
          <div className="epv-alert-text">
            <strong>
              {projectStats.pastEnd === projectStats.active && projectStats.active > 1
                ? `All ${projectStats.pastEnd} projects have passed their end date`
                : `${projectStats.pastEnd} project${projectStats.pastEnd === 1 ? " has" : "s have"} passed the end date`}
            </strong>
            <span>
              {projectStats.pastEndOpen} task{projectStats.pastEndOpen === 1 ? " is" : "s are"} still open. For each project choose:
              extend the date, or finish the last tasks and close it.
            </span>
          </div>
          <button type="button" className="epv-btn epv-btn-primary" onClick={() => setStatusFilter("overdue")}>
            Review {projectStats.pastEnd} project{projectStats.pastEnd === 1 ? "" : "s"}
          </button>
        </div>
      )}

      {/* Filters + view */}
      <div className="epv-toolbar">
        <div className="epv-pills" role="tablist" aria-label="Filter projects">
          {HEALTH_FILTERS.map((filter) => (
            <button
              type="button"
              role="tab"
              key={filter.key}
              aria-selected={statusFilter === filter.key}
              className={`epv-pill ${statusFilter === filter.key ? "is-active" : ""}`}
              onClick={() => setStatusFilter(filter.key)}
              disabled={isInitialLoading}
            >
              <span>{filter.label}</span>
              {isInitialLoading ? (
                <span className="epv-pill-count-skeleton" aria-hidden="true" />
              ) : (
                <span>{healthCounts[filter.key] || 0}</span>
              )}
            </button>
          ))}
        </div>
        <div className="epv-pills" role="tablist" aria-label="View">
          {[
            { key: "list", label: "List" },
            { key: "cards", label: "Cards" },
            { key: "timeline", label: "Timeline" },
          ].map((view) => (
            <button
              type="button"
              role="tab"
              key={view.key}
              aria-selected={projectView === view.key}
              className={`epv-pill ${projectView === view.key ? "is-active" : ""}`}
              onClick={() => setProjectView(view.key)}
            >
              {view.label}
            </button>
          ))}
        </div>
      </div>

      {/* Loading / empty / content */}
      {isInitialLoading ? (
        <ProjectLoader viewMode={projectView} />
      ) : projects.length === 0 ? (
        <div className="epv-empty">
          <FiInbox />
          <h2>No projects yet</h2>
          <p>Once you are added to a project, it will appear here.</p>
        </div>
      ) : filteredProjects.length === 0 ? (
        <div className="epv-empty">
          <FiSearch />
          <h2>No matching projects</h2>
          <p>Try another filter or search.</p>
          <button type="button" className="epv-btn epv-btn-outline" onClick={() => { setStatusFilter("all"); setProjectSearchTerm(""); }}>
            Show all projects
          </button>
        </div>
      ) : projectView === "list" ? (
        <div className="epv-table" role="table">
          <div className="epv-tr epv-th" role="row">
            <span role="columnheader">Project</span>
            <span role="columnheader">Progress – what is left</span>
            <span role="columnheader">Deadline</span>
            <span role="columnheader">Team</span>
            <span role="columnheader" className="epv-right">Status</span>
          </div>
          {filteredProjects.map((p) => (
            <div className="epv-tr" role="row" key={p._id} onClick={() => handleProjectClick(p)}>
              <span className="epv-project" role="cell">
                <span className="epv-mark" style={{ background: getAvatarColor(p.projectName) }}>
                  {getInitials(p.projectName)}
                </span>
                <span className="epv-project-text">
                  <strong>{p.projectName}</strong>
                  {usefulDescription(p) && <small>{usefulDescription(p)}</small>}
                </span>
              </span>
              <span role="cell">{renderProgress(p)}</span>
              <span role="cell">{renderDeadline(p)}</span>
              <span role="cell">{renderTeam(p)}</span>
              <span role="cell" className="epv-status-cell">
                <span className={`epv-health epv-health-${p._health.key}`}>{p._health.label}</span>
                <button
                  type="button"
                  className="epv-btn epv-btn-outline"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleProjectClick(p);
                  }}
                >
                  Open
                </button>
              </span>
            </div>
          ))}
        </div>
      ) : projectView === "cards" ? (
        <div className="epv-cards">
          {filteredProjects.map((p) => (
            <div role="button" tabIndex={0} className="epv-card" key={p._id} onClick={() => handleProjectClick(p)} onKeyDown={(event) => { if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); handleProjectClick(p); } }}>
              <span className="epv-card-top">
                <span className="epv-mark" style={{ background: getAvatarColor(p.projectName) }}>
                  {getInitials(p.projectName)}
                </span>
                <span className="epv-project-text">
                  <strong>{p.projectName}</strong>
                  {usefulDescription(p) && <small>{usefulDescription(p)}</small>}
                </span>
                <span className={`epv-health epv-health-${p._health.key}`}>{p._health.label}</span>
              </span>
              {renderProgress(p)}
              <span className="epv-card-foot">
                {renderDeadline(p)}
                {renderTeam(p)}
              </span>
              {p.nextDueDate && p._open > 0 && (
                <span className="epv-next">Next task due {formatTaskDue(p.nextDueDate)}</span>
              )}
              {p.pdfFile?.path && <button type="button" className="epv-btn epv-btn-outline" onClick={async (event) => {
                event.stopPropagation();
                try {
                  const response = await axios.get(`/projects/${p._id}/document`, { responseType: 'blob' });
                  const url = URL.createObjectURL(response.data);
                  const link = document.createElement('a');
                  link.href = url; link.download = p.pdfFile.originalName || p.pdfFile.filename || 'project-document';
                  document.body.appendChild(link); link.click(); link.remove();
                  setTimeout(() => URL.revokeObjectURL(url), 1000);
                } catch { window.alert('Unable to download project document.'); }
              }}><FiFileText /> {p.pdfFile.originalName || p.pdfFile.filename || 'Download document'}</button>}
            </div>
          ))}
        </div>
      ) : (
        <div className="epv-timeline">
          <div className="epv-timeline-scale">
            <span>{formatShortDate(timelineRange.start, { withYear: true })}</span>
            <span>Today</span>
            <span>{formatShortDate(timelineRange.end, { withYear: true })}</span>
          </div>
          {filteredProjects.map((p) => {
            const bar = getTimelineBar(p);
            return (
              <button type="button" className="epv-timeline-row" key={p._id} onClick={() => handleProjectClick(p)}>
                <span className="epv-timeline-name">
                  <strong>{p.projectName}</strong>
                  <small>{p._open} remaining{p._late ? ` · ${p._late} overdue` : ""}</small>
                </span>
                <span className="epv-timeline-track">
                  <span className="epv-timeline-today" style={{ left: `${timelineRange.todayPct}%` }} />
                  {bar ? (
                    <span
                      className={`epv-timeline-bar epv-health-${p._health.key}`}
                      style={{ left: `${bar.left}%`, width: `${bar.width}%` }}
                      title={`${formatShortDate(p.startDate, { withYear: true })} – ${formatShortDate(p.endDate, { withYear: true })}`}
                    />
                  ) : (
                    <span className="epv-timeline-nodates">No dates set</span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {projectView !== "timeline" && filteredProjects.length > 0 && (
        <div className="epv-legend">
          <span><i className="epv-sw epv-sw-done" /> Completed</span>
          <span><i className="epv-sw epv-sw-open" /> Remaining, not overdue</span>
          <span><i className="epv-sw epv-sw-late" /> Overdue</span>
        </div>
      )}

      {/* Task Bulk Import Modal (Locked to existing projects only) */}
      <ProjectBulkImportModal
        isOpen={isBulkImportOpen}
        onClose={() => {
          setIsBulkImportOpen(false);
          setSelectedProjectForTask(null);
        }}
        onSuccess={(data) => {
          setSnackbar({
            open: true,
            message: data.message || "Tasks imported successfully!",
            severity: "success",
          });
          loadProjects();
        }}
        allowedModes={["existing"]}
        currentProjectId={selectedProjectForTask?._id || selectedProjectForTask?.id || null}
        currentProjectName={selectedProjectForTask?.projectName || ""}
        projectsList={projects}
      />

      {/* Single Task Creation Modal */}
      {isCreateTaskOpen && (
        <div className="EmployeeProject-modal">
          <div
            className="EmployeeProject-modal-backdrop"
            onClick={() => !isSubmittingTask && setIsCreateTaskOpen(false)}
          />
          <div className="EmployeeProject-modal-content EmployeeProject-modal-md EmployeeProject-create-task-modal">
            <div className="EmployeeProject-modal-header EmployeeProject-modal-header-primary">
              <div className="EmployeeProject-create-task-heading">
                <span className="EmployeeProject-create-task-heading-icon">+</span>
                <div>
                  <h3 style={{ margin: 0, color: "#ffffff" }}>Create New Task</h3>
                  <p style={{ margin: "4px 0 0", color: "rgba(255, 255, 255, 0.85)", fontSize: "12px" }}>
                    Add task details and assign to project team members
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="EmployeeProject-modal-close"
                onClick={() => !isSubmittingTask && setIsCreateTaskOpen(false)}
                aria-label="Close task dialog"
              >
                <Icons.Close />
              </button>
            </div>

            <form onSubmit={handleCreateTaskSubmit} className="EmployeeProject-create-task-form">
              <div className="EmployeeProject-modal-body">
                {/* Target Project Dropdown */}
                <div className="EmployeeProject-form-group">
                  <label style={{ display: "block", fontWeight: 600, marginBottom: "6px", fontSize: "13px", color: "#1e293b" }}>
                    Project <span style={{ color: "#ef4444" }}>*</span>
                  </label>
                  <select
                    className="EmployeeProject-select"
                    style={{ width: "100%", padding: "9px 12px", borderRadius: "7px", border: "1px solid #cbd5e1", fontSize: "13px" }}
                    value={targetProjectId}
                    onChange={(e) => {
                      setTargetProjectId(e.target.value);
                      setTaskErrors((prev) => ({ ...prev, project: undefined }));
                    }}
                    disabled={isSubmittingTask}
                  >
                    <option value="">-- Select Project --</option>
                    {projects.map((p) => (
                      <option key={p._id || p.id} value={p._id || p.id}>
                        {p.projectName || "Unnamed Project"}
                      </option>
                    ))}
                  </select>
                  {taskErrors.project && (
                    <span style={{ color: "#ef4444", fontSize: "12px", marginTop: "4px", display: "block" }}>
                      {taskErrors.project}
                    </span>
                  )}
                </div>

                {/* Task Title */}
                <div className="EmployeeProject-form-group" style={{ marginTop: "14px" }}>
                  <label style={{ display: "block", fontWeight: 600, marginBottom: "6px", fontSize: "13px", color: "#1e293b" }}>
                    Task Title <span style={{ color: "#ef4444" }}>*</span>
                  </label>
                  <input
                    type="text"
                    className="EmployeeProject-input"
                    style={{ width: "100%", padding: "9px 12px", borderRadius: "7px", border: "1px solid #cbd5e1", fontSize: "13px" }}
                    value={taskForm.title}
                    placeholder="Enter task title..."
                    onChange={(e) => {
                      setTaskForm({ ...taskForm, title: e.target.value });
                      setTaskErrors((prev) => ({ ...prev, title: undefined }));
                    }}
                    disabled={isSubmittingTask}
                  />
                  {taskErrors.title && (
                    <span style={{ color: "#ef4444", fontSize: "12px", marginTop: "4px", display: "block" }}>
                      {taskErrors.title}
                    </span>
                  )}
                </div>

                {/* Description */}
                <div className="EmployeeProject-form-group" style={{ marginTop: "14px" }}>
                  <label style={{ display: "block", fontWeight: 600, marginBottom: "6px", fontSize: "13px", color: "#1e293b" }}>
                    Description
                  </label>
                  <textarea
                    className="EmployeeProject-textarea"
                    rows="3"
                    style={{ width: "100%", padding: "9px 12px", borderRadius: "7px", border: "1px solid #cbd5e1", fontSize: "13px" }}
                    value={taskForm.description}
                    placeholder="Enter task description..."
                    onChange={(e) => setTaskForm({ ...taskForm, description: e.target.value })}
                    disabled={isSubmittingTask}
                  />
                </div>

                {/* Priority & Due Date in 2 columns */}
                <div className="EmployeeProject-create-task-two-col">
                  <div className="EmployeeProject-form-group">
                    <label style={{ display: "block", fontWeight: 600, marginBottom: "6px", fontSize: "13px", color: "#1e293b" }}>
                      Priority
                    </label>
                    <select
                      className="EmployeeProject-select"
                      style={{ width: "100%", padding: "9px 12px", borderRadius: "7px", border: "1px solid #cbd5e1", fontSize: "13px" }}
                      value={taskForm.priority}
                      onChange={(e) => setTaskForm({ ...taskForm, priority: e.target.value })}
                      disabled={isSubmittingTask}
                    >
                      <option value="Low">Low</option>
                      <option value="Medium">Medium</option>
                      <option value="High">High</option>
                    </select>
                  </div>

                  <div className="EmployeeProject-form-group">
                    <label style={{ display: "block", fontWeight: 600, marginBottom: "6px", fontSize: "13px", color: "#1e293b" }}>
                      Due Date & Time
                    </label>
                    <input
                      type="datetime-local"
                      className="EmployeeProject-input"
                      style={{ width: "100%", padding: "9px 12px", borderRadius: "7px", border: "1px solid #cbd5e1", fontSize: "13px" }}
                      value={taskForm.dueDate}
                      min={getMinDateTimeLocal()}
                      onChange={(e) => {
                        setTaskForm({ ...taskForm, dueDate: e.target.value });
                        if (taskErrors.dueDate) {
                          setTaskErrors((prev) => ({ ...prev, dueDate: "" }));
                        }
                      }}
                      disabled={isSubmittingTask}
                    />
                    {taskErrors.dueDate && (
                      <span style={{ color: "#ef4444", fontSize: "12px", marginTop: "4px", display: "block" }}>
                        {taskErrors.dueDate}
                      </span>
                    )}
                  </div>
                </div>

                {/* Assign to Users */}
                <div className="EmployeeProject-form-group" style={{ marginTop: "14px" }}>
                  <label style={{ display: "block", fontWeight: 600, marginBottom: "6px", fontSize: "13px", color: "#1e293b" }}>
                    Assign to (one person)
                  </label>
                  <div
                    style={{
                      maxHeight: "160px",
                      overflowY: "auto",
                      border: "1px solid #cbd5e1",
                      borderRadius: "8px",
                      padding: "8px",
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))",
                      gap: "8px",
                      background: "#f8fafc",
                    }}
                  >
                    {assignableUsers.map((u) => {
                      const uId = u._id || u.id;
                      const isSelected = taskForm.assignedUsers[0] === uId;
                      return (
                        <label
                          key={uId}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: "8px",
                            padding: "6px 10px",
                            borderRadius: "6px",
                            background: isSelected ? "#eff6ff" : "#ffffff",
                            border: `1px solid ${isSelected ? "#3b82f6" : "#e2e8f0"}`,
                            cursor: "pointer",
                            fontSize: "12px",
                          }}
                        >
                          <input
                            type="radio"
                            name="ep-task-owner"
                            checked={isSelected}
                            onChange={() => setTaskForm((prev) => ({ ...prev, assignedUsers: [uId] }))}
                            onClick={() => {
                              if (isSelected) setTaskForm((prev) => ({ ...prev, assignedUsers: [] }));
                            }}
                          />
                          <span
                            style={{
                              width: "24px",
                              height: "24px",
                              borderRadius: "50%",
                              background: "#e0e7ff",
                              color: "#4338ca",
                              display: "grid",
                              placeItems: "center",
                              fontWeight: 700,
                              fontSize: "11px",
                              flexShrink: 0,
                            }}
                          >
                            {(u.name || "U").charAt(0).toUpperCase()}
                          </span>
                          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            <strong>{u.name || "User"}</strong>
                          </span>
                        </label>
                      );
                    })}
                    {assignableUsers.length === 0 && (
                      <p style={{ margin: 0, padding: "10px", color: "#94a3b8", fontSize: "12px" }}>
                        No members available
                      </p>
                    )}
                  </div>
                </div>

                {/* Modern Attachment Upload Card */}
                <div className="EmployeeProject-form-group" style={{ marginTop: "14px" }}>
                  <label style={{ display: "block", fontWeight: 600, marginBottom: "6px", fontSize: "13px", color: "#1e293b" }}>
                    Attachment / Screenshot
                  </label>

                  <input
                    ref={taskFileInputRef}
                    id="employee-project-task-file-input"
                    type="file"
                    accept=".pdf,application/pdf,image/*"
                    onChange={(e) => {
                      const f = e.target.files?.[0] || null;
                      if (f) setTaskFile(f);
                    }}
                    style={{ display: "none" }}
                    disabled={isSubmittingTask}
                  />

                  {!taskFile ? (
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => !isSubmittingTask && taskFileInputRef.current?.click()}
                      onKeyDown={(e) => {
                        if ((e.key === "Enter" || e.key === " ") && !isSubmittingTask) {
                          e.preventDefault();
                          taskFileInputRef.current?.click();
                        }
                      }}
                      onDragOver={(e) => {
                        e.preventDefault();
                        if (!isSubmittingTask) setIsDraggingTaskFile(true);
                      }}
                      onDragLeave={() => setIsDraggingTaskFile(false)}
                      onDrop={(e) => {
                        e.preventDefault();
                        setIsDraggingTaskFile(false);
                        if (isSubmittingTask) return;
                        const droppedFile = e.dataTransfer.files?.[0];
                        if (
                          droppedFile &&
                          (droppedFile.type.startsWith("image/") ||
                            droppedFile.type === "application/pdf" ||
                            /\.(pdf|png|jpe?g|webp|gif)$/i.test(droppedFile.name || ""))
                        ) {
                          setTaskFile(droppedFile);
                        }
                      }}
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "center",
                        justifyContent: "center",
                        padding: "16px 14px",
                        borderRadius: "8px",
                        border: isDraggingTaskFile ? "2px dashed #4f46e5" : "1.5px dashed #cbd5e1",
                        background: isDraggingTaskFile ? "#eff6ff" : "#f8fafc",
                        cursor: isSubmittingTask ? "not-allowed" : "pointer",
                        transition: "all 0.2s ease",
                        textAlign: "center"
                      }}
                    >
                      <div
                        style={{
                          width: "38px",
                          height: "38px",
                          borderRadius: "50%",
                          background: "#e0e7ff",
                          color: "#4f46e5",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          fontSize: "18px",
                          marginBottom: "8px"
                        }}
                      >
                        <FiUploadCloud />
                      </div>
                      <div style={{ fontSize: "13px", fontWeight: 600, color: "#1e293b", marginBottom: "2px" }}>
                        <span style={{ color: "#4f46e5", textDecoration: "underline" }}>Click to upload</span> or drag and drop
                      </div>
                      <div style={{ fontSize: "11.5px", color: "#64748b" }}>
                        PNG, JPG, Screenshot or PDF document
                      </div>
                    </div>
                  ) : (
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        padding: "10px 14px",
                        borderRadius: "8px",
                        border: "1px solid #c7d2fe",
                        background: "#f5f7ff",
                        transition: "all 0.2s ease"
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: "12px", minWidth: 0, flex: 1 }}>
                        {/* Visual Thumbnail / Icon */}
                        {(taskFile.type?.startsWith("image/") || /\.(png|jpe?g|webp|gif)$/i.test(taskFile.name || "")) && taskFilePreviewUrl ? (
                          <div
                            onClick={() => setIsPreviewOpen(true)}
                            style={{
                              width: "42px",
                              height: "42px",
                              borderRadius: "8px",
                              overflow: "hidden",
                              border: "1.5px solid #a5b4fc",
                              flexShrink: 0,
                              cursor: "pointer",
                              background: "#ffffff",
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "center"
                            }}
                            title="Click to preview"
                          >
                            <img
                              src={taskFilePreviewUrl}
                              alt="preview"
                              style={{ width: "100%", height: "100%", objectFit: "cover" }}
                            />
                          </div>
                        ) : (
                          <div
                            onClick={() => taskFilePreviewUrl && setIsPreviewOpen(true)}
                            style={{
                              width: "40px",
                              height: "40px",
                              borderRadius: "8px",
                              background: "#fee2e2",
                              color: "#dc2626",
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "center",
                              fontSize: "20px",
                              flexShrink: 0,
                              cursor: taskFilePreviewUrl ? "pointer" : "default"
                            }}
                            title={taskFilePreviewUrl ? "Click to preview" : "Document"}
                          >
                            <FiFileText />
                          </div>
                        )}

                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div
                            onClick={() => taskFilePreviewUrl && setIsPreviewOpen(true)}
                            style={{
                              fontSize: "13px",
                              fontWeight: 600,
                              color: "#0f172a",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap",
                              cursor: taskFilePreviewUrl ? "pointer" : "default"
                            }}
                            title={taskFile.name}
                          >
                            {taskFile.name}
                          </div>
                          <div style={{ fontSize: "11px", color: "#64748b", marginTop: "2px", display: "flex", alignItems: "center", gap: "8px" }}>
                            <span>{(taskFile.size / 1024).toFixed(1)} KB</span>
                            <span style={{ color: "#16a34a", display: "inline-flex", alignItems: "center", gap: "3px", fontWeight: 600 }}>
                              <FiCheckCircle size={12} /> Ready to upload
                            </span>
                          </div>
                        </div>
                      </div>

                      <div style={{ display: "flex", alignItems: "center", gap: "6px", flexShrink: 0, marginLeft: "12px" }}>
                        {/* Preview Button */}
                        {taskFilePreviewUrl && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.preventDefault();
                              setIsPreviewOpen(true);
                            }}
                            style={{
                              fontSize: "11.5px",
                              color: "#0284c7",
                              fontWeight: 600,
                              cursor: "pointer",
                              padding: "5px 9px",
                              borderRadius: "6px",
                              background: "#e0f2fe",
                              border: "none",
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "4px"
                            }}
                            title="Preview file"
                          >
                            <FiEye size={13} />
                            Preview
                          </button>
                        )}

                        {/* Change Button */}
                        <button
                          type="button"
                          onClick={() => !isSubmittingTask && taskFileInputRef.current?.click()}
                          disabled={isSubmittingTask}
                          style={{
                            fontSize: "11.5px",
                            color: "#4f46e5",
                            fontWeight: 600,
                            cursor: isSubmittingTask ? "not-allowed" : "pointer",
                            padding: "5px 9px",
                            borderRadius: "6px",
                            background: "#e0e7ff",
                            border: "none",
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "4px"
                          }}
                        >
                          Change
                        </button>

                        {/* Delete Button */}
                        <button
                          type="button"
                          onClick={() => {
                            setTaskFile(null);
                            if (taskFileInputRef.current) taskFileInputRef.current.value = "";
                          }}
                          disabled={isSubmittingTask}
                          style={{
                            background: "#fee2e2",
                            color: "#dc2626",
                            border: "none",
                            width: "28px",
                            height: "28px",
                            borderRadius: "6px",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            cursor: isSubmittingTask ? "not-allowed" : "pointer"
                          }}
                          title="Remove file"
                        >
                          <FiTrash2 size={13} />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div className="EmployeeProject-modal-footer">
                <button
                  type="button"
                  className="EmployeeProject-button EmployeeProject-button-outline"
                  onClick={() => setIsCreateTaskOpen(false)}
                  disabled={isSubmittingTask}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="EmployeeProject-button EmployeeProject-button-primary"
                  disabled={isSubmittingTask}
                >
                  {isSubmittingTask ? "Creating..." : "Create Task"}
                </button>
              </div>
            </form>
          </div>

        </div>
      )}

      {/* In-Page Attachment / Screenshot Preview Modal */}
      {isPreviewOpen && taskFilePreviewUrl && (
        <div
          onClick={() => setIsPreviewOpen(false)}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 999999,
            background: "rgba(15, 23, 42, 0.78)",
            backdropFilter: "blur(6px)",
            WebkitBackdropFilter: "blur(6px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "20px"
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: "#ffffff",
              borderRadius: "14px",
              boxShadow: "0 25px 50px -12px rgba(0, 0, 0, 0.4)",
              maxWidth: "min(880px, 94vw)",
              width: "100%",
              maxHeight: "88vh",
              display: "flex",
              flexDirection: "column",
              overflow: "hidden",
              border: "1px solid rgba(255, 255, 255, 0.2)"
            }}
          >
            {/* Header */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                padding: "12px 18px",
                borderBottom: "1px solid #e2e8f0",
                background: "#f8fafc"
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0 }}>
                <span
                  style={{
                    width: "32px",
                    height: "32px",
                    borderRadius: "8px",
                    background: (taskFile?.type?.startsWith("image/") || /\.(png|jpe?g|webp|gif)$/i.test(taskFile?.name || "")) ? "#e0e7ff" : "#fee2e2",
                    color: (taskFile?.type?.startsWith("image/") || /\.(png|jpe?g|webp|gif)$/i.test(taskFile?.name || "")) ? "#4338ca" : "#dc2626",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontSize: "16px",
                    flexShrink: 0
                  }}
                >
                  {(taskFile?.type?.startsWith("image/") || /\.(png|jpe?g|webp|gif)$/i.test(taskFile?.name || "")) ? (
                    <FiImage />
                  ) : (
                    <FiFileText />
                  )}
                </span>
                <div style={{ minWidth: 0 }}>
                  <div
                    style={{
                      fontSize: "13.5px",
                      fontWeight: 600,
                      color: "#0f172a",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap"
                    }}
                    title={taskFile?.name}
                  >
                    {taskFile?.name}
                  </div>
                  <div style={{ fontSize: "11px", color: "#64748b" }}>
                    {taskFile?.size ? `${(taskFile.size / 1024).toFixed(1)} KB` : ""}
                  </div>
                </div>
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <button
                  type="button"
                  onClick={() => setIsPreviewOpen(false)}
                  style={{
                    width: "30px",
                    height: "30px",
                    borderRadius: "8px",
                    border: "1px solid #cbd5e1",
                    background: "#ffffff",
                    color: "#475569",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    cursor: "pointer",
                    fontSize: "16px"
                  }}
                  title="Close preview"
                >
                  <FiX />
                </button>
              </div>
            </div>

            {/* Body */}
            <div
              style={{
                flex: 1,
                minHeight: 0,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                background: "#f1f5f9",
                padding: "16px",
                overflow: "auto"
              }}
            >
              {(taskFile?.type?.startsWith("image/") || /\.(png|jpe?g|webp|gif)$/i.test(taskFile?.name || "")) ? (
                <img
                  src={taskFilePreviewUrl}
                  alt={taskFile?.name || "Preview"}
                  style={{
                    maxWidth: "100%",
                    maxHeight: "70vh",
                    objectFit: "contain",
                    borderRadius: "6px",
                    boxShadow: "0 8px 20px rgba(0,0,0,0.12)"
                  }}
                />
              ) : (
                <iframe
                  src={taskFilePreviewUrl}
                  title="Document Preview"
                  style={{
                    width: "100%",
                    height: "70vh",
                    border: "none",
                    borderRadius: "6px",
                    background: "#ffffff"
                  }}
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default EmployeeProject;
