import React, { useState, useMemo } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  ArrowUpRight,
  Calendar,
  Flame,
  Hourglass,
  Info,
  Phone,
  PhoneCall,
  Target,
  TrendingUp,
  Users,
} from "lucide-react";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  PieChart,
  Pie,
  Cell,
} from "recharts";
import { TELECALLER_BASE as BASE } from "./telecallerPages";
import { Panel } from "./DashboardComponents";
import RecentCallsDesk from "./RecentCallsDesk";
import { useTelecaller } from "./useTelecaller";
import { localDateTime, todayKey, isTerminal, countCallOutcomes } from "./liveData";
import "./TelecallerDashboard.css";
import "../CrmReferenceTheme.css";

function InfoTip({ text }) {
  return (
    <span
      className="tcd-info"
      tabIndex={0}
      role="note"
      aria-label={text}
      data-tip={text}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
    >
      <Info size={11} />
    </span>
  );
}

const CONNECTED_OUTCOMES = new Set([
  "Connected",
  "Interested",
  "Not Interested",
  "Follow-up",
  "Need Callback",
  "Call Later",
  "Converted",
  "Call Closed",
]);

function CustomChartTooltip({ active, payload, label }) {
  if (!active || !payload || !payload.length) return null;
  const calls = payload.find((p) => p.dataKey === "calls")?.value || 0;
  const connected = payload.find((p) => p.dataKey === "connected")?.value || 0;
  const rate = calls > 0 ? Math.round((connected / calls) * 100) : 0;

  return (
    <div className="modern-chart-tooltip">
      <div className="tooltip-header">{label} Call Analytics</div>
      <div className="tooltip-row">
        <span className="tooltip-dot purple" />
        <span className="tooltip-label">Calls Made:</span>
        <span className="tooltip-value">{calls}</span>
      </div>
      <div className="tooltip-row">
        <span className="tooltip-dot teal" />
        <span className="tooltip-label">Connected:</span>
        <span className="tooltip-value">{connected}</span>
      </div>
      <div className="tooltip-footer">
        <span>Success Rate:</span>
        <span className="tooltip-badge">{rate}%</span>
      </div>
    </div>
  );
}

