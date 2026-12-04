import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FiCheck, FiChevronDown } from 'react-icons/fi';

const DownwardStatusSelect = ({
  value,
  options = [],
  placeholder = 'Change Status',
  disabled = false,
  title = 'Change Status',
  isOverdue = false,
  onChange,
  minWidth = '130px',
}) => {
  const [open, setOpen] = useState(false);
  const [menuStyle, setMenuStyle] = useState(null);
  const triggerRef = useRef(null);
  const menuRef = useRef(null);

  const selectedOption = options.find((opt) => String(opt.value) === String(value));
  const displayLabel = selectedOption ? selectedOption.label : placeholder;

  const updatePosition = () => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const viewportPadding = 10;
    const menuWidth = Math.min(
      Math.max(rect.width, 156),
      Math.max(140, window.innerWidth - viewportPadding * 2)
    );
    const maxLeft = Math.max(viewportPadding, window.innerWidth - menuWidth - viewportPadding);
    const left = Math.min(Math.max(viewportPadding, rect.left), maxLeft);
    const top = rect.bottom + 6;
    const availableBelow = window.innerHeight - top - viewportPadding;
    const maxHeight = Math.max(96, Math.min(270, availableBelow));

    setMenuStyle({
      position: 'fixed',
      top: `${top}px`,
      left: `${left}px`,
      width: `${menuWidth}px`,
      maxHeight: `${maxHeight}px`,
      overflowY: 'auto',
      WebkitOverflowScrolling: 'touch',
      zIndex: 100020,
      backgroundColor: '#ffffff',
      border: '1px solid #e2e8f0',
      borderRadius: '10px',
      boxShadow: '0 12px 28px -6px rgba(15, 23, 42, 0.18), 0 4px 10px -2px rgba(15, 23, 42, 0.08)',
      padding: '4px',
      boxSizing: 'border-box',
    });
  };

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, options.length]);

  useEffect(() => {
    if (!open) return undefined;

    const handlePointerDown = (event) => {
      if (
        triggerRef.current?.contains(event.target) ||
        menuRef.current?.contains(event.target)
      ) {
        return;
      }
      setOpen(false);
    };

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') setOpen(false);
    };

    const handleScrollOrResize = (event) => {
      if (menuRef.current && event?.target && menuRef.current.contains(event.target)) {
        return;
      }
      setOpen(false);
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('scroll', handleScrollOrResize, true);

    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, true);
    };
  }, [open]);

  const handleToggle = (event) => {
    event.stopPropagation();
    if (disabled) return;
    setOpen((prev) => !prev);
  };

  const handleSelect = (event, nextValue) => {
    event.stopPropagation();
    setOpen(false);
    if (String(nextValue) !== String(value) && typeof onChange === 'function') {
      onChange(nextValue);
    }
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        title={title}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={handleToggle}
        className="dss-trigger"
        style={{
          width: '100%',
          minWidth,
          height: '36px',
          padding: '0 10px 0 12px',
          backgroundImage: 'none',
          backgroundColor: disabled ? '#f8fafc' : '#ffffff',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          fontSize: '13px',
          lineHeight: '1.2',
          border: `1px solid ${open ? '#4f46e5' : isOverdue ? '#f44336' : '#cbd5e1'}`,
          boxShadow: open ? '0 0 0 3px rgba(79, 70, 229, 0.12)' : 'none',
          color: isOverdue ? '#f44336' : '#1e293b',
          fontWeight: isOverdue ? '600' : '500',
          borderRadius: '8px',
          boxSizing: 'border-box',
          whiteSpace: 'nowrap',
          cursor: disabled ? 'not-allowed' : 'pointer',
          opacity: disabled ? 0.65 : 1,
          textAlign: 'left',
          margin: 0,
        }}
      >
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{displayLabel}</span>
        <FiChevronDown
          size={14}
          style={{
            flexShrink: 0,
            color: '#64748b',
            transform: open ? 'rotate(180deg)' : 'rotate(0deg)',
            transition: 'transform 0.15s ease',
          }}
        />
      </button>

      {open && menuStyle && typeof document !== 'undefined' && createPortal(
        <div
          ref={menuRef}
          role="listbox"
          style={menuStyle}
          onClick={(e) => e.stopPropagation()}
        >
          {options.map((option) => {
            const isSelected = String(option.value) === String(value);
            return (
              <button
                key={option.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                onClick={(e) => handleSelect(e, option.value)}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '8px',
                  padding: '8px 10px',
                  border: 'none',
                  borderRadius: '6px',
                  backgroundColor: isSelected ? '#eef2ff' : 'transparent',
                  color: isSelected ? '#4338ca' : '#1e293b',
                  fontSize: '13px',
                  fontWeight: isSelected ? 600 : 500,
                  textAlign: 'left',
                  cursor: 'pointer',
                  transition: 'background-color 0.12s ease',
                }}
                onMouseEnter={(e) => {
                  if (!isSelected) e.currentTarget.style.backgroundColor = '#f8fafc';
                }}
                onMouseLeave={(e) => {
                  if (!isSelected) e.currentTarget.style.backgroundColor = 'transparent';
                }}
              >
                <span>{option.label}</span>
                {isSelected && <FiCheck size={13} style={{ flexShrink: 0, color: '#4f46e5' }} />}
              </button>
            );
          })}
        </div>,
        document.body
      )}
    </>
  );
};

export default DownwardStatusSelect;
