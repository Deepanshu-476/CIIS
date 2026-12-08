import { accountStorage } from '../../utils/authSession';
import React, { useEffect, useRef, useState } from "react";
import { Outlet, useLocation, useNavigate, useParams, Link } from "react-router-dom";
import { TELECALLER_BASE as BASE, TELECALLER_PAGES, hasTelecallerCompanyAccess } from "./telecallerPages";
import { TELECALLER_HUBS, findTelecallerHubForSlug } from "../../config/crmHubs";
import { normalizeLead, todayKey, isTerminal } from "./liveData";
import api from '../../utils/axiosConfig';
import {
  getCurrentUserId,
  loadPagePermission,
  hasPageAccess,
} from "../../utils/pageAccess";
import { AlertCircle, ArrowLeft, PhoneMissed, RefreshCw, UserPlus } from "lucide-react";
import TelecallerSkeleton from "./TelecallerSkeleton";
import QuickAddLeadDrawer from "../components/QuickAddLeadDrawer";
import "../components/CrmHubShell.css";
import "./Telecaller.css";
import "./DashboardComponents.css";
import "./CallComponents.css";
import "./ResponsiveLayout.css";
import { TelecallerContext } from "./useTelecaller";

const getCompany = () => {
  try {
    return JSON.parse(accountStorage.getItem("companyDetails") || "{}");
  } catch {
    return {};
  }
};

export default function TelecallerLayout() {
  const location = useLocation();
  const slug = location.pathname.split("/")[3] || "dashboard";
  const sessionKey = `${getCompany()?._id || "company"}:${getCurrentUserId()}`;
  return <TelecallerSession key={sessionKey} slug={slug} />;
}

