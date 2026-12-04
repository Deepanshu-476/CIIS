import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  FiArrowRight,
  FiCalendar,
  FiCheck,
  FiChevronLeft,
  FiChevronRight,
  FiClock,
  FiFolder,
  FiInbox,
  FiMessageSquare,
  FiRefreshCw,
  FiSearch,
  FiShield,
  FiX,
} from 'react-icons/fi';
import axios from '../../utils/axiosConfig';
import './ExtensionRequests.css';

const TYPE_META = {
  self: { label: 'Personal', cls: 'is-self' },
  assigned: { label: 'Assigned', cls: 'is-assigned' },
  project_task: { label: 'Project Task', cls: 'is-project' },
  client: { label: 'Client', cls: 'is-client' },
  project: { label: 'Project End Date', cls: 'is-project-end' },
};

const STATUS_TABS = [
  { key: 'pending', label: 'Pending' },
  { key: 'approved', label: 'Approved' },
  { key: 'rejected', label: 'Rejected' },
  { key: 'all', label: 'All' },
];

const TYPE_FILTERS = [
  { key: 'all', label: 'All types' },
  { key: 'self', label: 'Personal' },
  { key: 'assigned', label: 'Assigned' },
  { key: 'project_task', label: 'Project tasks' },
  { key: 'client', label: 'Client' },
  { key: 'project', label: 'Project end dates' },
];

const EMPTY_DECISION = { item: null, mode: 'approve', adjustedDate: '', note: '', saving: false, error: '' };

const formatDate = (raw, dateOnly = false) => {
  if (!raw) return 'Not set';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return 'Not set';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    ...(dateOnly ? { year: 'numeric' } : { hour: '2-digit', minute: '2-digit' }),
  });
};

