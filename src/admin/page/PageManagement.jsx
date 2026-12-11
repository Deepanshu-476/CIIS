import { accountStorage } from "../../utils/authSession";
import React, { useEffect, useMemo, useRef, useState } from "react";
import axios, { invalidateGetCache } from "../../utils/axiosConfig";
import { invalidatePagePermissionCache } from "../../utils/pageAccess";
import CIISLoader from "../../Loader/CIISLoader";
import { collapseToCrmHubs, findCrmHubGroup, mergeHubPagePermissions } from "../../config/crmHubGroups";
import {
  AssignmentIndOutlined,
  Business,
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

const ICON_TONE_MAP = {
  "emp-details": "blue",
  "emp-leaves": "green",
  "emp-assets": "amber",
  "emp-attendance": "cyan",
  department: "indigo",
  JobRoleManagement: "violet",
  "manage-groups": "blue",
  "company-all-task": "indigo",
  "task-management": "indigo",
  "admin-task-create": "blue",
  "company-assets": "cyan",
  SidebarManagement: "violet",
  "payroll-process": "teal",
  "salary-component": "teal",
  "salary-structure": "teal",
  "salary-assignment": "teal",
  "assign-salary": "teal",
  payslip: "green",
  "payroll-reports": "amber",
  "client-plans": "violet",
  "active-clients": "blue",
};

const AVATAR_GRADIENTS = [
  "linear-gradient(135deg, #2563eb, #4f46e5)",
  "linear-gradient(135deg, #f59e0b, #ea580c)",
  "linear-gradient(135deg, #10b981, #0d9488)",
  "linear-gradient(135deg, #8b5cf6, #6366f1)",
  "linear-gradient(135deg, #ec4899, #be185d)",
  "linear-gradient(135deg, #0284c7, #06b6d4)",
];

const DEFAULT_SCOPE = { branchIds: ["all"], departmentIds: ["all"] };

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

const getUserPrimaryBranchId = (user) =>
  getRecordId(user?.branch) ||
  getRecordId(user?.branchDetails) ||
  (Array.isArray(user?.assignedBranches) ? getRecordId(user.assignedBranches[0]) : "");

const getUserAssignedBranchIds = (user) =>
  normalizeUserIds([
    user?.branch,
    user?.branchDetails,
    ...(Array.isArray(user?.assignedBranches) ? user.assignedBranches : []),
  ]);

const areBranchIdListsEqual = (a = [], b = []) => {
  const left = [...new Set(normalizeUserIds(a))].sort();
  const right = [...new Set(normalizeUserIds(b))].sort();
  return left.length === right.length && left.every((id, index) => id === right[index]);
};

const getFixedPopoverCoords = (rect, width = 264, minBottomSpace = 220) => {
  const openUp = window.innerHeight - rect.bottom < minBottomSpace && rect.top > minBottomSpace;
  const alignRight = rect.left + width > window.innerWidth - 16;
  return {
    top: openUp ? "auto" : `${rect.bottom + 6}px`,
    bottom: openUp ? `${window.innerHeight - rect.top + 6}px` : "auto",
    left: alignRight ? "auto" : `${rect.left}px`,
    right: alignRight ? `${window.innerWidth - rect.right}px` : "auto",
  };
};

const normalizeScopeIds = (items = []) =>
  [...new Set((Array.isArray(items) ? items : []).map((item) => String(item).trim()).filter(Boolean))];

const getUserLabel = (user) => user?.name || user?.fullName || user?.username || "Unnamed User";

const getUserInitials = (user) => {
  const label = getUserLabel(user);
  const parts = label.split(" ").filter(Boolean);
  if (!parts.length) return "U";
  return parts.slice(0, 2).map((part) => part[0]).join("").toUpperCase();
};

const getAvatarGradient = (seed) => {
  const str = String(seed || "");
  let hash = 0;
  for (let i = 0; i < str.length; i += 1) {
    hash = (hash * 31 + str.charCodeAt(i)) | 0;
  }
  return AVATAR_GRADIENTS[Math.abs(hash) % AVATAR_GRADIENTS.length];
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
  if (user.isActive === false || user.isDeleted === true || Boolean(user.deletedAt)) return false;
  const regStatus = String(user.registrationStatus || "").trim().toLowerCase();
  if (regStatus === "pending" || regStatus === "rejected") return false;
  if (String(user.status || "").trim().toLowerCase() === "inactive") return false;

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
  view: page?._detailsLoaded ? normalizeUserIds(page?.viewUsers).length : (Number.isFinite(Number(page?.viewCount)) ? Number(page.viewCount) : normalizeUserIds(page?.viewUsers).length),
  edit: page?._detailsLoaded ? normalizeUserIds(page?.editUsers).length : (Number.isFinite(Number(page?.editCount)) ? Number(page.editCount) : normalizeUserIds(page?.editUsers).length),
  delete: page?._detailsLoaded ? normalizeUserIds(page?.deleteUsers).length : (Number.isFinite(Number(page?.deleteCount)) ? Number(page.deleteCount) : normalizeUserIds(page?.deleteUsers).length),
  approve: page?._detailsLoaded ? normalizeUserIds(page?.approvers).length : (Number.isFinite(Number(page?.approveCount)) ? Number(page.approveCount) : normalizeUserIds(page?.approvers).length),
  generate: page?._detailsLoaded ? normalizeUserIds(page?.generateUsers).length : (Number.isFinite(Number(page?.generateCount)) ? Number(page.generateCount) : normalizeUserIds(page?.generateUsers).length),
  lock: page?._detailsLoaded ? normalizeUserIds(page?.lockUsers).length : (Number.isFinite(Number(page?.lockCount)) ? Number(page.lockCount) : normalizeUserIds(page?.lockUsers).length),
  unlock: page?._detailsLoaded ? normalizeUserIds(page?.unlockUsers).length : (Number.isFinite(Number(page?.unlockCount)) ? Number(page.unlockCount) : normalizeUserIds(page?.unlockUsers).length),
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

const getPageUserField = (accessType) => {
  if (accessType === "approve") return "approvers";
  if (accessType === "edit") return "editUsers";
  if (accessType === "delete") return "deleteUsers";
  if (accessType === "generate") return "generateUsers";
  if (accessType === "lock") return "lockUsers";
  if (accessType === "unlock") return "unlockUsers";
  return "viewUsers";
};

const getPageUserIdsForAccessType = (page, accessType) => {
  if (!page) return [];
  return normalizeUserIds(page[getPageUserField(accessType)]);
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

const getPageTitleIcon = (pageKey) => ICON_MAP[pageKey] || DescriptionOutlined;

const getPageIconTone = (page) => {
  if (findCrmHubGroup(page)) return "violet";
  return ICON_TONE_MAP[page?.pageKey] || "blue";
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

const normalizeScopeValue = (scope = DEFAULT_SCOPE) => ({
  branchIds: normalizeScopeIds(scope?.branchIds?.length ? scope.branchIds : ["all"]),
  departmentIds: normalizeScopeIds(scope?.departmentIds?.length ? scope.departmentIds : ["all"]),
});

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

const getUserPageScope = (page, userId) => {
  const scopes = Array.isArray(page?.userAccessScopes) ? page.userAccessScopes : [];
  const uid = String(userId || "").trim();
  const userScopes = scopes.filter((scope) => getRecordId(scope?.user) === uid);
  if (!userScopes.length) return DEFAULT_SCOPE;
  const preferred =
    userScopes.find((scope) => String(scope?.accessType || "").toLowerCase() === "view") ||
    userScopes[0];
  return normalizeScopeValue(preferred);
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
  const rawValues = [user?.jobRole, user?.jobRoleName];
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
  requiresExplicitGrant: page?.requiresExplicitGrant,
  autoFullAccess: Boolean(page?.autoFullAccess),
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

const normalizeCatalogPages = (pages = []) =>
  pages.map((entry) => {
    const page = normalizePage(entry);
    return {
      ...page,
      permissionActions: page.permissionActions || PAYROLL_PERMISSION_ACTIONS[page.pageKey] || null,
    };
  });

const mergeCatalogWithAccess = (summaryPages = [], accessPages = []) => {
  if (!Array.isArray(accessPages) || !accessPages.length) {
    return normalizeCatalogPages(summaryPages);
  }
  const accessByKey = new Map(accessPages.map((p) => [p.pageKey, p]));
  const merged = summaryPages.map((summary) => {
    const full = accessByKey.get(summary.pageKey);
    return full ? { ...summary, ...full, _detailsLoaded: true } : summary;
  });
  return normalizeCatalogPages(merged);
};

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

const getToggleColorClass = (actionKey) => {
  if (actionKey === "view") return "is-green";
  if (actionKey === "approve") return "is-violet";
  if (actionKey === "delete") return "is-red";
  if (actionKey === "generate" || actionKey === "lock" || actionKey === "unlock") return "is-amber";
  return "is-blue";
};

const buildSavePayloadFromPage = (page) => {
  const permissions = {
    viewIds: normalizeUserIds(page.viewUsers),
    editIds: normalizeUserIds(page.editUsers),
    deleteIds: normalizeUserIds(page.deleteUsers),
    approverIds: normalizeUserIds(page.approvers),
    generateIds: normalizeUserIds(page.generateUsers),
    lockIds: normalizeUserIds(page.lockUsers),
    unlockIds: normalizeUserIds(page.unlockUsers),
  };

  const existingScopes = Array.isArray(page.userAccessScopes) ? page.userAccessScopes : [];
  const scopeByTypeAndUser = new Map();
  existingScopes.forEach((scope) => {
    const type = String(scope?.accessType || "").trim().toLowerCase();
    const uid = getRecordId(scope?.user);
    if (type && uid) {
      scopeByTypeAndUser.set(`${type}:${uid}`, normalizeScopeValue(scope));
    }
  });

  const toScopeEntries = (accessType, ids) =>
    normalizeUserIds(ids).map((id) => {
      const scope =
        scopeByTypeAndUser.get(`${accessType}:${id}`) ||
        scopeByTypeAndUser.get(`view:${id}`) ||
        DEFAULT_SCOPE;
      return {
        user: id,
        accessType,
        branchIds: scope.branchIds,
        departmentIds: scope.departmentIds,
      };
    });

  return {
    viewUserIds: permissions.viewIds,
    editUserIds: permissions.editIds,
    deleteUserIds: permissions.deleteIds,
    approverIds: permissions.approverIds,
    generateUserIds: permissions.generateIds,
    lockUserIds: permissions.lockIds,
    unlockUserIds: permissions.unlockIds,
    userAccessScopes: [
      ...toScopeEntries("view", permissions.viewIds),
      ...toScopeEntries("edit", permissions.editIds),
      ...toScopeEntries("delete", permissions.deleteIds),
      ...toScopeEntries("approve", permissions.approverIds),
      ...toScopeEntries("generate", permissions.generateIds),
      ...toScopeEntries("lock", permissions.lockIds),
      ...toScopeEntries("unlock", permissions.unlockIds),
    ],
  };
};

// Applies a single user permission toggle on a Page object while enforcing the
// PageManagement auto-view rule (granting any non-view action grants view).
const applyUserToggleToPage = (page, userId, actionKey, nextEnabled) => {
  const selectedIds = [String(userId)];
  const nextPermissions = {
    viewIds: normalizeUserIds(page.viewUsers),
    editIds: normalizeUserIds(page.editUsers),
    deleteIds: normalizeUserIds(page.deleteUsers),
    approverIds: normalizeUserIds(page.approvers),
    generateIds: normalizeUserIds(page.generateUsers),
    lockIds: normalizeUserIds(page.lockUsers),
    unlockIds: normalizeUserIds(page.unlockUsers),
  };

  const tabToStateKey = {
    view: "viewIds",
    edit: "editIds",
    delete: "deleteIds",
    approve: "approverIds",
    generate: "generateIds",
    lock: "lockIds",
    unlock: "unlockIds",
  };
  const stateKey = tabToStateKey[actionKey] || "viewIds";

  if (actionKey === "view" && !nextEnabled) {
    Object.values(tabToStateKey).forEach((key) => {
      nextPermissions[key] = nextPermissions[key].filter((id) => id !== selectedIds[0]);
    });
  } else {
    const currentSet = new Set(nextPermissions[stateKey]);
    if (nextEnabled) currentSet.add(selectedIds[0]);
    else currentSet.delete(selectedIds[0]);
    nextPermissions[stateKey] = [...currentSet];

    if (actionKey !== "view" && nextEnabled) {
      nextPermissions.viewIds = normalizeUserIds([...nextPermissions.viewIds, ...selectedIds]);
    }
  }

  return normalizePage({
    ...page,
    _detailsLoaded: true,
    viewUsers: nextPermissions.viewIds,
    editUsers: nextPermissions.editIds,
    deleteUsers: nextPermissions.deleteIds,
    approvers: nextPermissions.approverIds,
    generateUsers: nextPermissions.generateIds,
    lockUsers: nextPermissions.lockIds,
    unlockUsers: nextPermissions.unlockIds,
  });
};

const applyUserScopeUpdateToPage = (page, userId, field, value, branches, departments) => {
  const uid = String(userId);
  const currentScope = getUserPageScope(page, uid);
  const currentValues = normalizeScopeIds(currentScope[field] || ["all"]);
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
    ...currentScope,
    [field]: nextValues,
  };

  if (field === "branchIds" && !nextValues.includes("all")) {
    const availableDeptIds = new Set(
      getDepartmentsForScopeBranches(nextScope, departments, branches).map(getRecordId).filter(Boolean)
    );
    const currentDeptIds = normalizeScopeIds(nextScope.departmentIds || ["all"]);
    if (!currentDeptIds.includes("all")) {
      const filteredDepts = currentDeptIds.filter((deptId) => availableDeptIds.has(deptId));
      nextScope.departmentIds = filteredDepts.length ? filteredDepts : ["all"];
    }
  }

  const accessTypes = getPageAccessTypeOptions(page).map((option) => option.value);
  const otherScopes = (Array.isArray(page.userAccessScopes) ? page.userAccessScopes : []).filter(
    (scope) => getRecordId(scope?.user) !== uid
  );
  const updatedUserScopes = accessTypes
    .filter((type) => getPageUserIdsForAccessType(page, type).includes(uid))
    .map((type) => ({
      user: uid,
      accessType: type,
      branchIds: nextScope.branchIds,
      departmentIds: nextScope.departmentIds,
    }));

  return normalizePage({
    ...page,
    _detailsLoaded: true,
    userAccessScopes: [...otherScopes, ...updatedUserScopes],
  });
};

const ChevronDownIcon = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
    <path d="m6 9 6 6 6-6" />
  </svg>
);

const OuterTogglePill = ({ label, checked, colorClass, onToggle, disabled }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    disabled={disabled}
    className={`pm-toggle-pill ${checked ? `is-on ${colorClass}` : ""}`}
    onClick={onToggle}
  >
    <span className={`pm-switch ${checked ? `is-on ${colorClass}` : ""}`}>
      <span className="pm-switch-thumb" />
    </span>
    <span className="pm-toggle-label">{label}</span>
  </button>
);

const ScopeChipGroup = ({
  popoverKey,
  openPopoverKey,
  setOpenPopoverKey,
  scope,
  branches,
  departments,
  onToggleScope,
  disabled,
}) => {
  const [popoverCoords, setPopoverCoords] = useState(null);
  const isBranchOpen = openPopoverKey === `${popoverKey}:branch`;
  const isDeptOpen = openPopoverKey === `${popoverKey}:dept`;
  const branchLabel = getScopeLabel(scope.branchIds, branches, "All Branches");
  const deptLabel = getScopeLabel(scope.departmentIds, departments, "All Depts");
  const branchScoped = !scope.branchIds.includes("all");
  const deptScoped = !scope.departmentIds.includes("all");
  const availableDepts = getDepartmentsForScopeBranches(scope, departments, branches);

  const handleTogglePopover = (event, targetKey, isCurrentlyOpen) => {
    if (isCurrentlyOpen) {
      setOpenPopoverKey("");
      return;
    }
    setPopoverCoords(getFixedPopoverCoords(event.currentTarget.getBoundingClientRect()));
    setOpenPopoverKey(targetKey);
  };

  return (
    <div className="pm-scope-chip-group" onClick={(event) => event.stopPropagation()}>
      <div className="pm-scope-popover-anchor">
        <button
          type="button"
          disabled={disabled}
          className={`pm-scope-select-pill ${branchScoped ? "is-active" : ""}`}
          onClick={(event) => handleTogglePopover(event, `${popoverKey}:branch`, isBranchOpen)}
          title={`Branches: ${branchLabel}`}
        >
          <span className="pm-scope-text">{branchLabel}</span>
          <ChevronDownIcon />
        </button>

        {isBranchOpen && popoverCoords && (
          <div className="pm-scope-popover" style={popoverCoords}>
            <div className="pm-scope-popover-title">Select Branches</div>
            <div className="pm-scope-chip-wrap">
              <button
                type="button"
                className={`pm-scope-chip ${scope.branchIds.includes("all") ? "is-active" : ""}`}
                onClick={() => onToggleScope("branchIds", "all")}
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
                    onClick={() => onToggleScope("branchIds", id)}
                  >
                    {branch?.name || branch?.branchCode || "Branch"}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <div className="pm-scope-popover-anchor">
        <button
          type="button"
          disabled={disabled}
          className={`pm-scope-select-pill ${deptScoped ? "is-active" : ""}`}
          onClick={(event) => handleTogglePopover(event, `${popoverKey}:dept`, isDeptOpen)}
          title={`Departments: ${deptLabel}`}
        >
          <span className="pm-scope-text">{deptLabel}</span>
          <ChevronDownIcon />
        </button>

        {isDeptOpen && popoverCoords && (
          <div className="pm-scope-popover" style={popoverCoords}>
            <div className="pm-scope-popover-title">Select Departments</div>
            <div className="pm-scope-chip-wrap">
              <button
                type="button"
                className={`pm-scope-chip ${scope.departmentIds.includes("all") ? "is-active" : ""}`}
                onClick={() => onToggleScope("departmentIds", "all")}
              >
                All Depts
              </button>
              {availableDepts.map((dept) => {
                const id = getRecordId(dept);
                const selected = scope.departmentIds.includes(id);
                return (
                  <button
                    key={id || dept?.name}
                    type="button"
                    className={`pm-scope-chip ${selected ? "is-active" : ""}`}
                    onClick={() => onToggleScope("departmentIds", id)}
                  >
                    {dept?.name || dept?.departmentName || "Department"}
                  </button>
                );
              })}
              {!availableDepts.length && (
                <span className="pm-scope-empty">No departments for selected branch.</span>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

const BranchAssignChip = ({
  popoverKey,
  openPopoverKey,
  setOpenPopoverKey,
  user,
  assignedBranchIds,
  primaryBranchId,
  branches,
  branchSummaryLabel,
  isDirty,
  saving,
  onToggleBranch,
  onSaveBranches,
  onResetBranches,
}) => {
  const [popoverCoords, setPopoverCoords] = useState(null);
  const isOpen = openPopoverKey === popoverKey;

  const handleToggle = (event) => {
    if (isOpen) {
      setOpenPopoverKey("");
      return;
    }
    setPopoverCoords(getFixedPopoverCoords(event.currentTarget.getBoundingClientRect(), 296, 250));
    setOpenPopoverKey(popoverKey);
  };

  return (
    <div className="pm-scope-popover-anchor" onClick={(event) => event.stopPropagation()}>
      <button
        type="button"
        disabled={!user || !branches.length}
        className={`pm-branch-assign-pill ${isDirty ? "is-dirty" : ""}`}
        onClick={handleToggle}
        title="Assign branches to this employee"
      >
        <Business className="pm-branch-assign-icon" />
        <span>
          Branches: <strong>{branchSummaryLabel}</strong>
        </span>
        {isDirty && <span className="pm-dirty-dot" title="Unsaved branch edits" />}
        <ChevronDownIcon />
      </button>

      {isOpen && popoverCoords && (
        <div className="pm-scope-popover pm-branch-assign-popover" style={popoverCoords}>
          <div className="pm-branch-popover-head">
            <span className="pm-scope-popover-title" style={{ marginBottom: 0 }}>
              Assign Employee Branches
            </span>
            <span className="pm-branch-popover-count">{assignedBranchIds.length} selected</span>
          </div>
          <p className="pm-branch-popover-hint">
            Select branches this employee belongs to. Existing home branch stays primary unless removed.
          </p>
          <div className="pm-scope-chip-wrap">
            {branches.map((branch) => {
              const id = getRecordId(branch);
              const selected = assignedBranchIds.includes(id);
              const isHome = id && id === primaryBranchId;
              return (
                <button
                  key={id || branch?.name}
                  type="button"
                  className={`pm-scope-chip ${selected ? "is-active" : ""}`}
                  onClick={() => onToggleBranch(id)}
                >
                  {branch?.name || branch?.branchCode || "Branch"}
                  {isHome ? " · Home" : ""}
                </button>
              );
            })}
            {!branches.length && <span className="pm-scope-empty">No company branches found.</span>}
          </div>
          <div className="pm-branch-popover-foot">
            {isDirty && (
              <button
                type="button"
                className="pm-outline-btn pm-btn-xs"
                onClick={onResetBranches}
                disabled={saving}
              >
                Reset
              </button>
            )}
            <button
              type="button"
              className="pm-primary-btn pm-btn-xs"
              onClick={onSaveBranches}
              disabled={saving || !isDirty}
            >
              {saving ? "Saving..." : "Save Branches"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

const PageManagement = () => {
  const [pages, setPages] = useState([]);
  const [draftPagesByKey, setDraftPagesByKey] = useState({});
  const [draftAssignedBranchesByUserId, setDraftAssignedBranchesByUserId] = useState({});
  const [users, setUsers] = useState([]);
  const [jobRoles, setJobRoles] = useState([]);
  const [sidebarConfigs, setSidebarConfigs] = useState([]);
  const [branches, setBranches] = useState([]);
  const [departments, setDepartments] = useState([]);

  const [viewMode, setViewMode] = useState("pages"); // "pages" | "employee"
  const [selectedPageKey, setSelectedPageKey] = useState("emp-leaves");
  const [selectedEmployeeId, setSelectedEmployeeId] = useState("");

  const [pageSearch, setPageSearch] = useState("");
  const [permissionTypeFilter, setPermissionTypeFilter] = useState("all");
  const [accessScopeFilter, setAccessScopeFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [userSearch, setUserSearch] = useState("");
  const [showAllRoles, setShowAllRoles] = useState(false);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null);
  const [detailLoadingKey, setDetailLoadingKey] = useState("");
  const [editorContextLoaded, setEditorContextLoaded] = useState(false);

  const [openScopePopover, setOpenScopePopover] = useState("");
  const [employeePickerOpen, setEmployeePickerOpen] = useState(false);
  const [employeePickerSearch, setEmployeePickerSearch] = useState("");
  const pickerRef = useRef(null);

  useEffect(() => {
    const handleOutsideClick = (event) => {
      if (
        openScopePopover &&
        !event.target?.closest?.(".pm-scope-popover, .pm-scope-select-pill, .pm-branch-assign-pill")
      ) {
        setOpenScopePopover("");
      }
      if (employeePickerOpen && pickerRef.current && !pickerRef.current.contains(event.target)) {
        setEmployeePickerOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, [openScopePopover, employeePickerOpen]);

  const loadData = async () => {
    setLoading(true);
    setMessage(null);
    try {
      const pagesRes = await axios.get("/page-permissions/pages", {
        params: { includeAccess: true },
        noCache: true,
      });

      const summaryPages = pagesRes.data?.pages || [];
      const accessPages = pagesRes.data?.accessPages || [];
      const normalizedPages = mergeCatalogWithAccess(summaryPages, accessPages);

      setPages(normalizedPages);
      setDraftPagesByKey({});

      const currentPage =
        normalizedPages.find((page) => page.pageKey === selectedPageKey) ||
        normalizedPages[0];
      setSelectedPageKey(currentPage?.pageKey || "emp-details");
    } catch (error) {
      console.error("Failed to load page management data:", error);
      setPages([]);
      setMessage({ type: "error", text: error.response?.data?.error || "Failed to load page permissions." });
    } finally {
      setLoading(false);
    }
  };

  const ensureEditorContext = async () => {
    if (editorContextLoaded) return;
    const companyId = getStoredCompanyId();
    try {
      const [contextRes, jobRolesRes, sidebarConfigsRes] = await Promise.all([
        axios.get("/page-permissions/data-visibility/context", { noCache: true }).catch(async (error) => {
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

      const loadedUsers = Array.isArray(loadedContext.users)
        ? loadedContext.users.filter(isCompanyEmployeeUser)
        : [];
      setUsers(loadedUsers);
      setJobRoles(loadedJobRoles);
      setSidebarConfigs(Array.isArray(sidebarConfigsRes.data?.data) ? sidebarConfigsRes.data.data : []);
      setBranches(Array.isArray(loadedContext.branches) ? loadedContext.branches : []);
      setDepartments(Array.isArray(loadedContext.departments) ? loadedContext.departments : []);
      setEditorContextLoaded(true);

      if (loadedUsers.length && !selectedEmployeeId) {
        setSelectedEmployeeId(getRecordId(loadedUsers[0]));
      }
    } catch (error) {
      console.error("Failed to load editor context:", error);
    }
  };

  useEffect(() => {
    loadData();
    ensureEditorContext();
  }, []);

  const workingPages = useMemo(
    () => pages.map((page) => draftPagesByKey[page.pageKey] || page),
    [draftPagesByKey, pages]
  );

  const dirtyPageKeys = useMemo(() => Object.keys(draftPagesByKey), [draftPagesByKey]);
  const dirtyBranchUserIds = useMemo(
    () => Object.keys(draftAssignedBranchesByUserId),
    [draftAssignedBranchesByUserId]
  );
  const totalDirtyCount = dirtyPageKeys.length + dirtyBranchUserIds.length;

  const ensureSinglePageDetails = async (page) => {
    if (!page) return null;
    if (page._detailsLoaded) return page;
    setDetailLoadingKey(page.pageKey);
    try {
      const res = await axios.get("/page-permissions/by-path", { params: { path: page.path }, noCache: true });
      if (res.data?.page?.entitled === false) {
        setPages((previous) => previous.filter((item) => item.pageKey !== page.pageKey));
        return null;
      }
      const detailedPage = normalizePage({ ...page, ...(res.data?.page || {}), _detailsLoaded: true });
      setPages((prev) => prev.map((item) => (item.pageKey === detailedPage.pageKey ? { ...item, ...detailedPage } : item)));
      return detailedPage;
    } finally {
      setDetailLoadingKey("");
    }
  };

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

  const selectedPage = useMemo(
    () => workingPages.find((page) => page.pageKey === selectedPageKey) || workingPages[0] || null,
    [selectedPageKey, workingPages]
  );

  useEffect(() => {
    if (!selectedPage || selectedPage._detailsLoaded) return;
    ensurePageDetails(selectedPage).catch((err) => {
      console.error("Failed to hydrate page details:", err);
    });
  }, [selectedPage?.pageKey]);

  const filteredPages = useMemo(() => {
    const query = pageSearch.trim().toLowerCase();
    return workingPages.filter((page) => {
      const searchMatch = !query || `${page.name} ${page.path} ${page.pageKey}`.toLowerCase().includes(query);
      const permissionMatch = permissionTypeFilter === "all" || page.permissionPattern === permissionTypeFilter;
      const accessScopeKey = accessScopeFilter === "all-users" ? "all" : accessScopeFilter;
      const accessScopeMatch = accessScopeFilter === "all" || getPageAccessScopeCategory(page) === accessScopeKey;
      const statusMatch = statusFilter === "all" || getPageStatusLabel(page).toLowerCase() === statusFilter;
      return searchMatch && permissionMatch && accessScopeMatch && statusMatch;
    });
  }, [accessScopeFilter, pageSearch, permissionTypeFilter, statusFilter, workingPages]);

  const visiblePages = useMemo(
    () => collapseToCrmHubs(filteredPages, (page) => page.pageKey),
    [filteredPages]
  );

  const getHubPages = (page) => {
    const group = findCrmHubGroup(page);
    if (!group) return null;
    return workingPages.filter((item) => findCrmHubGroup(item)?.key === group.key);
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
      if (id && name) map.set(id, name);
    });
    return map;
  }, [jobRoles]);

  const branchById = useMemo(() => {
    const map = new Map();
    branches.forEach((branch) => {
      const id = getRecordId(branch);
      if (id) map.set(id, branch);
    });
    return map;
  }, [branches]);

  const branchNameById = useMemo(() => {
    const map = new Map();
    branches.forEach((branch) => {
      const id = getRecordId(branch);
      const name = branch?.name || branch?.branchCode || "";
      if (id && name) map.set(id, name);
    });
    return map;
  }, [branches]);

  const usersById = useMemo(() => {
    const map = new Map();
    users.forEach((user) => {
      const id = getRecordId(user);
      if (id) map.set(id, user);
    });
    return map;
  }, [users]);

  const getUserDisplayRole = (user) => {
    const rawRole = getUserRoleText(user?.jobRole) || user?.jobRoleName || user?.companyRole || user?.role || "Employee";
    return jobRoleNameById.get(rawRole) || rawRole;
  };

  const getUserEffectiveBranchIds = (user) => {
    const uid = getRecordId(user);
    return uid && draftAssignedBranchesByUserId[uid]
      ? draftAssignedBranchesByUserId[uid]
      : getUserAssignedBranchIds(user);
  };

  const getUserEffectivePrimaryBranchId = (user) => {
    const assignedIds = getUserEffectiveBranchIds(user);
    const currentPrimary = getUserPrimaryBranchId(user);
    return assignedIds.includes(currentPrimary) ? currentPrimary : (assignedIds[0] || currentPrimary);
  };

  const getUserBranchName = (user) => {
    const assignedIds = getUserEffectiveBranchIds(user);
    const primaryId = getUserEffectivePrimaryBranchId(user);
    const primaryName =
      branchNameById.get(primaryId) || user?.branch?.name || user?.branchCode || "All Branches";
    return assignedIds.length > 1 ? `${primaryName} (+${assignedIds.length - 1})` : primaryName;
  };

  const getUserBranchesDetailedLabel = (user) => {
    const assignedIds = getUserEffectiveBranchIds(user);
    if (!assignedIds.length) return getUserBranchName(user);
    const names = assignedIds
      .map((id) => branchNameById.get(id))
      .filter(Boolean);
    if (!names.length) return getUserBranchName(user);
    return names.length > 2 ? `${names.slice(0, 2).join(", ")} +${names.length - 2}` : names.join(", ");
  };

  const getSidebarRolesForPage = (page) => {
    if (!page) return [];
    const keys = getPageAccessKeys(page);
    const matchedConfigs = sidebarConfigs.filter(
      (config) =>
        Array.isArray(config?.menuItems) &&
        config.menuItems.some((item) => pageMatchesAccessKey(keys, item?.id || item?.path || item?.name))
    );
    const fromSidebar = matchedConfigs
      .map((config) => getRoleDisplayName(config?.role, jobRoleNameById))
      .map((value) => String(value || "").trim())
      .filter(Boolean);
    if (fromSidebar.length) return [...new Set(fromSidebar)];

    const fromPage = [
      page.jobRole,
      ...(Array.isArray(page.jobRoles) ? page.jobRoles : []),
      ...(Array.isArray(page.accessRoles) ? page.accessRoles : []),
    ]
      .map((value) => getRoleDisplayName(value, jobRoleNameById))
      .map((value) => String(value || "").trim())
      .filter(Boolean);
    return [...new Set(fromPage)];
  };

  const selectedPageRoleNames = useMemo(
    () => getSidebarRolesForPage(selectedPage),
    [jobRoleNameById, selectedPage, sidebarConfigs]
  );

  const selectedPageRoleTokenSet = useMemo(
    () => new Set(selectedPageRoleNames.map(normalizeRoleToken).filter(Boolean)),
    [selectedPageRoleNames]
  );

  const isAssetManagementPage = ["company-assets", "companyassets", "asset-management"].includes(
    getRouteLeaf(selectedPage?.pageKey || selectedPage?.path)
  );
  const isRoleScopedPage = !isAssetManagementPage && selectedPageRoleTokenSet.size > 0;

  const inspectorUsers = useMemo(() => {
    if (!selectedPage) return [];
    const assignedIds = new Set([
      ...normalizeUserIds(selectedPage.viewUsers),
      ...normalizeUserIds(selectedPage.editUsers),
      ...normalizeUserIds(selectedPage.deleteUsers),
      ...normalizeUserIds(selectedPage.approvers),
      ...normalizeUserIds(selectedPage.generateUsers),
      ...normalizeUserIds(selectedPage.lockUsers),
      ...normalizeUserIds(selectedPage.unlockUsers),
    ]);
    const query = userSearch.trim().toLowerCase();

    return users
      .filter((user) => {
        if (!isCompanyEmployeeUser(user)) return false;
        const uid = getRecordId(user);
        const isAssigned = assignedIds.has(uid);
        const isAdmin = ["super_admin", "owner", "company_owner"].includes(normalizeRoleToken(user?.companyRole || user?.role));
        const roleMatch = !isRoleScopedPage || showAllRoles || isAdmin || getUserRoleTokens(user, jobRoleNameById).some((t) => selectedPageRoleTokenSet.has(t));
        if (!isAssigned && !roleMatch) return false;
        if (!query) return true;
        return `${getUserLabel(user)} ${user?.email || ""} ${getUserDisplayRole(user)} ${getUserBranchName(user)}`
          .toLowerCase()
          .includes(query);
      })
      .sort((a, b) => {
        const aGranted = assignedIds.has(getRecordId(a));
        const bGranted = assignedIds.has(getRecordId(b));
        if (aGranted !== bGranted) return aGranted ? -1 : 1;
        return getUserLabel(a).localeCompare(getUserLabel(b));
      });
  }, [isRoleScopedPage, jobRoleNameById, selectedPage, selectedPageRoleTokenSet, showAllRoles, userSearch, users]);

  const selectedEmployee = useMemo(
    () => usersById.get(selectedEmployeeId) || users[0] || null,
    [selectedEmployeeId, users, usersById]
  );

  const pickerFilteredUsers = useMemo(() => {
    const query = employeePickerSearch.trim().toLowerCase();
    if (!query) return users;
    return users.filter((user) =>
      `${getUserLabel(user)} ${user?.email || ""} ${getUserDisplayRole(user)} ${getUserBranchName(user)}`
        .toLowerCase()
        .includes(query)
    );
  }, [employeePickerSearch, users]);

  const stats = useMemo(() => {
    const totalPages = workingPages.length;
    const totalViewAccess = workingPages.reduce((sum, page) => sum + getPagePermissionMetric(page).view, 0);
    const totalEditAccess = workingPages.reduce((sum, page) => sum + getPagePermissionMetric(page).edit, 0);
    const totalDeleteAccess = workingPages.reduce((sum, page) => sum + getPagePermissionMetric(page).delete, 0);
    const totalApproveAccess = workingPages.reduce((sum, page) => sum + getPagePermissionMetric(page).approve, 0);

    return [
      { label: "Total Pages", value: totalPages, caption: "Active pages", tone: "violet", icon: ViewColumnOutlined },
      { label: "View Access", value: totalViewAccess, caption: "Users with access", tone: "green", icon: VisibilityOutlined },
      { label: "Edit Access", value: totalEditAccess, caption: "Users with access", tone: "orange", icon: EditOutlined },
      { label: "Delete Access", value: totalDeleteAccess, caption: "Users with access", tone: "red", icon: DeleteOutline },
      { label: "Approve / Reject", value: totalApproveAccess, caption: "Users with access", tone: "blue", icon: ShieldOutlined },
    ];
  }, [workingPages]);

  const resolvePageForEdit = async (page) => {
    const working = draftPagesByKey[page.pageKey] || page;
    if (working._detailsLoaded) return working;
    return ensurePageDetails(working);
  };

  const handleToggleUserAction = async (page, userId, actionKey) => {
    const resolved = await resolvePageForEdit(page);
    if (!resolved) return;
    const currentEnabled = getPageUserIdsForAccessType(resolved, actionKey).includes(String(userId));
    const updated = applyUserToggleToPage(resolved, userId, actionKey, !currentEnabled);
    setDraftPagesByKey((prev) => ({ ...prev, [updated.pageKey]: updated }));
  };

  const handleUpdateUserScope = async (page, userId, field, value) => {
    const resolved = await resolvePageForEdit(page);
    if (!resolved) return;
    const updated = applyUserScopeUpdateToPage(resolved, userId, field, value, branches, departments);
    setDraftPagesByKey((prev) => ({ ...prev, [updated.pageKey]: updated }));
  };

  const handleEnableAllViewForEmployee = async () => {
    if (!selectedEmployee) return;
    const empId = getRecordId(selectedEmployee);
    const empBranchId = getRecordId(selectedEmployee?.branch) || getRecordId(selectedEmployee?.branchDetails);
    const updates = {};

    for (const page of visiblePages) {
      const resolved = await resolvePageForEdit(page);
      if (!resolved) continue;
      if (getPageUserIdsForAccessType(resolved, "view").includes(empId)) continue;
      let nextPage = applyUserToggleToPage(resolved, empId, "view", true);
      if (empBranchId && branches.some((b) => getRecordId(b) === empBranchId)) {
        nextPage = applyUserScopeUpdateToPage(nextPage, empId, "branchIds", empBranchId, branches, departments);
      }
      updates[nextPage.pageKey] = nextPage;
    }

    if (Object.keys(updates).length) {
      setDraftPagesByKey((prev) => ({ ...prev, ...updates }));
    }
  };

  const handleToggleEmployeeBranch = (user, branchId) => {
    const uid = getRecordId(user);
    if (!uid || !branchId) return;

    const originalIds = getUserAssignedBranchIds(user);
    const currentIds = draftAssignedBranchesByUserId[uid] || originalIds;
    const isSelected = currentIds.includes(branchId);

    if (isSelected && currentIds.length <= 1) {
      setMessage({ type: "error", text: "Employee must stay assigned to at least one branch." });
      return;
    }

    const nextIds = isSelected
      ? currentIds.filter((id) => id !== branchId)
      : [...currentIds, branchId];

    setDraftAssignedBranchesByUserId((prev) => {
      const next = { ...prev };
      if (areBranchIdListsEqual(nextIds, originalIds)) {
        delete next[uid];
      } else {
        next[uid] = nextIds;
      }
      return next;
    });
  };

  const handleResetEmployeeBranches = (userId) => {
    const uid = String(userId || "").trim();
    if (!uid) return;
    setDraftAssignedBranchesByUserId((prev) => {
      const next = { ...prev };
      delete next[uid];
      return next;
    });
  };

  const saveBranchAssignmentsForUsers = async (targetUserIds = []) => {
    const savedUsers = [];
    for (const uid of targetUserIds) {
      const selectedBranchIds = normalizeUserIds(draftAssignedBranchesByUserId[uid]);
      if (!selectedBranchIds.length) continue;

      const targetUser = usersById.get(uid);
      const currentPrimaryBranchId = getUserPrimaryBranchId(targetUser);
      const primaryBranchId = selectedBranchIds.includes(currentPrimaryBranchId)
        ? currentPrimaryBranchId
        : selectedBranchIds[0];
      const primaryBranch = branchById.get(primaryBranchId);
      const assignedBranches = [
        primaryBranchId,
        ...selectedBranchIds.filter((branchId) => branchId !== primaryBranchId),
      ];

      const res = await axios.put(`/users/admin-update/${uid}`, {
        branch: primaryBranchId,
        branchCode: primaryBranch?.branchCode || "",
        assignedBranches,
      });

      if (res.data?.success === false) {
        throw new Error(res.data?.error || res.data?.message || "Failed to update branch assignment.");
      }

      const apiUser = res.data?.message?.user || res.data?.user || res.data?.data?.user || null;
      const hydratedUser = apiUser
        ? apiUser
        : {
            ...(targetUser || { _id: uid }),
            branch: primaryBranch || { _id: primaryBranchId },
            branchCode: primaryBranch?.branchCode || "",
            assignedBranches: assignedBranches.map((id) => branchById.get(id) || { _id: id }),
          };
      savedUsers.push({ uid, user: hydratedUser });
    }

    if (savedUsers.length) {
      const updatedMap = new Map(savedUsers.map((entry) => [entry.uid, entry.user]));
      setUsers((prev) =>
        prev.map((item) => {
          const itemId = getRecordId(item);
          return updatedMap.has(itemId) ? { ...item, ...updatedMap.get(itemId) } : item;
        })
      );
      setDraftAssignedBranchesByUserId((prev) => {
        const next = { ...prev };
        savedUsers.forEach((entry) => delete next[entry.uid]);
        return next;
      });
      invalidateGetCache("/users");
      invalidateGetCache("/page-permissions");
    }

    return savedUsers;
  };

  const handleSaveUserBranches = async (userId) => {
    const uid = String(userId || "").trim();
    if (!uid || !draftAssignedBranchesByUserId[uid] || saving) return;

    setSaving(true);
    setMessage(null);
    try {
      const savedList = await saveBranchAssignmentsForUsers([uid]);
      const targetName = getUserLabel(savedList[0]?.user || usersById.get(uid));
      setOpenScopePopover("");
      setMessage({ type: "success", text: `Branch assignments saved for ${targetName}.` });
    } catch (error) {
      console.error("Failed to save branch assignment:", error);
      setMessage({
        type: "error",
        text: error.response?.data?.error || error.response?.data?.message || error.message || "Unable to update branch assignment.",
      });
    } finally {
      setSaving(false);
    }
  };

  const saveSinglePageToServer = async (pageToSave) => {
    const payload = buildSavePayloadFromPage(pageToSave);
    const hubPages = getHubPages(pageToSave);
    const otherHubPages = (hubPages || []).filter((item) => item.pageKey !== pageToSave.pageKey);

    const res = await axios.put(`/page-permissions/${pageToSave.pageKey}`, payload);
    const updatedPage = normalizePage({ ...(res.data?.page || pageToSave), _detailsLoaded: true });
    const updatedPages = [updatedPage];

    for (const hubPage of otherHubPages) {
      const hubRes = await axios.put(`/page-permissions/${hubPage.pageKey}`, payload);
      updatedPages.push(normalizePage({ ...(hubRes.data?.page || hubPage), _detailsLoaded: true }));
    }
    return updatedPages;
  };

  const handleSavePages = async (targetKeys = null) => {
    const isScopedSave = Array.isArray(targetKeys) && targetKeys.length > 0;
    const keysToSave = isScopedSave
      ? targetKeys.filter((key) => Boolean(draftPagesByKey[key]))
      : dirtyPageKeys;
    const branchUsersToSave = isScopedSave ? [] : dirtyBranchUserIds;

    if ((!keysToSave.length && !branchUsersToSave.length) || saving) {
      if (!keysToSave.length && !branchUsersToSave.length) {
        setMessage({ type: "success", text: "All permissions and branch assignments are already up to date." });
      }
      return;
    }

    setSaving(true);
    setMessage(null);
    try {
      const allUpdated = [];
      for (const key of keysToSave) {
        const draftPage = draftPagesByKey[key];
        if (!draftPage) continue;
        const savedList = await saveSinglePageToServer(draftPage);
        allUpdated.push(...savedList);
      }

      if (allUpdated.length) {
        invalidateGetCache("/page-permissions");
        allUpdated.forEach((page) => invalidatePagePermissionCache(page.path));
        window.dispatchEvent(new Event("ciis:page-permissions-refresh"));

        const updatedByKey = new Map(allUpdated.map((page) => [page.pageKey, page]));
        setPages((prev) =>
          prev.map((page) => (updatedByKey.has(page.pageKey) ? { ...page, ...updatedByKey.get(page.pageKey) } : page))
        );
        setDraftPagesByKey((prev) => {
          const next = { ...prev };
          keysToSave.forEach((key) => delete next[key]);
          return next;
        });
      }

      const savedBranches = branchUsersToSave.length
        ? await saveBranchAssignmentsForUsers(branchUsersToSave)
        : [];

      const updatedByKey = new Map(allUpdated.map((page) => [page.pageKey, page]));
      if (keysToSave.length && savedBranches.length) {
        setMessage({
          type: "success",
          text: `Saved ${keysToSave.length} page(s) and branch assignments for ${savedBranches.length} employee(s).`,
        });
      } else if (keysToSave.length) {
        setMessage({
          type: "success",
          text: keysToSave.length === 1
            ? `Permissions saved for ${getDisplayName(updatedByKey.get(keysToSave[0]) || draftPagesByKey[keysToSave[0]])}.`
            : `Saved permissions for ${keysToSave.length} pages successfully.`,
        });
      } else if (savedBranches.length) {
        setMessage({
          type: "success",
          text: savedBranches.length === 1
            ? `Branch assignments saved for ${getUserLabel(savedBranches[0]?.user)}.`
            : `Saved branch assignments for ${savedBranches.length} employees.`,
        });
      }
    } catch (error) {
      console.error("Failed to save changes:", error);
      setMessage({
        type: "error",
        text: error.response?.data?.error || error.response?.data?.message || error.message || "Unable to save changes.",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDiscardChanges = (targetKey = null) => {
    if (targetKey) {
      setDraftPagesByKey((prev) => {
        const next = { ...prev };
        delete next[targetKey];
        return next;
      });
      return;
    }
    setDraftPagesByKey({});
    setDraftAssignedBranchesByUserId({});
    setMessage(null);
  };

  const selectedEmployeeIdStr = getRecordId(selectedEmployee);
  const employeeGrantedCount = useMemo(() => {
    if (!selectedEmployeeIdStr) return 0;
    return visiblePages.filter((page) =>
      getPageAccessTypeOptions(page).some((opt) =>
        getPageUserIdsForAccessType(page, opt.value).includes(selectedEmployeeIdStr)
      )
    ).length;
  }, [selectedEmployeeIdStr, visiblePages]);

  if (loading) return <CIISLoader />;

  const selectedPageIsDirty = Boolean(selectedPage && draftPagesByKey[selectedPage.pageKey]);
  const employeeCoveragePct = visiblePages.length ? Math.round((employeeGrantedCount / visiblePages.length) * 100) : 0;

  return (
    <div className="pm-page">
      <div className="pm-shell">
        <header className="pm-hero-bar">
          <div className="pm-hero-brand">
            <div className="pm-hero-shield">
              <ShieldOutlined />
            </div>
            <div>
              <div className="pm-title-row">
                <h1 className="pm-title">Page Management</h1>
                <span className="pm-sync-pill">
                  <span className="pm-sync-dot" />
                  Synced with Sidebar Config
                </span>
              </div>
              <p className="pm-subtitle">
                Configure page-level permissions, outer user toggles &amp; branch/department scopes without popups.
              </p>
            </div>
          </div>

          <div className="pm-hero-actions">
            <div className="pm-mode-switcher" role="tablist" aria-label="Page management view mode">
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === "pages"}
                className={`pm-mode-btn ${viewMode === "pages" ? "is-active" : ""}`}
                onClick={() => setViewMode("pages")}
              >
                Pages View
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === "employee"}
                className={`pm-mode-btn ${viewMode === "employee" ? "is-active" : ""}`}
                onClick={() => setViewMode("employee")}
              >
                By Employee
              </button>
            </div>

            <button
              type="button"
              className="pm-primary-btn"
              onClick={() => handleSavePages()}
              disabled={saving || !totalDirtyCount}
            >
              {saving ? "Saving..." : "Save Changes"}
              {totalDirtyCount > 0 && (
                <span className="pm-btn-badge">{totalDirtyCount}</span>
              )}
            </button>
          </div>
        </header>

        {message && (
          <div className={`pm-message pm-message-${message.type}`}>
            <span>{message.text}</span>
            <button type="button" className="pm-msg-close" onClick={() => setMessage(null)} aria-label="Dismiss">
              <Close />
            </button>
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
                placeholder="Search pages by name or /ciisUser/ path..."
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
              <button type="button" className="pm-primary-btn pm-filter-btn">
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

        {viewMode === "pages" ? (
          <div className="pm-workbench">
            <div className="pm-bento-grid">
              {visiblePages.length ? (
                visiblePages.map((page) => {
                  const realPage = page._members ? page._members[0] : page;
                  const workingRealPage = draftPagesByKey[realPage.pageKey] || realPage;
                  const Icon = getPageTitleIcon(page.pageKey);
                  const tone = getPageIconTone(page);
                  const metrics = getPagePermissionMetric(workingRealPage);
                  const accessOptions = getPageAccessTypeOptions(workingRealPage);
                  const isSelected = page._memberIds
                    ? page._memberIds.includes(selectedPageKey)
                    : selectedPageKey === page.pageKey;
                  const isDirty = Boolean(draftPagesByKey[realPage.pageKey]);
                  const statusLabel = getPageStatusLabel(workingRealPage);
                  const rawViewUserIds = normalizeUserIds(workingRealPage.viewUsers);
                  const viewUserIds = users.length
                    ? rawViewUserIds.filter((uid) => usersById.has(uid))
                    : rawViewUserIds;

                  return (
                    <article
                      key={page.pageKey}
                      className={`pm-bento-card ${isSelected ? "is-selected" : ""}`}
                      onClick={() => {
                        setSelectedPageKey(realPage.pageKey);
                        setOpenScopePopover("");
                      }}
                    >
                      <div className="pm-bento-top">
                        <div className="pm-bento-id">
                          <span className={`pm-squircle pm-tone-${tone}`}>
                            <Icon />
                          </span>
                          <div className="pm-bento-titles">
                            <h3>
                              {page._hub ? getHubLabel(page._hub) : page.name}
                              {page._memberIds && (
                                <span className="pm-hub-pill">{page.hubPageCount} pages</span>
                              )}
                              {isDirty && <span className="pm-dirty-dot" title="Unsaved edits" />}
                            </h3>
                            <span className="pm-bento-path">{page.path}</span>
                          </div>
                        </div>

                        <span className={`pm-status-dot-pill ${statusLabel === "Active" ? "is-active" : "is-inactive"}`}>
                          <i />
                          {statusLabel}
                        </span>
                      </div>

                      <div className="pm-bento-metrics">
                        {accessOptions.slice(0, 4).map((opt) => (
                          <span key={opt.value} className={`pm-metric-chip pm-chip-${opt.value}`}>
                            {metrics[opt.value] || 0} {opt.label.split("/")[0].trim()}
                          </span>
                        ))}
                        {accessOptions.length > 4 && (
                          <span className="pm-metric-chip">+{accessOptions.length - 4} more</span>
                        )}
                      </div>

                      <div className="pm-bento-foot">
                        <div className="pm-avatar-stack">
                          {viewUserIds.slice(0, 3).map((uid) => {
                            const u = usersById.get(uid);
                            return (
                              <span
                                key={uid}
                                className="pm-av-sm"
                                style={{ background: getAvatarGradient(uid) }}
                                title={u ? getUserLabel(u) : uid}
                              >
                                {u ? getUserInitials(u) : "U"}
                              </span>
                            );
                          })}
                          <span className="pm-av-count">
                            {viewUserIds.length > 3
                              ? `+${viewUserIds.length - 3} users`
                              : viewUserIds.length
                                ? `${viewUserIds.length} ${viewUserIds.length === 1 ? "user" : "users"}`
                                : "No users"}
                          </span>
                        </div>

                        <div className="pm-bento-tags">
                          <span className="pm-scope-tag">{getPageAccessScopeLabel(workingRealPage)}</span>
                          <span className={`pm-pattern-pill pm-pattern-${getPermissionPatternTone(workingRealPage)}`}>
                            {getPermissionPatternLabel(workingRealPage)}
                          </span>
                        </div>
                      </div>
                    </article>
                  );
                })
              ) : (
                <div className="pm-empty-card">No pages found for the selected filters.</div>
              )}
            </div>

            <aside className="pm-inspector">
              {selectedPage ? (
                <>
                  <div className="pm-insp-head">
                    <div className="pm-insp-title-row">
                      <div>
                        <h2>{getDisplayName(selectedPage)}</h2>
                        <div className="pm-insp-path">
                          {selectedPage.path} · Live Outer Toggles
                          {getHubPages(selectedPage)?.length > 1 && ` (${getHubPages(selectedPage).length} hub pages)`}
                        </div>
                      </div>
                      <span className={`pm-pattern-pill pm-pattern-${getPermissionPatternTone(selectedPage)}`}>
                        {getPermissionPatternLabel(selectedPage)}
                      </span>
                    </div>

                    <div className="pm-insp-roles">
                      <span className="pm-insp-roles-label">Sidebar Roles:</span>
                      {selectedPageRoleNames.length && !isAssetManagementPage ? (
                        selectedPageRoleNames.map((roleName) => (
                          <span key={roleName} className="pm-role-pill">{roleName}</span>
                        ))
                      ) : (
                        <span className="pm-role-pill">All Roles</span>
                      )}
                      {isRoleScopedPage && (
                        <label className="pm-show-all-check">
                          <input
                            type="checkbox"
                            checked={showAllRoles}
                            onChange={(event) => setShowAllRoles(event.target.checked)}
                          />
                          Show all
                        </label>
                      )}
                    </div>

                    <div className="pm-insp-search">
                      <Search />
                      <input
                        type="search"
                        placeholder="Search eligible users..."
                        value={userSearch}
                        onChange={(event) => setUserSearch(event.target.value)}
                      />
                    </div>
                  </div>

                  <div className="pm-insp-body" onScroll={() => openScopePopover && setOpenScopePopover("")}>
                    {detailLoadingKey === selectedPage.pageKey ? (
                      <div className="pm-empty-row">Loading user permissions...</div>
                    ) : inspectorUsers.length ? (
                      inspectorUsers.map((user) => {
                        const uid = getRecordId(user);
                        const accessOptions = getPageAccessTypeOptions(selectedPage);
                        const hasView = getPageUserIdsForAccessType(selectedPage, "view").includes(uid);
                        const hasAnyAccess = accessOptions.some((opt) =>
                          getPageUserIdsForAccessType(selectedPage, opt.value).includes(uid)
                        );
                        const scope = getUserPageScope(selectedPage, uid);

                        return (
                          <div key={uid} className={`pm-user-toggle-card ${hasAnyAccess ? "is-granted" : ""}`}>
                            <div className="pm-utc-top">
                              <div className="pm-utc-person">
                                <span className="pm-av-md" style={{ background: getAvatarGradient(uid) }}>
                                  {getUserInitials(user)}
                                </span>
                                <div className="pm-utc-meta">
                                  <div className="pm-utc-name">
                                    <strong>{getUserLabel(user)}</strong>
                                    <span className="pm-utc-role">{getUserDisplayRole(user)}</span>
                                  </div>
                                  <span className="pm-utc-sub">
                                    {getUserBranchName(user)}{user?.email ? ` · ${user.email}` : ""}
                                  </span>
                                </div>
                              </div>
                              <span className={`pm-grant-status ${hasAnyAccess ? "is-on" : ""}`}>
                                {hasAnyAccess ? "● Granted" : "No Access"}
                              </span>
                            </div>

                            <div className="pm-utc-toggles">
                              {accessOptions.map((option) => {
                                const enabled = getPageUserIdsForAccessType(selectedPage, option.value).includes(uid);
                                return (
                                  <OuterTogglePill
                                    key={option.value}
                                    label={option.label}
                                    checked={enabled}
                                    colorClass={getToggleColorClass(option.value)}
                                    onToggle={() => handleToggleUserAction(selectedPage, uid, option.value)}
                                  />
                                );
                              })}
                            </div>

                            {hasView && (
                              <div className="pm-utc-scope">
                                <span className="pm-scope-label">Scope</span>
                                <ScopeChipGroup
                                  popoverKey={`insp:${selectedPage.pageKey}:${uid}`}
                                  openPopoverKey={openScopePopover}
                                  setOpenPopoverKey={setOpenScopePopover}
                                  scope={scope}
                                  branches={branches}
                                  departments={departments}
                                  onToggleScope={(field, value) => handleUpdateUserScope(selectedPage, uid, field, value)}
                                />
                              </div>
                            )}
                          </div>
                        );
                      })
                    ) : (
                      <div className="pm-empty-row">No eligible users match your search.</div>
                    )}
                  </div>

                  <div className="pm-insp-foot">
                    <span className="pm-insp-hint">Any non-View toggle auto-enables View</span>
                    <div className="pm-insp-foot-btns">
                      {selectedPageIsDirty && (
                        <button
                          type="button"
                          className="pm-outline-btn pm-btn-sm"
                          onClick={() => handleDiscardChanges(selectedPage.pageKey)}
                          disabled={saving}
                        >
                          Discard
                        </button>
                      )}
                      <button
                        type="button"
                        className="pm-primary-btn pm-btn-sm"
                        onClick={() => handleSavePages([selectedPage.pageKey])}
                        disabled={saving || !selectedPageIsDirty}
                      >
                        {saving ? "Saving..." : `Save ${getDisplayName(selectedPage)}`}
                      </button>
                    </div>
                  </div>
                </>
              ) : (
                <div className="pm-empty-row">Select a page card to manage permissions.</div>
              )}
            </aside>
          </div>
        ) : (
          <div className="pm-employee-view">
            <section className="pm-emp-hero">
              <div className="pm-emp-hero-left">
                <div
                  className="pm-av-lg"
                  style={{ background: getAvatarGradient(selectedEmployeeIdStr || "default") }}
                >
                  {selectedEmployee ? getUserInitials(selectedEmployee) : "U"}
                </div>
                <div className="pm-emp-meta">
                  <div className="pm-emp-name-row" ref={pickerRef}>
                    <h2>{selectedEmployee ? getUserLabel(selectedEmployee) : "Select Employee"}</h2>
                    {selectedEmployee && (
                      <span className="pm-emp-role-badge">{getUserDisplayRole(selectedEmployee)}</span>
                    )}
                    <button
                      type="button"
                      className="pm-switch-emp-btn"
                      onClick={() => {
                        setEmployeePickerOpen((prev) => !prev);
                        setEmployeePickerSearch("");
                      }}
                    >
                      Switch Employee <ChevronDownIcon />
                    </button>

                    {employeePickerOpen && (
                      <div className="pm-emp-dropdown">
                        <div className="pm-emp-dropdown-search">
                          <Search />
                          <input
                            type="search"
                            placeholder="Search employee..."
                            value={employeePickerSearch}
                            onChange={(event) => setEmployeePickerSearch(event.target.value)}
                            autoFocus
                          />
                        </div>
                        <div className="pm-emp-dropdown-list">
                          {pickerFilteredUsers.map((u) => {
                            const uid = getRecordId(u);
                            const active = uid === selectedEmployeeIdStr;
                            return (
                              <button
                                key={uid}
                                type="button"
                                className={`pm-emp-dropdown-item ${active ? "is-active" : ""}`}
                                onClick={() => {
                                  setSelectedEmployeeId(uid);
                                  setEmployeePickerOpen(false);
                                }}
                              >
                                <span className="pm-av-sm" style={{ background: getAvatarGradient(uid), marginLeft: 0 }}>
                                  {getUserInitials(u)}
                                </span>
                                <div className="pm-emp-dropdown-copy">
                                  <strong>{getUserLabel(u)}</strong>
                                  <span>{getUserDisplayRole(u)} · {getUserBranchName(u)}</span>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                  {selectedEmployee && (
                    <div className="pm-emp-sub-row">
                      <span className="pm-emp-email">
                        {selectedEmployee.email || ""}
                        {selectedEmployee.department?.name ? ` · Dept: ${selectedEmployee.department.name}` : ""}
                      </span>
                      <BranchAssignChip
                        popoverKey={`emp-assign:${selectedEmployeeIdStr}`}
                        openPopoverKey={openScopePopover}
                        setOpenPopoverKey={setOpenScopePopover}
                        user={selectedEmployee}
                        assignedBranchIds={getUserEffectiveBranchIds(selectedEmployee)}
                        primaryBranchId={getUserEffectivePrimaryBranchId(selectedEmployee)}
                        branches={branches}
                        branchSummaryLabel={getUserBranchesDetailedLabel(selectedEmployee)}
                        isDirty={Boolean(draftAssignedBranchesByUserId[selectedEmployeeIdStr])}
                        saving={saving}
                        onToggleBranch={(branchId) => handleToggleEmployeeBranch(selectedEmployee, branchId)}
                        onSaveBranches={() => handleSaveUserBranches(selectedEmployeeIdStr)}
                        onResetBranches={() => handleResetEmployeeBranches(selectedEmployeeIdStr)}
                      />
                    </div>
                  )}
                </div>
              </div>

              <div className="pm-emp-hero-right">
                <div className="pm-coverage-box">
                  <div className="pm-coverage-label">
                    Pages Granted: <strong>{employeeGrantedCount} / {visiblePages.length}</strong>
                  </div>
                  <div className="pm-prog-track">
                    <div className="pm-prog-fill" style={{ width: `${employeeCoveragePct}%` }} />
                  </div>
                </div>
                <button
                  type="button"
                  className="pm-outline-btn"
                  onClick={handleEnableAllViewForEmployee}
                  disabled={!selectedEmployee || saving}
                >
                  Enable All View
                </button>
                <button
                  type="button"
                  className="pm-primary-btn"
                  onClick={() => handleSavePages()}
                  disabled={saving || !totalDirtyCount}
                >
                  {saving ? "Saving..." : `Save ${selectedEmployee ? getUserLabel(selectedEmployee).split(" ")[0] : "Employee"}'s Access`}
                </button>
              </div>
            </section>

            <div className="pm-emp-matrix-list" onScroll={() => openScopePopover && setOpenScopePopover("")}>
              {visiblePages.length ? (
                visiblePages.map((page) => {
                  const realPage = page._members ? page._members[0] : page;
                  const workingPage = draftPagesByKey[realPage.pageKey] || realPage;
                  const Icon = getPageTitleIcon(page.pageKey);
                  const tone = getPageIconTone(page);
                  const accessOptions = getPageAccessTypeOptions(workingPage);
                  const hasView = getPageUserIdsForAccessType(workingPage, "view").includes(selectedEmployeeIdStr);
                  const hasAnyAccess = accessOptions.some((opt) =>
                    getPageUserIdsForAccessType(workingPage, opt.value).includes(selectedEmployeeIdStr)
                  );
                  const scope = getUserPageScope(workingPage, selectedEmployeeIdStr);
                  const isDirty = Boolean(draftPagesByKey[workingPage.pageKey]);

                  return (
                    <article key={page.pageKey} className={`pm-emp-page-card ${hasAnyAccess ? "is-active" : ""}`}>
                      <div className="pm-epc-id">
                        <span className={`pm-squircle pm-tone-${tone}`}>
                          <Icon />
                        </span>
                        <div className="pm-epc-titles">
                          <div className="pm-epc-name">
                            <strong>{page._hub ? getHubLabel(page._hub) : page.name}</strong>
                            {page._memberIds && <span className="pm-hub-pill">{page.hubPageCount} pages</span>}
                            {isDirty && <span className="pm-dirty-dot" title="Unsaved edits" />}
                          </div>
                          <div className="pm-epc-sub">
                            <span className="pm-bento-path">{page.path}</span>
                            <span className={`pm-pattern-pill pm-pattern-${getPermissionPatternTone(workingPage)}`}>
                              {getPermissionPatternLabel(workingPage)}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="pm-epc-toggles">
                        {accessOptions.map((option) => {
                          const enabled = getPageUserIdsForAccessType(workingPage, option.value).includes(selectedEmployeeIdStr);
                          return (
                            <OuterTogglePill
                              key={option.value}
                              label={option.label}
                              checked={enabled}
                              colorClass={getToggleColorClass(option.value)}
                              onToggle={() => handleToggleUserAction(workingPage, selectedEmployeeIdStr, option.value)}
                              disabled={!selectedEmployeeIdStr}
                            />
                          );
                        })}
                      </div>

                      <div className="pm-epc-scope">
                        <ScopeChipGroup
                          popoverKey={`emp:${workingPage.pageKey}:${selectedEmployeeIdStr}`}
                          openPopoverKey={openScopePopover}
                          setOpenPopoverKey={setOpenScopePopover}
                          scope={scope}
                          branches={branches}
                          departments={departments}
                          onToggleScope={(field, value) => handleUpdateUserScope(workingPage, selectedEmployeeIdStr, field, value)}
                          disabled={!hasView}
                        />
                      </div>

                      <div className="pm-epc-status">
                        <span className={`pm-status-dot-pill ${hasAnyAccess ? "is-active" : "is-inactive"}`}>
                          <i />
                          {hasAnyAccess ? "Active" : "Off"}
                        </span>
                      </div>
                    </article>
                  );
                })
              ) : (
                <div className="pm-empty-card">No pages found for the selected filters.</div>
              )}
            </div>

            {totalDirtyCount > 0 && (
              <div className="pm-docked-footer">
                <span className="pm-docked-info">
                  <strong>
                    {dirtyPageKeys.length > 0 && `${dirtyPageKeys.length} unsaved ${dirtyPageKeys.length === 1 ? "page" : "pages"}`}
                    {dirtyPageKeys.length > 0 && dirtyBranchUserIds.length > 0 && " · "}
                    {dirtyBranchUserIds.length > 0 && `${dirtyBranchUserIds.length} branch ${dirtyBranchUserIds.length === 1 ? "assignment" : "assignments"}`}
                  </strong>{" "}
                  · Any non-View toggle auto-enables View
                </span>
                <div className="pm-docked-btns">
                  <button type="button" className="pm-outline-btn" onClick={() => handleDiscardChanges()} disabled={saving}>
                    Discard
                  </button>
                  <button type="button" className="pm-primary-btn" onClick={() => handleSavePages()} disabled={saving}>
                    {saving ? "Saving..." : "Save Changes"}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default PageManagement;
