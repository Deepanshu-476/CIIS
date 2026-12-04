import React from 'react';
import { FiCheckCircle, FiClock, FiXCircle } from 'react-icons/fi';
import './ExtensionRequests.css';

const formatDate = (raw) => {
  if (!raw) return '';
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const describe = (request) => {
  const newDate = formatDate(request.approvedDueDate || request.requestedDueDate);
  const note = request.decisionNote ? ` Note: ${request.decisionNote}` : '';
  if (request.status === 'approved') return `Extension approved. New due date: ${newDate}.${note}`;
  if (request.status === 'rejected') return `Extension rejected.${note}`;
  return `Extension requested for ${newDate}. Waiting for approval.`;
};

const PILL = {
  pending: { Icon: FiClock, full: 'Extension Pending', short: 'Ext. Pending' },
  approved: { Icon: FiCheckCircle, full: 'Extension Approved', short: 'Ext. Approved' },
  rejected: { Icon: FiXCircle, full: 'Extension Rejected', short: 'Ext. Rejected' },
};

/**
 * Compact badge for task & project cards. Always shows the latest request status
 * (pending, approved, or rejected) with tooltip details.
 */
export const ExtensionStatusPill = ({ request, compact = false }) => {
  const status = String(request?.status || '').trim().toLowerCase();
  const config = PILL[status];
  if (!config) return null;
  const { Icon } = config;
  return (
    <span className={`ext-inline-status-pill ${status}`} title={describe({ ...request, status })}>
      <Icon size={11} />
      {compact ? config.short : config.full}
    </span>
  );
};

/** Full status block for the task details panel. Always shown for the latest request. */
export const ExtensionStatusNote = ({ request }) => {
  const config = PILL[request?.status];
  if (!config) return null;
  const { Icon } = config;
  const newDate = formatDate(request.approvedDueDate || request.requestedDueDate);
  const decidedOn = formatDate(request.decidedAt);

  return (
    <div className={`ext-status-note ${request.status}`} role="status">
      <div className="ext-status-note-title">
        <Icon size={13} />
        <span>{config.full}</span>
      </div>
      {request.status === 'approved' && newDate && (
        <div className="ext-status-note-line">New due date: <strong>{newDate}</strong></div>
      )}
      {request.status === 'pending' && newDate && (
        <div className="ext-status-note-line">Requested: <strong>{newDate}</strong></div>
      )}
      {request.status !== 'pending' && decidedOn && (
        <div className="ext-status-note-line">Decided on {decidedOn}</div>
      )}
      {request.decisionNote && (
        <div className="ext-status-note-line ext-status-note-remark">“{request.decisionNote}”</div>
      )}
    </div>
  );
};

export default ExtensionStatusPill;
