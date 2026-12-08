import React, { useEffect, useRef } from 'react';
import { FiX } from 'react-icons/fi';
import AddLead from '../admin/AddLead';
import './CrmHubShell.css';

export default function QuickAddLeadDrawer({
  open,
  onClose,
  title = 'Add New Lead',
  addLeadProps = {},
  onSaved,
}) {
  const closeTimerRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        onClose?.();
      }
    };

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
      clearTimeout(closeTimerRef.current);
    };
  }, [open, onClose]);

  if (!open) return null;

  const { onSaved: innerOnSaved, ...restAddLeadProps } = addLeadProps || {};

  const handleSaved = (item) => {
    innerOnSaved?.(item);
    onSaved?.(item);
    clearTimeout(closeTimerRef.current);
    closeTimerRef.current = setTimeout(() => {
      onClose?.();
    }, 900);
  };

  return (
    <div
      className="crm-drawer-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose?.();
      }}
    >
      <aside
        className="crm-drawer-panel"
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <header className="crm-drawer-header">
          <h2 className="crm-drawer-title">{title}</h2>
          <button
            type="button"
            className="crm-drawer-close"
            onClick={() => onClose?.()}
            aria-label="Close drawer"
          >
            <FiX size={18} />
          </button>
        </header>
        <div className="crm-drawer-body">
          <AddLead
            showPageHeader={false}
            {...restAddLeadProps}
            onSaved={handleSaved}
          />
        </div>
      </aside>
    </div>
  );
}
