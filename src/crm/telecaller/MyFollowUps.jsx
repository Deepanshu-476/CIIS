import React, { useState, useEffect, useMemo } from "react";
import {
  Calendar,
  Bell,
  List,
  AlertTriangle,
} from "lucide-react";
import { isTerminal, localDateTime, todayKey } from "./liveData";
import { useTelecaller } from "./useTelecaller";
import api from "../../utils/axiosConfig";
import {
  DataTable,
  Stats,
  FollowupCalendar,
  day,
} from "./CallComponents";

export default function MyFollowUps() {
  const { followups: leadFollowups, assigned = [], enriched, can, refresh } = useTelecaller();
  const [tab, setTab] = useState("List View");
  const [statusFilter, setStatusFilter] = useState("all");
  const [showCompletedInList, setShowCompletedInList] = useState(false);
  const [apiFollowUps, setApiFollowUps] = useState([]);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");

  const showBanner = (text) => {
    setMessage(text);
    setTimeout(() => setMessage(""), 3200);
  };

  const fetchFollowUps = async () => {
    setLoading(true);
    try {
      const limit = 100;
      const firstRes = await api.get("/followups", { params: { page: 1, limit } });
      const firstList = Array.isArray(firstRes.data) ? firstRes.data : [];
      const totalHeader = Number(
        firstRes.headers?.["x-total-count"] ?? firstRes.headers?.["X-Total-Count"] ?? firstList.length
      );
      let allList = firstList;
      if (Number.isFinite(totalHeader) && totalHeader > firstList.length && firstList.length === limit) {
        const totalPages = Math.min(10, Math.ceil(totalHeader / limit));
        const rest = await Promise.all(
          Array.from({ length: totalPages - 1 }, (_, i) =>
            api.get("/followups", { params: { page: i + 2, limit } })
          )
        );
        for (const r of rest) {
          if (Array.isArray(r.data)) allList = [...allList, ...r.data];
        }
      }
      setApiFollowUps(allList);
    } catch {
      // Fallback gracefully to lead-based followups
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchFollowUps();
  }, []);

  const handleCompleteFollowUp = async (row) => {
    const followId = row.followUpId || row._id;
    if (followId) {
      try {
        await api.patch(`/followups/${followId}/complete`);
        showBanner("✅ Follow-up marked as completed!");
        await fetchFollowUps();
        if (typeof refresh === "function") {
          refresh();
        }
      } catch (err) {
        setMessage(err.response?.data?.msg || err.message || "Failed to complete follow-up");
      }
    } else {
      showBanner("✅ Follow-up noted as completed");
      if (typeof refresh === "function") {
        refresh();
      }
    }
  };

  const handleRescheduleFollowUp = async (row, newDateTime, note) => {
    const followId = row.followUpId || row._id;
    const parsed = new Date(newDateTime);
    if (!Number.isFinite(parsed.getTime())) {
      setMessage("Please select a valid date and time.");
      return;
    }
    try {
      if (followId) {
        await api.patch(`/followups/${followId}`, {
          date: parsed.toISOString(),
          ...(note !== undefined ? { note } : {}),
        });
      } else if (row.id) {
        await api.post("/followups", {
          leadId: row.id,
          date: parsed.toISOString(),
          note: note !== undefined ? note : row.notes || "",
        });
      }
      showBanner("✅ Follow-up rescheduled!");
      await fetchFollowUps();
      if (typeof refresh === "function") {
        refresh();
      }
    } catch (err) {
      setMessage(err.response?.data?.msg || err.message || "Failed to reschedule follow-up");
    }
  };

  const handleCreateFollowUp = async ({ leadId, dateTime, priority = "medium", note = "" }) => {
    const parsed = new Date(dateTime);
    if (!leadId || !Number.isFinite(parsed.getTime())) {
      setMessage("Please select a lead and valid date/time.");
      return false;
    }
    try {
      await api.post("/followups", {
        leadId,
        date: parsed.toISOString(),
        priority,
        note,
      });
      showBanner("✅ Follow-up scheduled!");
      await fetchFollowUps();
      if (typeof refresh === "function") {
        refresh();
      }
      return true;
    } catch (err) {
      setMessage(err.response?.data?.msg || err.message || "Failed to schedule follow-up");
      return false;
    }
  };

  const today = todayKey();
  const tomorrowDate = new Date(`${today}T12:00:00`);
  tomorrowDate.setDate(tomorrowDate.getDate() + 1);
  const tomorrowKey = `${tomorrowDate.getFullYear()}-${String(tomorrowDate.getMonth() + 1).padStart(2, "0")}-${String(tomorrowDate.getDate()).padStart(2, "0")}`;

  // Merge lead-derived followups and API followups
  const apiRows = useMemo(
    () =>
      apiFollowUps.map((f) => ({
        id: String(f.lead?._id || f.lead || ""),
        followUpId: String(f._id),
        name: f.lead?.name || f.leadName || "Lead Follow-up",
        phone: f.lead?.phone || f.leadPhone || "",
        source: f.lead?.leadSource?.name || f.lead?.source || f.leadSourceName || "Follow-up",
        type: f.lead?.leadType?.name || f.lead?.type || f.leadTypeName || "General",
        status: f.status === "done" ? "Completed" : "Pending",
        followUp: f.date ? localDateTime(f.date) : "",
        notes: f.note || "",
        priority: f.priority
          ? `${f.priority.charAt(0).toUpperCase()}${f.priority.slice(1)}`
          : "Medium",
      })),
    [apiFollowUps]
  );

  const combinedFollowups = useMemo(
    () => [
      ...leadFollowups.filter(
        (lf) =>
          !apiRows.some(
            (af) => af.id && af.id === lf.id && af.status !== "Completed"
          )
      ),
      ...apiRows,
    ],
    [leadFollowups, apiRows]
  );

  const todayCount = combinedFollowups.filter(
    (r) => day(r.followUp) === today && r.status !== "Completed"
  ).length;
  const tomorrowCount = combinedFollowups.filter(
    (r) => day(r.followUp) === tomorrowKey && r.status !== "Completed"
  ).length;
  const upcomingCount = combinedFollowups.filter(
    (r) => day(r.followUp) > today && r.status !== "Completed"
  ).length;
  const overdue = combinedFollowups.filter(
    (r) => day(r.followUp) < today && r.status !== "Completed"
  );

  const allRows = useMemo(
    () =>
      combinedFollowups.map((row) => ({
        ...row,
        attempts: enriched.filter((call) => call.id === row.id || call.leadId === row.id).length,
      })),
    [combinedFollowups, enriched]
  );

  const completedCount = combinedFollowups.filter((r) => r.status === "Completed").length;

  const listFilteredRows = useMemo(() => {
    if (statusFilter === "all") {
      return showCompletedInList
        ? allRows
        : allRows.filter((r) => r.status !== "Completed");
    }
    if (statusFilter === "today") {
      return allRows.filter((r) => day(r.followUp) === today && r.status !== "Completed");
    }
    if (statusFilter === "tomorrow") {
      return allRows.filter((r) => day(r.followUp) === tomorrowKey && r.status !== "Completed");
    }
    if (statusFilter === "upcoming") {
      return allRows.filter((r) => day(r.followUp) > today && r.status !== "Completed");
    }
    if (statusFilter === "overdue") {
      return allRows.filter((r) => day(r.followUp) < today && r.status !== "Completed");
    }
    if (statusFilter === "completed") {
      return allRows.filter((r) => r.status === "Completed");
    }
    return allRows;
  }, [allRows, statusFilter, showCompletedInList, today, tomorrowKey]);

  const overdueRows = allRows.filter((r) => day(r.followUp) < today && r.status !== "Completed");

  const schedulableLeads = useMemo(
    () =>
      (Array.isArray(assigned) ? assigned : []).filter(
        (lead) => lead && lead.id && !isTerminal(lead)
      ),
    [assigned]
  );

  const toggleKpiFilter = (key) => {
    setStatusFilter((prev) => (prev === key ? "all" : key));
  };

  return (
    <div className="tcl-views">
      {message && (
        <div
          style={{
            padding: "10px 16px",
            background: message.startsWith("✅") ? "#ecfdf5" : "#fef2f2",
            border: `1px solid ${message.startsWith("✅") ? "#a7f3d0" : "#fecaca"}`,
            color: message.startsWith("✅") ? "#065f46" : "#991b1b",
            borderRadius: 8,
            marginBottom: 16,
            fontSize: "13px",
            fontWeight: 500,
          }}
        >
          {message}
        </div>
      )}

      <Stats
        items={[
          {
            label: "Today's Follow-ups",
            value: todayCount,
            Icon: Calendar,
            tone: "purple",
            active: statusFilter === "today",
            onClick: () => toggleKpiFilter("today"),
          },
          {
            label: "Tomorrow",
            value: tomorrowCount,
            Icon: Calendar,
            tone: "cyan",
            active: statusFilter === "tomorrow",
            onClick: () => toggleKpiFilter("tomorrow"),
          },
          {
            label: "Upcoming",
            value: upcomingCount,
            Icon: Calendar,
            tone: "teal",
            active: statusFilter === "upcoming",
            onClick: () => toggleKpiFilter("upcoming"),
          },
          {
            label: "Overdue",
            value: overdue.length,
            Icon: AlertTriangle,
            tone: "pink",
            active: statusFilter === "overdue",
            onClick: () => toggleKpiFilter("overdue"),
          },
        ]}
      />

      <div className="tcl-followup-panel">
        <div className="tcl-tabs" role="tablist" aria-label="Follow-up views">
          {[
            ["List View", List],
            ["Calendar", Calendar],
            ["Reminder Center", Bell],
          ].map(([name, Icon]) => (
            <button
              id={`tcl-tab-${name.replaceAll(" ", "-")}`}
              aria-controls="tcl-followup-content"
              role="tab"
              aria-selected={tab === name}
              className={tab === name ? "active" : ""}
              onClick={() => setTab(name)}
              key={name}
            >
              {React.createElement(Icon, { size: 13 })}
              {name}
              {name === "Reminder Center" && overdue.length > 0 && (
                <span className="tcl-count">{overdue.length}</span>
              )}
            </button>
          ))}
        </div>

        <div
          role="tabpanel"
          id="tcl-followup-content"
          aria-labelledby={`tcl-tab-${tab.replaceAll(" ", "-")}`}
        >
          {tab === "Calendar" ? (
            <FollowupCalendar
              rows={combinedFollowups}
              leads={schedulableLeads}
              can={can}
              statusFilter={statusFilter}
              onStatusFilterChange={setStatusFilter}
              onCompleteFollowUp={handleCompleteFollowUp}
              onRescheduleFollowUp={handleRescheduleFollowUp}
              onCreateFollowUp={handleCreateFollowUp}
            />
          ) : (
            <>
              {tab === "Reminder Center" && (
                <div className="tcl-reminder">
                  <Bell size={16} />
                  <div>
                    <strong>
                      {overdue.length
                        ? `${overdue.length} overdue follow-up${overdue.length === 1 ? "" : "s"} need attention`
                        : "You are all caught up"}
                    </strong>
                    <p>
                      Open a call to contact the lead and schedule their next
                      follow-up.
                    </p>
                  </div>
                </div>
              )}
              {tab === "List View" && (statusFilter !== "all" || completedCount > 0) && (
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    flexWrap: "wrap",
                    gap: 8,
                    padding: "9px 14px",
                    marginBottom: 12,
                    borderRadius: 8,
                    background: statusFilter !== "all" ? "#eef2ff" : "#f8fafc",
                    border: `1px solid ${statusFilter !== "all" ? "#c7d2fe" : "#e2e8f0"}`,
                    fontSize: 12.5,
                    color: statusFilter !== "all" ? "#3730a3" : "#475569",
                    fontWeight: 600,
                  }}
                >
                  <span>
                    {statusFilter !== "all" ? (
                      <>
                        Showing {listFilteredRows.length} follow-up
                        {listFilteredRows.length === 1 ? "" : "s"} for:{" "}
                        <strong style={{ textTransform: "capitalize" }}>{statusFilter}</strong>
                      </>
                    ) : (
                      <>
                        Active pending follow-ups: <strong>{listFilteredRows.length}</strong>
                      </>
                    )}
                  </span>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    {statusFilter === "all" && completedCount > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowCompletedInList((v) => !v)}
                        style={{
                          border: `1px solid ${showCompletedInList ? "#10b981" : "#cbd5e1"}`,
                          background: showCompletedInList ? "#ecfdf5" : "#ffffff",
                          color: showCompletedInList ? "#047857" : "#334155",
                          borderRadius: 6,
                          padding: "3px 10px",
                          fontSize: 11.5,
                          fontWeight: 600,
                          cursor: "pointer",
                        }}
                      >
                        {showCompletedInList ? `Hide Completed (${completedCount})` : `Show Completed (${completedCount})`}
                      </button>
                    )}
                    {statusFilter !== "all" && (
                      <button
                        type="button"
                        onClick={() => setStatusFilter("all")}
                        style={{
                          border: "1px solid #a5b4fc",
                          background: "#ffffff",
                          color: "#4338ca",
                          borderRadius: 6,
                          padding: "3px 10px",
                          fontSize: 11.5,
                          fontWeight: 600,
                          cursor: "pointer",
                        }}
                      >
                        Show All Active
                      </button>
                    )}
                  </div>
                </div>
              )}
              <DataTable
                rows={tab === "Reminder Center" ? overdueRows : listFilteredRows}
                kind="follow-ups"
                title=""
                emptyTitle={loading ? "Loading Follow-Ups" : "No Follow-Ups"}
                emptySubtitle={
                  loading
                    ? "Fetching the latest reminders..."
                    : "No scheduled follow-up calls found."
                }
                can={can}
                onCompleteFollowUp={handleCompleteFollowUp}
              />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
