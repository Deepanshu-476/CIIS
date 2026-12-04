import React, { useCallback, useEffect, useState } from 'react';
import {
  FiArrowRight,
  FiCalendar,
  FiCheck,
  FiClock,
  FiInbox,
  FiRefreshCw,
  FiSearch,
  FiShield,
  FiUser,
  FiX,
} from 'react-icons/fi';
import axios from '../../utils/axiosConfig';
import './ExtensionRequests.css';

const TYPE_META = {
  self: { label: 'Personal Task', cls: 'type-self' },
  assigned: { label: 'Assigned Task', cls: 'type-assigned' },
  project_task: { label: 'Project Task', cls: 'type-project' },
  client: { label: 'Client Task', cls: 'type-client' },
  project: { label: 'Project End Date', cls: 'type-project' },
};

const formatDateShort = (raw, isProject = false) => {
  if (!raw) return 'Not set';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return 'Not set';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    ...(isProject ? {} : { hour: '2-digit', minute: '2-digit' }),
  });
};

const toDateInput = (raw, isProject = false) => {
  if (!raw) return '';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  const datePart = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return isProject ? datePart : `${datePart}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const ExtensionRequestsPanel = ({ userId = '', onCountsChange, onDecisionSuccess }) => {
  const [requests, setRequests] = useState([]);
  const [counts, setCounts] = useState({ all: 0, pending: 0, approved: 0, rejected: 0 });
  const [canApprove, setCanApprove] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [statusFilter, setStatusFilter] = useState('pending');
  const [entityTypeFilter, setEntityTypeFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [decisionBox, setDecisionBox] = useState({
    id: null,
    mode: 'approve',
    adjustedDate: '',
    note: '',
    saving: false,
  });

  const fetchRequests = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await axios.get('/tasks/all/extension-requests', {
        params: {
          status: statusFilter,
          entityType: entityTypeFilter,
          ...(userId ? { userId } : {}),
          ...(search.trim() ? { search: search.trim() } : {}),
          page,
          limit: 15,
        },
        noCache: true,
        _skipErrorNotify: true,
      });

      const list = Array.isArray(res.data?.requests) ? res.data.requests : [];
      const nextCounts = res.data?.counts || { all: 0, pending: 0, approved: 0, rejected: 0 };
      setRequests(list);
      setCounts(nextCounts);
      setCanApprove(Boolean(res.data?.canApprove));
      setTotalPages(res.data?.pagination?.totalPages || 1);
      if (onCountsChange) onCountsChange(nextCounts);
    } catch (err) {
      setError(err?.response?.data?.message || 'Could not load extension requests.');
      setRequests([]);
    } finally {
      setLoading(false);
    }
  }, [statusFilter, entityTypeFilter, userId, search, page, onCountsChange]);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchRequests();
    }, search.trim() ? 250 : 0);
    return () => clearTimeout(timer);
  }, [fetchRequests, search]);

  const openDecisionBox = (reqItem, mode) => {
    const isProj = reqItem.entityType === 'project';
    setDecisionBox({
      id: reqItem._id,
      mode,
      adjustedDate: mode === 'approve' ? toDateInput(reqItem.requestedDueDate, isProj) : '',
      note: '',
      saving: false,
    });
  };

  const handleConfirmDecision = async (reqItem) => {
    const approve = decisionBox.mode === 'approve';
    setDecisionBox((prev) => ({ ...prev, saving: true }));
    setError('');
    try {
      await axios.patch(
        `/tasks/all/extension-requests/${reqItem._id}/decide`,
        {
          approve,
          ...(approve && decisionBox.adjustedDate ? { adjustedDueDate: decisionBox.adjustedDate } : {}),
          decisionNote: decisionBox.note.trim(),
        },
        { _skipErrorNotify: true }
      );
      setDecisionBox({ id: null, mode: 'approve', adjustedDate: '', note: '', saving: false });
      await fetchRequests();
      if (onDecisionSuccess) onDecisionSuccess(approve);
    } catch (err) {
      setError(err?.response?.data?.message || 'Failed to update extension request.');
      setDecisionBox((prev) => ({ ...prev, saving: false }));
    }
  };

  return (
    <div className="ext-panel">
      <div className="ext-panel-toolbar">
        <div className="ext-panel-pills" role="tablist" aria-label="Filter extension requests">
          {[
            { key: 'pending', label: 'Pending', count: counts.pending },
            { key: 'approved', label: 'Approved', count: counts.approved },
            { key: 'rejected', label: 'Rejected', count: counts.rejected },
            { key: 'all', label: 'All', count: counts.all },
          ].map((tab) => (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={statusFilter === tab.key}
              className={`ext-panel-pill ${statusFilter === tab.key ? 'is-active' : ''}`}
              onClick={() => {
                setStatusFilter(tab.key);
                setPage(1);
              }}
            >
              {tab.label} <span>{tab.count || 0}</span>
            </button>
          ))}
        </div>

        <div className="ext-panel-controls">
          <div className="ext-panel-search">
            <FiSearch size={14} color="#94a3b8" />
            <input
              type="text"
              placeholder="Search task, project, reason..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
            {search && (
              <button
                type="button"
                style={{ border: 'none', background: 'none', cursor: 'pointer', color: '#94a3b8', display: 'flex' }}
                onClick={() => setSearch('')}
                aria-label="Clear search"
              >
                <FiX size={13} />
              </button>
            )}
          </div>

          <select
            className="ext-panel-select"
            value={entityTypeFilter}
            onChange={(e) => {
              setEntityTypeFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by request type"
          >
            <option value="all">All Types</option>
            <option value="self">Personal Tasks</option>
            <option value="assigned">Assigned Tasks</option>
            <option value="project_task">Project Tasks</option>
            <option value="client">Client Tasks</option>
            <option value="project">Project End Dates</option>
          </select>

          <button type="button" className="ext-btn ext-btn-outline" onClick={fetchRequests} disabled={loading}>
            <FiRefreshCw size={13} /> Refresh
          </button>
        </div>
      </div>

      {!loading && !canApprove && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '9px 14px',
            borderRadius: 10,
            background: '#f8fafc',
            border: '1px solid #e2e8f0',
            color: '#475569',
            fontSize: 12.5,
          }}
        >
          <FiShield size={14} color="#6366f1" />
          <span>
            You have view-only access here. Ask an admin to grant <strong>Approve Extensions</strong> under{' '}
            <strong>Company All Task</strong> in Page Management to accept or reject requests.
          </span>
        </div>
      )}

      {error && <div className="ext-error-banner">{error}</div>}

      {loading ? (
        <div className="ext-cards-list" aria-hidden="true">
          {[0, 1, 2].map((idx) => (
            <div className="ext-req-card" key={idx}>
              <div className="ext-req-top">
                <div style={{ display: 'flex', flexDirection: 'column', gap: 7, flex: 1 }}>
                  <span style={{ display: 'block', width: '48%', height: 16, borderRadius: 6, background: '#f1f5f9' }} />
                  <span style={{ display: 'block', width: '32%', height: 12, borderRadius: 6, background: '#f1f5f9' }} />
                </div>
                <span style={{ display: 'block', width: 76, height: 22, borderRadius: 999, background: '#f1f5f9' }} />
              </div>
              <span style={{ display: 'block', width: '100%', height: 38, borderRadius: 10, background: '#f8fafc' }} />
            </div>
          ))}
        </div>
      ) : requests.length === 0 ? (
        <div className="ext-empty-box">
          <FiInbox size={28} color="#94a3b8" />
          <h4>No {statusFilter === 'all' ? '' : statusFilter} extension requests</h4>
          <p style={{ margin: 0, fontSize: 13 }}>
            When employees ask to extend task due dates or project end dates, they will appear here.
          </p>
        </div>
      ) : (
        <div className="ext-cards-list">
          {requests.map((item) => {
            const typeInfo = TYPE_META[item.entityType] || { label: item.entityType, cls: '' };
            const isProj = item.entityType === 'project';
            const isOpenBox = decisionBox.id === item._id;

            return (
              <div className="ext-req-card" key={item._id}>
                <div className="ext-req-top">
                  <div className="ext-req-title-block">
                    <div className="ext-req-title-row">
                      <h4 className="ext-req-title">{item.title}</h4>
                      <span className={`ext-type-badge ${typeInfo.cls}`}>{typeInfo.label}</span>
                      {item.projectName && item.entityType === 'project_task' && (
                        <span style={{ fontSize: 12, color: '#64748b' }}>Project: {item.projectName}</span>
                      )}
                      {item.clientName && (
                        <span style={{ fontSize: 12, color: '#64748b' }}>Client: {item.clientName}</span>
                      )}
                    </div>
                    <div className="ext-req-sub">
                      <span>
                        <FiUser size={12} style={{ verticalAlign: '-1px', marginRight: 4 }} />
                        Requested by <strong>{item.requestedBy?.name || item.requestedBy?.email || 'Employee'}</strong>
                      </span>
                      <span>•</span>
                      <span>
                        <FiClock size={12} style={{ verticalAlign: '-1px', marginRight: 4 }} />
                        {formatDateShort(item.createdAt)}
                      </span>
                    </div>
                  </div>

                  <span className={`ext-inline-status-pill ${item.status}`}>
                    {item.status === 'pending' ? 'Pending Review' : item.status === 'approved' ? 'Approved' : 'Rejected'}
                  </span>
                </div>

                <div className="ext-req-dates-row">
                  <div className="ext-date-compare">
                    <FiCalendar size={14} color="#6366f1" />
                    <span className="ext-date-old">
                      Current: {formatDateShort(item.currentDueDate, isProj)}
                    </span>
                    <FiArrowRight size={13} color="#94a3b8" />
                    <span className="ext-date-new">
                      {item.status === 'approved' && item.approvedDueDate
                        ? `Approved: ${formatDateShort(item.approvedDueDate, isProj)}`
                        : `Requested: ${formatDateShort(item.requestedDueDate, isProj)}`}
                    </span>
                    <span className="ext-days-chip">+{item.extraDays || 1} day{(item.extraDays || 1) === 1 ? '' : 's'}</span>
                  </div>
                </div>

                {item.reason && (
                  <div className="ext-reason-box">
                    <strong>Reason:</strong> {item.reason}
                  </div>
                )}

                <div className="ext-req-actions">
                  <div style={{ fontSize: 12, color: '#64748b' }}>
                    {item.status !== 'pending' && item.decidedBy && (
                      <span>
                        {item.status === 'approved' ? 'Approved' : 'Rejected'} by{' '}
                        <strong>{item.decidedBy?.name || 'Approver'}</strong>
                        {item.decidedAt ? ` on ${formatDateShort(item.decidedAt)}` : ''}
                        {item.decisionNote ? ` — "${item.decisionNote}"` : ''}
                      </span>
                    )}
                  </div>

                  {canApprove && item.status === 'pending' && !isOpenBox && (
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button
                        type="button"
                        className="ext-btn ext-btn-danger-outline"
                        onClick={() => openDecisionBox(item, 'reject')}
                      >
                        <FiX size={14} /> Reject
                      </button>
                      <button
                        type="button"
                        className="ext-btn ext-btn-success"
                        onClick={() => openDecisionBox(item, 'approve')}
                      >
                        <FiCheck size={14} /> Approve
                      </button>
                    </div>
                  )}
                </div>

                {isOpenBox && (
                  <div className="ext-decide-inline">
                    <div className="ext-decide-row">
                      {decisionBox.mode === 'approve' && (
                        <input
                          type={isProj ? 'date' : 'datetime-local'}
                          className="ext-input"
                          style={{ maxWidth: 230 }}
                          value={decisionBox.adjustedDate}
                          onChange={(e) => setDecisionBox((prev) => ({ ...prev, adjustedDate: e.target.value }))}
                          aria-label="Approved new due date"
                        />
                      )}
                      <input
                        type="text"
                        className="ext-input"
                        style={{ flex: 1, minWidth: 200 }}
                        value={decisionBox.note}
                        onChange={(e) => setDecisionBox((prev) => ({ ...prev, note: e.target.value }))}
                        placeholder={decisionBox.mode === 'approve' ? 'Optional approval note...' : 'Reason for rejection (optional)...'}
                      />
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                      <button
                        type="button"
                        className="ext-btn ext-btn-outline"
                        onClick={() => setDecisionBox({ id: null, mode: 'approve', adjustedDate: '', note: '', saving: false })}
                        disabled={decisionBox.saving}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        className={`ext-btn ${decisionBox.mode === 'approve' ? 'ext-btn-success' : 'ext-btn-danger-outline'}`}
                        onClick={() => handleConfirmDecision(item)}
                        disabled={decisionBox.saving}
                      >
                        {decisionBox.saving
                          ? 'Saving...'
                          : decisionBox.mode === 'approve'
                          ? 'Confirm Approve'
                          : 'Confirm Reject'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {totalPages > 1 && (
        <div className="ext-panel-pager">
          <button
            type="button"
            className="ext-btn ext-btn-outline"
            disabled={page <= 1 || loading}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            Previous
          </button>
          <span>
            Page {page} of {totalPages}
          </span>
          <button
            type="button"
            className="ext-btn ext-btn-outline"
            disabled={page >= totalPages || loading}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
          >
            Next
          </button>
        </div>
      )}
    </div>
  );
};

export default ExtensionRequestsPanel;
