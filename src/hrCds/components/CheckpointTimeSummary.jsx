import React, { useEffect, useState } from 'react';
import { getCheckpointTimings } from '../../utils/checkpointTiming';

const box = { border: '1px solid #dbeafe', background: '#f8fbff', borderRadius: 10, padding: '10px 12px', marginBottom: 12 };
const row = { display: 'flex', justifyContent: 'space-between', gap: 12, padding: '6px 0', borderTop: '1px dashed #e2e8f0', fontSize: 13 };
const sub = { display: 'block', color: '#64748b', fontSize: 11, marginTop: 2 };

const formatWhen = value => {
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
};

// Time taken for each checkpoint, shown in a task's activity view.
const CheckpointTimeSummary = ({ task, logs = [] }) => {
  const [now, setNow] = useState(Date.now());
  const timing = task && typeof task === 'object' ? getCheckpointTimings(task, logs, now) : null;
  const live = Boolean(timing?.running);

  useEffect(() => {
    if (!live) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [live]);

  if (!timing?.hasCheckpoints) return null;
  return (
    <div style={box}>
      <strong style={{ fontSize: 13, color: '#1e3a8a' }}>Checkpoint Time</strong>
      {timing.rows.map(item => (
        <div style={row} key={item.key}>
          <span>
            {item.order}. {item.title}
            <span style={sub}>
              {item.order === 1 ? 'From In Progress' : `From checkpoint ${item.order - 1}`} · done {formatWhen(item.completedAt)}
            </span>
          </span>
          <strong style={{ whiteSpace: 'nowrap' }}>{item.label}</strong>
        </div>
      ))}
      {timing.running && (
        <div style={{ ...row, color: '#2563eb' }}>
          <span>
            Now: {timing.running.title}
            <span style={sub}>In progress · {timing.running.remaining} left</span>
          </span>
          <strong style={{ whiteSpace: 'nowrap' }}>{timing.running.label}</strong>
        </div>
      )}
      {!timing.rows.length && !timing.running && (
        <div style={{ ...row, color: '#64748b' }}>No checkpoint completed yet.</div>
      )}
    </div>
  );
};

export default CheckpointTimeSummary;