export default function Dashboard() {
  const { enriched, assigned, today, pending, followups, can, refresh } = useTelecaller();
  const [timeframe, setTimeframe] = useState("7d");
  const [activeSeries, setActiveSeries] = useState({ calls: true, connected: true });
  const daysCount = timeframe === "30d" ? 30 : 7;
  const todayDate = todayKey();
  const dailyTarget = 30;

  const trendChartData = useMemo(() => {
    return Array.from({ length: daysCount }, (_, index) => {
      const date = new Date();
      date.setDate(date.getDate() - (daysCount - 1) + index);
      const dateStr = localDateTime(date).slice(0, 10);
      const rows = enriched.filter((call) => {
        if (!call?.date) return false;
        if (typeof call.date === "string") {
          return call.date.startsWith(dateStr) || localDateTime(call.date).startsWith(dateStr);
        }
        return localDateTime(call.date).startsWith(dateStr);
      });
      const connected = rows.filter((call) => CONNECTED_OUTCOMES.has(call.outcome)).length;
      return {
        day:
          daysCount <= 7
            ? date.toLocaleDateString("en-GB", { weekday: "short" })
            : date.toLocaleDateString("en-GB", { day: "numeric", month: "short" }),
        date: dateStr,
        calls: rows.length,
        connected,
      };
    });
  }, [enriched, daysCount]);

  const periodStats = useMemo(() => {
    const totalCalls = trendChartData.reduce((acc, d) => acc + d.calls, 0);
    const totalConnected = trendChartData.reduce((acc, d) => acc + d.connected, 0);
    const connectRate = totalCalls > 0 ? Math.round((totalConnected / totalCalls) * 100) : 0;
    const peak = trendChartData.reduce(
      (max, d) => (d.calls > max.calls ? d : max),
      trendChartData[0] || { calls: 0, day: "—" }
    );
    return {
      totalCalls,
      totalConnected,
      connectRate,
      peakDay: peak.calls > 0 ? `${peak.day} (${peak.calls})` : "—",
    };
  }, [trendChartData]);

  const yMax = useMemo(() => {
    const maxVal = Math.max(
      ...trendChartData.map((d) => Math.max(Number(d.calls) || 0, Number(d.connected) || 0)),
      4
    );
    return Math.max(4, Math.ceil(maxVal * 1.25));
  }, [trendChartData]);

  const toggleSeries = (key) => {
    setActiveSeries((prev) => {
      if (prev.calls && prev.connected) {
        return { calls: key === "calls", connected: key === "connected" };
      }
      if (prev[key]) {
        return { calls: true, connected: true };
      }
      return { ...prev, [key]: true };
    });
  };

  const activeLeads = useMemo(
    () => assigned.filter((lead) => !isTerminal(lead)),
    [assigned]
  );
  const convertedCount = useMemo(
    () => assigned.filter((lead) => lead.status === "Converted").length,
    [assigned]
  );
  const interestedCount = useMemo(
    () => assigned.filter((lead) => lead.status === "Interested").length,
    [assigned]
  );
  const todayConnected = useMemo(
    () => today.filter((call) => CONNECTED_OUTCOMES.has(call.outcome)).length,
    [today]
  );
  const todayConnectPct = today.length > 0 ? Math.round((todayConnected / today.length) * 100) : 0;
  const dueTodayCount = useMemo(
    () => followups.filter((r) => String(r.followUp || "").slice(0, 10) === todayDate).length,
    [followups, todayDate]
  );
  const overdueCount = useMemo(
    () => followups.filter((r) => String(r.followUp || "").slice(0, 10) < todayDate).length,
    [followups, todayDate]
  );
  const missedCount = useMemo(
    () => activeLeads.filter((l) => Boolean(l.missedCallAt)).length,
    [activeLeads]
  );

  const nextLead = pending[0] || activeLeads[0] || null;
  const goalPct = Math.min(100, Math.round((today.length / dailyTarget) * 100));
  const winRate = assigned.length > 0 ? ((convertedCount / assigned.length) * 100).toFixed(1) : "0.0";

  const outcomeCounts = useMemo(() => countCallOutcomes(enriched), [enriched]);
  const totalOutcomeCalls = useMemo(
    () => Object.values(outcomeCounts).reduce((a, b) => a + b, 0),
    [outcomeCounts]
  );

  const outcomeData = useMemo(
    () =>
      [
        { name: "Converted", count: outcomeCounts.Converted, color: "#14b8a6" },
        { name: "Interested", count: outcomeCounts.Interested, color: "#f43f5e" },
        { name: "Connected", count: outcomeCounts.Connected, color: "#6366f1" },
        { name: "Need Callback", count: outcomeCounts["Need Callback"], color: "#06b6d4" },
        { name: "Not Interested", count: outcomeCounts["Not Interested"], color: "#f59e0b" },
        { name: "Other", count: outcomeCounts.Other, color: "#64748b" },
      ].map((item) => {
        const pctVal = totalOutcomeCalls > 0 ? (item.count / totalOutcomeCalls) * 100 : 0;
        return {
          ...item,
          pct: `${pctVal.toFixed(1)}% of calls`,
          barWidth: Math.max(pctVal, item.count > 0 ? 6 : 0),
        };
      }),
    [outcomeCounts, totalOutcomeCalls]
  );

  const pieChartData = useMemo(
    () =>
      outcomeData
        .filter((d) => d.count > 0)
        .map((d) => ({ name: d.name, value: d.count, color: d.color })),
    [outcomeData]
  );


  return (
    <div className="tcd-root">
      {/* Row 0: Telecaller Command Header */}
      <header className="tcd-command-bar">
        <div className="tcd-cmd-left">
          <div className="tcd-cmd-title-row">
            <h2 className="tcd-cmd-title">My Calling Desk</h2>
            <span className="tcd-ready-pill">
              <span className="tcd-ready-dot" aria-hidden="true" />
              Ready
            </span>
          </div>
          <div className="tcd-cmd-sub">
            <span>{today.length} calls today ({todayConnectPct}% connected)</span>
            <span>•</span>
            <span>{dueTodayCount + overdueCount} callbacks due</span>
            <span>•</span>
            <span>{enriched.length} total logged</span>
          </div>
        </div>

        <div className="tcd-cmd-right">
          <div className="tcd-goal-pill" title="Daily target: 30 calls">
            <Target size={14} color="#4f46e5" />
            <span>
              {today.length}/{dailyTarget} Goal
            </span>
            <span className="tcd-goal-track">
              <span className="tcd-goal-fill" style={{ width: `${goalPct}%` }} />
            </span>
          </div>

          {can("follow-ups") && (
            <Link to={`${BASE}/follow-ups`} className="tcd-btn-outline">
              <Calendar size={14} />
              <span>Follow-Ups</span>
              {dueTodayCount + overdueCount > 0 && (
                <span className={`tcd-pill ${overdueCount > 0 ? "rose" : "indigo"}`}>
                  {dueTodayCount + overdueCount}
                </span>
              )}
            </Link>
          )}

          {can("call-workspace") && (
            <Link
              to={`${BASE}/call-workspace${nextLead?.id ? `/${nextLead.id}` : ""}`}
              className="tcd-btn-primary"
            >
              <PhoneCall size={14} />
              <span>{nextLead ? "Dial Next Lead" : "Open Dialer"}</span>
            </Link>
          )}
        </div>
      </header>

      {/* Row 3: 2-Column Analytics Grid */}
      {/* Row 2: 3-Card Priority Focus Strip */}
      <section className="tcd-focus-strip tcd-hero" aria-label="Quick calling focus">
        <div className="tcd-focus-card">
          <div className="tcd-focus-info">
            <span className="tcd-focus-kicker">
              <Flame size={11} style={{ verticalAlign: "-1px", marginRight: 4, color: "#ef4444" }} />
              Next Up to Call
            </span>
            <span className="tcd-focus-title">
              {nextLead ? nextLead.name : "All Caught Up"}
            </span>
            <span className="tcd-focus-sub">
              {nextLead
                ? `${nextLead.phone || "No phone"} · ${nextLead.source || "Direct"}`
                : "No pending leads in queue"}
            </span>
          </div>
          {nextLead && can("call-workspace") ? (
            <Link to={`${BASE}/call-workspace/${nextLead.id}`} className="tcd-focus-cta primary">
              <Phone size={12} /> Call Now
            </Link>
          ) : (
            <Link to={`${BASE}/assigned-calls`} className="tcd-focus-cta">
              Queue <ArrowRight size={12} />
            </Link>
          )}
        </div>

        <div className="tcd-focus-card">
          <div className="tcd-focus-info">
            <span className="tcd-focus-kicker">Callbacks &amp; Reminders</span>
            <span className="tcd-focus-title">
              {dueTodayCount} Due Today · {overdueCount} Overdue
            </span>
            <span className="tcd-focus-sub">
              {followups.length} total active follow-ups scheduled
            </span>
          </div>
          <Link to={`${BASE}/follow-ups`} className="tcd-focus-cta">
            Calendar <ArrowRight size={12} />
          </Link>
        </div>

        <div className="tcd-focus-card">
          <div className="tcd-focus-info">
            <span className="tcd-focus-kicker">
              <TrendingUp size={11} style={{ verticalAlign: "-1px", marginRight: 4, color: "#10b981" }} />
              Pipeline Wins
            </span>
            <span className="tcd-focus-title">
              {convertedCount} Won · {interestedCount} Interested
            </span>
            <span className="tcd-focus-sub">
              {winRate}% overall conversion across {assigned.length} leads
            </span>
          </div>
          <Link to={`${BASE}/converted-leads`} className="tcd-focus-cta">
            Wins <ArrowRight size={12} />
          </Link>
        </div>
      </section>

      <div className="haps-charts-grid">
        <Panel
          title="Call Trends"
          icon={<TrendingUp size={16} />}
          subtitle="Daily outbound calls vs connected conversations"
          action={
            <div className="modern-timeframe-tabs">
              <button
                type="button"
                className={`timeframe-tab ${timeframe === "7d" ? "active" : ""}`}
                onClick={() => setTimeframe("7d")}
              >
                7 Days
              </button>
              <button
                type="button"
                className={`timeframe-tab ${timeframe === "30d" ? "active" : ""}`}
                onClick={() => setTimeframe("30d")}
              >
                30 Days
              </button>
            </div>
          }
          go={<Link to={`${BASE}/todays-calls`} className="tcd-go-btn">Go to <ArrowRight size={12} /></Link>}
        >
            {/* Row 1: 4 Balanced Executive KPI Cards */}
            <section className="tcd-kpi-grid tcd-in-section" aria-label="Telecaller metrics">
              <Link to={`${BASE}/todays-calls`} className="tcd-kpi-card">
                <div className="tcd-kpi-top">
                  <span className="tcd-kpi-label">Today&apos;s Calls <InfoTip text="Calls you logged today and how many connected." /></span>
                  <span className="tcd-kpi-icon emerald">
                    <Phone size={16} />
                  </span>
                </div>
                <div className="tcd-kpi-mid">
                  <span className="tcd-kpi-val">{today.length}</span>
                  <span className="tcd-pill emerald">{todayConnectPct}% connect</span>
                </div>
                <div className="tcd-kpi-foot">
                  <span>{todayConnected} connected today</span>
                  <ArrowUpRight size={14} />
                </div>
              </Link>

              <Link to={`${BASE}/assigned-calls`} className="tcd-kpi-card">
                <div className="tcd-kpi-top">
                  <span className="tcd-kpi-label">Active Queue <InfoTip text="Leads assigned to you that are still open." /></span>
                  <span className="tcd-kpi-icon indigo">
                    <Users size={16} />
                  </span>
                </div>
                <div className="tcd-kpi-mid">
                  <span className="tcd-kpi-val">{activeLeads.length}</span>
                  <span className="tcd-pill indigo">{assigned.length} assigned</span>
                </div>
                <div className="tcd-kpi-foot">
                  <span>Ready for outreach</span>
                  <ArrowUpRight size={14} />
                </div>
              </Link>

              <Link to={`${BASE}/follow-ups`} className="tcd-kpi-card">
                <div className="tcd-kpi-top">
                  <span className="tcd-kpi-label">Follow-Ups Due <InfoTip text="Callbacks you scheduled for today." /></span>
                  <span className="tcd-kpi-icon amber">
                    <Calendar size={16} />
                  </span>
                </div>
                <div className="tcd-kpi-mid">
                  <span className="tcd-kpi-val">{followups.length}</span>
                  {overdueCount > 0 ? (
                    <span className="tcd-pill rose">{overdueCount} overdue</span>
                  ) : (
                    <span className="tcd-pill emerald">{dueTodayCount} today</span>
                  )}
                </div>
                <div className="tcd-kpi-foot">
                  <span>{dueTodayCount} scheduled today</span>
                  <ArrowUpRight size={14} />
                </div>
              </Link>

              <Link to={`${BASE}/pending-calls`} className="tcd-kpi-card">
                <div className="tcd-kpi-top">
                  <span className="tcd-kpi-label">Pending / Missed <InfoTip text="Leads not called yet or missed calls to return." /></span>
                  <span className="tcd-kpi-icon rose">
                    <Hourglass size={16} />
                  </span>
                </div>
                <div className="tcd-kpi-mid">
                  <span className="tcd-kpi-val">{pending.length}</span>
                  <span className={`tcd-pill ${missedCount > 0 ? "rose" : "slate"}`}>
                    {missedCount} missed
                  </span>
                </div>
                <div className="tcd-kpi-foot">
                  <span>{pending.length ? "Awaiting callback" : "Queue clear"}</span>
                  <ArrowUpRight size={14} />
                </div>
              </Link>
            </section>

          <div className="haps-linechart-body">
            <div className="tc-trend-kpis">
              <div className="tc-trend-kpi-item">
                <span className="tc-trend-kpi-dot purple" />
                <span className="tc-trend-kpi-val">{periodStats.totalCalls}</span>
                <span className="tc-trend-kpi-lbl">Total Calls</span>
              </div>
              <div className="tc-trend-kpi-item">
                <span className="tc-trend-kpi-dot teal" />
                <span className="tc-trend-kpi-val">{periodStats.totalConnected}</span>
                <span className="tc-trend-kpi-lbl">Connected</span>
              </div>
              <div className="tc-trend-kpi-item">
                <span className="tc-trend-kpi-dot emerald" />
                <span className="tc-trend-kpi-val">{periodStats.connectRate}%</span>
                <span className="tc-trend-kpi-lbl">Connect Rate</span>
              </div>
              <div className="tc-trend-kpi-item">
                <span className="tc-trend-kpi-dot amber" />
                <span className="tc-trend-kpi-val">{periodStats.peakDay}</span>
                <span className="tc-trend-kpi-lbl">Peak Day</span>
              </div>
            </div>

            {periodStats.totalCalls > 0 && (
              <div className="haps-chart-legend-center">
                <span
                  className={`haps-legend-item ${!activeSeries.calls ? "dimmed" : ""}`}
                  onClick={() => toggleSeries("calls")}
                  title="Click to toggle Calls Made"
                >
                  <span className="haps-legend-box calls-made" />
                  <span className="haps-legend-text">Calls Made</span>
                </span>
                <span
                  className={`haps-legend-item ${!activeSeries.connected ? "dimmed" : ""}`}
                  onClick={() => toggleSeries("connected")}
                  title="Click to toggle Connected"
                >
                  <span className="haps-legend-box connected" />
                  <span className="haps-legend-text">Connected</span>
                </span>
              </div>
            )}

            {periodStats.totalCalls === 0 ? (
              <div className="tc-trend-empty-state">
                <div className="tc-trend-empty-icon-wrap">
                  <PhoneCall size={26} className="tc-trend-empty-icon" />
                </div>
                <h4 className="tc-trend-empty-title">No Call Activity Recorded</h4>
                <p className="tc-trend-empty-desc">
                  No calls were logged in this {timeframe === "7d" ? "7-day" : "30-day"} timeframe. Call volume and connection trends will appear here automatically.
                </p>
                <div className="tc-trend-empty-actions">
                  {timeframe === "7d" && (
                    <button
                      type="button"
                      className="tc-trend-empty-btn outline"
                      onClick={() => setTimeframe("30d")}
                    >
                      Check 30 Days
                    </button>
                  )}
                  <Link to={`${BASE}/assigned-calls`} className="tc-trend-empty-btn primary">
                    Start Calling Leads
                    <ArrowRight size={13} style={{ marginLeft: 6 }} />
                  </Link>
                </div>
              </div>
            ) : (
              <div className="haps-chart-wrapper" style={{ width: "100%", height: 240 }}>
                <ResponsiveContainer width="100%" height={240}>
                  <AreaChart
                    data={trendChartData}
                    margin={{ top: 12, right: 16, left: -16, bottom: 4 }}
                  >
                    <defs>
                      <linearGradient id="callsGradient" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#6c5ffc" stopOpacity={0.26} />
                        <stop offset="95%" stopColor="#6c5ffc" stopOpacity={0.0} />
                      </linearGradient>
                      <linearGradient id="connGradient" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#05c3fb" stopOpacity={0.22} />
                        <stop offset="95%" stopColor="#05c3fb" stopOpacity={0.0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#eaedf1" />
                    <XAxis
                      dataKey="day"
                      stroke="#8c98a9"
                      fontSize={11}
                      tickLine={false}
                      axisLine={{ stroke: "#eaedf1" }}
                      dy={6}
                      interval={daysCount > 7 ? 4 : 0}
                    />
                    <YAxis
                      stroke="#8c98a9"
                      fontSize={11}
                      tickLine={false}
                      axisLine={false}
                      domain={[0, yMax]}
                      allowDecimals={false}
                    />
                    <Tooltip
                      content={<CustomChartTooltip />}
                      cursor={{ stroke: "#cbd5e1", strokeWidth: 1, strokeDasharray: "3 3" }}
                    />
                    {activeSeries.calls && (
                      <Area
                        type="monotone"
                        dataKey="calls"
                        name="Calls Made"
                        stroke="#6c5ffc"
                        strokeWidth={2.5}
                        fill="url(#callsGradient)"
                        dot={{ r: 3.5, fill: "#ffffff", stroke: "#6c5ffc", strokeWidth: 2 }}
                        activeDot={{ r: 5.5, fill: "#6c5ffc", stroke: "#ffffff", strokeWidth: 2.5 }}
                      />
                    )}
                    {activeSeries.connected && (
                      <Area
                        type="monotone"
                        dataKey="connected"
                        name="Connected"
                        stroke="#05c3fb"
                        strokeWidth={2.5}
                        fill="url(#connGradient)"
                        dot={{ r: 3.5, fill: "#ffffff", stroke: "#05c3fb", strokeWidth: 2 }}
                        activeDot={{ r: 5.5, fill: "#05c3fb", stroke: "#ffffff", strokeWidth: 2.5 }}
                      />
                    )}
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </Panel>

        <Panel
          title="Call Outcomes"
          icon={<Target size={16} />}
          subtitle={`${totalOutcomeCalls} total logged outcomes`}
          go={<Link to={`${BASE}/call-history`} className="tcd-go-btn">Go to <ArrowRight size={12} /></Link>}
        >

          <div className="haps-outcomes-body">
            <div className="haps-donut-col">
              {pieChartData.length > 0 ? (
                <div className="donut-relative-wrapper">
                  <ResponsiveContainer width={160} height={160}>
                    <PieChart>
                      <Pie
                        data={pieChartData}
                        dataKey="value"
                        nameKey="name"
                        innerRadius={52}
                        outerRadius={72}
                        paddingAngle={2}
                        strokeWidth={0}
                      >
                        {pieChartData.map((entry) => (
                          <Cell key={entry.name} fill={entry.color || "#14b8a6"} />
                        ))}
                      </Pie>
                      <Tooltip
                        contentStyle={{
                          background: "#1e293b",
                          color: "#ffffff",
                          borderRadius: 6,
                          fontSize: 11,
                          border: "none",
                          boxShadow: "0 4px 12px rgba(0, 0, 0, 0.15)",
                        }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="donut-center-content">
                    <span className="donut-center-rate">{totalOutcomeCalls}</span>
                    <span className="donut-center-sub">Calls</span>
                  </div>
                </div>
              ) : (
                <div className="tcd-donut-empty">
                  <strong>0</strong>
                  <span>No Calls</span>
                </div>
              )}
            </div>

            <div className="modern-outcomes-list">
              {outcomeData.map((item) => (
                <div className="modern-outcome-item" key={item.name}>
                  <div className="outcome-item-top">
                    <span className="outcome-item-dot" style={{ backgroundColor: item.color }} />
                    <span className="outcome-item-name">{item.name}</span>
                    <span className="outcome-item-count">{item.count}</span>
                  </div>
                  <div className="outcome-item-progress-track">
                    <div
                      className="outcome-item-progress-fill"
                      style={{
                        width: `${item.barWidth}%`,
                        backgroundColor: item.color,
                      }}
                    />
                  </div>
                  <div className="outcome-item-bottom">
                    <span>{item.pct}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </Panel>
      </div>

      {/* Row 4: Live Calling Desk */}
      <RecentCallsDesk
        enriched={enriched}
        assigned={assigned}
        pending={pending}
        today={today}
        followups={followups}
        can={can}
        refresh={refresh}
      />
    </div>
  );
}
