import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { FiAlertTriangle, FiClock, FiCoffee, FiPlay, FiRefreshCw, FiSettings, FiSquare } from "react-icons/fi";
import axios from "../../utils/axiosConfig";
import { accountStorage, AUTH_SYNC_EVENT } from "../../utils/authSession";
import { toast } from "react-toastify";
import "./BreakCard.css";

/**
 * The employee's break card on My Attendance.
 *
 * Working time counts up from clock-in and **stops while a break is running**. A company with fixed
 * breaks has those deducted on its own, so the button is only for an extra break; a company with no
 * fixed times gets a plain start/end button. Renders nothing when the company does not use breaks.
 */
const pad = value => String(value).padStart(2, "0");
const formatClock = seconds => {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  return `${pad(Math.floor(total / 3600))}:${pad(Math.floor((total % 3600) / 60))}:${pad(total % 60)}`;
};
const minutesLabel = minutes => {
  const total = Math.max(0, Math.round(Number(minutes) || 0));
  return total < 60 ? `${total}m` : `${Math.floor(total / 60)}h ${total % 60}m`;
};
const timeLabel = value => (value ? new Date(value).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }) : "");

const styles = {
  card: { background: "#fff", border: "1px solid #e6ebf3", borderRadius: 12, padding: 16, marginBottom: 16 },
  cardOnBreak: { borderColor: "#f59e0b", background: "#fffbeb" },
  row: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, flexWrap: "wrap" },
  label: { margin: 0, fontSize: 12, fontWeight: 700, color: "#64748b" },
  timer: { margin: "2px 0 0", fontSize: 30, fontWeight: 800, color: "#0f172a", letterSpacing: 1, fontVariantNumeric: "tabular-nums" },
  sub: { margin: "2px 0 0", fontSize: 12, color: "#64748b" },
  running: { margin: "2px 0 0", fontSize: 12, color: "#b45309", fontWeight: 700 },
  button: { padding: "10px 18px", borderRadius: 10, border: "none", color: "#fff", fontWeight: 800, fontSize: 14, cursor: "pointer" },
  start: { background: "#1845b8" },
  end: { background: "#b45309" },
  stats: { display: "flex", gap: 22, flexWrap: "wrap", marginTop: 14 },
  statLabel: { fontSize: 10, fontWeight: 700, color: "#94a3b8", textTransform: "uppercase", letterSpacing: 0.3 },
  statValue: { fontSize: 15, fontWeight: 800, color: "#0f172a" },
  note: { fontSize: 11, color: "#64748b", marginTop: 10 },
  reasonChip: { padding: "6px 12px", borderRadius: 8, border: "1px solid #e2e8f0", background: "#f1f5f9", color: "#334155", fontSize: 12, fontWeight: 700, cursor: "pointer" },
  reasonChipOn: { background: "#1845b8", borderColor: "#1845b8", color: "#fff" },
  overstay: { margin: "10px 0 0", fontSize: 12, color: "#b91c1c", fontWeight: 700 },
  history: { fontSize: 12, color: "#475569", marginTop: 4 },
};

