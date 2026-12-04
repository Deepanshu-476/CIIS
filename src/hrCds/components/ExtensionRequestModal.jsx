import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { FiAlertCircle, FiSend, FiX } from 'react-icons/fi';
import axios from '../../utils/axiosConfig';
import './ExtensionRequestModal.css';

const DAY_MS = 24 * 60 * 60 * 1000;
const QUICK_DAYS = [1, 2, 3, 5, 7, 14];

const ENTITY_LABELS = {
  project: 'Project',
  project_task: 'Project task',
  client: 'Client task',
  assigned: 'Assigned task',
  self: 'Self task',
};

const pad = (n) => String(n).padStart(2, '0');

const toLocalDateTimeInput = (d) => (!d || Number.isNaN(d.getTime()) ? '' :
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`);

const toLocalDateInput = (d) => (!d || Number.isNaN(d.getTime()) ? '' :
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`);

const formatReadableDate = (raw, dateOnly = false) => {
  if (!raw) return 'Not set';
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return 'Not set';
  return date.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    ...(dateOnly ? {} : { hour: '2-digit', minute: '2-digit' }),
  });
};

const parseTargetDate = (value, isProject) => {
  if (!value) return null;
  if (isProject) {
    const [y, m, d] = String(value).split('-').map(Number);
    if (!y || !m || !d) return null;
    return new Date(y, m - 1, d, 23, 59, 59, 999);
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

// Extensions are counted from the current deadline, or from now if it has already passed.
const getBaseMs = (currentDueDate) => {
  const now = Date.now();
  const currentMs = currentDueDate ? new Date(currentDueDate).getTime() : 0;
  return Number.isFinite(currentMs) && currentMs > now ? currentMs : now;
};

const formatDelta = (currentDueDate, target) => {
  if (!target) return '';
  const diffMs = target.getTime() - getBaseMs(currentDueDate);
  if (!Number.isFinite(diffMs) || diffMs <= 0) return '';
  if (diffMs >= DAY_MS) {
    const days = Math.round(diffMs / DAY_MS);
    return `+${days} ${days === 1 ? 'day' : 'days'}`;
  }
  const hrs = Math.max(1, Math.round(diffMs / (60 * 60 * 1000)));
  return `+${hrs} ${hrs === 1 ? 'hour' : 'hours'}`;
};

const ExtensionRequestModal = ({
  open,
  onClose,
  entityType = 'self',
  taskId = null,
  projectId = null,
  title = '',
  subtitle = '',
  currentDueDate = null,
  onSubmitted,
}) => {
  const isProject = entityType === 'project';
  const [selectedDays, setSelectedDays] = useState(3);
  const [customDate, setCustomDate] = useState('');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const toInputValue = (date) => (isProject ? toLocalDateInput(date) : toLocalDateTimeInput(date));

  useEffect(() => {
    if (!open) return;
    const suggested = new Date(getBaseMs(currentDueDate) + 3 * DAY_MS);
    setSelectedDays(3);
    setCustomDate(isProject ? toLocalDateInput(suggested) : toLocalDateTimeInput(suggested));
    setReason('');
    setError('');
  }, [open, currentDueDate, isProject, taskId, projectId]);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape' && !submitting && onClose) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, submitting, onClose]);

  const targetDate = useMemo(() => parseTargetDate(customDate, isProject), [customDate, isProject]);
  const deltaLabel = useMemo(() => formatDelta(currentDueDate, targetDate), [currentDueDate, targetDate]);

  if (!open || typeof document === 'undefined') return null;

  const close = () => {
    if (!submitting && onClose) onClose();
  };

  const applyDays = (days) => {
    setSelectedDays(days);
    setCustomDate(toInputValue(new Date(getBaseMs(currentDueDate) + days * DAY_MS)));
    setError('');
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!customDate || !targetDate) {
      setError('Please select the new date.');
      return;
    }
    if (targetDate.getTime() <= Date.now()) {
      setError('The new date must be in the future.');
      return;
    }
    const currentMs = currentDueDate ? new Date(currentDueDate).getTime() : 0;
    if (currentMs > Date.now() && targetDate.getTime() <= currentMs) {
      setError('The new date must be after the current due date.');
      return;
    }

    setSubmitting(true);
    setError('');
    try {
      const payload = {
        entityType,
        ...(taskId ? { taskId } : {}),
        ...(projectId ? { projectId } : {}),
        requestedDueDate: isProject ? customDate : targetDate.toISOString(),
        ...(selectedDays ? { days: selectedDays } : {}),
        reason: reason.trim(),
      };
      const res = await axios.post('/tasks/all/extension-requests', payload, { _skipErrorNotify: true });
      if (onSubmitted) onSubmitted(res.data?.request || null);
      if (onClose) onClose();
    } catch (err) {
      setError(err?.response?.data?.message || 'Could not send the extension request. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const minDateValue = toInputValue(new Date(Date.now() + (isProject ? 60 : 5 * 60) * 1000));
  const heading = isProject ? 'Extend project end date' : 'Extend due date';

  return createPortal(
    <div
      className="erm-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="erm-dialog" role="dialog" aria-modal="true" aria-labelledby="erm-title">
        <header className="erm-header">
          <div>
            <h2 id="erm-title">{heading}</h2>
            <p>Your request will be reviewed by Company All Task approvers.</p>
          </div>
          <button type="button" className="erm-close" onClick={close} aria-label="Close">
            <FiX size={18} />
          </button>
        </header>

        <form className="erm-form" onSubmit={handleSubmit} noValidate>
          <div className="erm-body">
            <section className="erm-context">
              <span className="erm-context-type">{ENTITY_LABELS[entityType] || 'Task'}</span>
              <div className="erm-context-title" title={title}>
                {title || (isProject ? 'Untitled project' : 'Untitled task')}
              </div>
              <div className="erm-context-meta">
                {subtitle && <span>{subtitle}</span>}
                <span>
                  Current due <strong>{formatReadableDate(currentDueDate, isProject)}</strong>
                </span>
              </div>
            </section>

            <div className="erm-field">
              <span className="erm-label" id="erm-extend-label">Extend by</span>
              <div className="erm-segment" role="radiogroup" aria-labelledby="erm-extend-label">
                {QUICK_DAYS.map((days) => (
                  <button
                    key={days}
                    type="button"
                    role="radio"
                    aria-checked={selectedDays === days}
                    className={`erm-segment-item${selectedDays === days ? ' is-active' : ''}`}
                    onClick={() => applyDays(days)}
                  >
                    {days}d
                  </button>
                ))}
              </div>
            </div>

            <div className="erm-field">
              <label className="erm-label" htmlFor="erm-date">
                New {isProject ? 'end date' : 'due date & time'}
              </label>
              <input
                id="erm-date"
                type={isProject ? 'date' : 'datetime-local'}
                className="erm-input"
                min={minDateValue}
                value={customDate}
                onChange={(e) => {
                  setCustomDate(e.target.value);
                  setSelectedDays(null);
                  setError('');
                }}
                required
              />
              {targetDate && deltaLabel && (
                <p className="erm-hint">
                  Moves the deadline to <strong>{formatReadableDate(targetDate, isProject)}</strong>
                  <span className="erm-delta">{deltaLabel}</span>
                </p>
              )}
            </div>

            <div className="erm-field">
              <div className="erm-label-row">
                <label className="erm-label" htmlFor="erm-reason">
                  Reason <span className="erm-optional">(optional)</span>
                </label>
                <span className="erm-counter">{reason.length}/500</span>
              </div>
              <textarea
                id="erm-reason"
                className="erm-input erm-textarea"
                rows={3}
                maxLength={500}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Briefly explain why more time is needed"
              />
            </div>

            {error && (
              <div className="erm-error" role="alert">
                <FiAlertCircle size={16} />
                <span>{error}</span>
              </div>
            )}
          </div>

          <footer className="erm-footer">
            <button type="button" className="erm-btn erm-btn-secondary" onClick={close} disabled={submitting}>
              Cancel
            </button>
            <button type="submit" className="erm-btn erm-btn-primary" disabled={submitting}>
              {submitting ? <span className="erm-spinner" aria-hidden="true" /> : <FiSend size={15} />}
              <span>{submitting ? 'Sending…' : 'Send request'}</span>
            </button>
          </footer>
        </form>
      </div>
    </div>,
    document.body
  );
};

export default ExtensionRequestModal;
