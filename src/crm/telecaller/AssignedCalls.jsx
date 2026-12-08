import React, { useState } from "react";
import { Phone, Users, Clock, Calendar } from "lucide-react";
import { useTelecaller } from "./useTelecaller";
import { DataTable, Filters, Stats } from "./CallComponents";
import { filterCalls } from "./filterCalls";
import api from "../../utils/axiosConfig";

export default function AssignedCalls() {
  const { assigned, enriched, can, editAllowed, refresh } = useTelecaller();
  const [filters, setFilters] = useState({});
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const saveLead = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      await api.patch(`/crm/telecaller/${editing.id}`, { name: editing.name, phone: editing.phone, email: editing.email, address: editing.city });
      setEditing(null);
      refresh();
    } catch (err) {
      setError(err.response?.data?.message || "Unable to update lead.");
    } finally { setSaving(false); }
  };
  const allRows = assigned
    .filter((row) => !["Converted", "Closed"].includes(row.status))
    .map((row) => ({
      ...row,
      attempts: enriched.filter((call) => call.id === row.id).length,
    }));
  const rows = filterCalls(allRows, filters, "assigned");

  const statItems = [
    { label: "Total Assigned", value: allRows.length, Icon: Users, tone: "purple" },
    {
      label: "Pending Calls",
      value: allRows.filter((r) => !r.attempts || r.attempts === 0).length,
      Icon: Phone,
      tone: "orange"
    },
    {
      label: "Contacted Leads",
      value: allRows.filter((r) => (r.attempts || 0) > 0).length,
      Icon: Clock,
      tone: "teal"
    },
    {
      label: "Matching Filters",
      value: rows.length,
      Icon: Calendar,
      tone: "cyan"
    }
  ];

  return (
    <div className="tcl-views">
      <Stats items={statItems} />
      <Filters kind="assigned" rows={allRows} onApply={setFilters} />
      <DataTable
        rows={rows}
        kind="assigned"
        title="My Assigned Calls"
        emptyTitle="No Assigned Calls Found"
        emptySubtitle="New leads assigned to you will appear here."
        can={can}
        onEditLead={editAllowed ? (row) => { setError(""); setEditing({ ...row }); } : undefined}
      />
      {editing && <div className="tc-edit-backdrop" onClick={() => !saving && setEditing(null)}>
        <form className="tc-edit-dialog" onSubmit={saveLead} onClick={(event) => event.stopPropagation()} role="dialog" aria-modal="true" aria-label="Edit assigned lead">
          <h2>Edit Lead</h2>
          {[['name', 'Name'], ['phone', 'Phone'], ['email', 'Email'], ['city', 'Address']].map(([key, label]) => <label key={key}>{label}<input value={editing[key] || ''} required={key === 'name' || key === 'phone'} type={key === 'email' ? 'email' : 'text'} onChange={(event) => setEditing({ ...editing, [key]: event.target.value })} /></label>)}
          {error && <p role="alert">{error}</p>}
          <div className="tc-edit-actions"><button type="button" onClick={() => setEditing(null)} disabled={saving}>Cancel</button><button type="submit" disabled={saving}>{saving ? 'Saving...' : 'Save changes'}</button></div>
        </form>
      </div>}
    </div>
  );
}
