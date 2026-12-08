import React, { useState, useMemo, useEffect } from "react";
import { Link } from "react-router-dom";
import {
  Calendar as CalendarIcon,
  CalendarCheck,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Eye,
  MessageCircle,
  Phone,
  Plus,
  Search,
  X,
} from "lucide-react";
import { TELECALLER_BASE as BASE } from "./telecallerPages";
import { localDateTime, todayKey } from "./liveData";
import "./FollowupCalendar.css";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const HOURS = Array.from({ length: 13 }, (_, idx) => idx + 8); // 8 AM – 8 PM

const pad2 = (n) => String(n).padStart(2, "0");
const toDateKey = (value) => String(value || "").slice(0, 10);

const toWhatsAppUrl = (phone) => {
  const digits = String(phone || "").replace(/\D/g, "");
  if (digits.length < 10) return "";
  return `https://wa.me/${digits.length === 10 ? `91${digits}` : digits}`;
};

const shiftMonth = (monthStr, delta) => {
  const [y, m] = monthStr.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
};

const addDaysToKey = (dateKey, delta) => {
  const [y, m, d] = dateKey.split("-").map(Number);
  const dt = new Date(y, m - 1, d + delta);
  return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
};

const getWeekDays = (anchorDateKey) => {
  const [y, m, d] = anchorDateKey.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  const start = new Date(y, m - 1, d - dt.getDay());
  return Array.from({ length: 7 }, (_, idx) => {
    const cur = new Date(start.getFullYear(), start.getMonth(), start.getDate() + idx);
    return {
      dateKey: `${cur.getFullYear()}-${pad2(cur.getMonth() + 1)}-${pad2(cur.getDate())}`,
      dayNum: cur.getDate(),
      dow: WEEKDAYS[cur.getDay()],
      shortMonth: cur.toLocaleDateString("en-GB", { month: "short" }),
    };
  });
};

const formatHourLabel = (hour) => {
  const ampm = hour >= 12 ? "PM" : "AM";
  const h12 = hour % 12 || 12;
  return `${h12} ${ampm}`;
};

const formatMonthHeading = (monthStr) => {
  const [y, m] = monthStr.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
};

const formatSelectedDateHeading = (dateKey) => {
  if (!dateKey) return "Select a date";
  const [y, m, d] = dateKey.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
};

const formatWeekHeading = (weekDays) => {
  if (!weekDays.length) return "";
  const first = weekDays[0];
  const last = weekDays[weekDays.length - 1];
  return `${first.dayNum} ${first.shortMonth} – ${last.dayNum} ${last.shortMonth} ${last.dateKey.slice(0, 4)}`;
};

const parseHourMinute = (followUpValue) => {
  const str = String(followUpValue || "");
  if (!str.includes("T")) {
    return { hour: null, full: "Anytime", compact: "", hm: "10:30" };
  }
  const dt = new Date(str);
  if (!Number.isFinite(dt.getTime())) {
    return { hour: null, full: "Anytime", compact: "", hm: "10:30" };
  }
  const hour = dt.getHours();
  const minute = dt.getMinutes();
  const ampm = hour >= 12 ? "PM" : "AM";
  const h12 = hour % 12 || 12;
  const minStr = pad2(minute);
  return {
    hour,
    full: `${pad2(h12)}:${minStr} ${ampm}`,
    compact: `${h12}:${minStr}${ampm === "AM" ? "a" : "p"}`,
    hm: `${pad2(hour)}:${minStr}`,
  };
};

const getItemStatus = (row, today, tomorrow) => {
  const raw = String(row?.status || "").toLowerCase();
  if (raw === "completed" || raw === "done") return "completed";
  const dk = toDateKey(row?.followUp);
  if (!dk) return "upcoming";
  if (dk < today) return "overdue";
  if (dk === today) return "today";
  if (dk === tomorrow) return "tomorrow";
  return "upcoming";
};

const STATUS_LABEL = {
  overdue: "Overdue",
  today: "Today",
  tomorrow: "Tomorrow",
  upcoming: "Upcoming",
  completed: "Completed",
};

