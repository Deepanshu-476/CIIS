import { accountStorage } from '../utils/authSession';
import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  AppBar,
  Toolbar,
  IconButton,
  Typography,
  Box,
  Tooltip,
  Badge,
  Menu,
  MenuItem,
  useTheme,
  CircularProgress,
  Snackbar,
  Alert,
  Button,
} from "@mui/material";
import LogoutIcon from "@mui/icons-material/Logout";
import MenuIcon from "@mui/icons-material/Menu";
import NotificationsIcon from "@mui/icons-material/Notifications";
import CloseIcon from "@mui/icons-material/Close";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import ErrorIcon from "@mui/icons-material/Error";
import InfoIcon from "@mui/icons-material/Info";
import WarningIcon from "@mui/icons-material/Warning";
import VolumeUpIcon from "@mui/icons-material/VolumeUp";
import VolumeOffIcon from "@mui/icons-material/VolumeOff";
import { useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../../src/context/useAuth";
import { useSocket } from "../../src/context/SocketContext";
import { useNotification } from "../../src/context/NotificationContext";
import logo from "/logoo.png";
import axios from "axios";
import API_URL from "../../src/config";
import Swal from "sweetalert2";
import { handleAppLogout } from "../utils/logoutModal";
import { openNotificationRoute } from "../../src/utils/notificationNavigation";
import { preloadRouteChunk } from "../../src/utils/routePreloader";

const UNREAD_COUNT_CACHE_TTL = 30000;

const Header = ({ toggleSidebar, isMobile, isDashboard = false }) => {
  const { user } = useAuth();

  const isClient = user?.companyRole === "client";
  const { 
    onNewNotification = () => () => {}, 
    markAsRead = async () => {},
    voiceAlertsEnabled = false,
    setVoiceAlertsEnabled,
  } = useSocket();
  const { showToast = () => {} } = useNotification();
  
  const theme = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const isAlertsPage = location.pathname === "/ciisUser/alert" || location.pathname.endsWith("/alert");

  const [notifications, setNotifications] = useState([]);
  const [anchorEl, setAnchorEl] = useState(null);
  const [loading, setLoading] = useState(false);
  const [hasFetched, setHasFetched] = useState(false);
  const [toast, setToast] = useState({
    open: false,
    message: "",
    type: "info"
  });

  
  const [localUnreadCount, setLocalUnreadCount] = useState(0);
  const unreadFetchInFlightRef = useRef(false);
  const lastUnreadFetchAtRef = useRef(0);
  const notificationsFetchInFlightRef = useRef(false);
  const lastNotificationsFetchAtRef = useRef(0);

  const getDismissedNotificationKey = () =>
    `dismissedNotifications:${user?._id || user?.id || "anonymous"}`;

  const getUnreadCountCacheKey = () =>
    `unreadCountCache:${user?._id || user?.id || "anonymous"}`;

  const readUnreadCountCache = () => {
    try {
      const cached = JSON.parse(accountStorage.getItem(getUnreadCountCacheKey()) || "null");
      if (!cached || Date.now() - cached.savedAt >= UNREAD_COUNT_CACHE_TTL) return null;
      return Number(cached.count) || 0;
    } catch {
      return null;
    }
  };

  const writeUnreadCountCache = (count) => {
    try {
      accountStorage.setItem(getUnreadCountCacheKey(), JSON.stringify({ count, savedAt: Date.now() }));
      accountStorage.setItem("unreadCount", count);
    } catch {
      // Local storage can be unavailable in restricted browser modes.
    }
  };

  const readDismissedNotificationIds = () => {
    try {
      const stored = accountStorage.getItem(getDismissedNotificationKey());
      return new Set(JSON.parse(stored || "[]").map(String));
    } catch (error) {
      console.error("Error reading dismissed notifications:", error);
      return new Set();
    }
  };

  const rememberDismissedNotificationIds = (ids) => {
    const normalizedIds = ids.filter(Boolean).map(String);
    if (!normalizedIds.length) return;

    const dismissedIds = readDismissedNotificationIds();
    normalizedIds.forEach(id => dismissedIds.add(id));
    const nextIds = Array.from(dismissedIds).slice(-300);
    accountStorage.setItem(getDismissedNotificationKey(), JSON.stringify(nextIds));
  };

  const formatSystemNotification = (notification = {}) => ({
    ...notification,
    id: notification._id || notification.id,
    msg: notification.message || notification.title || "New notification",
    time: notification.createdAt || notification.updatedAt || new Date(),
    type: notification.type || "system",
    category: notification.priority === "high" ? "system-high" : "system",
    read: notification.isRead === true,
    targetPath: notification.targetPath || notification.data?.targetPath,
    targetScreen: notification.targetScreen || notification.data?.targetScreen,
  });

  
  const combineDateTime = (dueDate, dueTime) => {
    if (!dueDate) return null;
    
    try {
      
      let dateObj;
      if (dueDate instanceof Date) {
        dateObj = dueDate;
      } else {
        dateObj = new Date(dueDate);
      }
      
      
      if (isNaN(dateObj.getTime())) return null;
      
      
      if (dueTime) {
        const [hours, minutes] = dueTime.split(':');
        if (hours && minutes) {
          dateObj.setHours(parseInt(hours, 10), parseInt(minutes, 10), 0, 0);
        }
      } else {
        
        dateObj.setHours(23, 59, 59, 999);
      }
      
      return dateObj;
    } catch (error) {
      console.error('Error combining date/time:', error);
      return null;
    }
  };

  
  const fetchUnreadCount = async (force = false) => {
    const token = accountStorage.getItem("token");
    if (!token) return;

    const now = Date.now();
    const cachedCount = !force ? readUnreadCountCache() : null;
    if (cachedCount !== null) {
      setLocalUnreadCount(cachedCount);
      setHasFetched(true);
      return;
    }

    if (!force && (unreadFetchInFlightRef.current || now - lastUnreadFetchAtRef.current < 30000)) {
      return;
    }

    unreadFetchInFlightRef.current = true;
    lastUnreadFetchAtRef.current = now;

    try {
      const headers = { Authorization: `Bearer ${token}` };
      const response = await axios.get(`${API_URL}/notifications/unread-count`, { headers, _skipErrorNotify: true });
      
      const count = response.data?.data?.unreadCount || 0;
      setLocalUnreadCount(count);
      writeUnreadCountCache(count);
      setHasFetched(true);
      void 0;
      
    } catch (err) {
      console.error("Error fetching unread count:", err);
      
      const storedUnread = accountStorage.getItem('unreadCount');
      if (storedUnread) {
        setLocalUnreadCount(parseInt(storedUnread, 10));
      }
    } finally {
      unreadFetchInFlightRef.current = false;
    }
  };

  useEffect(() => {
    const stored = accountStorage.getItem('unreadCount');
    if (stored) {
      setLocalUnreadCount(parseInt(stored, 10));
    }
  }, []);

  
  useEffect(() => {
    void 0;
    
    
    const unsubscribe = onNewNotification((notification) => {
      void 0;
      
      
      setNotifications(prev => {
        
        const exists = prev.some(n => n._id === notification._id || n.id === notification.id);
        
        if (!exists) {
          if (notification.type === "meeting") {
            void 0;
          }

          const route = notification.targetPath || notification.data?.targetPath;
          if (route && Notification.permission === "granted") {
            try {
              const browserNotification = new Notification(notification.title || "New notification", {
                body: notification.message || "",
                data: { route },
                icon: "/logoo.png"
              });
              browserNotification.onclick = () => {
                window.focus();
                navigate(route);
              };
            } catch (error) {
              console.error("Browser notification failed:", error);
            }
          }

          setLocalUnreadCount(prevCount => {
            const newCount = prevCount + 1;
            accountStorage.setItem('unreadCount', newCount);
            return newCount;
          });

          const formattedNotification = formatSystemNotification({
            ...notification,
            isRead: false,
          });
          
          return [formattedNotification, ...prev];
        }
        
        return prev;
      });
    });

    return () => {
      unsubscribe?.();
    };
  }, [onNewNotification]);

  
  useEffect(() => {
    if (isAlertsPage) {
      const stored = accountStorage.getItem('unreadCount');
      if (stored) {
        setLocalUnreadCount(parseInt(stored, 10));
      }
      return undefined;
    }

    if (!hasFetched) {
      fetchUnreadCount(false);
    }

    return () => {
    };
  }, [isAlertsPage]);

  
  const fetchNotifications = async (silent = false, force = false) => {
    const token = accountStorage.getItem("token");
    if (!token) return;

    const now = Date.now();
    if (!force && (notificationsFetchInFlightRef.current || now - lastNotificationsFetchAtRef.current < 60000)) {
      return;
    }

    notificationsFetchInFlightRef.current = true;
    lastNotificationsFetchAtRef.current = now;

    if (!silent) setLoading(true);
    
    const headers = { Authorization: `Bearer ${token}` };

    try {
      // The bell keeps only today's items. Attendance is limited to this month (without month/year
      // the API returns the whole history). /task/assigned and /groups were also requested here,
      // but their replies have no `data` field, so they never added anything and were dropped.
      const currentMonth = new Date();
      const [
        attendanceRes,
        leavesRes,
        assetsRes,
        myTasksRes,
        alertsRes,
        systemNotificationsRes,
      ] = await Promise.allSettled([
        axios.get(`${API_URL}/attendance/list`, {
          headers,
          params: { month: currentMonth.getMonth(), year: currentMonth.getFullYear() },
          _skipErrorNotify: true
        }),
        axios.get(`${API_URL}/leaves/status`, { headers, _skipErrorNotify: true }),
        axios.get(`${API_URL}/asset-requests/my-requests`, { headers, _skipErrorNotify: true }),
        axios.get(`${API_URL}/task/my`, { headers, _skipErrorNotify: true }),
        // Newest alerts only (the bell shows today's items); the full list was several MB for managers.
        axios.get(`${API_URL}/alerts`, { headers, params: { page: 1, limit: 20 }, _skipErrorNotify: true }),
        axios.get(`${API_URL}/notifications`, {
          headers,
          params: { unreadOnly: true, limit: 100 },
          _skipErrorNotify: true
        }),
      ]);
      

      const all = [];
      const today = new Date().toDateString();

      const backendNotifications =
        systemNotificationsRes.status === "fulfilled"
          ? systemNotificationsRes.value?.data?.data?.notifications || []
          : [];
      const backendUnreadCount =
        systemNotificationsRes.status === "fulfilled"
          ? systemNotificationsRes.value?.data?.data?.pagination?.unreadCount
          : undefined;

      backendNotifications.forEach((item) => {
        all.push(formatSystemNotification(item));
      });

      const formatTime = (dateStr) => {
        if (!dateStr) return "";
        return new Date(dateStr).toLocaleTimeString("en-IN", {
          hour: "2-digit",
          minute: "2-digit",
        });
      };

      
      const attendanceData = attendanceRes.value?.data?.data || [];
      attendanceData.forEach((item) => {
        if (item.inTime) all.push({ 
          id: `attendance-in-${item._id || Date.now()}`,
          msg: `🕒 Clocked In at ${formatTime(item.inTime)}`, 
          time: item.inTime,
          type: 'info',
          read: false,
          category: 'attendance'
        });
        if (item.outTime) all.push({ 
          id: `attendance-out-${item._id || Date.now()}`,
          msg: `🏠 Clocked Out at ${formatTime(item.outTime)}`, 
          time: item.outTime,
          type: 'info',
          read: false,
          category: 'attendance'
        });
      });

      
      const leavesData = leavesRes.value?.data?.leaves || [];
      leavesData.forEach((l) => {
        const emoji =
          l.status?.toLowerCase() === "approved"
            ? "✅"
            : l.status?.toLowerCase() === "pending"
            ? "⏳"
            : "❌";
        const type = l.status?.toLowerCase() === "approved" ? 'success' : 
                    l.status?.toLowerCase() === "pending" ? 'warning' : 'error';
        all.push({
          id: `leave-${l._id || Date.now()}`,
          msg: `${emoji} Leave ${l.status}: ${l.type}`,
          time: l.updatedAt || l.startDate,
          type: type,
          read: false,
          category: 'leave',
          data: l
        });
      });

      
      const assetsData = assetsRes.value?.data?.requests || [];
      assetsData.forEach((a) => {
        const type = a.status?.toLowerCase() === 'approved' ? 'success' :
                    a.status?.toLowerCase() === 'pending' ? 'warning' : 'info';
        all.push({
          id: `asset-${a._id || Date.now()}`,
          msg: `💻 Asset Request: ${a.assetName} — ${a.status.toUpperCase()}`,
          time: a.updatedAt,
          type: type,
          read: false,
          category: 'asset'
        });
      });

      
      const groupedTasks = myTasksRes.value?.data?.groupedTasks || {};
      
      Object.keys(groupedTasks).forEach((dateKey) => {
        groupedTasks[dateKey].forEach((t) => {
          const status =
            t.statusInfo?.find(
              (s) => s.userId === user?._id || s.user === user?._id
            )?.status || "N/A";

          if (status.toLowerCase() === "completed") return;

          all.push({
            id: `task-${t._id || Date.now()}`,
            msg: `🧾 Task Update: ${t.title} (${status})`,
            time: t.createdAt,
            type: 'info',
            read: false,
            category: 'task',
            dueDateTime: combineDateTime(t.dueDate, t.dueTime),
            taskData: t
          });
        });
      });

      
      // /alerts returns `alerts`; reading `data` meant alerts never reached the bell.
      const alertData = alertsRes.value?.data?.alerts || alertsRes.value?.data?.data || [];
      alertData.forEach((a) => {
        all.push({ 
          id: `alert-${a._id || Date.now()}`,
          msg: `🚨 ${a.message}`, 
          time: a.createdAt,
          type: 'warning',
          read: false,
          category: 'alert'
        });
      });

      
      const sorted = all.sort((a, b) => {
        
        if (a.category === 'overdue' && b.category !== 'overdue') return -1;
        if (a.category !== 'overdue' && b.category === 'overdue') return 1;
        
        return new Date(b.time) - new Date(a.time);
      });
      
      
      
      const dismissedIds = readDismissedNotificationIds();
      const filteredNotifications = sorted.filter((n) => {
        const notificationId = String(n.id || n._id || "");
        if (n._id) return n.isRead === false;
        if (notificationId && dismissedIds.has(notificationId)) return false;
        return n.category === 'overdue' || new Date(n.time).toDateString() === today;
      });

      setNotifications(filteredNotifications);
      if (typeof backendUnreadCount === 'number') {
        setLocalUnreadCount(backendUnreadCount);
        accountStorage.setItem('unreadCount', backendUnreadCount);
      }
      setHasFetched(true);
      
      if (!silent && filteredNotifications.length > 0) {
        const overdueCount = filteredNotifications.filter(n => n.category === 'overdue').length;
        if (overdueCount > 0) {
          showToast(`⚠️ ${overdueCount} overdue task${overdueCount > 1 ? 's' : ''} found!`, 'error', 5000);
        } else {
          showToast(`${filteredNotifications.length} new notification(s)`, 'info', 3000);
        }
      }
      
    } catch (err) {
      console.error("Error fetching notifications:", err);
      if (!silent) {
        showToast("Failed to fetch notifications", 'error', 3000);
      }
    } finally {
      notificationsFetchInFlightRef.current = false;
      setLoading(false);
    }
  };

  
  const handleNotificationClick = useCallback(async (e) => {
    setAnchorEl(e.currentTarget);

    // Opening the bell always loads the latest list. Before, a silent, throttled fetch left the panel
    // on "No notifications for today" while 4000+ were unread (QA B02). Show the spinner while the
    // list is empty so the empty state only appears after the reply.
    if (!notifications.length) setLoading(true);
    await fetchNotifications(true, true);
  }, [fetchNotifications, notifications.length]);

  const handleNotificationClose = useCallback(() => {
    setAnchorEl(null);
  }, []);

  
  const handleMarkAsRead = async (notification, index) => {
    try {
      const shouldDecreaseCount =
        (notification._id && notification.isRead === false) ||
        (notification.category === 'overdue' && notification.read === false);
      const notificationId = notification.id || notification._id;

      rememberDismissedNotificationIds([notificationId]);

      
      setNotifications(prev => prev.filter((_, i) => i !== index));
      
      if (shouldDecreaseCount) {
        
        setLocalUnreadCount(prev => {
          const newCount = Math.max(0, prev - 1);
          accountStorage.setItem('unreadCount', newCount);
          return newCount;
        });
      }
      
      
      if (notification._id) {
        await markAsRead(notification._id);
        const token = accountStorage.getItem("token");
        if (token) {
          await axios.patch(`${API_URL}/notifications/${notification._id}/read`, {}, {
            headers: { Authorization: `Bearer ${token}` }
          }).catch(() => {});
        }
      }
      
      showToast('Notification marked as read', 'success', 2000);
    } catch (error) {
      console.error('Error marking as read:', error);
    }
  };

  const handleOpenNotification = async (notification, index) => {
    await handleMarkAsRead(notification, index);
    setAnchorEl(null);
    openNotificationRoute(navigate, notification);
  };

  
  const handleMarkAllAsRead = async () => {
    try {
      rememberDismissedNotificationIds(notifications.map(n => n.id || n._id));

      
      const promises = notifications.map((n) => {
        if (n._id) {
          return markAsRead(n._id);
        }
        return Promise.resolve();
      });
      
      await Promise.all(promises);
      const token = accountStorage.getItem("token");
      if (token) {
        await axios.patch(`${API_URL}/notifications/read-all`, {}, {
          headers: { Authorization: `Bearer ${token}` }
        }).catch(() => {});
      }
      
      
      setNotifications([]);
      setLocalUnreadCount(0);
      accountStorage.setItem('unreadCount', 0);
      
      showToast('All notifications marked as read', 'success', 3000);
    } catch (error) {
      console.error('Error marking all as read:', error);
    }
  };

  
  const handleCloseToast = () => {
    setToast(prev => ({ ...prev, open: false }));
  };

  const handleToggleVoiceAlerts = useCallback((event) => {
    event?.preventDefault?.();
    event?.stopPropagation?.();
    const next = !voiceAlertsEnabled;
    if (!next && typeof window !== 'undefined' && window.speechSynthesis) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        /* ignore speech cancel errors */
      }
    }
    setVoiceAlertsEnabled?.(next);
    showToast(
      next ? 'AI Notification Voice is ON 🔊' : 'AI Notification Voice is OFF 🔇',
      next ? 'success' : 'info',
      2500
    );
  }, [voiceAlertsEnabled, setVoiceAlertsEnabled, showToast]);

  const handleTestVoiceAlerts = useCallback((event) => {
    event?.stopPropagation?.();
    showToast('🔊 AI Voice test chal raha hai…', 'info', 2500);
    if (typeof window !== 'undefined' && window.__ciisSpeakNotification) {
      window.__ciisSpeakNotification({
        title: 'Test Notification',
        message: 'Aapka AI notification voice bilkul sahi se kaam kar raha hai.',
        type: 'system_announcement'
      });
    } else if (typeof window !== 'undefined' && window.speechSynthesis) {
      const utterance = new SpeechSynthesisUtterance('Aapka AI notification voice bilkul sahi se kaam kar raha hai.');
      utterance.rate = 1;
      window.speechSynthesis.speak(utterance);
    }
  }, [showToast]);

  
  const handleLogoClick = useCallback(() => {
    try {
      const rawSidebar = accountStorage.getItem('sidebarConfig');
      if (rawSidebar) {
        const cfg = JSON.parse(rawSidebar);
        const menuItems = Array.isArray(cfg?.menuItems) ? cfg.menuItems : (Array.isArray(cfg?.items) ? cfg.items : []);
        const hasOverview = menuItems.some(item => {
          const id = String(item?.id || '').toLowerCase();
          const p = String(item?.path || '').toLowerCase();
          return id === 'dashboard-overview' || p.includes('dashboard-overview');
        });
        if (hasOverview) {
          navigate("/ciisUser/dashboard-overview");
          return;
        }
      }
    } catch {}
    navigate("/ciisUser/user-dashboard");
  }, [navigate]);

  
  const handleLogout = () => {
    handleAppLogout({ navigate, redirectPath: "/" });
  };

  
  const getNotificationIcon = (type) => {
    switch(type) {
      case 'success': return <CheckCircleIcon sx={{ color: '#4caf50', fontSize: 20 }} />;
      case 'error': return <ErrorIcon sx={{ color: '#f44336', fontSize: 20 }} />;
      case 'warning': return <WarningIcon sx={{ color: '#ff9800', fontSize: 20 }} />;
      default: return <InfoIcon sx={{ color: '#2196f3', fontSize: 20 }} />;
    }
  };

  return (
    <>
      <AppBar
        position="fixed"
        color="default"
        elevation={1}
        sx={{
          zIndex: theme.zIndex.drawer + 1,
          backgroundColor: theme.palette.background.paper,
          borderBottom: `1px solid ${theme.palette.divider}`,
          height: isMobile ? 56 : 64,
          justifyContent: "center",
        }}
      >
        <Toolbar
          disableGutters
          sx={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            px: isMobile ? 1.5 : 3,
            minHeight: "100% !important",
            width: "100%",
          }}
        >
          
          <Box sx={{ display: "flex", alignItems: "center", gap: isMobile ? 1 : 2 }}>
            
            {isMobile && (
              <IconButton 
                onClick={toggleSidebar} 
                edge="start" 
                size={isMobile ? "small" : "medium"}
              >
                <MenuIcon fontSize={isMobile ? "small" : "medium"} />
              </IconButton>
            )}

                    <Typography
                        variant="h6"
                        noWrap
                        component="img"
                        src={logo}
                        alt="Logo"
                        onClick={!isClient ? handleLogoClick : undefined}
                        onMouseEnter={() => preloadRouteChunk("/ciisUser/user-dashboard")}
                        onFocus={() => preloadRouteChunk("/ciisUser/user-dashboard")}
                        sx={{
                height: isMobile ? 35 : 50,
                width: "auto",
                objectFit: "contain",
                cursor: !isClient ? "pointer" : "default",
                "&:hover": { 
                  transform: "scale(1.05)",
                  opacity: 0.9,
                  transition: "all 0.2s ease"
                },
              }}
            />
          </Box>

          <Box sx={{ flex: 1, textAlign: "center", display: { xs: "none", sm: "flex" }, alignItems: "center", justifyContent: "center" }}>
            {!isMobile && (
              <Typography
                variant="subtitle1"
                noWrap
                sx={{
                  fontWeight: 500,
                  color: theme.palette.text.secondary,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 1
                }}
              >
                Welcome, {user?.name || "User"}
              </Typography>
            )}
          </Box>

          
          <Box sx={{ display: "flex", alignItems: "center", gap: isMobile ? 1 : 2 }}>
            <Tooltip title={voiceAlertsEnabled ? "Notifications · AI Voice ON" : "Notifications · AI Voice OFF"}>
              <IconButton 
                onClick={handleNotificationClick}
                onMouseEnter={() => preloadRouteChunk("/ciisUser/alert")}
                onFocus={() => preloadRouteChunk("/ciisUser/alert")}
                sx={{
                  position: 'relative',
                  background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
                  color: 'white',
                  '&:hover': {
                    background: 'linear-gradient(135deg, #5a6fd8 0%, #6a4190 100%)',
                    transform: 'translateY(-1px)',
                    boxShadow: '0 4px 12px rgba(102, 126, 234, 0.3)',
                  },
                  transition: 'all 0.3s ease',
                  width: isMobile ? 36 : 44,
                  height: isMobile ? 36 : 44,
                }}
              >
                <Badge 
                  badgeContent={localUnreadCount}
                  color="error" 
                  overlap="circular"
                  sx={{
                    '& .MuiBadge-badge': {
                      fontSize: isMobile ? '0.6rem' : '0.7rem',
                      fontWeight: 'bold',
                      minWidth: isMobile ? 18 : 20,
                      height: isMobile ? 18 : 20,
                      borderRadius: '50%',
                      marginTop: '-10px',
                      boxShadow: '0 2px 8px rgba(244, 67, 54, 0.4)',
                    }
                  }}
                >
                  <NotificationsIcon 
                    sx={{ 
                      fontSize: isMobile ? 20 : 24,
                      animation: localUnreadCount > 0 ? 'pulse 2s infinite' : 'none',
                      '@keyframes pulse': {
                        '0%': { transform: 'scale(1)' },
                        '50%': { transform: 'scale(1.1)' },
                        '100%': { transform: 'scale(1)' },
                      }
                    }} 
                  />
                </Badge>
                <Box
                  aria-hidden="true"
                  sx={{
                    position: 'absolute',
                    right: -2,
                    bottom: -2,
                    width: isMobile ? 15 : 17,
                    height: isMobile ? 15 : 17,
                    borderRadius: '50%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    bgcolor: voiceAlertsEnabled ? '#10b981' : '#64748b',
                    color: '#fff',
                    border: '2px solid #fff',
                    boxShadow: '0 2px 6px rgba(15, 23, 42, 0.25)',
                  }}
                >
                  {voiceAlertsEnabled
                    ? <VolumeUpIcon sx={{ fontSize: isMobile ? 9 : 10 }} />
                    : <VolumeOffIcon sx={{ fontSize: isMobile ? 9 : 10 }} />}
                </Box>
              </IconButton>
            </Tooltip>

            <Menu
              anchorEl={anchorEl}
              open={Boolean(anchorEl)}
              onClose={handleNotificationClose}
              PaperProps={{
                sx: {
                  mt: 1.5,
                  width: { xs: 'calc(100vw - 24px)', sm: 380 },
                  maxWidth: 'calc(100vw - 24px)',
                  maxHeight: 540,
                  overflow: 'hidden',
                  display: 'flex',
                  flexDirection: 'column',
                  borderRadius: 3,
                  boxShadow: '0 10px 40px rgba(0,0,0,0.1)',
                  border: '1px solid rgba(0,0,0,0.05)',
                  background: 'linear-gradient(135deg, #f5f7fa 0%, #e4e8f0 100%)',
                  "&::-webkit-scrollbar": {
                    width: "8px",
                  },
                  "&::-webkit-scrollbar-thumb": {
                    backgroundColor: "#c1c1c1",
                    borderRadius: "4px",
                    '&:hover': {
                      backgroundColor: "#a8a8a8",
                    }
                  },
                },
              }}
              transformOrigin={{ horizontal: 'right', vertical: 'top' }}
              anchorOrigin={{ horizontal: 'right', vertical: 'bottom' }}
            >
              
              <Box sx={{ 
                p: 2, 
                borderBottom: 1, 
                borderColor: 'divider',
                background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
                color: 'white',
                display: 'flex', 
                justifyContent: 'space-between', 
                alignItems: 'center' 
              }}>
                <Box>
                  <Typography variant="h6" sx={{ fontWeight: 700, fontSize: '1.1rem' }}>
                    Notifications
                  </Typography>
                  <Typography variant="caption" sx={{ opacity: 0.9, fontSize: '0.75rem' }}>
                    {localUnreadCount > 0 ? `${localUnreadCount} unread` : 'All caught up!'}
                  </Typography>
                </Box>
                <Box sx={{ display: 'flex', gap: 1 }}>
                  {notifications.length > 0 && (
                    <Tooltip title="Mark all as read">
                      <IconButton 
                        size="small" 
                        onClick={handleMarkAllAsRead}
                        sx={{
                          color: 'white',
                          background: 'rgba(255,255,255,0.2)',
                          '&:hover': {
                            background: 'rgba(255,255,255,0.3)',
                          },
                          transition: 'all 0.3s ease',
                          width: 32,
                          height: 32,
                        }}
                      >
                        <CheckCircleIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                  )}
                  <Tooltip title="Refresh notifications">
                    <IconButton 
                      size="small" 
                      onClick={() => fetchNotifications(false, true)}
                      disabled={loading}
                      sx={{
                        color: 'white',
                        background: 'rgba(255,255,255,0.2)',
                        '&:hover': {
                          background: 'rgba(255,255,255,0.3)',
                          transform: 'rotate(45deg)',
                        },
                        transition: 'all 0.3s ease',
                        width: 32,
                        height: 32,
                      }}
                    >
                      {loading ? (
                        <CircularProgress size={16} sx={{ color: 'white' }} />
                      ) : (
                        <Box
                          component="span"
                          sx={{
                            fontSize: '1rem',
                            transition: 'transform 0.3s ease',
                            '&:hover': {
                              transform: 'rotate(180deg)',
                            }
                          }}
                        >
                          🔄
                        </Box>
                      )}
                    </IconButton>
                  </Tooltip>
                </Box>
              </Box>

              
              <Box
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                sx={{
                  px: 2,
                  py: 1.25,
                  bgcolor: voiceAlertsEnabled ? '#f5f3ff' : '#ffffff',
                  borderBottom: '1px solid rgba(15, 23, 42, 0.08)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 1.25,
                }}
              >
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.1, minWidth: 0 }}>
                  <Box
                    sx={{
                      width: 32,
                      height: 32,
                      borderRadius: '10px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                      bgcolor: voiceAlertsEnabled ? 'rgba(102, 126, 234, 0.14)' : '#f1f5f9',
                      color: voiceAlertsEnabled ? '#5b38e5' : '#64748b',
                      transition: 'background-color 0.22s ease, color 0.22s ease',
                    }}
                  >
                    {voiceAlertsEnabled ? <VolumeUpIcon sx={{ fontSize: 18 }} /> : <VolumeOffIcon sx={{ fontSize: 18 }} />}
                  </Box>
                  <Box sx={{ minWidth: 0 }}>
                    <Typography sx={{ fontSize: '0.8rem', fontWeight: 700, color: '#1e293b', lineHeight: 1.2 }}>
                      AI Voice Notifications
                    </Typography>
                    <Typography sx={{ fontSize: '0.68rem', color: voiceAlertsEnabled ? '#059669' : '#64748b', fontWeight: 600 }}>
                      {voiceAlertsEnabled ? 'Voice ON · Alerts will speak' : 'Voice OFF · Muted'}
                    </Typography>
                  </Box>
                </Box>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexShrink: 0 }}>
                  {voiceAlertsEnabled && (
                    <Button
                      size="small"
                      variant="outlined"
                      onClick={handleTestVoiceAlerts}
                      sx={{
                        minWidth: 0,
                        px: 1.1,
                        py: 0.3,
                        fontSize: '0.68rem',
                        fontWeight: 700,
                        textTransform: 'none',
                        borderRadius: '999px',
                        borderColor: '#c4b5fd',
                        color: '#5b38e5',
                        bgcolor: '#fff',
                        whiteSpace: 'nowrap',
                        '&:hover': { borderColor: '#7c3aed', bgcolor: '#faf5ff' },
                      }}
                    >
                      Check Voice
                    </Button>
                  )}
                  <Box
                    component="button"
                    type="button"
                    role="switch"
                    aria-checked={Boolean(voiceAlertsEnabled)}
                    aria-label="Toggle AI Voice Notifications"
                    onClick={handleToggleVoiceAlerts}
                    sx={{
                      position: 'relative',
                      width: 44,
                      height: 24,
                      p: '3px',
                      border: 0,
                      borderRadius: '999px',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      flexShrink: 0,
                      background: voiceAlertsEnabled
                        ? 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)'
                        : '#cbd5e1',
                      boxShadow: voiceAlertsEnabled
                        ? '0 2px 8px rgba(102, 126, 234, 0.35)'
                        : 'inset 0 1px 2px rgba(15, 23, 42, 0.12)',
                      transition: 'background 0.25s cubic-bezier(0.4, 0, 0.2, 1), box-shadow 0.25s ease',
                      outline: 'none',
                      '&:focus-visible': {
                        boxShadow: '0 0 0 3px rgba(102, 126, 234, 0.28)',
                      },
                    }}
                  >
                    <Box
                      component="span"
                      sx={{
                        width: 18,
                        height: 18,
                        borderRadius: '50%',
                        bgcolor: '#ffffff',
                        boxShadow: '0 1px 4px rgba(15, 23, 42, 0.25)',
                        transform: voiceAlertsEnabled ? 'translateX(20px)' : 'translateX(0px)',
                        transition: 'transform 0.25s cubic-bezier(0.4, 0, 0.2, 1)',
                      }}
                    />
                  </Box>
                </Box>
              </Box>

              <Box sx={{ maxHeight: 340, overflowY: 'auto' }}>
                {loading ? (
                  <Box sx={{ 
                    display: 'flex', 
                    justifyContent: 'center', 
                    alignItems: 'center', 
                    py: 4 
                  }}>
                    <CircularProgress size={28} sx={{ color: '#667eea' }} />
                  </Box>
                ) : notifications.length > 0 ? (
                  notifications.map((n, i) => (
                    <MenuItem
                      key={n.id || i}
                      onClick={() => handleOpenNotification(n, i)}
                      sx={{
                        display: "flex",
                        alignItems: "flex-start",
                        whiteSpace: "normal",
                        gap: 1,
                        p: 2,
                        borderBottom: i < notifications.length - 1 ? '1px solid rgba(0,0,0,0.04)' : 'none',
                        backgroundColor: n.category === 'overdue' ? 'rgba(244, 67, 54, 0.05)' : "transparent",
                        position: 'relative',
                        "&:hover": {
                          backgroundColor: n.category === 'overdue' 
                            ? 'rgba(244, 67, 54, 0.1)' 
                            : "rgba(102, 126, 234, 0.05)",
                          transform: 'translateX(4px)',
                        },
                        transition: 'all 0.2s ease',
                        minHeight: '72px',
                        '&::before': {
                          content: '""',
                          position: 'absolute',
                          left: 0,
                          top: 0,
                          bottom: 0,
                          width: '3px',
                          background: n.category === 'overdue' 
                            ? 'linear-gradient(135deg, #f44336 0%, #d32f2f 100%)'
                            : 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
                          opacity: 1,
                        }
                      }}
                    >
                      <Box sx={{ 
                        display: 'flex', 
                        alignItems: 'flex-start', 
                        width: '100%',
                        gap: 1.5 
                      }}>
                        
                        <Box sx={{ mt: 0.5 }}>
                          {n.category === 'overdue' ? (
                            <ErrorIcon sx={{ color: '#f44336', fontSize: 20 }} />
                          ) : (
                            getNotificationIcon(n.type)
                          )}
                        </Box>
                        
                        
                        <Box sx={{ flex: 1 }}>
                          <Typography 
                            variant="body2" 
                            sx={{ 
                              fontWeight: n.category === 'overdue' ? 700 : 500, 
                              lineHeight: 1.4,
                              color: n.category === 'overdue' ? '#d32f2f' : 'text.primary',
                              fontSize: '0.875rem',
                              mb: 0.5
                            }}
                          >
                            {n.msg}
                          </Typography>
                          <Box sx={{ 
                            display: 'flex', 
                            justifyContent: 'space-between', 
                            alignItems: 'center' 
                          }}>
                            <Typography 
                              variant="caption" 
                              sx={{ 
                                color: "text.secondary",
                                fontSize: '0.7rem',
                                fontWeight: 500,
                              }}
                            >
                              {new Date(n.time).toLocaleTimeString("en-IN", {
                                hour: "2-digit",
                                minute: "2-digit",
                              })}
                            </Typography>
                            <Typography 
                              variant="caption" 
                              sx={{ 
                                color: "text.secondary",
                                fontSize: '0.7rem',
                              }}
                            >
                              {new Date(n.time).toLocaleDateString("en-IN", {
                                day: "numeric",
                                month: "short",
                              })}
                            </Typography>
                          </Box>
                        </Box>

                        
                        <Tooltip title="Mark this notification as read">
                          <IconButton
                            size="small"
                            aria-label="Mark this notification as read"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleMarkAsRead(n, i);
                            }}
                            sx={{
                              p: 0.5,
                              opacity: 0.75,
                              backgroundColor: 'rgba(0,0,0,0.03)',
                              '&:hover': {
                                opacity: 1,
                                backgroundColor: 'rgba(244, 67, 54, 0.08)',
                                color: '#d32f2f'
                              }
                            }}
                          >
                            <CloseIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                      </Box>
                    </MenuItem>
                  ))
                ) : (
                  <Box 
                    sx={{ 
                      textAlign: 'center', 
                      py: 4,
                      px: 2 
                    }}
                  >
                    <Box
                      sx={{
                        fontSize: '3rem',
                        mb: 1,
                        opacity: 0.5,
                      }}
                    >
                      🔔
                    </Box>
                    <Typography 
                      variant="body2" 
                      color="text.secondary"
                      sx={{ 
                        fontWeight: 500,
                        mb: 1 
                      }}
                    >
                      {hasFetched ? "No unread notifications" : "No notifications yet"}
                    </Typography>
                    <Typography 
                      variant="caption" 
                      color="text.secondary"
                      sx={{ opacity: 0.7 }}
                    >
                      {hasFetched ? "You're all caught up!" : "Notifications will appear here"}
                    </Typography>
                  </Box>
                )}
              </Box>

              
              {notifications.length > 0 && (
                <Box sx={{
                  p: 1.5,
                  borderTop: 1,
                  borderColor: 'divider',
                  background: 'rgba(0,0,0,0.02)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 1.5
                }}>
                  <Typography 
                    variant="caption" 
                    color="text.secondary"
                    sx={{ fontWeight: 500, textAlign: 'left' }}
                  >
                    <Button
                      size="small"
                      onClick={() => { handleNotificationClose(); navigate('/ciisUser/alert'); }}
                      sx={{ textTransform: 'none', fontWeight: 700, minWidth: 0, p: 0, mr: 1 }}
                    >
                      View all
                    </Button>
                    {notifications.length} notification{notifications.length !== 1 ? 's' : ''}
                    {notifications.filter(n => n.category === 'overdue').length > 0 && 
                      ` (${notifications.filter(n => n.category === 'overdue').length} overdue)`
                    }
                  </Typography>
                  <Button
                    size="small"
                    variant="contained"
                    startIcon={<CheckCircleIcon fontSize="small" />}
                    onClick={handleMarkAllAsRead}
                    sx={{
                      flexShrink: 0,
                      textTransform: 'none',
                      fontWeight: 700,
                      borderRadius: 2,
                      background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
                      boxShadow: '0 4px 12px rgba(102, 126, 234, 0.22)',
                      '&:hover': {
                        background: 'linear-gradient(135deg, #5a6fd8 0%, #6a4190 100%)',
                      }
                    }}
                  >
                    Mark all   read
                  </Button>
                </Box>
              )}
            </Menu>

            
            <Tooltip title="Logout">
              <IconButton 
                onClick={handleLogout} 
                sx={{
                  background: 'linear-gradient(135deg, #ff6b6b 0%, #ee5a52 100%)',
                  color: 'white',
                  '&:hover': {
                    background: 'linear-gradient(135deg, #ff5252 0%, #e53935 100%)',
                    transform: 'translateY(-1px)',
                    boxShadow: '0 4px 12px rgba(244, 67, 54, 0.3)',
                  },
                  transition: 'all 0.3s ease',
                  width: isMobile ? 36 : 44,
                  height: isMobile ? 36 : 44,
                }}
                size={isMobile ? "small" : "medium"}
              >
                <LogoutIcon 
                  fontSize={isMobile ? "small" : "medium"} 
                  sx={{
                    transition: 'transform 0.3s ease',
                    '&:hover': {
                      transform: 'translateX(2px)',
                    }
                  }}
                />
              </IconButton>
            </Tooltip>
          </Box>
        </Toolbar>
      </AppBar>

      
      <Snackbar
        open={toast.open}
        autoHideDuration={5000}
        onClose={handleCloseToast}
        anchorOrigin={{ vertical: 'top', horizontal: 'right' }}
      >
        <Alert
          onClose={handleCloseToast}
          severity={toast.type}
          sx={{
            width: '100%',
            borderRadius: 2,
            boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
            '& .MuiAlert-icon': {
              fontSize: 24
            }
          }}
        >
          {toast.message}
        </Alert>
      </Snackbar>
    </>
  );
};

export default Header;
