import React from 'react';
import { FiArrowRight } from 'react-icons/fi';

// Building blocks shared by the CRM Admin and Telecaller dashboards.

export function Section({ title, icon: Icon, tone, onGo, goLabel = 'Go to', action, className = '', children }) {
  return (
    <section className={`crmx-section tone-${tone} ${className}`}>
      <header className="crmx-section-head">
        <span className="crmx-section-title">{Icon && <Icon />} {title}</span>
        {action}
        {onGo && (
          <button type="button" className="crmx-go" onClick={onGo}>
            {goLabel} <FiArrowRight />
          </button>
        )}
      </header>
      <div className="crmx-section-body">{children}</div>
    </section>
  );
}

export function Tile({ icon: Icon, tone, value, label, sub, onClick }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag type={onClick ? 'button' : undefined} className={`crmx-tile tone-${tone}`} onClick={onClick}>
      <span className="crmx-tile-icon">{Icon && <Icon />}</span>
      <span className="crmx-tile-text">
        <strong>{value}</strong>
        <small>{label}</small>
        {sub && <em>{sub}</em>}
      </span>
    </Tag>
  );
}

export function ChartBox({ title, aside, children, className = '' }) {
  return (
    <div className={`crmx-chart ${className}`}>
      <div className="crmx-chart-head">
        <h4>{title}</h4>
        {aside}
      </div>
      {children}
    </div>
  );
}

export function SquareLegend({ items, onToggle }) {
  return (
    <div className="crmx-legend">
      {items.map(item => (
        <span
          key={item.key || item.name}
          className={item.dimmed ? 'is-dimmed' : ''}
          onClick={onToggle ? () => onToggle(item.key) : undefined}
          role={onToggle ? 'button' : undefined}
          tabIndex={onToggle ? 0 : undefined}
        >
          <i style={{ background: item.color }} />{item.name}
        </span>
      ))}
    </div>
  );
}
