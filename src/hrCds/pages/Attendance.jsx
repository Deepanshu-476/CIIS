import { accountStorage } from '../../utils/authSession';
import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import axios from "../../utils/axiosConfig";
import { ToastContainer, toast } from "react-toastify";
import "react-toastify/dist/ReactToastify.css";
import WeekOffCard from "../components/WeekOffCard";
import useWeekOffSchedule from "../../hooks/useWeekOffSchedule";
import { AttendanceBreaks, AttendancePunchDetails } from "../components/AttendanceEvidence";
import { attendanceReportFields, attendanceCsvCell, attendanceRowsFromResponse } from "../../utils/attendanceExport";
import BreakCard from "../components/BreakCard";
// Break comes from the server in minutes; Gross is login to logout and Total Time is that minus
// the break — the time actually worked.
const formatBreakLabel = minutes => {
  const total = Math.max(0, Math.round(Number(minutes) || 0));
  if (!total) return "-";
  return total < 60 ? `${total}m` : `${Math.floor(total / 60)}h ${total % 60}m`;
};
import "../Css/Attendance.css";
import "../Css/AttendanceAppView.css";
  
import {
  FiCalendar,
  FiClock,
  FiUserCheck,
  FiAlertTriangle,
  FiCoffee,
  FiXCircle,
  FiBarChart2,
  FiSearch,
  FiFilter,
  FiDownload,
  FiEye,
  FiChevronLeft,
  FiChevronRight,
  FiChevronDown,
  FiCheck,
  FiX,
  FiMapPin,
  FiSmartphone,
  FiGlobe,
  FiVolume2,
  FiPlay,
  FiSquare
} from "react-icons/fi";
import { MdCelebration } from "react-icons/md";
import { FaFileExcel, FaFilePdf, FaFileCsv } from "react-icons/fa";

// Month names helper
const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"
];

// Helper to reliably check boolean flags from API
const isAttendanceFlagTrue = (value) =>
  value === true || value === 1 || String(value).trim().toLowerCase() === "true";

// Professional status filter options with labels and color classes
const STATUS_FILTER_OPTIONS = [
  { key: "ALL", label: "All Statuses", dotClass: "all" },
  { key: "PRESENT", label: "Present", dotClass: "present" },
  { key: "LATE", label: "Late", dotClass: "late" },
  { key: "HALF DAY", label: "Half Day", dotClass: "halfday" },
  { key: "ABSENT", label: "Absent", dotClass: "absent" },
  { key: "WEEKLY OFF", label: "Weekly Off", dotClass: "weeklyoff" },
  { key: "HOLIDAY", label: "Holiday", dotClass: "holiday" },
  { key: "ON LEAVE", label: "On Leave", dotClass: "onleave" },
];

