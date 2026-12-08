import React, { useState } from "react";
import { CalendarClock, Clock, AlertCircle, Calendar } from "lucide-react";

import { useTelecaller } from "./useTelecaller";
import { DataTable, Filters, Stats, followStatus } from "./CallComponents";
import { filterCalls } from "./filterCalls";

export default function ScheduledCalls() {
  const { followups, enriched, can } = useTelecaller();
  const [filters, setFilters] = useState({});
  const allRows = followups.map((row) => ({
    ...row,
    attempts: enriched.filter((call) => call.leadId === row.id || call.id === row.id).length,
  }));
  const rows = filterCalls(allRows, filters, "scheduled");

  const statItems = [
    { label: "Total Scheduled", value: allRows.length, Icon: CalendarClock, tone: "purple" },
    {
      label: "Due Today",
      value: allRows.filter((r) => followStatus(r) === "Today").length,
      Icon: Clock,
      tone: "orange",
    },
    {
      label: "Overdue",
      value: allRows.filter((r) => followStatus(r) === "Overdue").length,
      Icon: AlertCircle,
      tone: "pink",
    },
    {
      label: "Upcoming",
      value: allRows.filter((r) => followStatus(r) === "Upcoming").length,
      Icon: Calendar,
      tone: "teal",
    },
  ];

  return (
    <div className="tcl-views">
      <Stats items={statItems} />
      <Filters kind="scheduled" rows={allRows} onApply={setFilters} />
      <DataTable
        rows={rows}
        kind="scheduled"
        title="Scheduled Callbacks"
        emptyTitle="No Scheduled Calls"
        emptySubtitle="No upcoming follow-up calls are scheduled."
        can={can}
      />
    </div>
  );
}
