import React, { useState, useMemo } from "react";
import CallRecording, { hasRecording } from '../components/CallRecording';
import { Link } from "react-router-dom";
import {
  Phone,
  Eye,
  Filter,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  ArrowUp,
  Calendar,
  Check,
  CheckCircle,
  X,
  ExternalLink,
  Search
} from "lucide-react";
import { TELECALLER_BASE as BASE } from "./telecallerPages";
import { todayKey, outcomes, formatDate } from "./liveData";
import FollowupCalendar from "./FollowupCalendar";
import "./CallComponents.css";

export const day = (value) => String(value || "").slice(0, 10);

export const dateText = (value) =>
  value && !Number.isNaN(new Date(value).getTime())
    ? new Date(value).toLocaleString("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        ...(String(value).includes("T")
          ? { hour: "2-digit", minute: "2-digit", hour12: true }
          : {}),
      })
    : "—";

export const followStatus = (row) => {
  const raw = String(row?.status || "").toLowerCase();
  if (raw === "completed" || raw === "done") return "Completed";
  if (!day(row?.followUp)) return "Upcoming";
  return day(row.followUp) < todayKey()
    ? "Overdue"
    : day(row.followUp) === todayKey()
      ? "Today"
      : "Upcoming";
};

export const formatRelativeAge = (value) => {
  if (!value) return "—";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "—";
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  if (diffMs < 0) return formatDate(value);
  const diffMinutes = Math.floor(diffMs / (60 * 1000));
  const diffHours = Math.floor(diffMs / (60 * 60 * 1000));
  const diffDays = Math.floor(diffMs / (24 * 60 * 60 * 1000));
  if (diffMinutes < 1) return "Just now";
  if (diffMinutes < 60) return `${diffMinutes}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  if (diffDays === 1) return "1 day ago";
  if (diffDays < 30) return `${diffDays} days ago`;
  return formatDate(value);
};

const getBadgeClass = (key, val) => {
  if (key === "source") return "haps-badge source-facebook";
  if (key === "type") return "haps-badge type-neet";
  if (key === "callType") return val === "Inbound" ? "haps-badge calltype-inbound" : "haps-badge calltype-outbound";
  if (key === "outcome") {
    if (val === "Converted") return "haps-badge outcome-converted";
    if (val === "Follow-up") return "haps-badge outcome-followup";
    if (val === "Connected") return "haps-badge outcome-connected";
    if (val === "Interested") return "haps-badge outcome-interested";
    return "haps-badge outcome-default";
  }
  if (key === "priority") return val === "High" ? "haps-badge priority-high" : "haps-badge priority-normal";
  if (key === "status") return val === "Converted" ? "haps-badge outcome-converted" : "haps-badge source-facebook";
  if (key === "followStatus") {
    if (val === "Completed") return "haps-badge outcome-converted";
    return val === "Overdue" ? "haps-badge priority-high" : val === "Today" ? "haps-badge outcome-followup" : "haps-badge calltype-outbound";
  }
  return "haps-badge";
};

export function Stats({ items }) {
  return (
    <div className="haps-kpis-grid">
      {items.map((item) => {
        const label = item.label || item[0];
        const value = item.value !== undefined ? item.value : (item[1] !== undefined ? item[1] : 0);
        const Icon = item.Icon || item[2] || Phone;
        const tone = item.tone || item[3] || "purple";
        const hasBottom = item.changeText || item.hint || item.badgeText || item[4];
        const isClickable = typeof item.onClick === "function";
        const isActive = Boolean(item.active);

        return (
          <div
            className={`haps-kpi-card tone-${tone}${isClickable ? " is-clickable" : ""}${isActive ? " is-active" : ""}`}
            key={label}
            role={isClickable ? "button" : undefined}
            tabIndex={isClickable ? 0 : undefined}
            aria-pressed={isClickable ? isActive : undefined}
            onClick={isClickable ? item.onClick : undefined}
            onKeyDown={
              isClickable
                ? (e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      item.onClick();
                    }
                  }
                : undefined
            }
          >
            <div className="haps-kpi-top">
              <div className="haps-kpi-info-left">
                <span className="haps-kpi-label">{label}</span>
                <span className="haps-kpi-value">{value}</span>
              </div>
              <div className={`haps-kpi-icon-box tone-${tone}`}>
                <Icon size={18} />
              </div>
            </div>
            {hasBottom && (
              <div className={`haps-kpi-bottom tone-${tone}`}>
                <ArrowUp size={12} />
                <span>{item.badgeText || item.hint || item.changeText || item[4]}</span>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function Card({ title, children, action, className = "" }) {
  return (
    <section className={`haps-card ${className}`}>
      {title && (
        <header className="haps-card-header">
          <h2 className="haps-card-title">{title}</h2>
          {action}
        </header>
      )}
      <div className="haps-card-body">{children}</div>
    </section>
  );
}

export { FollowupCalendar };

export function DataTable({
  rows = [],
  kind = "history",
  can = () => false,
  title = "Recent Calls",
  showViewAll = false,
  emptyTitle,
  emptySubtitle,
  onCompleteFollowUp,
  onEditLead
}) {
  const [search, setSearch] = useState("");
  const [size, setSize] = useState(10);
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState({ key: "", asc: true });
  const [selectedCallRecord, setSelectedCallRecord] = useState(null);

  const columns = useMemo(() => {
    if (kind === "assigned") {
      return [
        ["id", "LEAD ID"],
        ["name", "LEAD"],
        ["phone", "PHONE"],
        ["source", "SOURCE"],
        ["type", "TYPE"],
        ["status", "STATUS"],
        ["assigned", "ASSIGNED AGE"]
      ];
    }
    if (kind === "pending") {
      return [
        ["id", "LEAD"],
        ["name", "NAME"],
        ["phone", "PHONE"],
        ["source", "SOURCE"],
        ["type", "LEAD TYPE"],
        ["status", "STATUS"],
        ["date", "LAST CALL"],
        ["followUp", "NEXT FOLLOW UP"],
        ["assigned", "ASSIGNED AGE"],
        ["priority", "PRIORITY"]
      ];
    }
    if (kind === "scheduled") {
      return [
        ["id", "LEAD"],
        ["name", "NAME"],
        ["phone", "PHONE"],
        ["source", "SOURCE"],
        ["type", "LEAD TYPE"],
        ["status", "STATUS"],
        ["date", "LAST CALL"],
        ["followUp", "SCHEDULED DATE"],
        ["assigned", "ASSIGNED AGE"],
        ["attempts", "ATTEMPTS"]
      ];
    }
    if (kind === "completed") {
      return [
        ["id", "LEAD"],
        ["name", "NAME"],
        ["phone", "PHONE"],
        ["source", "SOURCE"],
        ["type", "LEAD TYPE"],
        ["status", "LEAD STATUS"],
        ["outcome", "OUTCOME"],
        ["callType", "CALL TYPE"],
        ["date", "COMPLETED AT"],
        ["attempts", "ATTEMPTS"]
      ];
    }
    if (kind === "follow-ups") {
      return [
        ["id", "LEAD"],
        ["name", "NAME"],
        ["phone", "PHONE"],
        ["source", "SOURCE"],
        ["type", "LEAD TYPE"],
        ["followStatus", "FOLLOW-UP STATUS"],
        ["followUp", "NEXT FOLLOW UP"],
        ["priority", "PRIORITY"]
      ];
    }
    if (kind === "converted") {
      return [
        ["id", "LEAD ID"],
        ["name", "CUSTOMER"],
        ["phone", "CONTACT"],
        ["source", "SOURCE"],
        ["type", "TYPE"],
        ["date", "CONVERTED ON"],
        ["status", "STATUS"]
      ];
    }
    return [
      ["id", "LEAD"],
      ["name", "NAME"],
      ["phone", "PHONE"],
      ["source", "SOURCE"],
      ["type", "LEAD TYPE"],
      ["callType", "CALL TYPE"],
      ["outcome", "OUTCOME"],
      ["notes", "REMARKS"],
      ["date", "CALL TIME"]
    ];
  }, [kind]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows
      .filter((row) => {
        if (!q) return true;
        return [row.id, row.name, row.phone, row.source, row.type, row.status, row.outcome, row.notes]
          .some((v) => String(v || "").toLowerCase().includes(q));
      })
      .sort((a, b) => {
        if (!sort.key) return 0;
        const valA = sort.key === "followStatus" ? followStatus(a) : a[sort.key];
        const valB = sort.key === "followStatus" ? followStatus(b) : b[sort.key];
        return String(valA || "").localeCompare(String(valB || "")) * (sort.asc ? 1 : -1);
      });
  }, [rows, search, sort]);

  const pages = Math.max(1, Math.ceil(filtered.length / size));
  const current = Math.min(page, pages);
  const visible = filtered.slice((current - 1) * size, current * size);

  return (
    <section className="haps-card haps-table-card">
      <header className="haps-card-header">
        <div className="haps-card-title-row">
          <h2 className="haps-card-title">{title}</h2>
          <span className="haps-records-badge">{filtered.length} {filtered.length === 1 ? "record" : "records"}</span>
        </div>
        {showViewAll && can("call-history") && (
          <Link to={`${BASE}/call-history`} className="haps-btn-view-all">
            <Eye size={13} /> View All
          </Link>
        )}
      </header>

      {kind !== "converted" && (
        <div className="haps-table-toolbar">
          <div className="haps-entries-select">
            <span>Show</span>
            <select
              value={size}
              onChange={(e) => {
                setSize(Number(e.target.value));
                setPage(1);
              }}
            >
              {[10, 25, 50].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
            <span>entries</span>
          </div>
          <div className="haps-search-box">
            <div className="haps-search-input-wrap">
              <Search size={14} className="haps-search-icon" aria-hidden="true" />
              <input
                type="text"
                placeholder="Search lead, phone, source..."
                aria-label={`Search ${title}`}
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
              />
              {search && (
                <button
                  type="button"
                  className="haps-search-clear"
                  aria-label="Clear search"
                  onClick={() => {
                    setSearch("");
                    setPage(1);
                  }}
                >
                  <X size={13} />
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      <div className="haps-table-wrap">
        <table className="haps-data-table">
          <thead>
            <tr>
              {kind !== "converted" && (
                <th style={{ width: "65px" }}>
                  <div className="haps-th-content">
                    SL. NO. <span className="haps-sort-arrows">⇅</span>
                  </div>
                </th>
              )}
              {columns.map(([key, label]) => (
                <th key={key}>
                  <button
                    type="button"
                    className="haps-th-btn"
                    onClick={() => setSort({ key, asc: sort.key === key ? !sort.asc : true })}
                  >
                    {label} {sort.key === key ? (sort.asc ? "↑" : "↓") : ""}
                  </button>
                </th>
              ))}
              <th style={{ width: kind === "converted" ? "95px" : "120px", textAlign: "center" }}>ACTION</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((row, index) => (
              <tr key={row.followUpId || row.rowId || `${row.id}-${row.followUp || index}-${index}`}>
                {kind !== "converted" && (
                  <td data-label="SL. NO." className="haps-td-sl">
                    {(current - 1) * size + index + 1}
                  </td>
                )}
                {columns.map(([key, colLabel]) => (
                  <td key={key} data-label={colLabel} className={`haps-td-${key}`}>
                    {key === "id" ? (
                      can("lead-detail") ? (
                        <Link
                          to={`${BASE}/lead-detail/${row.id}`}
                          className="haps-lead-code"
                          title={`Lead ID: #${row.id} (Click to view)`}
                          style={{ textDecoration: 'none' }}
                        >
                          #{row.id}
                        </Link>
                      ) : (
                        <span className="haps-lead-code" title={`Lead ID: #${row.id}`}>
                          #{row.id}
                        </span>
                      )
                    ) : key === "name" ? (
                      <div className="haps-lead-name-wrap">
                        <span className="haps-lead-avatar" aria-hidden="true">
                          {(row.name || "L").trim().charAt(0).toUpperCase()}
                        </span>
                        <div className="haps-lead-info-cell">
                          <span className="haps-lead-name">{row.name}</span>
                          {row.missedCallAt && <span className="haps-missed-badge">Missed call · call back</span>}
                          {(kind === "assigned" || kind === "converted") && (
                            <small className="haps-lead-sub" title={row.notes || row.remarks || ""}>
                              {kind === "converted"
                                ? (row.email || "—")
                                : (row.notes || row.remarks || row.interest || row.course || "Inquiry")}
                            </small>
                          )}
                        </div>
                      </div>
                    ) : key === "phone" ? (
                      row.phone ? (
                        <a href={`tel:${row.phone}`} className="haps-lead-phone-link">
                          {row.phone}
                        </a>
                      ) : (
                        <span className="haps-lead-phone">—</span>
                      )
                    ) : key === "notes" ? (
                      <span className="haps-remarks-text">{row.notes || "—"}</span>
                    ) : key === "followStatus" ? (
                      <span className={getBadgeClass(key, followStatus(row))}>
                        {followStatus(row)}
                      </span>
                    ) : (kind === "pending" || kind === "scheduled") && key === "date" ? (
                      row.date ? (
                        <div className="haps-time-cell">
                          <span className="haps-time-main">{formatDate(row.date)}</span>
                          <span className="haps-time-sub">{row.timeAgo || ""}</span>
                        </div>
                      ) : (
                        <span className="haps-badge outcome-interested">Never Called</span>
                      )
                    ) : kind === "pending" && key === "followUp" ? (
                      <span className="haps-badge calltype-outbound">
                        {row.followUp ? formatDate(row.followUp) : "Not Scheduled"}
                      </span>
                    ) : kind === "scheduled" && key === "followUp" ? (
                      row.followUp ? (
                        <div className="haps-time-cell">
                          <span className="haps-time-main">{formatDate(row.followUp)}</span>
                        </div>
                      ) : (
                        <span className="haps-badge calltype-outbound">Not Scheduled</span>
                      )
                    ) : key === "attempts" ? (
                      <span className="haps-attempts-badge">{row.attempts !== undefined ? row.attempts : 0}</span>
                    ) : kind === "assigned" && key === "assigned" ? (
                      <span className="haps-assigned-age" title={`Assigned: ${formatDate(row.assigned)}`}>
                        {formatRelativeAge(row.assigned)}
                      </span>
                    ) : kind === "converted" && key === "status" ? (
                      <span className="haps-badge-pill-green">
                        <CheckCircle size={11} style={{ marginRight: 3, verticalAlign: "-1px" }} /> Converted
                      </span>
                    ) : kind === "converted" && key === "date" ? (
                      <span className="haps-time-main">{formatDate(row.date)}</span>
                    ) : ["date", "followUp", "assigned"].includes(key) ? (
                      row[key] || key === "assigned" ? (
                        <div className="haps-time-cell">
                          <span className="haps-time-main">{formatDate(row[key])}</span>
                          <span className="haps-time-sub">{row.timeAgo || ""}</span>
                        </div>
                      ) : (
                        "—"
                      )
                    ) : ["source", "type", "status", "outcome", "callType", "priority"].includes(key) ? (
                      <span className={getBadgeClass(key, row[key] || (key === "priority" ? "High" : key === "status" ? "Assigned" : ""))}>
                        {row[key] || (key === "priority" ? "High" : key === "status" ? "Assigned" : "—")}
                      </span>
                    ) : (
                      row[key] || "—"
                    )}
                  </td>
                ))}
                <td data-label="ACTION" className="haps-td-action" style={{ textAlign: "center" }}>
                  {kind === "converted" ? (
                    can("lead-detail") && (
                      <Link
                        className="haps-btn-view-pill"
                        title={`View ${row.name}`}
                        to={`${BASE}/lead-detail/${row.id}`}
                      >
                        <Eye size={12} /> View
                      </Link>
                    )
                  ) : kind === "history" ? (
                    <div className="haps-actions-group">
                      <button
                        type="button"
                        className="haps-icon-btn haps-view-btn"
                        title={`View Call Log for ${row.name}`}
                        onClick={() => setSelectedCallRecord(row)}
                        style={{ cursor: "pointer" }}
                      >
                        <Eye size={13} />
                      </button>
                      {hasRecording(row.recordingUrl) && <CallRecording url={row.recordingUrl} compact />}
                    </div>
                  ) : (
                    <div className="haps-actions-group">
                      {kind === "assigned" && onEditLead && <button type="button" className="haps-icon-btn" title={`Edit ${row.name}`} aria-label={`Edit ${row.name}`} onClick={() => onEditLead(row)}>✎</button>}
                      {kind !== "converted" && kind !== "completed" && can("call-workspace") && (
                        <Link
                          className="haps-call-pill-btn"
                          title={`Call ${row.name}`}
                          to={`${BASE}/call-workspace/${row.id}`}
                        >
                          <Phone size={12} /> <span>Call</span>
                        </Link>
                      )}
                      {can("lead-detail") && (
                        <Link
                          className="haps-icon-btn haps-view-btn"
                          title={`View ${row.name}`}
                          to={`${BASE}/lead-detail/${row.id}`}
                        >
                          <Eye size={13} />
                        </Link>
                      )}
                      {kind === "follow-ups" && onCompleteFollowUp && row.status !== "done" && row.status !== "Completed" && (
                        <button
                          type="button"
                          className="haps-icon-btn"
                          style={{ color: "#10b981", borderColor: "#a7f3d0", background: "#ecfdf5", cursor: "pointer" }}
                          title="Complete Follow-up"
                          onClick={() => onCompleteFollowUp(row)}
                        >
                          <Check size={13} />
                        </button>
                      )}
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {!visible.length && (
          <div className="haps-empty-state">
            <div className="haps-empty-icon-wrap">
              <Calendar size={28} />
            </div>
            <p className="haps-empty-title">{emptyTitle || `No ${title.toLowerCase()} found.`}</p>
            <p className="haps-empty-sub">
              {emptySubtitle || "Your records will appear here as activity occurs."}
            </p>
          </div>
        )}
      </div>

      {kind !== "converted" && (
        <footer className="haps-table-footer">
          <span className="haps-pagination-info">
            Showing {filtered.length ? (current - 1) * size + 1 : 0} to{" "}
            {Math.min(current * size, filtered.length)} of {filtered.length} entries
          </span>
          <div className="haps-pagination-controls">
            <button
              type="button"
              disabled={current === 1}
              onClick={() => setPage(1)}
              aria-label="First page"
            >
              <ChevronsLeft size={14} />
            </button>
            <button
              type="button"
              disabled={current === 1}
              onClick={() => setPage(current - 1)}
              aria-label="Previous page"
            >
              <ChevronLeft size={14} />
            </button>
            {(() => {
              const pageNumbers = [];
              const delta = 2;
              const rangeLeft = Math.max(2, current - delta);
              const rangeRight = Math.min(pages - 1, current + delta);

              pageNumbers.push(1);
              if (rangeLeft > 2) pageNumbers.push('...');
              for (let i = rangeLeft; i <= rangeRight; i++) {
                pageNumbers.push(i);
              }
              if (rangeRight < pages - 1) pageNumbers.push('...');
              if (pages > 1) pageNumbers.push(pages);

              return pageNumbers.map((p, idx) =>
                p === '...' ? (
                  <span key={`ellip-${idx}`} style={{ padding: '0 6px', alignSelf: 'center', color: '#94a3b8', fontSize: '12px' }}>
                    ...
                  </span>
                ) : (
                  <button
                    key={p}
                    type="button"
                    className={current === p ? "active" : ""}
                    onClick={() => setPage(p)}
                  >
                    {p}
                  </button>
                )
              );
            })()}
            <button
              type="button"
              disabled={current === pages}
              onClick={() => setPage(current + 1)}
              aria-label="Next page"
            >
              <ChevronRight size={14} />
            </button>
            <button
              type="button"
              disabled={current === pages}
              onClick={() => setPage(pages)}
              aria-label="Last page"
            >
              <ChevronsRight size={14} />
            </button>
          </div>
        </footer>
      )}

      {selectedCallRecord && (
        <div className="haps-modal-overlay" onClick={() => setSelectedCallRecord(null)}>
          <div className="haps-modal-container" onClick={(e) => e.stopPropagation()}>
            <div className="haps-modal-header">
              <div className="haps-modal-title-group">
                <span className="haps-modal-badge">
                  #{selectedCallRecord.id}
                </span>
                <h3>Call Log Details</h3>
              </div>
              <button
                type="button"
                className="haps-modal-close-btn"
                onClick={() => setSelectedCallRecord(null)}
                aria-label="Close modal"
              >
                <X size={18} />
              </button>
            </div>

            <div className="haps-modal-body">
              <div className="haps-modal-grid">
                <div className="haps-modal-cell">
                  <span className="haps-modal-cell-label">Contact / Lead</span>
                  <span className="haps-modal-cell-val font-semibold">{selectedCallRecord.name || "—"}</span>
                </div>

                <div className="haps-modal-cell">
                  <span className="haps-modal-cell-label">Phone Number</span>
                  <span className="haps-modal-cell-val">
                    {selectedCallRecord.phone ? (
                      <a href={`tel:${selectedCallRecord.phone}`} style={{ color: "#6366f1", textDecoration: "none", fontWeight: 600 }}>
                        {selectedCallRecord.phone}
                      </a>
                    ) : "—"}
                  </span>
                </div>

                <div className="haps-modal-cell">
                  <span className="haps-modal-cell-label">Call Type</span>
                  <span className="haps-modal-cell-val">
                    <span className={getBadgeClass("callType", selectedCallRecord.callType || "Outbound")}>
                      {selectedCallRecord.callType || "Outbound"}
                    </span>
                  </span>
                </div>

                <div className="haps-modal-cell">
                  <span className="haps-modal-cell-label">Call Outcome</span>
                  <span className="haps-modal-cell-val">
                    <span className={getBadgeClass("outcome", selectedCallRecord.outcome || "Answered")}>
                      {selectedCallRecord.outcome || "—"}
                    </span>
                  </span>
                </div>

                <div className="haps-modal-cell">
                  <span className="haps-modal-cell-label">Call Date & Time</span>
                  <span className="haps-modal-cell-val">
                    {formatDate(selectedCallRecord.date)}
                  </span>
                </div>

                <div className="haps-modal-cell">
                  <span className="haps-modal-cell-label">Call Duration</span>
                  <span className="haps-modal-cell-val">
                    {selectedCallRecord.duration ? `${selectedCallRecord.duration}s` : "—"}
                  </span>
                </div>

                <div className="haps-modal-cell">
                  <span className="haps-modal-cell-label">Lead Source</span>
                  <span className="haps-modal-cell-val">
                    <span className={getBadgeClass("source", selectedCallRecord.source)}>
                      {selectedCallRecord.source || "—"}
                    </span>
                  </span>
                </div>

                <div className="haps-modal-cell">
                  <span className="haps-modal-cell-label">Lead Type</span>
                  <span className="haps-modal-cell-val">
                    <span className={getBadgeClass("type", selectedCallRecord.type)}>
                      {selectedCallRecord.type || "—"}
                    </span>
                  </span>
                </div>

                {selectedCallRecord.followUp && (
                  <div className="haps-modal-cell full-width">
                    <span className="haps-modal-cell-label">Scheduled Follow-up</span>
                    <span className="haps-modal-cell-val">
                      {formatDate(selectedCallRecord.followUp)}
                    </span>
                  </div>
                )}

                <div className="haps-modal-cell full-width">
                  <span className="haps-modal-cell-label">Call Recording</span>
                  <CallRecording url={selectedCallRecord.recordingUrl} />
                </div>

                <div className="haps-modal-cell full-width">
                  <span className="haps-modal-cell-label">Remarks & Notes</span>
                  <div className="haps-modal-remarks-box">
                    {selectedCallRecord.notes || selectedCallRecord.remarks || "No remarks or notes recorded for this call."}
                  </div>
                </div>
              </div>
            </div>

            <div className="haps-modal-footer">
              <button
                type="button"
                className="haps-modal-btn"
                onClick={() => setSelectedCallRecord(null)}
              >
                Close
              </button>
              {can("call-workspace") && (
                <Link
                  to={`${BASE}/call-workspace/${selectedCallRecord.id}`}
                  className="haps-modal-btn"
                >
                  <Phone size={13} /> Call Workspace
                </Link>
              )}
              {can("lead-detail") && (
                <Link
                  to={`${BASE}/lead-detail/${selectedCallRecord.id}`}
                  className="haps-modal-btn primary"
                >
                  Full Profile <ExternalLink size={13} />
                </Link>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

export function Filters({ onApply, kind, rows = [] }) {
  const [values, setValues] = useState({});
  const activeCount = Object.values(values).filter(Boolean).length;

  const field = (key, label, options, type = "text", placeholder = "") => (
    <label key={key} className="haps-filter-label">
      <span>{label}</span>
      {options ? (
        <select
          value={values[key] || ""}
          onChange={(e) => setValues({ ...values, [key]: e.target.value })}
        >
          <option value="">{placeholder || `All ${label}`}</option>
          {options.map((opt) => (
            <option key={opt} value={opt}>
              {opt}
            </option>
          ))}
        </select>
      ) : (
        <input
          type={type}
          placeholder={placeholder}
          value={values[key] || ""}
          onChange={(e) => setValues({ ...values, [key]: e.target.value })}
        />
      )}
    </label>
  );

  return (
    <form
      className="haps-card haps-filters-bar"
      onSubmit={(e) => {
        e.preventDefault();
        onApply(values);
      }}
    >
      <div className="haps-filters-head">
        <div className="haps-filters-title">
          <Filter size={14} aria-hidden="true" />
          <span>Refine Queue</span>
          {activeCount > 0 && (
            <span className="haps-filters-active-badge">{activeCount} active</span>
          )}
        </div>
      </div>

      <div className="haps-filters-grid">
        {kind === "pending" ? (
          <>
            {field("source", "Lead Source", [...new Set(rows.map(row => row.source).filter(Boolean))], null, "All Sources")}
            {field("type", "Lead Type", [...new Set(rows.map(row => row.type).filter(Boolean))], null, "All Types")}
            {field("status", "Status", ["Assigned", "Interested", "Follow-up"], null, "All Status")}
            {field("attempts", "Attempts", ["Never Called", "1–3 Calls", "4+ Calls"], null, "Any")}
          </>
        ) : kind === "scheduled" ? (
          <>
            {field("scheduledDate", "Schedule Date", null, "date", "01 Sep, 2026")}
            {field("scheduleStatus", "Schedule Status", ["Pending", "Today", "Upcoming", "Overdue"], null, "All")}
            {field("source", "Lead Source", [...new Set(rows.map(row => row.source).filter(Boolean))], null, "All Sources")}
            {field("type", "Lead Type", [...new Set(rows.map(row => row.type).filter(Boolean))], null, "All Types")}
          </>
        ) : kind === "completed" ? (
          <>
            {field("outcome", "Outcome", outcomes, null, "All Outcomes")}
            {field("callType", "Call Type", ["Outbound", "Inbound"], null, "All Types")}
            {field("source", "Lead Source", [...new Set(rows.map(row => row.source).filter(Boolean))], null, "All Sources")}
            {field("type", "Lead Type", [...new Set(rows.map(row => row.type).filter(Boolean))], null, "All Types")}
            {field("completedDate", "Completed Date", null, "date", "01 Sep, 2026")}
          </>
        ) : (
          <>
            {kind === "history" && field("search", "Search Lead", null, "text", "Search lead...")}
            {field("source", "Source", [...new Set(rows.map(row => row.source).filter(Boolean))], null, "Select Lead Source")}
            {field("type", "Lead Type", [...new Set(rows.map(row => row.type).filter(Boolean))], null, "Select Lead Type")}
            {kind === "assigned" && field("status", "Status", ["Assigned", "Follow-up", "Interested", "Need Callback"], null, "All Statuses")}
            {kind === "today" ? (
              field("callType", "Call Type", ["Outbound", "Inbound"], null, "All Calls")
            ) : (
              ["history", "completed"].includes(kind) && field("callType", "Call Types", ["Outbound", "Inbound"])
            )}
            {["history", "completed"].includes(kind) && field("outcome", "Outcomes", outcomes)}
            {kind === "today" && field("timeFrom", "Time From", null, "time", "--:--")}
            {kind === "today" && field("timeTo", "Time To", null, "time", "--:--")}
            {kind !== "today" && field("from", kind === "scheduled" ? "Schedule From" : "Date From", null, "date", "DD-MM-YYYY")}
            {kind !== "today" && field("to", "Date To", null, "date", "01 Sep, 2026")}
          </>
        )}

        <div className="haps-filter-buttons">
          <button className="haps-btn-apply" type="submit">
            <Filter size={13} /> Apply Filters
          </button>
          <button
            type="button"
            className="haps-btn-reset"
            onClick={() => {
              setValues({});
              onApply({});
            }}
            title="Reset filters"
            aria-label="Reset filters"
          >
            <RotateCcw size={13} />
          </button>
        </div>
      </div>
    </form>
  );
}