const Attendance = () => {
  // ----------------------------------------------------
  // 1. Current User & Authentication
  // ----------------------------------------------------
  const user = useMemo(() => {
    try {
      const stored = accountStorage.getItem("user");
      return stored ? JSON.parse(stored) : null;
    } catch (e) {
      console.error("Failed to parse user from accountStorage", e);
      return null;
    }
  }, []);
  const token = accountStorage.getItem("token");

  // User Join Date
  const userJoinDate = useMemo(() => {
    if (!user?.createdAt) return null;
    const d = new Date(user.createdAt);
    return isNaN(d.getTime()) ? null : d;
  }, [user]);

  const formattedJoinDate = useMemo(() => {
    if (!userJoinDate) return "N/A";
    return userJoinDate.toLocaleDateString("en-US", {
      weekday: "long",
      month: "long",
      day: "numeric",
      year: "numeric",
    });
  }, [userJoinDate]);

  // ----------------------------------------------------
  // 2. State Variables
  // ----------------------------------------------------
  const [pageLoading, setPageLoading] = useState(true);
  const [attendance, setAttendance] = useState([]);
  const [holidays, setHolidays] = useState([]);
  const [holidayBannerDismissed, setHolidayBannerDismissed] = useState(false);

  // Today's Clock status from Clock-in API (/attendance/status)
  const [todayClockData, setTodayClockData] = useState(null);

  // Selected Month & Year (for monthly overview and filtering)
  const todayDate = new Date();
  const [currentYear, setCurrentYear] = useState(todayDate.getFullYear());
  const [currentMonth, setCurrentMonth] = useState(todayDate.getMonth()); // 0-indexed
  const { isWeeklyOff } = useWeekOffSchedule([
    `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}`,
  ]);

  // Filters & Search
  const [timeRange, setTimeRange] = useState("ALL"); // ALL, TODAY, WEEK, MONTH
  const [selectedCalendarDate, setSelectedCalendarDate] = useState(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [showStatusDropdown, setShowStatusDropdown] = useState(false);
  const [showMonthDropdown, setShowMonthDropdown] = useState(false);

  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 8;

  // Day Details Modal
  const [selectedDayRecord, setSelectedDayRecord] = useState(null);
  const [showDetailModal, setShowDetailModal] = useState(false);

  // Overtime Request States & Modals
  const [showOvertimeModal, setShowOvertimeModal] = useState(false);
  const [showMyOvertimeModal, setShowMyOvertimeModal] = useState(false);
  const [otRequestType, setOtRequestType] = useState("SINGLE_DAY");
  const [otCalculationType, setOtCalculationType] = useState("BY_HOURS");
  const [otRequestedHours, setOtRequestedHours] = useState(2);
  const [userSalaryInfo, setUserSalaryInfo] = useState(null);
  const [otSingleDate, setOtSingleDate] = useState(new Date().toISOString().split("T")[0]);
  const [otMultipleDates, setOtMultipleDates] = useState([new Date().toISOString().split("T")[0]]);
  const [otNewDateInput, setOtNewDateInput] = useState("");
  const [otMonth, setOtMonth] = useState(new Date().toISOString().slice(0, 7));
  const [otReason, setOtReason] = useState("");
  const [otSubmitting, setOtSubmitting] = useState(false);
  const [myOvertimeRequests, setMyOvertimeRequests] = useState([]);
  const [loadingMyOt, setLoadingMyOt] = useState(false);

  // Live timer for today's working hours
  const [liveWorkingTime, setLiveWorkingTime] = useState({ hours: 0, minutes: 0, seconds: 0 });

  // Today's Live Overtime Session
  const [todayOtSession, setTodayOtSession] = useState(null);
  const [loadingOtSession, setLoadingOtSession] = useState(false);
  const [actioningOt, setActioningOt] = useState(false);
  const [liveOtSeconds, setLiveOtSeconds] = useState(0);
  const [exportingType, setExportingType] = useState(null);

  // Refs for dropdown outside click
  const statusDropdownRef = useRef(null);
  const monthDropdownRef = useRef(null);

  // Overtime API actions
  const fetchMyOvertimeRequests = useCallback(async () => {
    try {
      setLoadingMyOt(true);
      const res = await axios.get("/overtime/my-requests");
      if (res.data?.success) {
        setMyOvertimeRequests(res.data.data || []);
        if (res.data?.salaryInfo) {
          setUserSalaryInfo(res.data.salaryInfo);
        }
      }
    } catch (err) {
      console.error("Failed to fetch overtime requests:", err);
    } finally {
      setLoadingMyOt(false);
    }
  }, []);

  const handleOpenMyOtModal = () => {
    fetchMyOvertimeRequests();
    setShowMyOvertimeModal(true);
  };

  const handleAddMultipleDate = () => {
    if (!otNewDateInput) return;
    if (!otMultipleDates.includes(otNewDateInput)) {
      setOtMultipleDates([...otMultipleDates, otNewDateInput].sort());
    }
    setOtNewDateInput("");
  };

  const handleRemoveMultipleDate = (dToRemove) => {
    setOtMultipleDates(otMultipleDates.filter((d) => d !== dToRemove));
  };

  const handleSubmitOvertime = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    if (otRequestType === "MULTIPLE_DAYS" && otMultipleDates.length === 0) {
      toast.error("Please add at least one date for multiple days request.");
      return;
    }
    if (otRequestType === "FULL_MONTH" && !otMonth) {
      toast.error("Please select a valid month.");
      return;
    }
    try {
      setOtSubmitting(true);
      const payload = {
        requestType: otRequestType,
        dates: otRequestType === "SINGLE_DAY" ? [otSingleDate] : otMultipleDates,
        month: otMonth,
        reason: otReason,
        calculationType: otCalculationType,
        requestedHours: otCalculationType === "BY_HOURS" ? Number(otRequestedHours || 0) : 0
      };
      const res = await axios.post("/overtime/request", payload);
      if (res.data?.success) {
        toast.success(res.data.message || "Overtime request submitted!");
        setShowOvertimeModal(false);
        setOtReason("");
        fetchMyOvertimeRequests();
      }
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to submit overtime request.");
    } finally {
      setOtSubmitting(false);
    }
  };

  const handleCancelOtRequest = async (id) => {
    if (!window.confirm("Are you sure you want to cancel this pending overtime request?")) return;
    try {
      const res = await axios.delete(`/overtime/request/${id}`);
      if (res.data?.success) {
        toast.success("Overtime request cancelled.");
        fetchMyOvertimeRequests();
      }
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to cancel request.");
    }
  };

  // ----------------------------------------------------
  // 3. Close Dropdowns on Outside Click
  // ----------------------------------------------------
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (statusDropdownRef.current && !statusDropdownRef.current.contains(e.target)) {
        setShowStatusDropdown(false);
      }
      if (monthDropdownRef.current && !monthDropdownRef.current.contains(e.target)) {
        setShowMonthDropdown(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // ----------------------------------------------------
  // 4. Modal Scroll Lock Hook
  // ----------------------------------------------------
  useEffect(() => {
    if (showDetailModal || showOvertimeModal || showMyOvertimeModal) {
      const originalBodyOverflow = document.body.style.overflow;
      const originalHtmlOverflow = document.documentElement.style.overflow;
      const mainEl = document.querySelector("main");
      const originalMainOverflow = mainEl ? mainEl.style.overflow : "";

      document.body.style.overflow = "hidden";
      document.documentElement.style.overflow = "hidden";
      if (mainEl) mainEl.style.overflow = "hidden";

      return () => {
        document.body.style.overflow = originalBodyOverflow;
        document.documentElement.style.overflow = originalHtmlOverflow;
        if (mainEl) mainEl.style.overflow = originalMainOverflow;
      };
    }
  }, [showDetailModal, showOvertimeModal, showMyOvertimeModal]);

  // ----------------------------------------------------
  // 5. Data Fetching (Attendance, Holidays & Today's Clock Status)
  // ----------------------------------------------------
  const fetchAttendanceData = useCallback(async () => {
    try {
      const res = await axios.get("/attendance/list", {
        headers: { Authorization: `Bearer ${token}` }
      });
      let data = [];
      if (res.data && Array.isArray(res.data.data)) data = res.data.data;
      else if (Array.isArray(res.data)) data = res.data;
      else if (res.data && Array.isArray(res.data.attendance)) data = res.data.attendance;
      setAttendance(attendanceRowsFromResponse(res, data));
    } catch (err) {
      console.error("Error fetching attendance records:", err);
      toast.error("Failed to load attendance records");
    }
  }, [token]);

  const fetchHolidaysData = useCallback(async () => {
    try {
      const res = await axios.get("/holidays", {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.data?.success && Array.isArray(res.data.holidays)) {
        setHolidays(res.data.holidays);
      } else if (Array.isArray(res.data)) {
        setHolidays(res.data);
      }
    } catch (err) {
      console.error("Error fetching holidays:", err);
    }
  }, [token]);

  // Dedicated Clock-in status API call (/attendance/status)
  const fetchTodayClockStatus = useCallback(async () => {
    try {
      const res = await axios.get("/attendance/status", {
        headers: { Authorization: `Bearer ${token}` },
        timeout: 10000,
      });
      if (res.data) {
        setTodayClockData(attendanceRowsFromResponse(res, [res.data])[0]);
      }
    } catch (err) {
      console.error("Failed to load today clock status:", err);
    }
  }, [token]);

  // Today's Overtime Session API call (/overtime/today-session)
  const fetchTodayOtSession = useCallback(async () => {
    try {
      setLoadingOtSession(true);
      const res = await axios.get("/overtime/today-session");
      if (res.data?.success && res.data?.hasApprovedOt) {
        setTodayOtSession(res.data.data);
      } else {
        setTodayOtSession(null);
      }
    } catch (err) {
      console.error("Failed to load today overtime session:", err);
      setTodayOtSession(null);
    } finally {
      setLoadingOtSession(false);
    }
  }, []);

  // Overtime Live Timer interval
  useEffect(() => {
    let interval = null;
    if (todayOtSession?.isOtRunning && todayOtSession?.otStartTime) {
      const startMs = new Date(todayOtSession.otStartTime).getTime();
      const tick = () => {
        const diffSec = Math.max(0, Math.floor((Date.now() - startMs) / 1000));
        setLiveOtSeconds(diffSec);
      };
      tick();
      interval = setInterval(tick, 1000);
    } else {
      setLiveOtSeconds(0);
    }
    return () => {
      if (interval) clearInterval(interval);
    };
  }, [todayOtSession?.isOtRunning, todayOtSession?.otStartTime]);

  // Start Overtime handler
  const handleStartOvertime = async () => {
    try {
      setActioningOt(true);
      const res = await axios.post("/overtime/start");
      if (res.data?.success) {
        toast.success(res.data.message || "Overtime started! Timer is now active.");
        await fetchTodayOtSession();
        await fetchAttendanceData();
        window.dispatchEvent(new CustomEvent("ciis-attendance-updated"));
      }
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to start overtime.");
    } finally {
      setActioningOt(false);
    }
  };

  // Stop Overtime handler
  const handleStopOvertime = async () => {
    if (!window.confirm("Are you sure you want to stop overtime? Your worked duration will be recorded.")) return;
    try {
      setActioningOt(true);
      const res = await axios.post("/overtime/stop");
      if (res.data?.success) {
        const msg = res.data.message || `Overtime stopped. Recorded ${res.data?.data?.overTime || ""}!`;
        toast.success(msg);
        await fetchTodayOtSession();
        await fetchAttendanceData();
        window.dispatchEvent(new CustomEvent("ciis-attendance-updated"));
      }
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to stop overtime.");
    } finally {
      setActioningOt(false);
    }
  };

  // Initial load
  useEffect(() => {
    const init = async () => {
      setPageLoading(true);
      await Promise.all([
        fetchAttendanceData(),
        fetchHolidaysData(),
        fetchTodayClockStatus(),
        fetchTodayOtSession()
      ]);
      setPageLoading(false);
    };
    init();
  }, [fetchAttendanceData, fetchHolidaysData, fetchTodayClockStatus, fetchTodayOtSession]);

  // Listen to attendance updates across the app (clock-in / clock-out events)
  useEffect(() => {
    const handleAttendanceChange = () => {
      fetchTodayClockStatus();
      fetchAttendanceData();
      fetchTodayOtSession();
    };
    window.addEventListener("ciis-attendance-updated", handleAttendanceChange);
    return () => window.removeEventListener("ciis-attendance-updated", handleAttendanceChange);
  }, [fetchTodayClockStatus, fetchAttendanceData, fetchTodayOtSession]);

  // ----------------------------------------------------
  // 6. Time & Helper Formatter Functions
  // ----------------------------------------------------
  const formatTime = (isoString) => {
    if (!isoString) return "-";
    if (typeof isoString === "string") {
      const trimmed = isoString.trim();
      if (/^\d{1,2}:\d{2}\s*(AM|PM|am|pm)?$/.test(trimmed)) {
        return trimmed;
      }
    }
    const d = new Date(isoString);
    if (isNaN(d.getTime()) || d.getTime() === 0 || d.getFullYear() <= 1970) return "-";
    return d.toLocaleTimeString("en-US", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    });
  };

  const formatOtDuration = (totalSec) => {
    const safeSec = Math.max(0, Number(totalSec) || 0);
    const hrs = Math.floor(safeSec / 3600);
    const mins = Math.floor((safeSec % 3600) / 60);
    const secs = safeSec % 60;
    return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  };

  const normalizeToDateKey = (val) => {
    if (!val) return "";
    if (typeof val === "string") {
      const trimmed = val.trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
      if (trimmed.includes("T")) {
        const d = new Date(trimmed);
        if (!isNaN(d.getTime())) {
          const year = d.getFullYear();
          const month = String(d.getMonth() + 1).padStart(2, "0");
          const day = String(d.getDate()).padStart(2, "0");
          return `${year}-${month}-${day}`;
        }
        return trimmed.split("T")[0];
      }
    }
    const d = new Date(val);
    if (isNaN(d.getTime())) return "";
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  };

  const formatDate = (dateStr) => {
    if (!dateStr) return "-";
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString("en-US", {
      weekday: "short",
      month: "short",
      day: "2-digit",
      year: "numeric",
    });
  };

  const formatShiftWindow = (start, end) => {
    if (!start || !end) return "";
    const to12h = (t) => {
      if (!t) return "";
      if (/\b(AM|PM|am|pm)\b/.test(t)) return t;
      const [rawH, rawM] = String(t).split(":");
      const h = parseInt(rawH, 10);
      const m = parseInt(rawM, 10);
      if (isNaN(h) || isNaN(m)) return t;
      const period = h >= 12 ? "PM" : "AM";
      const hour12 = h % 12 === 0 ? 12 : h % 12;
      return `${String(hour12).padStart(2, "0")}:${String(m).padStart(2, "0")} ${period}`;
    };
    return `${to12h(start)} - ${to12h(end)}`;
  };

  const getRecordShiftDisplay = (rec) => {
    if (!rec) return "--";
    if (rec.shiftTime && rec.shiftTime !== "-" && rec.shiftTime !== "--") return rec.shiftTime;
    if (rec.shiftStart && rec.shiftEnd) {
      return formatShiftWindow(rec.shiftStart, rec.shiftEnd);
    }
    return "--";
  };

  // Check if date is before join date
  const isBeforeJoinDate = useCallback(
    (dateToCheck) => {
      if (!userJoinDate) return false;
      const target = new Date(dateToCheck);
      target.setHours(0, 0, 0, 0);
      const join = new Date(userJoinDate);
      join.setHours(0, 0, 0, 0);
      return target < join;
    },
    [userJoinDate]
  );

  const holidayDateKeySet = useMemo(() => {
    const set = new Set();
    if (Array.isArray(holidays)) {
      holidays.forEach((h) => {
        const k = h?.dateKey || (h?.date ? normalizeToDateKey(h.date) : null);
        if (k) set.add(k);
      });
    }
    return set;
  }, [holidays]);

  // Normalize status string with holiday cross-check
  const getNormalizedStatus = useCallback((statusStr, recDate, rec) => {
    const s = statusStr ? String(statusStr).toUpperCase().trim() : "";
    const targetKey = normalizeToDateKey(recDate || rec?.date || rec?.dateKey);
    const scheduledOff = targetKey ? isWeeklyOff(targetKey) : null;
    const hasPunch = Boolean(rec?.inTime || rec?.checkInTime || (rec?.login && !['-', '--'].includes(rec.login)));
    const isUnworkedStatus = !s || /ABSENT|UNINFORMED|WEEKLY|WEEKEND|^OFF$/.test(s);
    if (!hasPunch && isUnworkedStatus && holidayDateKeySet.has(targetKey)) return "HOLIDAY";
    if (!hasPunch && isUnworkedStatus && scheduledOff === true) return "WEEKLY OFF";
    if (!hasPunch && /WEEKLY|WEEKEND|^OFF$/.test(s) && scheduledOff === false) {
      return targetKey < normalizeToDateKey(new Date()) ? "ABSENT" : "NONE";
    }
    if (s.includes("PRESENT")) return "PRESENT";
    if (s.includes("LATE")) return "LATE";
    if (s.includes("HALF")) return "HALF DAY";
    if (s.includes("HOLIDAY")) return "HOLIDAY";
    if (s.includes("WEEKLY") || s.includes("WEEKEND") || s.includes("OFF")) return "WEEKLY OFF";
    if (s.includes("LEAVE") && !s.includes("UNINFORMED")) return "ON LEAVE";

    // Cross-check holiday date when no clock-in occurred
    const targetDate = recDate || rec?.date || rec?.dateKey;
    if (targetDate) {
      const dateKey = normalizeToDateKey(targetDate);
      if (holidayDateKeySet.has(dateKey) && !rec?.inTime && !rec?.checkInTime && !rec?.login) {
        return "HOLIDAY";
      }
    }

    if (s.includes("ABSENT") || s.includes("UNINFORMED")) return "ABSENT";
    return s || "ABSENT";
  }, [holidayDateKeySet, isWeeklyOff]);

  const isCalendarWeeklyOff = (dateKey) => {
    if (!dateKey) return false;
    const scheduledOff = isWeeklyOff(dateKey);
    if (scheduledOff !== null) return scheduledOff;
    const [year, month, day] = dateKey.split("-").map(Number);
    const date = new Date(year, month - 1, day);
    if (isNaN(date.getTime())) return false;
    const weekday = date.getDay();
    return weekday === 0 || weekday === 6;
  };

  const getRecordLoginDisplay = (item) => {
    if (!item) return "-";
    const normStatus = getNormalizedStatus(item.status, item.date, item);
    const isInactiveDay =
      normStatus === "ABSENT" ||
      normStatus === "WEEKLY OFF" ||
      normStatus === "HOLIDAY" ||
      normStatus === "ON LEAVE";
    if (isInactiveDay) return "-";

    const checkIn = item.inTime || item.checkInTime;
    if (checkIn) {
      const formatted = formatTime(checkIn);
      if (formatted && formatted !== "-") return formatted;
    }
    if (item.login && item.login !== "-" && item.login !== "--") {
      return item.login;
    }
    return "-";
  };

  const getRecordLogoutDisplay = (item) => {
    if (!item) return "-";
    const normStatus = getNormalizedStatus(item.status, item.date, item);
    const isInactiveDay =
      normStatus === "ABSENT" ||
      normStatus === "WEEKLY OFF" ||
      normStatus === "HOLIDAY" ||
      normStatus === "ON LEAVE";
    if (isInactiveDay) return "-";

    const isCurrentlyClockedIn =
      item.isClockedIn === true ||
      (!item.outTime && !item.checkOutTime && Boolean(item.inTime || item.checkInTime));
    if (isCurrentlyClockedIn && !item.outTime && !item.checkOutTime) {
      return "-";
    }

    const checkOut = item.outTime || item.checkOutTime;
    if (checkOut) {
      const formatted = formatTime(checkOut);
      if (formatted && formatted !== "-") return formatted;
    }
    if (item.logout && item.logout !== "-" && item.logout !== "--") {
      return item.logout;
    }
    return "-";
  };

  // ----------------------------------------------------
  // 7. Real-Time Working Hours from Clock-in API
  // ----------------------------------------------------
  const isClockedIn = isAttendanceFlagTrue(todayClockData?.isClockedIn);
  const clockInTime = todayClockData?.inTime || todayClockData?.checkInTime;
  const clockOutTime = todayClockData?.outTime || todayClockData?.checkOutTime;

  useEffect(() => {
    if (isClockedIn && clockInTime) {
      const startMs = new Date(clockInTime).getTime();
      if (!isNaN(startMs)) {
        const updateClock = () => {
          const diffSec = Math.max(0, Math.floor((Date.now() - startMs) / 1000));
          const hours = Math.floor(diffSec / 3600);
          const minutes = Math.floor((diffSec % 3600) / 60);
          const seconds = diffSec % 60;
          setLiveWorkingTime({ hours, minutes, seconds });
        };
        updateClock();
        const timerId = setInterval(updateClock, 1000);
        return () => clearInterval(timerId);
      }
    } else if (clockInTime && clockOutTime) {
      const startMs = new Date(clockInTime).getTime();
      const endMs = new Date(clockOutTime).getTime();
      if (!isNaN(startMs) && !isNaN(endMs)) {
        const diffSec = Math.max(0, Math.floor((endMs - startMs) / 1000));
        const hours = Math.floor(diffSec / 3600);
        const minutes = Math.floor((diffSec % 3600) / 60);
        const seconds = diffSec % 60;
        setLiveWorkingTime({ hours, minutes, seconds });
        return;
      }
    }
    setLiveWorkingTime({ hours: 0, minutes: 0, seconds: 0 });
  }, [isClockedIn, clockInTime, clockOutTime]);

  // Handle opening detailed log for today's status
  const handleViewTodayLog = () => {
    if (todayClockData && (todayClockData.inTime || todayClockData._id)) {
      const shiftTime = todayClockData.shiftTime || 
        (todayClockData.shiftStart && todayClockData.shiftEnd
          ? formatShiftWindow(todayClockData.shiftStart, todayClockData.shiftEnd)
          : "--");
      setSelectedDayRecord({
        ...todayClockData,
        date: todayClockData.date || new Date().toISOString().split("T")[0],
        checkInTime: todayClockData.inTime,
        checkOutTime: todayClockData.outTime,
        status: todayClockData.status || (isClockedIn ? "PRESENT" : "ABSENT"),
        shiftName: todayClockData.shiftName || "General Shift",
        shiftStart: todayClockData.shiftStart,
        shiftEnd: todayClockData.shiftEnd,
        shiftTime: shiftTime,
        totalTime:
          todayClockData.workingTime ||
          todayClockData.totalTime ||
          (clockInTime && clockOutTime
            ? `${String(liveWorkingTime.hours).padStart(2, "0")}h ${String(
                liveWorkingTime.minutes
              ).padStart(2, "0")}m`
            : "-"),
        lateBy: todayClockData.lateBy || "-",
        device: todayClockData.device || todayClockData.userAgent || "Desktop Web",
        ip: todayClockData.ip,
        location: todayClockData.location,
        notes: todayClockData.notes,
        autoClockout: todayClockData.autoClockout,
      });
      setShowDetailModal(true);
    } else if (attendance.length > 0) {
      setSelectedDayRecord(attendance[0]);
      setShowDetailModal(true);
    } else {
      toast.info("No attendance record found for today yet");
    }
  };

  // ----------------------------------------------------
  // 8. Month Selection List (e.g. past 12 months)
  // ----------------------------------------------------
  const monthOptions = useMemo(() => {
    const list = [];
    const now = new Date();
    for (let i = 0; i < 12; i++) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      list.push({
        year: d.getFullYear(),
        month: d.getMonth(),
        label: `${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}`
      });
    }
    return list;
  }, []);

  // ----------------------------------------------------
  // 9. Filtered Attendance Records
  // ----------------------------------------------------
  const filteredRecords = useMemo(() => {
    return attendance
      .filter((rec) => {
        // Ignore records before joining
        if (isBeforeJoinDate(rec.date)) return false;

        const recDate = new Date(rec.date);
        if (isNaN(recDate.getTime())) return false;

        // Calendar selected date filter
        if (selectedCalendarDate) {
          const selDateStr = normalizeToDateKey(selectedCalendarDate);
          if (normalizeToDateKey(rec.dateKey || rec.date) !== selDateStr) return false;
        }

        // Time range filter
        if (!selectedCalendarDate) {
          if (timeRange === "TODAY") {
            const todayStr = normalizeToDateKey(new Date());
            if (normalizeToDateKey(rec.dateKey || rec.date) !== todayStr) return false;
          } else if (timeRange === "WEEK") {
            const now = new Date();
            const sevenDaysAgo = new Date();
            sevenDaysAgo.setDate(now.getDate() - 7);
            if (recDate < sevenDaysAgo || recDate > now) return false;
          } else if (timeRange === "MONTH") {
            if (
              recDate.getFullYear() !== currentYear ||
              recDate.getMonth() !== currentMonth
            ) {
              return false;
            }
          }
        }

        // Status Filter
        if (statusFilter !== "ALL") {
          const norm = getNormalizedStatus(rec.status, rec.date, rec);
          if (norm !== statusFilter) return false;
        }

        // Search Query Filter
        if (search.trim()) {
          const q = search.toLowerCase();
          const matchDate = (rec.date || "").toLowerCase().includes(q);
          const matchStatus = (rec.status || "").toLowerCase().includes(q);
          const matchFormatted = formatDate(rec.date).toLowerCase().includes(q);
          if (!matchDate && !matchStatus && !matchFormatted) return false;
        }

        return true;
      })
      .sort((a, b) => new Date(b.date) - new Date(a.date));
  }, [
    attendance,
    isBeforeJoinDate,
    selectedCalendarDate,
    timeRange,
    currentYear,
    currentMonth,
    statusFilter,
    search,
    getNormalizedStatus
  ]);

  // Pagination Slice
  const totalPages = Math.max(1, Math.ceil(filteredRecords.length / itemsPerPage));
  const paginatedRecords = useMemo(() => {
    const startIdx = (currentPage - 1) * itemsPerPage;
    return filteredRecords.slice(startIdx, startIdx + itemsPerPage);
  }, [filteredRecords, currentPage, itemsPerPage]);

  // Keep pagination to max 2 buttons (e.g. 1-2, 3-4...) advancing cleanly with arrow / page buttons
  const visiblePages = useMemo(() => {
    if (totalPages <= 2) {
      return Array.from({ length: totalPages }, (_, i) => i + 1);
    }
    const pairIndex = Math.floor((currentPage - 1) / 2);
    let start = pairIndex * 2 + 1;
    let end = Math.min(start + 1, totalPages);
    if (start === totalPages && totalPages > 1) {
      start = totalPages - 1;
    }
    const pages = [];
    for (let i = start; i <= end; i++) {
      pages.push(i);
    }
    return pages;
  }, [currentPage, totalPages]);

  useEffect(() => {
    setCurrentPage(1);
  }, [search, statusFilter, timeRange, currentMonth, currentYear, selectedCalendarDate]);

  // ----------------------------------------------------
  // 10. KPI Statistics Calculation
  // ----------------------------------------------------
  const stats = useMemo(() => {
    let present = 0;
    let late = 0;
    let halfDay = 0;
    let absent = 0;
    let total = 0;

    const hasActiveFilters =
      Boolean(search.trim()) ||
      statusFilter !== "ALL" ||
      Boolean(selectedCalendarDate) ||
      timeRange !== "MONTH";

    const sourceRecords = hasActiveFilters ? filteredRecords : attendance;

    sourceRecords.forEach((rec) => {
      if (isBeforeJoinDate(rec.date)) return;
      const recDate = new Date(rec.date);
      if (isNaN(recDate.getTime())) return;

      // When no custom filter is active, scope to current selected month
      if (
        hasActiveFilters ||
        (recDate.getFullYear() === currentYear &&
          recDate.getMonth() === currentMonth)
      ) {
        total++;
        const s = getNormalizedStatus(rec.status, rec.date, rec);
        if (s === "PRESENT") present++;
        else if (s === "LATE") {
          late++;
          present++; // Late is counted as present working day as well
        } else if (s === "HALF DAY") halfDay++;
        else if (s === "ABSENT") absent++;
      }
    });

    const workingDays = Math.max(1, present + halfDay + absent);
    const presentPct = Math.min(100, Math.round((present / workingDays) * 100));
    const latePct = Math.min(100, Math.round((late / workingDays) * 100));
    const halfDayPct = Math.min(100, Math.round((halfDay / workingDays) * 100));
    const absentPct = Math.min(100, Math.round((absent / workingDays) * 100));

    return {
      present,
      late,
      halfDay,
      absent,
      total,
      presentPct,
      latePct,
      halfDayPct,
      absentPct,
    };
  }, [
    attendance,
    filteredRecords,
    search,
    statusFilter,
    selectedCalendarDate,
    timeRange,
    isBeforeJoinDate,
    currentYear,
    currentMonth,
    getNormalizedStatus,
  ]);

  // ----------------------------------------------------
  // 10b. Hero Summary Cards Configuration (Matching Image 1)
  // ----------------------------------------------------
  const attendanceSummaryCards = useMemo(
    () => [
      {
        label: "Total Records",
        value: stats.total,
        tone: "total",
        icon: FiBarChart2,
        subtext: "Current filtered view",
      },
      {
        label: "Late Days",
        value: stats.late,
        tone: "pending",
        icon: FiAlertTriangle,
        subtext: `${stats.latePct}% of filtered records`,
      },
      {
        label: "Half Days",
        value: stats.halfDay,
        tone: "progress",
        icon: FiCoffee,
        subtext: `${stats.halfDayPct}% of filtered records`,
      },
      {
        label: "Present Days",
        value: stats.present,
        tone: "completed",
        icon: FiUserCheck,
        subtext: `${stats.presentPct}% of filtered records`,
      },
      {
        label: "Absent Days",
        value: stats.absent,
        tone: "overdue",
        icon: FiXCircle,
        subtext: `${stats.absentPct}% of filtered records`,
      },
    ],
    [stats]
  );

  // ----------------------------------------------------
  // 11. Month Holidays (Upcoming / Current Month)
  // ----------------------------------------------------
  const currentMonthHolidays = useMemo(() => {
    return holidays.filter((h) => {
      const d = new Date(h.date);
      return (
        !isNaN(d.getTime()) &&
        d.getFullYear() === currentYear &&
        d.getMonth() === currentMonth
      );
    });
  }, [holidays, currentYear, currentMonth]);

  // ----------------------------------------------------
  // 12. Export Functionality (Excel, PDF, CSV) with Break & OT
  // ----------------------------------------------------
  const getFormattedAttendanceExportRows = useCallback(() => {
    let totalWorkedSeconds = 0;
    let totalOtSeconds = 0;
    let otDaysCount = 0;
    let totalBreakMinutes = 0;

    const formattedList = filteredRecords.map((item, idx) => {
      const rowNumber = idx + 1;
      const recDate = item.date ? new Date(item.date) : null;
      const dayName = recDate && !isNaN(recDate.getTime())
        ? recDate.toLocaleDateString("en-US", { weekday: "short" })
        : "-";

      let dateString = "-";
      if (recDate && !isNaN(recDate.getTime())) {
        const dd = String(recDate.getDate()).padStart(2, "0");
        const mm = String(recDate.getMonth() + 1).padStart(2, "0");
        const yyyy = recDate.getFullYear();
        dateString = `${dd}-${mm}-${yyyy}`;
      } else if (item.date) {
        dateString = String(item.date);
      }

      const normStatus = getNormalizedStatus(item.status, item.date, item);
      const isSpecialDay =
        normStatus === "WEEKLY OFF" ||
        normStatus === "HOLIDAY" ||
        normStatus === "ON LEAVE";

      // Shift text
      let shiftText = "--";
      if (isSpecialDay) {
        shiftText = normStatus === "WEEKLY OFF"
          ? "Weekly Off"
          : normStatus === "HOLIDAY"
          ? (item.holidayName || "Holiday")
          : "On Leave";
      } else {
        const shiftName = item.shiftName || "General Shift";
        const shiftTime = getRecordShiftDisplay(item);
        shiftText = shiftTime && shiftTime !== "--" ? `${shiftName} (${shiftTime})` : shiftName;
      }

      // Login & Logout
      const displayLogin = getRecordLoginDisplay(item);
      const displayLogout = getRecordLogoutDisplay(item);
      const loginText = displayLogin && displayLogin !== "-" && displayLogin !== "--" ? displayLogin : "--";
      let logoutText = displayLogout && displayLogout !== "-" && displayLogout !== "--" ? displayLogout : "--";
      if (item.autoClockout && logoutText !== "--") {
        logoutText += " (Auto)";
      }

      // Total Working Time
      const rawWorkingTime = item.totalTime || item.workingHours;
      const isUnworked =
        isSpecialDay ||
        normStatus === "ABSENT" ||
        loginText === "--" ||
        !rawWorkingTime ||
        rawWorkingTime === "00:00:00";
      const totalWorkingTime = isUnworked ? "--" : rawWorkingTime;

      // Accumulate worked time
      if (!isUnworked && typeof rawWorkingTime === "string") {
        const parts = rawWorkingTime.split(":").map(Number);
        if (parts.length >= 2) {
          totalWorkedSeconds += (parts[0] || 0) * 3600 + (parts[1] || 0) * 60 + (parts[2] || 0);
        }
      }

      // Gross Hours
      const grossTime = item.grossTime && item.grossTime !== "00:00:00" ? item.grossTime : "--";

      // Break Time
      const breakMinutes = item.breakMinutes != null
        ? Number(item.breakMinutes)
        : (Array.isArray(item.breaks)
            ? item.breaks.reduce((acc, b) => acc + (Number(b.minutes) || 0), 0)
            : 0);
      const breakLabel = breakMinutes > 0 ? formatBreakLabel(breakMinutes) : "--";
      if (breakMinutes > 0) totalBreakMinutes += breakMinutes;

      // Overtime (OT)
      const hasApprovedOt = isAttendanceFlagTrue(item.hasOvertimeApproved);
      const hasOtDuration = Boolean(item.overTime && item.overTime !== "00:00:00");
      const isFullDay = Boolean(item.isFullDayOt || item.overtimeCalculationType === "FULL_DAY_PRESENT");

      let otDuration = "--";
      if (isFullDay) {
        otDuration = "Full Day";
        otDaysCount++;
      } else if (hasOtDuration) {
        otDuration = item.overTime;
        otDaysCount++;
        const otParts = item.overTime.split(":").map(Number);
        if (otParts.length >= 2) {
          totalOtSeconds += (otParts[0] || 0) * 3600 + (otParts[1] || 0) * 60 + (otParts[2] || 0);
        }
      } else if (item.overTimeMinutes && Number(item.overTimeMinutes) > 0) {
        const m = Number(item.overTimeMinutes);
        otDuration = `${Math.floor(m / 60)}h ${m % 60}m`;
        otDaysCount++;
        totalOtSeconds += m * 60;
      }

      // OT Status / Approval
      let otApprovalStatus = "--";
      if (otDuration !== "--") {
        otApprovalStatus = hasApprovedOt ? "Approved" : "Pending";
      }

      // Status label (with Overtime indicator if applicable)
      const isPresentWithOt = (normStatus === "PRESENT" || normStatus === "LATE") && hasApprovedOt && otDuration !== "--";
      const finalStatus = isPresentWithOt
        ? `${normStatus} + OVERTIME`
        : normStatus;

      // Late By & Early Leave
      const lateBy = item.lateBy && item.lateBy !== "-" && item.lateBy !== "00:00:00" ? item.lateBy : "--";
      const earlyLeave = item.earlyLeave && item.earlyLeave !== "-" && item.earlyLeave !== "00:00:00" ? item.earlyLeave : "--";

      return {
        rowNumber,
        date: dateString,
        day: dayName,
        shift: shiftText,
        status: finalStatus,
        login: loginText,
        logout: logoutText,
        totalTime: totalWorkingTime,
        grossTime,
        breakLabel,
        breakMinutes: breakMinutes > 0 ? breakMinutes : 0,
        otDuration,
        otApprovalStatus,
        lateBy,
        earlyLeave,
        notes: item.notes || ""
      };
    });

    const formatSeconds = sec => {
      const h = Math.floor(sec / 3600);
      const m = Math.floor((sec % 3600) / 60);
      return `${h}h ${m}m`;
    };

    return {
      rows: formattedList,
      summary: {
        totalDays: formattedList.length,
        otDaysCount,
        totalOtFormatted: totalOtSeconds > 0 ? formatSeconds(totalOtSeconds) : "0h 0m",
        totalWorkedFormatted: totalWorkedSeconds > 0 ? formatSeconds(totalWorkedSeconds) : "0h 0m",
        totalBreakFormatted: totalBreakMinutes > 0 ? `${Math.floor(totalBreakMinutes / 60)}h ${totalBreakMinutes % 60}m` : "0m"
      }
    };
  }, [filteredRecords, getNormalizedStatus, getRecordShiftDisplay, getRecordLoginDisplay, getRecordLogoutDisplay]);

  const handleExportCSV = () => {
    if (filteredRecords.length === 0) {
      toast.info("No attendance records to export");
      return;
    }
    try {
      setExportingType("csv");
      const { rows: dataRows } = getFormattedAttendanceExportRows();
      const csvHeaders = [
        "S.No",
        "Date",
        "Day",
        "Shift",
        "Status",
        "Check In (IST)",
        "Check Out (IST)",
        "Working Hours",
        "Gross Hours",
        "Break Time",
        "Break (Minutes)",
        "Overtime (OT)",
        "OT Status",
        "Late By",
        "Early Leave",
        "Notes"
      ];
      const csvRows = dataRows.map(r => [
        r.rowNumber,
        r.date,
        r.day,
        r.shift,
        r.status,
        r.login,
        r.logout,
        r.totalTime,
        r.grossTime,
        r.breakLabel,
        r.breakMinutes,
        r.otDuration,
        r.otApprovalStatus,
        r.lateBy,
        r.earlyLeave,
        r.notes
      ]);

      const csvString = "\uFEFF" + [
        csvHeaders.map(attendanceCsvCell).join(","),
        ...csvRows.map(row => row.map(cell => attendanceCsvCell(cell)).join(",")),
      ].join("\r\n");

      const blob = new Blob([csvString], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.setAttribute("href", url);
      const employeeNamePart = user?.name ? `${user.name.trim().replace(/\s+/g, "_")}_` : "";
      link.setAttribute(
        "download",
        `Attendance_${employeeNamePart}${MONTH_NAMES[currentMonth]}_${currentYear}.csv`
      );
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      toast.success("Attendance CSV exported successfully!");
    } catch (err) {
      console.error(err);
      toast.error("Failed to export CSV");
    } finally {
      setExportingType(null);
    }
  };

  const handleExportExcel = async () => {
    if (filteredRecords.length === 0) {
      toast.info("No attendance records to export");
      return;
    }
    try {
      setExportingType("excel");
      const { rows: dataRows } = getFormattedAttendanceExportRows();
      const excelRecords = dataRows.map(r => ({
        "S.No": r.rowNumber,
        "Date": r.date,
        "Day": r.day,
        "Shift": r.shift,
        "Status": r.status,
        "Check In (IST)": r.login,
        "Check Out (IST)": r.logout,
        "Working Hours": r.totalTime,
        "Gross Hours": r.grossTime,
        "Break Duration": r.breakLabel,
        "Break (Mins)": r.breakMinutes,
        "Overtime (OT)": r.otDuration,
        "OT Status": r.otApprovalStatus,
        "Late By": r.lateBy,
        "Early Leave": r.earlyLeave,
        "Notes": r.notes
      }));
      const { exportToExcel } = await import('../../utils/exportUtils');
      const employeeNamePart = user?.name ? `${user.name.trim().replace(/\s+/g, "_")}_` : "";
      await exportToExcel(
        excelRecords,
        `Attendance_${employeeNamePart}${MONTH_NAMES[currentMonth]}_${currentYear}`,
        'My Attendance'
      );
      toast.success("Attendance Excel exported successfully!");
    } catch (err) {
      console.error(err);
      toast.error("Failed to export Excel");
    } finally {
      setExportingType(null);
    }
  };

  const handleExportPDF = async () => {
    if (filteredRecords.length === 0) {
      toast.info("No attendance records to export");
      return;
    }
    try {
      setExportingType("pdf");
      const { rows: dataRows, summary: exportSummary } = getFormattedAttendanceExportRows();
      const headers = [
        "#",
        "Date",
        "Day",
        "Shift",
        "Status",
        "Check In",
        "Check Out",
        "Working Hrs",
        "Break",
        "Overtime (OT)",
        "OT Status",
        "Late By"
      ];
      const rows = dataRows.map(r => [
        r.rowNumber,
        r.date,
        r.day,
        r.shift,
        r.status,
        r.login,
        r.logout,
        r.totalTime,
        r.breakLabel,
        r.otDuration,
        r.otApprovalStatus,
        r.lateBy
      ]);

      const employeeSubtitle = [
        user?.name ? `Employee: ${user.name}` : null,
        user?.department ? `Dept: ${typeof user.department === 'object' ? user.department.name : user.department}` : null,
        `Period: ${MONTH_NAMES[currentMonth]} ${currentYear}`
      ].filter(Boolean).join("  |  ");

      const summaryLine = `Total Records: ${dataRows.length}  |  Present: ${stats.present}  |  Late: ${stats.late}  |  Absent: ${stats.absent}  |  OT Days: ${exportSummary.otDaysCount}  |  Total OT: ${exportSummary.totalOtFormatted}  |  Total Worked: ${exportSummary.totalWorkedFormatted}`;

      const { exportToPdf } = await import('../../utils/exportUtils');
      const employeeNamePart = user?.name ? `${user.name.trim().replace(/\s+/g, "_")}_` : "";
      await exportToPdf({
        title: 'MY ATTENDANCE REPORT',
        subtitle: employeeSubtitle,
        summaryLine,
        headers,
        rows,
        filename: `Attendance_${employeeNamePart}${MONTH_NAMES[currentMonth]}_${currentYear}`,
        orientation: 'landscape'
      });
      toast.success("Attendance PDF exported successfully!");
    } catch (err) {
      console.error(err);
      toast.error("Failed to export PDF");
    } finally {
      setExportingType(null);
    }
  };

  // ----------------------------------------------------
  // 13. Calendar Generator (Monthly Overview Grid)
  // ----------------------------------------------------
  const calendarDays = useMemo(() => {
    const firstDayIndex = new Date(currentYear, currentMonth, 1).getDay();
    const totalDaysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate();
    const prevMonthDaysCount = new Date(currentYear, currentMonth, 0).getDate();

    const days = [];
    // Previous month padding days
    for (let i = firstDayIndex - 1; i >= 0; i--) {
      days.push({
        day: prevMonthDaysCount - i,
        isPadding: true,
        status: "NONE"
      });
    }

    // Days in current month
    for (let d = 1; d <= totalDaysInMonth; d++) {
      const monthStr = String(currentMonth + 1).padStart(2, "0");
      const dayStr = String(d).padStart(2, "0");
      const dateKey = `${currentYear}-${monthStr}-${dayStr}`;

      const rec = attendance.find(
        (a) => (a.dateKey && a.dateKey === dateKey) || normalizeToDateKey(a.date) === dateKey
      );
      const isHol = holidays.some(
        (h) => (h.dateKey && h.dateKey === dateKey) || normalizeToDateKey(h.date) === dateKey
      );

      let status = "NONE";
      if (isHol && (!rec || (!rec.inTime && !rec.checkInTime && !rec.login))) {
        status = "HOLIDAY";
      } else if (rec) {
        status = getNormalizedStatus(rec.status, rec.date, rec);
      } else if (isHol) {
        status = "HOLIDAY";
      } else if (isCalendarWeeklyOff(dateKey)) {
        status = "WEEKLY OFF";
      }

      const isToday =
        todayDate.getFullYear() === currentYear &&
        todayDate.getMonth() === currentMonth &&
        todayDate.getDate() === d;

      days.push({
        day: d,
        dateKey,
        status,
        isToday,
        isPadding: false,
        record: rec
      });
    }

    // Next month padding days
    const remainingDays = (7 - (days.length % 7)) % 7;
    for (let n = 1; n <= remainingDays; n++) {
      days.push({
        day: n,
        isPadding: true,
        status: "NONE"
      });
    }

    return days;
  }, [currentYear, currentMonth, attendance, holidays, todayDate, getNormalizedStatus, isWeeklyOff]);

  const handlePrevMonth = () => {
    if (currentMonth === 0) {
      setCurrentMonth(11);
      setCurrentYear((y) => y - 1);
    } else {
      setCurrentMonth((m) => m - 1);
    }
    setSelectedCalendarDate(null);
  };

  const handleNextMonth = () => {
    if (currentMonth === 11) {
      setCurrentMonth(0);
      setCurrentYear((y) => y + 1);
    } else {
      setCurrentMonth((m) => m + 1);
    }
    setSelectedCalendarDate(null);
  };

  // ----------------------------------------------------
  // 14. Render Loading Skeleton
  // ----------------------------------------------------
  if (pageLoading) {
    return (
      <div className="att-wrapper att-skeleton-page" aria-busy="true" aria-label="Loading attendance">
        <div className="att-hero-header">
          <div className="att-hero-header-row">
            <div className="att-hero-header-left">
              <div className="att-sk att-sk-title" />
              <div className="att-sk att-sk-sub" />
            </div>
            <div className="att-sk att-sk-pill" />
          </div>
          <div className="att-hero-summary">
            {[0, 1, 2, 3, 4].map((i) => (
              <div className="att-sk att-sk-kpi" key={i} />
            ))}
          </div>
        </div>
        <div className="att-sk att-sk-toolbar" />
        <div className="att-main-layout">
          <div className="att-card att-sk-table-card">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div className="att-sk att-sk-row" key={i} />
            ))}
          </div>
          <div className="att-widgets-column">
            <div className="att-card att-sk-widget" />
            <div className="att-card att-sk-widget-sm" />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="att-wrapper">
      <ToastContainer position="top-right" autoClose={3000} theme="light" />

      {/* 1. Hero Header Section with Title, Joined Badge & 5 Summary KPI Cards */}
      <div className="att-hero-header">
        <div className="att-hero-header-row">
          <div className="att-hero-header-left">
            <h1 className="att-hero-title">My Attendance</h1>
            <p className="att-hero-subtitle">Track your attendance history, breaks, overtime, and monthly insights</p>
          </div>
          <div className="att-joined-pill att-hero-joined-pill">
            <FiCalendar />
            <span>Joined {formattedJoinDate}</span>
          </div>
        </div>

        <div className="att-hero-summary">
          {attendanceSummaryCards.map((card) => (
            <article className={`att-hero-summary-card ${card.tone}`} key={card.label}>
              <span>{React.createElement(card.icon)}</span>
              <div>
                <small>{card.label}</small>
                <strong>{card.value}</strong>
              </div>
              <p>{card.subtext}</p>
            </article>
          ))}
        </div>
      </div>

      {/* Working time (pauses during break) & Weekly Off overview side-by-side */}
      <div className="att-quick-cards-strip">
        <BreakCard />
        <WeekOffCard />
      </div>

      {/* 2. Subheader Controls Toolbar */}
      <div className="att-controls-row">
        <div className="att-controls-left">

          {/* Time Range Pills */}
          <div className="att-time-pills">
            <button
              type="button"
              className={`att-time-pill-btn ${timeRange === "ALL" && !selectedCalendarDate ? "active" : ""}`}
              onClick={() => {
                setTimeRange("ALL");
                setSelectedCalendarDate(null);
              }}
            >
              All Time
            </button>
            <button
              type="button"
              className={`att-time-pill-btn ${timeRange === "TODAY" && !selectedCalendarDate ? "active" : ""}`}
              onClick={() => {
                setTimeRange("TODAY");
                setStatusFilter("ALL");
                setShowStatusDropdown(false);
                setSelectedCalendarDate(null);
              }}
            >
              Today
            </button>
            <button
              type="button"
              className={`att-time-pill-btn ${timeRange === "WEEK" && !selectedCalendarDate ? "active" : ""}`}
              onClick={() => {
                setTimeRange("WEEK");
                setSelectedCalendarDate(null);
              }}
            >
              Week
            </button>
            <button
              type="button"
              className={`att-time-pill-btn ${timeRange === "MONTH" && !selectedCalendarDate ? "active" : ""}`}
              onClick={() => {
                setTimeRange("MONTH");
                setSelectedCalendarDate(null);
              }}
            >
              Month
            </button>
          </div>
        </div>

        <div className="att-controls-right">
          {/* Status Filter Dropdown (Only for multiple-day periods: Week, Month, All Time; hidden on single-day Today view) */}
          {timeRange !== "TODAY" && !selectedCalendarDate && (
            <div className="att-status-select-wrapper" ref={statusDropdownRef}>
              <button
                type="button"
                className={`att-status-select-btn ${statusFilter !== "ALL" ? "active" : ""} ${showStatusDropdown ? "open" : ""}`}
                onClick={() => setShowStatusDropdown(!showStatusDropdown)}
                title={statusFilter === "ALL" ? "Filter by status" : `Filtered: ${STATUS_FILTER_OPTIONS.find(o => o.key === statusFilter)?.label || statusFilter}`}
                aria-label="Filter records by status"
              >
                <FiFilter />
                <span>{statusFilter === "ALL" ? "All Statuses" : STATUS_FILTER_OPTIONS.find(o => o.key === statusFilter)?.label || statusFilter}</span>
                {statusFilter !== "ALL" && <span className="att-filter-active-dot" />}
                <FiChevronDown className={`att-chevron-icon ${showStatusDropdown ? "rotate" : ""}`} />
              </button>

              {showStatusDropdown && (
                <div className="att-filter-dropdown-menu">
                  <div className="att-filter-dropdown-header">
                    <span className="att-filter-header-title">Filter by Status</span>
                    {statusFilter !== "ALL" && (
                      <button
                        type="button"
                        className="att-filter-reset-btn"
                        onClick={() => {
                          setStatusFilter("ALL");
                          setShowStatusDropdown(false);
                        }}
                      >
                        Reset
                      </button>
                    )}
                  </div>

                  <div className="att-filter-dropdown-list">
                    {STATUS_FILTER_OPTIONS.map((opt) => {
                      const isSelected = statusFilter === opt.key;
                      return (
                        <button
                          key={opt.key}
                          type="button"
                          className={`att-filter-dropdown-item ${isSelected ? "active" : ""}`}
                          onClick={() => {
                            setStatusFilter(opt.key);
                            setShowStatusDropdown(false);
                          }}
                        >
                          <div className="att-filter-item-left">
                            <span className={`att-filter-dot ${opt.dotClass}`} />
                            <span className="att-filter-item-label">{opt.label}</span>
                          </div>
                          {isSelected && (
                            <span className="att-filter-check-icon">
                              <FiCheck />
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Month Selector Dropdown */}
          <div className="att-month-select-wrapper" ref={monthDropdownRef}>
            <button
              type="button"
              className="att-month-select-btn"
              onClick={() => setShowMonthDropdown(!showMonthDropdown)}
            >
              <span>{MONTH_NAMES[currentMonth]} {currentYear}</span>
              <FiChevronDown />
            </button>

            {showMonthDropdown && (
              <div className="att-month-dropdown-menu">
                {monthOptions.map((opt) => (
                  <button
                    key={`${opt.year}-${opt.month}`}
                    type="button"
                    className={`att-month-dropdown-item ${opt.year === currentYear && opt.month === currentMonth ? "active" : ""}`}
                    onClick={() => {
                      setCurrentYear(opt.year);
                      setCurrentMonth(opt.month);
                      setTimeRange("MONTH");
                      setSelectedCalendarDate(null);
                      setShowMonthDropdown(false);
                    }}
                  >
                    <span>{opt.label}</span>
                    {opt.year === currentYear && opt.month === currentMonth && <FiCheck />}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Export Buttons (Excel, PDF, CSV) with Break & OT */}
          <div className="att-export-btn-group">
            <button
              type="button"
              className="att-export-btn att-export-btn-excel"
              onClick={handleExportExcel}
              disabled={exportingType !== null}
              title="Download Attendance as Excel Sheet (.xlsx) with Break and OT"
            >
              <FaFileExcel className="att-export-icon excel" />
              <span>{exportingType === "excel" ? "Exporting..." : "Excel"}</span>
            </button>
            <button
              type="button"
              className="att-export-btn att-export-btn-pdf"
              onClick={handleExportPDF}
              disabled={exportingType !== null}
              title="Download Attendance as PDF Document (.pdf) with Break and OT"
            >
              <FaFilePdf className="att-export-icon pdf" />
              <span>{exportingType === "pdf" ? "Exporting..." : "PDF"}</span>
            </button>
            <button
              type="button"
              className="att-export-btn att-export-btn-csv"
              onClick={handleExportCSV}
              disabled={exportingType !== null}
              title="Download Attendance as CSV File (.csv) with Break and OT"
            >
              <FaFileCsv className="att-export-icon csv" />
              <span>{exportingType === "csv" ? "Exporting..." : "CSV"}</span>
            </button>
          </div>
        </div>
      </div>


      {/* 4. Holiday Announcement Banner (Dismissible) */}
      {!holidayBannerDismissed && currentMonthHolidays.length > 0 && (
        <div className="att-holiday-banner">
          <div className="att-holiday-banner-left">
            <div className="att-holiday-icon-box">
              <FiVolume2 />
            </div>
            <div className="att-holiday-text">
              <span>
                <b>{currentMonthHolidays.length} Holiday{currentMonthHolidays.length > 1 ? "s" : ""} this month</b> -{" "}
                {currentMonthHolidays
                  .map((h) => `${formatDate(h.date)} (${h.name || h.title || "Holiday"})`)
                  .join(" • ")}
              </span>
            </div>
          </div>
          <button
            type="button"
            className="att-holiday-close-btn"
            onClick={() => setHolidayBannerDismissed(true)}
            aria-label="Dismiss banner"
          >
            <FiX />
          </button>
        </div>
      )}

      {/* 5. Main 2-Column Dashboard Layout */}
      <div className="att-main-layout">
        {/* Left Column: Attendance Records Table */}
        <div className="att-table-column">
          <div className="att-card att-table-card">
            {/* Table Header Bar */}
            <div className="att-table-card-header">
              <div className="att-table-header-title-group">
                <div className="att-table-header-icon-box">
                  <FiCalendar />
                </div>
                <div className="att-table-header-title">
                  <h3>Attendance Records</h3>
                  <p className="att-table-header-sub">Showing your attendance history for selected period</p>
                </div>
              </div>

              <div className="att-table-header-actions">
                {/* Search Bar */}
                <div className="att-search-input-box">
                  <FiSearch />
                  <input
                    type="text"
                    placeholder="Search by date or status..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                  {search && (
                    <button
                      type="button"
                      className="att-search-clear-btn"
                      onClick={() => setSearch("")}
                    >
                      <FiX />
                    </button>
                  )}
                </div>

                {/* Active Status Filter Badge (if filtered from top bar) */}
                {statusFilter !== "ALL" && (
                  <div className="att-active-filter-badge" title={`Filtered by ${statusFilter}`}>
                    <span className={`att-filter-dot ${STATUS_FILTER_OPTIONS.find(o => o.key === statusFilter)?.dotClass || ""}`} />
                    <span className="att-active-filter-text">
                      {STATUS_FILTER_OPTIONS.find(o => o.key === statusFilter)?.label || statusFilter}
                    </span>
                    <button
                      type="button"
                      className="att-active-filter-clear-btn"
                      onClick={() => setStatusFilter("ALL")}
                      title="Clear status filter"
                    >
                      <FiX />
                    </button>
                  </div>
                )}

                {/* Overtime Action Buttons */}
                <button
                  type="button"
                  className="att-header-ot-btn primary-ot"
                  onClick={() => setShowOvertimeModal(true)}
                  title="Request Overtime Shift"
                >
                  <FiClock /> Request Overtime
                </button>

                <button
                  type="button"
                  className="att-header-ot-btn secondary-ot"
                  onClick={handleOpenMyOtModal}
                  title="View your overtime requests"
                >
                  My OT Requests
                </button>
              </div>
            </div>

            {/* Attendance Table */}
            <div className="att-table-container">
              <table className="att-table">
                <thead>
                  <tr>
                    <th style={{ width: "40px" }}>#</th>
                    <th>DATE</th>
                    <th>SHIFT</th>
                    <th>LOGIN</th>
                    <th>LOGOUT</th>
                    <th>TOTAL TIME</th>
                    <th>BREAK</th>
                    <th>STATUS</th>
                    <th>LATE BY</th>
                    <th style={{ textAlign: "center", width: "70px" }}>ACTIONS</th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedRecords.length === 0 ? (
                    <tr>
                      <td colSpan="10">
                        <div className="att-empty-state">
                          <FiClock className="att-empty-icon" />
                          <p className="att-empty-title">No attendance records found</p>
                          <p className="att-empty-desc">Try clearing your filters or selecting a different month.</p>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    paginatedRecords.map((item, idx) => {
                      const rowNumber = (currentPage - 1) * itemsPerPage + idx + 1;
                      const normStatus = getNormalizedStatus(item.status, item.date, item);
                      const isLate = normStatus === "LATE" || Boolean(item.lateBy && item.lateBy !== "-" && item.lateBy !== "00:00:00");
                      const displayLogin = getRecordLoginDisplay(item);
                      const displayLogout = getRecordLogoutDisplay(item);

                      const formattedShiftTime = getRecordShiftDisplay(item);
                      const isSpecialDay =
                        normStatus === "WEEKLY OFF" ||
                        normStatus === "HOLIDAY" ||
                        normStatus === "ON LEAVE";

                      return (
                        <tr key={item._id || item.dateKey || item.date || idx}>
                          <td className="att-col-idx">{rowNumber}</td>
                          <td className="att-col-date">{formatDate(item.date)}</td>
                          <td className="att-col-shift">
                            {isSpecialDay ? (
                              <span className="att-shift-special">
                                {normStatus === "WEEKLY OFF"
                                  ? "Weekly Off"
                                  : normStatus === "HOLIDAY"
                                  ? "Holiday"
                                  : "On Leave"}
                              </span>
                            ) : (
                              <div className="att-shift-cell">
                                <span className="att-shift-name">{item.shiftName || "General Shift"}</span>
                                {formattedShiftTime && formattedShiftTime !== "--" && (
                                  <span className="att-shift-time">{formattedShiftTime}</span>
                                )}
                              </div>
                            )}
                          </td>
                          <td>
                            {displayLogin && displayLogin !== "-" && displayLogin !== "--" ? (
                              <div className="att-time-cell">
                                <span className={`att-time-dot ${isLate ? "late" : "on-time"}`} />
                                <span>{displayLogin}</span>
                              </div>
                            ) : (
                              <span style={{ color: "#94a3b8" }}>--</span>
                            )}
                          </td>
                          <td>
                            {displayLogout && displayLogout !== "-" && displayLogout !== "--" ? (
                              <div className="att-logout-cell-group">
                                <div className="att-time-cell">
                                  <span className="att-time-dot on-time" />
                                  <span>{displayLogout}</span>
                                </div>
                                {item.autoClockout && (
                                  <span className="att-auto-clockout-tag">Auto Clock Out</span>
                                )}
                              </div>
                            ) : (
                              <span style={{ color: "#94a3b8" }}>--</span>
                            )}
                          </td>
                          <td style={{ fontWeight: 600, color: "#1e293b" }}>
                            {isSpecialDay ||
                            normStatus === "ABSENT" ||
                            !displayLogin ||
                            displayLogin === "-" ||
                            displayLogin === "--" ||
                            !(item.totalTime || item.workingHours) ||
                            (item.totalTime || item.workingHours) === "00:00:00" ? (
                              <span style={{ color: "#94a3b8", fontWeight: 400 }}>—</span>
                            ) : (
                              item.totalTime || item.workingHours
                            )}
                          </td>
                          <td className="att-col-break" style={{ color: "#475569" }}>
                            {item.breakMinutes || item.breaks?.length || item.autoBreaks?.length ? (
                              <div className="att-break-cell-wrap">
                                <span title={item.grossTime ? `Gross ${item.grossTime}` : undefined}>
                                  {formatBreakLabel(item.breakMinutes)}
                                </span>
                                <AttendanceBreaks record={item} compact />
                              </div>
                            ) : (
                              <span style={{ color: "#94a3b8" }}>—</span>
                            )}
                          </td>
                          <td>
                            {(() => {
                              const hasApprovedOt = Boolean(item.hasOvertimeApproved);
                              const hasOtDuration = Boolean(item.overTime && item.overTime !== "00:00:00");
                              const isPresentWithOt = (normStatus === "PRESENT" || normStatus === "LATE") && hasApprovedOt && hasOtDuration;
                              return (
                                <>
                                  <span
                                    className={`att-status-pill ${
                                      isPresentWithOt
                                        ? "present-overtime"
                                        : normStatus === "PRESENT"
                                        ? "present"
                                        : normStatus === "LATE"
                                        ? "late"
                                        : normStatus === "HALF DAY"
                                        ? "halfday"
                                        : normStatus === "WEEKLY OFF"
                                        ? "weeklyoff"
                                        : normStatus === "HOLIDAY"
                                        ? "holiday"
                                        : normStatus === "ON LEAVE"
                                        ? "onleave"
                                        : "absent"
                                    }`}
                                  >
                                    {isPresentWithOt ? (
                                      <>
                                        <FiClock className="status-icon" /> Present + Overtime
                                      </>
                                    ) : normStatus === "PRESENT" ? (
                                      <>
                                        <FiCheck className="status-icon" /> Present
                                      </>
                                    ) : normStatus === "ABSENT" ? (
                                      <>
                                        <FiX className="status-icon" /> Absent
                                      </>
                                    ) : (
                                      normStatus
                                    )}
                                  </span>
                                  {hasApprovedOt && hasOtDuration && (
                                    <div className="att-ot-badge" title="Actual overtime duration">
                                      <FiClock /> OT: {item.overTime}
                                    </div>
                                  )}
                                </>
                              );
                            })()}
                          </td>
                          <td>
                            {item.lateBy && item.lateBy !== "-" && item.lateBy !== "00:00:00" ? (
                              <span className="att-late-badge">{item.lateBy}</span>
                            ) : (
                              <span style={{ color: "#94a3b8" }}>--</span>
                            )}
                          </td>
                          <td style={{ textAlign: "center" }}>
                            <button
                              type="button"
                              className="att-action-view-btn"
                              title="View Log Details"
                              onClick={() => {
                                setSelectedDayRecord(item);
                                setShowDetailModal(true);
                              }}
                            >
                              <FiEye />
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination Controls */}
            {totalPages > 1 && (
              <div className="att-table-pagination">
                <div className="att-pagination-info">
                  Showing <b>{(currentPage - 1) * itemsPerPage + 1}</b> to{" "}
                  <b>{Math.min(currentPage * itemsPerPage, filteredRecords.length)}</b> of{" "}
                  <b>{filteredRecords.length}</b> records
                </div>

                <div className="att-pagination-buttons">
                  <button
                    type="button"
                    className="att-page-btn arrow"
                    disabled={currentPage === 1}
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  >
                    <FiChevronLeft />
                  </button>

                  {visiblePages.map((pageNum) => (
                    <button
                      key={pageNum}
                      type="button"
                      className={`att-page-btn ${currentPage === pageNum ? "active" : ""}`}
                      onClick={() => setCurrentPage(pageNum)}
                    >
                      {pageNum}
                    </button>
                  ))}

                  <button
                    type="button"
                    className="att-page-btn arrow"
                    disabled={currentPage === totalPages}
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  >
                    <FiChevronRight />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Monthly Overview Calendar & Today's Status */}
        <div className="att-widgets-column">
          {/* Monthly Overview Calendar Widget */}
          <div className="att-card att-calendar-card">
            <div className="att-calendar-header">
              <div className="att-cal-header-left">
                <div className="att-cal-icon-box">
                  <FiCalendar />
                </div>
                <div className="att-cal-title-info">
                  <h4>Monthly Overview</h4>
                  <span className="att-cal-subtitle">
                    {MONTH_NAMES[currentMonth]} {currentYear}
                  </span>
                </div>
              </div>
              <div className="att-calendar-nav">
                <button
                  type="button"
                  className="att-cal-nav-btn"
                  onClick={handlePrevMonth}
                  title="Previous Month"
                >
                  <FiChevronLeft />
                </button>
                <button
                  type="button"
                  className="att-cal-nav-btn"
                  onClick={handleNextMonth}
                  title="Next Month"
                >
                  <FiChevronRight />
                </button>
              </div>
            </div>

            {/* Day Names Header */}
            <div className="att-cal-weekdays">
              <span>Sun</span>
              <span>Mon</span>
              <span>Tue</span>
              <span>Wed</span>
              <span>Thu</span>
              <span>Fri</span>
              <span>Sat</span>
            </div>

            {/* Calendar Days Grid */}
            <div className="att-cal-days-grid">
              {calendarDays.map((cd, index) => {
                if (cd.isPadding) {
                  return (
                    <div key={`padding-${index}`} className="att-cal-day padding">
                      <span className="att-cal-day-num">{cd.day}</span>
                    </div>
                  );
                }

                const isSelected =
                  selectedCalendarDate &&
                  normalizeToDateKey(selectedCalendarDate) === cd.dateKey;

                const statusClass = cd.status !== "NONE"
                  ? `status-${cd.status.toLowerCase().replace(/\s+/g, "")}`
                  : "";

                return (
                  <button
                    key={cd.dateKey}
                    type="button"
                    className={`att-cal-day ${statusClass} ${cd.isToday ? "today" : ""} ${isSelected ? "selected" : ""}`}
                    onClick={() => {
                      if (isSelected) {
                        setSelectedCalendarDate(null);
                      } else {
                        const [y, m, d] = cd.dateKey.split("-").map(Number);
                        setSelectedCalendarDate(new Date(y, m - 1, d));
                      }
                    }}
                    title={`${cd.dateKey}: ${cd.status}`}
                  >
                    <span className="att-cal-day-num">{cd.day}</span>
                    {cd.status !== "NONE" && (
                      <span
                        className={`att-cal-day-dot dot-${cd.status.toLowerCase().replace(/\s+/g, "")}`}
                      />
                    )}
                  </button>
                );
              })}
            </div>

            {/* Calendar Status Legend */}
            <div className="att-calendar-legend">
              <div className="att-legend-item">
                <span className="att-legend-dot dot-present" />
                <span>Present</span>
              </div>
              <div className="att-legend-item">
                <span className="att-legend-dot dot-absent" />
                <span>Absent</span>
              </div>
              <div className="att-legend-item">
                <span className="att-legend-dot dot-late" />
                <span>Late</span>
              </div>
              <div className="att-legend-item">
                <span className="att-legend-dot dot-halfday" />
                <span>Half Day</span>
              </div>
              <div className="att-legend-item">
                <span className="att-legend-dot dot-onleave" />
                <span>On Leave</span>
              </div>
              <div className="att-legend-item">
                <span className="att-legend-dot dot-holiday" />
                <span>Holiday</span>
              </div>
              <div className="att-legend-item">
                <span className="att-legend-dot dot-weeklyoff" />
                <span>Weekly Off</span>
              </div>
            </div>
          </div>

          {/* Today's Status Widget */}
          <div className="att-card att-today-card">
            <div className="att-today-header">
              <div className="att-today-title-group">
                <FiClock className="att-today-title-icon" />
                <h4>Today's Status</h4>
              </div>
              <span className="att-today-date-badge">
                {todayDate.toLocaleDateString("en-US", {
                  month: "long",
                  day: "numeric",
                  year: "numeric"
                })}
              </span>
            </div>

            <div className={`att-today-status-banner ${isClockedIn ? "present" : clockOutTime ? "clocked-out" : "not-checked"}`}>
              <div className="att-today-status-left">
                <div className="att-today-status-icon-circle">
                  {isClockedIn ? <FiCheck /> : clockOutTime ? <FiClock /> : <FiAlertTriangle />}
                </div>
                <div className="att-today-status-text">
                  <h5 className="att-today-status-title">
                    {isClockedIn ? "Present" : clockOutTime ? "Clocked Out" : "Not Checked In"}
                  </h5>
                  <p className="att-today-status-subtitle">
                    {isClockedIn && (todayClockData?.login || (clockInTime ? formatTime(clockInTime) : null))
                      ? `Checked in at ${todayClockData?.login || formatTime(clockInTime)}`
                      : clockOutTime
                      ? `Clocked out at ${todayClockData?.logout || formatTime(clockOutTime)}`
                      : "No check-in recorded yet"}
                  </p>
                </div>
              </div>

              <div className="att-today-hours-right">
                <span className="att-today-hours-label">Working Hours</span>
                <span className="att-today-hours-val">
                  {String(liveWorkingTime.hours).padStart(2, "0")}:
                  {String(liveWorkingTime.minutes).padStart(2, "0")}:
                  {String(liveWorkingTime.seconds).padStart(2, "0")}
                </span>
              </div>
            </div>

            <button
              type="button"
              className="att-view-log-btn"
              onClick={handleViewTodayLog}
            >
              <FiClock />
              <span>View Detailed Log</span>
            </button>
          </div>

          {/* Today's Overtime Session Widget (Only shown if user has approved OT for today) */}
          {todayOtSession && (
            <div className="att-card att-ot-session-card">
              <div className="att-ot-session-header">
                <div className="att-ot-session-title-group">
                  <span className={`att-ot-pulse-dot ${todayOtSession.isOtRunning ? "active" : ""}`} />
                  <h4>Today's Overtime</h4>
                </div>
                <span className="att-ot-approved-badge">
                  Approved: {todayOtSession.requestedHours || 0}h Max
                </span>
              </div>

              <div className="att-ot-session-body">
                {/* Case 1: Shift is still in progress (Cannot start yet) */}
                {!todayOtSession.isShiftEnded && !todayOtSession.isOtRunning && !todayOtSession.otCompleted && (
                  <div className="att-ot-state-box locked">
                    <div className="att-ot-state-text">
                      <span className="att-ot-state-tag locked">Shift in Progress</span>
                      <p className="att-ot-state-msg">
                        Your regular shift ends at <strong>{todayOtSession.shiftEndFormatted || todayOtSession.shiftEndStr || "7:00 PM"}</strong>.
                        Overtime tracking will be enabled once your regular shift ends.
                      </p>
                    </div>
                    <button
                      type="button"
                      className="att-ot-action-btn locked"
                      disabled
                      title="You can start overtime after regular shift ends"
                    >
                      <FiClock />
                      <span>Shift Ends at {todayOtSession.shiftEndFormatted || todayOtSession.shiftEndStr || "7:00 PM"}</span>
                    </button>
                  </div>
                )}

                {/* Case 2: Shift ended & Ready to Start Overtime */}
                {todayOtSession.isShiftEnded && !todayOtSession.isOtRunning && !todayOtSession.otCompleted && (
                  <div className="att-ot-state-box ready">
                    <div className="att-ot-state-text">
                      <span className="att-ot-state-tag ready">Ready for Overtime</span>
                      <p className="att-ot-state-msg">
                        Regular shift ended at <strong>{todayOtSession.shiftEndFormatted || todayOtSession.shiftEndStr}</strong>. Click below to start your overtime shift.
                      </p>
                    </div>
                    <button
                      type="button"
                      className="att-ot-action-btn start"
                      onClick={handleStartOvertime}
                      disabled={actioningOt}
                    >
                      <FiPlay />
                      <span>{actioningOt ? "Starting..." : "Start OT"}</span>
                    </button>
                  </div>
                )}

                {/* Case 3: Overtime is currently Running */}
                {todayOtSession.isOtRunning && (
                  <div className="att-ot-state-box running">
                    <div className="att-ot-timer-banner">
                      <span className="att-ot-timer-label">OVERTIME IN PROGRESS</span>
                      <div className="att-ot-timer-digits">
                        {formatOtDuration(liveOtSeconds)}
                      </div>
                      <span className="att-ot-timer-detail">
                        Started at {formatTime(todayOtSession.otStartTime)} • Max Limit: {todayOtSession.requestedHours}h
                      </span>
                    </div>
                    <button
                      type="button"
                      className="att-ot-action-btn stop"
                      onClick={handleStopOvertime}
                      disabled={actioningOt}
                    >
                      <FiSquare />
                      <span>{actioningOt ? "Stopping..." : "Stop OT"}</span>
                    </button>
                  </div>
                )}

                {/* Case 4: Overtime Completed Today */}
                {todayOtSession.otCompleted && (
                  <div className="att-ot-state-box completed">
                    <div className="att-ot-completed-head">
                      <div className="att-ot-check-circle">
                        <FiCheck />
                      </div>
                      <div>
                        <span className="att-ot-state-tag completed">Overtime Recorded</span>
                        <p className="att-ot-state-msg">
                          Completed for today. Validated and integrated into attendance & payroll.
                        </p>
                      </div>
                    </div>

                    <div className="att-ot-stats-row">
                      <div className="att-ot-stat-card">
                        <span className="att-stat-label">Counted OT</span>
                        <span className="att-stat-val highlight">{todayOtSession.overTime || "00:00:00"}</span>
                      </div>
                      <div className="att-ot-stat-card">
                        <span className="att-stat-label">Approved Cap</span>
                        <span className="att-stat-val">{todayOtSession.requestedHours} hrs</span>
                      </div>
                      {todayOtSession.earnedAmount > 0 && (
                        <div className="att-ot-stat-card">
                          <span className="att-stat-label">OT Earnings</span>
                          <span className="att-stat-val earn">+₹{todayOtSession.earnedAmount}</span>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 6. Day Log Details Modal (Rendered to document.body via Portal) */}
      {showDetailModal &&
        selectedDayRecord &&
        createPortal(
          <div
            className="att-modal-overlay"
            onClick={() => setShowDetailModal(false)}
          >
            <div
              className="att-modal-card"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Modal Header */}
              <div className="att-modal-header">
                <div className="att-modal-header-text">
                  <h3>Attendance Details</h3>
                  <p>{formatDate(selectedDayRecord.date)}</p>
                </div>
                <button
                  type="button"
                  className="att-modal-close-btn"
                  onClick={() => setShowDetailModal(false)}
                  aria-label="Close details modal"
                >
                  <FiX />
                </button>
              </div>

              {/* Modal Body */}
              <div className="att-modal-body">
                {/* Primary Stats Grid */}
                <div className="att-modal-stats-grid">
                  <div className="att-modal-stat-box">
                    <span className="att-modal-stat-lbl">Status</span>
                    {(() => {
                      const statusVal = getNormalizedStatus(
                        selectedDayRecord.status,
                        selectedDayRecord.date,
                        selectedDayRecord
                      );
                      return (
                        <span
                          className={`att-status-pill ${
                            statusVal === "PRESENT"
                              ? "present"
                              : statusVal === "LATE"
                              ? "late"
                              : statusVal === "HALF DAY"
                              ? "halfday"
                              : statusVal === "HOLIDAY"
                              ? "holiday"
                              : "absent"
                          }`}
                        >
                          {statusVal}
                        </span>
                      );
                    })()}
                  </div>

                  <div className="att-modal-stat-box">
                    <span className="att-modal-stat-lbl">Shift</span>
                    <span className="att-modal-stat-val">
                      {getRecordShiftDisplay(selectedDayRecord)}
                    </span>
                  </div>

                  <div className="att-modal-stat-box">
                    <span className="att-modal-stat-lbl">Login Time</span>
                    <span className="att-modal-stat-val">
                      {getRecordLoginDisplay(selectedDayRecord)}
                    </span>
                  </div>

                  <div className="att-modal-stat-box">
                    <span className="att-modal-stat-lbl">Logout Time</span>
                    <span className="att-modal-stat-val">
                      {getRecordLogoutDisplay(selectedDayRecord)}
                    </span>
                  </div>

                  <div className="att-modal-stat-box">
                    <span className="att-modal-stat-lbl">Total Time</span>
                    <span className="att-modal-stat-val bold">
                      {selectedDayRecord.totalTime || "-"}
                    </span>
                  </div>

                  <div className="att-modal-stat-box">
                    <span className="att-modal-stat-lbl">Late By</span>
                    <span className="att-modal-stat-val">
                      {selectedDayRecord.lateBy || "-"}
                    </span>
                  </div>
                </div>

                <AttendancePunchDetails record={selectedDayRecord} />

                {/* Additional Info / Device & Location */}
                <div className="att-modal-section">
                  <h5>Check-In Metadata</h5>
                  <div className="att-modal-meta-list">
                    <div className="att-modal-meta-item">
                      <FiSmartphone />
                      <span>Device / Browser: {selectedDayRecord.device || "Desktop Web"}</span>
                    </div>
                    {selectedDayRecord.ip && (
                      <div className="att-modal-meta-item">
                        <FiGlobe />
                        <span>IP Address: {selectedDayRecord.ip}</span>
                      </div>
                    )}
                    {selectedDayRecord.location && (
                      <div className="att-modal-meta-item">
                        <FiMapPin />
                        <span>Location: {selectedDayRecord.location}</span>
                      </div>
                    )}
                    {selectedDayRecord.autoClockout && (
                      <div className="att-modal-meta-item warning">
                        <FiAlertTriangle />
                        <span>Session was automatically ended at midnight by the system.</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Notes if any */}
                {selectedDayRecord.notes && (
                  <div className="att-modal-section">
                    <h5>Notes / Remarks</h5>
                    <p className="att-modal-notes-text">{selectedDayRecord.notes}</p>
                  </div>
                )}
              </div>

              {/* Modal Footer */}
              <div className="att-modal-footer">
                <button
                  type="button"
                  className="att-modal-primary-btn"
                  onClick={() => setShowDetailModal(false)}
                >
                  Close
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* 7. Request Overtime Modal */}
      {showOvertimeModal &&
        createPortal(
          <div
            className="att-ot-modal-overlay"
            onClick={() => setShowOvertimeModal(false)}
          >
            <div
              className="att-ot-modal"
              style={{
                maxHeight: "88vh",
                display: "flex",
                flexDirection: "column",
                overflow: "hidden",
                scrollbarWidth: "none",
                msOverflowStyle: "none"
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="att-ot-modal-header" style={{ flexShrink: 0, position: "sticky", top: 0, zIndex: 10, background: "#ffffff" }}>
                <div>
                  <h3><FiClock style={{ color: "#7c3aed" }} /> Request Overtime Shift</h3>
                  <p>Submit request for admin approval to work overtime</p>
                </div>
                <button
                  type="button"
                  className="att-ot-modal-close"
                  onClick={() => setShowOvertimeModal(false)}
                >
                  <FiX />
                </button>
              </div>

              <form
                onSubmit={handleSubmitOvertime}
                className="att-ot-form"
                style={{
                  display: "flex",
                  flexDirection: "column",
                  flex: 1,
                  minHeight: 0,
                  overflow: "hidden",
                  margin: 0
                }}
              >
                <div
                  className="att-ot-modal-body"
                  style={{
                    flex: 1,
                    minHeight: 0,
                    overflowY: "auto",
                    scrollbarWidth: "none",
                    msOverflowStyle: "none"
                  }}
                >
                  <div className="att-ot-field">
                    <label>Select Overtime Duration / Type</label>
                    <div className="att-ot-type-selector">
                      <button
                        type="button"
                        className={`att-ot-type-btn ${otRequestType === "SINGLE_DAY" ? "active" : ""}`}
                        onClick={() => setOtRequestType("SINGLE_DAY")}
                      >
                        Single Date
                      </button>
                      <button
                        type="button"
                        className={`att-ot-type-btn ${otRequestType === "MULTIPLE_DAYS" ? "active" : ""}`}
                        onClick={() => setOtRequestType("MULTIPLE_DAYS")}
                      >
                        Multiple Dates
                      </button>
                      <button
                        type="button"
                        className={`att-ot-type-btn ${otRequestType === "FULL_MONTH" ? "active" : ""}`}
                        onClick={() => setOtRequestType("FULL_MONTH")}
                      >
                        Full Month
                      </button>
                    </div>
                  </div>

                  {otRequestType === "SINGLE_DAY" && (
                    <div className="att-ot-field">
                      <label>Overtime Date</label>
                      <input
                        type="date"
                        value={otSingleDate}
                        onChange={(e) => setOtSingleDate(e.target.value)}
                        required
                      />
                    </div>
                  )}

                  {otRequestType === "MULTIPLE_DAYS" && (
                    <div className="att-ot-field">
                      <label>Choose and Add Dates</label>
                      <div style={{ display: "flex", gap: "8px" }}>
                        <input
                          type="date"
                          value={otNewDateInput}
                          onChange={(e) => setOtNewDateInput(e.target.value)}
                          style={{ flex: 1 }}
                        />
                        <button
                          type="button"
                          className="att-ot-btn-submit"
                          onClick={handleAddMultipleDate}
                          disabled={!otNewDateInput}
                          style={{ padding: "8px 14px", fontSize: "12px" }}
                        >
                          + Add Date
                        </button>
                      </div>

                      {otMultipleDates.length > 0 ? (
                        <div className="att-ot-chips-container">
                          {otMultipleDates.map((d) => (
                            <span key={d} className="att-ot-chip">
                              {d}
                              <button
                                type="button"
                                className="att-ot-chip-remove"
                                onClick={() => handleRemoveMultipleDate(d)}
                              >
                                <FiX />
                              </button>
                            </span>
                          ))}
                        </div>
                      ) : (
                        <small style={{ color: "#94a3b8" }}>No dates added yet.</small>
                      )}
                    </div>
                  )}

                  {otRequestType === "FULL_MONTH" && (
                    <div className="att-ot-field">
                      <label>Select Month</label>
                      <input
                        type="month"
                        value={otMonth}
                        onChange={(e) => setOtMonth(e.target.value)}
                        required
                      />
                      <small style={{ color: "#64748b" }}>
                        Overtime permission will apply to all scheduled working days in this month.
                      </small>
                    </div>
                  )}

                  {/* Calculation Type Option */}
                  <div className="att-ot-field">
                    <label style={{ fontWeight: 600, color: "#1e293b", marginBottom: "6px" }}>Calculation Type</label>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                      <button
                        type="button"
                        onClick={() => setOtCalculationType("BY_HOURS")}
                        style={{
                          padding: "10px 12px",
                          borderRadius: "8px",
                          border: otCalculationType === "BY_HOURS" ? "2px solid #7c3aed" : "1px solid #e2e8f0",
                          background: otCalculationType === "BY_HOURS" ? "#f5f3ff" : "#ffffff",
                          color: otCalculationType === "BY_HOURS" ? "#7c3aed" : "#475569",
                          fontWeight: 600,
                          cursor: "pointer",
                          textAlign: "left"
                        }}
                      >
                        <div style={{ fontSize: "13px" }}>⏱️ Calculate by Hours</div>
                        <div style={{ fontSize: "11px", color: "#64748b", fontWeight: 400, marginTop: "2px" }}>Custom overtime hours</div>
                      </button>

                      <button
                        type="button"
                        onClick={() => setOtCalculationType("FULL_DAY_PRESENT")}
                        style={{
                          padding: "10px 12px",
                          borderRadius: "8px",
                          border: otCalculationType === "FULL_DAY_PRESENT" ? "2px solid #059669" : "1px solid #e2e8f0",
                          background: otCalculationType === "FULL_DAY_PRESENT" ? "#ecfdf5" : "#ffffff",
                          color: otCalculationType === "FULL_DAY_PRESENT" ? "#059669" : "#475569",
                          fontWeight: 600,
                          cursor: "pointer",
                          textAlign: "left"
                        }}
                      >
                        <div style={{ fontSize: "13px" }}>📅 1 Full Day Present</div>
                        <div style={{ fontSize: "11px", color: "#64748b", fontWeight: 400, marginTop: "2px" }}>Counts as +1 present day</div>
                      </button>
                    </div>
                  </div>

                  {otCalculationType === "BY_HOURS" ? (
                    <div className="att-ot-field">
                      <label>Overtime Hours (Per Day)</label>
                      <select
                        value={otRequestedHours}
                        onChange={(e) => setOtRequestedHours(Number(e.target.value))}
                        style={{
                          padding: "9px 12px",
                          border: "1px solid #cbd5e1",
                          borderRadius: "8px",
                          fontSize: "13.5px",
                          width: "100%"
                        }}
                      >
                        <option value={1}>1 Hour</option>
                        <option value={2}>2 Hours</option>
                        <option value={3}>3 Hours</option>
                        <option value={4}>4 Hours</option>
                        <option value={5}>5 Hours</option>
                        <option value={6}>6 Hours</option>
                        <option value={8}>8 Hours</option>
                        <option value={9}>9 Hours (Full Day Shift)</option>
                      </select>
                      <small style={{ color: "#64748b" }}>
                        Rate: 1 Day Wage ÷ 9 hours ÷ 60 minutes.
                      </small>
                    </div>
                  ) : (
                    <div style={{ background: "#ecfdf5", border: "1px solid #a7f3d0", padding: "10px 14px", borderRadius: "8px", fontSize: "12.5px", color: "#065f46" }}>
                      <strong>✓ 1 Full Day Present:</strong> Overtime approval will add <strong>1 Additional Present Day</strong> to attendance and credit a full 1-day wage to monthly salary.
                    </div>
                  )}

                  {/* Estimated Overtime Pay Display */}
                  {userSalaryInfo?.dailyWage > 0 && (
                    <div style={{
                      background: "linear-gradient(135deg, #faf5ff 0%, #f3e8ff 100%)",
                      border: "1px solid #d8b4fe",
                      padding: "12px 14px",
                      borderRadius: "8px",
                      marginTop: "6px"
                    }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <span style={{ fontSize: "12.5px", color: "#6b21a8", fontWeight: 600 }}>
                          Estimated Overtime Amount:
                        </span>
                        <span style={{ fontSize: "16px", color: "#7c3aed", fontWeight: 800 }}>
                          ₹{(() => {
                            const daysCount = otRequestType === "SINGLE_DAY" ? 1 : otRequestType === "MULTIPLE_DAYS" ? (otMultipleDates.length || 1) : 30;
                            if (otCalculationType === "FULL_DAY_PRESENT") {
                              return (userSalaryInfo.dailyWage * daysCount).toFixed(2);
                            }
                            return (userSalaryInfo.hourlyWage * otRequestedHours * daysCount).toFixed(2);
                          })()}
                        </span>
                      </div>
                      <div style={{ fontSize: "11px", color: "#7e22ce", marginTop: "4px" }}>
                        Based on Monthly Gross: ₹{userSalaryInfo.monthlyGross?.toLocaleString()} | 1 Day Wage: ₹{userSalaryInfo.dailyWage?.toFixed(2)} | 1 Hr Wage: ₹{userSalaryInfo.hourlyWage?.toFixed(2)}
                      </div>
                    </div>
                  )}

                  <div className="att-ot-field">
                    <label>Reason / Task Description</label>
                    <textarea
                      rows="3"
                      value={otReason}
                      onChange={(e) => setOtReason(e.target.value)}
                      placeholder="e.g., Deliver pending client project deliverables, critical system release, etc."
                      required
                    />
                  </div>
                </div>

                <div className="att-ot-modal-footer" style={{ flexShrink: 0, position: "sticky", bottom: 0, zIndex: 10, background: "#ffffff" }}>
                  <button
                    type="button"
                    className="att-ot-btn-cancel"
                    onClick={() => setShowOvertimeModal(false)}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="att-ot-btn-submit"
                    disabled={otSubmitting}
                  >
                    {otSubmitting ? "Submitting..." : "Submit to Admin"}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

      {/* 8. My Overtime Requests History Modal */}
      {showMyOvertimeModal &&
        createPortal(
          <div
            className="att-ot-modal-overlay"
            onClick={() => setShowMyOvertimeModal(false)}
          >
            <div
              className="att-ot-modal"
              style={{
                maxWidth: "600px",
                maxHeight: "85vh",
                display: "flex",
                flexDirection: "column",
                overflow: "hidden",
                scrollbarWidth: "none",
                msOverflowStyle: "none"
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="att-ot-modal-header" style={{ flexShrink: 0, position: "sticky", top: 0, zIndex: 10, background: "#ffffff" }}>
                <div>
                  <h3><FiClock style={{ color: "#7c3aed" }} /> My Overtime Requests</h3>
                  <p>Track approval status of your overtime requests</p>
                </div>
                <button
                  type="button"
                  className="att-ot-modal-close"
                  onClick={() => setShowMyOvertimeModal(false)}
                >
                  <FiX />
                </button>
              </div>

              <div
                className="att-ot-modal-body"
                style={{
                  flex: 1,
                  minHeight: 0,
                  overflowY: "auto",
                  scrollbarWidth: "none",
                  msOverflowStyle: "none"
                }}
              >
                {loadingMyOt ? (
                  <p style={{ textAlign: "center", color: "#64748b", margin: "20px 0" }}>
                    Loading your requests...
                  </p>
                ) : myOvertimeRequests.length === 0 ? (
                  <p style={{ textAlign: "center", color: "#94a3b8", margin: "30px 0" }}>
                    No overtime requests submitted yet.
                  </p>
                ) : (
                  myOvertimeRequests.map((req) => (
                    <div key={req._id} className="att-ot-request-card">
                      <div className="att-ot-request-top">
                        <strong style={{ fontSize: "13px", color: "#1e293b" }}>
                          {req.requestType === "SINGLE_DAY"
                            ? "Single Day Overtime"
                            : req.requestType === "MULTIPLE_DAYS"
                            ? `Multiple Days (${req.dateKeys?.length || 0} dates)`
                            : `Full Month (${req.month})`}
                        </strong>
                        <span
                          className={`att-ot-status-badge ${
                            req.status?.toLowerCase() || "pending"
                          }`}
                        >
                          {req.status}
                        </span>
                      </div>

                      <div style={{ fontSize: "12px", color: "#475569" }}>
                        <b>Dates: </b>
                        {req.requestType === "FULL_MONTH"
                          ? req.month
                          : (req.dateKeys || []).join(", ") || "-"}
                      </div>

                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "4px", fontSize: "12px" }}>
                        <div>
                          <b>Type: </b>
                          <span style={{
                            padding: "2px 8px",
                            borderRadius: "4px",
                            fontSize: "11px",
                            fontWeight: 700,
                            background: req.calculationType === "FULL_DAY_PRESENT" ? "#ecfdf5" : "#f5f3ff",
                            color: req.calculationType === "FULL_DAY_PRESENT" ? "#059669" : "#7c3aed"
                          }}>
                            {req.calculationType === "FULL_DAY_PRESENT" ? "1 Full Day Present" : `By Hours (${req.requestedHours || 0} hrs)`}
                          </span>
                        </div>
                        {Number(req.calculatedAmount || 0) > 0 && (
                          <div style={{ fontWeight: 800, color: "#16a34a", fontSize: "13px" }}>
                            + ₹{Number(req.calculatedAmount).toFixed(2)}
                          </div>
                        )}
                      </div>

                      {req.reason && (
                        <div style={{ fontSize: "12px", color: "#64748b", marginTop: "4px" }}>
                          <b>Reason: </b>{req.reason}
                        </div>
                      )}

                      {req.rejectionReason && (
                        <div style={{ fontSize: "12px", color: "#dc2626", marginTop: "4px" }}>
                          <b>Admin Remarks: </b>{req.rejectionReason}
                        </div>
                      )}

                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "4px" }}>
                        <small style={{ color: "#94a3b8", fontSize: "11px" }}>
                          Requested on {new Date(req.createdAt).toLocaleDateString()}
                        </small>
                        {req.status === "Pending" && (
                          <button
                            type="button"
                            onClick={() => handleCancelOtRequest(req._id)}
                            style={{
                              background: "none",
                              border: "none",
                              color: "#ef4444",
                              fontSize: "12px",
                              cursor: "pointer",
                              fontWeight: 600
                            }}
                          >
                            Cancel Request
                          </button>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>

              <div className="att-ot-modal-footer" style={{ flexShrink: 0, position: "sticky", bottom: 0, zIndex: 10, background: "#ffffff" }}>
                <button
                  type="button"
                  className="att-ot-btn-cancel"
                  onClick={() => setShowMyOvertimeModal(false)}
                >
                  Close
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};

export default Attendance;