const buildCalendarCells = (monthStr) => {
  const [year, month] = monthStr.split("-").map(Number);
  const firstDayOffset = new Date(year, month - 1, 1).getDay();
  const daysInMonth = new Date(year, month, 0).getDate();
  const totalCells = Math.ceil((firstDayOffset + daysInMonth) / 7) * 7;
  const firstCellDate = new Date(year, month - 1, 1 - firstDayOffset);

  return Array.from({ length: totalCells }, (_, idx) => {
    const dt = new Date(
      firstCellDate.getFullYear(),
      firstCellDate.getMonth(),
      firstCellDate.getDate() + idx
    );
    const dateKey = `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
    const dow = dt.getDay();
    return {
      dateKey,
      dayNum: dt.getDate(),
      isCurrentMonth: dt.getMonth() === month - 1 && dt.getFullYear() === year,
      isWeekend: dow === 0 || dow === 6,
    };
  });
};

export default function FollowupCalendar({
  rows = [],
  leads = [],
  can = () => false,
  statusFilter: controlledFilter,
  onStatusFilterChange,
  onCompleteFollowUp,
  onRescheduleFollowUp,
  onCreateFollowUp,
}) {
  const today = todayKey();
  const tomorrow = addDaysToKey(today, 1);

  const [month, setMonth] = useState(() => today.slice(0, 7));
  const [selectedDate, setSelectedDate] = useState(() => today);
  const [localFilter, setLocalFilter] = useState("all");
  const statusFilter = controlledFilter ?? localFilter;
  const [showCompleted, setShowCompleted] = useState(false);

  useEffect(() => {
    if (statusFilter === "today") {
      setSelectedDate(today);
      setMonth(today.slice(0, 7));
    } else if (statusFilter === "tomorrow") {
      setSelectedDate(tomorrow);
      setMonth(tomorrow.slice(0, 7));
    }
  }, [statusFilter, today, tomorrow]);

  const [search, setSearch] = useState("");
  const [viewMode, setViewMode] = useState("month"); // "day" | "week" | "month"

  const [completingKey, setCompletingKey] = useState(null);
  const [copiedKey, setCopiedKey] = useState(null);
  const [rescheduleState, setRescheduleState] = useState(null);
  const [savingReschedule, setSavingReschedule] = useState(false);

  // Drag & Drop State
  const [draggedKey, setDraggedKey] = useState(null);
  const [dropTarget, setDropTarget] = useState(null);

  // Quick Schedule Modal State
  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
  const [leadQuery, setLeadQuery] = useState("");
  const [newFollowUp, setNewFollowUp] = useState({
    leadId: "",
    dateTime: `${today}T11:00`,
    priority: "medium",
    note: "",
  });
  const [creatingFollowUp, setCreatingFollowUp] = useState(false);

  const setStatusFilter = (next) => {
    if (typeof onStatusFilterChange === "function") {
      onStatusFilterChange(next);
    } else {
      setLocalFilter(next);
    }
  };

  const normalizedRows = useMemo(() => {
    return (Array.isArray(rows) ? rows : [])
      .map((row, idx) => {
        const dateKey = toDateKey(row.followUp);
        const itemStatus = getItemStatus(row, today, tomorrow);
        const time = parseHourMinute(row.followUp);
        return {
          ...row,
          _key: String(row.followUpId || `${row.id || "lead"}-${row.followUp || idx}-${idx}`),
          _dateKey: dateKey,
          _status: itemStatus,
          _hour: time.hour,
          _hm: time.hm,
          _timeFull: time.full,
          _timeCompact: time.compact,
        };
      })
      .sort((a, b) => {
        const dateCmp = String(a.followUp || "").localeCompare(String(b.followUp || ""));
        if (dateCmp !== 0) return dateCmp;
        return String(a.name || "").localeCompare(String(b.name || ""));
      });
  }, [rows, today, tomorrow]);

  const rowByKey = useMemo(
    () => new Map(normalizedRows.map((r) => [r._key, r])),
    [normalizedRows]
  );

  const visibleRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return normalizedRows.filter((row) => {
      if (q) {
        const match = [row.name, row.phone, row.source, row.type, row.notes]
          .filter(Boolean)
          .some((val) => String(val).toLowerCase().includes(q));
        if (!match) return false;
      }
      if (statusFilter === "all") {
        return showCompleted ? true : row._status !== "completed";
      }
      if (statusFilter === "upcoming") {
        return row._status === "upcoming" || row._status === "tomorrow";
      }
      return row._status === statusFilter;
    });
  }, [normalizedRows, search, statusFilter, showCompleted]);

  const eventsByDate = useMemo(() => {
    const map = new Map();
    for (const row of visibleRows) {
      if (!row._dateKey) continue;
      if (!map.has(row._dateKey)) map.set(row._dateKey, []);
      map.get(row._dateKey).push(row);
    }
    return map;
  }, [visibleRows]);

  const overdueList = useMemo(
    () => normalizedRows.filter((r) => r._status === "overdue"),
    [normalizedRows]
  );

  const calendarCells = useMemo(() => buildCalendarCells(month), [month]);
  const weekDays = useMemo(() => getWeekDays(selectedDate), [selectedDate]);

  const selectedDayItems = useMemo(
    () => eventsByDate.get(selectedDate) || [],
    [eventsByDate, selectedDate]
  );

  const showFilteredCollection =
    statusFilter === "overdue" || statusFilter === "upcoming";

  const inspectorItems = showFilteredCollection ? visibleRows : selectedDayItems;

  const dayTimedMap = useMemo(() => {
    const map = new Map();
    const unscheduled = [];
    for (const item of selectedDayItems) {
      if (item._hour === null || item._hour < 8 || item._hour > 20) {
        unscheduled.push(item);
      } else {
        if (!map.has(item._hour)) map.set(item._hour, []);
        map.get(item._hour).push(item);
      }
    }
    return { map, unscheduled };
  }, [selectedDayItems]);

  const now = new Date();
  const currentHour = now.getHours();
  const currentMinutePct = Math.round((now.getMinutes() / 60) * 100);

  const filteredModalLeads = useMemo(() => {
    const q = leadQuery.trim().toLowerCase();
    const list = Array.isArray(leads) ? leads : [];
    if (!q) return list;
    return list.filter((l) =>
      [l.name, l.phone, l.source].filter(Boolean).some((v) => String(v).toLowerCase().includes(q))
    );
  }, [leads, leadQuery]);

  // Navigation Handlers
  const handleJumpToday = () => {
    setMonth(today.slice(0, 7));
    setSelectedDate(today);
  };

  const handleStep = (delta) => {
    if (viewMode === "day") {
      const next = addDaysToKey(selectedDate, delta);
      setSelectedDate(next);
      setMonth(next.slice(0, 7));
    } else if (viewMode === "week") {
      const next = addDaysToKey(selectedDate, delta * 7);
      setSelectedDate(next);
      setMonth(next.slice(0, 7));
    } else {
      setMonth((m) => shiftMonth(m, delta));
    }
  };

  const handleSelectDate = (dateKey) => {
    setSelectedDate(dateKey);
    if (dateKey && dateKey.slice(0, 7) !== month) {
      setMonth(dateKey.slice(0, 7));
    }
    if (statusFilter !== "all") {
      setStatusFilter("all");
    }
  };

  // Drag & Drop Reschedule
  const handleDragStart = (e, row) => {
    if (!onRescheduleFollowUp || row._status === "completed") return;
    setDraggedKey(row._key);
    e.dataTransfer.setData("text/plain", row._key);
    e.dataTransfer.effectAllowed = "move";
  };

  const handleDropToSlot = async (e, targetDateKey, targetHour = null) => {
    e.preventDefault();
    const key = draggedKey || e.dataTransfer.getData("text/plain");
    setDraggedKey(null);
    setDropTarget(null);
    if (!key || !onRescheduleFollowUp) return;
    const row = rowByKey.get(key);
    if (!row || row._status === "completed") return;

    const hm = targetHour !== null ? `${pad2(targetHour)}:00` : row._hm || "10:30";
    const nextDateTime = `${targetDateKey}T${hm}`;
    if (row.followUp && row.followUp.slice(0, 16) === nextDateTime) return;
    await onRescheduleFollowUp(row, nextDateTime, row.notes);
    setSelectedDate(targetDateKey);
    setMonth(targetDateKey.slice(0, 7));
  };

  // Quick Schedule Modal
  const openScheduleModal = (dateKey = selectedDate, hour = 11) => {
    const firstLead = filteredModalLeads[0] || leads[0] || null;
    setLeadQuery("");
    setNewFollowUp({
      leadId: firstLead?.id || "",
      dateTime: `${dateKey || today}T${pad2(hour)}:00`,
      priority: "medium",
      note: "",
    });
    setScheduleModalOpen(true);
  };

  const submitScheduleModal = async (e) => {
    e.preventDefault();
    if (!onCreateFollowUp || !newFollowUp.leadId || !newFollowUp.dateTime || creatingFollowUp) return;
    setCreatingFollowUp(true);
    try {
      const ok = await onCreateFollowUp(newFollowUp);
      if (ok) {
        setScheduleModalOpen(false);
        const createdDate = newFollowUp.dateTime.slice(0, 10);
        if (createdDate) {
          setSelectedDate(createdDate);
          setMonth(createdDate.slice(0, 7));
        }
      }
    } finally {
      setCreatingFollowUp(false);
    }
  };

  const handleCompleteClick = async (row) => {
    if (!onCompleteFollowUp || completingKey) return;
    setCompletingKey(row._key);
    try {
      await onCompleteFollowUp(row);
    } finally {
      setCompletingKey(null);
    }
  };

  const handleCopyPhone = (phone, key) => {
    if (!phone) return;
    navigator.clipboard?.writeText(phone);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1500);
  };

  const openReschedule = (row) => {
    const defaultValue =
      row.followUp && row.followUp.includes("T")
        ? row.followUp.slice(0, 16)
        : `${tomorrow}T10:30`;
    setRescheduleState({
      key: row._key,
      dateTime: defaultValue,
      note: row.notes || "",
    });
  };

  const applyPreset = (presetType) => {
    let dt;
    if (presetType === "plus1h") {
      dt = new Date(Date.now() + 60 * 60000);
    } else if (presetType === "today5pm") {
      dt = new Date();
      dt.setHours(17, 0, 0, 0);
      if (dt.getTime() < Date.now()) dt.setDate(dt.getDate() + 1);
    } else {
      dt = new Date();
      dt.setDate(dt.getDate() + 1);
      dt.setHours(10, 30, 0, 0);
    }
    setRescheduleState((prev) => ({
      ...prev,
      dateTime: localDateTime(dt),
    }));
  };

  const submitReschedule = async (row) => {
    if (!onRescheduleFollowUp || !rescheduleState?.dateTime || savingReschedule) return;
    setSavingReschedule(true);
    try {
      await onRescheduleFollowUp(row, rescheduleState.dateTime, rescheduleState.note);
      setRescheduleState(null);
    } finally {
      setSavingReschedule(false);
    }
  };

  const renderCard = (row, showDate = false) => {
    const isRescheduling = rescheduleState?.key === row._key;
    const isCompleting = completingKey === row._key;
    const isCopied = copiedKey === row._key;
    const waUrl = toWhatsAppUrl(row.phone);

    return (
      <article
        key={row._key}
        className={`fc-card status-${row._status}`}
        draggable={Boolean(onRescheduleFollowUp && row._status !== "completed")}
        onDragStart={(e) => handleDragStart(e, row)}
      >
        <div className="fc-card-top">
          <span className="fc-card-time">
            <Clock size={11} />
            {showDate && row._dateKey
              ? `${formatSelectedDateHeading(row._dateKey)} · ${row._timeFull}`
              : row._timeFull}
          </span>
          <span className={`fc-status-dot-label ${row._status}`}>
            {STATUS_LABEL[row._status]}
          </span>
        </div>

        <div className="fc-card-lead-row">
          {can("lead-detail") && row.id ? (
            <Link to={`${BASE}/lead-detail/${row.id}`} className="fc-card-name">
              {row.name || "Unnamed Lead"}
            </Link>
          ) : (
            <span className="fc-card-name">{row.name || "Unnamed Lead"}</span>
          )}

          <div className="fc-card-meta">
            {row.phone ? (
              <>
                <a href={`tel:${row.phone}`} className="fc-phone-link">
                  {row.phone}
                </a>
                <button
                  type="button"
                  className="fc-copy-mini"
                  onClick={() => handleCopyPhone(row.phone, row._key)}
                  title="Copy phone"
                >
                  {isCopied ? <Check size={11} color="#047857" /> : <Copy size={11} />}
                </button>
              </>
            ) : (
              <span>No phone</span>
            )}
            {row.source && <span>· {row.source}</span>}
          </div>
        </div>

        {row.notes && <p className="fc-card-note">{row.notes}</p>}

        {isRescheduling ? (
          <div className="fc-reschedule-box">
            <div className="fc-preset-row">
              <button type="button" className="fc-preset-btn" onClick={() => applyPreset("plus1h")}>
                +1 Hr
              </button>
              <button type="button" className="fc-preset-btn" onClick={() => applyPreset("today5pm")}>
                Today 5 PM
              </button>
              <button type="button" className="fc-preset-btn" onClick={() => applyPreset("tomorrow10")}>
                Tom 10:30 AM
              </button>
            </div>
            <input
              type="datetime-local"
              className="fc-reschedule-input"
              value={rescheduleState.dateTime}
              onChange={(e) =>
                setRescheduleState((prev) => ({ ...prev, dateTime: e.target.value }))
              }
            />
            <input
              type="text"
              className="fc-reschedule-input"
              placeholder="Note (optional)"
              value={rescheduleState.note}
              onChange={(e) =>
                setRescheduleState((prev) => ({ ...prev, note: e.target.value }))
              }
            />
            <div className="fc-reschedule-actions">
              <button
                type="button"
                className="fc-act-btn"
                onClick={() => setRescheduleState(null)}
                disabled={savingReschedule}
              >
                Cancel
              </button>
              <button
                type="button"
                className="fc-act-btn primary"
                onClick={() => submitReschedule(row)}
                disabled={savingReschedule || !rescheduleState.dateTime}
              >
                {savingReschedule ? "Saving..." : "Save"}
              </button>
            </div>
          </div>
        ) : (
          <div className="fc-card-actions">
            {can("call-workspace") && row.id && row._status !== "completed" && (
              <Link
                to={`${BASE}/call-workspace/${row.id}`}
                className="fc-act-btn primary"
                title={`Call ${row.name}`}
              >
                <Phone size={11.5} /> Call
              </Link>
            )}
            {onRescheduleFollowUp && row._status !== "completed" && row.id && (
              <button
                type="button"
                className="fc-act-btn"
                onClick={() => openReschedule(row)}
                title="Reschedule"
              >
                <CalendarClock size={11.5} /> Move
              </button>
            )}
            {onCompleteFollowUp && row._status !== "completed" && (
              <button
                type="button"
                className="fc-act-btn success"
                onClick={() => handleCompleteClick(row)}
                disabled={isCompleting}
                title="Mark done"
              >
                <CheckCircle2 size={11.5} /> {isCompleting ? "..." : "Done"}
              </button>
            )}
            {waUrl && row._status !== "completed" && (
              <a
                href={waUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="fc-act-btn icon-only"
                title="WhatsApp"
                style={{ marginLeft: "auto", color: "#15803d" }}
              >
                <MessageCircle size={12.5} />
              </a>
            )}
            {can("lead-detail") && row.id && (
              <Link
                to={`${BASE}/lead-detail/${row.id}`}
                className="fc-act-btn icon-only"
                title="View Lead Profile"
                style={!waUrl || row._status === "completed" ? { marginLeft: "auto" } : undefined}
              >
                <Eye size={12.5} />
              </Link>
            )}
          </div>
        )}
      </article>
    );
  };

  const headingTitle =
    viewMode === "day"
      ? formatSelectedDateHeading(selectedDate)
      : viewMode === "week"
        ? formatWeekHeading(weekDays)
        : formatMonthHeading(month);

  return (
    <section className="fc-shell" aria-label="Follow-Up Calendar">
      {/* Single Clean Toolbar */}
      <header className="fc-toolbar">
        <div className="fc-toolbar-left">
          <div className="fc-nav-group" role="group" aria-label="Calendar navigation">
            <button
              type="button"
              className="fc-nav-btn"
              onClick={() => handleStep(-1)}
              aria-label="Previous"
            >
              <ChevronLeft size={15} />
            </button>
            <button
              type="button"
              className="fc-nav-btn fc-nav-today"
              onClick={handleJumpToday}
            >
              Today
            </button>
            <button
              type="button"
              className="fc-nav-btn"
              onClick={() => handleStep(1)}
              aria-label="Next"
            >
              <ChevronRight size={15} />
            </button>
          </div>

          <div className="fc-heading-btn-wrap">
            <h2 className="fc-title">{headingTitle}</h2>
            <label className="fc-hidden-picker" title="Jump to month or date">
              <CalendarIcon size={14} />
              {viewMode === "month" ? (
                <input
                  type="month"
                  value={month}
                  onChange={(e) => e.target.value && setMonth(e.target.value)}
                  aria-label="Pick month"
                />
              ) : (
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => {
                    if (e.target.value) {
                      setSelectedDate(e.target.value);
                      setMonth(e.target.value.slice(0, 7));
                    }
                  }}
                  aria-label="Pick date"
                />
              )}
            </label>
          </div>

          {statusFilter !== "all" && (
            <span className={`fc-active-filter-chip tone-${statusFilter}`}>
              Filter: {STATUS_LABEL[statusFilter] || statusFilter}
              <button
                type="button"
                onClick={() => setStatusFilter("all")}
                aria-label="Clear filter"
              >
                <X size={12} />
              </button>
            </span>
          )}
        </div>

        <div className="fc-toolbar-right">
          <div className="fc-search-wrap">
            <Search size={13} className="fc-search-icon" />
            <input
              type="text"
              className="fc-search-input"
              placeholder="Search lead..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search follow-ups"
            />
            {search && (
              <button
                type="button"
                className="fc-search-clear"
                onClick={() => setSearch("")}
                aria-label="Clear search"
              >
                <X size={12} />
              </button>
            )}
          </div>

          {statusFilter === "all" && (
            <button
              type="button"
              className={`fc-completed-toggle ${showCompleted ? "active" : ""}`}
              onClick={() => setShowCompleted((v) => !v)}
              title="Toggle completed follow-ups"
            >
              <CheckCircle2 size={12.5} />
              Done
            </button>
          )}

          <div className="fc-view-toggle" role="tablist" aria-label="Calendar view mode">
            {[
              ["day", "Day"],
              ["week", "Week"],
              ["month", "Month"],
            ].map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                role="tab"
                aria-selected={viewMode === mode}
                className={`fc-view-btn ${viewMode === mode ? "active" : ""}`}
                onClick={() => setViewMode(mode)}
              >
                {label}
              </button>
            ))}
          </div>

          {onCreateFollowUp && leads.length > 0 && (
            <button
              type="button"
              className="fc-primary-cta"
              onClick={() => openScheduleModal(selectedDate, 11)}
            >
              <Plus size={14} /> Schedule
            </button>
          )}
        </div>
      </header>

      {/* Main Split Body */}
      <div className="fc-split-body">
        <div className="fc-grid-panel">
          {viewMode === "day" && (
            <div className="fc-timeline-wrap">
              {dayTimedMap.unscheduled.length > 0 && (
                <div className="fc-allday-strip">
                  <span className="fc-allday-label">Other Hours:</span>
                  {dayTimedMap.unscheduled.map((ev) => (
                    <div
                      key={ev._key}
                      draggable={Boolean(onRescheduleFollowUp && ev._status !== "completed")}
                      onDragStart={(e) => handleDragStart(e, ev)}
                      className={`fc-event-pill status-${ev._status}`}
                    >
                      <span className="fc-event-time">{ev._timeCompact || "Any"}</span>
                      <span className="fc-event-name">{ev.name}</span>
                    </div>
                  ))}
                </div>
              )}

              <div className="fc-timeline-scroll">
                {HOURS.map((hour) => {
                  const slotItems = dayTimedMap.map.get(hour) || [];
                  const isNowHour = selectedDate === today && currentHour === hour;
                  const slotDropId = `day-${selectedDate}-${hour}`;
                  return (
                    <div
                      key={hour}
                      className={`fc-hour-row ${dropTarget === slotDropId ? "is-drop-target" : ""}`}
                      onDragOver={(e) => {
                        if (!onRescheduleFollowUp) return;
                        e.preventDefault();
                        setDropTarget(slotDropId);
                      }}
                      onDragLeave={() => setDropTarget((cur) => (cur === slotDropId ? null : cur))}
                      onDrop={(e) => handleDropToSlot(e, selectedDate, hour)}
                    >
                      <div className="fc-hour-label">{formatHourLabel(hour)}</div>
                      <div
                        className="fc-hour-slot"
                        onClick={() => {
                          if (!slotItems.length && onCreateFollowUp && leads.length > 0) {
                            openScheduleModal(selectedDate, hour);
                          }
                        }}
                      >
                        {isNowHour && (
                          <div
                            className="fc-now-line"
                            style={{ top: `${currentMinutePct}%` }}
                          >
                            <span className="fc-now-dot" />
                          </div>
                        )}
                        {slotItems.length > 0 ? (
                          slotItems.map((ev) => (
                            <div
                              key={ev._key}
                              draggable={Boolean(onRescheduleFollowUp && ev._status !== "completed")}
                              onDragStart={(e) => handleDragStart(e, ev)}
                              onClick={(e) => e.stopPropagation()}
                              className={`fc-slot-card status-${ev._status}`}
                            >
                              <span className="fc-slot-card-name">{ev.name}</span>
                              <span className="fc-slot-card-sub">
                                {ev._timeFull} {ev.phone ? `· ${ev.phone}` : ""}
                              </span>
                            </div>
                          ))
                        ) : (
                          onCreateFollowUp &&
                          leads.length > 0 && (
                            <span className="fc-slot-empty-hint">
                              + Schedule at {formatHourLabel(hour)}
                            </span>
                          )
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {viewMode === "week" && (
            <div className="fc-week-wrap">
              <div className="fc-week-head">
                <div className="fc-week-corner">IST</div>
                {weekDays.map((wd) => {
                  const isToday = wd.dateKey === today;
                  const isSelected = wd.dateKey === selectedDate;
                  return (
                    <div
                      key={wd.dateKey}
                      className={`fc-week-day-col-head ${isToday ? "is-today" : ""} ${isSelected ? "is-selected" : ""}`}
                      onClick={() => handleSelectDate(wd.dateKey)}
                    >
                      <span className="fc-week-dow">{wd.dow}</span>
                      <span
                        className="fc-day-num"
                        style={
                          isToday ? { background: "#4f46e5", color: "#fff" } : undefined
                        }
                      >
                        {wd.dayNum}
                      </span>
                    </div>
                  );
                })}
              </div>

              <div className="fc-week-scroll">
                {HOURS.map((hour) => (
                  <div key={hour} className="fc-week-hour-row">
                    <div className="fc-hour-label">{formatHourLabel(hour)}</div>
                    {weekDays.map((wd) => {
                      const cellEvents = (eventsByDate.get(wd.dateKey) || []).filter(
                        (ev) =>
                          ev._hour === hour ||
                          (hour === 8 && (ev._hour === null || ev._hour < 8)) ||
                          (hour === 20 && ev._hour !== null && ev._hour > 20)
                      );
                      const cellDropId = `week-${wd.dateKey}-${hour}`;
                      return (
                        <div
                          key={wd.dateKey}
                          className={`fc-week-cell ${dropTarget === cellDropId ? "is-drop-target" : ""}`}
                          onClick={() => {
                            handleSelectDate(wd.dateKey);
                            if (!cellEvents.length && onCreateFollowUp && leads.length > 0) {
                              openScheduleModal(wd.dateKey, hour);
                            }
                          }}
                          onDragOver={(e) => {
                            if (!onRescheduleFollowUp) return;
                            e.preventDefault();
                            setDropTarget(cellDropId);
                          }}
                          onDragLeave={() =>
                            setDropTarget((cur) => (cur === cellDropId ? null : cur))
                          }
                          onDrop={(e) => handleDropToSlot(e, wd.dateKey, hour)}
                        >
                          {cellEvents.map((ev) => (
                            <div
                              key={ev._key}
                              draggable={Boolean(
                                onRescheduleFollowUp && ev._status !== "completed"
                              )}
                              onDragStart={(e) => handleDragStart(e, ev)}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleSelectDate(wd.dateKey);
                              }}
                              className={`fc-event-pill status-${ev._status}`}
                              title={`${ev._timeFull} — ${ev.name}`}
                            >
                              {ev._timeCompact && (
                                <span className="fc-event-time">{ev._timeCompact}</span>
                              )}
                              <span className="fc-event-name">{ev.name}</span>
                            </div>
                          ))}
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          )}

          {viewMode === "month" && (
            <>
              <div className="fc-weekdays">
                {WEEKDAYS.map((dayName, idx) => (
                  <div
                    key={dayName}
                    className={`fc-weekday ${idx === 0 || idx === 6 ? "is-weekend" : ""}`}
                  >
                    {dayName}
                  </div>
                ))}
              </div>

              <div className="fc-month-grid">
                {calendarCells.map((cell) => {
                  const dayEvents = eventsByDate.get(cell.dateKey) || [];
                  const isToday = cell.dateKey === today;
                  const isSelected = cell.dateKey === selectedDate;
                  const cellDropId = `month-${cell.dateKey}`;

                  return (
                    <div
                      key={cell.dateKey}
                      role="button"
                      tabIndex={0}
                      onClick={() => handleSelectDate(cell.dateKey)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          handleSelectDate(cell.dateKey);
                        }
                      }}
                      onDragOver={(e) => {
                        if (!onRescheduleFollowUp) return;
                        e.preventDefault();
                        setDropTarget(cellDropId);
                      }}
                      onDragLeave={() =>
                        setDropTarget((cur) => (cur === cellDropId ? null : cur))
                      }
                      onDrop={(e) => handleDropToSlot(e, cell.dateKey, null)}
                      className={[
                        "fc-day-cell",
                        !cell.isCurrentMonth && "is-outside",
                        cell.isWeekend && "is-weekend",
                        isToday && "is-today",
                        isSelected && "is-selected",
                        dropTarget === cellDropId && "is-drop-target",
                      ]
                        .filter(Boolean)
                        .join(" ")}
                    >
                      <div className="fc-day-top">
                        <span className="fc-day-num">{cell.dayNum}</span>
                        {onCreateFollowUp && leads.length > 0 && (
                          <button
                            type="button"
                            className="fc-cell-add-btn"
                            title={`Schedule on ${cell.dateKey}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              openScheduleModal(cell.dateKey, 10);
                            }}
                          >
                            <Plus size={11} />
                          </button>
                        )}
                      </div>

                      {dayEvents.length > 0 && (
                        <div className="fc-day-events">
                          {dayEvents.slice(0, 3).map((ev) => (
                            <div
                              key={ev._key}
                              draggable={Boolean(
                                onRescheduleFollowUp && ev._status !== "completed"
                              )}
                              onDragStart={(e) => handleDragStart(e, ev)}
                              className={`fc-event-pill status-${ev._status}`}
                              title={`${ev._timeFull} — ${ev.name}`}
                            >
                              {ev._timeCompact && (
                                <span className="fc-event-time">{ev._timeCompact}</span>
                              )}
                              <span className="fc-event-name">{ev.name || "Lead"}</span>
                            </div>
                          ))}
                          {dayEvents.length > 3 && (
                            <button
                              type="button"
                              className="fc-more-btn"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleSelectDate(cell.dateKey);
                              }}
                            >
                              +{dayEvents.length - 3} more
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>

        {/* Clean White Right Inspector */}
        <aside className="fc-inspector" aria-label="Day agenda">
          <div className="fc-inspector-head">
            <div>
              <h3 className="fc-inspector-title">
                {showFilteredCollection
                  ? `${STATUS_LABEL[statusFilter]} Follow-Ups`
                  : formatSelectedDateHeading(selectedDate)}
              </h3>
              <p className="fc-inspector-sub">
                {inspectorItems.length} scheduled
              </p>
            </div>
            {selectedDate !== today && !showFilteredCollection && (
              <button type="button" className="fc-act-btn" onClick={handleJumpToday}>
                Today
              </button>
            )}
          </div>

          <div className="fc-inspector-list">
            {inspectorItems.length > 0 ? (
              inspectorItems.map((row) => renderCard(row, showFilteredCollection))
            ) : (
              <div className="fc-empty-day">
                <div className="fc-empty-icon">
                  <CalendarCheck size={20} />
                </div>
                <p className="fc-empty-title">No follow-ups on this date</p>
                <p className="fc-empty-sub">
                  Click any highlighted date or schedule a callback for this day.
                </p>
              </div>
            )}

            {statusFilter === "all" &&
              overdueList.length > 0 &&
              !selectedDayItems.some((r) => r._status === "overdue") && (
                <>
                  <div className="fc-section-divider">
                    <span>Overdue Callbacks</span>
                    <span>{overdueList.length}</span>
                  </div>
                  {overdueList.slice(0, 4).map((row) => renderCard(row, true))}
                </>
              )}
          </div>
        </aside>
      </div>

      {/* Quick Schedule Modal */}
      {scheduleModalOpen && (
        <div
          className="fc-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="fc-schedule-title"
          onClick={() => setScheduleModalOpen(false)}
        >
          <div className="fc-modal-card" onClick={(e) => e.stopPropagation()}>
            <header className="fc-modal-head">
              <h3 id="fc-schedule-title">Schedule Follow-Up</h3>
              <button
                type="button"
                className="fc-modal-close"
                onClick={() => setScheduleModalOpen(false)}
                aria-label="Close"
              >
                <X size={16} />
              </button>
            </header>

            <form className="fc-modal-form" onSubmit={submitScheduleModal}>
              <div className="fc-form-field">
                <label htmlFor="fc-lead-search">Filter Leads</label>
                <input
                  id="fc-lead-search"
                  type="text"
                  className="fc-form-input"
                  placeholder="Type lead name or phone..."
                  value={leadQuery}
                  onChange={(e) => setLeadQuery(e.target.value)}
                />
              </div>

              <div className="fc-form-field">
                <label htmlFor="fc-lead-select">Select Lead</label>
                <select
                  id="fc-lead-select"
                  className="fc-form-select"
                  required
                  value={newFollowUp.leadId}
                  onChange={(e) =>
                    setNewFollowUp((prev) => ({ ...prev, leadId: e.target.value }))
                  }
                >
                  <option value="">Choose an assigned lead...</option>
                  {filteredModalLeads.map((lead) => (
                    <option key={lead.id} value={lead.id}>
                      {lead.name}
                      {lead.phone ? ` — ${lead.phone}` : ""}
                    </option>
                  ))}
                </select>
              </div>

              <div className="fc-form-row-2">
                <div className="fc-form-field">
                  <label htmlFor="fc-schedule-dt">Date &amp; Time</label>
                  <input
                    id="fc-schedule-dt"
                    type="datetime-local"
                    className="fc-form-input"
                    required
                    value={newFollowUp.dateTime}
                    onChange={(e) =>
                      setNewFollowUp((prev) => ({ ...prev, dateTime: e.target.value }))
                    }
                  />
                </div>
                <div className="fc-form-field">
                  <label htmlFor="fc-schedule-priority">Priority</label>
                  <select
                    id="fc-schedule-priority"
                    className="fc-form-select"
                    value={newFollowUp.priority}
                    onChange={(e) =>
                      setNewFollowUp((prev) => ({ ...prev, priority: e.target.value }))
                    }
                  >
                    <option value="high">High</option>
                    <option value="medium">Medium</option>
                    <option value="low">Low</option>
                  </select>
                </div>
              </div>

              <div className="fc-form-field">
                <label htmlFor="fc-schedule-note">Note</label>
                <textarea
                  id="fc-schedule-note"
                  rows={2}
                  className="fc-form-textarea"
                  placeholder="Callback context..."
                  value={newFollowUp.note}
                  onChange={(e) =>
                    setNewFollowUp((prev) => ({ ...prev, note: e.target.value }))
                  }
                />
              </div>

              <footer className="fc-modal-foot">
                <button
                  type="button"
                  className="fc-act-btn"
                  onClick={() => setScheduleModalOpen(false)}
                  disabled={creatingFollowUp}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="fc-act-btn primary"
                  disabled={creatingFollowUp || !newFollowUp.leadId || !newFollowUp.dateTime}
                >
                  {creatingFollowUp ? "Scheduling..." : "Save Follow-Up"}
                </button>
              </footer>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