function TelecallerSession({ slug }) {
  const navigate = useNavigate();
  const { leadId } = useParams();
  const [assigned, setAssigned] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);
  const [addLeadDrawerOpen, setAddLeadDrawerOpen] = useState(false);
  const leadRevision = useRef(0);
  const refreshQueue = slug === 'assigned-calls';

  useEffect(() => {
    const controller = new AbortController();
    let pending = false;

    async function load(background = false) {
      if (pending || (background && document.visibilityState === 'hidden')) return;
      pending = true;
      const revision = leadRevision.current;
      if (!background) {
        setLoading(true);
        setError('');
      }
      try {
        const { data } = await api.get('/crm/telecaller', {
          noCache: true, signal: controller.signal, ...(background && { _skipErrorNotify: true })
        });
        if (!Array.isArray(data?.items)) throw new Error('Unable to load assigned leads: invalid server response.');
        if (!controller.signal.aborted && revision === leadRevision.current) {
          setAssigned(data.items.map(normalizeLead));
          setError('');
        }
      } catch (error) {
        if (!controller.signal.aborted && !background && revision === leadRevision.current) {
          setAssigned([]);
          setError(error.response?.data?.message || error.message || 'Unable to load assigned leads. Please retry.');
        }
      } finally {
        pending = false;
        if (!controller.signal.aborted && !background) setLoading(false);
      }
    }

    void load();
    if (!refreshQueue) return () => controller.abort();
    const refresh = () => { void load(true); };
    const timer = setInterval(refresh, 30000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [version, refreshQueue]);

  const [access, setAccess] = useState([]);
  const [editAllowed, setEditAllowed] = useState(false);

  useEffect(() => {
    const company = getCompany();
    const accessible = TELECALLER_PAGES.filter(p => hasTelecallerCompanyAccess(p, company)).map(p => p.slug);
    let active = true;
    setAccess([]);
    setEditAllowed(false);
    Promise.all(TELECALLER_PAGES.filter(p => accessible.includes(p.slug)).map(async page => {
      const permission = await loadPagePermission(page.path);
      return { page, permission };
    })).then(results => {
      if (!active) return;
      const userId = getCurrentUserId();
      setAccess(results.filter(({ permission }) => hasPageAccess(permission, userId, 'view')).map(({ page }) => page.slug));
      const current = results.find(({ page }) => page.slug === slug);
      const workspace = results.find(({ page }) => page.slug === 'call-workspace');
      const canEditCurrent = hasPageAccess(current?.permission, userId, 'edit');
      const canEditWorkspace = slug === 'lead-detail' && workspace && hasPageAccess(workspace.permission, userId, 'edit');
      setEditAllowed(Boolean(canEditCurrent || canEditWorkspace));
    }).catch(() => { if (active) setEditAllowed(false); });
    return () => { active = false; };
  }, [slug]);

  const can = (key) => access.includes(key);
  const calls = assigned
    .flatMap(lead => Array.isArray(lead?.calls) ? lead.calls : [])
    .filter(Boolean)
    .sort((a, b) => String(b?.date || '').localeCompare(String(a?.date || '')));
  const enriched = calls.map((call) => {
    const parentLead = assigned.find((lead) => lead?.id === call?.leadId) || {};
    return {
      ...parentLead,
      ...call,
      id: call?.leadId || parentLead?.id,
      rowId: call?.id,
    };
  }).filter(call => call && call.outcome !== 'Note Added');
  const today = enriched.filter((row) => typeof row?.date === 'string' && row.date.startsWith(todayKey()));
  const followups = assigned.filter(
    (row) => row && row.followUp && !isTerminal(row),
  );
  // Never-called leads, plus leads whose call was missed and not yet returned.
  const pending = assigned.filter(
    (row) => row && (!row.date || row.missedCallAt) && !isTerminal(row),
  );
  const converted = assigned.filter((row) => row && row.status === "Converted");
  const page = TELECALLER_PAGES.find((page) => page.slug === slug);

  const saveCall = async call => {
    const { data } = await api.post(`/crm/telecaller/${call.leadId}/calls`, {
      id: call.id, outcome: call.outcome, callType: call.callType, notes: call.notes,
      followUp: call.followUp ? new Date(call.followUp).toISOString() : null,
      duration: call.duration,
      callLogId: call.callLogId,
      endTime: call.endTime,
    });
    if (!data?.item?._id || String(data.item._id) !== String(call.leadId)) {
      throw new Error('Save could not be confirmed. Please retry.');
    }
    const savedLead = normalizeLead(data.item);
    leadRevision.current += 1;
    setAssigned(current => current.some(lead => lead.id === savedLead.id)
      ? current.map(lead => lead.id === savedLead.id ? savedLead : lead)
      : [...current, savedLead]);
    return data.item;
  };

  const value = {
    calls,
    enriched,
    assigned,
    today,
    followups,
    pending,
    converted,
    can,
    editAllowed,
    saveCall,
    refresh: () => setVersion(v => v + 1),
  };

  const pageTitle = ["dashboard", "call-dashboard"].includes(slug)
    ? "Call Management"
    : slug === "assigned-calls"
      ? "Assigned Calls"
      : slug === "todays-calls"
        ? "Today's Calls"
        : slug === "pending-calls"
          ? "Pending Calls"
          : slug === "scheduled-calls"
            ? "Scheduled Calls"
            : slug === "completed-calls"
              ? "Completed Calls"
              : slug === "call-history"
                ? "Call History"
                : slug === "follow-ups"
                  ? "Follow-Up Center"
                  : slug === "converted-leads"
                    ? "Converted Leads"
                    : page?.name || "Telecaller";

  const pageSubtitle =
    slug === "assigned-calls"
      ? "Manage your active lead queue and launch calls directly."
      : slug === "todays-calls"
        ? "Prioritized callbacks due today alongside today's completed logs."
        : slug === "pending-calls"
          ? "Unreached leads and missed callbacks awaiting your action."
          : slug === "scheduled-calls"
            ? "Upcoming, today, and overdue scheduled follow-up callbacks."
            : slug === "completed-calls"
              ? "Review completed call attempts, durations, and logged outcomes."
              : slug === "converted-leads"
                ? "Leads successfully converted from your calling assignments."
                : slug === "call-workspace"
                  ? "Live calling console to dial, log outcomes, notes, and callbacks."
                  : slug === "lead-detail"
                    ? "Full customer profile, contact actions, notes, and activity timeline."
                    : ["dashboard", "call-dashboard"].includes(slug)
                      ? "Real-time overview of calls, conversions, and daily queue activity."
                      : "Track call history, follow-ups, and lead assignments.";

  const isSubPage = !["dashboard", "call-dashboard"].includes(slug);
  const currentHub = findTelecallerHubForSlug(slug);
  const activeAssignedCount = assigned.filter((row) => row && !isTerminal(row)).length;
  const missedCount = assigned.filter((row) => row && row.missedCallAt && !isTerminal(row)).length;
  const scheduledCount = followups.length;
  const completedCount = assigned.filter(
    (row) => row && Array.isArray(row.calls) && row.calls.some((call) => call.outcome !== 'Note Added')
  ).length;
  const queueCounts = {
    'assigned-calls': activeAssignedCount,
    'todays-calls': today.length,
    'pending-calls': pending.length,
    'scheduled-calls': scheduledCount,
    'completed-calls': completedCount,
    'converted-leads': converted.length,
  };
  const callingDeskHub = TELECALLER_HUBS.find((h) => h.key === 'calling-desk');
  const firstAccessibleQueueTab = callingDeskHub?.tabs.find((tab) => can(tab.slug)) || callingDeskHub?.tabs[0];
  const visibleHubTabs = currentHub?.tabs.filter((tab) => can(tab.slug)) || [];
  const isDetailOrWorkspace = slug === 'call-workspace' || slug === 'lead-detail';

  return (
    <TelecallerContext.Provider value={value}>
      <main className="haps-page-wrapper">
        {!isDetailOrWorkspace && (
          <div className={`haps-top-header${currentHub?.key === "calling-desk" ? " tc-calling-desk-hero" : ""}`}>
            <div className="tc-header-title-block">
              <div className="tc-header-eyebrow-row">
                {currentHub?.name && (
                  <span className="tc-hub-pill">{currentHub.name}</span>
                )}
                <div className="haps-breadcrumbs">
                  {slug === "converted-leads" ? (
                    <>
                      <Link to={`${BASE}/dashboard`}>Call Workspace</Link>
                      <span>&gt;</span>
                      <span className="haps-crumb-current">Converted Leads</span>
                    </>
                  ) : slug === "follow-ups" ? (
                    <>
                      <Link to={`${BASE}/dashboard`}>Dashboard</Link>
                      <span>&gt;</span>
                      <span className="haps-crumb-current">Follow-Up Center</span>
                    </>
                  ) : isSubPage ? (
                    <>
                      <Link to={`${BASE}/dashboard`}>Dashboard</Link>
                      <span>&gt;</span>
                      <Link to={`${BASE}/call-dashboard`}>Call Management</Link>
                      <span>&gt;</span>
                      <span className="haps-crumb-current">{pageTitle}</span>
                    </>
                  ) : (
                    <>
                      <Link to={`${BASE}/dashboard`}>Dashboard</Link>
                      <span>&gt;</span>
                      <span className="haps-crumb-current">Call Management</span>
                    </>
                  )}
                </div>
              </div>
              <h1 className="haps-page-title">{pageTitle}</h1>
              <p className="tc-page-subtitle">{pageSubtitle}</p>
            </div>
            <div className="tc-header-right">
              <button
                type="button"
                className="tc-refresh-leads"
                disabled={loading}
                aria-busy={loading}
                aria-label={loading ? "Refreshing leads" : "Refresh leads"}
                title={loading ? "Refreshing leads" : "Refresh leads"}
                onClick={() => setVersion(v => v + 1)}
              >
                <RefreshCw size={16} strokeWidth={1.8} aria-hidden="true" />
              </button>
              {slug !== "add-lead" && can("add-lead") && (
                <button
                  type="button"
                  className="tc-add-lead-btn"
                  onClick={() => setAddLeadDrawerOpen(true)}
                >
                  <UserPlus size={15} aria-hidden="true" /> Add Lead
                </button>
              )}
            </div>
          </div>
        )}

        {slug !== "add-lead" && isDetailOrWorkspace && (
          <div className="tc-hub-bar">
            <Link
              to={firstAccessibleQueueTab?.path || `${BASE}/assigned-calls`}
              className="tc-hub-back-link"
            >
              <ArrowLeft size={14} aria-hidden="true" /> Back to Calling Desk
            </Link>
            {leadId && (
              <nav className="crm-hub-tabs" role="tablist" aria-label="Lead action views">
                {(can("call-workspace") || slug === "call-workspace") && (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={slug === "call-workspace"}
                    className={`crm-hub-tab${slug === "call-workspace" ? " is-active" : ""}`}
                    onClick={() => {
                      if (slug !== "call-workspace") navigate(`${BASE}/call-workspace/${leadId}`);
                    }}
                  >
                    Call Workspace
                  </button>
                )}
                {(can("lead-detail") || slug === "lead-detail") && (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={slug === "lead-detail"}
                    className={`crm-hub-tab${slug === "lead-detail" ? " is-active" : ""}`}
                    onClick={() => {
                      if (slug !== "lead-detail") navigate(`${BASE}/lead-detail/${leadId}`);
                    }}
                  >
                    Lead Detail
                  </button>
                )}
              </nav>
            )}
            {slug !== "lead-detail" && (
              <button
                type="button"
                className="tc-refresh-leads"
                disabled={loading}
                aria-busy={loading}
                aria-label={loading ? "Refreshing leads" : "Refresh leads"}
                title={loading ? "Refreshing leads" : "Refresh leads"}
                onClick={() => setVersion(v => v + 1)}
              >
                <RefreshCw size={16} strokeWidth={1.8} aria-hidden="true" />
              </button>
            )}
          </div>
        )}

        {slug !== "add-lead" && !isDetailOrWorkspace && (currentHub?.key === "dashboard" || currentHub?.key === "calling-desk") && visibleHubTabs.length > 0 && (
          <div className="tc-hub-bar">
            <nav className="crm-hub-tabs" role="tablist" aria-label={`${currentHub.name} views`}>
              {visibleHubTabs.map((tab) => {
                const active = tab.slug === slug;
                const showCount = currentHub.key === "calling-desk" && Object.prototype.hasOwnProperty.call(queueCounts, tab.slug);
                return (
                  <button
                    key={tab.slug}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    className={`crm-hub-tab${active ? " is-active" : ""}`}
                    onClick={() => {
                      if (!active) navigate(tab.path);
                    }}
                  >
                    <span>{tab.label}</span>
                    {showCount && (
                      <span className="crm-hub-tab-count">{queueCounts[tab.slug]}</span>
                    )}
                  </button>
                );
              })}
              {currentHub.key === "calling-desk" && missedCount > 0 && can("pending-calls") && (
                <button
                  type="button"
                  className="crm-hub-tab-chip-danger"
                  onClick={() => navigate(`${BASE}/pending-calls`)}
                  title="Leads with missed calls awaiting callback"
                >
                  <PhoneMissed size={13} aria-hidden="true" />
                  <span>Missed: {missedCount}</span>
                </button>
              )}
            </nav>
          </div>
        )}

        {slug === "add-lead" ? (
          // The Add Lead form does not need the lead list, so it opens even while that loads or fails.
          <Outlet />
        ) : loading ? (
          <TelecallerSkeleton slug={slug} />
        ) : error ? (
          <div className="tc-error-state" role="alert">
            <AlertCircle size={32} className="tc-error-icon" />
            <h3>Unable to load leads</h3>
            <p>{error}</p>
            <button
              type="button"
              className="tc-add-lead-btn"
              onClick={() => setVersion(v => v + 1)}
            >
              Retry
            </button>
          </div>
        ) : (
          <Outlet />
        )}
      </main>
      {can("add-lead") && (
        <QuickAddLeadDrawer
          open={addLeadDrawerOpen}
          onClose={() => setAddLeadDrawerOpen(false)}
          title="Add New Lead"
          addLeadProps={{
            optionsUrl: "/crm/telecaller/lead-options",
            submitUrl: "/crm/telecaller/leads",
            listPath: `${BASE}/assigned-calls`,
            listLabel: "My Assigned Calls",
            savedLeadPath: (id) => (id && can("lead-detail") ? `${BASE}/lead-detail/${id}` : `${BASE}/assigned-calls`),
            setupHint: "No active Lead Type or Lead Source yet. Ask your admin to add them before you save a lead.",
          }}
          onSaved={() => setVersion(v => v + 1)}
        />
      )}
    </TelecallerContext.Provider>
  );
}
