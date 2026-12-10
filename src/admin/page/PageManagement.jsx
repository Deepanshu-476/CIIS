import { accountStorage } from '../../utils/authSession';
import React, { useEffect, useMemo, useState } from "react";
import axios from "../../utils/axiosConfig";
import { invalidateGetCache } from "../../utils/axiosConfig";
import { invalidatePagePermissionCache } from "../../utils/pageAccess";
import CIISLoader from "../../Loader/CIISLoader";
import { collapseToCrmHubs, findCrmHubGroup, mergeHubPagePermissions } from "../../config/crmHubGroups";
import {
  AssignmentIndOutlined,
  CalendarMonthOutlined,
  DeleteOutline,
  EditOutlined,
  FilterAltOutlined,
  GroupsOutlined,
  Close,
  LockOutlined,
  LockOpenOutlined,
  PersonOutline,
  Search,
  ShieldOutlined,
  VisibilityOutlined,
  WorkOutline,
  DescriptionOutlined,
  DashboardCustomizeOutlined,
  InsightsOutlined,
  ViewColumnOutlined,
} from "@mui/icons-material";
import "./PageManagement.css";

const PAYROLL_PERMISSION_ACTIONS = {
  "salary-component": { view: "View", edit: "Save / Edit", delete: "Delete" },
  "salary-structure": { view: "View", edit: "Save / Edit", delete: "Delete" },
  "salary-assignment": { view: "View", edit: "Save / Edit", delete: "Unassign / Delete" },
  "assign-salary": { view: "View", edit: "Assign / Edit", delete: "Unassign" },
  "payroll-process": { view: "View", edit: "Review / Settings / Fine", generate: "Generate", lock: "Lock", unlock: "Unlock", delete: "Delete Process" },
  payslip: { view: "View", edit: "Email / Download", delete: "Delete" },
  "payroll-reports": { view: "View Reports", edit: "Export / Download", delete: "Delete" },
  "admin-task-create": { view: "View", edit: "Create Task", delete: "Delete" },
  JobRoleManagement: { view: "View", edit: "Create / Edit", delete: "Delete" },
  "job-role-management": { view: "View", edit: "Create / Edit", delete: "Delete" },
  "company-assets": { view: "View", edit: "Create / Edit", delete: "Delete" },
  companyAssets: { view: "View", edit: "Create / Edit", delete: "Delete" },
  "company-all-task": { view: "View", edit: "Edit Tasks", approve: "Approve Extensions", delete: "Delete" },
  "company-all-task-tasks": { view: "View", edit: "Edit Tasks", delete: "Delete" },
};


const ICON_MAP = {
  "emp-details": PersonOutline,
  "emp-leaves": CalendarMonthOutlined,
  "leave-policy": DescriptionOutlined,
  "emp-assets": WorkOutline,
  "company-assets": WorkOutline,
  "emp-attendance": DashboardCustomizeOutlined,
  department: InsightsOutlined,
  JobRoleManagement: AssignmentIndOutlined,
  "manage-groups": GroupsOutlined,
  "company-all-task": ViewColumnOutlined,
  "company-all-task-tasks": ViewColumnOutlined,
  SidebarManagement: LockOutlined,
  "client-plans": WorkOutline,
  "active-clients": WorkOutline,
  "client-services": WorkOutline,
  holiday: CalendarMonthOutlined,
  "user-activity": InsightsOutlined,
  "salary-component": WorkOutline,
  "salary-structure": WorkOutline,
  "salary-assignment": WorkOutline,
  "assign-salary": WorkOutline,
  "payroll-process": WorkOutline,
  payslip: WorkOutline,
  "payroll-reports": WorkOutline,
  "create-user": PersonOutline,
  "department-all-task": ViewColumnOutlined,
  project: WorkOutline,
  adminproject: WorkOutline,
  "employee-meeting": GroupsOutlined,
  "client-meeting": GroupsOutlined,
  "admin-meeting": GroupsOutlined,
  alert: DescriptionOutlined,
  "create-alert": DescriptionOutlined,
  chat: GroupsOutlined,
  "support-desk": WorkOutline,
  "bulk-email": DescriptionOutlined,
  "support-operations": WorkOutline,
  "feedback-questionnaire": DescriptionOutlined,
  "user-dashboard": DashboardCustomizeOutlined,
  "dashboard-1": DashboardCustomizeOutlined,
  "dashboard-overview": DashboardCustomizeOutlined,
  attendance: CalendarMonthOutlined,
  "my-leaves": CalendarMonthOutlined,
  "my-assets": WorkOutline,
  profile: PersonOutline,
  "change-password": LockOutlined,
};

const getRecordId = (value) => {
  if (!value) return "";
  if (typeof value === "object") {
    return String(value._id || value.id || value.user || value.value || "").trim();
  }
  return String(value).trim();
};

const normalizeRoleToken = (value) =>
  String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");

