import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  FiAlertCircle,
  FiAlertTriangle,
  FiArrowRight,
  FiArrowUpRight,
  FiAward,
  FiBarChart2,
  FiCalendar,
  FiClock,
  FiEye,
  FiFilter,
  FiInfo,
  FiMic,
  FiPhoneCall,
  FiPhoneIncoming,
  FiPhoneMissed,
  FiPhoneOutgoing,
  FiPieChart,
  FiPlusCircle,
  FiRefreshCw,
  FiSearch,
  FiTrendingUp,
  FiUserCheck,
  FiUsers,
  FiX,
} from 'react-icons/fi';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import axiosInstance from '../../utils/axiosConfig';
import CallRecording from '../components/CallRecording';
import QuickAddLeadDrawer from '../components/QuickAddLeadDrawer';
import {
  getCachedPagePermissionCatalog,
  getCatalogAccessPages,
  getCurrentUserId,
  getManagedPermissionPath,
  hasPageAccess,
  loadPagePermissionCatalog,
} from '../../utils/pageAccess';
import { resolveCrmPermissionPath } from '../../config/crmPages';
import './AdminCrmDashboard.css';
import '../CrmReferenceTheme.css';

const RANGE_OPTIONS = [
  { key: 'today', label: 'Today' },
  { key: 'yesterday', label: 'Yesterday' },
  { key: '7d', label: '7D' },
  { key: '30d', label: '30D' },
  { key: 'all', label: 'All' },
];

const SORT_OPTIONS = [
  { key: 'todaysCalls', label: "Sort: Today's Calls" },
  { key: 'calls', label: 'Sort: Total Calls' },
  { key: 'talkTime', label: 'Sort: Talk Time' },
  { key: 'connectRate', label: 'Sort: Connect %' },
  { key: 'converted', label: 'Sort: Conversions' },
];

const AVATAR_TONES = [
  { bg: '#eff6ff', fg: '#1d4ed8' },
  { bg: '#ecfdf5', fg: '#047857' },
  { bg: '#fffbeb', fg: '#b45309' },
  { bg: '#f5f3ff', fg: '#6d28d9' },
  { bg: '#fdf2f8', fg: '#be185d' },
  { bg: '#ecfeff', fg: '#0e7490' },
];

const formatDuration = (seconds) => {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  if (total < 60) return `${total}s`;
  const hours = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hours > 0) return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
};

const formatRelativeTime = (value) => {
  if (!value) return 'No calls yet';
  const dt = new Date(value);
  if (!Number.isFinite(dt.getTime())) return 'No calls yet';
  const diffMin = Math.floor((Date.now() - dt.getTime()) / 60000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return 'Yesterday';
  return `${diffDays}d ago`;
};

const getInitials = (name = '') => {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
};

const getAvatarTone = (name = '') => {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) % AVATAR_TONES.length;
  }
  return AVATAR_TONES[Math.abs(hash) % AVATAR_TONES.length];
};

const formatCallStatus = (status = '') => {
  const normalized = String(status || '').toLowerCase().trim();
  if (normalized === 'answered') return { label: 'Connected', tone: 'emerald' };
  if (normalized === 'missed') return { label: 'Missed', tone: 'amber' };
  if (normalized === 'not reachable') return { label: 'Unreachable', tone: 'slate' };
  if (normalized === 'rejected') return { label: 'Rejected', tone: 'rose' };
  return { label: status || 'Logged', tone: 'slate' };
};

function InfoTip({ text }) {
  return (
    <span
      className="rcrm-info"
      tabIndex={0}
      role="note"
      aria-label={text}
      data-tip={text}
      onClick={(event) => event.stopPropagation()}
    >
      <FiInfo size={11} />
    </span>
  );
}

function DeltaBadge({ pct, label }) {
  const value = Number(pct) || 0;
  const tone = value > 0 ? 'emerald' : value < 0 ? 'rose' : 'slate';
  const arrow = value > 0 ? '↑' : value < 0 ? '↓' : '•';
  return (
    <span className={`rcrm-pill pill-${tone}`} title={label || 'Period comparison'}>
      {arrow} {value > 0 ? `+${value}%` : `${value}%`}
    </span>
  );
}

function ConnectRing({ pct }) {
  const clamped = Math.min(100, Math.max(0, Number(pct) || 0));
  const r = 13;
  const c = 2 * Math.PI * r;
  const dash = (clamped / 100) * c;
  return (
    <svg className="rcrm-ring" width="34" height="34" viewBox="0 0 34 34" aria-hidden="true">
      <circle cx="17" cy="17" r={r} fill="none" stroke="#e2e8f0" strokeWidth="3.5" />
      <circle
        cx="17"
        cy="17"
        r={r}
        fill="none"
        stroke="#10b981"
        strokeWidth="3.5"
        strokeLinecap="round"
        strokeDasharray={`${dash} ${c}`}
        transform="rotate(-90 17 17)"
      />
    </svg>
  );
}

function KpiWave({ color }) {
  return (
    <svg className="rcrm-kpi-wave" viewBox="0 0 240 36" preserveAspectRatio="none" aria-hidden="true">
      <path
        d="M0,26 C40,10 80,32 120,18 C160,4 200,26 240,12 L240,36 L0,36 Z"
        fill={color}
        fillOpacity="0.09"
      />
      <path
        d="M0,26 C40,10 80,32 120,18 C160,4 200,26 240,12"
        fill="none"
        stroke={color}
        strokeWidth="1.75"
        strokeOpacity="0.32"
      />
    </svg>
  );
}

