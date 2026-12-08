import { accountStorage } from '../../../utils/authSession';
import React, { useEffect, useState, useMemo, useRef, useCallback } from "react";
import { attendanceReportFields, attendanceReportRows, attendanceReportImage, attendanceWorkedTime, attendanceCsvCell, attendanceRowsFromResponse, formatAttendanceWorksheet, attendanceExportSummary, resolveScheduledAttendanceStatus, fetchAttendanceDay } from "../../../utils/attendanceExport";
import { AttendancePunch, AttendanceBreaks, AttendancePunchDetails } from "../../components/AttendanceEvidence";
import WeekOffAdminPanel from "../../components/WeekOffAdminPanel";
import BreakAdminPanel from "../../components/BreakAdminPanel";
import axios from "../../../utils/axiosConfig";
import './employee-attendance.css';
import { getCurrentUserId, getStoredUser, getPageAccessUserIds, loadPagePermission, isCompanyPageOwner } from '../../../utils/pageAccess';

const loadXlsx = () => import('xlsx').then(module => module.default || module);
const loadPdfModules = async () => {
  const [jsPdfModule, autoTableModule] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable')
  ]);
  return {
    jsPDF: jsPdfModule.default || jsPdfModule,
    autoTable: autoTableModule.default || autoTableModule
  };
};

import {
  FiCalendar,
  FiUsers,
  FiClock,
  FiCheckCircle,
  FiXCircle,
  FiAlertCircle,
  FiTrendingUp,
  FiSearch,
  FiFilter,
  FiDownload,
  FiFileText,
  FiImage,
  FiWatch,
  FiAlertTriangle,
  FiUserCheck,
  FiUserX,
  FiEdit,
  FiSave,
  FiX,
  FiTrash2,
  FiPlus,
  FiCheck,
  FiRefreshCw,
  FiLock,
  FiEyeOff,
  FiShield,
  FiHome,
  FiCalendar as FiRangeCalendar
} from "react-icons/fi";

export const getIndiaDateKey = (value) => {
  if (!value) return '';
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
    return value.trim();
  }
  const d = new Date(value);
  if (isNaN(d.getTime())) return '';
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit'
    }).format(d);
  } catch {
    const istOffsetMs = 5.5 * 60 * 60 * 1000;
    const istDate = new Date(d.getTime() + istOffsetMs);
    const y = istDate.getUTCFullYear();
    const m = String(istDate.getUTCMonth() + 1).padStart(2, '0');
    const day = String(istDate.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }
};

export const normalizeAttendanceStatusForSave = (status) => {
  if (!status) return 'ABSENT';
  const clean = String(status).trim().toUpperCase().replace(/[\s_-]+/g, '');
  if (clean === 'PRESENT') return 'PRESENT';
  if (clean === 'LATE') return 'LATE';
  if (clean === 'HALFDAY') return 'HALF DAY';
  if (clean === 'ABSENT') return 'ABSENT';
  if (clean === 'UNINFORMEDLEAVE') return 'UNINFORMED LEAVE';
  if (clean === 'HOLIDAY') return 'HOLIDAY';
  if (clean === 'WEEKEND') return 'WEEKEND';
  if (clean === 'SHORTLEAVE') return 'SHORT LEAVE';
  return String(status).trim().toUpperCase();
};

export const formatTimeForInput = (dateValue) => {
  if (!dateValue) return '';
  const d = new Date(dateValue);
  if (isNaN(d.getTime())) return '';
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).format(d);
  } catch {
    return d.toTimeString().slice(0, 5);
  }
};

// Break comes from the server in minutes; Gross is clock-in to clock-out, and Hours Worked is that
// minus the break — the time actually worked.
const formatBreakLabel = minutes => {
  const total = Math.max(0, Math.round(Number(minutes) || 0));
  if (!total) return "--";
  return total < 60 ? `${total}m` : `${Math.floor(total / 60)}h ${total % 60}m`;
};

const parseTimeToMinutes = (timeStr, fallback = 0) => {
  if (!timeStr) return fallback;
  const [h, m] = String(timeStr).split(':').map(Number);
  if (isNaN(h) || isNaN(m)) return fallback;
  return h * 60 + m;
};

const formatMinutesToDuration = (minutes) => {
  const totalMins = Math.max(0, Math.round(minutes));
  const h = String(Math.floor(totalMins / 60)).padStart(2, '0');
  const m = String(totalMins % 60).padStart(2, '0');
  return `${h}:${m}:00`;
};

const formatMinutesToTime = (minutes) => {
  const totalMins = Math.max(0, Math.min(1439, Math.round(minutes)));
  const h = String(Math.floor(totalMins / 60)).padStart(2, '0');
  const m = String(totalMins % 60).padStart(2, '0');
  return `${h}:${m}`;
};

const resolveRecordShift = (record = {}) => {
  const shiftStart = record.shiftStart || record.shiftWindow?.startTime || record.user?.shift?.startTime || record.user?.shiftWindow?.startTime || '09:00';
  const shiftEnd = record.shiftEnd || record.shiftWindow?.endTime || record.user?.shift?.endTime || record.user?.shiftWindow?.endTime || '19:00';
  const lateGrace = record.lateGraceLimit || record.shiftWindow?.lateGraceLimit || null;
  const startMins = parseTimeToMinutes(shiftStart, 9 * 60);
  const endMins = parseTimeToMinutes(shiftEnd, 19 * 60);
  const graceMins = lateGrace ? parseTimeToMinutes(lateGrace, startMins + 15) : (startMins + 15);
  const shiftDuration = endMins >= startMins ? (endMins - startMins) : (1440 - startMins + endMins);
  const halfDayMins = Math.round(shiftDuration / 2) || 300;

  return {
    shiftStart,
    shiftEnd,
    startMins,
    endMins,
    graceMins,
    halfDayMins,
    lateGraceStr: formatMinutesToTime(graceMins)
  };
};