const normalizeAccessKey = (value) =>
  String(value || "")
    .trim()
    .toLowerCase()
    .replace(/^\/+/, "")
    .replace(/^ciisuser\//, "")
    .replace(/^client\//, "")
    .replace(/[?#].*$/, "");

const getRouteLeaf = (value) => normalizeAccessKey(value).split("/").filter(Boolean).pop() || "";

const normalizeUserIds = (items = []) =>
  [...new Set((Array.isArray(items) ? items : []).map(getRecordId).filter(Boolean))];

const normalizeScopeIds = (items = []) =>
  [...new Set((Array.isArray(items) ? items : []).map((item) => String(item).trim()).filter(Boolean))];

const getUserLabel = (user) => user?.name || user?.fullName || user?.username || "Unnamed User";
const getUserInitials = (user) => {
  const label = getUserLabel(user);
  const parts = label.split(" ").filter(Boolean);
  if (!parts.length) return "U";
  return parts.slice(0, 2).map((part) => part[0]).join("").toUpperCase();
};

const getUserRoleText = (value) => {
  if (!value) return "";
  if (typeof value === "object") {
    return String(value.name || value.roleName || value.title || value.jobRoleName || value.companyRole || "").trim();
  }
  return String(value).trim();
};

const isCompanyEmployeeUser = (user) => {
  if (!user) return false;
  const roleValues = [
    user.companyRole,
    user.role,
    user.jobRole,
    user.jobRoleName,
    user.userType,
    user.accountType,
    user.department,
  ].map(getUserRoleText);

  const hasClientRole = roleValues.some((value) => normalizeRoleToken(value) === "client");
  return !hasClientRole && !user.clientId && !user.client;
};

const getPagePermissionMetric = (page) => ({
  view: Number.isFinite(Number(page?.viewCount)) ? Number(page.viewCount) : normalizeUserIds(page?.viewUsers).length,
  edit: Number.isFinite(Number(page?.editCount)) ? Number(page.editCount) : normalizeUserIds(page?.editUsers).length,
  delete: Number.isFinite(Number(page?.deleteCount)) ? Number(page.deleteCount) : normalizeUserIds(page?.deleteUsers).length,
  approve: Number.isFinite(Number(page?.approveCount)) ? Number(page.approveCount) : normalizeUserIds(page?.approvers).length,
  generate: Number.isFinite(Number(page?.generateCount)) ? Number(page.generateCount) : normalizeUserIds(page?.generateUsers).length,
  lock: Number.isFinite(Number(page?.lockCount)) ? Number(page.lockCount) : normalizeUserIds(page?.lockUsers).length,
  unlock: Number.isFinite(Number(page?.unlockCount)) ? Number(page.unlockCount) : normalizeUserIds(page?.unlockUsers).length,
});

const getPageActionConfig = (page) => ({
  view: "View",
  edit: "Edit",
  approve: "Approve / Reject",
  delete: "Delete",
  generate: "Generate",
  lock: "Lock",
  unlock: "Unlock",
  ...(PAYROLL_PERMISSION_ACTIONS[page?.pageKey] || {}),
  ...(page?.permissionActions || {}),
});

const getAccessTypeLabel = (accessType, page) => {
  const actionConfig = getPageActionConfig(page);
  if (accessType === "approve") return actionConfig.approve;
  if (accessType === "edit") return actionConfig.edit;
  if (accessType === "delete") return actionConfig.delete;
  if (accessType === "generate") return actionConfig.generate;
  if (accessType === "lock") return actionConfig.lock;
  if (accessType === "unlock") return actionConfig.unlock;
  return actionConfig.view;
};

const getPageAccessTypeOptions = (page) => {
  const options = [{ value: "view", label: getAccessTypeLabel("view", page) }];
  if (page?.pageKey === "payroll-process") {
    options.push({ value: "edit", label: getAccessTypeLabel("edit", page) });
    options.push({ value: "generate", label: getAccessTypeLabel("generate", page) });
    options.push({ value: "lock", label: getAccessTypeLabel("lock", page) });
    options.push({ value: "unlock", label: getAccessTypeLabel("unlock", page) });
    options.push({ value: "delete", label: getAccessTypeLabel("delete", page) });
    return options;
  }
  if (page?.permissionPattern === "approveReject") {
    options.push({ value: "approve", label: getAccessTypeLabel("approve", page) });
  } else {
    options.push({ value: "edit", label: getAccessTypeLabel("edit", page) });
    if (page?.pageKey === "company-all-task" || page?.permissionActions?.approve) {
      options.push({ value: "approve", label: getAccessTypeLabel("approve", page) });
    }
  }
  options.push({ value: "delete", label: getAccessTypeLabel("delete", page) });
  return options;
};

const getPageUserIdsForAccessType = (page, accessType) => {
  if (!page) return [];
  if (accessType === "approve") return normalizeUserIds(page.approvers);
  if (accessType === "edit") return normalizeUserIds(page.editUsers);
  if (accessType === "delete") return normalizeUserIds(page.deleteUsers);
  if (accessType === "generate") return normalizeUserIds(page.generateUsers);
  if (accessType === "lock") return normalizeUserIds(page.lockUsers);
  if (accessType === "unlock") return normalizeUserIds(page.unlockUsers);
  return normalizeUserIds(page.viewUsers);
};

const getPageScopeSummaryForAccessType = (page, accessType, branches = [], departments = []) => {
  const scopes = Array.isArray(page?.userAccessScopes) ? page.userAccessScopes : [];
  const scopeKey = accessType === "approve" ? "approve" : accessType;
  const pageUserIds = new Set(getPageUserIdsForAccessType(page, scopeKey));

  const summaries = scopes
    .filter((scope) => String(scope?.accessType || "").trim().toLowerCase() === scopeKey)
    .filter((scope) => {
      const userId = getRecordId(scope?.user);
      return !pageUserIds.size || pageUserIds.has(userId);
    })
    .map((scope) => getScopeSummary(scope, branches, departments));

  if (!summaries.length) return "";
  return [...new Set(summaries)].join(" | ");
};

const getPageAccessScopeCategory = (page) => {
  const scopes = Array.isArray(page?.userAccessScopes) ? page.userAccessScopes : [];
  if (!scopes.length && page?.accessScopeCategory) return page.accessScopeCategory;
  if (!scopes.length) return "all";

  const hasDepartmentLimit = scopes.some((scope) => {
    const departmentIds = normalizeScopeIds(scope?.departmentIds || ["all"]);
    return departmentIds.length > 0 && !departmentIds.includes("all");
  });
  const hasBranchLimit = scopes.some((scope) => {
    const branchIds = normalizeScopeIds(scope?.branchIds || ["all"]);
    return branchIds.length > 0 && !branchIds.includes("all");
  });

  if (hasBranchLimit && hasDepartmentLimit) return "branch-department";
  if (hasBranchLimit) return "branch";
  if (hasDepartmentLimit) return "department";
  return "all";
};

const getPageAccessScopeLabel = (page) => {
  const category = getPageAccessScopeCategory(page);
  if (category === "department") return "Department";
  if (category === "branch") return "Branch";
  if (category === "branch-department") return "Branch + Dept";
  return "All Users";
};

const getPageStatusLabel = (page) => {
  const metrics = getPagePermissionMetric(page);
  return metrics.view || metrics.edit || metrics.delete || metrics.approve || metrics.generate || metrics.lock || metrics.unlock ? "Active" : "Inactive";
};

const getPermissionPatternLabel = (page) =>
  page?.permissionPattern === "approveReject" ? "approveReject" : "viewEdit";

const getPermissionPatternTone = (page) =>
  page?.permissionPattern === "approveReject" ? "green" : "blue";

const getActiveIdsForTab = (page, tab) => {
  if (!page) return [];
  if (tab === "generate") return normalizeUserIds(page.generateUsers);
  if (tab === "lock") return normalizeUserIds(page.lockUsers);
  if (tab === "unlock") return normalizeUserIds(page.unlockUsers);
  if (tab === "approve") return normalizeUserIds(page.approvers);
  if (page.permissionPattern === "approveReject") {
    if (tab === "delete") return normalizeUserIds(page.deleteUsers);
    return normalizeUserIds(page.viewUsers);
  }

  if (tab === "edit") return normalizeUserIds(page.editUsers);
  if (tab === "delete") return normalizeUserIds(page.deleteUsers);
  return normalizeUserIds(page.viewUsers);
};

const getPageTitleIcon = (pageKey) => ICON_MAP[pageKey] || DescriptionOutlined;
const getAccessTypeIcon = (accessType) => {
  if (accessType === "view") return VisibilityOutlined;
  if (accessType === "delete") return DeleteOutline;
  if (accessType === "approve") return ShieldOutlined;
  if (accessType === "lock") return LockOutlined;
  if (accessType === "unlock") return LockOpenOutlined;
  return EditOutlined;
};

const getScopeLabel = (ids = [], options = [], fallback = "All") => {
  const normalizedIds = normalizeScopeIds(ids);
  if (!normalizedIds.length || normalizedIds.includes("all")) return fallback;

  const labels = normalizedIds
    .map((id) => options.find((option) => getRecordId(option) === id))
    .map((option) => option?.name || option?.branchCode || option?.departmentName || option?.title)
    .filter(Boolean);

  return labels.length ? labels.join(", ") : fallback;
};

const getScopeSummary = (scope = {}, branches = [], departments = []) => {
  const branchLabel = getScopeLabel(scope.branchIds, branches, "All Branches");
  const departmentLabel = getScopeLabel(scope.departmentIds, departments, "All Departments");
  return `${branchLabel} / ${departmentLabel}`;
};

const getDepartmentBranchTokens = (department = {}) => [
  getRecordId(department?.branch),
  getRecordId(department?.branchId),
  getRecordId(department?.branchCode),
  department?.branch?.branchCode ? String(department.branch.branchCode).trim() : "",
  department?.branch?.name ? String(department.branch.name).trim() : "",
].filter(Boolean);

const getDepartmentsForScopeBranches = (scope = {}, departments = [], branches = []) => {
  const branchIds = normalizeScopeIds(scope.branchIds || ["all"]);
  if (!branchIds.length || branchIds.includes("all")) return departments;
  const branchTokenSet = new Set(branchIds);
  branches.forEach((branch) => {
    const id = getRecordId(branch);
    if (!branchIds.includes(id)) return;
    [branch?._id, branch?.id, branch?.branchCode, branch?.name].filter(Boolean).forEach((value) => {
      branchTokenSet.add(String(value).trim());
    });
  });
  return departments.filter((department) => {
    const departmentBranchTokens = getDepartmentBranchTokens(department);
    return !departmentBranchTokens.length || departmentBranchTokens.some((token) => branchTokenSet.has(token));
  });
};

const DEFAULT_SCOPE = { branchIds: ["all"], departmentIds: ["all"] };

const normalizeScopeValue = (scope = DEFAULT_SCOPE) => ({
  branchIds: normalizeScopeIds(scope.branchIds || ["all"]),
  departmentIds: normalizeScopeIds(scope.departmentIds || ["all"]),
});

const buildScopeMapByTab = (scopes = []) => {
  const result = {
    view: {},
    edit: {},
    delete: {},
    approve: {},
    generate: {},
    lock: {},
    unlock: {},
  };

  (Array.isArray(scopes) ? scopes : []).forEach((scope) => {
    const accessType = String(scope?.accessType || "").trim().toLowerCase();
    const userId = getRecordId(scope?.user);
    if (!userId || !result[accessType]) return;
    result[accessType][userId] = normalizeScopeValue(scope);
  });

  return result;
};

const getPageAccessKeys = (page) => {
  const keys = new Set();
  const pushKey = (value) => {
    const normalized = normalizeAccessKey(value);
    if (normalized) keys.add(normalized);
  };

  pushKey(page?.name);
  pushKey(page?.pageKey);
  pushKey(page?.path);
  pushKey(page?.path?.replace(/^\/+/, ""));
  pushKey(page?.path?.replace(/^\/ciisUser\//i, ""));
  pushKey(page?.path?.replace(/^\/client\//i, ""));
  pushKey(getRouteLeaf(page?.path));

  return keys;
};

const getRoleDisplayName = (value, jobRoleNameById) => {
  if (!value) return "";
  if (typeof value === "object") {
    return value.name || value.roleName || value.title || value.jobRoleName || "";
  }

  const raw = String(value).trim();
  return jobRoleNameById?.get(raw) || raw;
};

const getUserRoleTokens = (user, jobRoleNameById) => {
  const rawValues = [
    user?.jobRole,
    user?.jobRoleName,
  ];

  const tokens = new Set();
  rawValues.forEach((value) => {
    if (!value) return;
    if (typeof value === "object") {
      [
        value._id,
        value.id,
        value.jobRole,
        value.role,
        value.roleId,
        value.roleName,
        value.name,
        value.title,
      ]
        .filter(Boolean)
        .forEach((item) => {
          tokens.add(normalizeRoleToken(item));
          const mapped = jobRoleNameById?.get(String(item).trim());
          if (mapped) tokens.add(normalizeRoleToken(mapped));
        });
      return;
    }

    tokens.add(normalizeRoleToken(value));
    const mapped = jobRoleNameById?.get(String(value).trim());
    if (mapped) tokens.add(normalizeRoleToken(mapped));
  });

  return [...tokens].filter(Boolean);
};

const pageMatchesAccessKey = (pageKeys, accessKey) => {
  const normalized = normalizeAccessKey(accessKey);
  if (!normalized) return false;
  if (pageKeys.has(normalized)) return true;

  const leaf = getRouteLeaf(normalized);
  return Boolean(leaf && pageKeys.has(leaf));
};

const normalizePage = (page) => ({
  pageKey: page?.pageKey || page?.id || page?.key || "",
  name: page?.name || page?.title || page?.pageKey || "Page",
  path: page?.path || "",
  permissionPattern: page?.permissionPattern || "viewEdit",
  permissionActions: page?.permissionActions || PAYROLL_PERMISSION_ACTIONS[page?.pageKey] || null,
  viewCount: Number.isFinite(Number(page?.viewCount)) ? Number(page.viewCount) : normalizeUserIds(page?.viewUsers || []).length,
  editCount: Number.isFinite(Number(page?.editCount)) ? Number(page.editCount) : normalizeUserIds(page?.editUsers || []).length,
  deleteCount: Number.isFinite(Number(page?.deleteCount)) ? Number(page.deleteCount) : normalizeUserIds(page?.deleteUsers || []).length,
  approveCount: Number.isFinite(Number(page?.approveCount)) ? Number(page.approveCount) : normalizeUserIds(page?.approvers || []).length,
  generateCount: Number.isFinite(Number(page?.generateCount)) ? Number(page.generateCount) : normalizeUserIds(page?.generateUsers || []).length,
  lockCount: Number.isFinite(Number(page?.lockCount)) ? Number(page.lockCount) : normalizeUserIds(page?.lockUsers || []).length,
  unlockCount: Number.isFinite(Number(page?.unlockCount)) ? Number(page.unlockCount) : normalizeUserIds(page?.unlockUsers || []).length,
  accessScopeCategory: page?.accessScopeCategory || "",
  _detailsLoaded: Boolean(
    page?._detailsLoaded ||
    page?.detailsLoaded ||
    Object.prototype.hasOwnProperty.call(page || {}, "viewUsers") ||
    Object.prototype.hasOwnProperty.call(page || {}, "editUsers") ||
    Object.prototype.hasOwnProperty.call(page || {}, "deleteUsers") ||
    Object.prototype.hasOwnProperty.call(page || {}, "generateUsers") ||
    Object.prototype.hasOwnProperty.call(page || {}, "lockUsers") ||
    Object.prototype.hasOwnProperty.call(page || {}, "unlockUsers") ||
    Object.prototype.hasOwnProperty.call(page || {}, "approvers")
  ),
  jobRole: page?.jobRole || page?.jobRoleName || page?.role || "",
  jobRoles: Array.isArray(page?.jobRoles) ? page.jobRoles : [],
  accessRoles: Array.isArray(page?.accessRoles) ? page.accessRoles : [],
  userAccessScopes: Array.isArray(page?.userAccessScopes) ? page.userAccessScopes : [],
  approvers: normalizeUserIds(page?.approvers || []),
  viewUsers: normalizeUserIds(page?.viewUsers ?? page?.explicitViewUsers ?? []),
  editUsers: normalizeUserIds(page?.editUsers || []),
  deleteUsers: normalizeUserIds(page?.deleteUsers || []),
  generateUsers: normalizeUserIds(page?.generateUsers || []),
  lockUsers: normalizeUserIds(page?.lockUsers || []),
  unlockUsers: normalizeUserIds(page?.unlockUsers || []),
});

const normalizeCatalogPages = (pages = []) => pages.map(entry => {
  const page = normalizePage(entry);
  return {
    ...page,
    permissionActions: page.permissionActions || PAYROLL_PERMISSION_ACTIONS[page.pageKey] || null,
  };
});

const readStoredJson = (key) => {
  try {
    const raw = accountStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

const getStoredCompanyId = () => {
  const company = readStoredJson("company") || readStoredJson("companyDetails");
  return String(company?._id || company?.id || company?.companyId || "").trim();
};

const PageManagement = () => {
  const [pages, setPages] = useState([]);
  const [users, setUsers] = useState([]);
  const [jobRoles, setJobRoles] = useState([]);
  const [sidebarConfigs, setSidebarConfigs] = useState([]);
  const [branches, setBranches] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [selectedPageKey, setSelectedPageKey] = useState("emp-details");
  const [activeTab, setActiveTab] = useState("view");
  const [pageSearch, setPageSearch] = useState("");
  const [permissionTypeFilter, setPermissionTypeFilter] = useState("all");
  const [accessScopeFilter, setAccessScopeFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [draftPermissions, setDraftPermissions] = useState({
    viewIds: [],
    editIds: [],
    deleteIds: [],
    approverIds: [],
    generateIds: [],
    lockIds: [],
    unlockIds: [],
  });
  const [draftScopes, setDraftScopes] = useState({
    view: { branchIds: ["all"], departmentIds: ["all"] },
    edit: { branchIds: ["all"], departmentIds: ["all"] },
    delete: { branchIds: ["all"], departmentIds: ["all"] },
    approve: { branchIds: ["all"], departmentIds: ["all"] },
    generate: { branchIds: ["all"], departmentIds: ["all"] },
    lock: { branchIds: ["all"], departmentIds: ["all"] },
    unlock: { branchIds: ["all"], departmentIds: ["all"] },
  });
  const [draftUserScopes, setDraftUserScopes] = useState({
    view: {},
    edit: {},
    delete: {},
    approve: {},
    generate: {},
    lock: {},
    unlock: {},
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null);
  const [addUsersOpen, setAddUsersOpen] = useState(false);
  const [summaryModal, setSummaryModal] = useState({
    open: false,
    pageKey: "",
    accessType: "view",
  });
  const [candidateSearch, setCandidateSearch] = useState("");
  const [candidateSelection, setCandidateSelection] = useState(new Set());
  const [candidateUserScopes, setCandidateUserScopes] = useState({});
  const [detailLoadingKey, setDetailLoadingKey] = useState("");
  const [editorContextLoaded, setEditorContextLoaded] = useState(false);

  const loadData = async () => {
    setLoading(true);
    setMessage(null);
    try {
      const pagesRes = await axios.get("/page-permissions/pages", {noCache: true});

      const loadedPages = pagesRes.data?.pages || [];
      const normalizedPages = normalizeCatalogPages(loadedPages);

      setPages(normalizedPages);

      const currentPage = normalizedPages.find((page) => page.pageKey === selectedPageKey) || normalizedPages[0];
      setSelectedPageKey(currentPage?.pageKey || normalizedPages[0]?.pageKey || "emp-details");
    } catch (error) {
      console.error("Failed to load page management data:", error);
      setPages([]);
      setMessage({ type: "error", text: error.response?.data?.error || "Failed to load page permissions." });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const selectedPage = useMemo(
    () => pages.find((page) => page.pageKey === selectedPageKey) || pages[0] || null,
    [pages, selectedPageKey]
  );

  const applyDraftFromPage = (page) => {
    setDraftPermissions({
      viewIds: normalizeUserIds(page.viewUsers),
      editIds: normalizeUserIds(page.editUsers),
      deleteIds: normalizeUserIds(page.deleteUsers),
      approverIds: normalizeUserIds(page.approvers),
      generateIds: normalizeUserIds(page.generateUsers),
      lockIds: normalizeUserIds(page.lockUsers),
      unlockIds: normalizeUserIds(page.unlockUsers),
    });
    const scopeByTab = { view: { branchIds: ["all"], departmentIds: ["all"] }, edit: { branchIds: ["all"], departmentIds: ["all"] }, delete: { branchIds: ["all"], departmentIds: ["all"] }, approve: { branchIds: ["all"], departmentIds: ["all"] }, generate: { branchIds: ["all"], departmentIds: ["all"] }, lock: { branchIds: ["all"], departmentIds: ["all"] }, unlock: { branchIds: ["all"], departmentIds: ["all"] } };
    (Array.isArray(page.userAccessScopes) ? page.userAccessScopes : []).forEach((scope) => {
      const accessType = String(scope?.accessType || "").trim().toLowerCase();
      if (!["view", "edit", "delete", "approve", "generate", "lock", "unlock"].includes(accessType)) return;
      if (!scopeByTab[accessType] || scopeByTab[accessType].branchIds[0] !== "all") return;
      scopeByTab[accessType] = {
        branchIds: normalizeScopeIds(scope.branchIds || ["all"]),
        departmentIds: normalizeScopeIds(scope.departmentIds || ["all"]),
      };
    });
    setDraftScopes(scopeByTab);
    setDraftUserScopes(buildScopeMapByTab(page.userAccessScopes));
    setCandidateSearch("");
  };

  const ensureEditorContext = async () => {
    if (editorContextLoaded) return;
    const companyId = getStoredCompanyId();
    const [contextRes, jobRolesRes, sidebarConfigsRes] = await Promise.all([
      axios.get("/page-permissions/data-visibility/context").catch(async (error) => {
        if (error?.response?.status !== 404) throw error;

        const [usersRes, branchesRes, departmentsRes] = await Promise.all([
          companyId ? axios.get("/users/company-users", { params: { companyId, limit: 250 } }) : Promise.resolve({ data: {} }),
          companyId ? axios.get(`/branches/company/${companyId}`).catch(() => ({ data: {} })) : Promise.resolve({ data: {} }),
          companyId ? axios.get("/departments", { params: { company: companyId } }).catch(() => ({ data: {} })) : Promise.resolve({ data: {} }),
        ]);

        return {
          data: {
            context: {
              users: usersRes.data?.users || usersRes.data?.message?.users || [],
              branches: branchesRes.data?.branches || branchesRes.data?.data || [],
              departments: departmentsRes.data?.departments || departmentsRes.data?.data || [],
            },
          },
        };
      }),
      axios.get("/job-roles", companyId ? { params: { company: companyId } } : undefined).catch(() => ({ data: {} })),
      companyId
        ? axios.get("/sidebar", { params: { companyId } }).catch(() => ({ data: { data: [] } }))
        : Promise.resolve({ data: { data: [] } }),
    ]);
    const loadedContext = contextRes.data?.context || {};
    const loadedJobRoles = Array.isArray(jobRolesRes.data?.jobRoles)
      ? jobRolesRes.data.jobRoles
      : Array.isArray(jobRolesRes.data?.data)
        ? jobRolesRes.data.data
        : Array.isArray(jobRolesRes.data)
          ? jobRolesRes.data
          : [];
    setUsers(Array.isArray(loadedContext.users) ? loadedContext.users.filter(isCompanyEmployeeUser) : []);
    setJobRoles(loadedJobRoles);
    setSidebarConfigs(Array.isArray(sidebarConfigsRes.data?.data) ? sidebarConfigsRes.data.data : []);
    setBranches(Array.isArray(loadedContext.branches) ? loadedContext.branches : []);
    setDepartments(Array.isArray(loadedContext.departments) ? loadedContext.departments : []);
    setEditorContextLoaded(true);
  };

  // For a CRM hub, the editor shows everyone who can open any page of the hub,
  // so saving never takes a page away from someone who had it before.
  const ensurePageDetails = async (page) => {
    const detailed = await ensureSinglePageDetails(page);
    if (!detailed) return detailed;
    const group = findCrmHubGroup(detailed);
    if (!group) return detailed;
    const mates = pages.filter(
      (item) => item.pageKey !== detailed.pageKey && findCrmHubGroup(item)?.key === group.key
    );
    if (!mates.length) return detailed;
    const loadedMates = (await Promise.all(mates.map((mate) => ensureSinglePageDetails(mate)))).filter(Boolean);
    return { ...mergeHubPagePermissions(detailed, loadedMates), _detailsLoaded: true };
  };

  const ensureSinglePageDetails = async (page) => {
    if (!page) return null;
    if (page._detailsLoaded) return page;
    setDetailLoadingKey(page.pageKey);
    try {
      const res = await axios.get("/page-permissions/by-path", { params: { path: page.path }, noCache: true });
      if (res.data?.page?.entitled === false) {
        setPages(previous => previous.filter(item => item.pageKey !== page.pageKey));
        return null;
      }
      const detailedPage = normalizePage({ ...page, ...(res.data?.page || {}), _detailsLoaded: true });
      setPages((prev) => prev.map((item) => (item.pageKey === detailedPage.pageKey ? { ...item, ...detailedPage } : item)));
      return detailedPage;
    } finally {
      setDetailLoadingKey("");
    }
  };

  useEffect(() => {
    if (!selectedPage) return;
    // The access dialog picks its own tab and ticks that tab's users; switching
    // to "view" here while it opens left existing users unticked, and saving
    // then removed them.
    if (!addUsersOpen) setActiveTab("view");
    if (findCrmHubGroup(selectedPage)) {
      let active = true;
      ensurePageDetails(selectedPage).then((merged) => {
        if (active && merged) applyDraftFromPage(merged);
      });
      return () => {
        active = false;
      };
    }
    if (selectedPage._detailsLoaded) {
      applyDraftFromPage(selectedPage);
    }
    return undefined;
  }, [selectedPage?.pageKey]);

  useEffect(() => {
    const availableTabs = getPageAccessTypeOptions(selectedPage).map((option) => option.value);
    if (availableTabs.length && !availableTabs.includes(activeTab)) {
      setActiveTab(availableTabs[0]);
    }
  }, [activeTab, selectedPage]);

  useEffect(() => {
    if (selectedPage?.pageKey === "payroll-process") return;
    const validTabs = getPageAccessTypeOptions(selectedPage).map((option) => option.value);
    if (validTabs.length && !validTabs.includes(activeTab)) {
      setActiveTab(validTabs[0]);
    }
  }, [activeTab, selectedPage]);

  const filteredPages = useMemo(() => {
    const query = pageSearch.trim().toLowerCase();
    return pages.filter((page) => {
      const searchMatch = !query || `${page.name} ${page.path} ${page.pageKey}`.toLowerCase().includes(query);
      const permissionMatch = permissionTypeFilter === "all" || page.permissionPattern === permissionTypeFilter;
      const accessScopeKey = accessScopeFilter === "all-users" ? "all" : accessScopeFilter;
      const accessScopeMatch = accessScopeFilter === "all" || getPageAccessScopeCategory(page) === accessScopeKey;
      const statusMatch = statusFilter === "all" || getPageStatusLabel(page).toLowerCase() === statusFilter;
      return searchMatch && permissionMatch && accessScopeMatch && statusMatch;
    });
  }, [accessScopeFilter, pageSearch, pages, permissionTypeFilter, statusFilter]);

  // CRM pages are listed as their hubs, like the sidebar. A hub row opens its
  // first page; saving copies the same permissions to every page of the hub.
  const visiblePages = useMemo(
    () => collapseToCrmHubs(filteredPages, (page) => page.pageKey),
    [filteredPages]
  );

  const getHubPages = (page) => {
    const group = findCrmHubGroup(page);
    if (!group) return null;
    return pages.filter((item) => findCrmHubGroup(item)?.key === group.key);
  };

  const getHubLabel = (group) => `${group.category === "admin-telecaller" ? "Telecaller" : "CRM"} · ${group.name}`;
  const getDisplayName = (page) => {
    const group = findCrmHubGroup(page);
    return group ? getHubLabel(group) : page?.name || "";
  };

  const jobRoleNameById = useMemo(() => {
    const map = new Map();
    jobRoles.forEach((role) => {
      const id = getRecordId(role);
      const name = role?.name || role?.roleName || role?.title || role?.jobRoleName || "";
      if (id && name) {
        map.set(id, name);
      }
    });
    return map;
  }, [jobRoles]);

  const usersById = useMemo(() => {
    const map = new Map();
    users.forEach((user) => {
      const id = getRecordId(user);
      if (id) map.set(id, user);
    });
    return map;
  }, [users]);

  const selectedPageAccessKeys = useMemo(() => getPageAccessKeys(selectedPage), [selectedPage]);
  const selectedSidebarConfigs = useMemo(() => {
    if (!selectedPage || !selectedPageAccessKeys.size) return [];
    return sidebarConfigs.filter((config) => (
      Array.isArray(config?.menuItems) &&
      config.menuItems.some((item) => pageMatchesAccessKey(selectedPageAccessKeys, item?.id || item?.path || item?.name))
    ));
  }, [selectedPage, selectedPageAccessKeys, sidebarConfigs]);

  const selectedPageRoleNames = useMemo(() => {
    const fromSidebarConfigs = selectedSidebarConfigs
      .flatMap((config) => {
        const displayName = getRoleDisplayName(config?.role, jobRoleNameById);
        return displayName ? [String(displayName).trim()] : [];
      })
      .filter(Boolean);

    if (fromSidebarConfigs.length > 0) {
      return [...new Set(fromSidebarConfigs)];
    }

    if (!selectedPage) return [];

    const fromPageFields = [
      selectedPage.jobRole,
      ...(Array.isArray(selectedPage.jobRoles) ? selectedPage.jobRoles : []),
      ...(Array.isArray(selectedPage.accessRoles) ? selectedPage.accessRoles : []),
    ]
      .map((value) => getRoleDisplayName(value, jobRoleNameById))
      .map((value) => String(value || "").trim())
      .filter(Boolean);

    return [...new Set(fromPageFields)];
  }, [jobRoleNameById, selectedPage, selectedSidebarConfigs]);

  const selectedPageRoleTokenSet = useMemo(
    () => new Set(selectedPageRoleNames.map(normalizeRoleToken).filter(Boolean)),
    [selectedPageRoleNames]
  );

  const getActiveScopeKey = () => {
    if (["generate", "lock", "unlock", "approve"].includes(activeTab)) return activeTab;
    if (selectedPage?.permissionPattern === "approveReject") {
      if (activeTab === "delete") return "delete";
      return "view";
    }

    if (activeTab === "edit") return "edit";
    if (activeTab === "delete") return "delete";
    return "view";
  };

  // Granting Asset Management must not depend on a role already having the
  // page in its sidebar; that would prevent granting it to a new role.
  const isAssetManagementPage = ['company-assets', 'companyassets', 'asset-management']
    .includes(getRouteLeaf(selectedPage?.pageKey || selectedPage?.path));
  const isRoleScopedPage = !isAssetManagementPage && selectedPageRoleTokenSet.size > 0;
  const isUserVisibleForSelectedPage = (user) => {
    if (!isCompanyEmployeeUser(user)) return false;

    // Always show Super Admin / Owner regardless of page role scoping
    if (
      user?.companyRole === "Super Admin" ||
      user?.companyRole === "Owner" ||
      user?.role === "Super Admin"
    ) {
      return true;
    }

    if (!isRoleScopedPage) return true;
    const userTokens = getUserRoleTokens(user, jobRoleNameById);
    return userTokens.some((token) => selectedPageRoleTokenSet.has(token));
  };

  const activeIds = useMemo(() => getActiveIdsForTab(
    {
      ...selectedPage,
      viewUsers: draftPermissions.viewIds,
      editUsers: draftPermissions.editIds,
      deleteUsers: draftPermissions.deleteIds,
      approvers: draftPermissions.approverIds,
      generateUsers: draftPermissions.generateIds,
      lockUsers: draftPermissions.lockIds,
      unlockUsers: draftPermissions.unlockIds,
    },
    activeTab
  ), [activeTab, draftPermissions, selectedPage]);

  const visibleUsers = useMemo(
    () => users.filter((user) => isUserVisibleForSelectedPage(user)),
    [jobRoleNameById, isRoleScopedPage, selectedPageRoleTokenSet, users]
  );

  const activeUserIdSet = useMemo(() => new Set(activeIds), [activeIds]);
  // The role filter only narrows who is suggested. Anyone already holding any
  // access to the page, or ticked now, is always listed: otherwise the list
  // counted users the dialog never showed, and they could not be removed.
  const assignedUserIdSet = useMemo(() => new Set([
    ...draftPermissions.viewIds,
    ...draftPermissions.editIds,
    ...draftPermissions.deleteIds,
    ...draftPermissions.approverIds,
    ...draftPermissions.generateIds,
    ...draftPermissions.lockIds,
    ...draftPermissions.unlockIds,
    ...candidateSelection,
  ]), [candidateSelection, draftPermissions]);
  const modalUsers = useMemo(() => {
    const query = candidateSearch.trim().toLowerCase();
    const visibleIds = new Set(visibleUsers.map(getRecordId));
    const sourceUsers = users.filter((user) => {
      const id = getRecordId(user);
      return visibleIds.has(id) || assignedUserIdSet.has(id);
    });

    const filtered = !query
      ? sourceUsers
      : sourceUsers.filter((user) =>
          [user?.name, user?.email, user?.jobRole, user?.companyRole]
            .filter(Boolean)
            .join(" ")
            .toLowerCase()
            .includes(query)
        );

    return [...filtered].sort((left, right) => {
      const leftSelected = candidateSelection.has(getRecordId(left));
      const rightSelected = candidateSelection.has(getRecordId(right));
      if (leftSelected === rightSelected) return 0;
      return leftSelected ? -1 : 1;
    });
  }, [assignedUserIdSet, candidateSearch, candidateSelection, users, visibleUsers]);

  const stats = useMemo(() => {
    const totalPages = pages.length;
    const totalViewAccess = pages.reduce((sum, page) => sum + getPagePermissionMetric(page).view, 0);
    const totalEditAccess = pages.reduce((sum, page) => sum + getPagePermissionMetric(page).edit, 0);
    const totalDeleteAccess = pages.reduce((sum, page) => sum + getPagePermissionMetric(page).delete, 0);
    const totalApproveAccess = pages.reduce((sum, page) => sum + getPagePermissionMetric(page).approve, 0);

    return [
      { label: "Total Pages", value: totalPages, caption: "Active pages", tone: "violet", icon: ViewColumnOutlined },
      { label: "View Access", value: totalViewAccess, caption: "Users with access", tone: "green", icon: VisibilityOutlined },
      { label: "Edit Access", value: totalEditAccess, caption: "Users with access", tone: "orange", icon: EditOutlined },
      { label: "Delete Access", value: totalDeleteAccess, caption: "Users with access", tone: "red", icon: DeleteOutline },
      { label: "Approve / Reject", value: totalApproveAccess, caption: "Users with access", tone: "blue", icon: ShieldOutlined },
    ];
  }, [pages, users.length]);

  const buildDraftPermissionsForTab = (basePermissions, page, tab, nextIds) => {
    const normalized = normalizeUserIds(nextIds);
    const base = basePermissions || draftPermissions;
    if (!page) return base;
    if (tab === "generate") {
      return { ...base, generateIds: normalized };
    }
    if (tab === "lock") {
      return { ...base, lockIds: normalized };
    }
    if (tab === "unlock") {
      return { ...base, unlockIds: normalized };
    }
    if (tab === "approve") {
      return { ...base, approverIds: normalized };
    }
    if (page.permissionPattern === "approveReject") {
      if (tab === "delete") return { ...base, deleteIds: normalized };
      return { ...base, viewIds: normalized };
    }

    if (tab === "edit") {
      return { ...base, editIds: normalized };
    }
    if (tab === "delete") {
      return { ...base, deleteIds: normalized };
    }
    return { ...base, viewIds: normalized };
  };

  const syncSelectionToActiveTab = (nextIds) => {
    setDraftPermissions((prev) => buildDraftPermissionsForTab(prev, selectedPage, activeTab, nextIds));
  };

  const openAddUsersDialog = async (page = selectedPage, tab = activeTab) => {
    if (!page) return;
    const detailedPage = await ensurePageDetails(page);
    await ensureEditorContext();
    if (!detailedPage) return;
    applyDraftFromPage(detailedPage);

    const availableTypes = getPageAccessTypeOptions(detailedPage).map((option) => option.value);
    const resolvedTab = availableTypes.includes(tab) ? tab : availableTypes[0];

    const resolvedActiveIds = getActiveIdsForTab(
      {
        ...detailedPage,
        viewUsers: detailedPage.viewUsers,
        editUsers: detailedPage.editUsers,
        deleteUsers: detailedPage.deleteUsers,
        approvers: detailedPage.approvers,
        generateUsers: detailedPage.generateUsers,
        lockUsers: detailedPage.lockUsers,
        unlockUsers: detailedPage.unlockUsers,
      },
      resolvedTab
    );

    setSelectedPageKey(detailedPage.pageKey);
    setActiveTab(resolvedTab);
    setCandidateSelection(new Set(resolvedActiveIds));
    setCandidateSearch("");

    const nextDraftScopes = buildScopeMapByTab(detailedPage.userAccessScopes);
    const scopeKey = ["edit", "approve", "delete", "generate", "lock", "unlock"].includes(resolvedTab) ? resolvedTab : "view";
    const existingScopes = nextDraftScopes[scopeKey] || {};
    const nextCandidateScopes = {};

    resolvedActiveIds.forEach((userId) => {
      nextCandidateScopes[userId] = existingScopes[userId] || DEFAULT_SCOPE;
    });

    setCandidateUserScopes(nextCandidateScopes);
    setAddUsersOpen(true);
  };

  const toggleCandidateSelection = (userId) => {
    const normalizedId = getRecordId(userId);
    setCandidateSelection((prev) => {
      const next = new Set(prev);
      const scopeKey = getActiveScopeKey();
      const baseScope = normalizeScopeValue(draftScopes[scopeKey] || DEFAULT_SCOPE);

      if (next.has(normalizedId)) {
        next.delete(normalizedId);
        setCandidateUserScopes((scopePrev) => {
          const copy = { ...scopePrev };
          delete copy[normalizedId];
          return copy;
        });
      } else {
        next.add(normalizedId);
        setCandidateUserScopes((scopePrev) => ({
          ...scopePrev,
          [normalizedId]: scopePrev[normalizedId] || baseScope,
        }));
      }
      return next;
    });
  };

  const confirmCandidateSelection = () => {
    const scopeKey = getActiveScopeKey();
    const selectedIds = [...candidateSelection];
    const nextUserScopes = {
      ...draftUserScopes,
      [scopeKey]: Object.fromEntries(
        selectedIds.map((userId) => [
          userId,
          normalizeScopeValue(candidateUserScopes[userId] || DEFAULT_SCOPE),
        ])
      ),
    };

    const nextPermissions = buildDraftPermissionsForTab(draftPermissions, selectedPage, activeTab, selectedIds);

    if (scopeKey !== "view") {
      const currentViewScopes = { ...(nextUserScopes["view"] || {}) };
      selectedIds.forEach((userId) => {
        if (!currentViewScopes[userId] || scopeKey === "edit") {
          currentViewScopes[userId] = normalizeScopeValue(candidateUserScopes[userId] || DEFAULT_SCOPE);
        }
      });
      nextUserScopes["view"] = currentViewScopes;
      nextPermissions.viewIds = normalizeUserIds([...nextPermissions.viewIds, ...selectedIds]);
    } else {
      const nonViewGrantIds = normalizeUserIds([
        ...nextPermissions.editIds,
        ...nextPermissions.approverIds,
        ...nextPermissions.deleteIds,
        ...nextPermissions.generateIds,
        ...nextPermissions.lockIds,
        ...nextPermissions.unlockIds,
      ]);
      nextPermissions.viewIds = normalizeUserIds([...nextPermissions.viewIds, ...nonViewGrantIds]);
    }

    setDraftUserScopes(nextUserScopes);
    setDraftPermissions(nextPermissions);
    setAddUsersOpen(false);
    void savePermissions({ page: selectedPage, permissions: nextPermissions, userScopes: nextUserScopes });
  };

  const toggleCandidateUserScopeSelection = (userId, field, value) => {
    const normalizedId = getRecordId(userId);
    setCandidateUserScopes((prev) => {
      const current = normalizeScopeValue(prev[normalizedId] || DEFAULT_SCOPE);
      const currentValues = normalizeScopeIds(current[field] || ["all"]);
      let nextValues;

      if (value === "all") {
        nextValues = ["all"];
      } else {
        const next = new Set(currentValues.filter((item) => item !== "all"));
        if (next.has(value)) next.delete(value);
        else next.add(value);
        nextValues = [...next];
        if (!nextValues.length) nextValues = ["all"];
      }

      const nextScope = {
        ...current,
        [field]: nextValues,
      };

      if (field === "branchIds" && !nextValues.includes("all")) {
        const availableDepartmentIds = new Set(
          getDepartmentsForScopeBranches(nextScope, departments, branches).map(getRecordId).filter(Boolean)
        );
        const currentDepartmentIds = normalizeScopeIds(nextScope.departmentIds || ["all"]);
        if (!currentDepartmentIds.includes("all")) {
          const filteredDepartmentIds = currentDepartmentIds.filter((departmentId) => availableDepartmentIds.has(departmentId));
          nextScope.departmentIds = filteredDepartmentIds.length ? filteredDepartmentIds : ["all"];
        }
      }

      return {
        ...prev,
        [normalizedId]: nextScope,
      };
    });
  };

  const draftPermissionsFromPage = (page) => ({
    viewIds: normalizeUserIds(page?.viewUsers),
    editIds: normalizeUserIds(page?.editUsers),
    deleteIds: normalizeUserIds(page?.deleteUsers),
    approverIds: normalizeUserIds(page?.approvers),
    generateIds: normalizeUserIds(page?.generateUsers),
    lockIds: normalizeUserIds(page?.lockUsers),
    unlockIds: normalizeUserIds(page?.unlockUsers),
  });

  const savePermissions = async (options = {}) => {
    const pageToSave = options.page || selectedPage;
    if (!pageToSave || saving) return;
    setSaving(true);
    setMessage(null);

    try {
      let workingPage = pageToSave;
      let workingPermissions = options.permissions || draftPermissions;
      let workingUserScopes = options.userScopes || draftUserScopes;

      if (!workingPage._detailsLoaded) {
        const detailedPage = await ensurePageDetails(workingPage);
        if (!detailedPage) throw new Error("Page details could not be loaded.");
        workingPage = detailedPage;
        if (!options.permissions) workingPermissions = draftPermissionsFromPage(detailedPage);
        if (!options.userScopes) workingUserScopes = buildScopeMapByTab(detailedPage.userAccessScopes);
        applyDraftFromPage(detailedPage);
      }

      const toScopeEntries = (accessType, ids) => {
        const scopeKey = accessType === "approve" ? "approve" : accessType;
        const scopeMap = workingUserScopes[scopeKey] || {};
        const fallbackScope = normalizeScopeValue(draftScopes[scopeKey] || DEFAULT_SCOPE);

        return normalizeUserIds(ids).map((id) => {
          const scope = normalizeScopeValue(scopeMap[id] || fallbackScope);
          return {
            user: id,
            accessType,
            branchIds: scope.branchIds,
            departmentIds: scope.departmentIds,
          };
        });
      };

      const payload = {
        viewUserIds: workingPermissions.viewIds,
        editUserIds: workingPermissions.editIds,
        deleteUserIds: workingPermissions.deleteIds,
        approverIds: workingPermissions.approverIds,
        generateUserIds: workingPermissions.generateIds,
        lockUserIds: workingPermissions.lockIds,
        unlockUserIds: workingPermissions.unlockIds,
        userAccessScopes: [
          ...toScopeEntries("view", workingPermissions.viewIds),
          ...toScopeEntries("edit", workingPermissions.editIds),
          ...toScopeEntries("delete", workingPermissions.deleteIds),
          ...toScopeEntries("approve", workingPermissions.approverIds),
          ...toScopeEntries("generate", workingPermissions.generateIds),
          ...toScopeEntries("lock", workingPermissions.lockIds),
          ...toScopeEntries("unlock", workingPermissions.unlockIds),
        ],
      };

      const hubPages = getHubPages(workingPage);
      const otherHubPages = (hubPages || []).filter((page) => page.pageKey !== workingPage.pageKey);

      const res = await axios.put(`/page-permissions/${workingPage.pageKey}`, payload);
      const updatedPage = normalizePage({ ...(res.data?.page || workingPage), _detailsLoaded: true });
      const updatedPages = [updatedPage];

      for (const hubPage of otherHubPages) {
        const hubRes = await axios.put(`/page-permissions/${hubPage.pageKey}`, payload);
        updatedPages.push(normalizePage({ ...(hubRes.data?.page || hubPage), _detailsLoaded: true }));
      }

      invalidateGetCache("/page-permissions");
      updatedPages.forEach((page) => invalidatePagePermissionCache(page.path));
      window.dispatchEvent(new Event("ciis:page-permissions-refresh"));

      const updatedByKey = new Map(updatedPages.map((page) => [page.pageKey, page]));
      setPages((prev) =>
        prev.map((page) => (updatedByKey.has(page.pageKey) ? { ...page, ...updatedByKey.get(page.pageKey) } : page))
      );
      setDraftUserScopes(buildScopeMapByTab(updatedPage.userAccessScopes));
      setSelectedPageKey(updatedPage.pageKey);
      setMessage({
        type: "success",
        text: otherHubPages.length
          ? `Permissions saved for all ${updatedPages.length} pages of ${getDisplayName(workingPage)}.`
          : "Page permissions saved successfully.",
      });
    } catch (error) {
      console.error("Failed to save page permissions:", error);
      setMessage({ type: "error", text: error.response?.data?.error || "Unable to save page permissions." });
    } finally {
      setSaving(false);
    }
  };

  const summaryPage = useMemo(
    () => pages.find((page) => page.pageKey === summaryModal.pageKey) || null,
    [pages, summaryModal.pageKey]
  );

  const summaryAccessTypeLabel = getAccessTypeLabel(summaryModal.accessType, summaryPage);
  const summaryPageAccessTypeOptions = getPageAccessTypeOptions(summaryPage);
  const summaryAccessTypeIds = getPageUserIdsForAccessType(summaryPage, summaryModal.accessType);
  const summaryUserScopeMap = useMemo(
    () => buildScopeMapByTab(summaryPage?.userAccessScopes || []),
    [summaryPage]
  );
  const summaryUserRows = useMemo(
    () =>
      summaryAccessTypeIds.map((userId) => {
        const user = usersById.get(userId) || null;
        const scopeKey = summaryModal.accessType === "approve" ? "approve" : summaryModal.accessType;
        const scope = normalizeScopeValue(summaryUserScopeMap[scopeKey]?.[userId] || DEFAULT_SCOPE);
        return { id: userId, user, scope };
      }).filter(({ user }) => isCompanyEmployeeUser(user)),
    [summaryAccessTypeIds, summaryModal.accessType, summaryUserScopeMap, usersById]
  );

  const openPermissionSummaryDialog = async (page, accessType) => {
    if (!page) return;
    const detailedPage = await ensurePageDetails(page);
    await ensureEditorContext();
    if (!detailedPage) return;
    applyDraftFromPage(detailedPage);
    const availableTypes = getPageAccessTypeOptions(detailedPage).map((option) => option.value);
    const resolvedAccessType = availableTypes.includes(accessType) ? accessType : availableTypes[0];
    setSelectedPageKey(detailedPage.pageKey);
    setSummaryModal({
      open: true,
      pageKey: detailedPage.pageKey,
      accessType: resolvedAccessType,
    });
  };

  const closePermissionSummaryDialog = () => {
    setSummaryModal({
      open: false,
      pageKey: "",
      accessType: "view",
    });
  };

  const switchAccessType = (nextAccessType) => {
    const page = selectedPage;
    if (!page) return;

    const availableTypes = getPageAccessTypeOptions(page).map((option) => option.value);
    const resolved = availableTypes.includes(nextAccessType) ? nextAccessType : availableTypes[0];

    const resolvedActiveIds = getActiveIdsForTab(
      {
        ...page,
        viewUsers: draftPermissions.viewIds,
        editUsers: draftPermissions.editIds,
        deleteUsers: draftPermissions.deleteIds,
        approvers: draftPermissions.approverIds,
        generateUsers: draftPermissions.generateIds,
        lockUsers: draftPermissions.lockIds,
        unlockUsers: draftPermissions.unlockIds,
      },
      resolved
    );

    setActiveTab(resolved);
    setCandidateSelection(new Set(resolvedActiveIds));
    setCandidateSearch("");

    const scopeKey = ["edit", "approve", "delete", "generate", "lock", "unlock"].includes(resolved) ? resolved : "view";
    const existingScopes = draftUserScopes[scopeKey] || {};
    const nextCandidateScopes = {};

    resolvedActiveIds.forEach((userId) => {
      nextCandidateScopes[userId] = existingScopes[userId] || normalizeScopeValue(draftScopes[scopeKey] || DEFAULT_SCOPE);
    });

    setCandidateUserScopes(nextCandidateScopes);
  };

  if (loading) return <CIISLoader />;

  return (
    <div className="pm-page">
      <div className="pm-shell">
        <div className="pm-topbar">
          <div>
            <h1 className="pm-title">Page Management</h1>
            <p className="pm-subtitle">
              Configure page-level permissions and control access for your organization.
            </p>
          </div>
        </div>

        {message && (
          <div className={`pm-message pm-message-${message.type}`}>
            {message.text}
          </div>
        )}

        <div className="pm-stats-grid">
          {stats.map((stat) => {
            const Icon = stat.icon;
            return (
              <article key={stat.label} className={`pm-stat-card pm-${stat.tone}`}>
                <div className="pm-stat-icon">
                  <Icon />
                </div>
                <div className="pm-stat-copy">
                  <div className="pm-stat-label">{stat.label}</div>
                  <div className="pm-stat-value">{stat.value}</div>
                  <div className="pm-stat-caption">{stat.caption}</div>
                </div>
              </article>
            );
          })}
        </div>

        <section className="pm-card pm-filter-card">
          <div className="pm-filter-grid">
            <div className="pm-filter-field pm-filter-search">
              <Search className="pm-search-icon" />
              <input
                type="search"
                placeholder="Search pages by name or path..."
                value={pageSearch}
                onChange={(event) => setPageSearch(event.target.value)}
              />
            </div>

            <div className="pm-filter-field">
              <label>Permission Type</label>
              <select value={permissionTypeFilter} onChange={(event) => setPermissionTypeFilter(event.target.value)}>
                <option value="all">All Types</option>
                <option value="viewEdit">View / Edit</option>
                <option value="approveReject">Approve / Reject</option>
              </select>
            </div>

            <div className="pm-filter-field">
              <label>Access Scope</label>
              <select value={accessScopeFilter} onChange={(event) => setAccessScopeFilter(event.target.value)}>
                <option value="all">All</option>
                <option value="all-users">All Users</option>
                <option value="department">Department</option>
                <option value="branch">Branch</option>
                <option value="branch-department">Branch + Dept</option>
              </select>
            </div>

            <div className="pm-filter-field">
              <label>Status</label>
              <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
                <option value="all">All</option>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </div>

            <div className="pm-filter-actions">
              <button type="button" className="pm-primary-btn">
                <FilterAltOutlined />
                Filter
              </button>
              <button
                type="button"
                className="pm-outline-btn"
                onClick={() => {
                  setPageSearch("");
                  setPermissionTypeFilter("all");
                  setAccessScopeFilter("all");
                  setStatusFilter("all");
                }}
              >
                <Close />
                Reset
              </button>
            </div>
          </div>
        </section>

        <section className="pm-card pm-table-card">
          <div className="pm-card-head pm-table-head">
            <div>
              <h2>Pages</h2>
              <p>Click a page to manage its users, scope and permissions.</p>
            </div>
            <div className="pm-card-head-actions">
              <button type="button" className="pm-outline-btn" onClick={savePermissions} disabled={saving || detailLoadingKey || !selectedPage}>
                {saving ? "Saving..." : detailLoadingKey ? "Loading Details..." : "Save Changes"}
              </button>
            </div>
          </div>

          <div className="pm-table-wrap pm-table-wrap-wide">
            <table className="pm-table pm-overview-table">
              <thead>
                <tr>
                  <th>Page</th>
                  <th>Path & Pattern</th>
                  <th>Permission Summary</th>
                  <th>Access Scope</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {visiblePages.length ? (
                  visiblePages.map((page) => {
                    const realPage = page._members ? page._members[0] : page;
                    const Icon = getPageTitleIcon(page.pageKey);
                    const metrics = getPagePermissionMetric(page);
                    const isSelected = page._memberIds
                      ? page._memberIds.includes(selectedPageKey)
                      : selectedPageKey === page.pageKey;
                    const accessScopeLabel = getPageAccessScopeLabel(page);
                    const accessOptions = getPageAccessTypeOptions(page);
                    const primaryAccessType = accessOptions.find((option) => option.value !== "view")?.value || "view";
                    const primaryAccessLabel = getAccessTypeLabel(primaryAccessType, page);
                    return (
                      <tr
                        key={page.pageKey}
                        className={isSelected ? "is-selected" : ""}
                        onClick={() => setSelectedPageKey(page.pageKey)}
                      >
                        <td>
                          <div className="pm-page-cell">
                            <span className="pm-page-icon pm-page-icon-soft">
                              <Icon />
                            </span>
                            <div>
                              <strong>
                                {page._hub ? getHubLabel(page._hub) : page.name}
                                {page._memberIds && (
                                  <em className="pm-hub-count">{page.hubPageCount} {page.hubPageCount === 1 ? "page" : "pages"}</em>
                                )}
                              </strong>
                              <span>{page._memberIds ? page._hub.labels.join(" · ") : page.pageKey}</span>
                            </div>
                          </div>
                        </td>
                        <td>
                          <div className="pm-path-stack">
                            <span>{page.path}</span>
                            <small className={`pm-pattern-pill pm-pattern-${getPermissionPatternTone(page)}`}>
                              {getPermissionPatternLabel(page)}
                            </small>
                          </div>
                        </td>
                        <td>
                          <div className="pm-permission-summary">
                            {accessOptions.map((option) => {
                              const AccessIcon = getAccessTypeIcon(option.value);
                              const scopeSummary = getPageScopeSummaryForAccessType(page, option.value, branches, departments);
                              return (
                                <button
                                  key={option.value}
                                  type="button"
                                  className="pm-summary-icon-btn"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    openPermissionSummaryDialog(realPage, option.value);
                                  }}
                                >
                                  <AccessIcon />
                                  <span>
                                    <strong>{metrics[option.value] || 0}</strong>
                                    <small>{option.label}</small>
                                    {scopeSummary && <em>{scopeSummary}</em>}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </td>
                        <td>
                          <span className={`pm-scope-badge pm-scope-${getPageAccessScopeCategory(page)}`}>
                            {accessScopeLabel}
                          </span>
                        </td>
                        <td>
                          <span className={`pm-status-pill ${getPageStatusLabel(page).toLowerCase() === "active" ? "is-active" : "is-inactive"}`}>
                            {getPageStatusLabel(page)}
                          </span>
                        </td>
                        <td>
                          <div className="pm-row-actions">
                            <button
                              type="button"
                              className="pm-row-action"
                              aria-label={`Manage ${primaryAccessLabel} for ${page.name}`}
                              onClick={(event) => {
                                event.stopPropagation();
                                openAddUsersDialog(realPage, primaryAccessType);
                              }}
                            >
                              <EditOutlined />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={6} className="pm-empty-row">
                      No pages found for the selected filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

        </section>

      </div>

      {addUsersOpen && (
        <div className="pm-modal-backdrop" role="presentation" onClick={() => setAddUsersOpen(false)}>
          <div className="pm-modal" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}>
            <div className="pm-modal-header">
              <div>
                <h3>Manage Page Access</h3>
                <p>
                  {getDisplayName(selectedPage) || "Select a page"} - choose users, scope and access type.
                  {getHubPages(selectedPage)?.length > 1 && ` Applies to all ${getHubPages(selectedPage).length} pages of this hub.`}
                </p>
              </div>
              <button type="button" className="pm-icon-btn" onClick={() => setAddUsersOpen(false)} aria-label="Close">
                <Close />
              </button>
            </div>

            <div className="pm-access-type-strip">
              <span className="pm-access-type-label">Access Type</span>
              <div className="pm-access-type-wrap">
                {getPageAccessTypeOptions(selectedPage).map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    className={`pm-access-type-chip ${activeTab === option.value ? "is-active" : ""}`}
                    onClick={() => switchAccessType(option.value)}
                    disabled={Boolean(detailLoadingKey)}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="pm-search-row pm-modal-search">
              <div className="pm-search">
                <Search className="pm-search-icon" />
                <input
                  type="search"
                  placeholder="Search users..."
                  value={candidateSearch}
                  onChange={(event) => setCandidateSearch(event.target.value)}
                />
              </div>
            </div>

            <div className="pm-modal-list">
              {modalUsers.length ? (
                modalUsers.map((user) => {
                  const userId = getRecordId(user);
                  const checked = candidateSelection.has(userId);
                  const scope = normalizeScopeValue(candidateUserScopes[userId] || DEFAULT_SCOPE);
                  const scopeDepartments = getDepartmentsForScopeBranches(scope, departments, branches);
                  return (
                    <label key={userId} className={`pm-modal-user ${checked ? "is-selected" : ""}`}>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleCandidateSelection(user)}
                      />
                      <span className="pm-user-badge">{getUserInitials(user)}</span>
                      <span className="pm-modal-user-meta">
                        <strong>{getUserLabel(user)}</strong>
                        {activeUserIdSet.has(userId) && (
                          <span className="pm-modal-user-tag">Already assigned</span>
                        )}
                      </span>
                      {checked && (
                        <div className="pm-modal-user-scope" onClick={(event) => event.stopPropagation()}>
                          <div className="pm-modal-user-scope-head">
                            <strong>Scope</strong>
                            <span>{getScopeSummary(scope, branches, departments)}</span>
                          </div>

                          <div className="pm-modal-user-scope-grid">
                            <div className="pm-modal-user-scope-card">
                              <label>Branches</label>
                              <div className="pm-scope-chip-wrap">
                                <button
                                  type="button"
                                  className={`pm-scope-chip ${scope.branchIds.includes("all") ? "is-active" : ""}`}
                                  onClick={() => toggleCandidateUserScopeSelection(userId, "branchIds", "all")}
                                >
                                  All Branches
                                </button>
                                {branches.map((branch) => {
                                  const id = getRecordId(branch);
                                  const selected = scope.branchIds.includes(id);
                                  return (
                                    <button
                                      key={id || branch?.name}
                                      type="button"
                                      className={`pm-scope-chip ${selected ? "is-active" : ""}`}
                                      onClick={() => toggleCandidateUserScopeSelection(userId, "branchIds", id)}
                                    >
                                      {branch?.name || branch?.branchCode || "Branch"}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>

                            <div className="pm-modal-user-scope-card">
                              <label>Departments</label>
                              <div className="pm-scope-chip-wrap">
                                <button
                                  type="button"
                                  className={`pm-scope-chip ${scope.departmentIds.includes("all") ? "is-active" : ""}`}
                                  onClick={() => toggleCandidateUserScopeSelection(userId, "departmentIds", "all")}
                                >
                                  All Departments
                                </button>
                                {scopeDepartments.map((department) => {
                                  const id = getRecordId(department);
                                  const selected = scope.departmentIds.includes(id);
                                  return (
                                    <button
                                      key={id || department?.name}
                                      type="button"
                                      className={`pm-scope-chip ${selected ? "is-active" : ""}`}
                                      onClick={() => toggleCandidateUserScopeSelection(userId, "departmentIds", id)}
                                    >
                                      {department?.name || department?.departmentName || "Department"}
                                    </button>
                                  );
                                })}
                                {!scopeDepartments.length && (
                                  <span className="pm-scope-empty">No departments for selected branch.</span>
                                )}
                              </div>
                            </div>
                          </div>
                        </div>
                      )}
                    </label>
                  );
                })
              ) : (
                <div className="pm-empty-row">No available users found.</div>
              )}
            </div>

            <div className="pm-modal-footer">
              <button type="button" className="pm-outline-btn" onClick={() => setAddUsersOpen(false)}>
                Cancel
              </button>
              <button type="button" className="pm-primary-btn" onClick={confirmCandidateSelection} disabled={saving}>
                {saving ? "Saving..." : "Save Selection"}
              </button>
            </div>
          </div>
        </div>
      )}

      {summaryModal.open && summaryPage && (
        <div className="pm-modal-backdrop" role="presentation" onClick={closePermissionSummaryDialog}>
          <div className="pm-modal pm-summary-modal" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}>
            <div className="pm-modal-header">
              <div>
                <h3>
                  {getDisplayName(summaryPage)} - {summaryAccessTypeLabel}
                </h3>
                <p>Showing company employees who have been granted this access permission for this page.</p>
              </div>
              <button type="button" className="pm-icon-btn" onClick={closePermissionSummaryDialog} aria-label="Close">
                <Close />
              </button>
            </div>

            <div className="pm-summary-switch">
              {summaryPageAccessTypeOptions.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  className={`pm-summary-switch-btn ${summaryModal.accessType === option.value ? "is-active" : ""}`}
                  onClick={() => setSummaryModal((prev) => ({ ...prev, accessType: option.value }))}
                >
                  {option.label}
                </button>
              ))}
            </div>

            <div className="pm-summary-list">
              {summaryUserRows.length ? (
                summaryUserRows.map(({ id, user, scope }) => (
                  <div key={id} className="pm-summary-user-row">
                    <div className="pm-user-cell">
                      <span className="pm-user-badge">{getUserInitials(user)}</span>
                      <div>
                        <strong>{getUserLabel(user)}</strong>
                      </div>
                    </div>
                    <div className="pm-summary-user-meta">
                      <span className="pm-scope-cell">{getScopeSummary(scope, branches, departments)}</span>
                    </div>
                  </div>
                ))
              ) : (
                <div className="pm-empty-row">No users assigned for this access type.</div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default PageManagement;