function ChartTooltipCard({ active, payload, label }) {
  if (!active || !payload || !payload.length) return null;
  return (
    <div className="rcrm-tooltip">
      <div className="rcrm-tooltip-title">{label}</div>
      <div className="rcrm-tooltip-rows">
        {payload.map((entry) => (
          <div className="rcrm-tooltip-row" key={entry.dataKey || entry.name}>
            <span className="rcrm-tooltip-dot" style={{ backgroundColor: entry.color || '#4f46e5' }} />
            <span className="rcrm-tooltip-name">{entry.name}</span>
            <strong className="rcrm-tooltip-val">{Number(entry.value || 0).toLocaleString()}</strong>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function AdminCrmDashboard() {
  const navigate = useNavigate();

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const [range, setRange] = useState('all');
  const [agentFilter, setAgentFilter] = useState('');
  const [sourceFilter, setSourceFilter] = useState('');

  const [leftTab, setLeftTab] = useState('agents');
  const [rightTab, setRightTab] = useState('outcomes');
  const [activeOutcomeKey, setActiveOutcomeKey] = useState(null);

  const [teamSearch, setTeamSearch] = useState('');
  const [teamStatusFilter, setTeamStatusFilter] = useState('all');
  const [teamSort, setTeamSort] = useState('calls');

  const [expandedCallId, setExpandedCallId] = useState('');
  const [inspectAgent, setInspectAgent] = useState(null);
  const [inspectData, setInspectData] = useState(null);
  const [inspectLoading, setInspectLoading] = useState(false);

  const [addDrawerOpen, setAddDrawerOpen] = useState(false);
  const [catalog, setCatalog] = useState(() => getCachedPagePermissionCatalog());

  const fetchDashboard = useCallback(async ({ selectedRange, selectedAgent, selectedSource, forceRefresh = false }) => {
    if (forceRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setError('');
    try {
      const res = await axiosInstance.get('/crm/admin/dashboard', {
        params: {
          range: selectedRange,
          ...(selectedAgent ? { agentId: selectedAgent } : {}),
          ...(selectedSource ? { source: selectedSource } : {}),
          ...(forceRefresh ? { refresh: 1 } : {}),
        },
        noCache: true,
        _skipErrorNotify: true,
      });
      setData(res.data || {});
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to load CRM dashboard metrics.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchDashboard({
      selectedRange: range,
      selectedAgent: agentFilter,
      selectedSource: sourceFilter,
      forceRefresh: false,
    });
  }, [fetchDashboard, range, agentFilter, sourceFilter]);

  useEffect(() => {
    let active = true;
    loadPagePermissionCatalog()
      .then((res) => {
        if (active && res) setCatalog(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!inspectAgent) return undefined;
    let active = true;
    setInspectLoading(true);
    axiosInstance
      .get('/crm/admin/dashboard', {
        params: {
          range,
          agentId: inspectAgent.id,
          ...(sourceFilter ? { source: sourceFilter } : {}),
        },
        noCache: true,
        _skipErrorNotify: true,
      })
      .then((res) => {
        if (active) setInspectData(res.data || {});
      })
      .catch(() => {
        if (active) setInspectData(null);
      })
      .finally(() => {
        if (active) setInspectLoading(false);
      });

    const onKeyDown = (event) => {
      if (event.key === 'Escape') setInspectAgent(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      active = false;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [inspectAgent, range, sourceFilter]);

  const canAddLead = useMemo(() => {
    if (!catalog) return true;
    const pages = getCatalogAccessPages(catalog);
    if (!pages.length) return true;
    const userId = getCurrentUserId();
    const targetPath = getManagedPermissionPath(resolveCrmPermissionPath('/ciisUser/crm/admin/add-lead'));
    const addPage = pages.find((page) => getManagedPermissionPath(page?.path) === targetPath);
    return !addPage || hasPageAccess(addPage, userId, 'edit');
  }, [catalog]);

  const filtersMeta = data?.filters || {};
  const agentsOptions = useMemo(() => (Array.isArray(filtersMeta.agents) ? filtersMeta.agents : []), [filtersMeta]);
  const sourcesOptions = useMemo(() => (Array.isArray(filtersMeta.sources) ? filtersMeta.sources : []), [filtersMeta]);

  const metrics = data?.metrics || {};
  const alerts = data?.alerts || {};
  const trendData = useMemo(() => (Array.isArray(data?.trendData) ? data.trendData : []), [data]);
  const callBreakdown = useMemo(() => (Array.isArray(data?.callBreakdown) ? data.callBreakdown : []), [data]);
  const pipelineData = useMemo(() => (Array.isArray(data?.pipelineData) ? data.pipelineData : []), [data]);
  const sourcePerformance = useMemo(() => (Array.isArray(data?.sourcePerformance) ? data.sourcePerformance : []), [data]);
  const teamPerformance = useMemo(() => (Array.isArray(data?.teamPerformance) ? data.teamPerformance : []), [data]);
  const recentActivities = useMemo(() => (Array.isArray(data?.recentActivities) ? data.recentActivities : []), [data]);
  const todaysSchedule = useMemo(() => (Array.isArray(data?.todaysSchedule) ? data.todaysSchedule : []), [data]);

  const agentChartData = useMemo(() => {
    return [...teamPerformance]
      .filter((row) => (Number(row.calls) || 0) > 0 || (Number(row.leads) || 0) > 0)
      .sort((a, b) => ((b.calls || 0) - (a.calls || 0)) || ((b.leads || 0) - (a.leads || 0)))
      .slice(0, 8)
      .map((row) => ({
        id: row.id,
        name: String(row.member || 'Agent').split(' ')[0],
        fullName: row.member,
        calls: Number(row.calls) || 0,
        connected: Number(row.connectedCalls) || 0,
        leads: Number(row.leads) || 0,
      }));
  }, [teamPerformance]);

  const agentSummary = useMemo(() => {
    const calls = agentChartData.reduce((s, r) => s + r.calls, 0);
    const connected = agentChartData.reduce((s, r) => s + r.connected, 0);
    const leads = agentChartData.reduce((s, r) => s + r.leads, 0);
    const connectPct = calls ? Math.round((connected / calls) * 100) : 0;
    return {
      calls,
      connected,
      leads,
      connectPct,
      topAgent: agentChartData[0] || null,
    };
  }, [agentChartData]);

  const pipelineTotal = useMemo(
    () => pipelineData.reduce((sum, stage) => sum + (Number(stage.value) || 0), 0),
    [pipelineData]
  );

  const activeTrendSeries = useMemo(
    () => (range === '7d' ? trendData.slice(-7) : trendData),
    [range, trendData]
  );

  const trendTotals = useMemo(
    () =>
      activeTrendSeries.reduce(
        (acc, d) => ({
          calls: acc.calls + (Number(d.calls) || 0),
          leads: acc.leads + (Number(d.leads) || 0),
          followUps: acc.followUps + (Number(d.followUps) || 0),
        }),
        { calls: 0, leads: 0, followUps: 0 }
      ),
    [activeTrendSeries]
  );

  const totalSourceLeads = useMemo(
    () => sourcePerformance.reduce((sum, item) => sum + (Number(item.leads) || 0), 0),
    [sourcePerformance]
  );

  const hasTrendActivity = useMemo(
    () => activeTrendSeries.some((d) => (Number(d.calls) || 0) > 0 || (Number(d.leads) || 0) > 0),
    [activeTrendSeries]
  );

  const maxSourceLeads = useMemo(
    () => Math.max(1, ...sourcePerformance.map((item) => Number(item.leads) || 0)),
    [sourcePerformance]
  );

  const totalCallBreakdownCount = useMemo(
    () => callBreakdown.reduce((sum, item) => sum + (Number(item.value) || 0), 0),
    [callBreakdown]
  );

  const donutChartData = useMemo(
    () => callBreakdown.filter((seg) => (Number(seg.value) || 0) > 0),
    [callBreakdown]
  );

  const visibleTeamRows = useMemo(() => {
    const q = teamSearch.trim().toLowerCase();
    const filtered = teamPerformance.filter((row) => {
      if (agentFilter && row.id !== agentFilter) return false;
      if (teamStatusFilter === 'active' && !row.isActiveToday) return false;
      if (teamStatusFilter === 'idle' && row.isActiveToday) return false;
      if (q && !`${row.member} ${row.role}`.toLowerCase().includes(q)) return false;
      return true;
    });
    return [...filtered].sort((a, b) => {
      if (teamSort === 'calls') return (b.calls || 0) - (a.calls || 0);
      if (teamSort === 'talkTime') return (b.talkTimeSeconds || 0) - (a.talkTimeSeconds || 0);
      if (teamSort === 'connectRate') return (b.connectRate || 0) - (a.connectRate || 0);
      if (teamSort === 'converted') return (b.converted || 0) - (a.converted || 0);
      return ((b.todaysCalls || 0) - (a.todaysCalls || 0)) || ((b.calls || 0) - (a.calls || 0));
    });
  }, [teamPerformance, agentFilter, teamStatusFilter, teamSearch, teamSort]);

  const unassignedCount = Number(alerts.unassignedLeads ?? metrics.unassignedLeads) || 0;
  const overdueCount = Number(alerts.overdueFollowUps ?? metrics.overdueFollowUps) || 0;
  const missedLeadCount = Number(alerts.unreturnedMissedCalls ?? metrics.unreturnedMissedCalls) || 0;
  const activeAgentsToday = Number(metrics.activeAgentsToday) || 0;
  const idleAgentsCount = Number(alerts.idleTelecallersToday ?? metrics.idleTelecallersToday) || 0;
  const connectRatio = Math.min(100, Math.max(0, Number(metrics.connectRate) || 0));

  const hasActionAlerts = !loading && (overdueCount > 0 || unassignedCount > 0 || missedLeadCount > 0);
  const showFollowUpCard = !loading && todaysSchedule.length > 0;
  const showRecentCallsCard = !loading && recentActivities.length > 0;
  const hasCustomFilters = Boolean(agentFilter || sourceFilter);

  return (
    <div className="rcrm-root">
      {/* Row 0: CIIS Light-Airy Command Header (matches DashboardOverview & Sidebar brand) */}
      <header className="rcrm-header-card">
        <div className="rcrm-header-top">
          <div className="rcrm-brand-row">
            <span className="rcrm-brand-badge" aria-hidden="true">
              <FiBarChart2 size={18} />
            </span>
            <div>
              <div className="rcrm-title-row">
                <h1 className="rcrm-title">CRM Dashboard</h1>
                <span className="rcrm-live-pill">
                  <span className="rcrm-live-dot" aria-hidden="true" />
                  Live
                </span>
              </div>
              <p className="rcrm-hero-sub">
                {activeAgentsToday} of {metrics.activeUsers ?? 0} telecallers dialing today · {metrics.todaysCalls ?? 0} calls · {formatDuration(metrics.todaysTalkTimeSeconds)} talk time
              </p>
            </div>
          </div>

          <div className="rcrm-header-actions">
            <button
              type="button"
              className="rcrm-btn-secondary"
              onClick={() =>
                fetchDashboard({
                  selectedRange: range,
                  selectedAgent: agentFilter,
                  selectedSource: sourceFilter,
                  forceRefresh: true,
                })
              }
              disabled={loading || refreshing}
              title="Refresh live data"
            >
              <FiRefreshCw size={14} className={refreshing ? 'rcrm-spin' : ''} />
              <span>{refreshing ? 'Syncing' : 'Refresh'}</span>
            </button>

            {canAddLead && (
              <button
                type="button"
                className="rcrm-btn-primary"
                onClick={() => setAddDrawerOpen(true)}
              >
                <FiPlusCircle size={15} />
                <span>Add Lead</span>
              </button>
            )}
          </div>
        </div>

        <div className="rcrm-header-filters">
          <div className="rcrm-segmented" role="tablist" aria-label="Date range">
            {RANGE_OPTIONS.map((opt) => (
              <button
                key={opt.key}
                type="button"
                role="tab"
                aria-selected={range === opt.key}
                className={`rcrm-seg-btn${range === opt.key ? ' is-active' : ''}`}
                onClick={() => setRange(opt.key)}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="rcrm-filter-selects">
            {hasCustomFilters && (
              <button
                type="button"
                className="rcrm-clear-filters"
                onClick={() => {
                  setAgentFilter('');
                  setSourceFilter('');
                }}
              >
                <FiFilter size={11} /> Clear filters <FiX size={12} />
              </button>
            )}

            <select
              className="rcrm-select"
              aria-label="Filter by telecaller"
              value={agentFilter}
              onChange={(e) => setAgentFilter(e.target.value)}
            >
              <option value="">All Telecallers</option>
              {agentsOptions.map((agent) => (
                <option key={agent.id} value={agent.id}>
                  {agent.name}
                </option>
              ))}
            </select>

            <select
              className="rcrm-select"
              aria-label="Filter by lead source"
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value)}
            >
              <option value="">All Sources</option>
              {sourcesOptions.map((src) => (
                <option key={src} value={src}>
                  {src}
                </option>
              ))}
            </select>
          </div>
        </div>
      </header>

      {error && (
        <div className="rcrm-error-banner" role="alert">
          <FiAlertCircle size={16} />
          <span>{error}</span>
          <button
            type="button"
            onClick={() =>
              fetchDashboard({
                selectedRange: range,
                selectedAgent: agentFilter,
                selectedSource: sourceFilter,
                forceRefresh: true,
              })
            }
          >
            Retry
          </button>
        </div>
      )}

      {/* Row 2: Conditional Action Alerts Strip */}
      {hasActionAlerts && (
        <section className="rcrm-alerts-bar rcrm-attention" aria-label="Attention queues">
          <span className="rcrm-alerts-label"><FiAlertTriangle size={14} /> Needs Attention Today</span>
          <div className="rcrm-alerts-chips">
            {overdueCount > 0 && (
              <button
                type="button"
                className="rcrm-alert-chip tone-rose"
                onClick={() => navigate('/ciisUser/crm/admin/follow-ups')}
              >
                <FiCalendar size={13} />
                <span><strong>{overdueCount}</strong> Overdue Follow-Ups</span>
                <FiArrowRight size={12} />
              </button>
            )}
            {unassignedCount > 0 && (
              <button
                type="button"
                className="rcrm-alert-chip tone-amber"
                onClick={() => navigate('/ciisUser/crm/admin/assignment-bulk')}
              >
                <FiAlertTriangle size={13} />
                <span><strong>{unassignedCount}</strong> Unassigned Leads</span>
                <FiArrowRight size={12} />
              </button>
            )}
            {missedLeadCount > 0 && (
              <button
                type="button"
                className="rcrm-alert-chip tone-rose"
                onClick={() => navigate('/ciisUser/crm/admin/pending-calls')}
              >
                <FiPhoneMissed size={13} />
                <span><strong>{missedLeadCount}</strong> Missed Callbacks</span>
                <FiArrowRight size={12} />
              </button>
            )}
          </div>
        </section>
      )}

      {/* Row 3: Rich 2-Column Visual Analytics (Team & Pipeline Graph + Call Outcomes & Sources) */}
      <section className="rcrm-grid-analytics-2">
        {/* Left: Team Calls vs Leads / Pipeline Stages / 30D Trend */}
        <article className="rcrm-card rcrm-analytics-card">
          <div className="rcrm-card-header">
            <div className="rcrm-card-title-wrap">
              <span className="rcrm-card-icon tone-indigo" aria-hidden="true">
                {leftTab === 'trend' ? <FiTrendingUp size={16} /> : <FiBarChart2 size={16} />}
              </span>
              <div>
                <h2 className="rcrm-card-title">
                  {leftTab === 'agents'
                    ? 'Team Calling & Lead Activity'
                    : leftTab === 'pipeline'
                      ? 'Lead Pipeline Stages'
                      : '30-Day Activity Trend'}
                </h2>
                <p className="rcrm-card-sub">
                  {leftTab === 'agents'
                    ? 'Calls, connected calls & assigned leads by telecaller'
                    : leftTab === 'pipeline'
                      ? 'Current lead spread across funnel stages'
                      : 'Daily calls & incoming leads over last 30 days'}
                </p>
              </div>
            </div>

            <div className="rcrm-segmented" role="tablist" aria-label="Chart perspective">
              <button
                type="button"
                role="tab"
                aria-selected={leftTab === 'agents'}
                className={`rcrm-seg-btn${leftTab === 'agents' ? ' is-active' : ''}`}
                onClick={() => setLeftTab('agents')}
              >
                By Agent
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={leftTab === 'pipeline'}
                className={`rcrm-seg-btn${leftTab === 'pipeline' ? ' is-active' : ''}`}
                onClick={() => setLeftTab('pipeline')}
              >
                Pipeline
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={leftTab === 'trend'}
                className={`rcrm-seg-btn${leftTab === 'trend' ? ' is-active' : ''}`}
                onClick={() => setLeftTab('trend')}
              >
                30D Trend
              </button>
            </div>
            <button type="button" className="rcrm-go-btn" onClick={() => navigate('/ciisUser/crm/admin/call-history')}>
              Go to <FiArrowRight size={12} />
            </button>
          </div>

          <div className="rcrm-card-body rcrm-chart-card-body">
            {/* Row 1: 4 Compact Vibrant KPI Cards */}
            <section className="rcrm-kpi-grid-4 rcrm-in-section" aria-label="Key CRM metrics">
              {loading ? (
                Array.from({ length: 4 }).map((_, idx) => (
                  <div className="rcrm-kpi-card rcrm-sk-card" key={idx}>
                    <div className="rcrm-sk rcrm-sk-sm" />
                    <div className="rcrm-sk rcrm-sk-lg" />
                    <div className="rcrm-sk rcrm-sk-md" />
                  </div>
                ))
              ) : (
                <>
                  <button
                    type="button"
                    className="rcrm-kpi-card"
                    onClick={() => navigate('/ciisUser/crm/admin/call-history')}
                  >
                    <div className="rcrm-kpi-head">
                      <span className="rcrm-kpi-label">Total Calls <InfoTip text="All calls logged in the selected period (outbound + inbound)." /></span>
                      <span className="rcrm-kpi-icon tone-blue">
                        <FiPhoneCall size={15} />
                      </span>
                    </div>
                    <div className="rcrm-kpi-val-row">
                      <span className="rcrm-kpi-val">{(metrics.totalCalls ?? 0).toLocaleString()}</span>
                      <DeltaBadge pct={metrics.callsDeltaPct} label={metrics.deltaLabel} />
                    </div>
                    <div className="rcrm-kpi-foot">
                      <span>Out: {Number(metrics.outboundCalls ?? 0).toLocaleString()} · In: {Number(metrics.inboundCalls ?? 0).toLocaleString()}</span>
                      <FiArrowUpRight size={13} className="rcrm-kpi-arrow" />
                    </div>
                    <KpiWave color="#2563eb" />
                  </button>

                  <button
                    type="button"
                    className="rcrm-kpi-card"
                    onClick={() => navigate('/ciisUser/crm/admin/call-overview')}
                  >
                    <div className="rcrm-kpi-head">
                      <span className="rcrm-kpi-label">Connect Ratio <InfoTip text="Share of calls that were answered. Higher is better." /></span>
                      <span className="rcrm-kpi-icon tone-emerald">
                        <FiUserCheck size={15} />
                      </span>
                    </div>
                    <div className="rcrm-kpi-val-row">
                      <div className="rcrm-ring-wrap">
                        <ConnectRing pct={connectRatio} />
                        <span className="rcrm-kpi-val">{connectRatio}%</span>
                      </div>
                      <span className="rcrm-pill pill-rose">{Number(metrics.missedCalls ?? 0).toLocaleString()} missed</span>
                    </div>
                    <div className="rcrm-kpi-foot">
                      <span>{Number(metrics.answeredCalls ?? 0).toLocaleString()} answered · {metrics.deltaLabel || 'live'}</span>
                      <FiArrowUpRight size={13} className="rcrm-kpi-arrow" />
                    </div>
                    <KpiWave color="#16a34a" />
                  </button>

                  <button
                    type="button"
                    className="rcrm-kpi-card"
                    onClick={() => navigate('/ciisUser/crm/reports/calls')}
                  >
                    <div className="rcrm-kpi-head">
                      <span className="rcrm-kpi-label">Total Talk Time <InfoTip text="Total time spent talking on connected calls." /></span>
                      <span className="rcrm-kpi-icon tone-violet">
                        <FiClock size={15} />
                      </span>
                    </div>
                    <div className="rcrm-kpi-val-row">
                      <span className="rcrm-kpi-val">{formatDuration(metrics.totalTalkTimeSeconds)}</span>
                      <span className="rcrm-pill pill-blue">{formatDuration(metrics.todaysTalkTimeSeconds)} today</span>
                    </div>
                    <div className="rcrm-kpi-foot">
                      <span>Avg {formatDuration(metrics.avgCallDurationSeconds)} / connected</span>
                      <FiArrowUpRight size={13} className="rcrm-kpi-arrow" />
                    </div>
                    <KpiWave color="#9333ea" />
                  </button>

                  <button
                    type="button"
                    className="rcrm-kpi-card"
                    onClick={() => navigate('/ciisUser/crm/admin/all-leads')}
                  >
                    <div className="rcrm-kpi-head">
                      <span className="rcrm-kpi-label">Leads &amp; Won <InfoTip text="Total leads and the share converted to customers." /></span>
                      <span className="rcrm-kpi-icon tone-indigo">
                        <FiUsers size={15} />
                      </span>
                    </div>
                    <div className="rcrm-kpi-val-row">
                      <span className="rcrm-kpi-val">{(metrics.totalLeads ?? 0).toLocaleString()}</span>
                      <span className="rcrm-pill pill-emerald">{metrics.conversionRate || '0%'} won</span>
                    </div>
                    <div className="rcrm-kpi-foot">
                      <span>{Number(metrics.convertedLeads ?? 0).toLocaleString()} converted · <DeltaBadge pct={metrics.leadsDeltaPct} label={metrics.deltaLabel} /></span>
                      <FiArrowUpRight size={13} className="rcrm-kpi-arrow" />
                    </div>
                    <KpiWave color="#667eea" />
                  </button>
                </>
              )}
            </section>

            {loading ? (
              <div className="rcrm-sk rcrm-sk-chart" />
            ) : leftTab === 'agents' ? (
              agentChartData.length ? (
                <>
                  <div className="rcrm-mini-stats-3">
                    <div className="rcrm-mini-stat">
                      <span className="rcrm-mini-label">
                        <i style={{ background: '#667eea' }} /> Team Calls
                      </span>
                      <div className="rcrm-mini-val-row">
                        <strong>{agentSummary.calls.toLocaleString()}</strong>
                        <span className="rcrm-pill pill-blue">top {agentChartData.length} callers</span>
                      </div>
                    </div>
                    <div className="rcrm-mini-stat">
                      <span className="rcrm-mini-label">
                        <i style={{ background: '#16a34a' }} /> Team Connected
                      </span>
                      <div className="rcrm-mini-val-row">
                        <strong>{agentSummary.connected.toLocaleString()}</strong>
                        <span className="rcrm-pill pill-emerald">{agentSummary.connectPct}% rate</span>
                      </div>
                    </div>
                    <div className="rcrm-mini-stat">
                      <span className="rcrm-mini-label">
                        <FiAward size={11} style={{ color: '#764ba2' }} /> Top Caller
                      </span>
                      <div className="rcrm-mini-val-row">
                        <strong className="rcrm-mini-name">{agentSummary.topAgent?.name || '—'}</strong>
                        <span className="rcrm-pill pill-indigo">
                          {agentSummary.topAgent?.calls ?? 0} calls
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="rcrm-chart-surface">
                    <div className="rcrm-chart-legend-bar">
                      <div className="rcrm-chart-legend">
                        <span><i style={{ background: '#667eea' }} /> Calls ({agentSummary.calls})</span>
                        <span><i style={{ background: '#16a34a' }} /> Connected ({agentSummary.connected})</span>
                        <span><i style={{ background: '#2563eb' }} /> Leads ({agentSummary.leads})</span>
                      </div>
                    </div>
                    <div className="rcrm-chart-box">
                      <ResponsiveContainer width="100%" height={212} minWidth={0}>
                        <BarChart
                          data={agentChartData}
                          margin={{ top: 20, right: 12, left: -12, bottom: 2 }}
                          barGap={6}
                          barCategoryGap="24%"
                        >
                          <defs>
                            <linearGradient id="rcrmGradCalls" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor="#667eea" />
                              <stop offset="100%" stopColor="#764ba2" />
                            </linearGradient>
                            <linearGradient id="rcrmGradConnected" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor="#22c55e" />
                              <stop offset="100%" stopColor="#16a34a" />
                            </linearGradient>
                            <linearGradient id="rcrmGradLeads" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor="#60a5fa" />
                              <stop offset="100%" stopColor="#2563eb" />
                            </linearGradient>
                          </defs>
                          <CartesianGrid strokeDasharray="3 3" stroke="#e6edf8" vertical={false} />
                          <XAxis
                            dataKey="name"
                            tick={{ fontSize: 12, fontWeight: 600, fill: '#334155' }}
                            axisLine={false}
                            tickLine={false}
                          />
                          <YAxis
                            allowDecimals={false}
                            width={42}
                            tick={{ fontSize: 11, fill: '#64748b' }}
                            axisLine={false}
                            tickLine={false}
                          />
                          <Tooltip
                            content={<ChartTooltipCard />}
                            cursor={{ fill: 'rgba(102, 126, 234, 0.06)', radius: 8 }}
                          />
                          <Bar
                            dataKey="calls"
                            name="Total Calls"
                            fill="url(#rcrmGradCalls)"
                            background={{ fill: '#eef2f8', radius: 6 }}
                            radius={[6, 6, 0, 0]}
                            maxBarSize={28}
                          >
                            {agentChartData.length <= 6 && (
                              <LabelList dataKey="calls" position="top" style={{ fontSize: 11, fontWeight: 700, fill: '#4f46e5' }} />
                            )}
                          </Bar>
                          <Bar
                            dataKey="connected"
                            name="Connected"
                            fill="url(#rcrmGradConnected)"
                            background={{ fill: '#eef2f8', radius: 6 }}
                            radius={[6, 6, 0, 0]}
                            maxBarSize={28}
                          >
                            {agentChartData.length <= 6 && (
                              <LabelList dataKey="connected" position="top" style={{ fontSize: 11, fontWeight: 700, fill: '#15803d' }} />
                            )}
                          </Bar>
                          <Bar
                            dataKey="leads"
                            name="Leads"
                            fill="url(#rcrmGradLeads)"
                            background={{ fill: '#eef2f8', radius: 6 }}
                            radius={[6, 6, 0, 0]}
                            maxBarSize={28}
                          >
                            {agentChartData.length <= 6 && (
                              <LabelList dataKey="leads" position="top" style={{ fontSize: 11, fontWeight: 700, fill: '#1d4ed8' }} />
                            )}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                </>
              ) : (
                <div className="rcrm-empty-box">
                  <FiUsers size={22} />
                  <p>No agent calling metrics in this period</p>
                  <span>Try selecting &quot;All&quot; range or clearing active filters.</span>
                </div>
              )
            ) : leftTab === 'pipeline' ? (
              <>
                <div className="rcrm-mini-stats-3">
                  <div className="rcrm-mini-stat">
                    <span className="rcrm-mini-label">
                      <i style={{ background: '#667eea' }} /> Pipeline Leads
                    </span>
                    <div className="rcrm-mini-val-row">
                      <strong>{pipelineTotal.toLocaleString()}</strong>
                      <span className="rcrm-pill pill-indigo">{pipelineData.length} stages</span>
                    </div>
                  </div>
                  <div className="rcrm-mini-stat">
                    <span className="rcrm-mini-label">
                      <i style={{ background: '#16a34a' }} /> Won / Converted
                    </span>
                    <div className="rcrm-mini-val-row">
                      <strong>{(metrics.convertedLeads ?? 0).toLocaleString()}</strong>
                      <span className="rcrm-pill pill-emerald">{metrics.conversionRate || '0%'} won</span>
                    </div>
                  </div>
                  <div className="rcrm-mini-stat">
                    <span className="rcrm-mini-label">
                      <i style={{ background: '#d97706' }} /> Follow-Ups Due
                    </span>
                    <div className="rcrm-mini-val-row">
                      <strong>{(metrics.overdueFollowUps ?? 0).toLocaleString()}</strong>
                      <span className="rcrm-pill pill-amber">Overdue</span>
                    </div>
                  </div>
                </div>
                <div className="rcrm-chart-surface">
                  <div className="rcrm-chart-box">
                    <ResponsiveContainer width="100%" height={232} minWidth={0}>
                      <BarChart data={pipelineData} margin={{ top: 22, right: 12, left: -12, bottom: 2 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e6edf8" vertical={false} />
                        <XAxis dataKey="name" tick={{ fontSize: 11, fontWeight: 600, fill: '#334155' }} axisLine={false} tickLine={false} interval={0} />
                        <YAxis allowDecimals={false} width={42} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                        <Tooltip content={<ChartTooltipCard />} cursor={{ fill: 'rgba(102, 126, 234, 0.06)', radius: 8 }} />
                        <Bar
                          dataKey="value"
                          name="Leads"
                          background={{ fill: '#eef2f8', radius: 7 }}
                          radius={[7, 7, 0, 0]}
                          maxBarSize={42}
                        >
                          {pipelineData.map((stage) => (
                            <Cell key={stage.name} fill={stage.color || '#667eea'} />
                          ))}
                          <LabelList dataKey="value" position="top" style={{ fontSize: 11, fontWeight: 700, fill: '#334155' }} />
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </>
            ) : hasTrendActivity ? (
              <>
                <div className="rcrm-mini-stats-3">
                  <div className="rcrm-mini-stat">
                    <span className="rcrm-mini-label">
                      <i style={{ background: '#667eea' }} /> Calls
                    </span>
                    <div className="rcrm-mini-val-row">
                      <strong>{trendTotals.calls.toLocaleString()}</strong>
                      <span className="rcrm-pill pill-indigo">Period</span>
                    </div>
                  </div>
                  <div className="rcrm-mini-stat">
                    <span className="rcrm-mini-label">
                      <i style={{ background: '#16a34a' }} /> Leads
                    </span>
                    <div className="rcrm-mini-val-row">
                      <strong>{trendTotals.leads.toLocaleString()}</strong>
                      <span className="rcrm-pill pill-emerald">Added</span>
                    </div>
                  </div>
                  <div className="rcrm-mini-stat">
                    <span className="rcrm-mini-label">
                      <i style={{ background: '#f59e0b' }} /> Follow-Ups
                    </span>
                    <div className="rcrm-mini-val-row">
                      <strong>{trendTotals.followUps.toLocaleString()}</strong>
                      <span className="rcrm-pill pill-amber">Scheduled</span>
                    </div>
                  </div>
                </div>
                <div className="rcrm-chart-surface">
                  <div className="rcrm-chart-legend-bar">
                    <div className="rcrm-chart-legend">
                      <span><i style={{ background: '#667eea' }} /> Calls</span>
                      <span><i style={{ background: '#16a34a' }} /> Leads</span>
                      <span><i style={{ background: '#f59e0b' }} /> Follow-Ups</span>
                    </div>
                  </div>
                  <div className="rcrm-chart-box">
                    <ResponsiveContainer width="100%" height={208} minWidth={0}>
                      <AreaChart data={activeTrendSeries} margin={{ top: 10, right: 12, left: -12, bottom: 2 }}>
                        <defs>
                          <linearGradient id="rcrmTrendCalls" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#667eea" stopOpacity={0.25} />
                            <stop offset="95%" stopColor="#667eea" stopOpacity={0} />
                          </linearGradient>
                          <linearGradient id="rcrmTrendLeads" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#16a34a" stopOpacity={0.2} />
                            <stop offset="95%" stopColor="#16a34a" stopOpacity={0} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e6edf8" />
                        <XAxis dataKey="date" tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} interval={range === '7d' ? 0 : 4} />
                        <YAxis allowDecimals={false} width={42} tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                        <Tooltip content={<ChartTooltipCard />} />
                        <Area type="monotone" dataKey="calls" name="Calls" stroke="#667eea" strokeWidth={2.4} fill="url(#rcrmTrendCalls)" dot={{ r: 2.5, fill: "#667eea" }} activeDot={{ r: 5 }} />
                        <Area type="monotone" dataKey="leads" name="Leads" stroke="#16a34a" strokeWidth={2.2} fill="url(#rcrmTrendLeads)" dot={{ r: 2.5, fill: "#16a34a" }} activeDot={{ r: 4 }} />
                        <Area type="monotone" dataKey="followUps" name="Follow-Ups" stroke="#f59e0b" strokeWidth={1.9} fillOpacity={0} dot={{ r: 2.5, fill: "#f59e0b" }} activeDot={{ r: 4 }} />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </>
            ) : (
              <div className="rcrm-empty-box">
                <FiPhoneCall size={22} />
                <p>No calls or leads logged in last 30 days</p>
                <button type="button" className="rcrm-btn-secondary rcrm-btn-sm" style={{ marginTop: 6 }} onClick={() => setLeftTab('agents')}>
                  View By Agent
                </button>
              </div>
            )}
          </div>
        </article>

        {/* Right: Call Outcomes Donut / Top Lead Sources */}
        <article className="rcrm-card rcrm-analytics-card">
          <div className="rcrm-card-header">
            <div className="rcrm-card-title-wrap">
              <span className={`rcrm-card-icon ${rightTab === 'outcomes' ? 'tone-emerald' : 'tone-violet'}`} aria-hidden="true">
                {rightTab === 'outcomes' ? <FiPieChart size={16} /> : <FiTrendingUp size={16} />}
              </span>
              <div>
                <h2 className="rcrm-card-title">
                  {rightTab === 'outcomes' ? 'Call Outcomes' : 'Lead Sources'}
                </h2>
                <p className="rcrm-card-sub">
                  {rightTab === 'outcomes' ? 'Call disposition breakdown' : 'Channel volume & win rate'}
                </p>
              </div>
            </div>

            <div className="rcrm-segmented" role="tablist" aria-label="Right card view">
              <button
                type="button"
                role="tab"
                aria-selected={rightTab === 'outcomes'}
                className={`rcrm-seg-btn${rightTab === 'outcomes' ? ' is-active' : ''}`}
                onClick={() => setRightTab('outcomes')}
              >
                Outcomes
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={rightTab === 'sources'}
                className={`rcrm-seg-btn${rightTab === 'sources' ? ' is-active' : ''}`}
                onClick={() => setRightTab('sources')}
              >
                Sources ({sourcePerformance.length})
              </button>
            </div>
            <button type="button" className="rcrm-go-btn" onClick={() => navigate('/ciisUser/crm/admin/call-overview')}>
              Go to <FiArrowRight size={12} />
            </button>
          </div>

          <div className="rcrm-card-body rcrm-donut-split-body">
            {loading ? (
              <div className="rcrm-sk rcrm-sk-chart" />
            ) : rightTab === 'outcomes' ? (
              totalCallBreakdownCount > 0 ? (
                <div className="rcrm-outcomes-shell">
                  <div className="rcrm-donut-split">
                    <div className="rcrm-donut-stage">
                      <div className="rcrm-donut-wrap">
                        <ResponsiveContainer width={172} height={172}>
                          <PieChart>
                            <Pie
                              data={donutChartData}
                              dataKey="value"
                              nameKey="label"
                              innerRadius={54}
                              outerRadius={76}
                              paddingAngle={3}
                              cornerRadius={4}
                              strokeWidth={0}
                              onMouseEnter={(_, idx) => {
                                const seg = donutChartData[idx];
                                if (seg) setActiveOutcomeKey(seg.key);
                              }}
                              onMouseLeave={() => setActiveOutcomeKey(null)}
                            >
                              {donutChartData.map((seg) => (
                                <Cell
                                  key={seg.key}
                                  fill={seg.color}
                                  fillOpacity={activeOutcomeKey && activeOutcomeKey !== seg.key ? 0.42 : 1}
                                />
                              ))}
                            </Pie>
                            <Tooltip content={<ChartTooltipCard />} />
                          </PieChart>
                        </ResponsiveContainer>
                        <div className="rcrm-donut-center">
                          <strong>{connectRatio}%</strong>
                          <span>Connected</span>
                        </div>
                      </div>
                      <span className="rcrm-pill pill-slate">
                        {totalCallBreakdownCount.toLocaleString()} calls logged
                      </span>
                    </div>

                    <div className="rcrm-outcome-grid">
                      {callBreakdown.map((seg) => {
                        const pct = totalCallBreakdownCount
                          ? Math.round((seg.value / totalCallBreakdownCount) * 100)
                          : 0;
                        const isHighlighted = activeOutcomeKey === seg.key;
                        return (
                          <div
                            className={`rcrm-outcome-tile${isHighlighted ? ' is-active' : ''}`}
                            key={seg.key}
                            onMouseEnter={() => setActiveOutcomeKey(seg.key)}
                            onMouseLeave={() => setActiveOutcomeKey(null)}
                          >
                            <div className="rcrm-outcome-top">
                              <span className="rcrm-donut-label">
                                <span className="rcrm-dot" style={{ backgroundColor: seg.color }} />
                                {seg.label}
                              </span>
                              <span
                                className="rcrm-outcome-pct"
                                style={{
                                  color: seg.color,
                                  backgroundColor: `${seg.color}18`,
                                }}
                              >
                                {pct}%
                              </span>
                            </div>
                            <div className="rcrm-outcome-val">{seg.value.toLocaleString()}</div>
                            <div className="rcrm-donut-track">
                              <div
                                className="rcrm-donut-fill"
                                style={{ width: `${pct}%`, backgroundColor: seg.color }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="rcrm-empty-box">
                  <FiPhoneCall size={22} />
                  <p>No calls recorded</p>
                  <span>Call outcomes appear here once dialing starts.</span>
                </div>
              )
            ) : sourcePerformance.length ? (
              <div className="rcrm-sources-shell">
                <div className="rcrm-sources-summary">
                  <span>{sourcePerformance.length} active channels</span>
                  <span><strong>{totalSourceLeads.toLocaleString()}</strong> total leads</span>
                </div>
                <div className="rcrm-source-list">
                  {sourcePerformance.map((src, index) => {
                    const pct = Math.round((src.leads / maxSourceLeads) * 100);
                    const isActiveSource = sourceFilter === src.source;
                    return (
                      <button
                        type="button"
                        key={src.source}
                        className={`rcrm-source-row${isActiveSource ? ' is-active' : ''}`}
                        onClick={() => setSourceFilter(isActiveSource ? '' : src.source)}
                        title={isActiveSource ? 'Click to clear source filter' : `Filter dashboard by ${src.source}`}
                      >
                        <div className="rcrm-source-top">
                          <span className="rcrm-source-name-wrap">
                            <span className="rcrm-source-rank">#{index + 1}</span>
                            <span className="rcrm-source-name">{src.source}</span>
                            {isActiveSource && <span className="rcrm-pill pill-indigo">Filtered</span>}
                          </span>
                          <span className="rcrm-source-nums">
                            <strong>{src.leads}</strong>
                            <span>leads</span>
                            <span className="rcrm-pill pill-emerald">{src.conversionRate}% won</span>
                          </span>
                        </div>
                        <div className="rcrm-funnel-track">
                          <div className="rcrm-source-fill" style={{ width: `${pct}%` }} />
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="rcrm-empty-box">
                <p>No lead source breakdown yet</p>
                <span>Source analytics populate automatically as leads arrive.</span>
              </div>
            )}
          </div>
        </article>
      </section>

      {/* Row 4: Real-Time Team Calling Monitor */}
      <section className="rcrm-card rcrm-team-card">
        <div className="rcrm-card-header">
          <div className="rcrm-card-title-wrap">
            <span className="rcrm-card-icon" aria-hidden="true"><FiUsers size={16} /></span>
            <div>
            <h2 className="rcrm-card-title">Team Calling Monitor</h2>
            <p className="rcrm-card-sub">
              Live telecaller activity, connect efficiency, talk time, and conversions — click Inspect for agent drill-down
            </p>
            </div>
          </div>

          <div className="rcrm-team-controls">
            <div className="rcrm-search-box">
              <FiSearch size={14} />
              <input
                type="text"
                value={teamSearch}
                onChange={(e) => setTeamSearch(e.target.value)}
                placeholder="Search telecaller..."
                aria-label="Search telecaller"
              />
            </div>

            <div className="rcrm-segmented" role="tablist" aria-label="Filter team status">
              {[
                { key: 'all', label: `All (${teamPerformance.length})` },
                { key: 'active', label: `Active (${activeAgentsToday})` },
                { key: 'idle', label: `Idle (${idleAgentsCount})` },
              ].map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  role="tab"
                  aria-selected={teamStatusFilter === opt.key}
                  className={`rcrm-seg-btn${teamStatusFilter === opt.key ? ' is-active' : ''}`}
                  onClick={() => setTeamStatusFilter(opt.key)}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <select
              className="rcrm-select rcrm-select-sm"
              aria-label="Sort team table"
              value={teamSort}
              onChange={(e) => setTeamSort(e.target.value)}
            >
              {SORT_OPTIONS.map((opt) => (
                <option key={opt.key} value={opt.key}>
                  {opt.label}
                </option>
              ))}
            </select>

            <button
              type="button"
              className="rcrm-link-btn"
              onClick={() => navigate('/ciisUser/crm/reports/team-performance')}
            >
              Full Report <FiArrowRight size={13} />
            </button>
          </div>
        </div>

        <div className="rcrm-table-wrap">
          <table className="rcrm-table">
            <thead>
              <tr>
                <th>Agent</th>
                <th>Status</th>
                <th>Calls (Total / Today)</th>
                <th>Connect Ratio</th>
                <th>Talk Time</th>
                <th>Leads &amp; Won</th>
                <th style={{ textAlign: 'right' }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                Array.from({ length: 4 }).map((_, idx) => (
                  <tr key={idx}>
                    <td colSpan="7">
                      <div className="rcrm-sk rcrm-sk-row" />
                    </td>
                  </tr>
                ))
              ) : visibleTeamRows.length ? (
                visibleTeamRows.map((row) => {
                  const tone = getAvatarTone(row.member);
                  const rate = Number(row.connectRate) || 0;
                  const barColor = rate >= 50 ? '#10b981' : rate >= 25 ? '#f59e0b' : '#94a3b8';
                  return (
                    <tr key={row.id}>
                      <td>
                        <div className="rcrm-agent-cell">
                          <div className="rcrm-avatar-wrap">
                            <span className="rcrm-avatar" style={{ backgroundColor: tone.bg, color: tone.fg }}>
                              {getInitials(row.member)}
                            </span>
                            <span
                              className={`rcrm-agent-dot ${row.isActiveToday ? 'is-online' : 'is-idle'}`}
                              title={row.isActiveToday ? 'Active today' : 'Idle today'}
                            />
                          </div>
                          <div className="rcrm-agent-meta">
                            <span className="rcrm-agent-name">{row.member}</span>
                            <span className="rcrm-agent-sub">
                              {row.role} · {row.lastCallAt ? `Last call ${formatRelativeTime(row.lastCallAt)}` : 'No calls yet'}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td>
                        {row.isActiveToday ? (
                          <span className="rcrm-pill pill-emerald">● Dialing Today</span>
                        ) : (
                          <span className="rcrm-pill pill-slate">○ Idle Today</span>
                        )}
                      </td>
                      <td>
                        <div className="rcrm-stack-cell">
                          <strong>{row.calls ?? 0}</strong>
                          <span>{row.todaysCalls ?? 0} today</span>
                        </div>
                      </td>
                      <td>
                        <div className="rcrm-connect-cell">
                          <div className="rcrm-connect-top">
                            <strong>{rate}%</strong>
                            <span>{row.connectedCalls ?? 0} ans</span>
                          </div>
                          <div className="rcrm-connect-track">
                            <div
                              className="rcrm-connect-fill"
                              style={{ width: `${Math.min(100, rate)}%`, backgroundColor: barColor }}
                            />
                          </div>
                        </div>
                      </td>
                      <td>
                        <div className="rcrm-stack-cell">
                          <strong>{formatDuration(row.talkTimeSeconds)}</strong>
                          <span>{formatDuration(row.todaysTalkTimeSeconds)} today</span>
                        </div>
                      </td>
                      <td>
                        <div className="rcrm-leads-cell">
                          <span>{row.leads ?? 0} leads · <strong>{row.converted ?? 0}</strong> won</span>
                          <span className={`rcrm-pill ${row.conversionHigh ? 'pill-emerald' : 'pill-slate'}`}>
                            {row.conversion}
                          </span>
                        </div>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <button
                          type="button"
                          className="rcrm-inspect-btn"
                          onClick={() => setInspectAgent(row)}
                        >
                          <FiEye size={13} /> Inspect
                        </button>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan="7" className="rcrm-table-empty">
                    {teamStatusFilter === 'idle'
                      ? 'All telecallers have dialed today.'
                      : 'No matching telecallers found.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Row 5: Conditional Bottom Queues */}
      {(showFollowUpCard || showRecentCallsCard) && (
        <section className={`rcrm-grid-bottom${showFollowUpCard && showRecentCallsCard ? '' : ' is-single'}`}>
          {showFollowUpCard && (
            <article className="rcrm-card">
              <div className="rcrm-card-header">
                <div className="rcrm-card-title-wrap">
                  <span className="rcrm-card-icon" aria-hidden="true"><FiCalendar size={16} /></span>
                  <div>
                  <h2 className="rcrm-card-title">Today&apos;s Follow-Up Queue ({todaysSchedule.length})</h2>
                  <p className="rcrm-card-sub">Callbacks scheduled for today</p>
                  </div>
                </div>
                <button
                  type="button"
                  className="rcrm-link-btn"
                  onClick={() => navigate('/ciisUser/crm/admin/follow-ups')}
                >
                  Open All <FiArrowRight size={13} />
                </button>
              </div>

              <div className="rcrm-card-body">
                <div className="rcrm-feed-list">
                  {todaysSchedule.map((item) => (
                    <button
                      type="button"
                      key={item.id}
                      className="rcrm-followup-row"
                      onClick={() => navigate('/ciisUser/crm/admin/follow-ups')}
                    >
                      <span className="rcrm-time-pill">{item.time}</span>
                      <div className="rcrm-feed-main">
                        <div className="rcrm-feed-title">{item.lead}</div>
                        <div className="rcrm-feed-sub">
                          {item.agent}{item.phone ? ` · ${item.phone}` : ''}
                        </div>
                        {item.note && <div className="rcrm-feed-note">{item.note}</div>}
                      </div>
                      <span className={`rcrm-priority priority-${item.priority}`}>{item.priority}</span>
                    </button>
                  ))}
                </div>
              </div>
            </article>
          )}

          {showRecentCallsCard && (
            <article className="rcrm-card">
              <div className="rcrm-card-header">
                <div className="rcrm-card-title-wrap">
                  <span className="rcrm-card-icon" aria-hidden="true"><FiMic size={16} /></span>
                  <div>
                  <h2 className="rcrm-card-title">Recent Calls &amp; Recordings ({recentActivities.length})</h2>
                  <p className="rcrm-card-sub">Latest calls logged — listen to recordings directly here</p>
                  </div>
                </div>
                <button
                  type="button"
                  className="rcrm-link-btn"
                  onClick={() => navigate('/ciisUser/crm/admin/call-history')}
                >
                  Call History <FiArrowRight size={13} />
                </button>
              </div>

              <div className="rcrm-card-body">
                <div className="rcrm-feed-list">
                  {recentActivities.map((act) => {
                    const statusMeta = formatCallStatus(act.status);
                    const isInbound = String(act.callType || '').toLowerCase() === 'inbound';
                    const isExpanded = expandedCallId === act.id;
                    return (
                      <div className="rcrm-call-row-wrap" key={act.id}>
                        <div className="rcrm-call-row">
                          <span className={`rcrm-dir-badge ${isInbound ? 'is-in' : 'is-out'}`}>
                            {isInbound ? <FiPhoneIncoming size={14} /> : <FiPhoneOutgoing size={14} />}
                          </span>
                          <div className="rcrm-feed-main">
                            <div className="rcrm-feed-title-row">
                              <span className="rcrm-feed-title">{act.leadName || act.title}</span>
                              {act.hasRecording && (
                                <button
                                  type="button"
                                  className={`rcrm-rec-btn${isExpanded ? ' is-open' : ''}`}
                                  onClick={() => setExpandedCallId(isExpanded ? '' : act.id)}
                                  title="Play call recording"
                                >
                                  <FiMic size={11} /> {isExpanded ? 'Hide' : 'Play Rec'}
                                </button>
                              )}
                            </div>
                            <div className="rcrm-feed-sub">
                              {act.agentName || act.role}
                              {act.phone ? ` · ${act.phone}` : ''}
                              {act.duration > 0 ? ` · ${formatDuration(act.duration)}` : ''}
                            </div>
                          </div>
                          <div className="rcrm-call-meta">
                            <span className={`rcrm-pill pill-${statusMeta.tone}`}>{statusMeta.label}</span>
                            <span className="rcrm-call-time">{act.time}</span>
                          </div>
                        </div>
                        {isExpanded && act.recordingUrl && (
                          <div className="rcrm-inline-player">
                            <CallRecording url={act.recordingUrl} />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </article>
          )}
        </section>
      )}

      {/* Agent Quick-Inspect Slide-Over Drawer */}
      {inspectAgent && (
        <div
          className="rcrm-drawer-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setInspectAgent(null);
          }}
        >
          <aside className="rcrm-drawer" role="dialog" aria-modal="true" aria-label={`Inspect ${inspectAgent.member}`}>
            <header className="rcrm-drawer-head">
              <div className="rcrm-agent-cell">
                <div className="rcrm-avatar-wrap">
                  <span
                    className="rcrm-avatar"
                    style={{
                      backgroundColor: getAvatarTone(inspectAgent.member).bg,
                      color: getAvatarTone(inspectAgent.member).fg,
                    }}
                  >
                    {getInitials(inspectAgent.member)}
                  </span>
                  <span className={`rcrm-agent-dot ${inspectAgent.isActiveToday ? 'is-online' : 'is-idle'}`} />
                </div>
                <div className="rcrm-agent-meta">
                  <h3 className="rcrm-drawer-title">{inspectAgent.member}</h3>
                  <span className="rcrm-agent-sub">
                    {inspectAgent.role} · {inspectAgent.isActiveToday ? 'Dialing Today' : 'Idle Today'}
                  </span>
                </div>
              </div>

              <div className="rcrm-drawer-actions">
                <button
                  type="button"
                  className="rcrm-btn-secondary rcrm-btn-sm"
                  onClick={() => {
                    setAgentFilter(inspectAgent.id);
                    setInspectAgent(null);
                  }}
                >
                  <FiFilter size={13} /> Filter Dashboard
                </button>
                <button
                  type="button"
                  className="rcrm-drawer-close"
                  onClick={() => setInspectAgent(null)}
                  aria-label="Close drawer"
                >
                  <FiX size={18} />
                </button>
              </div>
            </header>

            <div className="rcrm-drawer-body">
              {inspectLoading ? (
                <div className="rcrm-sk-stack">
                  {Array.from({ length: 5 }).map((_, idx) => (
                    <div className="rcrm-sk rcrm-sk-row" key={idx} />
                  ))}
                </div>
              ) : (
                <>
                  <div className="rcrm-drawer-kpis">
                    <div className="rcrm-drawer-kpi">
                      <span>Calls</span>
                      <strong>{inspectData?.metrics?.totalCalls ?? inspectAgent.calls ?? 0}</strong>
                      <small>{inspectAgent.todaysCalls ?? 0} today</small>
                    </div>
                    <div className="rcrm-drawer-kpi">
                      <span>Connect %</span>
                      <strong>{inspectData?.metrics?.connectRate ?? inspectAgent.connectRate ?? 0}%</strong>
                      <small>{inspectData?.metrics?.answeredCalls ?? inspectAgent.connectedCalls ?? 0} answered</small>
                    </div>
                    <div className="rcrm-drawer-kpi">
                      <span>Talk Time</span>
                      <strong>{formatDuration(inspectData?.metrics?.totalTalkTimeSeconds ?? inspectAgent.talkTimeSeconds)}</strong>
                      <small>Avg {formatDuration(inspectData?.metrics?.avgCallDurationSeconds)}</small>
                    </div>
                    <div className="rcrm-drawer-kpi">
                      <span>Conversions</span>
                      <strong>{inspectData?.metrics?.convertedLeads ?? inspectAgent.converted ?? 0}</strong>
                      <small>{inspectData?.metrics?.conversionRate ?? inspectAgent.conversion}</small>
                    </div>
                  </div>

                  <section className="rcrm-drawer-section">
                    <h4>Recent Calls ({inspectData?.recentActivities?.length ?? 0})</h4>
                    {inspectData?.recentActivities?.length ? (
                      <div className="rcrm-feed-list">
                        {inspectData.recentActivities.map((act) => {
                          const statusMeta = formatCallStatus(act.status);
                          return (
                            <div className="rcrm-call-row-wrap" key={act.id}>
                              <div className="rcrm-call-row">
                                <div className="rcrm-feed-main">
                                  <div className="rcrm-feed-title">{act.leadName}</div>
                                  <div className="rcrm-feed-sub">
                                    {act.phone || '—'} · {formatDuration(act.duration)} · {act.time}
                                  </div>
                                  {act.notes && <div className="rcrm-feed-note">{act.notes}</div>}
                                </div>
                                <span className={`rcrm-pill pill-${statusMeta.tone}`}>{statusMeta.label}</span>
                              </div>
                              {act.recordingUrl && (
                                <div className="rcrm-inline-player">
                                  <CallRecording url={act.recordingUrl} />
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="rcrm-drawer-empty">No recent calls for this agent in the selected range.</p>
                    )}
                  </section>

                  <section className="rcrm-drawer-section">
                    <h4>Today&apos;s Follow-Ups ({inspectData?.todaysSchedule?.length ?? 0})</h4>
                    {inspectData?.todaysSchedule?.length ? (
                      <div className="rcrm-feed-list">
                        {inspectData.todaysSchedule.map((item) => (
                          <div className="rcrm-followup-row" key={item.id}>
                            <span className="rcrm-time-pill">{item.time}</span>
                            <div className="rcrm-feed-main">
                              <div className="rcrm-feed-title">{item.lead}</div>
                              <div className="rcrm-feed-sub">{item.phone || '—'}</div>
                              {item.note && <div className="rcrm-feed-note">{item.note}</div>}
                            </div>
                            <span className={`rcrm-priority priority-${item.priority}`}>{item.priority}</span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="rcrm-drawer-empty">No follow-ups scheduled for today.</p>
                    )}
                  </section>
                </>
              )}
            </div>
          </aside>
        </div>
      )}

      <QuickAddLeadDrawer
        open={addDrawerOpen}
        onClose={() => setAddDrawerOpen(false)}
        title="Add New Lead"
        addLeadProps={{
          savedLeadPath: (id) =>
            `/ciisUser/crm/admin/all-leads${id ? `?lead=${encodeURIComponent(id)}` : ''}`,
        }}
        onSaved={() =>
          fetchDashboard({
            selectedRange: range,
            selectedAgent: agentFilter,
            selectedSource: sourceFilter,
            forceRefresh: true,
          })
        }
      />
    </div>
  );
}