const timeAgo = (raw) => {
  if (!raw) return '';
  const diff = Date.now() - new Date(raw).getTime();
  if (!Number.isFinite(diff)) return '';
  const min = Math.round(diff / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min}m ago`;
  const hrs = Math.round(min / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.round(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return formatDate(raw, true);
};

const initialsOf = (name = '') =>
  String(name)
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] || '')
    .join('')
    .toUpperCase() || '?';

const AVATAR_COLORS = [
  ['#eef2ff', '#4338ca'],
  ['#ecfeff', '#0e7490'],
  ['#fdf2f8', '#be185d'],
  ['#fff7ed', '#c2410c'],
  ['#f0fdf4', '#15803d'],
  ['#f5f3ff', '#6d28d9'],
  ['#fefce8', '#a16207'],
];

const avatarStyle = (name = '') => {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) hash = (hash * 31 + name.charCodeAt(i)) | 0;
  const [bg, fg] = AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
  return { background: bg, color: fg };
};

const DAY_MS = 24 * 60 * 60 * 1000;

// How urgent the current deadline is, for pending requests only.
const getUrgency = (item) => {
  if (item.status !== 'pending' || !item.currentDueDate) return null;
  const due = new Date(item.currentDueDate).getTime();
  if (!Number.isFinite(due)) return null;
  const diff = due - Date.now();
  if (diff < 0) {
    const days = Math.max(1, Math.floor(-diff / DAY_MS));
    return { cls: 'is-overdue', label: `Overdue ${days}d` };
  }
  if (diff < DAY_MS) return { cls: 'is-soon', label: 'Due today' };
  if (diff < 2 * DAY_MS) return { cls: 'is-soon', label: 'Due tomorrow' };
  return null;
};

const groupLabel = (raw) => {
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return 'Earlier';
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const t = d.getTime();
  if (t >= start.getTime()) return 'Today';
  if (t >= start.getTime() - DAY_MS) return 'Yesterday';
  if (t >= start.getTime() - 6 * DAY_MS) return 'This week';
  return 'Earlier';
};

const groupRequests = (list) => {
  const groups = [];
  list.forEach((item) => {
    const label = groupLabel(item.createdAt);
    const last = groups[groups.length - 1];
    if (last && last.label === label) last.items.push(item);
    else groups.push({ key: `${label}-${groups.length}`, label, items: [item] });
  });
  return groups;
};

// Shows "Read more" only when the reason is actually cut off at 3 lines.
const ReasonText = ({ text }) => {
  const ref = useRef(null);
  const [expanded, setExpanded] = useState(false);
  const [overflowing, setOverflowing] = useState(false);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || expanded) return undefined;
    const measure = () => setOverflowing(el.scrollHeight - el.clientHeight > 2);
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [text, expanded]);

  return (
    <div className="xr-reason">
      <FiMessageSquare size={12} />
      <p ref={ref} className={expanded ? '' : 'is-clamped'}>{text}</p>
      {(overflowing || expanded) && (
        <button type="button" className="xr-more" onClick={() => setExpanded((v) => !v)}>
          {expanded ? 'Show less' : 'Read more'}
        </button>
      )}
    </div>
  );
};

const REJECT_REASONS = [
  'Deadline cannot move',
  'Please finish on the current date',
  'Talk to me first',
];

const toInputValue = (raw, dateOnly = false) => {
  if (!raw) return '';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  const datePart = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return dateOnly ? datePart : `${datePart}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const ExtensionRequestsPanel = ({ userId = '', onCountsChange, onDecisionSuccess }) => {
  const [requests, setRequests] = useState([]);
  const [counts, setCounts] = useState({ all: 0, pending: 0, approved: 0, rejected: 0 });
  const [canApprove, setCanApprove] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [statusFilter, setStatusFilter] = useState('pending');
  const [entityTypeFilter, setEntityTypeFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [decision, setDecision] = useState(EMPTY_DECISION);

  // Parents pass inline callbacks; keep them in refs so a parent re-render never re-fetches.
  const countsCbRef = useRef(onCountsChange);
  const decisionCbRef = useRef(onDecisionSuccess);
  useEffect(() => {
    countsCbRef.current = onCountsChange;
    decisionCbRef.current = onDecisionSuccess;
  });

  const fetchRequests = useCallback(
    async ({ silent = false } = {}) => {
      if (silent) setRefreshing(true);
      else setLoading(true);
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
        const nextCounts = res.data?.counts || { all: 0, pending: 0, approved: 0, rejected: 0 };
        setRequests(Array.isArray(res.data?.requests) ? res.data.requests : []);
        setCounts(nextCounts);
        setCanApprove(Boolean(res.data?.canApprove));
        setTotalPages(res.data?.pagination?.totalPages || 1);
        setTotal(res.data?.pagination?.total || 0);
        if (countsCbRef.current) countsCbRef.current(nextCounts);
      } catch (err) {
        setError(err?.response?.data?.message || 'Could not load extension requests.');
        setRequests([]);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [statusFilter, entityTypeFilter, userId, search, page]
  );

  useEffect(() => {
    const timer = setTimeout(() => fetchRequests(), search.trim() ? 300 : 0);
    return () => clearTimeout(timer);
  }, [fetchRequests, search]);

  // Lock page scroll while the decision sheet is open
  useEffect(() => {
    if (!decision.item) return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e) => {
      if (e.key === 'Escape') setDecision((d) => (d.saving ? d : EMPTY_DECISION));
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [decision.item]);

  const openDecision = (item, mode) => {
    const dateOnly = item.entityType === 'project';
    setDecision({
      ...EMPTY_DECISION,
      item,
      mode,
      adjustedDate: mode === 'approve' ? toInputValue(item.requestedDueDate, dateOnly) : '',
    });
  };

  const closeDecision = () => setDecision((d) => (d.saving ? d : EMPTY_DECISION));

  const confirmDecision = async () => {
    const { item, mode, adjustedDate, note } = decision;
    if (!item) return;
    const approve = mode === 'approve';
    const dateOnly = item.entityType === 'project';

    let adjustedDueDate;
    if (approve && adjustedDate) {
      if (dateOnly) {
        adjustedDueDate = adjustedDate;
      } else {
        const parsed = new Date(adjustedDate);
        if (Number.isNaN(parsed.getTime()) || parsed.getTime() <= Date.now()) {
          setDecision((d) => ({ ...d, error: 'Pick a date and time in the future.' }));
          return;
        }
        // Send an exact instant so the server's time zone can't shift it.
        adjustedDueDate = parsed.toISOString();
      }
    }

    setDecision((d) => ({ ...d, saving: true, error: '' }));
    try {
      await axios.patch(
        `/tasks/all/extension-requests/${item._id}/decide`,
        { approve, ...(adjustedDueDate ? { adjustedDueDate } : {}), decisionNote: note.trim() },
        { _skipErrorNotify: true }
      );
      setDecision(EMPTY_DECISION);
      await fetchRequests({ silent: true });
      if (decisionCbRef.current) decisionCbRef.current(approve);
    } catch (err) {
      setDecision((d) => ({
        ...d,
        saving: false,
        error: err?.response?.data?.message || 'Could not save. Please try again.',
      }));
      if (err?.response?.status === 409) fetchRequests({ silent: true });
    }
  };

  const changeStatus = (key) => {
    setStatusFilter(key);
    setPage(1);
  };

  const renderSkeleton = () => (
    <div className="xr-list" aria-hidden="true">
      {[0, 1, 2].map((i) => (
        <div className="xr-card xr-skeleton" key={i}>
          <div className="xr-card-head">
            <span className="xr-sk xr-sk-avatar" />
            <div style={{ flex: 1, display: 'grid', gap: 6 }}>
              <span className="xr-sk" style={{ width: '45%', height: 12 }} />
              <span className="xr-sk" style={{ width: '25%', height: 10 }} />
            </div>
          </div>
          <span className="xr-sk" style={{ width: '70%', height: 16 }} />
          <span className="xr-sk" style={{ width: '100%', height: 56, borderRadius: 12 }} />
        </div>
      ))}
    </div>
  );

  const renderCard = (item, index) => {
    const type = TYPE_META[item.entityType] || { label: item.entityType, cls: '' };
    const dateOnly = item.entityType === 'project';
    const requester = item.requestedBy?.name || item.requestedBy?.email || 'Employee';
    const days = item.extraDays || 1;
    const showApproved = item.status === 'approved' && item.approvedDueDate;
    const urgency = getUrgency(item);
    const context = item.entityType === 'project_task' && item.projectName
      ? item.projectName
      : item.clientName || '';

    return (
      <article
        className={`xr-card is-${item.status}`}
        key={item._id}
        style={{ animationDelay: `${Math.min(index, 8) * 40}ms` }}
      >
        <header className="xr-card-head">
          <span className="xr-avatar" style={avatarStyle(requester)} aria-hidden="true">
            {initialsOf(requester)}
          </span>
          <div className="xr-who">
            <span className="xr-who-name">{requester}</span>
            <span className="xr-who-time">
              <FiClock size={11} /> asked {timeAgo(item.createdAt)}
            </span>
          </div>
          <span className={`xr-status is-${item.status}`}>
            <span className="xr-status-dot" aria-hidden="true" />
            {item.status === 'pending' ? 'Pending' : item.status === 'approved' ? 'Approved' : 'Rejected'}
          </span>
        </header>

        <div className="xr-card-title">
          <h4 title={item.title}>{item.title}</h4>
          <div className="xr-tags">
            <span className={`xr-type ${type.cls}`}>{type.label}</span>
            {urgency && <span className={`xr-urgency ${urgency.cls}`}>{urgency.label}</span>}
            {context && (
              <span className="xr-context" title={context}>
                <FiFolder size={11} /> {context}
              </span>
            )}
          </div>
        </div>

        <div className="xr-dates">
          <div className="xr-date">
            <span className="xr-date-label">Current</span>
            <span className={`xr-date-value is-old ${urgency?.cls === 'is-overdue' ? 'is-late' : ''}`}>
              {formatDate(item.currentDueDate, dateOnly)}
            </span>
          </div>
          <span className="xr-date-arrow" aria-hidden="true">
            <FiArrowRight size={14} />
          </span>
          <div className="xr-date is-new">
            <span className="xr-date-label">
              {showApproved ? 'Approved' : 'Requested'}
              <span className="xr-days">+{days}d</span>
            </span>
            <span className="xr-date-value">
              {formatDate(showApproved ? item.approvedDueDate : item.requestedDueDate, dateOnly)}
            </span>
          </div>
        </div>

        {item.reason && <ReasonText text={item.reason} />}

        {item.status !== 'pending' && item.decidedBy && (
          <p className={`xr-decided is-${item.status}`}>
            {item.status === 'approved' ? <FiCheck size={13} /> : <FiX size={13} />}
            <span>
              {item.status === 'approved' ? 'Approved' : 'Rejected'} by <strong>{item.decidedBy?.name || 'Approver'}</strong>
              {item.decidedAt ? ` · ${timeAgo(item.decidedAt)}` : ''}
              {item.decisionNote ? <em> — “{item.decisionNote}”</em> : null}
            </span>
          </p>
        )}

        {canApprove && item.status === 'pending' && (
          <div className="xr-actions">
            <button type="button" className="xr-btn xr-btn-reject" onClick={() => openDecision(item, 'reject')}>
              <FiX size={15} /> Reject
            </button>
            <button type="button" className="xr-btn xr-btn-approve" onClick={() => openDecision(item, 'approve')}>
              <FiCheck size={15} /> Approve
            </button>
          </div>
        )}
      </article>
    );
  };

  const renderDecisionSheet = () => {
    const { item, mode, adjustedDate, note, saving, error: sheetError } = decision;
    if (!item || typeof document === 'undefined') return null;
    const approve = mode === 'approve';
    const dateOnly = item.entityType === 'project';

    return createPortal(
      <div className="xr-sheet-overlay" onMouseDown={(e) => e.target === e.currentTarget && closeDecision()}>
        <div className="xr-sheet" role="dialog" aria-modal="true" aria-labelledby="xr-sheet-title">
          <span className="xr-sheet-grabber" aria-hidden="true" />
          <header className="xr-sheet-head">
            <span className={`xr-sheet-icon ${approve ? 'is-approve' : 'is-reject'}`}>
              {approve ? <FiCheck size={18} /> : <FiX size={18} />}
            </span>
            <div className="xr-sheet-heading">
              <h3 id="xr-sheet-title">{approve ? 'Approve extension' : 'Reject extension'}</h3>
              <p title={item.title}>{item.title}</p>
            </div>
            <button type="button" className="xr-icon-btn" onClick={closeDecision} aria-label="Close" disabled={saving}>
              <FiX size={18} />
            </button>
          </header>

          <div className="xr-sheet-body">
            <div className="xr-sheet-summary">
              <span>{item.requestedBy?.name || 'Employee'} asked for</span>
              <strong>{formatDate(item.requestedDueDate, dateOnly)}</strong>
              <span className="xr-days">+{item.extraDays || 1}d</span>
            </div>

            {approve && (
              <label className="xr-field">
                <span>New {dateOnly ? 'end date' : 'due date & time'}</span>
                <input
                  type={dateOnly ? 'date' : 'datetime-local'}
                  className="xr-input"
                  value={adjustedDate}
                  onChange={(e) => setDecision((d) => ({ ...d, adjustedDate: e.target.value, error: '' }))}
                />
                <small>You can change the date before approving.</small>
              </label>
            )}

            {!approve && (
              <div className="xr-quick" role="group" aria-label="Quick reasons">
                {REJECT_REASONS.map((r) => (
                  <button
                    key={r}
                    type="button"
                    className={`xr-chip ${note === r ? 'is-active' : ''}`}
                    onClick={() => setDecision((d) => ({ ...d, note: r }))}
                  >
                    {r}
                  </button>
                ))}
              </div>
            )}

            <label className="xr-field">
              <span>{approve ? 'Note (optional)' : 'Reason (optional)'}</span>
              <textarea
                className="xr-input xr-textarea"
                rows={3}
                maxLength={500}
                value={note}
                onChange={(e) => setDecision((d) => ({ ...d, note: e.target.value }))}
                placeholder={approve ? 'Add a note for the employee' : 'Tell the employee why'}
              />
            </label>

            {sheetError && <div className="xr-alert is-error">{sheetError}</div>}
          </div>

          <footer className="xr-sheet-foot">
            <button type="button" className="xr-btn xr-btn-ghost" onClick={closeDecision} disabled={saving}>
              Cancel
            </button>
            <button
              type="button"
              className={`xr-btn ${approve ? 'xr-btn-approve' : 'xr-btn-reject-solid'}`}
              onClick={confirmDecision}
              disabled={saving}
            >
              {saving ? <span className="xr-spinner" aria-hidden="true" /> : approve ? <FiCheck size={15} /> : <FiX size={15} />}
              {saving ? 'Saving…' : approve ? 'Approve' : 'Reject'}
            </button>
          </footer>
        </div>
      </div>,
      document.body
    );
  };

  return (
    <section className="xr-panel" aria-label="Extension requests">
      <div className="xr-hero">
        <div className="xr-hero-text">
          <span className="xr-hero-icon" aria-hidden="true">
            <FiCalendar size={18} />
          </span>
          <div>
            <h2>Extension Requests</h2>
            <p>
              {counts.pending > 0
                ? `${counts.pending} request${counts.pending === 1 ? '' : 's'} waiting for a decision`
                : 'All caught up — nothing waiting'}
            </p>
          </div>
        </div>
        <div className="xr-hero-stats" aria-label="Summary">
          <div className="xr-hero-stat">
            <strong>{counts.pending || 0}</strong>
            <span>Pending</span>
          </div>
          <div className="xr-hero-stat">
            <strong>{counts.approved || 0}</strong>
            <span>Approved</span>
          </div>
          <div className="xr-hero-stat">
            <strong>{counts.rejected || 0}</strong>
            <span>Rejected</span>
          </div>
        </div>
        <button
          type="button"
          className={`xr-icon-btn xr-refresh ${refreshing ? 'is-spinning' : ''}`}
          onClick={() => fetchRequests({ silent: true })}
          disabled={loading || refreshing}
          aria-label="Refresh"
          title="Refresh"
        >
          <FiRefreshCw size={16} />
        </button>
      </div>

      <div className="xr-sticky">
        <div className="xr-segment" role="tablist" aria-label="Filter by status">
          {STATUS_TABS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={statusFilter === tab.key}
              className={`xr-segment-item ${statusFilter === tab.key ? 'is-active' : ''}`}
              onClick={() => changeStatus(tab.key)}
            >
              <span>{tab.label}</span>
              <span className={`xr-count is-${tab.key}`}>
                {counts[tab.key] ?? 0}
              </span>
            </button>
          ))}
        </div>

        <div className="xr-search">
          <FiSearch size={15} aria-hidden="true" />
          <input
            type="search"
            placeholder="Search task, project or reason"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            aria-label="Search extension requests"
          />
          {search && (
            <button type="button" className="xr-clear" onClick={() => setSearch('')} aria-label="Clear search">
              <FiX size={14} />
            </button>
          )}
        </div>

        <div className="xr-chips" role="group" aria-label="Filter by type">
          {TYPE_FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              className={`xr-chip ${entityTypeFilter === f.key ? 'is-active' : ''}`}
              aria-pressed={entityTypeFilter === f.key}
              onClick={() => {
                setEntityTypeFilter(f.key);
                setPage(1);
              }}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {!loading && !canApprove && (
        <div className="xr-alert is-info">
          <FiShield size={15} />
          <span>
            View only. To accept or reject, an admin must give you <strong>Approve Extensions</strong> on{' '}
            <strong>Company All Task</strong> in Page Management.
          </span>
        </div>
      )}

      {error && <div className="xr-alert is-error">{error}</div>}

      {loading ? (
        renderSkeleton()
      ) : requests.length === 0 ? (
        <div className="xr-empty">
          <span className="xr-empty-icon">
            <FiInbox size={26} />
          </span>
          <h4>No {statusFilter === 'all' ? '' : statusFilter} requests</h4>
          <p>When someone asks for more time on a task or project, it will show up here.</p>
        </div>
      ) : (
        <div className="xr-list">
          {(() => {
            let index = 0;
            return groupRequests(requests).map((group) => (
              <div className="xr-group" key={group.key}>
                <div className="xr-group-label">
                  <span>{group.label}</span>
                  <span className="xr-group-line" aria-hidden="true" />
                  <span className="xr-group-count">{group.items.length}</span>
                </div>
                <div className="xr-group-grid">
                  {group.items.map((item) => renderCard(item, index++))}
                </div>
              </div>
            ));
          })()}
        </div>
      )}

      {!loading && totalPages > 1 && (
        <nav className="xr-pager" aria-label="Pages">
          <button
            type="button"
            className="xr-icon-btn"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            aria-label="Previous page"
          >
            <FiChevronLeft size={18} />
          </button>
          <span>
            Page <strong>{page}</strong> of {totalPages} · {total} requests
          </span>
          <button
            type="button"
            className="xr-icon-btn"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            aria-label="Next page"
          >
            <FiChevronRight size={18} />
          </button>
        </nav>
      )}

      {renderDecisionSheet()}
    </section>
  );
};

export default ExtensionRequestsPanel;
