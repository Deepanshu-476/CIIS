import React, { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import axios from "../../utils/axiosConfig";
import { attendanceBreakDetails, attendanceLocation, attendanceModeLabel, attendancePhotoUrl, attendanceReportTime } from "../../utils/attendanceExport";
import { getPlaceNameFromCoords, calculateDistanceMeters } from "../../utils/geocoding";

function PunchLocationDisplay({ rawLocation, location, label, branchOfficeLoc, branchFallbackName }) {
  const [resolvedPlace, setResolvedPlace] = useState(
    rawLocation?.placeName || rawLocation?.address || location?.placeName || location?.address || ''
  );
  const [loadingPlace, setLoadingPlace] = useState(
    !rawLocation?.placeName && !rawLocation?.address && !location?.placeName && !location?.address && Boolean(location?.latitude != null && location?.longitude != null)
  );

  useEffect(() => {
    const existing = rawLocation?.placeName || rawLocation?.address || location?.placeName || location?.address;
    if (existing) {
      setResolvedPlace(existing);
      setLoadingPlace(false);
      return;
    }
    if (location?.latitude != null && location?.longitude != null) {
      let isMounted = true;
      setLoadingPlace(true);
      getPlaceNameFromCoords(location.latitude, location.longitude)
        .then(name => {
          if (isMounted) {
            if (name) setResolvedPlace(name);
            setLoadingPlace(false);
          }
        })
        .catch(() => {
          if (isMounted) setLoadingPlace(false);
        });
      return () => { isMounted = false; };
    }
  }, [location?.latitude, location?.longitude, rawLocation?.placeName, rawLocation?.address, location?.placeName, location?.address]);

  let distance = location.distanceFromOfficeMeters;
  if (distance == null && branchOfficeLoc && branchOfficeLoc.latitude != null && branchOfficeLoc.longitude != null && location.latitude != null && location.longitude != null) {
    distance = calculateDistanceMeters(branchOfficeLoc.latitude, branchOfficeLoc.longitude, location.latitude, location.longitude);
  }

  const branchName = rawLocation?.branchName || location.branchName || branchFallbackName || 'Branch';
  const displayPlace = resolvedPlace || (loadingPlace ? 'Locating...' : location.coordinates || 'Location');

  const tooltipParts = [
    displayPlace,
    location.coordinates ? `Coordinates: ${location.coordinates}` : null,
    location.accuracy != null ? `Accuracy: ±${Math.round(location.accuracy)}m` : null,
    distance != null && Number.isFinite(Number(distance)) ? `Distance: ${Number(distance) < 1000 ? `${Math.round(Number(distance))}m` : `${(Number(distance) / 1000).toFixed(2)}km`} from ${branchName}` : null
  ].filter(Boolean).join('\n');

  const isNear = distance != null && Number.isFinite(Number(distance)) && Number(distance) <= 100;
  const distanceLabel = distance != null && Number.isFinite(Number(distance))
    ? (Number(distance) < 1000 ? `${Math.round(Number(distance))}m` : `${(Number(distance) / 1000).toFixed(1)}km`)
    : null;

  return (
    <div style={{ display: "inline-flex", alignItems: "center", gap: 3, maxWidth: "100%", lineHeight: 1.2 }}>
      <a
        href={location.url}
        target="_blank"
        rel="noreferrer"
        title={tooltipParts}
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 3,
          padding: "1px 6px",
          background: "#eff6ff",
          border: "1px solid #bfdbfe",
          borderRadius: 4,
          color: "#1d4ed8",
          textDecoration: "none",
          fontSize: "0.72rem",
          fontWeight: 500,
          lineHeight: 1.2,
          maxWidth: "100%",
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis",
          cursor: "pointer"
        }}
      >
        <span style={{ fontSize: "0.74rem", flexShrink: 0 }}>📍</span>
        <span style={{
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
          maxWidth: 160
        }}>
          {displayPlace}
        </span>
        {distanceLabel && (
          <span
            style={{
              fontSize: "0.65rem",
              fontWeight: 700,
              color: isNear ? "#15803d" : "#b45309",
              backgroundColor: isNear ? "#dcfce7" : "#fef3c7",
              padding: "0 3px",
              borderRadius: 3,
              marginLeft: 2,
              flexShrink: 0
            }}
          >
            {distanceLabel}
          </span>
        )}
      </a>
    </div>
  );
}