const MonthlyAttendanceModal = ({ state, onClose }) => {
  useEffect(() => {
    if (!state.open) return;

    const scrollContainers = [
      document.body,
      document.documentElement,
      document.querySelector('main'),
      document.querySelector('.hr-main-content'),
      document.querySelector('.ClientDashboard-sidebar-open')
    ].filter(Boolean);

    const originalStyles = scrollContainers.map(el => ({ el, overflow: el.style.overflow }));
    scrollContainers.forEach(el => { el.style.overflow = 'hidden'; });

    return () => {
      originalStyles.forEach(({ el, overflow }) => { el.style.overflow = overflow; });
    };
  }, [state.open]);

  if (!state.open) return null;
  const { employee, records = [], leaves = [], loading, error, month, year } = state;
  const monthLabel = new Date(year, month, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
  const approvedLeaves = leaves.filter(leave => String(leave.status).toLowerCase() === 'approved');
  const leaveByDate = new Map();
  approvedLeaves.forEach(leave => {
    if (!leave.startDate || !leave.endDate) return;
    const cursor = new Date(leave.startDate);
    const end = new Date(leave.endDate);
    if (isNaN(cursor.getTime()) || isNaN(end.getTime())) return;
    while (cursor <= end) {
      const key = getIndiaDateKey(cursor);
      if (key) leaveByDate.set(key, leave);
      cursor.setDate(cursor.getDate() + 1);
    }
  });
  const sortedRecords = [...records].sort((a, b) => new Date(a.date) - new Date(b.date));
  const normalizedRecords = sortedRecords.map(record => ({
    ...record,
    normalizedStatus: String(record.status || 'NO RECORD').trim().toUpperCase().replace(/_/g, ' '),
    leave: leaveByDate.get(getIndiaDateKey(record.date))
  }));
  const count = (...statuses) => normalizedRecords.filter(item => statuses.includes(item.normalizedStatus)).length;
  const weeklyOff = normalizedRecords.filter(item => item.isWeeklyOff).length;
  const present = count('PRESENT');
  const absent = count('ABSENT', 'NO RECORD');
  const uninformedLeave = count('UNINFORMED LEAVE');
  const holiday = count('HOLIDAY');
  const late = count('LATE');
  const halfDay = count('HALF DAY', 'HALFDAY');
  const leaveDays = normalizedRecords.filter(item => item.leave).length;
  const firstDay = new Date(year, month, 1).getDay();
  const departmentName = employee?.departmentName || (typeof employee?.department === 'object'
    ? (employee?.department?.name || 'Unassigned')
    : (employee?.department || 'Unassigned'));

  return (
    <div className="EmppAttendence-monthly-overlay" onMouseDown={onClose}>
      <section className="EmppAttendence-monthly-modal" onMouseDown={event => event.stopPropagation()} role="dialog" aria-modal="true">
        <header className="EmppAttendence-monthly-header">
          <div className="EmppAttendence-monthly-title-icon"><FiCalendar /></div>
          <div><h2>Monthly Attendance</h2><p>{monthLabel} attendance overview</p></div>
          <button onClick={onClose} aria-label="Close"><FiX /></button>
        </header>

        <div className="EmppAttendence-monthly-body">
          <div className="EmppAttendence-monthly-employee">
            <span>{String(employee?.name || 'E').charAt(0).toUpperCase()}</span>
            <div><strong>{employee?.name || 'Employee'}</strong><small>{employee?.email || ''}</small></div>
            <div className="EmppAttendence-monthly-meta"><small>Department</small><strong>{departmentName}</strong></div>
          </div>

          {loading ? (
            <div className="EmppAttendence-monthly-state"><span className="EmppAttendence-monthly-spinner" />Loading monthly attendance...</div>
          ) : error ? (
            <div className="EmppAttendence-monthly-state error"><FiAlertCircle />{error}</div>
          ) : (
            <>
              <div className="EmppAttendence-monthly-stats">
                <article className="present"><span>Present</span><strong>{present}</strong></article>
                <article className="absent"><span>Absent</span><strong>{absent}</strong></article>
                <article className="late"><span>Late</span><strong>{late}</strong></article>
                <article className="halfday"><span>Half Day</span><strong>{halfDay}</strong></article>
                <article className="absent"><span>Uninformed Leave</span><strong>{uninformedLeave}</strong></article>
                <article className="leave"><span>Holiday</span><strong>{holiday}</strong></article>
                <article><span>Weekly Off</span><strong>{weeklyOff}</strong></article>
                <article className="leave"><span>Approved Leave</span><strong>{leaveDays}</strong></article>
              </div>
              <div className="EmppAttendence-monthly-calendar-card">
                <div className="EmppAttendence-monthly-calendar-heading"><strong>{monthLabel}</strong><span>Current month</span></div>
                <div className="EmppAttendence-monthly-weekdays">{['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(day => <span key={day}>{day}</span>)}</div>
                <div className="EmppAttendence-monthly-calendar">
                  {Array.from({ length: firstDay }, (_, index) => <div className="empty" key={`empty-${index}`} />)}
                  {normalizedRecords.map(record => {
                    const day = new Date(record.date).toLocaleDateString('en-IN', { day: 'numeric', timeZone: 'Asia/Kolkata' });
                    const statusClass = record.leave ? 'leave' : record.normalizedStatus.toLowerCase().replace(/\s+/g, '-');
                    const label = record.leave ? (record.leave.type || record.leave.leaveType || 'Leave') : record.normalizedStatus;
                    return <div className={`EmppAttendence-monthly-day ${statusClass}`} key={record._id || record.date}><b>{day}</b><span>{label}</span></div>;
                  })}
                </div>
                <div className="EmppAttendence-monthly-legend"><span className="present">Present</span><span className="absent">Absent / No record</span><span className="late">Late</span><span className="half-day">Half Day</span><span className="leave">Approved Leave</span></div>
              </div>
              {normalizedRecords.filter(record => record.inTime || record.outTime).map(record => (
                <details key={record._id || record.date} style={{ marginTop: 12 }}>
                  <summary>{getIndiaDateKey(record.date)} · {record.normalizedStatus}</summary>
                  <AttendancePunchDetails record={record} />
                </details>
              ))}
            </>
          )}
        </div>
      </section>
    </div>
  );
};

const getShiftLabel = (record = {}) => {
  const shiftName = record.shiftName || record.user?.shiftName || 'Assigned Shift';
  const shiftStart = record.shiftStart || record.shiftWindow?.startTime;
  const shiftEnd = record.shiftEnd || record.shiftWindow?.endTime;
  return shiftStart && shiftEnd ? `${shiftName} (${shiftStart} - ${shiftEnd})` : shiftName;
};

const getClockOutModeLabel = (record = {}) => {
  if (!record?.outTime) return '';
  const mode = String(record.clockOutMode || '').trim().toUpperCase();
  if (mode === 'AUTO') return 'Auto Clock Out';
  if (mode === 'MANUAL') return 'Manual Clock Out';
  return 'Manual Clock Out';
};

const DateRangeFilter = ({ startDate, endDate, onStartDateChange, onEndDateChange, onApply }) => {
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const presets = [
    { label: "Today", days: 0 },
    { label: "This Week", days: 7 },
    { label: "Last 7 Days", days: 7 },
    { label: "Last 15 Days", days: 15 },
    { label: "This Month", days: 30 },
    { label: "Last Month", days: 30, offset: 30 },
    { label: "Last 30 Days", days: 30 },
    { label: "Last 60 Days", days: 60 },
    { label: "Last 90 Days", days: 90 },
    { label: "This Quarter", days: 90 },
    { label: "This Year", days: 365 },
  ];

  const applyPreset = (preset) => {
    const end = new Date();
    let start = new Date();
    
    if (preset.offset) {
      start.setDate(start.getDate() - preset.days - preset.offset);
      end.setDate(end.getDate() - preset.offset);
    } else {
      start.setDate(start.getDate() - preset.days);
    }
    
    onStartDateChange(getIndiaDateKey(start));
    onEndDateChange(getIndiaDateKey(end));
    setIsOpen(false);
  };

  return (
    <div className="EmppAttendence-date-range-filter" ref={dropdownRef}>
      <div className="EmppAttendence-date-range-inputs">
        <div className="EmppAttendence-date-input-group">
          <label className="EmppAttendence-filter-label">From Date</label>
          <input
            type="date"
            className="EmppAttendence-filter-input"
            value={startDate}
            onChange={(e) => onStartDateChange(e.target.value)}
          />
        </div>
        <div className="EmppAttendence-date-input-group">
          <label className="EmppAttendence-filter-label">To Date</label>
          <input
            type="date"
            className="EmppAttendence-filter-input"
            value={endDate}
            onChange={(e) => onEndDateChange(e.target.value)}
          />
        </div>
        <button 
          className="EmppAttendence-btn EmppAttendence-btn-contained EmppAttendence-btn-sm"
          onClick={onApply}
        >
          <FiRangeCalendar size={16} />
          <span>Apply</span>
        </button>
        <button 
          className="EmppAttendence-btn EmppAttendence-btn-outlined EmppAttendence-btn-sm EmppAttendence-quick-select-btn"
          onClick={() => setIsOpen(!isOpen)}
        >
          Quick Select ▼
        </button>
      </div>
      
      {isOpen && (
        <div className="EmppAttendence-presets-dropdown">
          {presets.map((preset, index) => (
            <button
              key={index}
              className="EmppAttendence-preset-option"
              onClick={() => applyPreset(preset)}
            >
              {preset.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};


const EmployeeTypeFilter = ({ selected, onChange }) => {
  const options = [
    { value: 'all', label: 'All Types' },
    { value: 'full-time', label: 'Full Time' },
    { value: 'part-time', label: 'Part Time' },
    { value: 'contract', label: 'Contract' },
    { value: 'intern', label: 'Intern' },
  ];

  return (
    <select
      className="EmppAttendence-filter-input"
      value={selected}
      onChange={(e) => onChange(e.target.value)}
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
};


const DepartmentFilter = ({ selected, onChange, departments }) => {
  const options = [
    { value: 'all', label: 'All Departments' },
    ...(departments || []).map(dept => ({
      value: dept.name || dept,
      label: dept.name || dept
    }))
  ];

  return (
    <select
      className="EmppAttendence-filter-input"
      value={selected}
      onChange={(e) => onChange(e.target.value)}
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
};

const BranchFilter = ({ selected, onChange, branches = [] }) => {
  const getBranchDisplayName = (branch) => {
    const raw = branch?.name || branch?.branchName || branch?.branchCode || '';
    if (typeof raw === 'string' && /^[0-9a-fA-F]{24}$/.test(raw.trim())) {
      return branch?.branchCode || 'Head Office';
    }
    return raw || 'Branch';
  };

  return (
    <select className="EmppAttendence-filter-input" value={selected} onChange={(e) => onChange(e.target.value)}>
      <option value="all">All Branches</option>
      {branches.map(branch => {
        const branchId = branch._id || branch.id;
        return (
          <option key={branchId} value={branchId}>
            {getBranchDisplayName(branch)}
          </option>
        );
      })}
    </select>
  );
};


const StatusFilter = ({ selected, onChange }) => {
  const options = [
    { value: 'all', label: 'All Status' },
    { value: 'present', label: 'Present (All)' },
    { value: 'ontime', label: 'On Time' },
    { value: 'late', label: 'Late' },
    { value: 'halfday', label: 'Half Day' },
    { value: 'shortleave', label: 'Short Leave' },
    { value: 'absent', label: 'Absent' },
    { value: 'leave', label: 'On Leave' },
    { value: 'weekend', label: 'Weekly Off' },
    { value: 'uninformedleave', label: 'Uninformed Leave' },
    { value: 'holiday', label: 'Holiday' },
  ];

  return (
    <select
      className="EmppAttendence-filter-input"
      value={selected}
      onChange={(e) => onChange(e.target.value)}
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
};


const AddAttendanceModal = ({ onClose, onSave, users, selectedDate, currentUserDepartment, canEdit }) => {
  const [formData, setFormData] = useState({
    user: '',
    date: selectedDate,
    inTime: '',
    outTime: '',
    status: 'present',
    lateBy: '00:00:00',
    earlyLeave: '00:00:00',
    overTime: '00:00:00',
    notes: ''
  });
  const [loading, setLoading] = useState(false);
  const [searchUser, setSearchUser] = useState('');

  
  const filteredUsers = useMemo(() => {
    let availableUsers = users;
    
    
    
    return availableUsers.filter(user => 
      user.name?.toLowerCase().includes(searchUser.toLowerCase()) ||
      user.email?.toLowerCase().includes(searchUser.toLowerCase())
    );
  }, [users, searchUser]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    
    try {
      const recordDate = formData.date || selectedDate;
      let inIso = null;
      let outIso = null;

      if (formData.inTime) {
        const inDateTime = new Date(`${recordDate}T${formData.inTime}`);
        if (!isNaN(inDateTime.getTime())) {
          inIso = inDateTime.toISOString();
        }
      }
      if (formData.outTime) {
        const outDateTime = new Date(`${recordDate}T${formData.outTime}`);
        if (!isNaN(outDateTime.getTime())) {
          outIso = outDateTime.toISOString();
        }
      }
      
      const payload = {
        user: formData.user,
        date: recordDate,
        inTime: inIso,
        outTime: outIso,
        status: formData.status ? formData.status.toUpperCase() : 'PRESENT',
        notes: formData.notes
      };

      await onSave(payload);
      onClose();
    } catch (error) {
      console.error("Error adding attendance:", error);
    } finally {
      setLoading(false);
    }
  };

  const handleTimeChange = (field, value) => {
    setFormData(current => ({ ...current, [field]: value }));
  };

  return (
    <div className="EmppAttendence-modal-overlay" onClick={onClose}>
      <div className="EmppAttendence-modal-content" onClick={(e) => e.stopPropagation()}>
        <div className="EmppAttendence-modal-header">
          <h3>Add New Attendance</h3>
          <button type="button" className="EmppAttendence-modal-close" onClick={onClose} title="Close">
            <FiX size={20} />
          </button>
        </div>

        <form className="EmppAttendence-modal-form" onSubmit={handleSubmit}>
          <div className="EmppAttendence-modal-body">
            <div className="EmppAttendence-form-group EmppAttendence-full-width">
              <label>Select Employee *</label>
              <select
                className="EmppAttendence-form-input"
                value={formData.user}
                onChange={(e) => setFormData({ ...formData, user: e.target.value })}
                required
              >
                <option value="">Select an employee...</option>
                {filteredUsers.map(user => (
                  <option key={user.id || user._id} value={user.id || user._id}>
                    {user.name} - {user.email} ({user.department || 'N/A'}) - {user.employeeType || 'N/A'}
                  </option>
                ))}
              </select>
              
              {formData.user && (
                <div className="EmppAttendence-selected-user-info">
                  {(() => {
                    const selectedUser = users.find(u => (u.id || u._id) === formData.user);
                    if (!selectedUser) return null;
                    return (
                      <div className="EmppAttendence-user-display">
                        <div className="EmppAttendence-user-avatar-small">
                          {selectedUser.name?.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2) || 'U'}
                        </div>
                        <div className="EmppAttendence-user-details">
                          <strong>{selectedUser.name || 'Unknown'}</strong>
                          <small>{selectedUser.email || 'N/A'} • {selectedUser.department || 'N/A'} • {selectedUser.employeeType || 'N/A'}</small>
                        </div>
                      </div>
                    );
                  })()}
                </div>
              )}
            </div>

            <div className="EmppAttendence-form-grid">
              <div className="EmppAttendence-form-group">
                <label>Date *</label>
                <input
                  type="date"
                  className="EmppAttendence-form-input"
                  value={formData.date || selectedDate}
                  onChange={(e) => setFormData({ ...formData, date: e.target.value })}
                  required
                />
              </div>

              <div className="EmppAttendence-form-group">
                <label>Check In Time</label>
                <input
                  type="time"
                  className="EmppAttendence-form-input"
                  value={formData.inTime}
                  onChange={(e) => handleTimeChange('inTime', e.target.value)}
                />
              </div>

              <div className="EmppAttendence-form-group">
                <label>Check Out Time</label>
                <input
                  type="time"
                  className="EmppAttendence-form-input"
                  value={formData.outTime}
                  onChange={(e) => setFormData({ ...formData, outTime: e.target.value })}
                />
              </div>

              <div className="EmppAttendence-form-group">
                <label>Status</label>
                <select
                  className="EmppAttendence-form-input"
                  value={formData.status}
                  onChange={(e) => setFormData({ ...formData, status: e.target.value })}
                >
                  <option value="present">Present</option>
                  <option value="late">Late</option>
                  <option value="halfday">Half Day</option>
                  <option value="absent">Absent</option>
                  <option value="uninformedleave">Uninformed Leave</option>
                  <option value="holiday">Holiday</option>
                </select>
              </div>

              <div className="EmppAttendence-form-group">
                <label>Late By</label>
                <input
                  type="text"
                  className="EmppAttendence-form-input"
                  value={formData.lateBy}
                  readOnly
                  placeholder="00:00:00"
                />
              </div>

              <div className="EmppAttendence-form-group">
                <label>Early Leave</label>
                <input
                  type="text"
                  className="EmppAttendence-form-input"
                  value={formData.earlyLeave}
                  readOnly
                  placeholder="00:00:00"
                />
              </div>

              <div className="EmppAttendence-form-group">
                <label>Overtime</label>
                <input
                  type="text"
                  className="EmppAttendence-form-input"
                  value={formData.overTime}
                  readOnly
                  placeholder="00:00:00"
                />
              </div>

              <div className="EmppAttendence-form-group EmppAttendence-full-width">
                <label>Notes</label>
                <textarea
                  className="EmppAttendence-form-input"
                  value={formData.notes}
                  onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                  placeholder="Add any additional notes..."
                  rows="3"
                />
              </div>
            </div>

            <div className="EmppAttendence-calculated-info">
              <div className="EmppAttendence-info-item">
                <span>Status:</span>
                <span>Calculated automatically from the employee&apos;s assigned shift</span>
              </div>
              <div className="EmppAttendence-info-item">
                <span>Hours Worked:</span>
                <span>
                  {(() => {
                    if (!formData.inTime || !formData.outTime) return "00:00:00";
                    const [inHour, inMinute] = formData.inTime.split(':').map(Number);
                    const [outHour, outMinute] = formData.outTime.split(':').map(Number);
                    const totalMinutes = (outHour * 60 + outMinute) - (inHour * 60 + inMinute);
                    const hours = Math.floor(totalMinutes / 60);
                    const minutes = totalMinutes % 60;
                    return `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:00`;
                  })()}
                </span>
              </div>
            </div>
          </div>

          <div className="EmppAttendence-modal-footer">
            <div className="EmppAttendence-footer-left"></div>
            <div className="EmppAttendence-footer-right">
              <button 
                className="EmppAttendence-btn EmppAttendence-btn-outlined" 
                type="button" 
                onClick={onClose}
              >
                Cancel
              </button>
              <button 
                className="EmppAttendence-btn EmppAttendence-btn-contained" 
                type="submit"
                disabled={loading || !formData.user}
              >
                {loading ? 'Saving...' : 'Save Attendance'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};


const getDepartmentName = (deptId, departmentsMap, departmentsList) => {
  if (!deptId) return 'Unassigned';
  if (typeof deptId === 'object') return deptId.name || deptId.departmentName || 'Unassigned';
  
  if (departmentsMap && departmentsMap[deptId]) {
    return departmentsMap[deptId];
  }
  
  if (departmentsList && Array.isArray(departmentsList)) {
    const dept = departmentsList.find(d => d._id === deptId || d.id === deptId);
    if (dept) return dept.name;
  }
  
  return deptId;
};


const EditAttendanceModal = ({ record, onClose, onSave, onDelete, users, canEdit, canDelete }) => {
  const [editedRecord, setEditedRecord] = useState({
    user: '',
    date: '',
    inTime: '',
    outTime: '',
    status: 'absent',
    lateBy: '00:00:00',
    earlyLeave: '00:00:00',
    overTime: '00:00:00',
    notes: ''
  });
  const [loading, setLoading] = useState(false);
  const [showConfirmDelete, setShowConfirmDelete] = useState(false);
  const [statusTouched, setStatusTouched] = useState(false);
  const [dateTouched, setDateTouched] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const canEditRecord = Boolean(canEdit);
  const canDeleteRecord = Boolean(canDelete);

  const shiftInfo = useMemo(() => resolveRecordShift(record), [record]);

  useEffect(() => {
    if (record) {
      setEditedRecord({
        user: record.user?.id || record.user?._id || record.user || '',
        date: record.date ? getIndiaDateKey(record.date) : '',
        inTime: formatTimeForInput(record.inTime),
        outTime: formatTimeForInput(record.outTime),
        status: normalizeAttendanceStatus(record.status),
        lateBy: record.lateBy || '00:00:00',
        earlyLeave: record.earlyLeave || '00:00:00',
        overTime: record.overTime || '00:00:00',
        notes: record.notes || ''
      });
      setStatusTouched(false);
      setDateTouched(false);
      setErrorMessage('');
    }
  }, [record]);

  const isAbsentType = useMemo(() => {
    return ['absent', 'uninformedleave', 'holiday', 'weekend'].includes(normalizeAttendanceStatus(editedRecord.status));
  }, [editedRecord.status]);

  const handleStatusChange = (newStatus) => {
    setStatusTouched(true);
    setErrorMessage('');
    const norm = normalizeAttendanceStatus(newStatus);
    setEditedRecord(current => {
      let nextIn = current.inTime;
      let nextOut = current.outTime;

      if (['absent', 'uninformedleave', 'holiday', 'weekend'].includes(norm)) {
        nextIn = '';
        nextOut = '';
      } else if (norm === 'present') {
        if (!nextIn) nextIn = shiftInfo.shiftStart;
        if (!nextOut) nextOut = shiftInfo.shiftEnd;
      } else if (norm === 'late') {
        const inMins = parseTimeToMinutes(nextIn, 0);
        if (!nextIn || inMins <= shiftInfo.graceMins) {
          nextIn = formatMinutesToTime(shiftInfo.graceMins + 1);
        }
        if (!nextOut) nextOut = shiftInfo.shiftEnd;
      } else if (norm === 'halfday') {
        if (!nextIn) nextIn = shiftInfo.shiftStart;
        if (!nextOut) {
          const inMins = parseTimeToMinutes(nextIn, shiftInfo.startMins);
          nextOut = formatMinutesToTime(inMins + shiftInfo.halfDayMins);
        }
      }

      return {
        ...current,
        status: norm,
        inTime: nextIn,
        outTime: nextOut
      };
    });
  };

  const handleTimeChange = (field, value) => {
    setErrorMessage('');
    setEditedRecord(current => ({ ...current, [field]: value }));
  };

  // Live recalculations for metrics:
  const liveMetrics = useMemo(() => {
    if (isAbsentType) {
      return {
        lateBy: '00:00:00',
        earlyLeave: '00:00:00',
        overTime: '00:00:00',
        hoursWorked: '00:00:00'
      };
    }

    let lateBy = '00:00:00';
    let earlyLeave = '00:00:00';
    let overTime = '00:00:00';
    let hoursWorked = null;

    if (editedRecord.inTime) {
      const inMins = parseTimeToMinutes(editedRecord.inTime);
      if (inMins > shiftInfo.graceMins) {
        lateBy = formatMinutesToDuration(inMins - shiftInfo.startMins);
      }
    }

    if (editedRecord.inTime && editedRecord.outTime) {
      const inMins = parseTimeToMinutes(editedRecord.inTime);
      const outMins = parseTimeToMinutes(editedRecord.outTime);
      const totalMinutes = outMins >= inMins ? (outMins - inMins) : (1440 - inMins + outMins);
      hoursWorked = formatMinutesToDuration(totalMinutes);

      if (outMins < shiftInfo.endMins) {
        earlyLeave = formatMinutesToDuration(shiftInfo.endMins - outMins);
      }
      if (outMins > shiftInfo.endMins) {
        overTime = formatMinutesToDuration(outMins - shiftInfo.endMins);
      }
    }

    return { lateBy, earlyLeave, overTime, hoursWorked };
  }, [editedRecord.inTime, editedRecord.outTime, isAbsentType, shiftInfo]);

  // Warning check: if check-in is late while status is 'present'
  const lateCheck = useMemo(() => {
    if (isAbsentType || !editedRecord.inTime) return { isLate: false, diffLabel: '' };
    const inMins = parseTimeToMinutes(editedRecord.inTime);
    if (inMins > shiftInfo.graceMins) {
      const diff = inMins - shiftInfo.startMins;
      const h = Math.floor(diff / 60);
      const m = diff % 60;
      return {
        isLate: true,
        diffLabel: `${h > 0 ? `${h}h ` : ''}${m}m`
      };
    }
    return { isLate: false, diffLabel: '' };
  }, [editedRecord.inTime, isAbsentType, shiftInfo]);

  const handleSave = async () => {
    setLoading(true);
    setErrorMessage('');
    try {
      const targetDate = editedRecord.date || (record.date ? getIndiaDateKey(record.date) : '');
      let inIso = null;
      let outIso = null;

      if (!isAbsentType && editedRecord.inTime) {
        const inDateTime = new Date(`${targetDate}T${editedRecord.inTime}:00`);
        if (!isNaN(inDateTime.getTime())) {
          inIso = inDateTime.toISOString();
        }
      }

      if (!isAbsentType && editedRecord.outTime) {
        const outDateTime = new Date(`${targetDate}T${editedRecord.outTime}:00`);
        if (!isNaN(outDateTime.getTime())) {
          outIso = outDateTime.toISOString();
        }
      }
      
      const payload = {
        inTime: isAbsentType ? null : inIso,
        outTime: isAbsentType ? null : outIso,
        notes: editedRecord.notes
      };

      if (statusTouched) {
        payload.status = normalizeAttendanceStatusForSave(editedRecord.status);
      }

      if (dateTouched && editedRecord.date) {
        payload.date = targetDate;
      }

      await onSave(record._id, payload);
      onClose();
    } catch (error) {
      console.error("Error saving attendance:", error);
      const msg = error.response?.data?.message || error.message || "Failed to save attendance record";
      setErrorMessage(msg);
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async () => {
    setLoading(true);
    try {
      await onDelete(record._id);
      onClose();
    } catch (error) {
      console.error("Error deleting attendance:", error);
      const msg = error.response?.data?.message || error.message || "Failed to delete attendance record";
      setErrorMessage(msg);
    } finally {
      setLoading(false);
    }
  };

  const getEmployeeName = () => {
    if (!record.user) return "Unknown Employee";
    return record.user.name || record.user.email || "Unknown Employee";
  };

  if (!record) return null;

  const empName = getEmployeeName();
  const empInitials = empName.split(' ').filter(Boolean).map(n => n[0]).join('').toUpperCase().slice(0, 2) || "EM";
  const departmentName = record.user?.departmentName || (typeof record.user?.department === 'object' ? record.user?.department?.name : record.user?.department) || "General";
  const empType = record.user?.employeeType?.toUpperCase() || "FULL-TIME";
  const attendanceDateFormatted = record.date ? new Date(record.date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) : "N/A";

  return (
    <div className="EmppAttendence-modal-overlay" onClick={onClose}>
      <div className="EmppAttendence-modal-content EmppAttendence-edit-modal-wrapper" onClick={(e) => e.stopPropagation()}>
        {/* Modern Modal Header */}
        <div className="EmppAttendence-modal-header EmppAttendence-edit-modal-header">
          <div className="EmppAttendence-edit-modal-title-wrap">
            <div className="EmppAttendence-edit-modal-icon-badge">
              <FiClock size={20} />
            </div>
            <div>
              <h3>Edit Attendance Record</h3>
              <p className="EmppAttendence-edit-modal-subtitle">
                Review and update shift timings, status and punch records
              </p>
            </div>
          </div>
          <button className="EmppAttendence-modal-close" onClick={onClose} title="Close modal">
            <FiX size={18} />
          </button>
        </div>

        <div className="EmppAttendence-modal-body EmppAttendence-edit-modal-body">
          {/* Employee Summary Card */}
          <div className="EmppAttendence-edit-emp-card">
            <div className="EmppAttendence-edit-emp-avatar">
              {empInitials}
            </div>
            <div className="EmppAttendence-edit-emp-details">
              <div className="EmppAttendence-edit-emp-title-row">
                <h4>{empName}</h4>
                <span className={`EmppAttendence-edit-status-badge status-${editedRecord.status}`}>
                  {editedRecord.status.toUpperCase()}
                </span>
              </div>
              <p className="EmppAttendence-edit-emp-email">{record.user?.email || "No email registered"}</p>
              <div className="EmppAttendence-edit-emp-tags">
                <span className="EmppAttendence-edit-tag dept-tag">
                  {departmentName}
                </span>
                <span className="EmppAttendence-edit-tag type-tag">
                  {empType}
                </span>
                <span className="EmppAttendence-edit-tag date-tag">
                  <FiCalendar size={12} /> {attendanceDateFormatted}
                </span>
              </div>
            </div>
          </div>

          {/* Form Grid */}
          <div className="EmppAttendence-edit-form-section">
            <div className="EmppAttendence-edit-form-grid">
              {/* Date */}
              <div className="EmppAttendence-form-group">
                <label className="EmppAttendence-field-label">
                  <FiCalendar size={14} /> Attendance Date
                </label>
                <input
                  type="date"
                  className="EmppAttendence-form-input EmppAttendence-edit-input"
                  value={editedRecord.date}
                  onChange={(e) => {
                    setDateTouched(true);
                    setEditedRecord(prev => ({ ...prev, date: e.target.value }));
                  }}
                  disabled={!canEditRecord}
                />
              </div>

              {/* Status */}
              <div className="EmppAttendence-form-group">
                <label className="EmppAttendence-field-label">
                  <FiCheckCircle size={14} /> Attendance Status
                </label>
                <select
                  className="EmppAttendence-form-input EmppAttendence-edit-select"
                  value={editedRecord.status}
                  onChange={(e) => handleStatusChange(e.target.value)}
                  disabled={!canEditRecord}
                >
                  <option value="present">🟢 Present</option>
                  <option value="late">🟡 Late</option>
                  <option value="halfday">🔵 Half Day</option>
                  <option value="absent">🔴 Absent</option>
                  <option value="uninformedleave">🟠 Uninformed Leave</option>
                  <option value="holiday">🟣 Holiday</option>
                </select>
                {lateCheck.isLate && normalizeAttendanceStatus(editedRecord.status) === 'present' && (
                  <div className="EmppAttendence-edit-warning-banner" style={{ marginTop: '8px', padding: '8px 12px', background: '#fef3c7', border: '1px solid #fde68a', borderRadius: '6px', color: '#92400e', fontSize: '13px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <FiAlertTriangle size={15} color="#d97706" />
                      <span>Check-in is <strong>{lateCheck.diffLabel}</strong> late — did you mean Late?</span>
                    </div>
                    <button
                      type="button"
                      className="EmppAttendence-btn EmppAttendence-btn-sm"
                      style={{ padding: '2px 8px', fontSize: '12px', backgroundColor: '#d97706', color: '#fff', border: 'none', borderRadius: '4px', cursor: 'pointer', whiteSpace: 'nowrap' }}
                      onClick={() => handleStatusChange('late')}
                    >
                      Set to Late
                    </button>
                  </div>
                )}
              </div>

              {/* Check In Time */}
              <div className="EmppAttendence-form-group">
                <label className="EmppAttendence-field-label">
                  <FiClock size={14} /> Check In Time
                </label>
                <input
                  type="time"
                  className="EmppAttendence-form-input EmppAttendence-edit-input"
                  value={editedRecord.inTime}
                  onChange={(e) => handleTimeChange('inTime', e.target.value)}
                  disabled={!canEditRecord || isAbsentType}
                  placeholder={isAbsentType ? "Cleared for absent status" : ""}
                />
                <AttendancePunch record={record} direction="in" />
              </div>

              {/* Check Out Time */}
              <div className="EmppAttendence-form-group">
                <label className="EmppAttendence-field-label">
                  <FiClock size={14} /> Check Out Time
                </label>
                <input
                  type="time"
                  className="EmppAttendence-form-input EmppAttendence-edit-input"
                  value={editedRecord.outTime}
                  onChange={(e) => handleTimeChange('outTime', e.target.value)}
                  disabled={!canEditRecord || isAbsentType}
                  placeholder={isAbsentType ? "Cleared for absent status" : ""}
                />
                <AttendancePunch record={record} direction="out" />
                <AttendanceBreaks record={record} />
              </div>
            </div>

            {/* Time Metrics Cards (Late By, Early Leave, Overtime, Hours Worked) */}
            <div className="EmppAttendence-edit-metrics-wrap">
              <div className="EmppAttendence-edit-metric-card">
                <span className="metric-title">Late By</span>
                <span className={`metric-value ${liveMetrics.lateBy && liveMetrics.lateBy !== '00:00:00' ? 'has-val warn' : ''}`}>
                  {liveMetrics.lateBy || '00:00:00'}
                </span>
              </div>
              <div className="EmppAttendence-edit-metric-card">
                <span className="metric-title">Early Leave</span>
                <span className={`metric-value ${liveMetrics.earlyLeave && liveMetrics.earlyLeave !== '00:00:00' ? 'has-val danger' : ''}`}>
                  {liveMetrics.earlyLeave || '00:00:00'}
                </span>
              </div>
              <div className="EmppAttendence-edit-metric-card">
                <span className="metric-title">Overtime</span>
                <span className={`metric-value ${liveMetrics.overTime && liveMetrics.overTime !== '00:00:00' ? 'has-val success' : ''}`}>
                  {liveMetrics.overTime || '00:00:00'}
                </span>
              </div>
              <div className="EmppAttendence-edit-metric-card highlight">
                <span className="metric-title">Working Hours</span>
                <span className="metric-value">
                  {liveMetrics.hoursWorked || '--:--'}
                </span>
              </div>
            </div>

            {/* Notes */}
            <div className="EmppAttendence-form-group EmppAttendence-full-width" style={{ marginTop: '16px' }}>
              <label className="EmppAttendence-field-label">
                <FiFileText size={14} /> Notes / Remarks
              </label>
              <textarea
                className="EmppAttendence-form-input EmppAttendence-edit-textarea"
                value={editedRecord.notes}
                onChange={(e) => setEditedRecord(prev => ({ ...prev, notes: e.target.value }))}
                placeholder="Add any administrative notes or shift exceptions..."
                rows="3"
              />
            </div>
          </div>

          {/* Shift Note Banner */}
          <div className="EmppAttendence-edit-info-banner">
            <FiAlertCircle size={16} />
            <span>Shift status and timing violations are automatically recalculated upon saving.</span>
          </div>

          {/* Error Banner */}
          {errorMessage && (
            <div className="EmppAttendence-edit-error-banner" style={{ margin: '14px 0', padding: '10px 14px', background: '#fee2e2', border: '1px solid #fca5a5', borderRadius: '6px', color: '#991b1b', fontSize: '13px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <FiAlertTriangle size={18} color="#ef4444" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* Delete Confirmation Box */}
          {showConfirmDelete && (
            <div className="EmppAttendence-confirm-delete EmppAttendence-edit-confirm-delete">
              <FiAlertTriangle size={28} color="#ef4444" />
              <h4>Delete Attendance Record?</h4>
              <p>Are you sure you want to delete this record for <strong>{empName}</strong>? This action cannot be undone.</p>
              <div className="EmppAttendence-confirm-buttons">
                <button 
                  type="button"
                  className="EmppAttendence-btn EmppAttendence-btn-outlined" 
                  onClick={() => setShowConfirmDelete(false)}
                >
                  Cancel
                </button>
                <button 
                  type="button"
                  className="EmppAttendence-btn EmppAttendence-btn-danger" 
                  onClick={handleDelete}
                  disabled={loading}
                >
                  {loading ? 'Deleting...' : 'Yes, Permanently Delete'}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="EmppAttendence-modal-footer EmppAttendence-edit-modal-footer">
          <div className="EmppAttendence-footer-left">
            <button 
              type="button"
              className="EmppAttendence-btn-danger-subtle" 
              onClick={() => setShowConfirmDelete(true)}
              disabled={showConfirmDelete || loading || !canDeleteRecord}
              title="Delete attendance record"
            >
              <FiTrash2 size={16} /> Delete Record
            </button>
          </div>
          <div className="EmppAttendence-footer-right">
            <button type="button" className="EmppAttendence-btn EmppAttendence-btn-outlined" onClick={onClose}>
              Cancel
            </button>
            <button 
              type="button"
              className="EmppAttendence-btn EmppAttendence-btn-contained" 
              onClick={handleSave}
              disabled={loading || showConfirmDelete}
            >
              <FiSave size={16} />
              {loading ? 'Saving Changes...' : 'Save Changes'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};


const QuickEditModal = ({ records, onClose, onSave }) => {
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState('present');

  const handleSave = async () => {
    setLoading(true);
    try {
      const promises = records.map(record =>
        axios.put(`/attendance/${record._id}`, { status: status.toUpperCase() })
      );
      
      await Promise.all(promises);
      onSave();
      onClose();
    } catch (error) {
      console.error("Error in quick edit:", error);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="EmppAttendence-modal-overlay" onClick={onClose}>
      <div className="EmppAttendence-modal-content EmppAttendence-quick-edit-modal" onClick={(e) => e.stopPropagation()}>
        <div className="EmppAttendence-modal-header">
          <h3>Quick Edit {records.length} Records</h3>
          <button className="EmppAttendence-modal-close" onClick={onClose}>
            <FiX size={20} />
          </button>
        </div>

        <div className="EmppAttendence-modal-body">
          <div className="EmppAttendence-selected-count">
            <FiUsers size={20} />
            <span>{records.length} employee(s) selected</span>
          </div>

          <div className="EmppAttendence-status-selector">
            <h4>Set Status To:</h4>
            <div className="EmppAttendence-status-options">
              <button 
                className={`EmppAttendence-status-option ${status === 'present' ? 'EmppAttendence-selected' : ''}`}
                onClick={() => setStatus('present')}
              >
                <FiCheckCircle /> Present
              </button>
              <button 
                className={`EmppAttendence-status-option ${status === 'late' ? 'EmppAttendence-selected' : ''}`}
                onClick={() => setStatus('late')}
              >
                <FiClock /> Late
              </button>
              <button 
                className={`EmppAttendence-status-option ${status === 'halfday' ? 'EmppAttendence-selected' : ''}`}
                onClick={() => setStatus('halfday')}
              >
                <FiAlertCircle /> Half Day
              </button>
              <button 
                className={`EmppAttendence-status-option ${status === 'absent' ? 'EmppAttendence-selected' : ''}`}
                onClick={() => setStatus('absent')}
              >
                <FiUserX /> Absent
              </button>
              <button 
                className={`EmppAttendence-status-option ${status === 'uninformedleave' ? 'EmppAttendence-selected' : ''}`}
                onClick={() => setStatus('uninformedleave')}
              >
                <FiAlertTriangle /> Uninformed Leave
              </button>
              <button 
                className={`EmppAttendence-status-option ${status === 'holiday' ? 'EmppAttendence-selected' : ''}`}
                onClick={() => setStatus('holiday')}
              >
                <FiCalendar /> Holiday
              </button>
            </div>
          </div>

          <div className="EmppAttendence-selected-employees">
            <h4>Affected Employees:</h4>
            <div className="EmppAttendence-employee-list">
              {records.slice(0, 5).map(record => (
                <div key={record._id} className="EmppAttendence-employee-item">
                  <div className="EmppAttendence-employee-avatar small">
                    {getInitials(record.user?.name)}
                  </div>
                  <span>{record.user?.name || 'Unknown'} - {record.user?.departmentName || (typeof record.user?.department === 'object' ? record.user?.department?.name : record.user?.department) || 'N/A'}</span>
                </div>
              ))}
              {records.length > 5 && (
                <div className="EmppAttendence-more-count">
                  +{records.length - 5} more employees
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="EmppAttendence-modal-footer">
          <button className="EmppAttendence-btn EmppAttendence-btn-outlined" onClick={onClose}>
            Cancel
          </button>
          <button 
            className="EmppAttendence-btn EmppAttendence-btn-contained" 
            onClick={handleSave}
            disabled={loading}
          >
            {loading ? 'Updating...' : `Update to ${status.toUpperCase()}`}
          </button>
        </div>
      </div>
    </div>
  );
};


const getInitials = (name) => {
  if (!name) return 'U';
  return name
    .split(" ")
    .map((n) => n[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);
};

const formatDate = (dateStr) => {
  if (!dateStr) return 'N/A';
  return new Date(dateStr).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
};

const getStatusClass = (status) => {
  const normalizedStatus = normalizeAttendanceStatus(status);
  if (normalizedStatus === "present") return "EmppAttendence-status-present";
  if (normalizedStatus === "absent") return "EmppAttendence-status-absent";
  if (normalizedStatus === "uninformedleave") return "EmppAttendence-status-absent";
  if (normalizedStatus === "holiday") return "EmppAttendence-status-halfday";
  if (normalizedStatus === "weekend") return "EmppAttendence-status-halfday";
  if (normalizedStatus === "leave") return "EmppAttendence-status-halfday";
  if (normalizedStatus === "halfday") return "EmppAttendence-status-halfday";
  if (normalizedStatus === "late") return "EmppAttendence-status-late";
  return "";
};

const getEmployeeTypeClass = (type) => {
  if (!type) return "";
  const typeLower = type.toLowerCase();
  if (typeLower.includes("full")) return "EmppAttendence-type-full-time";
  if (typeLower.includes("part")) return "EmppAttendence-type-part-time";
  if (typeLower.includes("contract")) return "EmppAttendence-type-contract";
  if (typeLower.includes("intern")) return "EmppAttendence-type-intern";
  return "";
};

const getRowClass = (status) => {
  const normalizedStatus = normalizeAttendanceStatus(status);
  if (normalizedStatus === "present") return "EmppAttendence-row-present";
  if (normalizedStatus === "absent") return "EmppAttendence-row-absent";
  if (normalizedStatus === "uninformedleave") return "EmppAttendence-row-absent";
  if (normalizedStatus === "holiday") return "EmppAttendence-row-halfday";
  if (normalizedStatus === "weekend") return "";
  if (normalizedStatus === "leave") return "";
  if (normalizedStatus === "halfday") return "EmppAttendence-row-halfday";
  if (normalizedStatus === "late") return "EmppAttendence-row-late";
  return "";
};

const normalizeAttendanceStatus = (status) => {
  const normalized = String(status || "absent")
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, "");

  if (normalized === "halfday") return "halfday";
  if (normalized === "present" || normalized === "shortleave") return "present";
  if (normalized === "late") return "late";
  if (normalized === "absent") return "absent";
  if (normalized === "uninformedleave") return "uninformedleave";
  if (normalized === "holiday") return "holiday";
  if (normalized === "weekend" || normalized === "weeklyoff" || normalized === "weekoff") return "weekend";
  if (normalized === "leave" || normalized === "onleave") return "leave";
  return normalized || "absent";
};

const getStatusFilterLabel = (statusFilter) => {
  const labels = {
    all: "All Status",
    present: "PRESENT",
    late: "LATE",
    halfday: "HALF DAY",
    absent: "ABSENT",
    uninformedleave: "UNINFORMED LEAVE",
    shortleave: "SHORT LEAVE",
    holiday: "HOLIDAY",
    weekend: "WEEKLY OFF",
    leave: "ON LEAVE",
    ontime: "ON TIME",
  };
  return labels[statusFilter] || String(statusFilter || "").toUpperCase();
};

const formatStatusLabel = (status) => getStatusFilterLabel(normalizeAttendanceStatus(status));

const getStatusExplanation = (status) => {
  const normalizedStatus = normalizeAttendanceStatus(status);

  if (normalizedStatus === 'present') return 'Within assigned shift grace time';
  if (normalizedStatus === 'late') return 'After grace, before assigned half-day limit';
  if (normalizedStatus === 'halfday') return 'At or after assigned half-day limit';
  if (normalizedStatus === 'absent') return 'No attendance recorded';
  if (normalizedStatus === 'uninformedleave') return 'Uninformed leave - one day salary will be deducted';
  if (normalizedStatus === 'holiday') return 'Holiday - paid day';
  if (normalizedStatus === 'weekend') return 'Scheduled weekly off';
  if (normalizedStatus === 'leave') return 'Approved leave';
  return '';
};

const EmployeeAttendance = () => {
  const [records, setRecords] = useState([]);
  const [allUsers, setAllUsers] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [branches, setBranches] = useState([]);
  const [departmentsMap, setDepartmentsMap] = useState({});
  
  
  const [selectedDate, setSelectedDate] = useState(getIndiaDateKey(new Date()));
  const [selectedStartDate, setSelectedStartDate] = useState(getIndiaDateKey(new Date()));
  const [selectedEndDate, setSelectedEndDate] = useState(getIndiaDateKey(new Date()));
  const [dateRangeMode, setDateRangeMode] = useState(false);
  
  const [selectedEmployeeType, setSelectedEmployeeType] = useState("all");
  const [selectedBranch, setSelectedBranch] = useState("all");
  const [selectedDepartment, setSelectedDepartment] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [searchTerm, setSearchTerm] = useState("");
  const [loading, setLoading] = useState(false);
  const [attendanceLoading, setAttendanceLoading] = useState(true);
  const [usersReady, setUsersReady] = useState(false);
  const [tablePage, setTablePage] = useState(1);
  const initialAttendance = useRef(null);
  const attendanceRequest = useRef(0);
  const [snackbar, setSnackbar] = useState({
    open: false,
    message: "",
    type: "success",
  });
  const [stats, setStats] = useState({
    total: 0,
    present: 0,
    absent: 0,
    uninformedLeave: 0,
    holiday: 0,
    halfDay: 0,
    late: 0,
    onTime: 0,
    leave: 0,
    weekend: 0,
  });
  
  
  const [dateRangeStats, setDateRangeStats] = useState({
    totalDays: 1,
    averagePresent: 0,
    averageLate: 0,
    averageHalfDay: 0,
    averageAbsent: 0,
    averageUninformedLeave: 0,
    averageHoliday: 0,
    totalPresent: 0,
    totalLate: 0,
    totalHalfDay: 0,
    totalAbsent: 0,
    totalUninformedLeave: 0,
    totalHoliday: 0,
    bestDay: null,
    worstDay: null
  });

  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [quickEditModalOpen, setQuickEditModalOpen] = useState(false);
  const [selectedRecord, setSelectedRecord] = useState(null);
  const [selectedRecords, setSelectedRecords] = useState([]);
  const [bulkEditMode, setBulkEditMode] = useState(false);
  const [monthlyAttendance, setMonthlyAttendance] = useState({
    open: false, employee: null, records: [], leaves: [], loading: false, error: '',
    month: new Date().getMonth(), year: new Date().getFullYear()
  });

  // Admin Overtime Management States
  const [showOtAdminModal, setShowOtAdminModal] = useState(false);
  const [adminOtRequests, setAdminOtRequests] = useState([]);
  const [loadingAdminOt, setLoadingAdminOt] = useState(false);
  const [adminOtStatusFilter, setAdminOtStatusFilter] = useState('ALL');
  const [adminOtActioning, setAdminOtActioning] = useState(false);
  const [adminOtFullDayCheck, setAdminOtFullDayCheck] = useState({});

  const pendingAdminOtCount = useMemo(() => {
    return adminOtRequests.filter(r => String(r?.status || '').toLowerCase() === 'pending').length;
  }, [adminOtRequests]);

  const fetchAdminOvertimeRequests = useCallback(async () => {
    try {
      setLoadingAdminOt(true);
      const res = await axios.get('/overtime/admin-requests');
      if (res.data?.success) {
        setAdminOtRequests(res.data.data || []);
      }
    } catch (err) {
      if (err.response?.status !== 403) {
        console.error('Failed to load overtime requests:', err);
      }
    } finally {
      setLoadingAdminOt(false);
    }
  }, []);

  const handleAdminOtAction = async (requestId, action, reason = '', isFullDayApproved = true) => {
    try {
      setAdminOtActioning(true);
      const res = await axios.put(`/overtime/admin-action/${requestId}`, {
        action,
        rejectionReason: reason,
        isFullDayApproved
      });
      if (res.data?.success) {
        showSnackbar(`Overtime request ${action === 'Approve' ? 'approved' : 'rejected'} successfully`, 'success');
        await fetchAdminOvertimeRequests();
        if (dateRangeMode) {
          fetchAttendanceDataRange(selectedStartDate, selectedEndDate);
        } else {
          fetchAttendanceData(selectedDate);
        }
      }
    } catch (err) {
      showSnackbar(err.response?.data?.message || 'Failed to update overtime request', 'error');
    } finally {
      setAdminOtActioning(false);
    }
  };

  const [currentUser, setCurrentUser] = useState(null);
  const [currentUserRole, setCurrentUserRole] = useState('');
  const [currentUserDepartment, setCurrentUserDepartment] = useState('');
  const [currentUserId, setCurrentUserId] = useState('');
  const [currentUserCompanyId, setCurrentUserCompanyId] = useState('');
  const [currentUserCompanyCode, setCurrentUserCompanyCode] = useState('');
  const [currentUserName, setCurrentUserName] = useState('');
  
  const [canEditAttendance, setCanEditAttendance] = useState(false);
  const [canDeleteAttendance, setCanDeleteAttendance] = useState(false);
  const [canViewAllAttendance, setCanViewAllAttendance] = useState(false);
  const [pageAccessReady, setPageAccessReady] = useState(false);

  const tableRef = useRef(null);
  const exportMenuRef = useRef(null);

  useEffect(() => {
    loadCurrentUserAndCompany();
    return () => { attendanceRequest.current += 1; };
  }, []);

  useEffect(() => {
    if (pageAccessReady && (canViewAllAttendance || canEditAttendance)) {
      fetchAdminOvertimeRequests();
      const otInterval = setInterval(() => {
        fetchAdminOvertimeRequests();
      }, 30000);
      return () => clearInterval(otInterval);
    }
  }, [pageAccessReady, canViewAllAttendance, canEditAttendance, fetchAdminOvertimeRequests]);

  useEffect(() => {
    let active = true;

    const loadAttendancePermission = async () => {
      try {
        const page = await loadPagePermission('/ciisUser/emp-attendance');
        if (!active) return;

        const currentUserIdValue = getCurrentUserId();
        const currentUser = getStoredUser();
        const viewUserIds = getPageAccessUserIds(page, 'view');
        const editUserIds = getPageAccessUserIds(page, 'edit');
        const owner = isCompanyPageOwner(currentUser);
        const entitled = page?.entitled !== false;
        const canEdit = entitled && (owner || editUserIds.includes(currentUserIdValue));
        const canDelete = entitled && (owner || getPageAccessUserIds(page, 'delete').includes(currentUserIdValue));
        const canView = entitled && (canEdit || canDelete || viewUserIds.includes(currentUserIdValue));

        setCanEditAttendance(canEdit);
        setCanDeleteAttendance(canDelete);
        setCanViewAllAttendance(canView);
      } catch (error) {
        console.error('Failed to load attendance page permissions:', error);
      } finally {
        if (active) setPageAccessReady(true);
      }
    };

    loadAttendancePermission();

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!pageAccessReady || !canViewAllAttendance) return;
    if (!currentUserCompanyId) {
      setAttendanceLoading(false);
      return;
    }
    const date = selectedDate;
    const pending = fetchAttendanceDay(axios, date);
    pending.catch(() => {});
    initialAttendance.current = { date, pending };
    fetchAllUsers();
  }, [currentUserCompanyId, pageAccessReady, canViewAllAttendance]);

  const rangeStart = dateRangeMode ? selectedStartDate : null;
  const rangeEnd = dateRangeMode ? selectedEndDate : null;
  useEffect(() => {
    if (!usersReady || !canViewAllAttendance) return;
    if (dateRangeMode) {
      if (rangeStart && rangeEnd && rangeStart <= rangeEnd) fetchAttendanceDataRange(rangeStart, rangeEnd);
    } else {
      fetchAttendanceData(selectedDate);
    }
  }, [selectedDate, rangeStart, rangeEnd, dateRangeMode, usersReady, canViewAllAttendance]);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(event.target)) {
        setExportMenuOpen(false);
      }
    };
    
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);

  
  
  
  const loadCurrentUserAndCompany = () => {
    try {
      const userStr = accountStorage.getItem('user');
      if (!userStr) {
        void 0;
        return;
      }

      const user = JSON.parse(userStr);
      
      const userId = user._id || user.id || '';
      const rawComp = user.company || user.companyId || '';
      const companyId = typeof rawComp === 'object' && rawComp !== null ? String(rawComp._id || rawComp.id || '') : String(rawComp || '');
      const companyCode = user.companyCode || (typeof user.company === 'object' ? user.company?.companyCode : '') || user.companyDetails?.companyCode || '';
      const department = user.department || '';
      const name = user.name || user.username || 'User';
      let role = '';
      
      if (user.companyRole) {
        role = user.companyRole;
      } else if (user.role) {
        role = user.role;
      }
      
      setCurrentUser(user);
      setCurrentUserId(userId);
      setCurrentUserCompanyId(companyId);
      setCurrentUserCompanyCode(companyCode);
      setCurrentUserDepartment(department);
      setCurrentUserName(name);
      setCurrentUserRole(role);
      
      
      
    } catch (error) {
      console.error("Error parsing user data:", error);
      showSnackbar("Error loading user data", "error");
    }
  };

  
  const fetchAllUsers = async () => {
    try {
      void 0;
      const storedViewer = currentUser || (() => {
        try { return JSON.parse(accountStorage.getItem('user') || 'null'); } catch { return null; }
      })();
      const viewerBranchIds = [...new Set([
        storedViewer?.branch,
        storedViewer?.branchId,
        ...(Array.isArray(storedViewer?.assignedBranches) ? storedViewer.assignedBranches : [])
      ].map(branch => String(typeof branch === 'object' ? (branch?._id || branch?.id || '') : (branch || '')).trim()).filter(Boolean))];
      const viewerRoles = [
        storedViewer?.companyRole,
        storedViewer?.role,
        storedViewer?.jobRole,
        storedViewer?.userType
      ].filter(Boolean).map(role => String(typeof role === 'object' ? (role?.name || role?.roleName || '') : role).trim().toLowerCase().replace(/[\s_-]+/g, '_'));
      const hasCompanyWideBranchAccess = storedViewer?.isSuperAdmin === true || viewerRoles.some(role => [
        'owner', 'company_owner', 'companyowner', 'admin', 'company_admin',
        'companyadmin', 'hr', 'hr_manager', 'super_admin', 'superadmin'
      ].includes(role));
      let companyBranchList = [];
      let deptMap = {};
      let departmentsList = [];
      const storedUser = (() => {
        try { return JSON.parse(accountStorage.getItem('user') || '{}'); } catch { return {}; }
      })();
      const resolveCompanyId = (val) => {
        if (!val) return '';
        if (typeof val === 'object' && val !== null) {
          const extracted = val._id || val.id || val.companyId || val.company;
          if (typeof extracted === 'object' && extracted !== null) {
            return String(extracted._id || extracted.id || '').trim();
          }
          return String(extracted || '').trim();
        }
        const str = String(val).trim();
        return str === '[object Object]' ? '' : str;
      };
      const companyId = resolveCompanyId(currentUserCompanyId) ||
                        resolveCompanyId(storedViewer?.company || storedViewer?.companyId) ||
                        resolveCompanyId(storedUser?.company || storedUser?.companyId) ||
                        resolveCompanyId(currentUser?.company || currentUser?.companyId);
      const [departmentResult, branchResult, userResult] = await Promise.allSettled([
        axios.get('/departments'),
        companyId ? axios.get(`/branches/company/${companyId}`) : null,
        axios.get('/users/company-users')
      ]);

      if (departmentResult.status === 'fulfilled') {
        const { data } = departmentResult.value;
        const list = data?.data || data?.departments || data;
        if (Array.isArray(list)) departmentsList = list;
        deptMap = Object.fromEntries(departmentsList.flatMap(dept =>
          [dept._id, dept.id].filter(Boolean).map(id => [id, dept.name])
        ));
        setDepartments(departmentsList);
        setDepartmentsMap(deptMap);
      } else {
        console.error('Failed to load departments', departmentResult.reason);
      }

      if (branchResult.status === 'fulfilled') {
        const data = branchResult.value?.data;
        if (Array.isArray(data?.branches)) companyBranchList = data.branches;
        else if (Array.isArray(data?.data)) companyBranchList = data.data;
      } else {
        console.error('Failed to load branches', branchResult.reason);
      }

      if (userResult.status === 'rejected') throw userResult.reason;
      const res = userResult.value;

      let usersData = [];
      
      if (res.data && res.data.success) {
        if (res.data.message && res.data.message.users && Array.isArray(res.data.message.users)) {
          usersData = res.data.message.users;
        }
        else if (res.data.users && Array.isArray(res.data.users)) {
          usersData = res.data.users;
        }
        else if (res.data.message && Array.isArray(res.data.message)) {
          usersData = res.data.message;
        }
        else if (res.data.data && Array.isArray(res.data.data)) {
          usersData = res.data.data;
        }
        else if (Array.isArray(res.data)) {
          usersData = res.data;
        }
      }

      if (!companyBranchList.length && usersData.length > 0) {
        const comp = usersData.find(u => u.company)?.company;
        const compId = typeof comp === 'object' && comp !== null ? String(comp._id || comp.id || '') : String(comp || '');
        if (compId && compId !== companyId && compId !== '[object Object]') {
          try {
            const branchRes = await axios.get(`/branches/company/${compId}`);
            companyBranchList = Array.isArray(branchRes.data?.branches) ? branchRes.data.branches : (Array.isArray(branchRes.data?.data) ? branchRes.data.data : []);
          } catch (err) {
            console.warn("Unable to load company branches", err);
          }
        }
      }

      const isMongoHexId = (val) => typeof val === 'string' && /^[0-9a-fA-F]{24}$/.test(val.trim());

      // Collect all known populated branches into a quick lookup map
      const branchMap = new Map();
      companyBranchList.forEach(b => {
        const id = String(b?._id || b?.id || '').trim();
        const name = String(b?.name || b?.branchName || '').trim();
        if (id && name && !isMongoHexId(name)) {
          branchMap.set(id, b);
        }
      });
      usersData.forEach(u => {
        [u.branch, ...(Array.isArray(u.assignedBranches) ? u.assignedBranches : [])].forEach(b => {
          if (b && typeof b === 'object') {
            const id = String(b._id || b.id || '').trim();
            const name = String(b.name || b.branchName || '').trim();
            if (id && name && !isMongoHexId(name) && !branchMap.has(id)) {
              branchMap.set(id, b);
            }
          }
        });
      });
      
      const usersWithDepartment = usersData.map(user => {
        let deptId = null;
        let deptName =
          user.departmentName ||
          (typeof user.department === "object" ? user.department?.name : null) ||
          (user.department && deptMap[user.department]) ||
          (user.departmentId && deptMap[user.departmentId]) ||
          user.department_name ||
          (typeof user.department === "string" && user.department.length !== 24 ? user.department : "Unassigned");
        
        if (typeof user.department === "object" && user.department) {
          deptId = user.department._id || user.department.id || null;
        } else if (user.department) {
          deptId = user.department;
        } else if (user.departmentId) {
          deptId = user.departmentId;
        }

        const jobRoleName =
          user.jobRoleName ||
          (typeof user.jobRole === "object" ? user.jobRole?.name : null) ||
          user.jobRole ||
          user.position ||
          user.designation ||
          "";
        
        return {
          id: user.id || user._id,
          _id: user.id || user._id,
          employeeId: user.employeeId || user.empId || user.employeeCode || '',
          name: user.name,
          email: user.email,
          employeeType: user.employeeType || user.employmentType || 'full-time',
          branch: user.branch || user.branchId || null,
          assignedBranches: user.assignedBranches || [],
          departmentId: deptId,
          department: deptName,
          departmentName: deptName,
          jobRole: jobRoleName,
          jobRoleName: jobRoleName
        };
      });

      // Login storage can be stale after a branch assignment changes. Resolve the
      // current user's branch IDs from the fresh company-user response as well.
      const currentUserRecord = usersWithDepartment.find(employee =>
        String(employee._id || employee.id) === String(currentUserId || storedViewer?._id || storedViewer?.id || '')
      );
      const resolvedViewerBranchIds = viewerBranchIds.length > 0
        ? viewerBranchIds
        : [...new Set([
          currentUserRecord?.branch,
          ...(Array.isArray(currentUserRecord?.assignedBranches) ? currentUserRecord.assignedBranches : [])
        ].map(branch => String(typeof branch === 'object' ? (branch?._id || branch?.id || '') : (branch || '')).trim()).filter(Boolean))];
      const restrictToAssignedBranches = !hasCompanyWideBranchAccess && resolvedViewerBranchIds.length > 0;
      const matchingCompanyBranches = companyBranchList.filter(branch =>
        resolvedViewerBranchIds.includes(String(branch?._id || branch?.id || '').trim())
      );
      // Some sessions receive branch details with the user before the branch
      // directory refreshes. Keep those populated branch objects as a fallback
      // so the filter is never left with only the "All Branches" option.
      const assignedBranchOptions = [
        currentUserRecord?.branch,
        ...(Array.isArray(currentUserRecord?.assignedBranches) ? currentUserRecord.assignedBranches : []),
        storedViewer?.branch,
        ...(Array.isArray(storedViewer?.assignedBranches) ? storedViewer.assignedBranches : [])
      ].filter(Boolean).reduce((items, branch) => {
        const id = String(typeof branch === 'object' ? (branch?._id || branch?.id || '') : branch).trim();
        if (!id) return items;
        const existingIdx = items.findIndex(item => String(item._id || item.id) === id);
        let branchObj = typeof branch === 'object' ? { ...branch } : null;
        if (branchMap.has(id)) {
          branchObj = { ...branchMap.get(id) };
        }
        if (!branchObj || !branchObj.name || isMongoHexId(branchObj.name)) {
          branchObj = branchObj ? branchObj : { _id: id };
          if (branchMap.has(id)) {
            branchObj = { ...branchMap.get(id) };
          }
        }
        if (existingIdx >= 0) {
          const existingName = String(items[existingIdx]?.name || items[existingIdx]?.branchName || '').trim();
          const newName = String(branchObj?.name || branchObj?.branchName || '').trim();
          if ((!existingName || isMongoHexId(existingName)) && newName && !isMongoHexId(newName)) {
            items[existingIdx] = branchObj;
          }
        } else {
          items.push(branchObj);
        }
        return items;
      }, []);

      let visibleBranchOptions = restrictToAssignedBranches
        ? (matchingCompanyBranches.length ? matchingCompanyBranches : assignedBranchOptions)
        : (companyBranchList.length ? companyBranchList : assignedBranchOptions);

      setAllUsers(restrictToAssignedBranches
        ? usersWithDepartment.filter(employee => [
          employee.branch,
          ...(Array.isArray(employee.assignedBranches) ? employee.assignedBranches : [])
        ].some(branch => resolvedViewerBranchIds.includes(String(typeof branch === 'object' ? (branch?._id || branch?.id || '') : (branch || '')).trim())))
        : usersWithDepartment);
      setUsersReady(true);

      // Resolve any remaining branch options that still have a raw Mongo ID or missing name
      visibleBranchOptions = await Promise.all(visibleBranchOptions.map(async branch => {
        const branchId = String(branch?._id || branch?.id || '').trim();
        const currentName = String(branch?.name || branch?.branchName || '').trim();
        if (currentName && !isMongoHexId(currentName)) {
          return branch;
        }
        if (branchId && branchMap.has(branchId)) {
          return branchMap.get(branchId);
        }
        if (!branchId) return branch;
        try {
          const response = await axios.get(`/branches/${branchId}`);
          const fetchedBranch = response.data?.branch || response.data?.data || response.data;
          if (fetchedBranch?.name && !isMongoHexId(fetchedBranch.name)) {
            return fetchedBranch;
          }
        } catch {
          if (branch?.branchCode) {
            return { ...branch, name: branch.branchCode.includes('HQ') ? 'Head Office' : branch.branchCode };
          }
        }
        return branch;
      }));
      setBranches(visibleBranchOptions);
      
      void 0;
      
    } catch (err) {
      console.error("❌ Failed to load users", err);
      setAttendanceLoading(false);
      showSnackbar("Error loading users data", "error");
    }
  };

  const fetchAttendanceData = async (date) => {
    const request = ++attendanceRequest.current;
    setAttendanceLoading(true);
    try {
      const formatted = date;
      void 0;
      
      const initial = initialAttendance.current;
      initialAttendance.current = null;
      const res = { data: await (initial?.date === formatted ? initial.pending : fetchAttendanceDay(axios, formatted)) };
      if (request !== attendanceRequest.current) return;
      
      const attendanceMap = {};
      if (res.data && res.data.data && Array.isArray(res.data.data)) {
        res.data.data.forEach(record => {
          if (record.user && (record.user._id || record.user.id)) {
            const userId = record.user._id || record.user.id;
            attendanceMap[userId] = {
              ...record,
              status: normalizeAttendanceStatus(record.status)
            };
          }
        });
      }

      const combinedRecords = allUsers.map(user => {
        const userId = user.id || user._id;
        const attendanceRecord = attendanceMap[userId];
        
        if (attendanceRecord) {
          const hoursWorked = attendanceWorkedTime(attendanceRecord);
          const finalStatus = resolveScheduledAttendanceStatus(attendanceRecord, userId, res.data);
          
          return {
            ...attendanceRecord,
            user: {
              ...attendanceRecord.user,
              ...user,
              id: user.id || user._id,
              _id: user.id || user._id,
              employeeId: user.employeeId || '',
              name: user.name,
              email: user.email,
              employeeType: user.employeeType || 'full-time',
              branch: user.branch || user.branchId || null,
              assignedBranches: user.assignedBranches || [],
              department: user.department,
              departmentId: user.departmentId,
              jobRole: user.jobRole
            },
            isWeeklyOff: res.data.weeklyOffUserIds?.includes(String(userId)),
            holidayName: res.data.holidayName || attendanceRecord.holidayName,
            status: finalStatus,
            calculatedStatus: finalStatus,
            hoursWorked: hoursWorked.net,
            totalHours: hoursWorked.hours,
            displayDate: formatted
          };
        } else {
          return {
            _id: `absent_${userId}_${date}`,
            user: {
              ...user,
              id: user.id || user._id,
              _id: user.id || user._id,
              employeeId: user.employeeId || '',
              name: user.name,
              email: user.email,
              employeeType: user.employeeType || 'full-time',
              branch: user.branch || user.branchId || null,
              assignedBranches: user.assignedBranches || [],
              department: user.department,
              departmentId: user.departmentId,
              jobRole: user.jobRole
            },
            date: new Date(date),
            inTime: null,
            outTime: null,
            hoursWorked: "00:00:00",
            totalHours: 0,
            lateBy: "00:00:00",
            earlyLeave: "00:00:00",
            overTime: "00:00:00",
            status: resolveScheduledAttendanceStatus(null, userId, res.data),
            isWeeklyOff: res.data.weeklyOffUserIds?.includes(String(userId)),
            holidayName: res.data.holidayName,
            calculatedStatus: resolveScheduledAttendanceStatus(null, userId, res.data),
            isClockedIn: false,
            displayDate: formatted
          };
        }
      });
      
      setRecords(combinedRecords);
      calculateStats(combinedRecords);
      
    } catch (err) {
      if (request !== attendanceRequest.current) return;
      if (err.response?.status !== 403) {
        console.error("❌ Failed to load attendance", err);
        showSnackbar("Error loading attendance data", "error");
      }
      setRecords([]);
      calculateStats([]);
    } finally {
      if (request === attendanceRequest.current) setAttendanceLoading(false);
    }
  };

  const openMonthlyAttendance = async (record) => {
    const employee = record?.user;
    const employeeId = employee?._id || employee?.id;
    const now = new Date();
    const month = now.getMonth();
    const year = now.getFullYear();
    if (!employeeId) {
      showSnackbar('Employee details are unavailable', 'error');
      return;
    }

    setMonthlyAttendance({ open: true, employee, records: [], leaves: [], loading: true, error: '', month, year });
    try {
      const [attendanceResponse, leaveResponse] = await Promise.all([
        axios.get(`/attendance/user/${employeeId}`, { params: { month, year, includePunchDetails: true } }),
        axios.get('/leaves/all', { params: { userId: employeeId, month, year, limit: 100 } })
      ]);
      setMonthlyAttendance(current => current.open && String(current.employee?._id || current.employee?.id) === String(employeeId)
        ? {
            ...current,
            loading: false,
            records: Array.isArray(attendanceResponse.data?.data) ? attendanceRowsFromResponse(attendanceResponse) : [],
            leaves: Array.isArray(leaveResponse.data?.data?.leaves) ? leaveResponse.data.data.leaves : []
          }
        : current);
    } catch (error) {
      console.error('Failed to load monthly attendance:', error);
      setMonthlyAttendance(current => current.open
        ? { ...current, loading: false, error: error.response?.data?.message || error.response?.data?.error || 'Unable to load monthly attendance' }
        : current);
    }
  };

  
  
  
  const fetchAttendanceDataRange = async (startDate, endDate) => {
    const request = ++attendanceRequest.current;
    setAttendanceLoading(true);
    try {
      void 0;
      
      const start = new Date(startDate);
      const end = new Date(endDate);
      const dateRange = [];
      for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
        dateRange.push(getIndiaDateKey(d));
      }
      
      const allRecords = [];
      const dailyStats = {};
      
      const fetchPromises = dateRange.map(async (date) => {
        try {
          const res = {data: await fetchAttendanceDay(axios, date)};
          return { date, data: res.data };
        } catch (error) {
          console.error(`Error fetching attendance for ${date}:`, error);
          throw error;
        }
      });
      
      const results = await Promise.all(fetchPromises);
      if (request !== attendanceRequest.current) return;
      
      results.forEach(({ date, data }) => {
        const attendanceMap = {};
        
        if (data && data.data && Array.isArray(data.data)) {
          data.data.forEach(record => {
            if (record.user && (record.user._id || record.user.id)) {
              const userId = record.user._id || record.user.id;
              attendanceMap[userId] = {
                ...record,
                status: normalizeAttendanceStatus(record.status)
              };
            }
          });
        }

        const dateCombinedRecords = allUsers.map(user => {
          const userId = user.id || user._id;
          const attendanceRecord = attendanceMap[userId];
          
          if (attendanceRecord) {
            const hoursWorked = attendanceWorkedTime(attendanceRecord);
            const finalStatus = resolveScheduledAttendanceStatus(attendanceRecord, userId, data);
            
            return {
              ...attendanceRecord,
              user: {
                ...attendanceRecord.user,
                ...user,
                id: user.id || user._id,
                _id: user.id || user._id,
                employeeId: user.employeeId || '',
                name: user.name,
                email: user.email,
                employeeType: user.employeeType || 'full-time',
                branch: user.branch || user.branchId || null,
                assignedBranches: user.assignedBranches || [],
                department: user.department,
                departmentId: user.departmentId,
                jobRole: user.jobRole
              },
              isWeeklyOff: data.weeklyOffUserIds?.includes(String(userId)),
              holidayName: data.holidayName || attendanceRecord.holidayName,
              status: finalStatus,
              calculatedStatus: finalStatus,
              hoursWorked: hoursWorked.net,
              totalHours: hoursWorked.hours,
              displayDate: date
            };
          } else {
            return {
              _id: `absent_${userId}_${date}`,
              user: {
                ...user,
                id: user.id || user._id,
                _id: user.id || user._id,
                employeeId: user.employeeId || '',
                name: user.name,
                email: user.email,
                employeeType: user.employeeType || 'full-time',
                branch: user.branch || user.branchId || null,
                assignedBranches: user.assignedBranches || [],
                department: user.department,
                departmentId: user.departmentId,
                jobRole: user.jobRole
              },
              date: new Date(date),
              inTime: null,
              outTime: null,
              hoursWorked: "00:00:00",
              totalHours: 0,
              lateBy: "00:00:00",
              earlyLeave: "00:00:00",
              overTime: "00:00:00",
              status: resolveScheduledAttendanceStatus(null, userId, data),
              isWeeklyOff: data.weeklyOffUserIds?.includes(String(userId)),
              holidayName: data.holidayName,
              calculatedStatus: resolveScheduledAttendanceStatus(null, userId, data),
              isClockedIn: false,
              displayDate: date
            };
          }
        });
        
        allRecords.push(...dateCombinedRecords);
        
        const present = dateCombinedRecords.filter(r =>
          ["present", "late", "halfday", "shortleave"].includes(normalizeAttendanceStatus(r.status))
        ).length;
        const absent = dateCombinedRecords.filter(r => normalizeAttendanceStatus(r.status) === "absent").length;
        const uninformedLeave = dateCombinedRecords.filter(r => normalizeAttendanceStatus(r.status) === "uninformedleave").length;
        const holiday = dateCombinedRecords.filter(r => normalizeAttendanceStatus(r.status) === "holiday").length;
        const halfDay = dateCombinedRecords.filter(r => normalizeAttendanceStatus(r.status) === "halfday").length;
        const late = dateCombinedRecords.filter(r => normalizeAttendanceStatus(r.status) === "late").length;
        
        dailyStats[date] = {
          total: dateCombinedRecords.length,
          present,
          absent,
          uninformedLeave,
          holiday,
          halfDay,
          late,
          attendanceRate: ((present + late + halfDay) / dateCombinedRecords.length * 100).toFixed(1)
        };
      });
      
      setRecords(allRecords);
      
      const totalDays = dateRange.length;
      const totalPresent = allRecords.filter(r => normalizeAttendanceStatus(r.status) === "present").length;
      const totalLate = allRecords.filter(r => normalizeAttendanceStatus(r.status) === "late").length;
      const totalHalfDay = allRecords.filter(r => normalizeAttendanceStatus(r.status) === "halfday").length;
      const totalAbsent = allRecords.filter(r => normalizeAttendanceStatus(r.status) === "absent").length;
      const totalUninformedLeave = allRecords.filter(r => normalizeAttendanceStatus(r.status) === "uninformedleave").length;
      const totalHoliday = allRecords.filter(r => normalizeAttendanceStatus(r.status) === "holiday").length;
      
      const avgEmployeesPerDay = allUsers.length || 1;
      
      let bestDay = null;
      let worstDay = null;
      let bestRate = 0;
      let worstRate = 100;
      
      Object.entries(dailyStats).forEach(([date, stats]) => {
        const rate = parseFloat(stats.attendanceRate);
        if (rate > bestRate) {
          bestRate = rate;
          bestDay = date;
        }
        if (rate < worstRate) {
          worstRate = rate;
          worstDay = date;
        }
      });
      
      setDateRangeStats({
        totalDays,
        averagePresent: totalDays > 0 ? (totalPresent / totalDays / avgEmployeesPerDay * 100).toFixed(1) : 0,
        averageLate: totalDays > 0 ? (totalLate / totalDays / avgEmployeesPerDay * 100).toFixed(1) : 0,
        averageHalfDay: totalDays > 0 ? (totalHalfDay / totalDays / avgEmployeesPerDay * 100).toFixed(1) : 0,
        averageAbsent: totalDays > 0 ? (totalAbsent / totalDays / avgEmployeesPerDay * 100).toFixed(1) : 0,
        averageUninformedLeave: totalDays > 0 ? (totalUninformedLeave / totalDays / avgEmployeesPerDay * 100).toFixed(1) : 0,
        averageHoliday: totalDays > 0 ? (totalHoliday / totalDays / avgEmployeesPerDay * 100).toFixed(1) : 0,
        totalPresent,
        totalLate,
        totalHalfDay,
        totalAbsent,
        totalUninformedLeave,
        totalHoliday,
        bestDay,
        worstDay
      });
      
      calculateStats(allRecords);
      
    } catch (err) {
      if (request !== attendanceRequest.current) return;
      if (err.response?.status !== 403) {
        console.error("❌ Failed to load attendance range", err);
        showSnackbar("Error loading attendance data", "error");
      }
      setRecords([]);
      calculateStats([]);
    } finally {
      if (request === attendanceRequest.current) setAttendanceLoading(false);
    }
  };

  const calculateStats = (attendanceData) => {
    const present = attendanceData.filter((r) =>
      ["present", "late", "halfday", "shortleave"].includes(normalizeAttendanceStatus(r.status))
    ).length;
    const absent = attendanceData.filter((r) => normalizeAttendanceStatus(r.status) === "absent").length;
    const uninformedLeave = attendanceData.filter((r) => normalizeAttendanceStatus(r.status) === "uninformedleave").length;
    const holiday = attendanceData.filter((r) => normalizeAttendanceStatus(r.status) === "holiday").length;
    const halfDay = attendanceData.filter((r) => normalizeAttendanceStatus(r.status) === "halfday").length;
    const late = attendanceData.filter((r) => normalizeAttendanceStatus(r.status) === "late").length;
    const onTime = attendanceData.filter((r) => normalizeAttendanceStatus(r.calculatedStatus) === "present").length;
    const leave = attendanceData.filter((r) => normalizeAttendanceStatus(r.status) === "leave").length;
    const weekend = attendanceData.filter((r) => normalizeAttendanceStatus(r.status) === "weekend").length;
    
    setStats({
      total: attendanceData.length,
      present,
      absent,
      uninformedLeave,
      holiday,
      halfDay,
      late,
      onTime,
      leave,
      weekend,
    });
  };

  
  
  
  const handleDateRangeApply = () => {
    if (selectedStartDate && selectedEndDate) {
      if (new Date(selectedStartDate) > new Date(selectedEndDate)) {
        showSnackbar("Start date cannot be after end date", "error");
        return;
      }
      setDateRangeMode(true);
    }
  };

  const handleDateRangeClear = () => {
    setDateRangeMode(false);
    const today = getIndiaDateKey(new Date());
    setSelectedDate(today);
    setSelectedStartDate(today);
    setSelectedEndDate(today);
  };

  const clearFilters = () => {
    setStatusFilter("all");
    setSelectedEmployeeType("all");
    setSelectedBranch("all");
    setSelectedDepartment("all");
    setSearchTerm("");
    handleDateRangeClear();
  };

  const showSnackbar = (message, type = "success") => {
    setSnackbar({ open: true, message, type });
    setTimeout(() => {
      setSnackbar(prev => ({ ...prev, open: false }));
    }, 4000);
  };

  
  
  
  const filteredRecords = useMemo(() => {
    let filtered = records;

    if (selectedBranch !== "all") {
      const selectedId = String(selectedBranch).trim();
      const allUsersMap = new Map(allUsers.map(u => [String(u._id || u.id), u]));
      filtered = filtered.filter((rec) => {
        const u = rec.user;
        const uid = String(u?._id || u?.id || rec.userId || '').trim();
        const baseUser = allUsersMap.get(uid) || u;
        const branchList = [
          baseUser?.branch,
          baseUser?.branchId,
          u?.branch,
          u?.branchId,
          rec.branch,
          rec.branchId,
          ...(Array.isArray(baseUser?.assignedBranches) ? baseUser.assignedBranches : []),
          ...(Array.isArray(u?.assignedBranches) ? u.assignedBranches : []),
          ...(Array.isArray(rec.assignedBranches) ? rec.assignedBranches : [])
        ].filter(Boolean);

        return branchList.some(branch => {
          const bId = String(typeof branch === 'object' ? (branch?._id || branch?.id) : branch).trim();
          return bId === selectedId;
        });
      });
    }

    if (selectedEmployeeType !== "all") {
      filtered = filtered.filter(
        (rec) =>
          rec.user?.employeeType &&
          rec.user.employeeType.toLowerCase() ===
            selectedEmployeeType.toLowerCase()
      );
    }

    if (selectedDepartment !== "all") {
      filtered = filtered.filter((rec) => {
        const deptVal = rec.user?.departmentName || (typeof rec.user?.department === 'object' ? rec.user?.department?.name : rec.user?.department) || rec.user?.departmentId;
        return deptVal === selectedDepartment;
      });
    }

    if (statusFilter !== "all") {
      filtered = filtered.filter((rec) => {
        if (statusFilter === "ontime") {
          return normalizeAttendanceStatus(rec.calculatedStatus) === "present";
        }
        if (statusFilter === "present") {
          return ["present", "late", "halfday", "shortleave"].includes(normalizeAttendanceStatus(rec.status));
        }
        return normalizeAttendanceStatus(rec.status) === statusFilter;
      });
    }

    if (searchTerm) {
      filtered = filtered.filter((rec) => {
        const deptStr = String(rec.user?.departmentName || (typeof rec.user?.department === 'object' ? rec.user?.department?.name : rec.user?.department) || '');
        return (
          rec.user?.name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
          rec.user?.email?.toLowerCase().includes(searchTerm.toLowerCase()) ||
          deptStr.toLowerCase().includes(searchTerm.toLowerCase()) ||
          rec.status?.toLowerCase().includes(searchTerm.toLowerCase())
        );
      });
    }

    filtered.sort((a, b) => {
      const dateA = a.displayDate || (a.date ? getIndiaDateKey(a.date) : '');
      const dateB = b.displayDate || (b.date ? getIndiaDateKey(b.date) : '');
      if (dateA < dateB) return -1;
      if (dateA > dateB) return 1;
      
      const deptA = a.user?.department || 'Unassigned';
      const deptB = b.user?.department || 'Unassigned';
      if (deptA < deptB) return -1;
      if (deptA > deptB) return 1;
      
      const nameA = a.user?.name || '';
      const nameB = b.user?.name || '';
      return nameA.localeCompare(nameB);
    });

    return filtered;
  }, [records, allUsers, selectedEmployeeType, selectedBranch, selectedDepartment, searchTerm, statusFilter]);

  const statsBaseRecords = useMemo(() => {
    let filtered = records;

    if (selectedBranch !== "all") {
      const selectedId = String(selectedBranch).trim();
      const allUsersMap = new Map(allUsers.map(u => [String(u._id || u.id), u]));
      filtered = filtered.filter((rec) => {
        const u = rec.user;
        const uid = String(u?._id || u?.id || rec.userId || '').trim();
        const baseUser = allUsersMap.get(uid) || u;
        const branchList = [
          baseUser?.branch,
          baseUser?.branchId,
          u?.branch,
          u?.branchId,
          rec.branch,
          rec.branchId,
          ...(Array.isArray(baseUser?.assignedBranches) ? baseUser.assignedBranches : []),
          ...(Array.isArray(u?.assignedBranches) ? u.assignedBranches : []),
          ...(Array.isArray(rec.assignedBranches) ? rec.assignedBranches : [])
        ].filter(Boolean);

        return branchList.some(branch => {
          const bId = String(typeof branch === 'object' ? (branch?._id || branch?.id) : branch).trim();
          return bId === selectedId;
        });
      });
    }

    if (selectedEmployeeType !== "all") {
      filtered = filtered.filter(
        (rec) =>
          rec.user?.employeeType &&
          rec.user.employeeType.toLowerCase() ===
            selectedEmployeeType.toLowerCase()
      );
    }

    if (selectedDepartment !== "all") {
      filtered = filtered.filter((rec) => {
        const deptVal = rec.user?.departmentName || (typeof rec.user?.department === 'object' ? rec.user?.department?.name : rec.user?.department) || rec.user?.departmentId;
        return deptVal === selectedDepartment;
      });
    }

    return filtered;
  }, [records, allUsers, selectedEmployeeType, selectedBranch, selectedDepartment]);

  useEffect(() => {
    calculateStats(statsBaseRecords);
  }, [statsBaseRecords]);

  
  
  
  const recordsPerPage = 50;
  const totalTablePages = Math.max(1, Math.ceil(filteredRecords.length / recordsPerPage));
  const visibleTablePage = Math.min(tablePage, totalTablePages);
  const rowOffset = (visibleTablePage - 1) * recordsPerPage;
  const visibleRecords = useMemo(
    () => filteredRecords.slice(rowOffset, rowOffset + recordsPerPage),
    [filteredRecords, rowOffset]
  );
  useEffect(() => { setTablePage(1); }, [filteredRecords]);

  const groupedByDate = useMemo(() => {
    if (!dateRangeMode) return null;
    
    return visibleRecords.reduce((acc, record) => {
      const dateKey = record.displayDate || (record.date ? getIndiaDateKey(record.date) : 'unknown');
      if (!acc[dateKey]) {
        acc[dateKey] = [];
      }
      acc[dateKey].push(record);
      return acc;
    }, {});
  }, [visibleRecords, dateRangeMode]);

  const formatTime = (timeStr) => {
    if (!timeStr) return "-";
    return new Date(timeStr).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  const getLoginTimeCategory = (inTime) => {
    if (!inTime) return "No Login";
    return "Assigned shift rules applied";
  };

  const formatExportDate = (dateStr) => {
    if (!dateStr) return "";
    const str = String(dateStr).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
      const [y, m, d] = str.split("-");
      return `${d}-${m}-${y}`;
    }
    const date = new Date(dateStr);
    if (isNaN(date.getTime())) return str;
    const d = String(date.getDate()).padStart(2, "0");
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const y = date.getFullYear();
    return `${d}-${m}-${y}`;
  };

  const handleEditRecord = (record) => {
    if (!canEditAttendance && !canDeleteAttendance) {
      showSnackbar("You don't have permission to edit attendance", "error");
      return;
    }
    setSelectedRecord(record);
    setEditModalOpen(true);
  };

  const handleAddRecord = () => {
    if (!canEditAttendance) {
      showSnackbar("You don't have permission to add attendance", "error");
      return;
    }
    setAddModalOpen(true);
  };

  const handleSaveRecord = async (recordId, updatedData) => {
    try {
      setLoading(true);
      let res;
      if (recordId.startsWith('absent_')) {
        const parts = recordId.split('_');
        const userId = parts[1];
        const date = parts[2];

        res = await axios.post('/attendance/manual', {
          user: userId,
          date: date,
          ...updatedData
        });
      } else {
        res = await axios.put(`/attendance/${recordId}`, updatedData);
      }
      
      const savedRecord = res.data?.data || res.data?.record || res.data;
      if (savedRecord && savedRecord._id) {
        setRecords(prev => prev.map(r => {
          if (r._id === recordId) return { ...r, ...savedRecord };
          if (recordId.startsWith('absent_')) {
            const [, uid, dt] = recordId.split('_');
            const rUid = r.user?._id || r.user?.id || r.user;
            const rDt = getIndiaDateKey(r.date);
            if (String(rUid) === String(uid) && rDt === dt) {
              return { ...r, ...savedRecord };
            }
          }
          return r;
        }));
      }

      showSnackbar("Attendance record saved successfully!", "success");
      
      if (dateRangeMode) {
        fetchAttendanceDataRange(selectedStartDate, selectedEndDate);
      } else {
        fetchAttendanceData(selectedDate);
      }
      return savedRecord;
    } catch (error) {
      console.error("Error saving attendance:", error);
      const serverMsg = error.response?.data?.message || error.message || "Failed to save attendance record";
      showSnackbar(serverMsg, "error");
      throw error;
    } finally {
      setLoading(false);
    }
  };

  const handleAddNewRecord = async (data) => {
    try {
      setLoading(true);
      const res = await axios.post('/attendance/manual', data);
      
      showSnackbar("Attendance record added successfully!", "success");
      
      if (dateRangeMode) {
        fetchAttendanceDataRange(selectedStartDate, selectedEndDate);
      } else {
        fetchAttendanceData(selectedDate);
      }
      return res.data;
    } catch (error) {
      console.error("Error adding attendance:", error);
      const serverMsg = error.response?.data?.message || error.message || "Failed to add attendance record";
      showSnackbar(serverMsg, "error");
      throw error;
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteRecord = async (recordId) => {
    if (!canDeleteAttendance) {
      showSnackbar("You don't have permission to delete attendance", "error");
      return;
    }
    try {
      setLoading(true);
      
      if (recordId.startsWith('absent_')) {
        showSnackbar("Cannot delete absent record - it doesn't exist in database", "warning");
        setEditModalOpen(false);
        return;
      }
      
      await axios.delete(`/attendance/${recordId}`);
      
      showSnackbar("Attendance record deleted successfully!", "success");
      
      if (dateRangeMode) {
        await fetchAttendanceDataRange(selectedStartDate, selectedEndDate);
      } else {
        await fetchAttendanceData(selectedDate);
      }
      
      setEditModalOpen(false);
    } catch (error) {
      console.error("Error deleting attendance:", error);
      showSnackbar(
        error.response?.data?.message || "Failed to delete attendance record",
        "error"
      );
    } finally {
      setLoading(false);
    }
  };

  const handleBulkStatusChange = async (status) => {
    if (selectedRecords.length === 0) {
      showSnackbar("Please select records to update", "warning");
      return;
    }

    try {
      setLoading(true);
      const promises = selectedRecords.map(recordId =>
        axios.put(`/attendance/${recordId}`, { status: status.toUpperCase() })
      );
      
      await Promise.all(promises);
      
      showSnackbar(`Updated ${selectedRecords.length} record(s) to ${status}`, "success");
      setSelectedRecords([]);
      setBulkEditMode(false);
      
      if (dateRangeMode) {
        fetchAttendanceDataRange(selectedStartDate, selectedEndDate);
      } else {
        fetchAttendanceData(selectedDate);
      }
    } catch (error) {
      console.error("Error in bulk update:", error);
      showSnackbar("Failed to update records", "error");
    } finally {
      setLoading(false);
    }
  };

  const toggleRecordSelection = (recordId) => {
    setSelectedRecords(prev =>
      prev.includes(recordId)
        ? prev.filter(id => id !== recordId)
        : [...prev, recordId]
    );
  };

  const selectAllRecords = () => {
    if (selectedRecords.length === filteredRecords.length) {
      setSelectedRecords([]);
    } else {
      setSelectedRecords(filteredRecords.map(record => record._id));
    }
  };

  const handleQuickEdit = () => {
    if (selectedRecords.length === 0) {
      showSnackbar("Please select records to edit", "warning");
      return;
    }
    setQuickEditModalOpen(true);
  };

  const handleQuickEditSave = () => {
    showSnackbar(`Updated ${selectedRecords.length} records`, "success");
    setSelectedRecords([]);
    setBulkEditMode(false);
    
    if (dateRangeMode) {
      fetchAttendanceDataRange(selectedStartDate, selectedEndDate);
    } else {
      fetchAttendanceData(selectedDate);
    }
  };

  
  const exportStats = useMemo(() => attendanceExportSummary(filteredRecords), [filteredRecords]);
  const reportPeriod = dateRangeMode ? `${selectedStartDate} to ${selectedEndDate}` : selectedDate;
  const reportFileName = dateRangeMode
    ? `attendance_report_${selectedStartDate}_to_${selectedEndDate}`
    : `attendance_report_${selectedDate}`;
  const reportSummary = [
    ['Total Records', exportStats.total],
    ['Present', exportStats.present],
    ['Late', exportStats.late],
    ['Half Day', exportStats.halfDay],
    ['Absent', exportStats.absent],
    ['Uninformed Leave', exportStats.uninformedLeave],
    ['Holiday', exportStats.holiday],
    ['Weekly Off', exportStats.weekend],
    ['Approved Leave', exportStats.leave],
    ['Overtime Records', exportStats.overtime],
    ['On Time', exportStats.onTime],
    [dateRangeMode ? 'Period' : 'Report Date', reportPeriod],
    ...(dateRangeMode ? [
      ['Total Days', dateRangeStats.totalDays],
      ['Avg Present %', `${dateRangeStats.averagePresent}%`],
      ['Avg Late %', `${dateRangeStats.averageLate}%`],
      ['Avg Uninformed Leave %', `${dateRangeStats.averageUninformedLeave}%`],
      ['Avg Holiday %', `${dateRangeStats.averageHoliday}%`],
      ['Best Day', dateRangeStats.bestDay || 'N/A'],
      ['Worst Day', dateRangeStats.worstDay || 'N/A'],
    ] : []),
  ];
  const downloadReport = (blob, extension) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${reportFileName}.${extension}`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const exportToPDF = async () => {
    if (!filteredRecords || filteredRecords.length === 0) {
      showSnackbar("No attendance records found to export", "error");
      return;
    }

    setExportMenuOpen(false);

    // Open tab synchronously on click to prevent browser popup blockers from blocking window.open
    const previewTab = typeof window !== 'undefined' ? window.open('', '_blank') : null;
    if (previewTab) {
      try {
        previewTab.document.write(`
          <!DOCTYPE html>
          <html>
            <head>
              <title>Preparing Attendance Report PDF...</title>
              <style>
                body {
                  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
                  display: flex; align-items: center; justify-content: center;
                  height: 100vh; margin: 0; background: #0f172a; color: #f8fafc;
                }
                .box { text-align: center; padding: 28px 36px; border-radius: 12px; background: #1e293b; border: 1px solid #334155; box-shadow: 0 10px 25px rgba(0,0,0,0.3); }
                .spinner { width: 42px; height: 42px; border: 4px solid #334155; border-top-color: #3b82f6; border-radius: 50%; animation: spin 0.8s linear infinite; margin: 0 auto 16px; }
                @keyframes spin { to { transform: rotate(360deg); } }
                h3 { margin: 0 0 8px; font-weight: 600; font-size: 18px; color: #ffffff; }
                p { margin: 0; font-size: 13.5px; color: #94a3b8; }
              </style>
            </head>
            <body>
              <div class="box">
                <div class="spinner"></div>
                <h3>Generating Attendance Report PDF</h3>
                <p>Formatting document & downloading...</p>
              </div>
            </body>
          </html>
        `);
      } catch (e) {
        console.warn("Could not write to preview tab:", e);
      }
    }

    setLoading(true);

    try {
      const { jsPDF, autoTable } = await loadPdfModules();

      const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a3" });
      const pageWidth = doc.internal.pageSize.getWidth();
      const pageHeight = doc.internal.pageSize.getHeight();
      const exportedAt = new Date();

      const deptName = selectedDepartment === "all" ? "All Departments" : selectedDepartment;

      // 1. Header Banner Background (Dark Slate)
      doc.setFillColor(15, 23, 42);
      doc.rect(0, 0, pageWidth, 74, "F");

      // Accent bottom line (Royal Blue)
      doc.setFillColor(37, 99, 235);
      doc.rect(0, 72, pageWidth, 2.5, "F");

      // Left Header text
      doc.setTextColor(56, 189, 248);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9.5);
      doc.text("CIIS NETWORK  •  HR OPERATIONS", 28, 24);

      doc.setTextColor(255, 255, 255);
      doc.setFontSize(16);
      doc.text("EMPLOYEE ATTENDANCE REPORT", 28, 44);

      doc.setTextColor(148, 163, 184);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      const metaLeft = `Department: ${deptName}   |   Filter: ${getStatusFilterLabel(statusFilter)}`;
      doc.text(metaLeft, 28, 60);

      // Right Header text
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9.5);
      doc.setTextColor(255, 255, 255);
      const datePeriodText = dateRangeMode
        ? `Period: ${formatExportDate(selectedStartDate)} - ${formatExportDate(selectedEndDate)}`
        : `Date: ${formatExportDate(selectedDate)}`;
      doc.text(datePeriodText, pageWidth - 28, 28, { align: "right" });

      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      doc.setTextColor(148, 163, 184);
      doc.text(`Exported: ${exportedAt.toLocaleString("en-IN")}   |   Total Records: ${filteredRecords.length}`, pageWidth - 28, 44, { align: "right" });

      // 2. Summary KPI Metric Cards (startY = 82)
      const kpis = [
        { label: "TOTAL RECORDS", value: exportStats.total, fill: [241, 245, 249], border: [203, 213, 225], text: [30, 41, 59] },
        { label: "PRESENT", value: exportStats.present, fill: [236, 253, 245], border: [167, 243, 208], text: [22, 101, 52] },
        { label: "LATE", value: exportStats.late, fill: [254, 243, 199], border: [253, 230, 138], text: [180, 83, 9] },
        { label: "HALF DAY", value: exportStats.halfDay, fill: [224, 242, 254], border: [186, 230, 253], text: [3, 105, 161] },
        { label: "ABSENT", value: exportStats.absent, fill: [254, 226, 226], border: [254, 202, 202], text: [185, 28, 28] },
        { label: "UNINFORMED", value: exportStats.uninformedLeave, fill: [255, 237, 213], border: [254, 215, 170], text: [194, 65, 12] },
        { label: "WEEKLY OFF", value: exportStats.weekend, fill: [241, 245, 249], border: [203, 213, 225], text: [71, 85, 105] },
        { label: "OVERTIME", value: exportStats.overtime, fill: [243, 232, 255], border: [233, 213, 255], text: [109, 40, 217] },
        { label: "HOLIDAY", value: exportStats.holiday, fill: [243, 232, 255], border: [233, 213, 255], text: [109, 40, 217] },
        { label: "APPROVED LEAVE", value: exportStats.leave, fill: [243, 232, 255], border: [233, 213, 255], text: [109, 40, 217] },
      ];

      const kpiMargin = 28;
      const kpiGap = 8;
      const totalKpiWidth = pageWidth - (kpiMargin * 2);
      const cardWidth = (totalKpiWidth - (kpis.length - 1) * kpiGap) / kpis.length;
      const cardHeight = 36;
      const cardY = 82;

      kpis.forEach((kpi, idx) => {
        const cx = kpiMargin + idx * (cardWidth + kpiGap);
        doc.setFillColor(kpi.fill[0], kpi.fill[1], kpi.fill[2]);
        doc.setDrawColor(kpi.border[0], kpi.border[1], kpi.border[2]);
        doc.roundedRect(cx, cardY, cardWidth, cardHeight, 4, 4, "FD");

        doc.setFont("helvetica", "bold");
        doc.setFontSize(12);
        doc.setTextColor(kpi.text[0], kpi.text[1], kpi.text[2]);
        doc.text(String(kpi.value || 0), cx + cardWidth / 2, cardY + 16, { align: "center" });

        doc.setFont("helvetica", "normal");
        doc.setFontSize(6.5);
        doc.setTextColor(100, 116, 139);
        doc.text(kpi.label, cx + cardWidth / 2, cardY + 28, { align: "center" });
      });

      const { headers, rows } = attendanceReportRows(filteredRecords, axios.defaults.baseURL);

      const runTable = typeof autoTable === 'function' ? autoTable : doc.autoTable;
      runTable(doc, {
        startY: 126,
        head: [headers],
        body: rows,
        theme: "grid",
        headStyles: {
          fillColor: [15, 23, 42],
          textColor: [255, 255, 255],
          fontStyle: "bold",
          fontSize: 7.5,
          halign: "center",
          valign: "middle",
          cellPadding: 4,
        },
        bodyStyles: {
          fontSize: 7.2,
          textColor: [30, 41, 59],
          valign: "middle",
          cellPadding: 3.5,
        },
        alternateRowStyles: {
          fillColor: [248, 250, 252],
        },
        horizontalPageBreak: true,
        horizontalPageBreakRepeat: [0, 1, 2],
        styles: { overflow: "linebreak" },
        columnStyles: Object.fromEntries(headers.map((header, index) => [
          index, { cellWidth: /Breaks|Schedule|Location|Photo|Map|Notes/.test(header) ? 160 : 85 },
        ])),
        didDrawCell: ({ section, column, cell }) => {
          if (section !== "body" || !/(Map|Photo)$/.test(headers[column.index]) || !cell.raw) return;
          doc.link(cell.x, cell.y, cell.width, cell.height, { url: cell.raw });
        },
        didDrawPage: (data) => {
          const currentPage = data.pageNumber;
          doc.setFontSize(7.5);
          doc.setTextColor(148, 163, 184);
          doc.setFont("helvetica", "normal");
          
          doc.setDrawColor(226, 232, 240);
          doc.line(28, pageHeight - 20, pageWidth - 28, pageHeight - 20);

          doc.text("CIIS Network  •  Confidential Employee Attendance Report", 28, pageHeight - 10);
          doc.text(`Page ${currentPage}`, pageWidth - 28, pageHeight - 10, { align: "right" });
        },
        margin: { left: 28, right: 28, bottom: 26 },
      });

      const fileName = `${reportFileName}.pdf`;

      const pdfBlob = doc.output("blob");
      const pdfUrl = URL.createObjectURL(pdfBlob);

      if (previewTab && !previewTab.closed) {
        previewTab.location.href = pdfUrl;
      } else {
        window.open(pdfUrl, "_blank");
      }

      doc.save(fileName);
      setTimeout(() => URL.revokeObjectURL(pdfUrl), 60000);

      showSnackbar("Attendance PDF exported and opened successfully!", "success");
    } catch (error) {
      console.error("PDF Export Error:", error);
      if (previewTab && !previewTab.closed) {
        previewTab.close();
      }
      showSnackbar("Failed to export PDF", "error");
    } finally {
      setLoading(false);
    }
  };

  const exportToImage = async () => {
    if (!filteredRecords.length) return showSnackbar("No attendance records found to export", "error");
    setExportMenuOpen(false);
    setLoading(true);
    try {
      const report = attendanceReportRows(filteredRecords, axios.defaults.baseURL);
      const { svg, width, height } = attendanceReportImage({
        ...report, title: "Employee Attendance Report", subtitle: reportPeriod, summaryRows: reportSummary,
      });
      const svgBlob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
      let png;
      // Keep within browser canvas limits for large date ranges.
      if (width <= 16384 && height <= 16384 && width * height <= 16777216) {
        const svgUrl = URL.createObjectURL(svgBlob);
        try {
          const image = new Image();
          image.src = svgUrl;
          await image.decode();
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          canvas.getContext("2d").drawImage(image, 0, 0);
          png = await new Promise(resolve => canvas.toBlob(resolve, "image/png"));
        } catch (error) {
          console.warn("Attendance PNG conversion failed", error);
        } finally {
          URL.revokeObjectURL(svgUrl);
        }
      }
      downloadReport(png || svgBlob, png ? "png" : "svg");
      showSnackbar("Attendance image exported successfully!", "success");
    } catch (error) {
      console.error("Attendance image export failed", error);
      showSnackbar("Failed to export attendance image", "error");
    } finally {
      setLoading(false);
    }
  };

  const exportToExcel = async () => {
    if (!filteredRecords.length) return showSnackbar("No attendance records found to export", "error");
    setExportMenuOpen(false);
    try {
      const XLSX = await loadXlsx();
      const data = filteredRecords.map(record => attendanceReportFields(record, axios.defaults.baseURL));
      const summary = reportSummary.map(([Date, Name]) => ({ Date, Name }));
      const headers = Object.keys(data[0]);
      const worksheet = XLSX.utils.json_to_sheet([...data, {}, { Date: "SUMMARY REPORT" }, ...summary], { header: headers });
      formatAttendanceWorksheet(worksheet, headers, data.length, XLSX.utils.encode_cell);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, "Attendance");
      XLSX.writeFile(workbook, `${reportFileName}.xlsx`);
      showSnackbar("Excel file exported successfully!", "success");
    } catch (error) {
      console.error("Attendance Excel export failed", error);
      showSnackbar("Failed to export attendance Excel", "error");
    }
  };

  const exportToCSV = () => {
    if (!filteredRecords.length) return showSnackbar("No attendance records found to export", "error");
    setExportMenuOpen(false);
    const { headers, rows } = attendanceReportRows(filteredRecords, axios.defaults.baseURL);
    const content = [
      headers.join(","),
      ...[...rows, [], ["SUMMARY REPORT"], ...reportSummary].map(row => row.map(attendanceCsvCell).join(",")),
    ].join("\r\n");
    downloadReport(new Blob(["\uFEFF", content], { type: "text/csv;charset=utf-8" }), "csv");
  };

  const normalizeRole = (role) => {
    if (!role) return 'Employee';
    const r = role.toLowerCase();
    if (r === 'hr') return 'HR Manager';
    if (r === 'admin') return 'Administrator';
    if (r === 'superadmin') return 'Super Admin';
    if (r === 'manager') return 'Team Manager';
    if (r === 'owner') return 'Company Owner';
    return role.charAt(0).toUpperCase() + role.slice(1);
  };

  const RoleBadge = () => {
    if (!currentUserRole) return null;
    
    let badgeClass = 'EmppAttendence-role-badge';
    let icon = <FiUsers size={12} />;
    
    const roleLower = currentUserRole.toLowerCase();
    if (roleLower === 'owner') {
      badgeClass += ' EmppAttendence-role-badge-owner';
      icon = <FiShield size={12} />;
    } else if (roleLower === 'admin') {
      badgeClass += ' EmppAttendence-role-badge-admin';
      icon = <FiShield size={12} />;
    } else if (roleLower === 'hr') {
      badgeClass += ' EmppAttendence-role-badge-hr';
    } else if (roleLower === 'manager') {
      badgeClass += ' EmppAttendence-role-badge-manager';
    }
    
    return (
      <span className={badgeClass}>
        {icon}
        {normalizeRole(currentUserRole)}
      </span>
    );
  };

  

  if (pageAccessReady && !canViewAllAttendance) {
    return (
      <div className="EmppAttendence-loading-container">
        <div className="EmppAttendence-access-denied">
          <FiLock size={24} />
          <h2>Access Denied</h2>
          <p>You do not have permission to view the Employee Attendance page.</p>
        </div>
      </div>
    );
  }

  
  return (
    <div className="EmppAttendence-employee-attendance">
      
      <div className="EmppAttendence-attendance-header">
        <div>
          <h1 className="EmppAttendence-attendance-title">Attendance Management</h1>
          <p className="EmppAttendence-attendance-subtitle">
            Monitor and manage employee attendance
            <RoleBadge />
            
          </p>
          <div className="EmppAttendence-timing-rules">
            <span className="EmppAttendence-rule-item"><FiCheckCircle /> Present: within assigned shift grace time</span>
            <span className="EmppAttendence-rule-item"><FiAlertTriangle /> Late: after grace and before half-day limit</span>
            <span className="EmppAttendence-rule-item"><FiAlertCircle /> Half Day: from assigned half-day limit</span>
            <span className="EmppAttendence-rule-item"><FiUserX /> No clock-in: Absent</span>
          </div>
          
          {dateRangeMode && (
            <div className="EmppAttendence-date-range-indicator">
              <FiRangeCalendar size={16} />
              <span>Viewing from <strong>{new Date(selectedStartDate).toLocaleDateString()}</strong> to <strong>{new Date(selectedEndDate).toLocaleDateString()}</strong></span>
            <button className="EmppAttendence-btn-icon-small" onClick={handleDateRangeClear} >
              <FiX size={14} />
            </button>
          </div>
          )}
          
          {bulkEditMode && selectedRecords.length > 0 && (
            <div className="EmppAttendence-bulk-actions-bar">
              <span className="EmppAttendence-bulk-selection-count">
                <FiUsers size={16} />
                {selectedRecords.length} record(s) selected
              </span>
              <div className="EmppAttendence-bulk-action-buttons">
                <button 
                  className="EmppAttendence-btn EmppAttendence-btn-outlined EmppAttendence-btn-sm"
                  onClick={() => handleBulkStatusChange('present')}
                  disabled={!canEditAttendance}
                >
                  Mark as Present
                </button>
                <button 
                  className="EmppAttendence-btn EmppAttendence-btn-outlined EmppAttendence-btn-sm"
                  onClick={() => handleBulkStatusChange('late')}
                  disabled={!canEditAttendance}
                >
                  Mark as Late
                </button>
                <button 
                  className="EmppAttendence-btn EmppAttendence-btn-outlined EmppAttendence-btn-sm"
                  onClick={() => handleBulkStatusChange('halfday')}
                  disabled={!canEditAttendance}
                >
                  Mark as Half Day
                </button>
                <button 
                  className="EmppAttendence-btn EmppAttendence-btn-outlined EmppAttendence-btn-sm"
                  onClick={() => handleBulkStatusChange('absent')}
                  disabled={!canEditAttendance}
                >
                  Mark as Absent
                </button>
                <button 
                  className="EmppAttendence-btn EmppAttendence-btn-outlined EmppAttendence-btn-sm"
                  onClick={() => handleBulkStatusChange('uninformedleave')}
                  disabled={!canEditAttendance}
                >
                  Mark as Uninformed Leave
                </button>
                <button 
                  className="EmppAttendence-btn EmppAttendence-btn-outlined EmppAttendence-btn-sm"
                  onClick={() => handleBulkStatusChange('holiday')}
                  disabled={!canEditAttendance}
                >
                  Mark as Holiday
                </button>
                <button 
                  className="EmppAttendence-btn EmppAttendence-btn-contained EmppAttendence-btn-sm"
                  onClick={handleQuickEdit}
                >
                  <FiEdit /> Quick Edit
                </button>
                <button 
                  className="EmppAttendence-btn EmppAttendence-btn-outlined EmppAttendence-btn-sm"
                  onClick={() => {
                    setSelectedRecords([]);
                    setBulkEditMode(false);
                  }}
                >
                  <FiX /> Cancel
                </button>
              </div>
            </div>
          )}
        </div>

        
        <div className="EmppAttendence-header-actions">
          <button
            className="EmppAttendence-date-chip"
            onClick={() => {
              fetchAdminOvertimeRequests();
              setShowOtAdminModal(true);
            }}
            title="Manage Employee Overtime Requests"
            style={{
              marginRight: '8px',
              background: pendingAdminOtCount > 0 ? '#fff7ed' : '#ffffff',
              color: pendingAdminOtCount > 0 ? '#c2410c' : '#334155',
              border: pendingAdminOtCount > 0 ? '1.5px solid #fdba74' : '1px solid #cbd5e1',
              fontWeight: 600,
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              boxShadow: pendingAdminOtCount > 0 ? '0 2px 8px rgba(234, 88, 12, 0.15)' : 'none',
              transition: 'all 0.2s ease'
            }}
          >
            <FiClock size={16} color={pendingAdminOtCount > 0 ? '#ea580c' : '#64748b'} />
            <span>Overtime Requests</span>
            {pendingAdminOtCount > 0 && (
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  minWidth: '22px',
                  height: '22px',
                  padding: '0 6px',
                  borderRadius: '9999px',
                  background: 'linear-gradient(135deg, #ea580c, #dc2626)',
                  color: '#ffffff',
                  fontSize: '12px',
                  fontWeight: 700,
                  lineHeight: 1,
                  boxShadow: '0 2px 4px rgba(220, 38, 38, 0.3)',
                  animation: 'pulse 2s infinite'
                }}
              >
                {pendingAdminOtCount}
              </span>
            )}
          </button>

          <button
            className="EmppAttendence-date-chip"
            onClick={handleAddRecord}
            title="Add Attendance Record"
            style={{
              marginRight: '8px',
              background: '#2563eb',
              color: '#ffffff',
              border: '1px solid #2563eb',
              fontWeight: 600
            }}
            disabled={!canEditAttendance}
          >
            <FiPlus size={16} />
            <span>Add Attendance</span>
          </button>

          
          <div className="EmppAttendence-export-container" ref={exportMenuRef}>
            <button
              className="EmppAttendence-date-chip"
              onClick={() => setExportMenuOpen(!exportMenuOpen)}
              title="Export Report"
              disabled={loading || attendanceLoading}
              style={{
                background: '#ffffff',
                color: '#334155',
                border: '1px solid #cbd5e1',
                fontWeight: 600
              }}
            >
              <FiDownload size={16} />
              <span>Export</span>
            </button>

            {exportMenuOpen && (
              <div className="EmppAttendence-export-dropdown">
                <button className="EmppAttendence-export-option" onClick={exportToExcel}>
                  <FiFileText size={16} />
                  <span>Export as Excel (XLSX)</span>
                </button>

                <button className="EmppAttendence-export-option" onClick={exportToCSV}>
                  <FiFileText size={16} />
                  <span>Export as CSV</span>
                </button>

                <button className="EmppAttendence-export-option" onClick={exportToPDF}>
                  <FiFileText size={16} />
                  <span>Export as PDF</span>
                </button>

                <button className="EmppAttendence-export-option" onClick={exportToImage}>
                  <FiImage size={16} />
                  <span>Export as Image</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>


      
      <div className="EmppAttendence-filter-section">
        <div className="EmppAttendence-filter-header">
          <FiFilter size={20} color="#1976d2" />
          <h3>Filters & Search</h3>
        </div>
        
        <div className="EmppAttendence-filter-grid">
          
          <div className="EmppAttendence-filter-group EmppAttendence-full-width">
            <label className="EmppAttendence-filter-label">Date Range</label>
            <DateRangeFilter
              startDate={selectedStartDate}
              endDate={selectedEndDate}
              onStartDateChange={setSelectedStartDate}
              onEndDateChange={setSelectedEndDate}
              onApply={handleDateRangeApply}
              onClear={handleDateRangeClear}
            />
          </div>
          
          <div className="EmppAttendence-filter-group">
            <label className="EmppAttendence-filter-label">Branch</label>
            <BranchFilter
              selected={selectedBranch}
              onChange={(branchId) => {
                setSelectedBranch(branchId);
                if (branchId !== 'all') setSelectedDepartment('all');
              }}
              branches={branches}
            />
          </div>

          <div className="EmppAttendence-filter-group">
            <label className="EmppAttendence-filter-label">Department</label>
            <DepartmentFilter
              selected={selectedDepartment}
              onChange={setSelectedDepartment}
              departments={selectedBranch === 'all' ? departments : departments.filter(department => {
                const branch = department.branch || department.branchId;
                const branchId = typeof branch === 'object' ? (branch?._id || branch?.id) : branch;
                return !branchId || String(branchId) === String(selectedBranch);
              })}
            />
          </div>

          <div className="EmppAttendence-filter-group">
            <label className="EmppAttendence-filter-label">Status</label>
            <StatusFilter
              selected={statusFilter}
              onChange={setStatusFilter}
            />
          </div>
          
          <div className="EmppAttendence-filter-group">
            <label className="EmppAttendence-filter-label">Search</label>
            <div style={{ position: 'relative' }}>
              <FiSearch 
                size={18} 
                style={{
                  position: 'absolute',
                  left: '12px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: '#666'
                }}
              />
              <input
                type="text"
                className="EmppAttendence-filter-input"
                placeholder="Search by name, email, department or status..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                style={{ paddingLeft: '40px' }}
              />
            </div>
          </div>
          
          <div className="EmppAttendence-filter-actions">
            <button 
              className="EmppAttendence-btn EmppAttendence-btn-outlined"
              onClick={clearFilters}
              disabled={loading}
            >
              Reset Filters
            </button>
            <button 
              className="EmppAttendence-btn EmppAttendence-btn-outlined"
              onClick={() => dateRangeMode 
                ? fetchAttendanceDataRange(selectedStartDate, selectedEndDate)
                : fetchAttendanceData(selectedDate)
              }
              disabled={loading || attendanceLoading}
            >
              {attendanceLoading ? <FiRefreshCw className="EmppAttendence-spin" /> : 'Refresh'}
            </button>
          </div>
        </div>
      </div>

      {/* Breaks: who is on one now, and the break policy per company / branch / department / shift */}
      <BreakAdminPanel />

      {/* Weekly off: approve day changes, and set each employee's day */}
      <WeekOffAdminPanel />

      <div className="EmppAttendence-stats-container">
        {[
          { 
            label: "Total Employees", 
            filterValue: "all",
            count: stats.total, 
            icon: <FiUsers />,
            description: dateRangeMode ? `Across ${dateRangeStats.totalDays} days` : "Total tracked employees",
            statClass: "EmppAttendence-stat-card-primary",
            iconClass: "EmppAttendence-stat-icon-primary"
          },
          { 
            label: "Present", 
            filterValue: "present",
            count: stats.present, 
            icon: <FiCheckCircle />,
            description: dateRangeMode
              ? `Avg: ${dateRangeStats.averagePresent}%`
              : `${stats.onTime} On Time · ${stats.late} Late${stats.halfDay > 0 ? ` · ${stats.halfDay} Half` : ""}`,
            statClass: "EmppAttendence-stat-card-success",
            iconClass: "EmppAttendence-stat-icon-success"
          },
          { 
            label: "Late", 
            filterValue: "late",
            count: stats.late, 
            icon: <FiClock />,
            description: dateRangeMode ? `Avg: ${dateRangeStats.averageLate}%` : "Based on assigned shift",
            statClass: "EmppAttendence-stat-card-warning",
            iconClass: "EmppAttendence-stat-icon-warning"
          },
          { 
            label: "Half Day", 
            filterValue: "halfday",
            count: stats.halfDay, 
            icon: <FiAlertCircle />,
            description: dateRangeMode ? `Avg: ${dateRangeStats.averageHalfDay}%` : "Based on assigned shift",
            statClass: "EmppAttendence-stat-card-info",
            iconClass: "EmppAttendence-stat-icon-info"
          },
          { 
            label: "Absent", 
            filterValue: "absent",
            count: stats.absent, 
            icon: <FiUserX />,
            description: dateRangeMode ? `Avg: ${dateRangeStats.averageAbsent}%` : "No login recorded",
            statClass: "EmppAttendence-stat-card-error",
            iconClass: "EmppAttendence-stat-icon-error"
          },
          { 
            label: "Uninformed Leave", 
            filterValue: "uninformedleave",
            count: stats.uninformedLeave, 
            icon: <FiAlertTriangle />,
            description: dateRangeMode ? `Avg: ${dateRangeStats.averageUninformedLeave}%` : "Payroll deduction",
            statClass: "EmppAttendence-stat-card-error",
            iconClass: "EmppAttendence-stat-icon-error"
          },
          { 
            label: "Holiday", 
            filterValue: "holiday",
            count: stats.holiday, 
            icon: <FiCalendar />,
            description: dateRangeMode ? `Avg: ${dateRangeStats.averageHoliday}%` : "Paid day",
            statClass: "EmppAttendence-stat-card-info",
            iconClass: "EmppAttendence-stat-icon-info"
          },
          { 
            label: "On Time", 
            filterValue: "ontime",
            count: stats.onTime, 
            icon: <FiUserCheck />,
            description: "Within assigned grace time",
            statClass: "EmppAttendence-stat-card-secondary",
            iconClass: "EmppAttendence-stat-icon-secondary"
          },
          { 
            label: "On Leave", 
            filterValue: "leave",
            count: stats.leave, 
            icon: <FiCalendar />,
            description: "Approved leave",
            statClass: "EmppAttendence-stat-card-info",
            iconClass: "EmppAttendence-stat-icon-info"
          },
          { 
            label: "Weekly Off", 
            filterValue: "weekend",
            count: stats.weekend, 
            icon: <FiCalendar />,
            description: "Scheduled weekly off",
            statClass: "EmppAttendence-stat-card-secondary",
            iconClass: "EmppAttendence-stat-icon-secondary"
          },
        ]
          .filter(stat =>
            stat.count > 0 ||
            ["all", "present", "late", "halfday", "absent", "ontime", "weekend"].includes(stat.filterValue) ||
            statusFilter === stat.filterValue
          )
          .map((stat) => (
            <div 
              key={stat.label}
              className={`EmppAttendence-stat-card ${stat.statClass} ${statusFilter === stat.filterValue ? 'EmppAttendence-stat-card-active' : ''}`}
              onClick={() =>
                setStatusFilter((prev) =>
                  prev === stat.filterValue ? "all" : stat.filterValue
                )
              }
              style={{ cursor: 'pointer' }}
            >
              <div className="EmppAttendence-stat-content">
                <div className={`EmppAttendence-stat-icon ${stat.iconClass}`}>
                  {stat.icon}
                </div>
                <div className="EmppAttendence-stat-info">
                  <div className="EmppAttendence-stat-value">{stat.count}</div>
                  <div className="EmppAttendence-stat-label">{stat.label}</div>
                  <div className="EmppAttendence-stat-description">{stat.description}</div>
                </div>
              </div>
            </div>
          ))}
      </div>

      
      {dateRangeMode && (
        <div className="EmppAttendence-date-range-summary">
          <div className="EmppAttendence-summary-cards">
            <div className="EmppAttendence-summary-card">
              <div className="EmppAttendence-summary-card-icon">📊</div>
              <div className="EmppAttendence-summary-card-content">
                <span className="EmppAttendence-summary-card-label">Total Days</span>
                <span className="EmppAttendence-summary-card-value">{dateRangeStats.totalDays}</span>
              </div>
            </div>
            <div className="EmppAttendence-summary-card">
              <div className="EmppAttendence-summary-card-icon">📈</div>
              <div className="EmppAttendence-summary-card-content">
                <span className="EmppAttendence-summary-card-label">Best Day</span>
                <span className="EmppAttendence-summary-card-value">
                  {dateRangeStats.bestDay ? new Date(dateRangeStats.bestDay).toLocaleDateString() : 'N/A'}
                </span>
              </div>
            </div>
            <div className="EmppAttendence-summary-card">
              <div className="EmppAttendence-summary-card-icon">📉</div>
              <div className="EmppAttendence-summary-card-content">
                <span className="EmppAttendence-summary-card-label">Worst Day</span>
                <span className="EmppAttendence-summary-card-value">
                  {dateRangeStats.worstDay ? new Date(dateRangeStats.worstDay).toLocaleDateString() : 'N/A'}
                </span>
              </div>
            </div>
            <div className="EmppAttendence-summary-card">
              <div className="EmppAttendence-summary-card-icon">✅</div>
              <div className="EmppAttendence-summary-card-content">
                <span className="EmppAttendence-summary-card-label">Total Present</span>
                <span className="EmppAttendence-summary-card-value">{dateRangeStats.totalPresent}</span>
              </div>
            </div>
          </div>
        </div>
      )}

      
      <div className="EmppAttendence-attendance-table-container" ref={tableRef}>
        <div className="EmppAttendence-table-header">
          <div>
            <h3 className="EmppAttendence-table-title">
              {dateRangeMode ? 'Attendance Records by Date' : 'Attendance Records by Department'}
            </h3>
            <div className="EmppAttendence-table-count">
              {attendanceLoading ? 'Loading records •' : `${filteredRecords.length} ${filteredRecords.length === 1 ? 'record' : 'records'} found •`}
              <span style={{ marginLeft: '8px', fontWeight: 'bold' }}>
                {dateRangeMode 
                  ? `Period: ${new Date(selectedStartDate).toLocaleDateString()} - ${new Date(selectedEndDate).toLocaleDateString()}`
                  : `Date: ${formatExportDate(selectedDate)}`
                }
              </span>
              <span style={{ marginLeft: '16px', color: '#666' }}>
                Showing: {getStatusFilterLabel(statusFilter)}
              </span>
            </div>
          </div>
          
          {bulkEditMode && (
            <div className="EmppAttendence-bulk-select-all">
              <input
                type="checkbox"
                checked={selectedRecords.length === filteredRecords.length && filteredRecords.length > 0}
                onChange={selectAllRecords}
              />
              <span>Select All ({selectedRecords.length} selected)</span>
            </div>
          )}
        </div>
        
        <div style={{ overflowX: 'auto' }}>
          <table className="EmppAttendence-attendance-table" aria-busy={attendanceLoading}>
            <thead>
              <tr>
                {bulkEditMode && <th style={{ width: '50px' }}></th>}
                {dateRangeMode && <th className="EmppAttendence-col-date">Date</th>}
                <th className="EmppAttendence-col-employee">Employee</th>
                <th className="EmppAttendence-col-department">Department</th>
                <th className="EmppAttendence-col-type">Type</th>
                <th className="EmppAttendence-col-shift">Shift</th>
                {!dateRangeMode && <th className="EmppAttendence-col-date">Date</th>}
                <th className="EmppAttendence-col-checkin">Check In</th>
                <th className="EmppAttendence-col-checkout">Check Out</th>
                <th className="EmppAttendence-col-hours">Hours</th>
                <th className="EmppAttendence-col-break">Break</th>
                <th className="EmppAttendence-col-login">Login Time</th>
                <th className="EmppAttendence-col-status">Status</th>
                <th className="EmppAttendence-col-late">Late By</th>
                {!bulkEditMode && <th className="EmppAttendence-col-actions">Actions</th>}
              </tr>
            </thead>

            <tbody>
              {attendanceLoading ? (
                <tr>
                  <td colSpan={13}>
                    <div role="status" className="EmppAttendence-empty-state">Loading attendance records…</div>
                  </td>
                </tr>
              ) : visibleRecords.length ? (
                dateRangeMode ? (
                  
                  Object.entries(groupedByDate || {}).sort(([dateA], [dateB]) => dateA.localeCompare(dateB)).map(([date, dateRecords]) => (
                    <React.Fragment key={date}>
                      
                      <tr className="EmppAttendence-date-header">
                        <td colSpan={bulkEditMode ? 14 : 13}>
                          <div className="EmppAttendence-date-title">
                            <FiCalendar size={18} />
                            <strong>{new Date(date).toLocaleDateString("en-US", {
                              weekday: "long",
                              year: "numeric",
                              month: "long",
                              day: "numeric"
                            })}</strong>
                            <span className="EmppAttendence-date-count">
                              ({dateRecords.length} employees)
                            </span>
                          </div>
                        </td>
                      </tr>
                      
                      
                      {dateRecords.map((rec) => (
                        <tr key={`${rec._id}_${date}`} className={getRowClass(rec.status)}>
                          {bulkEditMode && (
                            <td>
                              <input
                                type="checkbox"
                                checked={selectedRecords.includes(rec._id)}
                                onChange={() => toggleRecordSelection(rec._id)}
                              />
                            </td>
                          )}
                          
                          {dateRangeMode && (
                            <td className="EmppAttendence-col-date">
                              <div className="EmppAttendence-date-badge">
                                {new Date(date).toLocaleDateString("en-US", {
                                  month: "short",
                                  day: "numeric"
                                })}
                              </div>
                            </td>
                          )}

                          <td className="EmppAttendence-col-employee">
                            <div className="EmppAttendence-employee-info">
                              <div className="EmppAttendence-employee-avatar">
                                {getInitials(rec.user?.name)}
                              </div>
                              <div className="EmppAttendence-employee-details">
                                <div className="EmppAttendence-employee-name">
                                  {rec.user?.name || "N/A"}
                                </div>
                                <div className="EmppAttendence-employee-email">
                                  {rec.user?.email || "N/A"}
                                </div>
                              </div>
                            </div>
                            {(rec.inTime || rec.outTime) && (
                              <details className="EmppAttendence-mobile-punch-details">
                                <summary>Punch details</summary>
                                <AttendancePunchDetails record={rec} compact />
                              </details>
                            )}
                          </td>

                          <td className="EmppAttendence-col-department">
                            <span className="EmppAttendence-department-chip">
                              {rec.user?.departmentName || 
                               (typeof rec.user?.department === 'object' ? rec.user?.department?.name : rec.user?.department) || 
                               (rec.user?.departmentId && departmentsMap[rec.user.departmentId]) || 
                               'Unassigned'}
                            </span>
                          </td>

                          <td className="EmppAttendence-col-type">
                            <span className={`EmppAttendence-type-chip ${getEmployeeTypeClass(rec.user?.employeeType)}`}>
                              {rec.user?.employeeType?.toUpperCase() || "N/A"}
                            </span>
                          </td>

                          <td className="EmppAttendence-col-shift">
                            <span className="EmppAttendence-time-chip">
                              {getShiftLabel(rec)}
                            </span>
                          </td>

                          {!dateRangeMode && (
                            <td className="EmppAttendence-col-date">
                              <div style={{ fontWeight: 500, fontSize: '0.9rem' }}>
                                {formatDate(rec.date)}
                              </div>
                            </td>
                          )}

                          <td className="EmppAttendence-col-checkin">
                            <div style={{ fontWeight: 500 }}>
                              {formatTime(rec.inTime)}
                            </div>
                            <AttendancePunch record={rec} direction="in" />
                          </td>

                          <td className="EmppAttendence-col-checkout">
                            <div style={{ fontWeight: 500 }}>
                              {formatTime(rec.outTime)}
                            </div>
                            {rec.outTime && (
                              <div style={{ fontSize: '0.76rem', color: rec.clockOutMode === 'AUTO' ? '#b45309' : '#2563eb', marginTop: '3px' }}>
                                {getClockOutModeLabel(rec)}
                              </div>
                            )}
                            <AttendancePunch record={rec} direction="out" />
                          </td>

                          <td className="EmppAttendence-col-hours">
                            {(() => {
                              const normStat = normalizeAttendanceStatus(rec.status);
                              const isNonWorking = ['absent', 'uninformedleave', 'leave', 'weekend', 'holiday'].includes(normStat);
                              const noHours = !rec.inTime || !rec.totalHours || rec.totalHours <= 0 || !rec.hoursWorked || rec.hoursWorked === "00:00:00";
                              if (isNonWorking || noHours) {
                                return <span style={{ color: '#94a3b8' }}>—</span>;
                              }
                              return (
                                <span className={`EmppAttendence-time-chip ${
                                  rec.totalHours >= 9
                                    ? 'EmppAttendence-time-full'
                                    : rec.totalHours >= 5
                                    ? 'EmppAttendence-time-half'
                                    : 'EmppAttendence-time-low'
                                }`}>
                                  {rec.hoursWorked}
                                </span>
                              );
                            })()}
                          </td>

                          <td className="EmppAttendence-col-break" title={rec.grossTime && rec.grossTime !== '00:00:00' ? `Gross ${rec.grossTime}` : undefined}>
                            <div style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'flex-start', gap: 2 }}>
                              <span>{formatBreakLabel(rec.breakMinutes)}</span>
                              <AttendanceBreaks record={rec} compact />
                            </div>
                          </td>

                          <td className="EmppAttendence-col-login">
                            <div className="EmppAttendence-login-time-info">
                              {getLoginTimeCategory(rec.inTime)}
                            </div>
                          </td>

                          <td className="EmppAttendence-col-status">
                            {(() => {
                              const hasApprovedOt = Boolean(rec.hasOvertimeApproved);
                              const hasOtDuration = Boolean(rec.overTime && rec.overTime !== "00:00:00");
                              const isPresentWithOt = (String(rec.status).toUpperCase().includes("PRESENT") || String(rec.status).toUpperCase().includes("LATE")) && hasApprovedOt && hasOtDuration;
                              return (
                                <>
                                  <span className={`EmppAttendence-status-chip ${isPresentWithOt ? 'EmppAttendence-status-present-ot' : getStatusClass(rec.status)}`}>
                                    {isPresentWithOt ? "Present + Overtime" : formatStatusLabel(rec.status)}
                                  </span>
                                  {hasApprovedOt && hasOtDuration && (
                                    <div style={{ fontSize: "0.72rem", color: "#7c3aed", fontWeight: 700, marginTop: "2px" }}>
                                      OT: {rec.overTime}
                                    </div>
                                  )}
                                  <div className="EmppAttendence-status-explanation">
                                    {getStatusExplanation(rec.status)}
                                  </div>
                                </>
                              );
                            })()}
                          </td>

                          <td className="EmppAttendence-col-late">
                            {rec.lateBy && rec.lateBy !== "00:00:00" && rec.lateBy !== "-" ? (
                              <span className="EmppAttendence-late-chip">
                                {rec.lateBy}
                              </span>
                            ) : (
                              <span style={{ color: '#94a3b8' }}>—</span>
                            )}
                          </td>

                          {!bulkEditMode && (
                            <td className="EmppAttendence-col-actions">
                              <div className="EmppAttendence-action-buttons">
                                <button
                                  className="EmppAttendence-view-month-btn"
                                  onClick={() => openMonthlyAttendance(rec)}
                                  title="View Current Month Attendance"
                                >
                                  <FiCalendar size={15} />
                                  <span>Monthly Attendance</span>
                                </button>
                                <button
                                  className="EmppAttendence-btn-icon EmppAttendence-edit-btn"
                                  onClick={() => handleEditRecord(rec)}
                                  title="Edit Attendance"
                                  disabled={!canEditAttendance}
                                >
                                  <FiEdit size={16} />
                                </button>
                              </div>
                            </td>
                          )}
                        </tr>
                      ))}
                    </React.Fragment>
                  ))
                ) : (
                  
                  Object.entries(
                    visibleRecords.reduce((acc, rec) => {
                      const dept = rec.user?.departmentName || (typeof rec.user?.department === 'object' ? rec.user?.department?.name : rec.user?.department) || (rec.user?.departmentId && departmentsMap[rec.user.departmentId]) || 'Unassigned';
                      if (!acc[dept]) acc[dept] = [];
                      acc[dept].push(rec);
                      return acc;
                    }, {})
                  ).map(([department, deptRecords]) => (
                    <React.Fragment key={department}>
                      
                      <tr className="EmppAttendence-department-header">
                        <td colSpan={bulkEditMode ? 14 : 13}>
                          <div className="EmppAttendence-department-title">
                            <FiUsers size={18} />
                            <strong>{department} Department</strong>
                            <span className="EmppAttendence-department-count">
                              ({deptRecords.length} employees)
                            </span>
                          </div>
                        </td>
                      </tr>

                      
                      {deptRecords.map((rec) => (
                        <tr key={rec._id} className={getRowClass(rec.status)}>
                          {bulkEditMode && (
                            <td>
                              <input
                                type="checkbox"
                                checked={selectedRecords.includes(rec._id)}
                                onChange={() => toggleRecordSelection(rec._id)}
                              />
                            </td>
                          )}

                          <td className="EmppAttendence-col-employee">
                            <div className="EmppAttendence-employee-info">
                              <div className="EmppAttendence-employee-avatar">
                                {getInitials(rec.user?.name)}
                              </div>
                              <div className="EmppAttendence-employee-details">
                                <div className="EmppAttendence-employee-name">
                                  {rec.user?.name || "N/A"}
                                </div>
                                <div className="EmppAttendence-employee-email">
                                  {rec.user?.email || "N/A"}
                                </div>
                              </div>
                            </div>
                            {(rec.inTime || rec.outTime) && (
                              <details className="EmppAttendence-mobile-punch-details">
                                <summary>Punch details</summary>
                                <AttendancePunchDetails record={rec} compact />
                              </details>
                            )}
                          </td>

                          <td className="EmppAttendence-col-department">
                            <span className="EmppAttendence-department-chip">
                              {rec.user?.departmentName || 
                               (typeof rec.user?.department === 'object' ? rec.user?.department?.name : rec.user?.department) || 
                               (rec.user?.departmentId && departmentsMap[rec.user.departmentId]) || 
                               'Unassigned'}
                            </span>
                          </td>

                          <td className="EmppAttendence-col-type">
                            <span className={`EmppAttendence-type-chip ${getEmployeeTypeClass(rec.user?.employeeType)}`}>
                              {rec.user?.employeeType?.toUpperCase() || "N/A"}
                            </span>
                          </td>

                          <td className="EmppAttendence-col-shift">
                            <span className="EmppAttendence-time-chip">
                              {getShiftLabel(rec)}
                            </span>
                          </td>

                          <td className="EmppAttendence-col-date">
                            <div style={{ fontWeight: 500, fontSize: '0.9rem' }}>
                              {formatDate(rec.date)}
                            </div>
                          </td>

                          <td className="EmppAttendence-col-checkin">
                            <div style={{ fontWeight: 500 }}>
                              {formatTime(rec.inTime)}
                            </div>
                            <AttendancePunch record={rec} direction="in" />
                          </td>

                          <td className="EmppAttendence-col-checkout">
                            <div style={{ fontWeight: 500 }}>
                              {formatTime(rec.outTime)}
                            </div>
                            {rec.outTime && (
                              <div style={{ fontSize: '0.76rem', color: rec.clockOutMode === 'AUTO' ? '#b45309' : '#2563eb', marginTop: '3px' }}>
                                {getClockOutModeLabel(rec)}
                              </div>
                            )}
                            <AttendancePunch record={rec} direction="out" />
                          </td>

                          <td className="EmppAttendence-col-hours">
                            {(() => {
                              const normStat = normalizeAttendanceStatus(rec.status);
                              const isNonWorking = ['absent', 'uninformedleave', 'leave', 'weekend', 'holiday'].includes(normStat);
                              const noHours = !rec.inTime || !rec.totalHours || rec.totalHours <= 0 || !rec.hoursWorked || rec.hoursWorked === "00:00:00";
                              if (isNonWorking || noHours) {
                                return <span style={{ color: '#94a3b8' }}>—</span>;
                              }
                              return (
                                <span className={`EmppAttendence-time-chip ${
                                  rec.totalHours >= 9
                                    ? 'EmppAttendence-time-full'
                                    : rec.totalHours >= 5
                                    ? 'EmppAttendence-time-half'
                                    : 'EmppAttendence-time-low'
                                }`}>
                                  {rec.hoursWorked}
                                </span>
                              );
                            })()}
                          </td>

                          <td className="EmppAttendence-col-break" title={rec.grossTime && rec.grossTime !== '00:00:00' ? `Gross ${rec.grossTime}` : undefined}>
                            <div style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'flex-start', gap: 2 }}>
                              <span>{formatBreakLabel(rec.breakMinutes)}</span>
                              <AttendanceBreaks record={rec} compact />
                            </div>
                          </td>

                          <td className="EmppAttendence-col-login">
                            <div className="EmppAttendence-login-time-info">
                              {getLoginTimeCategory(rec.inTime)}
                            </div>
                          </td>

                          <td className="EmppAttendence-col-status">
                            {(() => {
                              const hasApprovedOt = Boolean(rec.hasOvertimeApproved);
                              const hasOtDuration = Boolean(rec.overTime && rec.overTime !== "00:00:00");
                              const isPresentWithOt = (String(rec.status).toUpperCase().includes("PRESENT") || String(rec.status).toUpperCase().includes("LATE")) && hasApprovedOt && hasOtDuration;
                              return (
                                <>
                                  <span className={`EmppAttendence-status-chip ${isPresentWithOt ? 'EmppAttendence-status-present-ot' : getStatusClass(rec.status)}`}>
                                    {isPresentWithOt ? "Present + Overtime" : formatStatusLabel(rec.status)}
                                  </span>
                                  {hasApprovedOt && hasOtDuration && (
                                    <div style={{ fontSize: "0.72rem", color: "#7c3aed", fontWeight: 700, marginTop: "2px" }}>
                                      OT: {rec.overTime}
                                    </div>
                                  )}
                                  <div className="EmppAttendence-status-explanation">
                                    {getStatusExplanation(rec.status)}
                                  </div>
                                </>
                              );
                            })()}
                          </td>

                          <td className="EmppAttendence-col-late">
                            {rec.lateBy && rec.lateBy !== "00:00:00" && rec.lateBy !== "-" ? (
                              <span className="EmppAttendence-late-chip">
                                {rec.lateBy}
                              </span>
                            ) : (
                              <span style={{ color: '#94a3b8' }}>—</span>
                            )}
                          </td>

                          {!bulkEditMode && (
                            <td className="EmppAttendence-col-actions">
                              <div className="EmppAttendence-action-buttons">
                                <button
                                  className="EmppAttendence-view-month-btn"
                                  onClick={() => openMonthlyAttendance(rec)}
                                  title="View Current Month Attendance"
                                >
                                  <FiCalendar size={15} />
                                  <span>Monthly Attendance</span>
                                </button>
                                <button
                                  className="EmppAttendence-btn-icon EmppAttendence-edit-btn"
                                  onClick={() => handleEditRecord(rec)}
                                  title="Edit Attendance"
                                  disabled={!canEditAttendance}
                                >
                                  <FiEdit size={16} />
                                </button>
                              </div>
                            </td>
                          )}
                        </tr>
                      ))}
                    </React.Fragment>
                  ))
                )
              ) : (
                <tr>
                  <td colSpan={bulkEditMode ? (dateRangeMode ? 14 : 13) : (dateRangeMode ? 13 : 12)}>
                    <div className="EmppAttendence-empty-state">
                      <div className="EmppAttendence-empty-state-icon">
                        <FiCalendar size={48} />
                      </div>
                      <h4 className="EmppAttendence-empty-state-title">No Records Found</h4>
                      <p className="EmppAttendence-empty-state-text">
                        Try adjusting your filters or add a new attendance record
                      </p>
                      <button
                        className="EmppAttendence-btn EmppAttendence-btn-contained"
                        onClick={handleAddRecord}
                        disabled={!canEditAttendance}
                      >
                        Add Attendance
                      </button>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {!attendanceLoading && totalTablePages > 1 && (
          <nav aria-label="Attendance pages" className="EmppAttendence-table-header">
            <span>Showing {rowOffset + 1}–{Math.min(rowOffset + recordsPerPage, filteredRecords.length)} of {filteredRecords.length}</span>
            <div>
              <button type="button" className="EmppAttendence-date-chip" disabled={visibleTablePage <= 1}
                onClick={() => setTablePage(visibleTablePage - 1)}>Previous</button>
              {' '}
              <button type="button" className="EmppAttendence-date-chip" disabled={visibleTablePage >= totalTablePages}
                onClick={() => setTablePage(visibleTablePage + 1)}>Next</button>
            </div>
          </nav>
        )}
      </div>

      
      <div className="EmppAttendence-summary-grid">
        {stats.total > 0 && (
          <div className="EmppAttendence-summary-item">
            <span className="EmppAttendence-summary-label">Total Employees:</span>
            <span className="EmppAttendence-summary-value">{stats.total}</span>
          </div>
        )}

        {(stats.present + stats.late + stats.halfDay) > 0 && (
          <div className="EmppAttendence-summary-item">
            <span className="EmppAttendence-summary-label">Attendance Rate:</span>
            <span className="EmppAttendence-summary-value">
              {((stats.present + stats.late + stats.halfDay) / stats.total * 100).toFixed(1)}%
            </span>
          </div>
        )}

        {stats.onTime > 0 && (
          <div className="EmppAttendence-summary-item">
            <span className="EmppAttendence-summary-label">On Time Rate:</span>
            <span className="EmppAttendence-summary-value">
              {(stats.onTime / stats.total * 100).toFixed(1)}%
            </span>
          </div>
        )}

        {stats.late > 0 && (
          <div className="EmppAttendence-summary-item">
            <span className="EmppAttendence-summary-label">Late Rate:</span>
            <span className="EmppAttendence-summary-value">
              {(stats.late / stats.total * 100).toFixed(1)}%
            </span>
          </div>
        )}
      </div>

      
      {editModalOpen && (
        <EditAttendanceModal
          record={selectedRecord}
          onClose={() => {
            setEditModalOpen(false);
            setSelectedRecord(null);
          }}
          onSave={handleSaveRecord}
          onDelete={handleDeleteRecord}
          canDelete={canDeleteAttendance}
          users={allUsers}
          canEdit={canEditAttendance}
        />
      )}

      {addModalOpen && (
        <AddAttendanceModal
          onClose={() => setAddModalOpen(false)}
          onSave={handleAddNewRecord}
          users={allUsers}
          selectedDate={selectedDate}
          canEdit={canEditAttendance}
        />
      )}

      {quickEditModalOpen && (
        <QuickEditModal
          records={filteredRecords.filter(rec => selectedRecords.includes(rec._id))}
          onClose={() => setQuickEditModalOpen(false)}
          onSave={handleQuickEditSave}
        />
      )}

      {/* Overtime Requests Management Modal */}
      {showOtAdminModal && (
        <div
          className="EmppAttendence-modal-overlay"
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.65)',
            backdropFilter: 'blur(4px)',
            zIndex: 99999,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px'
          }}
          onClick={() => setShowOtAdminModal(false)}
        >
          <div
            className="EmppAttendence-modal"
            style={{
              background: '#ffffff',
              borderRadius: '16px',
              width: '100%',
              maxWidth: '850px',
              maxHeight: '88vh',
              display: 'flex',
              flexDirection: 'column',
              boxShadow: '0 25px 50px -12px rgba(0,0,0,0.25)',
              overflow: 'hidden'
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              style={{
                padding: '16px 22px',
                borderBottom: '1px solid #f1f5f9',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexShrink: 0,
                background: '#ffffff'
              }}
            >
              <div>
                <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 700, color: '#1e293b', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <FiClock style={{ color: '#7c3aed' }} /> Employee Overtime Requests
                </h3>
                <p style={{ margin: '3px 0 0', fontSize: '12px', color: '#64748b' }}>
                  Review and approve overtime shift requests submitted by employees
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowOtAdminModal(false)}
                style={{ background: 'none', border: 'none', color: '#94a3b8', fontSize: '22px', cursor: 'pointer', display: 'flex' }}
              >
                <FiX />
              </button>
            </div>

            {/* Filter Pills */}
            <div style={{ padding: '12px 22px', background: '#f8fafc', borderBottom: '1px solid #f1f5f9', display: 'flex', gap: '8px', flexShrink: 0 }}>
              {['ALL', 'Pending', 'Approved', 'Rejected'].map((statusOption) => (
                <button
                  key={statusOption}
                  type="button"
                  onClick={() => setAdminOtStatusFilter(statusOption)}
                  style={{
                    padding: '6px 14px',
                    borderRadius: '8px',
                    fontSize: '12px',
                    fontWeight: 600,
                    cursor: 'pointer',
                    border: '1px solid',
                    borderColor: adminOtStatusFilter === statusOption ? '#7c3aed' : '#e2e8f0',
                    background: adminOtStatusFilter === statusOption ? '#7c3aed' : '#ffffff',
                    color: adminOtStatusFilter === statusOption ? '#ffffff' : '#64748b',
                    transition: 'all 0.15s'
                  }}
                >
                  {statusOption === 'ALL' ? 'All Requests' : statusOption}
                </button>
              ))}
            </div>

            {/* Content List */}
            <div style={{ padding: '18px 22px', overflowY: 'auto', flex: 1, minHeight: 0, scrollbarWidth: 'none', msOverflowStyle: 'none' }}>
              {loadingAdminOt ? (
                <p style={{ textAlign: 'center', color: '#64748b', margin: '30px 0' }}>Loading requests...</p>
              ) : adminOtRequests.filter(r => adminOtStatusFilter === 'ALL' || r.status === adminOtStatusFilter).length === 0 ? (
                <p style={{ textAlign: 'center', color: '#94a3b8', margin: '40px 0' }}>
                  No {adminOtStatusFilter !== 'ALL' ? adminOtStatusFilter.toLowerCase() : ''} overtime requests found.
                </p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  {adminOtRequests
                    .filter(r => adminOtStatusFilter === 'ALL' || r.status === adminOtStatusFilter)
                    .map((otReq) => (
                      <div
                        key={otReq._id}
                        style={{
                          border: '1px solid #e2e8f0',
                          borderRadius: '12px',
                          padding: '14px 16px',
                          background: '#ffffff',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '8px'
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                            <div
                              style={{
                                width: '36px',
                                height: '36px',
                                borderRadius: '50%',
                                background: '#ede9fe',
                                color: '#7c3aed',
                                fontWeight: 700,
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                fontSize: '13px'
                              }}
                            >
                              {String(otReq.user?.name || 'U').charAt(0).toUpperCase()}
                            </div>
                            <div>
                              <strong style={{ fontSize: '13.5px', color: '#1e293b' }}>{otReq.user?.name || 'Employee'}</strong>
                              <div style={{ fontSize: '11.5px', color: '#64748b' }}>
                                {otReq.user?.department?.name || otReq.user?.department || 'Unassigned'} • {otReq.user?.email || ''}
                              </div>
                            </div>
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            {otReq.calculationType === 'FULL_DAY_PRESENT' ? (
                              <span
                                style={{
                                  padding: '4px 10px',
                                  borderRadius: '6px',
                                  fontSize: '11px',
                                  fontWeight: 700,
                                  background: '#dcfce7',
                                  color: '#15803d',
                                  border: '1px solid #bbf7d0'
                                }}
                              >
                                📅 1 Full Day Present
                              </span>
                            ) : (
                              <span
                                style={{
                                  padding: '4px 10px',
                                  borderRadius: '6px',
                                  fontSize: '11px',
                                  fontWeight: 700,
                                  background: '#e0f2fe',
                                  color: '#0369a1',
                                  border: '1px solid #bae6fd'
                                }}
                              >
                                ⏱ By Hours ({otReq.requestedHours || 0}h)
                              </span>
                            )}

                            <span
                              style={{
                                padding: '4px 10px',
                                borderRadius: '6px',
                                fontSize: '11px',
                                fontWeight: 700,
                                textTransform: 'uppercase',
                                background:
                                  otReq.status === 'Approved'
                                    ? '#dcfce7'
                                    : otReq.status === 'Rejected'
                                    ? '#fee2e2'
                                    : '#fef3c7',
                                color:
                                  otReq.status === 'Approved'
                                    ? '#15803d'
                                    : otReq.status === 'Rejected'
                                    ? '#b91c1c'
                                    : '#b45309'
                              }}
                            >
                              {otReq.status}
                            </span>
                          </div>
                        </div>

                        <div style={{ fontSize: '12px', color: '#334155', background: '#f8fafc', padding: '10px 12px', borderRadius: '8px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '16px' }}>
                            <div>
                              <b>Type: </b>
                              {otReq.requestType === 'SINGLE_DAY'
                                ? 'Single Day'
                                : otReq.requestType === 'MULTIPLE_DAYS'
                                ? 'Multiple Days'
                                : 'Full Month'}
                            </div>
                            <div>
                              <b>Overtime Duration: </b>
                              <span style={{ fontWeight: 600, color: '#4338ca' }}>
                                {otReq.calculationType === 'FULL_DAY_PRESENT'
                                  ? `1 Full Day Present (${(otReq.dateKeys || []).length || 1} day)`
                                  : `${otReq.requestedHours || 0} Hour(s) / Day (Total: ${Number(otReq.requestedHours || 0) * ((otReq.dateKeys || []).length || 1)} hrs)`}
                              </span>
                            </div>
                          </div>

                          <div>
                            <b>Dates: </b>
                            {otReq.requestType === 'FULL_MONTH'
                              ? otReq.month
                              : (otReq.dateKeys || []).join(', ') || '-'}
                          </div>

                          {/* Calculated Amount Display */}
                          <div style={{ marginTop: '4px', padding: '6px 10px', background: '#ecfdf5', borderRadius: '6px', border: '1px solid #a7f3d0', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                            <div>
                              <span style={{ fontSize: '11px', color: '#047857', fontWeight: 600 }}>Calculated Overtime Pay:</span>
                              <strong style={{ fontSize: '13.5px', color: '#065f46', marginLeft: '6px' }}>
                                ₹{Number(otReq.calculatedAmount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </strong>
                            </div>
                            <small style={{ fontSize: '10.5px', color: '#059669' }}>
                              {otReq.calculationType === 'FULL_DAY_PRESENT' ? 'Based on 1 Full Day Wage' : `Based on 9h Workday (${otReq.requestedHours || 0}h)`}
                            </small>
                          </div>

                          {otReq.reason && (
                            <div style={{ marginTop: '2px' }}>
                              <b>Reason: </b>{otReq.reason}
                            </div>
                          )}
                          {otReq.rejectionReason && (
                            <div style={{ marginTop: '2px', color: '#dc2626' }}>
                              <b>Rejection Remarks: </b>{otReq.rejectionReason}
                            </div>
                          )}
                        </div>

                        {/* Admin Checkbox for Full Day Present Confirmation */}
                        {otReq.calculationType === 'FULL_DAY_PRESENT' && otReq.status === 'Pending' && (
                          <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', background: '#f0fdf4', border: '1px solid #86efac', padding: '8px 12px', borderRadius: '6px', fontSize: '12px', fontWeight: 600, color: '#166534' }}>
                            <input
                              type="checkbox"
                              checked={adminOtFullDayCheck[otReq._id] ?? true}
                              onChange={(e) => setAdminOtFullDayCheck(prev => ({ ...prev, [otReq._id]: e.target.checked }))}
                              style={{ width: '16px', height: '16px', accentColor: '#16a34a', cursor: 'pointer' }}
                            />
                            <span>✓ Count as 1 Additional Full Day Present in Attendance (+ ₹{Number(otReq.calculatedAmount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})</span>
                          </label>
                        )}

                        {otReq.calculationType === 'FULL_DAY_PRESENT' && otReq.status === 'Approved' && otReq.isFullDayApproved && (
                          <div style={{ fontSize: '11.5px', color: '#15803d', fontWeight: 600, background: '#f0fdf4', padding: '4px 8px', borderRadius: '4px', border: '1px solid #bbf7d0', display: 'inline-flex', alignItems: 'center', gap: '5px', width: 'fit-content' }}>
                            ✓ 1 Additional Full Day Present Counted in Attendance
                          </div>
                        )}

                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '4px' }}>
                          <small style={{ color: '#94a3b8', fontSize: '11px' }}>
                            Submitted on {new Date(otReq.createdAt).toLocaleDateString()}
                          </small>

                          {otReq.status === 'Pending' && (
                            <div style={{ display: 'flex', gap: '8px' }}>
                              <button
                                type="button"
                                disabled={adminOtActioning}
                                onClick={() => {
                                  const isFullDay = otReq.calculationType === 'FULL_DAY_PRESENT'
                                    ? (adminOtFullDayCheck[otReq._id] ?? true)
                                    : false;
                                  handleAdminOtAction(otReq._id, 'Approve', '', isFullDay);
                                }}
                                style={{
                                  padding: '5px 14px',
                                  background: '#16a34a',
                                  color: '#ffffff',
                                  border: 'none',
                                  borderRadius: '6px',
                                  fontSize: '12px',
                                  fontWeight: 600,
                                  cursor: 'pointer'
                                }}
                              >
                                ✓ Approve
                              </button>
                              <button
                                type="button"
                                disabled={adminOtActioning}
                                onClick={() => {
                                  const reason = window.prompt('Please provide a reason for rejecting this overtime request:');
                                  if (reason !== null) {
                                    handleAdminOtAction(otReq._id, 'Reject', reason);
                                  }
                                }}
                                style={{
                                  padding: '5px 14px',
                                  background: '#ef4444',
                                  color: '#ffffff',
                                  border: 'none',
                                  borderRadius: '6px',
                                  fontSize: '12px',
                                  fontWeight: 600,
                                  cursor: 'pointer'
                                }}
                              >
                                ✕ Reject
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                </div>
              )}
            </div>

            <div style={{ padding: '12px 22px', borderTop: '1px solid #f1f5f9', display: 'flex', justifyContent: 'flex-end', flexShrink: 0, background: '#ffffff' }}>
              <button
                type="button"
                onClick={() => setShowOtAdminModal(false)}
                style={{
                  padding: '7px 16px',
                  background: '#f1f5f9',
                  color: '#475569',
                  border: 'none',
                  borderRadius: '8px',
                  fontSize: '13px',
                  fontWeight: 600,
                  cursor: 'pointer'
                }}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      <MonthlyAttendanceModal
        state={monthlyAttendance}
        onClose={() => setMonthlyAttendance(current => ({ ...current, open: false }))}
      />

      {snackbar.open && (
        <div className="EmppAttendence-snackbar">
          <div className={`EmppAttendence-snackbar-content EmppAttendence-snackbar-${snackbar.type}`}>
            {snackbar.type === "success" && <FiCheckCircle size={20} />}
            {snackbar.type === "error" && <FiXCircle size={20} />}
            {snackbar.type === "info" && <FiAlertCircle size={20} />}
            <span>{snackbar.message}</span>
          </div>
        </div>
      )}
    </div>
  );
};

export default EmployeeAttendance;
