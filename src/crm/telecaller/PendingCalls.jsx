import React, { useState } from "react";
import { PhoneMissed, PhoneIncoming, Phone, Flame } from "lucide-react";

import { useTelecaller } from "./useTelecaller";
import { DataTable, Filters, Stats } from "./CallComponents";
import { filterCalls } from "./filterCalls";

export default function PendingCalls() {
  const { pending, enriched, can } = useTelecaller();
  const [filters, setFilters] = useState({});
  const allRows = pending.map((row) => ({
    ...row,
    attempts: enriched.filter((call) => call.id === row.id).length,
  }));
  const rows = filterCalls(allRows, filters, "pending");

  const statItems = [
    { label: "Total Pending", value: allRows.length, Icon: PhoneMissed, tone: "purple" },
    {
      label: "Missed Callbacks",
      value: allRows.filter((r) => Boolean(r.missedCallAt)).length,
      Icon: PhoneIncoming,
      tone: "pink",
    },
    {
      label: "Never Called",
      value: allRows.filter((r) => !r.date).length,
      Icon: Phone,
      tone: "orange",
    },
    {
      label: "High Priority",
      value: allRows.filter((r) => r.priority === "High").length,
      Icon: Flame,
      tone: "cyan",
    },
  ];

  return (
    <div className="tcl-views">
      <Stats items={statItems} />
      <Filters kind="pending" rows={allRows} onApply={setFilters} />
      <DataTable
        rows={rows}
        kind="pending"
        title={"Calls Pending Action"}
        emptyTitle="No Pending Calls"
        emptySubtitle="All assigned leads and missed callbacks are up to date."
        can={can}
      />
    </div>
  );
}