export function AttendancePunch({ record, direction, showTime = false }) {
  const label = direction === "in" ? "Clock in" : "Clock out";
  const rawLocation = record?.[`${direction}Location`];
  const location = attendanceLocation(rawLocation);
  const photo = attendancePhotoUrl(record?.[`${direction}SelfieUrl`], record?.attendancePhotoBaseUrl || axios.defaults.baseURL);
  const rawMode = record?.[`${direction}AttendanceMode`];
  const mode = attendanceModeLabel(rawMode);
  const time = showTime && attendanceReportTime(record?.[`${direction}Time`]);
  if (!location && !photo && !mode && !time) return null;

  const branchOfficeLoc = record?.user?.branch?.officeLocation || record?.user?.company?.officeLocation;
  const branchFallbackName = record?.user?.branch?.name || record?.user?.branchName || record?.user?.company?.companyName;

  // Don't show redundant "LOCATION" or "WEB" text pill when location badge is already shown
  const isRedundantMode = location && (rawMode === 'location' || rawMode === 'web' || !rawMode);

  return (
    <div style={{ display: "inline-flex", alignItems: "center", gap: 3, marginTop: 2, maxWidth: "100%", flexWrap: "nowrap" }}>
      {time && <strong style={{ fontSize: "0.75rem", whiteSpace: "nowrap" }}>{label} · {time}</strong>}
      {mode && !isRedundantMode && (
        <span
          title={`${label} mode: ${mode}`}
          style={{
            fontSize: "0.60rem",
            fontWeight: 600,
            color: "#475569",
            background: "#f1f5f9",
            border: "1px solid #cbd5e1",
            padding: "0 3px",
            borderRadius: 3,
            textTransform: "uppercase",
            whiteSpace: "nowrap",
            flexShrink: 0
          }}
        >
          {mode}
        </span>
      )}
      {location && (
        <PunchLocationDisplay
          rawLocation={rawLocation}
          location={location}
          label={label}
          branchOfficeLoc={branchOfficeLoc}
          branchFallbackName={branchFallbackName}
        />
      )}
      {photo && (
        <a href={photo} target="_blank" rel="noreferrer" title="View punch selfie" style={{ display: "inline-flex", alignItems: "center", flexShrink: 0 }}>
          <img src={photo} alt={`${label} photo`} width={20} height={20} loading="lazy" referrerPolicy="no-referrer" style={{ objectFit: "cover", borderRadius: 3, border: "1px solid #cbd5e1" }} />
        </a>
      )}
    </div>
  );
}