export default function BreakCard({ variant = "attendance", initialData = null }) {
  const navigate = useNavigate();
  const [state, setState] = useState(initialData);
  const [loading, setLoading] = useState(!initialData);
  const [loadError, setLoadError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState("");
  const [, setTick] = useState(0);
  const loadedAtRef = useRef(Date.now());

  const canConfigureBreak = useMemo(() => {
    try {
      const raw = accountStorage.getItem("user");
      const currentUser = raw ? JSON.parse(raw) : null;
      if (!currentUser) return false;
      if (currentUser.isSuperAdmin || currentUser.superAdmin) return true;
      const roles = [
        currentUser.companyRole,
        currentUser.role,
        currentUser.jobRole,
        currentUser.userRole,
        currentUser.userType,
      ]
        .map(val => String(typeof val === "object" ? val?.name || val?.role || val?.code || "" : val || "").toLowerCase())
        .filter(Boolean);
      return roles.some(r => ["owner", "company_owner", "admin", "hr", "hr_manager", "super_admin", "superadmin"].includes(r));
    } catch {
      return false;
    }
  }, []);

  useEffect(() => {
    if (initialData) {
      setState(initialData);
      setLoading(false);
      loadedAtRef.current = Date.now();
    }
  }, [initialData]);

  const load = useCallback(async () => {
    try {
      const token = accountStorage.getItem("token");
      const res = await axios.get("/breaks/today", {
        cache: false,
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        timeout: 10000,
      });
      if (res.data?.success) {
        setState(res.data);
        setLoadError(false);
        loadedAtRef.current = Date.now();
      } else {
        setLoadError(true);
        setState(prev => prev || initialData || null);
      }
    } catch (error) {
      if (![401, 403, 404].includes(error?.response?.status)) {
        console.error("Failed to load break status:", error?.message);
      }
      setLoadError(true);
      setState(prev => prev || initialData || null);
    } finally {
      setLoading(false);
    }
  }, [initialData]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (!loadError) return undefined;
    const timer = window.setInterval(load, 10000);
    return () => window.clearInterval(timer);
  }, [loadError, load]);

  useEffect(() => {
    const refresh = () => { load(); };
    window.addEventListener("ciis-attendance-updated", refresh);
    window.addEventListener("ciis-break-updated", refresh);
    window.addEventListener(AUTH_SYNC_EVENT, refresh);
    return () => {
      window.removeEventListener("ciis-attendance-updated", refresh);
      window.removeEventListener("ciis-break-updated", refresh);
      window.removeEventListener(AUTH_SYNC_EVENT, refresh);
    };
  }, [load]);

  const ticking = Boolean(state?.isClockedIn || state?.onBreak);
  useEffect(() => {
    if (!ticking) return undefined;
    const timer = window.setInterval(() => setTick(value => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, [ticking]);

  const act = async action => {
    if (action === "start" && state?.policy?.requireReason && !reason) {
      toast.error("Pick what this break is for.");
      return;
    }
    try {
      setBusy(true);
      const body = action === "start" && reason ? { reason } : {};
      const res = await axios.post(`/breaks/${action}`, body);
      if (res.data?.success) {
        setState(res.data);
        loadedAtRef.current = Date.now();
        // Keep other open employee screens (especially Dashboard) in sync immediately.
        window.dispatchEvent(new Event("ciis-break-updated"));
        if (action === "stop") setReason("");
        if (res.data.warning) toast.warn(res.data.warning);
        else toast.success(res.data.message || "Done");
      }
    } catch (error) {
      toast.error(error?.response?.data?.message || `Could not ${action === "start" ? "start" : "end"} the break.`);
    } finally {
      setBusy(false);
    }
  };

  if (!state) {
    if (variant !== "dashboard") return null;
    return (
      <section className="dash-break-card" aria-label="Break Tracker" aria-live="polite">
        <strong>Break Tracker</strong>
        <span>{loading ? "Loading break status…" : "Unable to load break status."}</span>
        {!loading && <button type="button" onClick={load}>Retry</button>}
      </section>
    );
  }
  if (!state.policy || state.policy.mode === "OFF") {
    if (variant !== "dashboard") return null;
    return (
      <section className="dash-break-card dash-break-emptyCard" aria-label="Break Tracker">
        <div className="dash-break-head">
          <div className="dash-break-titleWrap">
            <span className="dash-break-icon" aria-hidden="true"><FiCoffee size={17} /></span>
            <div>
              <strong>Break Tracker</strong>
              <small>Break policy not set</small>
            </div>
          </div>
          <span className="dash-break-badge is-idle">Not Set</span>
        </div>

        <div className="dash-break-emptyHero">
          <div className="dash-break-emptyIcon" aria-hidden="true">
            <FiClock size={18} />
          </div>
          <div className="dash-break-emptyCopy">
            <strong>Add Break Policy</strong>
            <p>
              {canConfigureBreak
                ? "Configure break timings or flexible limits in Attendance Settings to track breaks here."
                : "Breaks are not configured for your ID yet. Ask your HR or Admin to add your break policy."}
            </p>
          </div>
          <div className="dash-break-emptyActions">
            {canConfigureBreak ? (
              <button
                type="button"
                className="dash-break-btn is-start dash-break-emptyBtn"
                onClick={() => navigate("/ciisUser/emp-attendance")}
              >
                <FiSettings size={13} />
                <span>Add Break Settings</span>
              </button>
            ) : (
              <button
                type="button"
                className="dash-break-emptyRefresh"
                onClick={load}
                disabled={loading}
              >
                <FiRefreshCw size={12} />
                <span>{loading ? "Checking…" : "Refresh Status"}</span>
              </button>
            )}
          </div>
        </div>

        <div className="dash-break-stats">
          <div className="dash-break-stat">
            <span>Break Today</span>
            <strong>0m</strong>
          </div>
          <div className="dash-break-stat">
            <span>Breaks</span>
            <strong>0</strong>
          </div>
          <div className="dash-break-stat">
            <span>Status</span>
            <strong>Off</strong>
          </div>
        </div>
      </section>
    );
  }

  const { policy } = state;
  const isFixed = policy.mode === "FIXED";
  const onBreak = Boolean(state.onBreak && state.isClockedIn && !state.outTime);
  const limits = policy.limits || {};
  const cap = limits.enabled ? Number(limits.maxSingleBreakMinutes) || 0 : 0;
  const elapsed = Math.floor((Date.now() - loadedAtRef.current) / 1000);
  // Frozen while a break runs: those seconds belong to the break, not to work.
  const workingSeconds = state.isClockedIn && !onBreak
    ? (Number(state.workingSeconds) || 0) + Math.max(0, elapsed)
    : (Number(state.workingSeconds) || 0);
  const startedAtMs = state.runningBreak?.start ? new Date(state.runningBreak.start).getTime() : NaN;
  const breakSeconds = onBreak
    ? (Number.isFinite(startedAtMs) ? Math.max(0, Math.floor((Date.now() - startedAtMs) / 1000)) : Math.max(0, elapsed))
    : 0;
  const runningMinutes = Math.floor(breakSeconds / 60);
  const overstayWarning = onBreak && cap > 0 && runningMinutes >= cap
    ? `This break is ${runningMinutes - cap} minute${runningMinutes - cap === 1 ? "" : "s"} over the ${cap}-minute limit. Your admin has been told.`
    : "";

  if (variant === "dashboard") {
    const completedBreaks = (state.breaks || []).filter(entry => entry.end).slice(-2).reverse();
    const statusText = onBreak ? "On Break" : state.isClockedIn ? "Ready" : "Clock In First";
    const statusClass = onBreak ? "is-break" : state.isClockedIn ? "is-live" : "is-idle";
    const policySummary = isFixed
      ? (state.nextFixedBreak
        ? `Next: ${state.nextFixedBreak.name} ${state.nextFixedBreak.start}–${state.nextFixedBreak.end}`
        : "Fixed breaks auto-deducted")
      : "Flexible break tracking";

    return (
      <section className={`dash-break-card${onBreak ? " is-on-break" : ""}`} aria-label="Break Tracker">
        <div className="dash-break-head">
          <div className="dash-break-titleWrap">
            <span className="dash-break-icon" aria-hidden="true"><FiCoffee size={17} /></span>
            <div>
              <strong>{onBreak ? (state.runningBreak?.label || "On Break") : "Break Tracker"}</strong>
              <small>{policySummary}</small>
            </div>
          </div>
          <span className={`dash-break-badge ${statusClass}`}>
            {onBreak && <i className="dash-break-pulse" aria-hidden="true" />}
            {statusText}
          </span>
        </div>

        <div className="dash-break-hero">
          <div className="dash-break-timerBox">
            <span className="dash-break-eyebrow">
              {onBreak ? "Break running" : "Working time"}
            </span>
            <strong className="dash-break-timer">
              {formatClock(onBreak ? breakSeconds : workingSeconds)}
            </strong>
            <span className="dash-break-sub">
              {onBreak
                ? `Work paused · Net ${formatClock(workingSeconds)}`
                : `Today's break: ${minutesLabel(state.breakMinutes)}`}
            </span>
          </div>
          <button
            type="button"
            className={`dash-break-btn ${onBreak ? "is-end" : "is-start"}`}
            disabled={busy || !state.isClockedIn}
            onClick={() => act(onBreak ? "stop" : "start")}
          >
            {onBreak ? <FiSquare size={12} /> : <FiPlay size={12} />}
            <span>{busy ? "Wait…" : onBreak ? "End Break" : (isFixed ? "Extra Break" : "Start Break")}</span>
          </button>
        </div>

        {!state.isClockedIn && (
          <div className="dash-break-alert is-info">
            <FiClock size={13} />
            <span>Clock in first to start or track a break.</span>
          </div>
        )}

        {overstayWarning && (
          <div className="dash-break-alert is-warn">
            <FiAlertTriangle size={13} />
            <span>{overstayWarning}</span>
          </div>
        )}

        {!onBreak && state.isClockedIn && (policy.reasons || []).length > 0 && (
          <div className="dash-break-reasons">
            <div className="dash-break-reasonHead">
              <strong>Break reason</strong>
              <span className={policy.requireReason ? "is-req" : ""}>
                {policy.requireReason ? "Required" : "Optional"}
              </span>
            </div>
            <div className="dash-break-chips">
              {policy.reasons.map(item => (
                <button
                  key={item}
                  type="button"
                  className={`dash-break-chip${reason === item ? " is-active" : ""}`}
                  onClick={() => setReason(reason === item ? "" : item)}
                >
                  {item}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="dash-break-stats">
          <div className="dash-break-stat">
            <span>Break Today</span>
            <strong>{minutesLabel(state.breakMinutes)}</strong>
          </div>
          <div className="dash-break-stat">
            <span>Breaks</span>
            <strong>
              {state.breakCount}
              {limits.enabled && limits.maxBreaksPerDay ? ` / ${limits.maxBreaksPerDay}` : ""}
            </strong>
          </div>
          <div className="dash-break-stat">
            <span>{isFixed ? "Scheduled" : limits.enabled && limits.maxMinutesPerDay ? "Allowed" : "Gross"}</span>
            <strong>
              {isFixed
                ? minutesLabel(state.autoBreakMinutes)
                : limits.enabled && limits.maxMinutesPerDay
                  ? minutesLabel(limits.maxMinutesPerDay)
                  : (state.grossTime || "—")}
            </strong>
          </div>
        </div>

        {completedBreaks.length > 0 && (
          <div className="dash-break-history">
            {completedBreaks.map((entry, index) => (
              <div key={`${entry.start}-${index}`} className="dash-break-historyRow">
                <span>
                  <FiClock size={11} />
                  {entry.label} · {timeLabel(entry.start)}–{timeLabel(entry.end)}
                </span>
                <b>{minutesLabel(entry.minutes)}</b>
              </div>
            ))}
          </div>
        )}

        {limits.enabled && (limits.minGapMinutes > 0 || cap > 0) && (
          <p className="dash-break-policy">
            {[
              limits.minGapMinutes > 0 ? `${limits.minGapMinutes}m gap between breaks` : "",
              cap > 0 ? `Max ${cap}m per break` : "",
            ].filter(Boolean).join(" · ")}
            {limits.enforce === "BLOCK" ? " (enforced)" : ""}
          </p>
        )}
      </section>
    );
  }

  return (
    <div style={{ ...styles.card, ...(onBreak ? styles.cardOnBreak : {}) }}>
      <div style={styles.row}>
        <div>
          <p style={styles.label}>{onBreak ? `On break · ${state.runningBreak?.label || "Break"}` : "Working time"}</p>
          <p style={styles.timer}>{formatClock(workingSeconds)}</p>
          {onBreak ? (
            <p style={styles.running}>{`Break running ${formatClock(breakSeconds)} · working time paused`}</p>
          ) : (
            <p style={styles.sub}>
              {isFixed
                ? (state.nextFixedBreak
                  ? `Next break: ${state.nextFixedBreak.name} ${state.nextFixedBreak.start}–${state.nextFixedBreak.end}`
                  : "Scheduled breaks are deducted automatically")
                : "Take a break whenever you can"}
            </p>
          )}
          {!state.isClockedIn && <p style={styles.note}>Clock in first to use breaks.</p>}
        </div>
        <button
          type="button"
          style={{ ...styles.button, ...(onBreak ? styles.end : styles.start), opacity: busy || !state.isClockedIn ? 0.6 : 1 }}
          disabled={busy || !state.isClockedIn}
          onClick={() => act(onBreak ? "stop" : "start")}
        >
          {busy ? "Please wait…" : onBreak ? "End break" : (isFixed ? "Extra break" : "Start break")}
        </button>
      </div>

      {!onBreak && state.isClockedIn && (policy.reasons || []).length > 0 && (
        <div style={{ marginTop: 14 }}>
          <div style={styles.statLabel}>
            {policy.requireReason ? "What is this break for? (required)" : "What is this break for? (optional)"}
          </div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 6 }}>
            {policy.reasons.map(item => (
              <button
                key={item}
                type="button"
                style={{ ...styles.reasonChip, ...(reason === item ? styles.reasonChipOn : {}) }}
                onClick={() => setReason(reason === item ? "" : item)}
              >
                {item}
              </button>
            ))}
          </div>
        </div>
      )}

      {overstayWarning && <p style={styles.overstay}>{overstayWarning}</p>}

      <div style={styles.stats}>
        <div>
          <div style={styles.statLabel}>Break today</div>
          <div style={styles.statValue}>{minutesLabel(state.breakMinutes)}</div>
        </div>
        {isFixed && (
          <div>
            <div style={styles.statLabel}>Scheduled</div>
            <div style={styles.statValue}>{minutesLabel(state.autoBreakMinutes)}</div>
          </div>
        )}
        <div>
          <div style={styles.statLabel}>Breaks taken</div>
          <div style={styles.statValue}>
            {state.breakCount}{limits.enabled && limits.maxBreaksPerDay ? ` / ${limits.maxBreaksPerDay}` : ""}
          </div>
        </div>
        {limits.enabled && limits.maxMinutesPerDay ? (
          <div>
            <div style={styles.statLabel}>Allowed</div>
            <div style={styles.statValue}>{minutesLabel(limits.maxMinutesPerDay)}</div>
          </div>
        ) : null}
        <div>
          <div style={styles.statLabel}>Gross (in → now)</div>
          <div style={styles.statValue}>{state.grossTime}</div>
        </div>
      </div>

      {limits.enabled && (limits.minGapMinutes > 0 || cap > 0) && (
        <p style={styles.note}>
          {[
            limits.minGapMinutes > 0 ? `${limits.minGapMinutes} min between breaks` : "",
            cap > 0 ? `one break up to ${cap} min` : "",
          ].filter(Boolean).join(" · ")}
          {limits.enforce === "BLOCK" ? " (enforced)" : ""}
        </p>
      )}

      {isFixed && (policy.fixedBreaks || []).length > 0 && (
        <p style={styles.note}>
          {`Fixed breaks: ${policy.fixedBreaks.map(item => `${item.name} ${item.start}–${item.end}`).join(" · ")}`}
        </p>
      )}

      {(state.breaks || []).filter(entry => entry.end).slice(-4).reverse().map((entry, index) => (
        <div key={`${entry.start}-${index}`} style={styles.history}>
          {`${entry.label} · ${timeLabel(entry.start)}–${timeLabel(entry.end)} · ${minutesLabel(entry.minutes)}`}
        </div>
      ))}
    </div>
  );
}
