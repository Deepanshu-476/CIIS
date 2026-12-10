import { accountStorage } from '../../utils/authSession';
import { canonicalAssetPageKey } from '../../utils/assetPageKey';
import React, { useEffect, useMemo, useState } from "react";
import { Alert, Box, Chip, CircularProgress, Grid, LinearProgress, Stack } from "@mui/material";
import {
  Add as AddIcon,
  ArrowBack as ArrowBackIcon,
  Apps as AppsIcon,
  CheckCircle as CheckCircleIcon,
  EventAvailable as EventAvailableIcon,
  Payments as PaymentsIcon,
  Search as SearchIcon,
  WorkspacePremium as PlanIcon,
} from "@mui/icons-material";
import axiosInstance from "../../utils/axiosConfig";
import { CRM_PAGES } from "../../config/crmPages";
import { TELECALLER_PAGES } from "../../crm/telecaller/telecallerPages";
import { collapseToCrmHubs, expandAllowedPagesWithCrmHubs, getHubSelectionState } from "../../config/crmHubGroups";
import "./JobRoleManagement.css";
import "./PlanManagement.css";

const APP_ROUTES = [
  { id: "user-dashboard", path: "user-dashboard", name: "Dashboard", category: "main" },
  { id: "attendance", path: "attendance", name: "My Attendance", category: "main" },
  { id: "my-leaves", path: "my-leaves", name: "My Leaves", category: "main" },
  { id: "my-assets", path: "my-assets", name: "My Assets", category: "main" },
  { id: "profile", path: "profile", name: "My Details", category: "main" },
  { id: "change-password", path: "change-password", name: "Change Password", category: "main" },
  { id: "emp-details", path: "emp-details", name: "Employee Details", category: "administration" },
  { id: "emp-leaves", path: "emp-leaves", name: "Employee Leaves", category: "administration" },
  { id: "leave-policy", path: "leave-policy", name: "Leave Policy", category: "administration" },
  { id: "emp-assets", path: "emp-assets", name: "Employee Assets", category: "administration" },
  { id: "company-assets", path: "company-assets", name: "Asset Management", category: "administration" },
  { id: "holiday", path: "holiday", name: "Holiday", category: "administration" },
  { id: "user-activity", path: "user-activity", name: "Employee Activity", category: "administration" },
  { id: "emp-attendance", path: "emp-attendance", name: "Employee Attendance", category: "administration" },
  { id: "department", path: "department", name: "Department Management", category: "administration" },
  { id: "JobRoleManagement", path: "JobRoleManagement", name: "Job Role Management", category: "administration" },
  { id: "create-user", path: "create-user", name: "Create User", category: "administration" },
  { id: "register-request", path: "register-request", name: "Register Request", category: "administration" },
  { id: "SidebarManagement", path: "SidebarManagement", name: "Sidebar Management", category: "administration" },
  { id: "company-ai-settings", path: "company-ai-settings", name: "Company AI & Tokens", category: "administration" },
  { id: "manage-groups", path: "manage-groups", name: "Manage Groups", category: "administration" },
  { id: "task-management", path: "task-management", name: "Create Task", category: "tasks" },
  { id: "admin-task-create", path: "admin-task-create", name: "Admin Create Task", category: "tasks" },
  { id: "company-all-task", path: "company-all-task", name: "Company All Tasks", category: "tasks" },
  { id: "project", path: "project", name: "My Projects", category: "projects" },
  { id: "adminproject", path: "adminproject", name: "Manage Projects", category: "projects" },
  { id: "employee-meeting", path: "employee-meeting", name: "Employee Meeting", category: "meetings" },
  { id: "client-meeting", path: "client-meeting", name: "Client Meeting", category: "meetings" },
  { id: "admin-meeting", path: "admin-meeting", name: "Create Employee Meeting", category: "meetings" },
  { id: "emp-client", path: "emp-client", name: "Client Management", category: "clients" },
  { id: "client-plans", path: "client-plans", name: "Client Plans", category: "clients" },
  { id: "active-clients", path: "active-clients", name: "Active Clients", category: "clients" },
  { id: "client-dashboard", path: "client-dashboard", name: "Client Dashboard", category: "clients" },
  { id: "client-my-services", path: "client-my-services", name: "My Services", category: "clients" },
  { id: "client-tasks-updates", path: "client-tasks-updates", name: "Tasks & Updates", category: "clients" },
  { id: "client-marketplace", path: "client-marketplace", name: "Explore Services", category: "clients" },
  { id: "client-support-tickets", path: "client-support-tickets", name: "Meetings", category: "clients" },
  { id: "client-documents", path: "client-documents", name: "Documents", category: "clients" },
  { id: "client-payments", path: "client-payments", name: "Payments", category: "clients" },
  { id: "alert", path: "alert", name: "Alerts", category: "communication" },
  { id: "create-alert", path: "create-alert", name: "Create Alert", category: "communication" },
  { id: "chat", path: "chat", name: "Chat", category: "communication" },
  { id: "support-desk", path: "support-desk", name: "Support Desk", category: "communication" },
  { id: "bulk-email", path: "bulk-email", name: "Bulk Email", category: "communication" },
  { id: "support-operations", path: "support-operations", name: "Support Operations", category: "administration" },
  { id: "feedback-questionnaire", path: "feedback-questionnaire", name: "Feedback / Questionnaire", category: "administration" },
  { id: "salary-component", path: "salary-component", name: "Salary Component", category: "payroll" },
  { id: "salary-structure", path: "salary-structure", name: "Salary Structure", category: "payroll" },
  { id: "salary-assignment", path: "salary-assignment", name: "Employee Salary", category: "payroll" },
  { id: "assign-salary", path: "assign-salary", name: "Assign Salary", category: "payroll" },
  { id: "payroll-process", path: "payroll-process", name: "Payroll Process", category: "payroll" },
  { id: "payslip", path: "payslip", name: "Payslip", category: "payroll" },
  { id: "payroll-reports", path: "payroll-reports", name: "Payroll Reports", category: "payroll" },
  ...CRM_PAGES,
  ...TELECALLER_PAGES.map(page => ({
    ...page,
    path: page.path.replace(/^\/ciisUser\//, ""),
  })),
];

const SUPER_ADMIN_ROUTES = [
  { id: "company-details", path: "company-details", name: "Company Details", category: "management" },
  { id: "all-company", path: "all-company", name: "All Company", category: "owner" },
  { id: "CompanyAccessManagement", path: "CompanyAccessManagement", name: "Company Access", category: "owner" },
  { id: "department", path: "department", name: "Department", category: "management" },
  { id: "branch", path: "branch", name: "Manage Branches", category: "management" },
  { id: "JobRoleManagement", path: "JobRoleManagement", name: "Job Roles", category: "management" },
  { id: "create-user", path: "create-user", name: "Create User", category: "management" },
  { id: "company-assets", path: "company-assets", name: "Assets Management", category: "management" },
  { id: "SidebarManagement", path: "SidebarManagement", name: "Sidebar Management", category: "management" },
  { id: "page-management", path: "page-management", name: "Page Management", category: "management" },
  { id: "plans", path: "plans", name: "Plans", category: "owner" },
  { id: "ai-management", path: "ai-management", name: "AI Management", category: "owner" },
  { id: "email-settings", path: "email-settings", name: "Email Settings", category: "owner" },
  { id: "marketing-ads-settings", path: "marketing-ads-settings", name: "Marketing Ads Settings", category: "owner" },
  { id: "app-version-control", path: "app-version-control", name: "App Version", category: "owner" },
  { id: "support-operations", path: "support-operations", name: "Support Operations", category: "management" },
  { id: "feedback-questionnaire", path: "feedback-questionnaire", name: "Feedback / Questionnaire", category: "management" },
  { id: "leave-policy", path: "leave-policy", name: "Leave Policy", category: "management" },
  { id: "demo-requests", path: "demo-requests", name: "Demo Requests", category: "owner" },
  { id: "holiday", path: "holiday", name: "Holiday", category: "management" },
  { id: "settings", path: "settings", name: "Settings", category: "management" },
];

const categoryNames = {
  main: "Main",
  administration: "Administration",
  tasks: "Tasks",
  projects: "Projects",
  meetings: "Meetings",
  clients: "Clients",
  communication: "Communication",
  payroll: "Payroll",
  "admin-crm": "Admin CRM",
  "admin-telecaller": "Telecaller CRM",
  management: "Super Admin Management",
  owner: "Owner Only",
};

// What the page picker shows: CRM pages folded into their sidebar hubs.
const PLAN_PAGE_ITEMS = collapseToCrmHubs(APP_ROUTES);

// Items of the picker a plan opens. Any page of a CRM hub opens the whole hub,
// so a hub counts once.
const countPlanPageItems = (allowedPages = []) => {
  const selected = Array.isArray(allowedPages) ? allowedPages : [];
  return PLAN_PAGE_ITEMS.filter(item => (
    item._memberIds ? getHubSelectionState(item, selected) !== "none" : selected.includes(item.id)
  )).length;
};

const emptyForm = {
  name: "",
  price: "",
  durationDays: 30,
  description: "",
  featuresText: "",
  aiApiKeySource: "platform",
  aiDailyTokenLimit: 25000,
  aiDailyCallLimit: 32,
  aiDailySttLimit: 100,
  allowedPages: [],
  allowedSuperAdminPages: [],
  isActive: true,
};

const getStoredAdminId = () => {
  try {
    const raw = accountStorage.getItem("superAdmin") || accountStorage.getItem("user");
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed?._id || parsed?.id || null;
  } catch {
    return null;
  }
};

export default function PlanManagement() {
  const [plans, setPlans] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState(null);
  const [showPlanForm, setShowPlanForm] = useState(false);

  const selectedPageCount = countPlanPageItems(form.allowedPages);
  const selectedPercent = PLAN_PAGE_ITEMS.length
    ? Math.round((selectedPageCount / PLAN_PAGE_ITEMS.length) * 100)
    : 0;
  const selectedSuperAdminPercent = SUPER_ADMIN_ROUTES.length
    ? Math.round((form.allowedSuperAdminPages.length / SUPER_ADMIN_ROUTES.length) * 100)
    : 0;

  const groupedRoutes = useMemo(() => {
    const cleanSearch = search.trim().toLowerCase();
    // CRM pages show as their hubs (same as the sidebar); each hub keeps its page ids.
    return collapseToCrmHubs(APP_ROUTES).filter(route => {
      if (!cleanSearch) return true;
      const memberText = (route._members || []).map(member => `${member.name} ${member.path}`).join(" ");
      return `${route.name} ${route.path} ${route.category} ${memberText}`.toLowerCase().includes(cleanSearch);
    }).reduce((groups, route) => {
      if (!groups[route.category]) groups[route.category] = [];
      groups[route.category].push(route);
      return groups;
    }, {});
  }, [search]);

  const groupedSuperAdminRoutes = useMemo(() => {
    const cleanSearch = search.trim().toLowerCase();
    return SUPER_ADMIN_ROUTES.filter(route => {
      if (!cleanSearch) return true;
      return `${route.name} ${route.path} ${route.category}`.toLowerCase().includes(cleanSearch);
    }).reduce((groups, route) => {
      if (!groups[route.category]) groups[route.category] = [];
      groups[route.category].push(route);
      return groups;
    }, {});
  }, [search]);

  const fetchPlans = async () => {
    setLoading(true);
    try {
      const response = await axiosInstance.get("/plans?includeInactive=true");
      setPlans(response.data?.plans || []);
    } catch (error) {
      setNotice({ severity: "error", message: error.response?.data?.message || "Failed to load plans" });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPlans();
  }, []);

  const updateForm = (key, value) => setForm(prev => ({ ...prev, [key]: value }));

  const togglePage = pageId => {
    setForm(prev => ({
      ...prev,
      allowedPages: prev.allowedPages.includes(pageId)
        ? prev.allowedPages.filter(id => id !== pageId)
        : [...prev.allowedPages, pageId],
    }));
  };

  const toggleCategory = routes => {
    const ids = routes.flatMap(route => route._memberIds || [route.id]);
    const allSelected = ids.every(id => form.allowedPages.includes(id));
    setForm(prev => ({
      ...prev,
      allowedPages: allSelected
        ? prev.allowedPages.filter(id => !ids.includes(id))
        : [...new Set([...prev.allowedPages, ...ids])],
    }));
  };

  const toggleSuperAdminPage = pageId => {
    setForm(prev => ({
      ...prev,
      allowedSuperAdminPages: prev.allowedSuperAdminPages.includes(pageId)
        ? prev.allowedSuperAdminPages.filter(id => id !== pageId)
        : [...new Set([...prev.allowedSuperAdminPages, pageId])],
    }));
  };

  const toggleSuperAdminCategory = routes => {
    const ids = routes.map(route => route.id);
    const allSelected = ids.every(id => form.allowedSuperAdminPages.includes(id));
    setForm(prev => ({
      ...prev,
      allowedSuperAdminPages: allSelected
        ? prev.allowedSuperAdminPages.filter(id => !ids.includes(id))
        : [...new Set([...prev.allowedSuperAdminPages, ...ids])],
    }));
  };

  const updateAiTokens = (tokens) => {
    const num = Math.max(0, parseInt(tokens, 10) || 0);
    const approxCalls = Math.max(1, Math.round(num / 780));
    setForm(prev => ({
      ...prev,
      aiDailyTokenLimit: tokens,
      aiDailyCallLimit: approxCalls,
    }));
  };

  const editPlan = plan => {
    setEditingId(plan._id);
    const tokenLim = plan.aiDailyTokenLimit ?? 25000;
    const callLim = plan.aiDailyCallLimit ?? Math.max(1, Math.round(tokenLim / 780));
    const sttLim = plan.aiDailySttLimit ?? 100;
    setForm({
      name: plan.name || "",
      price: plan.price ?? "",
      durationDays: plan.durationDays || 30,
      description: plan.description || "",
      featuresText: Array.isArray(plan.features) ? plan.features.join("\n") : "",
      aiApiKeySource: plan.aiApiKeySource === "client" ? "client" : "platform",
      aiDailyTokenLimit: tokenLim,
      aiDailyCallLimit: callLim,
      aiDailySttLimit: sttLim,
      // One page of a CRM hub opens the whole hub, so older plans load with the full hub.
      allowedPages: Array.isArray(plan.allowedPages)
        ? expandAllowedPagesWithCrmHubs([...new Set(plan.allowedPages.map(canonicalAssetPageKey))])
        : [],
      allowedSuperAdminPages: Array.isArray(plan.allowedSuperAdminPages) ? plan.allowedSuperAdminPages : [],
      isActive: plan.isActive !== false,
    });
    setShowPlanForm(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const resetForm = () => {
    setEditingId("");
    setForm(emptyForm);
    setSearch("");
    setShowPlanForm(false);
  };

  const openCreatePlan = () => {
    setEditingId("");
    setForm(emptyForm);
    setSearch("");
    setShowPlanForm(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const savePlan = async event => {
    event.preventDefault();
    if (!form.name.trim()) {
      setNotice({ severity: "warning", message: "Plan name is required." });
      return;
    }
    if (!form.allowedPages.length) {
      setNotice({ severity: "warning", message: "Select at least one page for this plan." });
      return;
    }
    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        price: Number(form.price || 0),
        durationDays: Number(form.durationDays || 1),
        description: form.description.trim(),
        features: form.featuresText.split("\n").map(item => item.trim()).filter(Boolean),
        aiApiKeySource: form.aiApiKeySource === "client" ? "client" : "platform",
        aiDailyTokenLimit: Number(form.aiDailyTokenLimit || 25000),
        aiDailyCallLimit: Number(form.aiDailyCallLimit || Math.max(1, Math.round(Number(form.aiDailyTokenLimit || 25000) / 780))),
        aiDailySttLimit: Number(form.aiDailySttLimit || 100),
        allowedPages: form.allowedPages,
        allowedSuperAdminPages: form.allowedSuperAdminPages,
        isActive: form.isActive,
        createdBy: getStoredAdminId(),
        updatedBy: getStoredAdminId(),
      };

      const response = editingId
        ? await axiosInstance.put(`/plans/${editingId}`, payload)
        : await axiosInstance.post("/plans", payload);

      setNotice({ severity: "success", message: response.data?.message || "Plan saved successfully." });
      resetForm();
      fetchPlans();
    } catch (error) {
      setNotice({ severity: "error", message: error.response?.data?.message || "Failed to save plan" });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="JobRoleManagement-container">
        <Box sx={{ minHeight: 360, display: "grid", placeItems: "center" }}>
          <CircularProgress />
        </Box>
      </div>
    );
  }

  return (
    <div className="JobRoleManagement-container">
      {notice && !showPlanForm && (
        <Alert severity={notice.severity} sx={{ mb: 2 }} onClose={() => setNotice(null)}>
          {notice.message}
        </Alert>
      )}

      {!showPlanForm && <>
      <div className="PlanManagement-hero">
        <div>
          <span className="PlanManagement-eyebrow">Subscription Management</span>
          <h1>Plans</h1>
          <p>Create packages, configure page access and manage existing subscription plans.</p>
        </div>
        <button type="button" className="PlanManagement-create-btn" onClick={openCreatePlan}>
          <AddIcon fontSize="small" />
          Create Plan
        </button>
      </div>

      <div className="JobRoleManagement-stats-grid">
        {[
          { label: "Plans", value: plans.length, chip: "Total", icon: <PlanIcon />, color: "JobRoleManagement-stat-blue" },
          { label: "Active Plans", value: plans.filter(plan => plan.isActive).length, chip: "Live", icon: <CheckCircleIcon />, color: "JobRoleManagement-stat-green" },
          { label: "Selected Pages", value: selectedPageCount, chip: `${selectedPercent}%`, icon: <AppsIcon />, color: "JobRoleManagement-stat-red" },
          { label: "Available Pages", value: PLAN_PAGE_ITEMS.length, chip: "Routes", icon: <EventAvailableIcon />, color: "JobRoleManagement-stat-blue" },
        ].map(card => (
          <div className={`JobRoleManagement-stat-card ${card.color}`} key={card.label}>
            <div className="JobRoleManagement-stat-content">
              <div className="JobRoleManagement-stat-icon-box">
                <span className="JobRoleManagement-stat-icon">{card.icon}</span>
              </div>
              <div className="JobRoleManagement-stat-info">
                <span className="JobRoleManagement-stat-label">{card.label}</span>
                <div className="JobRoleManagement-stat-value-wrapper">
                  <span className="JobRoleManagement-stat-value">{card.value}</span>
                  <span className="JobRoleManagement-stat-chip">{card.chip}</span>
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>
      </>}

      {showPlanForm && <div className="PlanManagement-overlay">
      <div className="JobRoleManagement-paper PlanManagement-dialog">
        <div className="JobRoleManagement-header">
          <div className="JobRoleManagement-header-left">
            <div className="JobRoleManagement-header-icon-box">
              <PlanIcon className="JobRoleManagement-header-icon" />
            </div>
            <div>
              <h2 className="JobRoleManagement-header-title">{editingId ? "Edit Plan" : "Create Plan"}</h2>
              <div className="JobRoleManagement-user-info">
                <span className="JobRoleManagement-user-chip JobRoleManagement-chip-primary">
                  Price, days, features and page access
                </span>
              </div>
            </div>
          </div>
          <button type="button" className="JobRoleManagement-btn-outline PlanManagement-back-btn" onClick={resetForm}>
            <ArrowBackIcon fontSize="small" /> Back to Plans
          </button>
        </div>

        <form className="PlanManagement-form" onSubmit={savePlan}>
          <div className="PlanManagement-form-body">
          <Grid container spacing={2}>
            <Grid item xs={12} md={4}>
              <div className="JobRoleManagement-form-group">
                <label className="JobRoleManagement-form-label">Plan name</label>
                <input className="JobRoleManagement-form-input" value={form.name} onChange={event => updateForm("name", event.target.value)} />
              </div>
            </Grid>
            <Grid item xs={12} sm={6} md={2}>
              <div className="JobRoleManagement-form-group">
                <label className="JobRoleManagement-form-label">Price</label>
                <input type="number" min="0" className="JobRoleManagement-form-input" value={form.price} onChange={event => updateForm("price", event.target.value)} />
              </div>
            </Grid>
            <Grid item xs={12} sm={6} md={2}>
              <div className="JobRoleManagement-form-group">
                <label className="JobRoleManagement-form-label">Days</label>
                <input type="number" min="1" className="JobRoleManagement-form-input" value={form.durationDays} onChange={event => updateForm("durationDays", event.target.value)} />
              </div>
            </Grid>
            <Grid item xs={12} md={4}>
              <div className="JobRoleManagement-form-group">
                <label className="JobRoleManagement-form-label">Description</label>
                <input className="JobRoleManagement-form-input" value={form.description} onChange={event => updateForm("description", event.target.value)} />
              </div>
            </Grid>
            <Grid item xs={12} sm={6} md={form.aiApiKeySource === "client" ? 12 : 3}>
              <div className="JobRoleManagement-form-group">
                <label className="JobRoleManagement-form-label">Using API</label>
                <select
                  className="JobRoleManagement-form-input"
                  value={form.aiApiKeySource}
                  onChange={event => updateForm("aiApiKeySource", event.target.value)}
                >
                  <option value="platform">Our Own API</option>
                  <option value="client">User API</option>
                </select>
              </div>
            </Grid>

            {form.aiApiKeySource === "client" ? (
              <Grid item xs={12}>
                <div style={{
                  padding: "12px 16px",
                  borderRadius: "8px",
                  backgroundColor: "#eff6ff",
                  border: "1px solid #bfdbfe",
                  color: "#1e40af",
                  fontSize: "13px",
                  display: "flex",
                  alignItems: "center",
                  gap: "8px"
                }}>
                  <span style={{ fontSize: "18px" }}>🔑</span>
                  <span>
                    <strong>User API Mode Active:</strong> The company will use their own Groq API key. Exactly <strong>0 platform tokens</strong> will be consumed from our account.
                  </span>
                </div>
              </Grid>
            ) : (
              <>
                <Grid item xs={12} sm={6} md={3}>
                  <div className="JobRoleManagement-form-group">
                    <label className="JobRoleManagement-form-label" style={{ display: "flex", justifyContent: "space-between" }}>
                      <span>Daily AI Tokens / User</span>
                      <span style={{ fontSize: "11px", color: "#1976d2", fontWeight: 600 }}>
                        ⚡ ~{Math.max(1, Math.round(Number(form.aiDailyTokenLimit || 25000) / 780))} Requests/day
                      </span>
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="1000"
                      className="JobRoleManagement-form-input"
                      placeholder="e.g. 25000"
                      value={form.aiDailyTokenLimit}
                      onChange={event => updateAiTokens(event.target.value)}
                    />
                  </div>
                </Grid>
                <Grid item xs={12} sm={6} md={3}>
                  <div className="JobRoleManagement-form-group">
                    <label className="JobRoleManagement-form-label">
                      Daily AI Requests / User (Call Limit)
                    </label>
                    <input
                      type="number"
                      min="0"
                      className="JobRoleManagement-form-input"
                      placeholder="e.g. 35"
                      value={form.aiDailyCallLimit}
                      onChange={event => updateForm("aiDailyCallLimit", event.target.value)}
                    />
                  </div>
                </Grid>
                <Grid item xs={12} sm={6} md={3}>
                  <div className="JobRoleManagement-form-group">
                    <label className="JobRoleManagement-form-label">
                      Daily Voice / STT Notes
                    </label>
                    <input
                      type="number"
                      min="0"
                      className="JobRoleManagement-form-input"
                      placeholder="e.g. 100"
                      value={form.aiDailySttLimit}
                      onChange={event => updateForm("aiDailySttLimit", event.target.value)}
                    />
                  </div>
                </Grid>
              </>
            )}
            <Grid item xs={12}>
              <div className="JobRoleManagement-form-group">
                <label className="JobRoleManagement-form-label">What will company get?</label>
                <textarea
                  className="JobRoleManagement-form-input"
                  rows={3}
                  placeholder="One feature per line"
                  value={form.featuresText}
                  onChange={event => updateForm("featuresText", event.target.value)}
                />
              </div>
            </Grid>
          </Grid>

          <div className="JobRoleManagement-info-banner">
            <AppsIcon className="JobRoleManagement-info-icon" />
            <div style={{ width: "100%" }}>
              <div className="JobRoleManagement-info-title">
                {selectedPageCount} of {PLAN_PAGE_ITEMS.length} employee pages selected (each CRM hub counts as one). Company users will see only these pages after choosing this plan.
              </div>
              <LinearProgress variant="determinate" value={selectedPercent} sx={{ height: 7, mt: 1, borderRadius: 99, bgcolor: "#d7e9fb" }} />
            </div>
          </div>

          <div className="JobRoleManagement-header" style={{ paddingInline: 0 }}>
            <div className="JobRoleManagement-search-container">
              <SearchIcon className="JobRoleManagement-search-icon" />
              <input className="JobRoleManagement-search-input" placeholder="Search pages..." value={search} onChange={event => setSearch(event.target.value)} />
            </div>
            <div className="JobRoleManagement-header-actions">
              <button type="button" className="JobRoleManagement-btn-outline" onClick={() => updateForm("allowedPages", APP_ROUTES.map(route => route.id))}>Select All</button>
              <button type="button" className="JobRoleManagement-btn-secondary" onClick={() => updateForm("allowedPages", [])}>Clear</button>
            </div>
          </div>

          <Stack spacing={2}>
            {Object.entries(groupedRoutes).map(([category, routes]) => {
              const selectedCount = routes.filter(route => (
                route._memberIds ? getHubSelectionState(route, form.allowedPages) === "all" : form.allowedPages.includes(route.id)
              )).length;
              return (
                <div className="JobRoleManagement-mobile-card" key={category}>
                  <div className="JobRoleManagement-mobile-card-content">
                    <div className="JobRoleManagement-mobile-card-header">
                      <div className="JobRoleManagement-mobile-card-title-section">
                        <div className="JobRoleManagement-mobile-card-title">{categoryNames[category] || category}</div>
                        <div className="JobRoleManagement-mobile-card-badges">
                          <span className="JobRoleManagement-mobile-card-badge JobRoleManagement-badge-primary">{selectedCount}/{routes.length} selected</span>
                        </div>
                      </div>
                      <button type="button" className="JobRoleManagement-btn-outline" onClick={() => toggleCategory(routes)}>
                        {selectedCount === routes.length ? "Deselect" : "Select"}
                      </button>
                    </div>
                    <Grid container spacing={1.2}>
                      {routes.map(route => {
                        const hubState = route._memberIds ? getHubSelectionState(route, form.allowedPages) : null;
                        const selected = hubState ? hubState === "all" : form.allowedPages.includes(route.id);
                        const partial = hubState === "some";
                        return (
                          <Grid item xs={12} sm={6} lg={4} key={route.id}>
                            <button type="button" className="JobRoleManagement-menu-item" onClick={() => (route._memberIds ? toggleCategory([route]) : togglePage(route.id))}>
                              <span className="JobRoleManagement-menu-icon">{selected ? <CheckCircleIcon fontSize="small" /> : <AppsIcon fontSize="small" />}</span>
                              <span className="JobRoleManagement-menu-text">
                                <span className="JobRoleManagement-menu-title">
                                  {route.name}
                                  {route._memberIds && (
                                    <span
                                      style={{
                                        marginLeft: 6,
                                        padding: "1px 7px",
                                        borderRadius: 999,
                                        background: partial ? "#fef3c7" : "#eef2ff",
                                        color: partial ? "#b45309" : "#4338ca",
                                        fontSize: 10,
                                        fontWeight: 700,
                                      }}
                                    >
                                      {partial
                                        ? `${route._memberIds.filter(id => form.allowedPages.includes(id)).length}/${route.hubPageCount} pages`
                                        : `${route.hubPageCount} ${route.hubPageCount === 1 ? "page" : "pages"}`}
                                    </span>
                                  )}
                                </span>
                                <span className="JobRoleManagement-menu-subtitle">{route._memberIds ? route.path : `/${route.path}`}</span>
                              </span>
                            </button>
                          </Grid>
                        );
                      })}
                    </Grid>
                  </div>
                </div>
              );
            })}
          </Stack>

          <div className="JobRoleManagement-info-banner" style={{ marginTop: 24 }}>
            <AppsIcon className="JobRoleManagement-info-icon" />
            <div style={{ width: "100%" }}>
              <div className="JobRoleManagement-info-title">
                {form.allowedSuperAdminPages.length} optional super admin pages selected. Module-only plans can leave this empty.
              </div>
              <LinearProgress variant="determinate" value={selectedSuperAdminPercent} sx={{ height: 7, mt: 1, borderRadius: 99, bgcolor: "#d7e9fb" }} />
            </div>
          </div>

          <div className="JobRoleManagement-header" style={{ paddingInline: 0 }}>
            <div>
              <h3 className="JobRoleManagement-header-title" style={{ fontSize: 18 }}>Super Admin Pages</h3>
              <p className="JobRoleManagement-description-text" style={{ margin: 0 }}>
                Demo Requests remains visible only for ashutoshrai130@gmail.com.
              </p>
            </div>
            <div className="JobRoleManagement-header-actions">
              <button type="button" className="JobRoleManagement-btn-outline" onClick={() => updateForm("allowedSuperAdminPages", SUPER_ADMIN_ROUTES.map(route => route.id))}>Select All</button>
              <button type="button" className="JobRoleManagement-btn-secondary" onClick={() => updateForm("allowedSuperAdminPages", [])}>Clear</button>
            </div>
          </div>

          <Stack spacing={2}>
            {Object.entries(groupedSuperAdminRoutes).map(([category, routes]) => {
              const selectedCount = routes.filter(route => form.allowedSuperAdminPages.includes(route.id)).length;
              return (
                <div className="JobRoleManagement-mobile-card" key={`super-${category}`}>
                  <div className="JobRoleManagement-mobile-card-content">
                    <div className="JobRoleManagement-mobile-card-header">
                      <div className="JobRoleManagement-mobile-card-title-section">
                        <div className="JobRoleManagement-mobile-card-title">{categoryNames[category] || category}</div>
                        <div className="JobRoleManagement-mobile-card-badges">
                          <span className="JobRoleManagement-mobile-card-badge JobRoleManagement-badge-primary">{selectedCount}/{routes.length} selected</span>
                        </div>
                      </div>
                      <button type="button" className="JobRoleManagement-btn-outline" onClick={() => toggleSuperAdminCategory(routes)}>
                        {selectedCount === routes.length ? "Deselect" : "Select"}
                      </button>
                    </div>
                    <Grid container spacing={1.2}>
                      {routes.map(route => {
                        const selected = form.allowedSuperAdminPages.includes(route.id);
                        return (
                          <Grid item xs={12} sm={6} lg={4} key={route.id}>
                            <button type="button" className="JobRoleManagement-menu-item" onClick={() => toggleSuperAdminPage(route.id)}>
                              <span className="JobRoleManagement-menu-icon">{selected ? <CheckCircleIcon fontSize="small" /> : <AppsIcon fontSize="small" />}</span>
                              <span className="JobRoleManagement-menu-text">
                                <span className="JobRoleManagement-menu-title">{route.name}</span>
                                <span className="JobRoleManagement-menu-subtitle">/Ciis-network/{route.path}</span>
                              </span>
                            </button>
                          </Grid>
                        );
                      })}
                    </Grid>
                  </div>
                </div>
              );
            })}
          </Stack>

          </div>

          {notice && (
            <Alert
              severity={notice.severity}
              className="PlanManagement-form-notice"
              onClose={() => setNotice(null)}
            >
              {notice.message}
            </Alert>
          )}

          <div className="JobRoleManagement-modal-footer">
            <div className="PlanManagement-status-control">
              <label className="JobRoleManagement-switch">
                <input type="checkbox" checked={form.isActive} onChange={event => updateForm("isActive", event.target.checked)} />
                <span className="JobRoleManagement-slider"></span>
              </label>
              <span className="JobRoleManagement-toggle-label">Plan is {form.isActive ? "Active" : "Inactive"}</span>
            </div>
            <div className="PlanManagement-footer-actions">
              <button type="button" className="JobRoleManagement-btn-outline" onClick={resetForm}>Cancel</button>
              <button className="JobRoleManagement-btn-primary" type="submit" disabled={saving}>
                {saving ? "Saving..." : editingId ? "Update Plan" : "Create Plan"}
              </button>
            </div>
          </div>
        </form>
      </div>
      </div>}

      {!showPlanForm && <div className="JobRoleManagement-paper PlanManagement-list" style={{ marginTop: 20 }}>
        <div className="JobRoleManagement-header">
          <div>
            <h2 className="JobRoleManagement-header-title">Created Plans</h2>
            <p className="PlanManagement-list-subtitle">{plans.length} plan{plans.length === 1 ? "" : "s"} available</p>
          </div>
        </div>
        <Grid container spacing={2}>
          {plans.map(plan => (
            <Grid item xs={12} md={6} lg={4} key={plan._id}>
              <div className="JobRoleManagement-mobile-card PlanManagement-card">
                <div className="JobRoleManagement-mobile-card-content">
                  <div className="JobRoleManagement-mobile-card-header">
                    <div className="JobRoleManagement-mobile-card-title-section">
                      <div className="JobRoleManagement-mobile-card-title">{plan.name}</div>
                      <div className="JobRoleManagement-mobile-card-badges">
                        <span className="JobRoleManagement-mobile-card-badge JobRoleManagement-badge-primary">₹{Number(plan.price || 0).toLocaleString("en-IN")}</span>
                        <span className="JobRoleManagement-mobile-card-badge">{plan.durationDays} days</span>
                      </div>
                    </div>
                    <Chip size="small" label={plan.isActive ? "Active" : "Inactive"} color={plan.isActive ? "success" : "default"} />
                  </div>
                  <div className="JobRoleManagement-mobile-card-description">
                    <PaymentsIcon className="JobRoleManagement-description-icon" />
                    <span className="JobRoleManagement-description-text">
                      {countPlanPageItems(plan.allowedPages)} employee pages, {plan.allowedSuperAdminPages?.length || 0} super admin pages, {plan.features?.length || 0} features
                    </span>
                  </div>
                  <div style={{ marginTop: 8, marginBottom: 10, display: "flex", gap: "6px", flexWrap: "wrap" }}>
                    {plan.aiApiKeySource === "client" ? (
                      <span className="JobRoleManagement-user-chip" style={{ fontSize: "11px", padding: "3px 8px", background: "#fef3c7", color: "#92400e", border: "1px solid #fcd34d" }}>
                        🔑 User Own API (0 Platform Tokens)
                      </span>
                    ) : (
                      <>
                        <span className="JobRoleManagement-user-chip JobRoleManagement-chip-primary" style={{ fontSize: "11px", padding: "3px 8px" }}>
                          ⚡ {(plan.aiDailyTokenLimit ?? 25000).toLocaleString("en-IN")} Tokens/day (~{plan.aiDailyCallLimit ?? Math.max(1, Math.round((plan.aiDailyTokenLimit || 25000) / 780))} Calls)
                        </span>
                        <span className="JobRoleManagement-user-chip" style={{ fontSize: "11px", padding: "3px 8px", background: "#f1f5f9", color: "#475569" }}>
                          🎙️ {plan.aiDailySttLimit ?? 100} Voice notes/day
                        </span>
                      </>
                    )}
                  </div>
                  <button className="JobRoleManagement-btn-outline" onClick={() => editPlan(plan)}>Edit</button>
                </div>
              </div>
            </Grid>
          ))}
          {plans.length === 0 && (
            <Grid item xs={12}>
              <div className="PlanManagement-empty">
                <PlanIcon />
                <h3>No plans created yet</h3>
                <p>Create your first subscription plan to get started.</p>
                <button type="button" className="PlanManagement-create-btn" onClick={openCreatePlan}><AddIcon fontSize="small" />Create Plan</button>
              </div>
            </Grid>
          )}
        </Grid>
      </div>}
    </div>
  );
}