export function AttendanceBreaks({ record, compact = false }) {
  const { punched, automatic, scheduled } = attendanceBreakDetails(record);
  const [open, setOpen] = useState(false);
  const [popoverStyle, setPopoverStyle] = useState(null);
  const triggerRef = useRef(null);
  const popoverRef = useRef(null);
  const closeTimerRef = useRef(null);

  const items = [
    ...punched.map((text, idx) => ({ key: `punch-${idx}`, kind: 'punched', text })),
    ...automatic.map((text, idx) => ({ key: `auto-${idx}`, kind: 'auto', text: `Auto-deducted · ${text}` })),
    ...scheduled.map((text, idx) => ({
      key: `schedule-${idx}`,
      kind: 'scheduled',
      text: `${record.scheduledBreaksFromCurrentPolicy ? 'Current fixed schedule' : 'Fixed schedule'} · ${text}`,
    })),
  ];

  const punchedBreaks = (Array.isArray(record?.breaks) ? record.breaks : []).filter((entry) => entry?.start);
  const compactEntries = [
    ...punchedBreaks.map((entry, idx) => ({
      key: `c-punch-${idx}`,
      name: String(entry.label || entry.reason || "Break").trim(),
      inProgress: !entry.end,
      timing: `${attendanceReportTime(entry.start)} – ${entry.end ? attendanceReportTime(entry.end) : "In progress"}`,
    })),
    ...(Array.isArray(record?.autoBreaks) ? record.autoBreaks : []).map((entry, idx) => ({
      key: `c-auto-${idx}`,
      name: String(entry.label || "Break").trim(),
      inProgress: false,
      timing: `${attendanceReportTime(entry.start)} – ${attendanceReportTime(entry.end)}`,
    })),
    ...(Array.isArray(record?.scheduledBreaks) ? record.scheduledBreaks : []).map((entry, idx) => ({
      key: `c-sched-${idx}`,
      name: String(entry.name || "Break").trim(),
      inProgress: false,
      timing: `${entry.start} – ${entry.end}`,
    })),
  ];

  useEffect(() => () => {
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    const updatePos = () => {
      const el = triggerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const width = Math.min(290, Math.max(220, window.innerWidth - 20));
      const left = Math.min(Math.max(10, rect.left), Math.max(10, window.innerWidth - width - 10));
      const spaceBelow = window.innerHeight - rect.bottom - 12;
      const openAbove = spaceBelow < 160 && rect.top > spaceBelow;
      setPopoverStyle({
        position: "fixed",
        left: `${left}px`,
        ...(openAbove
          ? { bottom: `${window.innerHeight - rect.top + 6}px`, maxHeight: `${Math.max(120, Math.min(260, rect.top - 16))}px` }
          : { top: `${rect.bottom + 6}px`, maxHeight: `${Math.max(120, Math.min(260, spaceBelow))}px` }),
        width: `${width}px`,
        overflowY: "auto",
        zIndex: 100020,
        background: "#ffffff",
        border: "1px solid #e2e8f0",
        borderRadius: "10px",
        boxShadow: "0 14px 32px -6px rgba(15, 23, 42, 0.22), 0 4px 10px -2px rgba(15, 23, 42, 0.08)",
        padding: "8px 10px",
        textAlign: "left",
        boxSizing: "border-box",
      });
    };
    updatePos();

    const onPointerDown = (event) => {
      if (triggerRef.current?.contains(event.target) || popoverRef.current?.contains(event.target)) return;
      setOpen(false);
    };
    const onKeyDown = (event) => {
      if (event.key === "Escape") setOpen(false);
    };
    const onScrollOrResize = (event) => {
      if (popoverRef.current && event?.target && popoverRef.current.contains(event.target)) return;
      setOpen(false);
    };

    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onScrollOrResize);
    window.addEventListener("scroll", onScrollOrResize, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onScrollOrResize);
      window.removeEventListener("scroll", onScrollOrResize, true);
    };
  }, [open]);

  if (!items.length) return null;

  const openPopover = () => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setOpen(true);
  };

  const scheduleClose = () => {
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    closeTimerRef.current = setTimeout(() => setOpen(false), 120);
  };

  const isInProgress = compactEntries.some((item) => item.inProgress);
  const summaryCount = punchedBreaks.length || compactEntries.length;
  const badgeText = isInProgress
    ? `On Break (${summaryCount})`
    : `${summaryCount} ${summaryCount === 1 ? "break" : "breaks"}`;

  if (compact) {
    return (
      <>
        <button
          ref={triggerRef}
          type="button"
          onMouseEnter={openPopover}
          onMouseLeave={scheduleClose}
          onClick={(e) => {
            e.stopPropagation();
            if (closeTimerRef.current) {
              clearTimeout(closeTimerRef.current);
              closeTimerRef.current = null;
            }
            setOpen((prev) => !prev);
          }}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 5,
            marginTop: 3,
            padding: "2px 8px",
            borderRadius: 999,
            border: `1px solid ${isInProgress ? "#fcd34d" : "#cbd5e1"}`,
            background: isInProgress ? "#fffbeb" : "#f8fafc",
            color: isInProgress ? "#b45309" : "#334155",
            fontSize: "0.7rem",
            fontWeight: 600,
            lineHeight: 1.3,
            whiteSpace: "nowrap",
            cursor: "pointer",
          }}
        >
          {isInProgress && (
            <span
              style={{
                width: 6,
                height: 6,
                borderRadius: "50%",
                backgroundColor: "#f59e0b",
                flexShrink: 0,
              }}
            />
          )}
          <span>{badgeText}</span>
        </button>

        {open && popoverStyle && typeof document !== "undefined" && createPortal(
          <div
            ref={popoverRef}
            style={popoverStyle}
            onMouseEnter={openPopover}
            onMouseLeave={scheduleClose}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {compactEntries.map((entry, idx) => (
                <div
                  key={entry.key}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 12,
                    paddingBottom: idx < compactEntries.length - 1 ? 6 : 0,
                    borderBottom: idx < compactEntries.length - 1 ? "1px solid #f1f5f9" : "none",
                  }}
                >
                  <span style={{ fontWeight: 600, color: "#0f172a", fontSize: "0.78rem" }}>
                    {entry.name}
                  </span>
                  <span
                    style={{
                      fontSize: "0.74rem",
                      fontVariantNumeric: "tabular-nums",
                      whiteSpace: "nowrap",
                      color: entry.inProgress ? "#b45309" : "#475569",
                      fontWeight: entry.inProgress ? 600 : 500,
                    }}
                  >
                    {entry.timing}
                  </span>
                </div>
              ))}
            </div>
          </div>,
          document.body
        )}
      </>
    );
  }

  return (
    <ul style={{ margin: "6px 0", paddingLeft: 18, fontSize: "0.8rem", display: "flex", flexDirection: "column", gap: 3 }}>
      {items.map((item) => <li key={item.key}>{item.text}</li>)}
    </ul>
  );
}

export function AttendancePunchDetails({ record, compact = false }) {
  const mode = attendanceModeLabel(record.attendanceMode);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "6px", padding: "4px 0" }}>
      {mode && <div style={{ fontSize: "0.75rem", color: "#64748b" }}>Attendance mode · <strong>{mode}</strong></div>}
      <AttendancePunch record={record} direction="in" showTime />
      <AttendancePunch record={record} direction="out" showTime />
      <AttendanceBreaks record={record} compact={compact} />
    </div>
  );
}
