import { accountStorage } from '../utils/authSession';
import React, { useEffect, useState, useRef, useMemo, useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Box,
  styled,
  List,
  ListItem,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Tooltip,
  IconButton,
  Divider,
  Typography,
  useTheme,
  CircularProgress,
  Alert,
  Collapse,
  Button,
  InputBase
} from '@mui/material';
import {
  ExpandMore,
  ExpandLess,
  DragIndicator as DragIndicatorIcon,
} from '@mui/icons-material';
import {
  LayoutDashboard,
  Clock,
  CalendarOff,
  Laptop,
  ListTodo,
  ListPlus,
  ListChecks,
  ClipboardCheck,
  FolderKanban,
  Briefcase,
  Video,
  Presentation,
  CalendarPlus,
  MessageSquare,
  Bell,
  Megaphone,
  Mails,
  Contact,
  CalendarDays,
  CalendarCheck,
  ScrollText,
  Boxes,
  Network,
  IdCard,
  Users,
  UserPlus,
  FileCheck,
  PanelLeft,
  LifeBuoy,
  Wrench,
  MessageSquareQuote,
  KeyRound,
  Bot,
  Handshake,
  Building2,
  Crown,
  Coins,
  Layers,
  Calculator,
  Wallet,
  Banknote,
  ReceiptText,
  FileBarChart,
  Target,
  Gauge,
  Compass,
  UserSearch,
  UserRoundPlus,
  GitFork,
  Tags,
  ArrowDownUp,
  PhoneCall,
  Activity,
  PhoneIncoming,
  Phone,
  PhoneMissed,
  CalendarClock,
  PhoneOutgoing,
  Trophy,
  PhoneForwarded,
  History,
  CalendarSync,
  ListOrdered,
  FolderInput,
  Archive,
  Scale,
  BarChart3,
  TrendingUp,
  Radio,
  CalendarRange,
  Medal,
  Filter,
  Timer,
  Mic,
  LayoutGrid,
  Sparkles,
  CheckSquare2,
  ShoppingBag,
  ScreenShare,
  FileText,
  CreditCard,
  Building,
  Globe2,
  ShieldCheck,
  MapPin,
  Server,
  ToggleRight,
  MailCheck,
  ArrowUpCircle,
  MonitorPlay,
  PartyPopper,
  Settings,
  LogOut,
  UserCheck,
  Headset,
  Search,
  X,
  SearchX
} from 'lucide-react';
import Swal from "sweetalert2";
import { handleAppLogout } from '../utils/logoutModal';
import axiosInstance from '../utils/axiosConfig';
import { sanitizeUserForStorage } from '../context/AuthContext';
import { isCrmPage, requiresPageAccess, hasPageAccess, hasConfiguredPageAccess, getCachedPagePermissionCatalog, loadPagePermissionCatalog, loadPagePermission, getCatalogAccessPages, getManagedPermissionPath, isCompanyPageOwner, shouldRefreshPermissionsOnFocus } from '../utils/pageAccess';
import { TELECALLER_PAGES, hasTelecallerCompanyAccess } from '../crm/telecaller/telecallerPages';
import { CRM_PAGES } from '../config/crmPages';
import { preloadRouteByPath, preloadRouteChunks } from '../utils/routePreloader';
import {
  CLIENT_PORTAL_SELECTED_CLIENT_KEY,
  CLIENT_PORTAL_SELECTION_EVENT,
  getClientDisplayName,
  getClientServices,
  getClientPortalCompanyContext,
  getCompanyScopedClientParams,
  isClientForLoggedInUser
} from './utils/clientPortalData';
import { getProfileCompletion } from './utils/profileCompletion';
import { readFreshSidebarConfig, saveSidebarConfig } from '../utils/sidebarConfigStore';

const drawerWidthOpen = 236;
const drawerWidthClosed = 70;
const BADGE_REFRESH_INTERVAL = 120000;
const BADGE_CACHE_TTL = 120000;
const getBadgeCacheKey = userId => `ciis-sidebar-badges-cache:${userId || 'anonymous'}`;
const PAGE_ACCESS_ROLES = new Set(['owner', 'company_owner', 'companyowner', 'admin', 'super_admin', 'superadmin']);
const normalizePermissionRole = value => String(value || '')
  .trim()
  .toLowerCase()
  .replace(/[\s-]+/g, '_');

const readCachedSidebarConfig = user => {
  try {
    const cached = JSON.parse(accountStorage.getItem('sidebarConfig') || 'null');
    if (!cached || typeof cached !== 'object') return null;
    const userId = String(user?._id || user?.id || '').trim();
    const storedCompany = JSON.parse(accountStorage.getItem('companyDetails') || 'null');
    const company = user?.company || user?.companyId || user?.companyDetails || storedCompany;
    const companyId = String(
      (typeof company === 'object' ? company?._id || company?.id : company) || ''
    ).trim();
    const cachedUserId = String(cached?._cacheContext?.userId || '').trim();
    const cachedCompanyId = String(cached?._cacheContext?.companyId || '').trim();
    return userId && cachedUserId === userId && cachedCompanyId === companyId ? cached : null;
  } catch {
    return null;
  }
};

const permissionPagesFromCatalog = catalog => {
  if (!catalog || typeof catalog !== 'object') return null;
  if (Array.isArray(catalog.managedPages)) return getCatalogAccessPages(catalog);
  const pages = Array.isArray(catalog.pages) ? catalog.pages : [];
  const accessPages = Array.isArray(catalog.accessPages) ? catalog.accessPages : [];
  const pagesByPath = new Map(pages.map(page => [
    String(page?.path || '').toLowerCase().replace(/\/+$/, ''),
    page
  ]));
  [...CRM_PAGES.map(page => ({ ...page, path: `/ciisUser/${page.path}` })), ...TELECALLER_PAGES]
    .forEach(page => {
      const key = String(page.path || '').toLowerCase().replace(/\/+$/, '');
      if (!pagesByPath.has(key)) pagesByPath.set(key, { ...page, pageKey: page.id });
    });
  const detailsByPath = new Map(accessPages.map(page => [
    String(page?.path || '').toLowerCase().replace(/\/+$/, ''),
    page
  ]));
  return [...pagesByPath.values()].map(page => (
    detailsByPath.get(String(page?.path || '').toLowerCase().replace(/\/+$/, '')) || page
  ));
};

const getPermissionUserIds = page => [
  page?.viewUsers,
  page?.editUsers,
  page?.deleteUsers,
  page?.approvers,
].flatMap(items => (Array.isArray(items) ? items : []))
  .map(item => getRecordId(item?.user || item))
  .filter(Boolean);

const readBadgeCache = userId => {
  try {
    const key = getBadgeCacheKey(userId);
    const cached = JSON.parse(accountStorage.getItem(key) || 'null');
    if (!cached || !cached.counts || Date.now() - cached.savedAt >= BADGE_CACHE_TTL) return null;
    return cached.counts;
  } catch {
    return null;
  }
};

const writeBadgeCache = (userId, counts) => {
  try {
    const key = getBadgeCacheKey(userId);
    const payload = JSON.stringify({ counts, savedAt: Date.now() });
    accountStorage.setItem(key, payload);
  } catch {
    // Session storage may be unavailable in restricted browser modes.
  }
};

const flattenGroupedRecords = grouped => (
  grouped && typeof grouped === 'object'
    ? Object.values(grouped).flatMap(records => Array.isArray(records) ? records : [])
    : []
);

const isPendingRecord = record => {
  const status = String(
    record?.statusInfo?.find(entry => entry?.status)?.status ||
    record?.status ||
    record?.taskStatus ||
    ''
  ).toLowerCase();

  return !['completed', 'complete', 'closed', 'cancelled', 'canceled', 'rejected'].includes(status);
};

const getPendingTaskCountFromStats = response => {
  const payload = response?.data;
  const stats = payload?.stats || payload?.data?.stats || payload?.statusCounts || payload?.data?.statusCounts;
  const pending = stats?.pending;

  if (typeof pending === 'number') return pending;
  if (typeof pending?.count === 'number') return pending.count;

  return null;
};

const getResponseRecords = (response, keys = []) => {
  const payload = response?.data;
  const candidates = [
    payload,
    payload?.data,
    ...keys.flatMap(key => [payload?.[key], payload?.data?.[key]])
  ];
  return candidates.find(Array.isArray) || [];
};

const AnimatedBadgeCount = ({ value }) => {
  const numericValue = Math.max(0, Number(value) || 0);
  const [displayValue, setDisplayValue] = useState(numericValue);
  const previousValueRef = useRef(numericValue);

  useEffect(() => {
    const startValue = previousValueRef.current;
    const startedAt = performance.now();
    const duration = 450;
    let frameId;

    const animate = (now) => {
      const progress = Math.min(1, (now - startedAt) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplayValue(Math.round(startValue + (numericValue - startValue) * eased));
      if (progress < 1) frameId = requestAnimationFrame(animate);
    };

    frameId = requestAnimationFrame(animate);
    previousValueRef.current = numericValue;
    return () => cancelAnimationFrame(frameId);
  }, [numericValue]);

  return <>{displayValue > 99 ? '99+' : displayValue}</>;
};

const getRecordId = value => {
  if (!value) return '';
  if (typeof value === 'object') {
    return value._id || value.id || value.value || '';
  }
  return value;
};

const isMongoId = value => /^[0-9a-fA-F]{24}$/.test(String(value || '').trim());

const isPayrollPath = (path = '') => {
  const normalized = String(path || '').toLowerCase();
  return (
    normalized.includes('/salary-component') ||
    normalized.includes('/salary-structure') ||
    normalized.includes('/salary-assignment') ||
    normalized.includes('/assign-salary') ||
    normalized.includes('/payroll-process') ||
    normalized.includes('/payslip') ||
    normalized.includes('/payroll-reports')
  );
};

const isPayrollItem = (item) => {
  const id = String(item?.id || '').toLowerCase();
  const name = String(item?.name || '').toLowerCase();
  const path = String(item?.path || '').toLowerCase();
  const cat = String(item?.category || '').toLowerCase();
  return (
    cat === 'payroll' ||
    isPayrollPath(path) ||
    id === 'salary-component' ||
    id === 'salary-structure' ||
    id === 'salary-assignment' ||
    id === 'assign-salary' ||
    id === 'payroll-process' ||
    id === 'payslip' ||
    id === 'payroll-reports' ||
    id.includes('salary') ||
    id.includes('payroll') ||
    id === 'payslip' ||
    name.includes('salary') ||
    name.includes('payroll') ||
    name.includes('payslip')
  );
};

const isCrmPath = (path = '') => {
  const normalized = String(path || '').toLowerCase();
  return normalized.includes('/crm');
};

const isTelecallerPath = (path = '') => {
  const normalized = String(path || '').toLowerCase();
  return normalized.includes('/telecaller');
};

const formatRoleDisplayLabel = value => {
  const text = String(value || '').trim();
  if (!text || isMongoId(text)) return '';
  const normalized = text.toLowerCase().replace(/[\s_-]+/g, '_');
  if (normalized === 'super_admin' || normalized === 'superadmin') return 'Super Admin';
  if (normalized === 'company_owner' || normalized === 'companyowner') return 'Company Owner';
  if (normalized === 'company_admin' || normalized === 'companyadmin') return 'Company Admin';
  if (normalized === 'taskmanger' || normalized === 'task_manger') return 'TaskManager';
  return text
    .replace(/TaskManger/gi, 'TaskManager')
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, char => char.toUpperCase());
};

const getRecordDisplayName = value => {
  if (!value) return '';
  if (typeof value === 'object') {
    const raw = (
      value.name ||
      value.roleName ||
      value.departmentName ||
      value.branchName ||
      value.companyName ||
      value.title ||
      value.label ||
      ''
    );
    return formatRoleDisplayLabel(raw);
  }

  return formatRoleDisplayLabel(value);
};

const getJobRoleNameFromList = (roles, roleId) => {
  if (!Array.isArray(roles) || !roleId) return '';

  const normalizedRoleId = String(roleId);
  const matchedRole = roles.find(role => (
    String(role?._id || role?.id || role?.value || '') === normalizedRoleId
  ));

  return getRecordDisplayName(matchedRole);
};

const SidebarContainer = styled(Box)(({ theme }) => ({
  flexShrink: 0,
  whiteSpace: 'nowrap',
  boxSizing: 'border-box',
  backgroundColor: theme.palette.background.paper,
  borderRight: '1px solid rgba(226, 232, 240, 0.8)',
  height: 'calc(100vh - 64px)',
  position: 'fixed',
  top: 64,
  left: 0,
  zIndex: theme.zIndex.drawer,
  display: 'flex',
  flexDirection: 'column',
  overflow: 'hidden',
  transition: 'width 0.28s cubic-bezier(0.4, 0, 0.2, 1)',
}));

const MobileSidebarContainer = styled(Box)(({ theme }) => ({
  width: drawerWidthOpen,
  flexShrink: 0,
  whiteSpace: 'nowrap',
  boxSizing: 'border-box',
  backgroundColor: theme.palette.background.paper,
  borderRight: '1px solid rgba(226, 232, 240, 0.8)',
  height: '100%',
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
  overflow: 'hidden',
}));

const StyledListItem = styled(ListItem)({
  padding: 0,
  display: 'flex',
  justifyContent: 'center',
  alignItems: 'center',
  width: '100%',
});

const StyledListItemButton = styled(ListItemButton, {
  shouldForwardProp: (prop) => prop !== 'isCollapsed'
})(({ theme, selected, isCollapsed }) => ({
  minHeight: 34,
  height: 34,
  width: isCollapsed ? 36 : 'calc(100% - 10px)',
  margin: isCollapsed ? '2px auto' : '1px 5px',
  padding: isCollapsed ? 0 : '3px 8px',
  justifyContent: isCollapsed ? 'center' : 'flex-start',
  alignItems: 'center',
  color: selected ? '#1d4ed8' : '#475569',
  backgroundColor: selected
    ? (isCollapsed ? 'rgba(37, 99, 235, 0.10)' : 'rgba(37, 99, 235, 0.08)')
    : 'transparent',
  border: '1px solid transparent',
  borderLeft: isCollapsed
    ? (selected ? '1px solid rgba(37, 99, 235, 0.22)' : '1px solid transparent')
    : (selected ? '3px solid #2563eb' : '3px solid transparent'),
  borderRadius: isCollapsed ? '8px' : '0 7px 7px 0',
  boxShadow: selected && isCollapsed ? '0 2px 8px rgba(37, 99, 235, 0.12)' : 'none',
  transition: 'all 0.18s cubic-bezier(0.4, 0, 0.2, 1)',
  boxSizing: 'border-box',
  overflow: 'visible',
  '&:hover': {
    backgroundColor: selected
      ? (isCollapsed ? 'rgba(37, 99, 235, 0.16)' : 'rgba(37, 99, 235, 0.12)')
      : 'rgba(241, 245, 249, 0.9)',
    color: '#1d4ed8',
    transform: 'none',
    boxShadow: isCollapsed ? '0 2px 6px rgba(15, 23, 42, 0.06)' : 'none',
  },
  '& .MuiListItemIcon-root': {
    minWidth: 28,
    width: 28,
    height: 24,
    marginRight: isCollapsed ? 0 : theme.spacing(0.9),
    margin: isCollapsed ? '0 auto' : undefined,
    display: 'inline-flex',
    justifyContent: 'center',
    alignItems: 'center',
    color: selected ? '#2563eb' : '#64748b',
    transition: 'color 0.18s ease',
  },
  '&:hover .MuiListItemIcon-root': {
    color: '#2563eb',
  },
  '& .MuiListItemText-primary': {
    fontSize: '0.76rem',
    lineHeight: 1.25,
    fontWeight: selected ? 600 : 500,
    letterSpacing: '-0.01em',
    whiteSpace: 'normal',
    wordBreak: 'normal',
    overflow: 'visible',
    textOverflow: 'clip',
  },
}));

const StyledListItemIcon = styled(ListItemIcon)(({ theme }) => ({
  minWidth: 28,
  width: 28,
  height: 24,
  marginRight: 0,
  display: 'inline-flex',
  justifyContent: 'center',
  alignItems: 'center',
  color: 'inherit',
  flexShrink: 0,
  '& svg': {
    width: 22,
    height: 22,
    fontSize: '22px !important',
    flexShrink: 0,
  },
}));

const SectionHeading = styled(Typography)(({ theme }) => ({
  padding: theme.spacing(1.25, 2, 0.85),
  margin: theme.spacing(0, 1),
  fontSize: '0.69rem',
  lineHeight: 1.2,
  textTransform: 'uppercase',
  color: theme.palette.text.secondary,
  fontWeight: 700,
  letterSpacing: '0.08em',
  borderBottom: 'none',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
}));

const CollapsedHeading = styled(Box)(({ theme }) => ({
  height: 36,
  width: 44,
  margin: '6px auto 2px',
  padding: 0,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  color: theme.palette.text.secondary,
  borderBottom: 'none',
  boxSizing: 'border-box',
  '& > svg': {
    fontSize: '1.2rem',
    width: 22,
    height: 22,
  },
}));


const iconMap = {
  // Lucide icon components
  'LayoutDashboard': LayoutDashboard,
  'Clock': Clock,
  'CalendarOff': CalendarOff,
  'Laptop': Laptop,
  'ListTodo': ListTodo,
  'ListPlus': ListPlus,
  'ListChecks': ListChecks,
  'ClipboardCheck': ClipboardCheck,
  'FolderKanban': FolderKanban,
  'Briefcase': Briefcase,
  'Video': Video,
  'Presentation': Presentation,
  'CalendarPlus': CalendarPlus,
  'MessageSquare': MessageSquare,
  'Bell': Bell,
  'Megaphone': Megaphone,
  'Mails': Mails,
  'Contact': Contact,
  'CalendarDays': CalendarDays,
  'CalendarCheck': CalendarCheck,
  'ScrollText': ScrollText,
  'Boxes': Boxes,
  'Network': Network,
  'IdCard': IdCard,
  'Users': Users,
  'UserPlus': UserPlus,
  'FileCheck': FileCheck,
  'PanelLeft': PanelLeft,
  'LifeBuoy': LifeBuoy,
  'Wrench': Wrench,
  'MessageSquareQuote': MessageSquareQuote,
  'KeyRound': KeyRound,
  'Bot': Bot,
  'Handshake': Handshake,
  'Building2': Building2,
  'Crown': Crown,
  'Coins': Coins,
  'Layers': Layers,
  'Calculator': Calculator,
  'Wallet': Wallet,
  'Banknote': Banknote,
  'ReceiptText': ReceiptText,
  'FileBarChart': FileBarChart,
  'Target': Target,
  'Gauge': Gauge,
  'Compass': Compass,
  'UserSearch': UserSearch,
  'UserRoundPlus': UserRoundPlus,
  'GitFork': GitFork,
  'Tags': Tags,
  'ArrowDownUp': ArrowDownUp,
  'PhoneCall': PhoneCall,
  'Activity': Activity,
  'PhoneIncoming': PhoneIncoming,
  'Phone': Phone,
  'PhoneMissed': PhoneMissed,
  'CalendarClock': CalendarClock,
  'PhoneOutgoing': PhoneOutgoing,
  'Trophy': Trophy,
  'PhoneForwarded': PhoneForwarded,
  'History': History,
  'CalendarSync': CalendarSync,
  'ListOrdered': ListOrdered,
  'FolderInput': FolderInput,
  'Archive': Archive,
  'Scale': Scale,
  'BarChart3': BarChart3,
  'TrendingUp': TrendingUp,
  'Radio': Radio,
  'CalendarRange': CalendarRange,
  'Medal': Medal,
  'Filter': Filter,
  'Timer': Timer,
  'Mic': Mic,
  'UserCheck': UserCheck,
  'LayoutGrid': LayoutGrid,
  'Sparkles': Sparkles,
  'CheckSquare2': CheckSquare2,
  'ShoppingBag': ShoppingBag,
  'ScreenShare': ScreenShare,
  'FileText': FileText,
  'CreditCard': CreditCard,
  'Building': Building,
  'Globe2': Globe2,
  'ShieldCheck': ShieldCheck,
  'MapPin': MapPin,
  'Server': Server,
  'ToggleRight': ToggleRight,
  'MailCheck': MailCheck,
  'ArrowUpCircle': ArrowUpCircle,
  'MonitorPlay': MonitorPlay,
  'PartyPopper': PartyPopper,
  'Settings': Settings,
  'LogOut': LogOut,
  'Headset': Headset,

  // Legacy backwards-compatibility aliases:
  'Dashboard': LayoutDashboard,
  'dashboard': LayoutDashboard,
  'Calendar': CalendarDays,
  'calendar': CalendarDays,
  'CalendarToday': Clock,
  'calendartoday': Clock,
  'Event': CalendarOff,
  'event': CalendarOff,
  'EventNote': CalendarCheck,
  'eventnote': CalendarCheck,
  'Computer': Laptop,
  'computer': Laptop,
  'Notifications': Bell,
  'notifications': Bell,
  'Alert': Bell,
  'alert': Bell,
  'Person': Contact,
  'person': Contact,
  'PersonAdd': UserPlus,
  'personadd': UserPlus,
  'Task': ListTodo,
  'task': ListTodo,
  'ListAlt': ListChecks,
  'listalt': ListChecks,
  'MeetingRoom': CalendarPlus,
  'meetingroom': CalendarPlus,
  'VideoCall': Video,
  'videocall': Video,
  'Meeting': Video,
  'meeting': Video,
  'Groups': Users,
  'groups': Users,
  'Chat': MessageSquare,
  'chat': MessageSquare,
  'Email': Mails,
  'email': Mails,
  'ProjectIcon': FolderKanban,
  'projecticon': FolderKanban,
  'Project': FolderKanban,
  'project': FolderKanban,
  'Apartment': Building2,
  'apartment': Building2,
  'Work': Briefcase,
  'work': Briefcase,
  'SettingsIcon': Settings,
  'Logout': LogOut,
  'logout': LogOut,
  'Payment': CreditCard,
  'payment': CreditCard,
  'Folder': FolderKanban,
  'folder': FolderKanban,
  'Services': Sparkles,
  'services': Sparkles,
  'Support': LifeBuoy,
  'support': LifeBuoy,
  'SupportAgent': LifeBuoy,
  'supportagent': LifeBuoy,
  'Call': PhoneCall,
  'call': PhoneCall,
  'CallOverview': Activity,
  'AssignedCalls': PhoneIncoming,
  'TodaysCalls': Phone,
  'PendingCalls': PhoneMissed,
  'ScheduledCalls': CalendarClock,
  'CompletedCalls': PhoneOutgoing,
  'ConvertedCalls': Trophy,
  'TransferredCalls': PhoneForwarded,
  'CallHistory': History,
  'SalaryComponent': Coins,
  'salarycomponent': Coins,
  'SalaryStructure': Layers,
  'salarystructure': Layers,
  'EmployeeSalary': Calculator,
  'employeesalary': Calculator,
  'AssignSalary': Wallet,
  'assignsalary': Wallet,
  'PayrollProcess': Banknote,
  'payrollprocess': Banknote,
  'Payslip': ReceiptText,
  'payslip': ReceiptText,
  'PayrollReports': FileBarChart,
  'payrollreports': FileBarChart,
  'PayrollHeader': Banknote,
  'payrollheader': Banknote,
  'AccountBalanceOutlined': Banknote,
  'ContactPage': Contact,
  'contactpage': Contact,
  'ContactPhone': PhoneCall,
  'contactphone': PhoneCall,
  'Leaderboard': Compass,
  'leaderboard': Compass,
  'AltRoute': GitFork,
  'altroute': GitFork,
  'Category': Tags,
  'category': Tags,
  'ImportExport': ArrowDownUp,
  'importexport': ArrowDownUp,
  'EventRepeat': CalendarSync,
  'eventrepeat': CalendarSync,
  'AssignmentTurnedIn': ListOrdered,
  'assignmentturnedin': ListOrdered,
  'Assignment': ListOrdered,
  'assignment': ListOrdered,
  'PlaylistAddCheck': FolderInput,
  'playlistaddcheck': FolderInput,
  'WorkHistory': Archive,
  'workhistory': Archive,
  'Balance': Scale,
  'balance': Scale,
  'Assessment': BarChart3,
  'assessment': BarChart3,
  'Analytics': BarChart3,
  'analytics': BarChart3,
  'trendingup': TrendingUp,
  'PhoneCallback': Radio,
  'phonecallback': Radio,
  'DateRange': CalendarRange,
  'daterange': CalendarRange,
  'WorkspacePremium': Medal,
  'workspacepremium': Medal,
  'FilterList': Filter,
  'filterlist': Filter,
  'Timeline': Timer,
  'timeline': Timer,
  'DesignServices': Sparkles,
  'designservices': Sparkles,
  'MyServices': Sparkles,
  'myservices': Sparkles,
  'Storefront': ShoppingBag,
  'storefront': ShoppingBag,
  'Marketplace': ShoppingBag,
  'marketplace': ShoppingBag,
  'Description': FileText,
  'description': FileText,
  'Documents': FileText,
  'documents': FileText,
  'ReceiptLong': ReceiptText,
  'receiptlong': ReceiptText,
  'Subscriptions': Crown,
  'subscriptions': Crown,
};

const getMenuItemIcon = (item) => {
  const id = String(item?.id || '').toLowerCase().trim();
  const path = String(item?.path || '').toLowerCase().trim().replace(/\/+$/, '');
  const name = String(item?.name || '').toLowerCase().trim();

  // 1. Client Portal
  if (path.includes('/client/dashboard') || id === 'client-dashboard') return 'LayoutGrid';
  if (path.includes('/client/my-services') || id === 'client-my-services' || name === 'my services') return 'Sparkles';
  if (path.includes('/client/tasks-updates') || id === 'client-tasks-updates' || name.includes('tasks & updates') || name.includes('tasks and updates')) return 'CheckSquare2';
  if (path.includes('/client/marketplace') || id === 'client-marketplace' || name.includes('explore services') || name.includes('marketplace')) return 'ShoppingBag';
  if (path.includes('/client/support-tickets') || id === 'client-support-tickets' || (path.startsWith('/client') && name === 'meetings')) return 'ScreenShare';
  if (path.includes('/client/documents') || id === 'client-documents' || (path.startsWith('/client') && name === 'documents')) return 'FileText';
  if (path.includes('/client/payments') || path.includes('/client/payment') || id === 'client-payments' || id === 'client-payment' || (path.startsWith('/client') && name === 'payments')) return 'CreditCard';

  // 2. CRM Leads
  if (id === 'admin-crm-dashboard' || path.includes('/crm/admin/dashboard')) return 'Gauge';
  if (id === 'admin-crm-lead-overview' || path.includes('/crm/admin/lead-overview') || name === 'lead overview') return 'Compass';
  if (id === 'admin-crm-all-leads' || path.includes('/crm/admin/all-leads') || name === 'all leads') return 'UserSearch';
  if (id === 'admin-crm-add-lead' || path.includes('/crm/admin/add-lead') || name === 'add lead') return 'UserRoundPlus';
  if (id === 'admin-crm-lead-sources' || path.includes('/crm/admin/lead-sources') || name === 'lead sources') return 'GitFork';
  if (id === 'admin-crm-lead-types' || path.includes('/crm/admin/lead-types') || name === 'lead types') return 'Tags';
  if (id === 'admin-crm-import-export-leads' || path.includes('/crm/admin/import-export-leads') || name.includes('import & export') || name.includes('import and export')) return 'ArrowDownUp';

  // 3. CRM & Telecaller Calls
  if (id === 'admin-crm-call-overview' || path.includes('/crm/admin/call-overview') || path.includes('/telecaller/call-dashboard') || name === 'call overview' || name === 'call dashboard') return 'Activity';
  if (id === 'admin-crm-assigned-calls' || id === 'admin-telecaller-assigned-calls' || path.includes('assigned-calls') || name.includes('assigned calls')) return 'PhoneIncoming';
  if (id === 'admin-crm-todays-calls' || id === 'admin-telecaller-todays-calls' || path.includes('todays-calls') || name.includes("today's calls") || name.includes('todays calls')) return 'Phone';
  if (id === 'admin-crm-pending-calls' || id === 'admin-telecaller-pending-calls' || path.includes('pending-calls') || name.includes('pending calls')) return 'PhoneMissed';
  if (id === 'admin-crm-scheduled-calls' || id === 'admin-telecaller-scheduled-calls' || path.includes('scheduled-calls') || name.includes('scheduled calls')) return 'CalendarClock';
  if (id === 'admin-crm-completed-calls' || id === 'admin-telecaller-completed-calls' || path.includes('completed-calls') || name.includes('completed calls')) return 'PhoneOutgoing';
  if (id === 'admin-crm-converted-calls' || id === 'admin-telecaller-converted-leads' || path.includes('converted-calls') || path.includes('converted-leads') || name.includes('converted')) return 'Trophy';
  if (id === 'admin-crm-transferred-calls' || path.includes('transferred-calls') || name.includes('transferred calls')) return 'PhoneForwarded';
  if (id === 'admin-crm-call-history' || id === 'admin-telecaller-call-history' || path.includes('call-history') || name.includes('call history')) return 'History';

  // 4. CRM Follow-ups
  if (id === 'admin-crm-follow-ups' || id === 'admin-telecaller-follow-ups' || path.includes('follow-ups') || name.includes('follow-up') || name.includes('follow ups')) return 'CalendarSync';

  // 5. CRM Assignments
  if (id === 'admin-crm-assignments' || path.includes('/crm/admin/assignments') || name.includes('assignments overview')) return 'ListOrdered';
  if (id === 'admin-crm-assignment-bulk' || path.includes('/crm/admin/assignment-bulk') || name.includes('bulk assignment')) return 'FolderInput';
  if (id === 'admin-crm-assignment-history' || path.includes('/crm/admin/assignment-history') || name.includes('assignment history')) return 'Archive';
  if (id === 'admin-crm-workload' || path.includes('/crm/admin/workload') || name.includes('workload')) return 'Scale';

  // 6. CRM Reports
  if (id === 'admin-crm-reports-overview' || path.includes('/crm/reports/overview') || name === 'reports overview') return 'BarChart3';
  if (id === 'admin-crm-reports-leads' || path.includes('/crm/reports/leads') || name.includes('lead reports')) return 'TrendingUp';
  if (id === 'admin-crm-reports-calls' || path.includes('/crm/reports/calls') || name.includes('call reports')) return 'Radio';
  if (id === 'admin-crm-reports-follow-ups' || path.includes('/crm/reports/follow-ups') || name.includes('follow-up reports')) return 'CalendarRange';
  if (id === 'admin-crm-reports-team-performance' || path.includes('/crm/reports/team-performance') || name.includes('team performance')) return 'Medal';
  if (id === 'admin-crm-reports-conversion-funnel' || path.includes('/crm/reports/conversion-funnel') || name.includes('conversion funnel')) return 'Filter';
  if (id === 'admin-crm-reports-user-activity' || path.includes('/crm/reports/user-activity') || name.includes('user activity')) return 'Timer';

  // 7. Telecaller specific
  if (id === 'admin-telecaller-call-workspace' || path.includes('/telecaller/call-workspace') || name.includes('call workspace')) return 'Mic';
  if (id === 'admin-telecaller-lead-detail' || path.includes('/telecaller/lead-detail') || name.includes('lead detail')) return 'UserCheck';
  if (path.includes('/telecaller/dashboard')) return 'Gauge';

  // 8. Payroll
  if (id === 'salary-component' || path.includes('/salary-component') || name.includes('salary component')) return 'Coins';
  if (id === 'salary-structure' || path.includes('/salary-structure') || name.includes('salary structure')) return 'Layers';
  if (id === 'salary-assignment' || path.includes('/salary-assignment') || name.includes('employee salary')) return 'Calculator';
  if (id === 'assign-salary' || path.includes('/assign-salary') || name.includes('assign salary')) return 'Wallet';
  if (id === 'payroll-process' || path.includes('/payroll-process') || name.includes('payroll process')) return 'Banknote';
  if (id === 'payslip' || path.includes('/payslip') || name.includes('payslip')) return 'ReceiptText';
  if (id === 'payroll-reports' || path.includes('/payroll-reports') || name.includes('payroll reports')) return 'FileBarChart';

  // 9. Main / User & Admin Pages
  if (id === 'dashboard' || path.includes('/user-dashboard') || path.includes('/dashboard-overview') || name === 'dashboard') return 'LayoutDashboard';
  if (id === 'attendance' || path.endsWith('/attendance') || name === 'attendance') return 'Clock';
  if (id === 'my-leaves' || path.includes('/my-leaves') || name === 'my leaves') return 'CalendarOff';
  if (id === 'employee-leaves' || id === 'emp-leaves' || path.includes('/emp-leaves') || name.includes('leave management') || name.includes('employee leaves') || name.includes('employees leaves')) return 'CalendarCheck';
  if (id === 'leave-policy' || path.includes('/leave-policy') || name.includes('leave policy')) return 'ScrollText';
  if (id === 'my-assets' || path.includes('/my-assets') || name === 'my assets') return 'Laptop';
  if (id === 'employee-assets' || id === 'emp-assets' || path.includes('/emp-assets') || path.includes('/company-assets') || path.includes('/asset-management') || name.includes('company assets') || name.includes('employee assets') || name.includes('assets management')) return 'Boxes';
  if (id === 'employee-attendance' || id === 'emp-attendance' || path.includes('/emp-attendance') || name.includes('employee attendance') || name.includes('employees attendance')) return 'CalendarDays';
  if (id === 'chat' || path.includes('/chat') || name === 'chat') return 'MessageSquare';
  if (id === 'alerts' || id === 'alert' || (path.includes('/alert') && !path.includes('create-alert')) || name === 'alerts' || name === 'alert') return 'Bell';
  if (id === 'create-alert' || path.includes('/create-alert') || name.includes('create alert')) return 'Megaphone';
  if (id === 'support-desk' || path.includes('/support-desk') || name.includes('support desk')) return 'LifeBuoy';
  if (id === 'support-operations' || path.includes('/support-operations') || name.includes('support operations')) return 'Wrench';
  if (id === 'bulk-email' || path.includes('/bulk-email') || name.includes('bulk email')) return 'Mails';
  if (id === 'create-user' || path.includes('/create-user') || name.includes('create user')) return 'UserPlus';
  if (id === 'register-request' || path.includes('/register-request') || name.includes('register request')) return 'FileCheck';
  if (id === 'change-password' || path.includes('/change-password') || name.includes('change password')) return 'KeyRound';
  if (id === 'feedback-questionnaire' || path.includes('/feedback-questionnaire') || name.includes('feedback') || name.includes('questionnaire')) return 'MessageSquareQuote';
  if (id === 'sidebarmanagement' || id === 'sidebar-management' || path.includes('sidebarmanagement') || name.includes('sidebar management')) return 'PanelLeft';
  if (id === 'department' || path.includes('/department') || name.includes('department')) return 'Network';
  if (id === 'jobrolemanagement' || id === 'job-role-management' || path.includes('jobrolemanagement') || name.includes('job role')) return 'IdCard';

  // 10. Tasks
  if (id === 'create-task' || path.includes('/task-management') || name === 'create task' || name === 'my tasks') return 'ListTodo';
  if (id === 'admin-create-task' || id === 'admin-task-create' || path.includes('/admin-task-create') || name.includes('admin create task') || name.includes('assign task')) return 'ListPlus';
  if (id === 'company-all-tasks' || id === 'company-all-task' || path.includes('/company-all-task') || name.includes('company all tasks')) return 'ListChecks';
  if (id === 'department-all-tasks' || id === 'department-all-task' || path.includes('/department-all-task') || name.includes('department all tasks')) return 'ClipboardCheck';

  // 11. Projects
  if (id === 'admin-projects' || id === 'adminproject' || path.includes('/adminproject') || name.includes('manage projects') || name.includes('admin project')) return 'Briefcase';
  if (id === 'projects' || id === 'project' || path.includes('/project') || name.includes('project')) return 'FolderKanban';

  // 12. Groups & Teams
  if (id === 'manage-groups' || path.includes('/manage-groups') || name.includes('group')) return 'Users';

  // 13. Meetings
  if (id === 'client-meeting' || path.includes('/client-meeting') || name.includes('client meeting')) return 'Presentation';
  if (id === 'create-employee-meeting' || id === 'admin-meeting' || path.includes('/admin-meeting') || name.includes('create employee meeting') || name.includes('admin meeting')) return 'CalendarPlus';
  if (id === 'employee-meeting' || path.includes('/employee-meeting') || name.includes('meeting')) return 'Video';

  // 14. Employees directory
  if (id === 'employee-details' || id === 'emp-details' || path.includes('/emp-details') || name.includes('employee details')) return 'Contact';

  // 15. Clients
  if (id === 'client-plans' || path.includes('/client-plans') || name.includes('client plan')) return 'Crown';
  if (id === 'active-clients' || path.includes('/active-clients') || name.includes('active client')) return 'Building2';
  if (id === 'holiday' || path.endsWith('/holiday') || name === 'holiday') return 'CalendarDays';
  if (id === 'client-management' || id === 'emp-client' || path.includes('/emp-client') || name.includes('client')) return 'Handshake';

  // Fallback: use item icon if string and known, or clean default
  if (item?.icon && typeof item.icon === 'string') {
    return item.icon;
  }

  return 'LayoutDashboard';
};

// Admin CRM sidebar scaffold. Add new page ids to a group's itemIds when its
// route is added to the normal sidebar configuration.
const ADMIN_CRM_MENU_GROUPS = [
  { id: 'lead-management', name: 'Lead Management', icon: 'Target', itemIds: ['admin-crm-lead-overview', 'admin-crm-all-leads', 'admin-crm-add-lead', 'admin-crm-lead-sources', 'admin-crm-lead-types', 'admin-crm-import-export-leads'] },
  { id: 'call-management', name: 'Call Management', icon: 'PhoneCall', itemIds: ['admin-crm-call-overview', 'admin-crm-assigned-calls', 'admin-crm-todays-calls', 'admin-crm-pending-calls', 'admin-crm-scheduled-calls', 'admin-crm-completed-calls', 'admin-crm-converted-calls', 'admin-crm-transferred-calls', 'admin-crm-call-history'] },
  { id: 'follow-up-center', name: 'Follow-Up Center', icon: 'CalendarSync', itemIds: ['admin-crm-follow-ups'], direct: true },
  { id: 'assignments', name: 'Assignments', icon: 'ListOrdered', itemIds: ['admin-crm-assignments', 'admin-crm-assignment-bulk', 'admin-crm-assignment-history', 'admin-crm-workload'] },
  { id: 'reports', name: 'Reports', icon: 'BarChart3', itemIds: ['admin-crm-reports-overview', 'admin-crm-reports-leads', 'admin-crm-reports-calls', 'admin-crm-reports-follow-ups', 'admin-crm-reports-team-performance', 'admin-crm-reports-conversion-funnel', 'admin-crm-reports-user-activity'] },
];

const getIconComponent = (iconName, extraProps = {}) => {
  if (!iconName) {
    return <LayoutDashboard size={20} strokeWidth={1.9} {...extraProps} />;
  }

  if (React.isValidElement(iconName)) {
    return iconName;
  }

  if (typeof iconName === 'function') {
    const Component = iconName;
    return <Component size={20} strokeWidth={1.9} {...extraProps} />;
  }

  const rawKey = String(iconName).trim();
  let IconComponent = iconMap[rawKey];

  if (!IconComponent) {
    const lower = rawKey.toLowerCase();
    const match = Object.keys(iconMap).find(k => k.toLowerCase() === lower);
    if (match) {
      IconComponent = iconMap[match];
    }
  }

  if (!IconComponent) {
    IconComponent = LayoutDashboard;
  }

  return <IconComponent size={20} strokeWidth={1.9} {...extraProps} />;
};


const fixedDefaultItems = [
  {
    id: 'dashboard',
    name: 'Dashboard',
    icon: 'LayoutDashboard',
    path: '/ciisUser/user-dashboard',
    category: 'main',
    order: 1
  },
  {
    id: 'attendance',
    name: 'Attendance',
    icon: 'Clock',
    path: '/ciisUser/attendance',
    category: 'main',
    order: 2
  },
  {
    id: 'my-leaves',
    name: 'My Leaves',
    icon: 'CalendarOff',
    path: '/ciisUser/my-leaves',
    category: 'main',
    order: 3
  },
  {
    id: 'my-assets',
    name: 'My Assets',
    icon: 'Laptop',
    path: '/ciisUser/my-assets',
    category: 'main',
    order: 4
  },
  {
    id: 'chat',
    name: 'Chat',
    icon: 'MessageSquare',
    path: '/ciisUser/chat',
    category: 'communication',
    order: 7
  },
  {
    id: 'active-clients',
    name: 'Active Clients',
    icon: 'Building2',
    path: '/ciisUser/active-clients',
    category: 'clients',
    order: 9
  },
  {
    id: 'holiday',
    name: 'Holiday',
    icon: 'CalendarDays',
    path: '/ciisUser/holiday',
    category: 'admin',
    order: 9.5
  },
  {
    id: 'support-desk',
    name: 'Support Desk',
    icon: 'LifeBuoy',
    path: '/ciisUser/support-desk',
    category: 'communication',
    order: 10
  },
  {
    id: 'bulk-email',
    name: 'Bulk Email',
    icon: 'Mails',
    path: '/ciisUser/bulk-email',
    category: 'communication',
    order: 10.5
  },
  {
    id: 'create-user',
    name: 'Create User',
    icon: 'UserPlus',
    path: '/ciisUser/create-user',
    category: 'admin',
    order: 11
  }
];

const crmSidebarItems = CRM_PAGES.map((page, index) => ({
  id: page.id,
  name: page.name,
  icon: page.icon || 'Gauge',
  path: `/ciisUser/${page.path}`,
  category: page.category || 'admin-crm',
  order: 31 + index / 100
}));

const clientMenuItems = [
  {
    id: 'client-dashboard',
    name: 'Dashboard',
    icon: 'LayoutGrid',
    path: '/client/dashboard',
    category: 'main',
    order: 1
  },
  {
    id: 'client-my-services',
    name: 'My Services',
    icon: 'Sparkles',
    path: '/client/my-services',
    category: 'main',
    order: 2
  },
  {
    id: 'client-tasks-updates',
    name: 'Tasks & Updates',
    icon: 'CheckSquare2',
    path: '/client/tasks-updates',
    category: 'main',
    order: 3
  },
  {
    id: 'client-marketplace',
    name: 'Explore Services',
    icon: 'ShoppingBag',
    path: '/client/marketplace',
    category: 'main',
    order: 4
  },
  {
    id: 'client-support-tickets',
    name: 'Meetings',
    icon: 'ScreenShare',
    path: '/client/support-tickets',
    category: 'main',
    order: 5
  },
  {
    id: 'client-documents',
    name: 'Documents',
    icon: 'FileText',
    path: '/client/documents',
    category: 'main',
    order: 6
  },
  {
    id: 'client-payments',
    name: 'Payments',
    icon: 'CreditCard',
    path: '/client/payments',
    category: 'main',
    order: 7
  },
];


const allPagesItems = [
  ...TELECALLER_PAGES,
  {
    id: 'admin-crm-scheduled-calls',
    name: 'Scheduled Calls',
    icon: 'CalendarClock',
    path: '/ciisUser/crm/admin/scheduled-calls',
    category: 'crm',
    order: 24.6135
  },
  {
    id: 'dashboard',
    name: 'Dashboard',
    icon: 'LayoutDashboard',
    path: '/ciisUser/user-dashboard',
    category: 'main',
    order: 1
  },
  {
    id: 'attendance',
    name: 'Attendance',
    icon: 'Clock',
    path: '/ciisUser/attendance',
    category: 'main',
    order: 2
  },
  {
    id: 'my-leaves',
    name: 'My Leaves',
    icon: 'CalendarOff',
    path: '/ciisUser/my-leaves',
    category: 'main',
    order: 3
  },
  {
    id: 'my-assets',
    name: 'My Assets',
    icon: 'Laptop',
    path: '/ciisUser/my-assets',
    category: 'main',
    order: 4
  },
  {
    id: 'alerts',
    name: 'Alerts',
    icon: 'Bell',
    path: '/ciisUser/alert',
    category: 'communication',
    order: 5
  },
  {
    id: 'create-alert',
    name: 'Create Alert',
    icon: 'Megaphone',
    path: '/ciisUser/create-alert',
    category: 'communication',
    order: 6
  },
  {
    id: 'promotions',
    name: 'Promotions',
    icon: 'Megaphone',
    path: '/ciisUser/promotions',
    category: 'communication',
    order: 6.5
  },
  {
    id: 'user-activity',
    name: 'Employee Activity',
    icon: 'Activity',
    path: '/ciisUser/user-activity',
    category: 'administration',
    order: 29.2
  },
  {
    id: 'projects',
    name: 'My Projects',
    icon: 'FolderKanban',
    path: '/ciisUser/project',
    category: 'projects',
    order: 7
  },
  {
    id: 'employee-details',
    name: 'Employee Details',
    icon: 'Contact',
    path: '/ciisUser/emp-details',
    category: 'administration',
    order: 8
  },
  {
    id: 'SidebarManagement',
    name: 'Sidebar Management',
    icon: 'PanelLeft',
    path: '/ciisUser/SidebarManagement',
    category: 'administration',
    order: 9
  },
  {
    id: 'company-ai-settings',
    name: 'Company AI & Tokens',
    icon: 'Bot',
    path: '/ciisUser/company-ai-settings',
    category: 'administration',
    order: 9.5
  },
  {
    id: 'employee-leaves',
    name: 'Leave Management',
    icon: 'CalendarCheck',
    path: '/ciisUser/emp-leaves',
    category: 'administration',
    order: 10
  },
  {
    id: 'leave-policy',
    name: 'Leave Policy',
    icon: 'ScrollText',
    path: '/ciisUser/leave-policy',
    category: 'administration',
    order: 10.1
  },
  {
    id: 'employee-assets',
    name: 'Employee Assets',
    icon: 'Boxes',
    path: '/ciisUser/emp-assets',
    category: 'administration',
    order: 11
  },
  {
    id: 'company-assets',
    name: 'Asset Management',
    icon: 'Boxes',
    path: '/ciisUser/company-assets',
    category: 'administration',
    order: 11.5
  },
  {
    id: 'employee-attendance',
    name: 'Employee Attendance',
    icon: 'CalendarDays',
    path: '/ciisUser/emp-attendance',
    category: 'administration',
    order: 12
  },
  {
    id: 'department',
    name: 'Department Management',
    icon: 'Network',
    path: '/ciisUser/department',
    category: 'administration',
    order: 12.1
  },
  {
    id: 'JobRoleManagement',
    name: 'Job Role Management',
    icon: 'IdCard',
    path: '/ciisUser/JobRoleManagement',
    category: 'administration',
    order: 12.2
  },
  {
    id: 'create-task',
    name: 'Create Task',
    icon: 'ListTodo',
    path: '/ciisUser/task-management',
    category: 'tasks',
    order: 13
  },
  {
    id: 'admin-create-task',
    name: 'Admin Create Task',
    icon: 'ListPlus',
    path: '/ciisUser/admin-task-create',
    category: 'tasks',
    order: 14
  },
  {
    id: 'manage-groups',
    name: 'Manage Groups',
    icon: 'Users',
    path: '/ciisUser/manage-groups',
    category: 'administration',
    order: 15
  },
  {
    id: 'employee-meeting',
    name: 'Employee Meeting',
    icon: 'Video',
    path: '/ciisUser/employee-meeting',
    category: 'meetings',
    order: 16
  },
  {
    id: 'client-meeting',
    name: 'Client Meeting',
    icon: 'Presentation',
    path: '/ciisUser/client-meeting',
    category: 'meetings',
    order: 17
  },
  {
    id: 'create-employee-meeting',
    name: 'Create Employee Meeting',
    icon: 'CalendarPlus',
    path: '/ciisUser/admin-meeting',
    category: 'meetings',
    order: 18
  },
  {
    id: 'admin-projects',
    name: 'Manage Projects',
    icon: 'Briefcase',
    path: '/ciisUser/adminproject',
    category: 'projects',
    order: 19
  },
  {
    id: 'company-all-tasks',
    name: 'Company All Tasks',
    icon: 'ListChecks',
    path: '/ciisUser/company-all-task',
    category: 'tasks',
    order: 20
  },
  {
    id: 'department-all-tasks',
    name: 'Department All Tasks',
    icon: 'ClipboardCheck',
    path: '/ciisUser/department-all-task',
    category: 'tasks',
    order: 21
  },
  {
    id: 'client-management',
    name: 'Client Management',
    icon: 'Handshake',
    path: '/ciisUser/emp-client',
    category: 'clients',
    order: 22
  },
  {
    id: 'client-plans',
    name: 'Client Plans',
    icon: 'Crown',
    path: '/ciisUser/client-plans',
    category: 'clients',
    order: 22.4
  },
  {
    id: 'active-clients',
    name: 'Active Clients',
    icon: 'Building2',
    path: '/ciisUser/active-clients',
    category: 'clients',
    order: 23
  },
  {
    id: 'holiday',
    name: 'Holiday',
    icon: 'CalendarDays',
    path: '/ciisUser/holiday',
    category: 'admin',
    order: 23.5
  },
  {
    id: 'salary-component',
    name: 'Salary Component',
    icon: 'Coins',
    path: '/ciisUser/salary-component',
    category: 'payroll',
    order: 24
  },
  {
    id: 'salary-structure',
    name: 'Salary Structure',
    icon: 'Layers',
    path: '/ciisUser/salary-structure',
    category: 'payroll',
    order: 24.1
  },
  {
    id: 'salary-assignment',
    name: 'Employee Salary',
    icon: 'Calculator',
    path: '/ciisUser/salary-assignment',
    category: 'payroll',
    order: 24.2
  },
  {
    id: 'assign-salary',
    name: 'Assign Salary',
    icon: 'Wallet',
    path: '/ciisUser/assign-salary',
    category: 'payroll',
    order: 24.25
  },
  {
    id: 'payroll-process',
    name: 'Payroll Process',
    icon: 'Banknote',
    path: '/ciisUser/payroll-process',
    category: 'payroll',
    order: 24.3
  },
  {
    id: 'payslip',
    name: 'Payslip',
    icon: 'ReceiptText',
    path: '/ciisUser/payslip',
    category: 'payroll',
    order: 24.4
  },
  {
    id: 'payroll-reports',
    name: 'Payroll Reports',
    icon: 'FileBarChart',
    path: '/ciisUser/payroll-reports',
    category: 'payroll',
    order: 24.5
  },
  {
    id: 'chat',
    name: 'Chat',
    icon: 'MessageSquare',
    path: '/ciisUser/chat',
    category: 'communication',
    order: 25
  },
  {
    id: 'admin-crm-dashboard',
    name: 'Admin CRM',
    icon: 'Gauge',
    path: '/ciisUser/crm/admin/dashboard',
    category: 'crm',
    order: 24.6
  },
  {
    id: 'admin-crm-lead-overview',
    name: 'Lead Overview',
    icon: 'Compass',
    path: '/ciisUser/crm/admin/lead-overview',
    category: 'crm',
    order: 24.6005
  },
  {
    id: 'admin-crm-all-leads',
    name: 'All Leads',
    icon: 'UserSearch',
    path: '/ciisUser/crm/admin/all-leads',
    category: 'crm',
    order: 24.6008
  },
  {
    id: 'admin-crm-add-lead',
    name: 'Add Lead',
    icon: 'UserRoundPlus',
    path: '/ciisUser/crm/admin/add-lead',
    category: 'crm',
    order: 24.601
  },
  {
    id: 'admin-crm-lead-sources',
    name: 'Lead Sources',
    icon: 'GitFork',
    path: '/ciisUser/crm/admin/lead-sources',
    category: 'crm',
    order: 24.602
  },
  {
    id: 'admin-crm-lead-types',
    name: 'Lead Types',
    icon: 'Tags',
    path: '/ciisUser/crm/admin/lead-types',
    category: 'crm',
    order: 24.603
  },
  {
    id: 'admin-crm-import-export-leads',
    name: 'Import & Export',
    icon: 'ArrowDownUp',
    path: '/ciisUser/crm/admin/import-export-leads',
    category: 'crm',
    order: 24.604
  },
  {
    id: 'admin-crm-assigned-calls',
    name: 'Assigned Calls',
    icon: 'PhoneIncoming',
    path: '/ciisUser/crm/admin/assigned-calls',
    category: 'crm',
    order: 24.61
  },
  {
    id: 'admin-crm-call-overview',
    name: 'Call Overview',
    icon: 'Activity',
    path: '/ciisUser/crm/admin/call-overview',
    category: 'crm',
    order: 24.605
  },
  {
    id: 'admin-crm-todays-calls',
    name: "Today's Calls",
    icon: 'Phone',
    path: '/ciisUser/crm/admin/todays-calls',
    category: 'crm',
    order: 24.612
  },
  {
    id: 'admin-crm-pending-calls',
    name: 'Pending Calls',
    icon: 'PhoneMissed',
    path: '/ciisUser/crm/admin/pending-calls',
    category: 'crm',
    order: 24.613
  },
  {
    id: 'admin-crm-completed-calls',
    name: 'Completed Calls',
    icon: 'PhoneOutgoing',
    path: '/ciisUser/crm/admin/completed-calls',
    category: 'crm',
    order: 24.614
  },
  {
    id: 'admin-crm-converted-calls',
    name: 'Converted Calls',
    icon: 'Trophy',
    path: '/ciisUser/crm/admin/converted-calls',
    category: 'crm',
    order: 24.615
  },
  {
    id: 'admin-crm-transferred-calls',
    name: 'Transferred Calls',
    icon: 'PhoneForwarded',
    path: '/ciisUser/crm/admin/transferred-calls',
    category: 'crm',
    order: 24.616
  },
  {
    id: 'admin-crm-call-history',
    name: 'Call History',
    icon: 'History',
    path: '/ciisUser/crm/admin/call-history',
    category: 'crm',
    order: 24.617
  },
  {
    id: 'admin-crm-follow-ups',
    name: 'Follow-Up Center',
    icon: 'CalendarSync',
    path: '/ciisUser/crm/admin/follow-ups',
    category: 'crm',
    order: 24.618
  },
  {
    id: 'admin-crm-assignments',
    name: 'Assignments Overview',
    icon: 'ListOrdered',
    path: '/ciisUser/crm/admin/assignments',
    category: 'crm',
    order: 24.619
  },
  {
    id: 'admin-crm-assignment-bulk',
    name: 'Bulk Assignment',
    icon: 'FolderInput',
    path: '/ciisUser/crm/admin/assignment-bulk',
    category: 'crm',
    order: 24.620
  },
  {
    id: 'admin-crm-assignment-history',
    name: 'Assignment History',
    icon: 'Archive',
    path: '/ciisUser/crm/admin/assignment-history',
    category: 'crm',
    order: 24.621
  },
  {
    id: 'admin-crm-workload',
    name: 'Workload Distribution',
    icon: 'Scale',
    path: '/ciisUser/crm/admin/workload',
    category: 'crm',
    order: 24.622
  },
  {
    id: 'admin-crm-reports-overview',
    name: 'Reports Overview',
    icon: 'BarChart3',
    path: '/ciisUser/crm/reports/overview',
    category: 'crm',
    order: 24.627
  },
  {
    id: 'admin-crm-reports-leads',
    name: 'Lead Reports',
    icon: 'TrendingUp',
    path: '/ciisUser/crm/reports/leads',
    category: 'crm',
    order: 24.628
  },
  {
    id: 'admin-crm-reports-calls',
    name: 'Call Reports',
    icon: 'Radio',
    path: '/ciisUser/crm/reports/calls',
    category: 'crm',
    order: 24.629
  },
  {
    id: 'admin-crm-reports-follow-ups',
    name: 'Follow-Up Reports',
    icon: 'CalendarRange',
    path: '/ciisUser/crm/reports/follow-ups',
    category: 'crm',
    order: 24.631
  },
  {
    id: 'admin-crm-reports-team-performance',
    name: 'Team Performance',
    icon: 'Medal',
    path: '/ciisUser/crm/reports/team-performance',
    category: 'crm',
    order: 24.632
  },
  {
    id: 'admin-crm-reports-conversion-funnel',
    name: 'Conversion Funnel',
    icon: 'Filter',
    path: '/ciisUser/crm/reports/conversion-funnel',
    category: 'crm',
    order: 24.633
  },
  {
    id: 'admin-crm-reports-user-activity',
    name: 'User Activity',
    icon: 'Timer',
    path: '/ciisUser/crm/reports/user-activity',
    category: 'crm',
    order: 24.634
  },
  {
    id: 'support-operations',
    name: 'Support Operations',
    icon: 'Wrench',
    path: '/ciisUser/support-operations',
    category: 'administration',
    order: 27
  },
  // Shown when the company plan includes feedback-questionnaire (filterItemsByCompanyAccess).
  {
    id: 'feedback-questionnaire',
    name: 'Feedback / Questionnaire',
    icon: 'MessageSquareQuote',
    path: '/ciisUser/feedback-questionnaire',
    category: 'administration',
    order: 27.5
  },
  {
    id: 'support-desk',
    name: 'Support Desk',
    icon: 'LifeBuoy',
    path: '/ciisUser/support-desk',
    category: 'communication',
    order: 28
  },
  {
    id: 'bulk-email',
    name: 'Bulk Email',
    icon: 'Mails',
    path: '/ciisUser/bulk-email',
    category: 'communication',
    order: 28.5
  },
  {
    id: 'create-user',
    name: 'Create User',
    icon: 'UserPlus',
    path: '/ciisUser/create-user',
    category: 'admin',
    order: 29
  },
  {
    id: 'register-request',
    name: 'Register Request',
    icon: 'FileCheck',
    path: '/ciisUser/register-request',
    category: 'administration',
    order: 29.1
  },
  {
    id: 'change-password',
    name: 'Change Password',
    icon: 'KeyRound',
    path: '/ciisUser/change-password',
    category: 'settings',
    order: 30
  },
  ...crmSidebarItems
];


const getPathFromName = (name) => {
  const pathMap = {
    'Dashboard': '/ciisUser/user-dashboard',
    'Dynamic Dashboard Overview': '/ciisUser/dashboard-overview',
    'dashboard-overview': '/ciisUser/dashboard-overview',
    'My Attendance': '/ciisUser/attendance',
    'Attendance': '/ciisUser/attendance',
    'My Leaves': '/ciisUser/my-leaves',
    'My Assets': '/ciisUser/my-assets',
    'My Details': '/ciisUser/profile',
    'My Profile': '/ciisUser/profile',
    'Profile': '/ciisUser/profile',
    'Alerts': '/ciisUser/alert',
    'Create Alert': '/ciisUser/create-alert',
    'Promotions': '/ciisUser/promotions',
    'Employee Activity': '/ciisUser/user-activity',
    'Projects': '/ciisUser/project',
    'My Projects': '/ciisUser/project',
    'Employee Details': '/ciisUser/emp-details',
    'Sidebar Management': '/ciisUser/SidebarManagement',
    'Company AI & Tokens': '/ciisUser/company-ai-settings',
    'company-ai-settings': '/ciisUser/company-ai-settings',
    'Employee Leaves': '/ciisUser/emp-leaves',
    'Team Leaves': '/ciisUser/emp-leaves',
    'Leave Management': '/ciisUser/emp-leaves',
    'Leave Policy Master': '/ciisUser/leave-policy-master',
    'Leave Policy': '/ciisUser/leave-policy',
    'Employee Assets': '/ciisUser/emp-assets',
    'Employee Attendance': '/ciisUser/emp-attendance',
    'Department Management': '/ciisUser/department',
    'Job Role Management': '/ciisUser/JobRoleManagement',
    'Create Task': '/ciisUser/task-management',
    'Admin Create Task': '/ciisUser/admin-task-create',
    'Manage Groups': '/ciisUser/manage-groups',
    'Employee Meeting': '/ciisUser/employee-meeting',
    'Client Meeting': '/ciisUser/client-meeting',
    'Bulk Email': '/ciisUser/bulk-email',
    'Create Employee Meeting': '/ciisUser/admin-meeting',
    'Admin Projects': '/ciisUser/adminproject',
    'Manage Projects': '/ciisUser/adminproject',
    'Company All Tasks': '/ciisUser/company-all-task',
    'Department All Tasks': '/ciisUser/department-all-task',
    'Client Management': '/ciisUser/emp-client',
    'Active Clients': '/ciisUser/active-clients',
    'Holiday': '/ciisUser/holiday',
    'Salary Component': '/ciisUser/salary-component',
    'Salary Structure': '/ciisUser/salary-structure',
    'Salary Assignment': '/ciisUser/salary-assignment',
    'Employee Salary': '/ciisUser/salary-assignment',
    'Assign Salary': '/ciisUser/assign-salary',
    'Payroll Process': '/ciisUser/payroll-process',
    'Payslip': '/ciisUser/payslip',
    'Payroll Reports': '/ciisUser/payroll-reports',
    'Payment': '/client/payments',
    'Payments': '/client/payments',
    'My Services': '/client/my-services',
    'Tasks & Updates': '/client/tasks-updates',
    'Explore Services': '/client/marketplace',
    'Service Marketplace': '/client/marketplace',
    'Meetings': '/client/support-tickets',
    'Support Tickets': '/client/support-tickets',
    'Documents': '/client/documents',
    'Services & Tasks': '/client/services-tasks',
    'Create User': '/ciisUser/create-user',
    'Change Password': '/ciisUser/change-password',
    'Team Overview': '/ciisUser/crm/admin/team',
    'Users': '/ciisUser/crm/admin/users',
    'Add User': '/ciisUser/crm/admin/add-user',
    'User Type': '/ciisUser/crm/admin/user-type',
    'User Types': '/ciisUser/crm/admin/user-type',
    'Lead Overview': '/ciisUser/crm/admin/lead-overview',
    'All Leads': '/ciisUser/crm/admin/all-leads',
    'Add Lead': '/ciisUser/crm/admin/add-lead',
    'Lead Sources': '/ciisUser/crm/admin/lead-sources',
    'Lead Types': '/ciisUser/crm/admin/lead-types',
    'Import & Export': '/ciisUser/crm/admin/import-export-leads',
    'Import & Export Leads': '/ciisUser/crm/admin/import-export-leads',
    'Call Overview': '/ciisUser/crm/admin/call-overview',
    'Assigned Calls': '/ciisUser/crm/admin/assigned-calls',
    "Today's Calls": '/ciisUser/crm/admin/todays-calls',
    'Pending Calls': '/ciisUser/crm/admin/pending-calls',
    'Scheduled Calls': '/ciisUser/crm/admin/scheduled-calls',
    'Completed Calls': '/ciisUser/crm/admin/completed-calls',
    'Converted Calls': '/ciisUser/crm/admin/converted-calls',
    'Transferred Calls': '/ciisUser/crm/admin/transferred-calls',
    'Call History': '/ciisUser/crm/admin/call-history',
    'Follow-Up Center': '/ciisUser/crm/admin/follow-ups',
    'Follow Up Center': '/ciisUser/crm/admin/follow-ups',
    'Assignments': '/ciisUser/crm/admin/assignments',
    'Assignments Overview': '/ciisUser/crm/admin/assignments',
    'Bulk Assignment': '/ciisUser/crm/admin/assignment-bulk',
    'Assignment History': '/ciisUser/crm/admin/assignment-history',
    'Workload Distribution': '/ciisUser/crm/admin/workload',
    'Team Workload': '/ciisUser/crm/admin/workload',
    'Reports Overview': '/ciisUser/crm/reports/overview',
    'Lead Reports': '/ciisUser/crm/reports/leads',
    'Call Reports': '/ciisUser/crm/reports/calls',
    'Follow-Up Reports': '/ciisUser/crm/reports/follow-ups',
    'Team Performance': '/ciisUser/crm/reports/team-performance',
    'Conversion Funnel': '/ciisUser/crm/reports/conversion-funnel',
    'User Activity': '/ciisUser/crm/reports/user-activity'
  };

  return pathMap[name] || '/ciisUser/user-dashboard';
};

const getMenuDisplayName = (name) => {
  if (name === 'My Details') return 'My Profile';
  if (name === 'Projects') return 'My Projects';
  if (name === 'Admin Projects' || name === 'Admin Project') return 'Manage Projects';
  if (name === 'Salary Assignment') return 'Employee Salary';
  if (name === 'Employee Leaves') return 'Leave Management';
  return name;
};

const normalizeSidebarRouteValue = value => String(value || '')
  .trim()
  .toLowerCase()
  .split(/[?#]/)[0]
  .replace(/\/+$/, '');

const canonicalSidebarItems = [
  {
    id: 'my-leaves',
    name: 'My Leaves',
    icon: 'CalendarOff',
    path: '/ciisUser/my-leaves',
    category: 'work'
  },
  {
    id: 'emp-leaves',
    name: 'Leave Management',
    icon: 'CalendarCheck',
    path: '/ciisUser/emp-leaves',
    category: 'admin'
  },
  {
    id: 'client-management',
    name: 'Client Management',
    icon: 'Handshake',
    path: '/ciisUser/emp-client',
    category: 'clients'
  },
  {
    id: 'active-clients',
    name: 'Active Clients',
    icon: 'Building2',
    path: '/ciisUser/active-clients',
    category: 'clients'
  },
  {
    id: 'holiday',
    name: 'Holiday',
    icon: 'CalendarDays',
    path: '/ciisUser/holiday',
    category: 'admin'
  },
  {
    id: 'client-plans',
    name: 'Client Plans',
    icon: 'Crown',
    path: '/ciisUser/client-plans',
    category: 'clients'
  }
];

const canonicalSidebarItemByKey = canonicalSidebarItems.reduce((map, item) => {
  const keys = [
    item.id,
    item.name,
    item.path,
    item.path.replace(/^\/ciisUser\//i, ''),
    item.path.replace(/^\/+/, ''),
    getPathFromName(item.name)
  ];
  keys.forEach(key => {
    const normalized = normalizeSidebarRouteValue(key).replace(/^\/+/, '');
    if (normalized) map.set(normalized, item);
  });
  return map;
}, new Map());

const getCanonicalSidebarItem = item => {
  const itemId = String(item?.id || '').trim().toLowerCase();
  const itemName = String(item?.name || '').trim().toLowerCase();
  if (itemId === 'my-leaves' || itemName === 'my leaves') {
    return canonicalSidebarItems[0];
  }
  const keys = [item?.id, item?.path, item?.name]
    .map(key => normalizeSidebarRouteValue(key).replace(/^\/+/, ''))
    .filter(Boolean);
  return keys.map(key => canonicalSidebarItemByKey.get(key)).find(Boolean) || null;
};

const getMenuRouteKey = item => String(item?.path || '').split('/').filter(Boolean).pop();
const managementClientPageIds = new Set(['emp-client', 'client-management', 'client-plans', 'active-clients']);

const getMenuAccessKeys = item => {
  const id = String(item?.id || '').trim();
  const rawPath = String(item?.path || '').trim();
  const cleanPath = rawPath.replace(/^\/+/, '');
  const keys = new Set([id, rawPath, cleanPath, getMenuRouteKey(item)].filter(Boolean));

  if (id) {
    keys.add(`/ciisUser/${id}`);
    keys.add(`ciisUser/${id}`);
  }

  if (cleanPath) {
    keys.add(cleanPath.replace(/^ciisUser\//i, ''));
    keys.add(`/ciisUser/${cleanPath}`);
    keys.add(`ciisUser/${cleanPath}`);
  }

  const clientKey = id.startsWith('client-')
    ? id.substring(7)
    : cleanPath.startsWith('client-')
      ? cleanPath.substring(7)
      : cleanPath.startsWith('client/')
        ? cleanPath.substring(7)
        : '';

  if (clientKey) {
    keys.add(clientKey);
    keys.add(`/client/${clientKey}`);
    keys.add(`client/${clientKey}`);
  }

  const pathLower = cleanPath.toLowerCase();
  if (pathLower.startsWith('ciisuser/crm/admin/')) {
    const slug = pathLower.replace('ciisuser/crm/admin/', '');
    keys.add(`admin-crm-${slug}`);
    keys.add(`crm/admin/${slug}`);
  } else if (pathLower.startsWith('ciisuser/crm/reports/')) {
    const slug = pathLower.replace('ciisuser/crm/reports/', '');
    keys.add(`admin-crm-reports-${slug}`);
    keys.add(`crm/reports/${slug}`);
  } else if (pathLower.startsWith('ciisuser/telecaller/')) {
    const slug = pathLower.replace('ciisuser/telecaller/', '');
    keys.add(`admin-telecaller-${slug}`);
    keys.add(`telecaller/${slug}`);
  }

  const idLower = id.toLowerCase();
  if (idLower.startsWith('crm/admin/')) {
    const slug = idLower.replace('crm/admin/', '');
    keys.add(`admin-crm-${slug}`);
  } else if (idLower.startsWith('crm/reports/')) {
    const slug = idLower.replace('crm/reports/', '');
    keys.add(`admin-crm-reports-${slug}`);
  } else if (idLower.startsWith('telecaller/')) {
    const slug = idLower.replace('telecaller/', '');
    keys.add(`admin-telecaller-${slug}`);
  } else if (idLower.startsWith('admin-telecaller-')) {
    const slug = idLower.replace('admin-telecaller-', '');
    keys.add(`telecaller/${slug}`);
  }

  // A telecaller's own Add Lead comes with the Call Workspace in the company plan (same rule as the server).
  if (id === 'admin-telecaller-add-lead') {
    ['admin-telecaller-call-workspace', '/ciisUser/telecaller/call-workspace', 'ciisUser/telecaller/call-workspace', 'telecaller/call-workspace']
      .forEach(key => keys.add(key));
  }

  return keys;
};

const companyAccessFallbackItems = [
  ...TELECALLER_PAGES,
  ...allPagesItems.filter(item => item.category === 'crm'),
  {
    id: 'active-clients',
    name: 'Active Clients',
    icon: 'Building2',
    path: '/ciisUser/active-clients',
    category: 'clients',
    order: 22.5
  },
  {
    id: 'holiday',
    name: 'Holiday',
    icon: 'CalendarDays',
    path: '/ciisUser/holiday',
    category: 'admin',
    order: 22.6
  },
  {
    id: 'admin-crm-dashboard',
    name: 'Admin CRM',
    icon: 'Gauge',
    path: '/ciisUser/crm/admin/dashboard',
    category: 'crm',
    order: 24.6
  },
  {
    id: 'admin-crm-lead-overview',
    name: 'Lead Overview',
    icon: 'Compass',
    path: '/ciisUser/crm/admin/lead-overview',
    category: 'crm',
    order: 24.6005
  },
  {
    id: 'admin-crm-all-leads',
    name: 'All Leads',
    icon: 'UserSearch',
    path: '/ciisUser/crm/admin/all-leads',
    category: 'crm',
    order: 24.6008
  },
  {
    id: 'admin-crm-add-lead',
    name: 'Add Lead',
    icon: 'UserRoundPlus',
    path: '/ciisUser/crm/admin/add-lead',
    category: 'crm',
    order: 24.601
  },
  {
    id: 'admin-crm-lead-sources',
    name: 'Lead Sources',
    icon: 'GitFork',
    path: '/ciisUser/crm/admin/lead-sources',
    category: 'crm',
    order: 24.602
  },
  {
    id: 'admin-crm-lead-types',
    name: 'Lead Types',
    icon: 'Tags',
    path: '/ciisUser/crm/admin/lead-types',
    category: 'crm',
    order: 24.603
  },
  {
    id: 'admin-crm-import-export-leads',
    name: 'Import & Export',
    icon: 'ArrowDownUp',
    path: '/ciisUser/crm/admin/import-export-leads',
    category: 'crm',
    order: 24.604
  },
  {
    id: 'admin-crm-assigned-calls',
    name: 'Assigned Calls',
    icon: 'PhoneIncoming',
    path: '/ciisUser/crm/admin/assigned-calls',
    category: 'crm',
    order: 24.61
  },
  {
    id: 'admin-crm-call-overview',
    name: 'Call Overview',
    icon: 'Activity',
    path: '/ciisUser/crm/admin/call-overview',
    category: 'crm',
    order: 24.605
  },
  {
    id: 'admin-crm-todays-calls',
    name: "Today's Calls",
    icon: 'Phone',
    path: '/ciisUser/crm/admin/todays-calls',
    category: 'crm',
    order: 24.612
  },
  {
    id: 'admin-crm-pending-calls',
    name: 'Pending Calls',
    icon: 'PhoneMissed',
    path: '/ciisUser/crm/admin/pending-calls',
    category: 'crm',
    order: 24.613
  },
  {
    id: 'admin-crm-completed-calls',
    name: 'Completed Calls',
    icon: 'PhoneOutgoing',
    path: '/ciisUser/crm/admin/completed-calls',
    category: 'crm',
    order: 24.614
  },
  {
    id: 'admin-crm-converted-calls',
    name: 'Converted Calls',
    icon: 'Trophy',
    path: '/ciisUser/crm/admin/converted-calls',
    category: 'crm',
    order: 24.615
  },
  {
    id: 'admin-crm-transferred-calls',
    name: 'Transferred Calls',
    icon: 'PhoneForwarded',
    path: '/ciisUser/crm/admin/transferred-calls',
    category: 'crm',
    order: 24.616
  },
  {
    id: 'admin-crm-call-history',
    name: 'Call History',
    icon: 'History',
    path: '/ciisUser/crm/admin/call-history',
    category: 'crm',
    order: 24.617
  },
  {
    id: 'admin-crm-reports-overview',
    name: 'Reports Overview',
    icon: 'BarChart3',
    path: '/ciisUser/crm/reports/overview',
    category: 'crm',
    order: 24.627
  },
  {
    id: 'admin-crm-reports-leads',
    name: 'Lead Reports',
    icon: 'TrendingUp',
    path: '/ciisUser/crm/reports/leads',
    category: 'crm',
    order: 24.628
  },
  {
    id: 'admin-crm-reports-calls',
    name: 'Call Reports',
    icon: 'Radio',
    path: '/ciisUser/crm/reports/calls',
    category: 'crm',
    order: 24.629
  },
  {
    id: 'admin-crm-reports-follow-ups',
    name: 'Follow-Up Reports',
    icon: 'CalendarRange',
    path: '/ciisUser/crm/reports/follow-ups',
    category: 'crm',
    order: 24.631
  },
  {
    id: 'admin-crm-reports-team-performance',
    name: 'Team Performance',
    icon: 'Medal',
    path: '/ciisUser/crm/reports/team-performance',
    category: 'crm',
    order: 24.632
  },
  {
    id: 'admin-crm-reports-conversion-funnel',
    name: 'Conversion Funnel',
    icon: 'Filter',
    path: '/ciisUser/crm/reports/conversion-funnel',
    category: 'crm',
    order: 24.633
  },
  {
    id: 'admin-crm-reports-user-activity',
    name: 'User Activity',
    icon: 'Timer',
    path: '/ciisUser/crm/reports/user-activity',
    category: 'crm',
    order: 24.634
  },
  {
    id: 'salary-component',
    name: 'Salary Component',
    icon: 'Coins',
    path: '/ciisUser/salary-component',
    category: 'payroll',
    order: 24.0
  },
  {
    id: 'salary-structure',
    name: 'Salary Structure',
    icon: 'Layers',
    path: '/ciisUser/salary-structure',
    category: 'payroll',
    order: 24.1
  },
  {
    id: 'salary-assignment',
    name: 'Employee Salary',
    icon: 'Calculator',
    path: '/ciisUser/salary-assignment',
    category: 'payroll',
    order: 24.2
  },
  {
    id: 'assign-salary',
    name: 'Assign Salary',
    icon: 'Wallet',
    path: '/ciisUser/assign-salary',
    category: 'payroll',
    order: 24.25
  },
  {
    id: 'payroll-process',
    name: 'Payroll Process',
    icon: 'Banknote',
    path: '/ciisUser/payroll-process',
    category: 'payroll',
    order: 24.3
  },
  {
    id: 'payslip',
    name: 'Payslip',
    icon: 'ReceiptText',
    path: '/ciisUser/payslip',
    category: 'payroll',
    order: 24.4
  },
  {
    id: 'payroll-reports',
    name: 'Payroll Reports',
    icon: 'FileBarChart',
    path: '/ciisUser/payroll-reports',
    category: 'payroll',
    order: 24.5
  },
  ...crmSidebarItems
];

const filterItemsByCompanyAccess = (items, companyData, permissionPages) => {
  const managed = new Map((permissionPages || []).filter(page => typeof page.entitled === 'boolean')
    .map(page => [getManagedPermissionPath(page.path), page.entitled || page.canManageRegistrationRequests === true]));
  const allowedPages = Array.isArray(companyData?.allowedPages) ? companyData.allowedPages : [];
  if (allowedPages.length === 0) return items.filter(item => {
    const entitled = managed.get(getManagedPermissionPath(item.path));
    return entitled ?? item.category !== 'admin-telecaller';
  });

  const normalizeKey = value => String(value || '').trim().replace(/^\/+/, '').toLowerCase();
  const allowedSet = new Set(allowedPages.map(item => normalizeKey(item)).filter(Boolean));
  const hasCrmAccess = allowedSet.has('crm') || allowedSet.has('admin-crm');

  return items.filter(item => {
    const entitled = managed.get(getManagedPermissionPath(item.path));
    if (entitled !== undefined) return entitled;
    // Dashboard is the authenticated landing route, not an optional feature.
    // Keeping it prevents stale allowedPages data from hiding the Main link.
    if (['dashboard', 'user-dashboard'].includes(String(item?.id || '').toLowerCase()) ||
      String(item?.path || '').toLowerCase().replace(/\/+$/, '') === '/ciisuser/user-dashboard') {
      return true;
    }
    // Promotions is not a plan feature: the server decides who may open it.
    if (String(item?.id || '').toLowerCase() === 'promotions' ||
      String(item?.path || '').toLowerCase().replace(/\/+$/, '') === '/ciisuser/promotions') {
      return true;
    }
    // Employee Activity is not a plan feature either: owner/admin or Page Management decides.
    if (String(item?.id || '').toLowerCase() === 'user-activity' ||
      String(item?.path || '').toLowerCase().replace(/\/+$/, '') === '/ciisuser/user-activity') {
      return true;
    }
    if (String(item.path || '').toLowerCase().startsWith('/ciisuser/crm/')) {
      return hasCrmAccess || [...getMenuAccessKeys(item)].some(key => allowedSet.has(normalizeKey(key)));
    }
    return [...getMenuAccessKeys(item)].some(key => allowedSet.has(normalizeKey(key)));
  });
};

const addCompanyAccessFallbackItems = (items, companyData, isPageAccessAdmin = false) => {
  const allowedPages = Array.isArray(companyData?.allowedPages) ? companyData.allowedPages : [];

  const normalizeKey = value => String(value || '').trim().replace(/^\/+/, '').toLowerCase();
  const allowedSet = new Set(allowedPages.map(item => normalizeKey(item)).filter(Boolean));
  // Duplicate detection must use the item's own identity only. Access aliases
  // are eligibility keys, not proof that the child menu item already exists.
  const existingKeys = new Set(items.flatMap(item => [
    item?.id,
    item?.path
  ].map(key => normalizeKey(key))).filter(Boolean));

  const fallbackItems = companyAccessFallbackItems.filter(item => {
    const identityKeys = [item?.id, item?.path].map(normalizeKey).filter(Boolean);
    const eligible = item.category === 'crm'
      || allowedPages.length === 0
      || isPageAccessAdmin
      || [...getMenuAccessKeys(item)].some(key => allowedSet.has(normalizeKey(key)));
    if (!eligible || identityKeys.some(key => existingKeys.has(key))) return false;
    identityKeys.forEach(key => existingKeys.add(key));
    return true;
  });

  return fallbackItems.length ? [...items, ...fallbackItems] : items;
};


const categoryLabels = {
  'main': 'Main',
  'work': 'Work',
  'clients': 'Clients',
  'communication': 'Communication',
  'payroll': 'Payroll',
  'admin': 'Administration',
  'settings': 'Administration',
  'administration': 'Administration',
  'tasks': 'Work',
  'projects': 'Work',
  'meetings': 'Communication',
  'crm': 'Admin CRM',
  'admin-telecaller': 'Admin Telecaller'
};

const SEARCH_SYNONYMS = {
  'leave': ['leaves', 'attendance', 'holiday', 'absent', 'vacation', 'timeoff', 'balance'],
  'leaves': ['leave', 'attendance', 'holiday', 'absent', 'vacation', 'timeoff', 'balance'],
  'salary': ['payroll', 'payslip', 'payout', 'compensation', 'wages', 'earnings'],
  'payroll': ['salary', 'payslip', 'payout', 'compensation', 'wages'],
  'task': ['tasks', 'todo', 'work', 'project', 'assignment', 'checklist'],
  'tasks': ['task', 'todo', 'work', 'project', 'assignment', 'checklist'],
  'lead': ['leads', 'crm', 'customer', 'prospect', 'telecaller', 'call', 'client'],
  'leads': ['lead', 'crm', 'customer', 'prospect', 'telecaller', 'call', 'client'],
  'call': ['calls', 'telecaller', 'calling', 'history', 'phone', 'lead'],
  'calls': ['call', 'telecaller', 'calling', 'history', 'phone', 'lead'],
  'meet': ['meeting', 'meetings', 'video', 'call', 'calendar', 'schedule'],
  'meeting': ['meet', 'meetings', 'video', 'call', 'calendar', 'schedule'],
  'ticket': ['tickets', 'support', 'help', 'service', 'issue', 'query'],
  'tickets': ['ticket', 'support', 'help', 'service', 'issue', 'query'],
  'emp': ['employee', 'staff', 'member', 'profile', 'directory', 'users'],
  'employee': ['emp', 'staff', 'member', 'profile', 'directory', 'users'],
  'doc': ['docs', 'document', 'documents', 'file', 'files', 'letter'],
  'docs': ['doc', 'document', 'documents', 'file', 'files', 'letter'],
  'client': ['clients', 'customer', 'portal', 'company'],
  'clients': ['client', 'customer', 'portal', 'company'],
  'setting': ['settings', 'admin', 'profile', 'password', 'configuration'],
  'settings': ['setting', 'admin', 'profile', 'password', 'configuration'],
  'admin': ['administrator', 'settings', 'management'],
};

const doesItemMatchTokens = (item, tokens, categoryLabel = '') => {
  if (!tokens || tokens.length === 0) return true;
  const name = String(item.name || item.text || item.title || '').toLowerCase();
  const path = String(item.path || '').toLowerCase();
  const cat = String(categoryLabel || item.category || '').toLowerCase();

  return tokens.every(token => {
    if (name.includes(token) || path.includes(token) || cat.includes(token)) {
      return true;
    }
    const synonyms = SEARCH_SYNONYMS[token];
    if (synonyms && synonyms.some(syn => name.includes(syn) || path.includes(syn) || cat.includes(syn))) {
      return true;
    }
    return false;
  });
};

const highlightSearchMatch = (text, query) => {
  if (!query || !query.trim() || !text) return text;
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!tokens.length) return text;

  const escapedTokens = tokens
    .map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .filter(Boolean);
  if (!escapedTokens.length) return text;

  const regex = new RegExp(`(${escapedTokens.join('|')})`, 'gi');
  const parts = String(text).split(regex);
  if (parts.length <= 1) return text;

  return parts.map((part, i) =>
    regex.test(part) ? (
      <Box
        component="mark"
        key={i}
        sx={{
          backgroundColor: 'rgba(37, 99, 235, 0.16)',
          color: '#1d4ed8',
          fontWeight: 700,
          px: '3px',
          py: '1px',
          borderRadius: '4px',
          fontStyle: 'normal',
          display: 'inline'
        }}
      >
        {part}
      </Box>
    ) : (
      part
    )
  );
};

const readStoredClient = () => {
  try {
    return JSON.parse(accountStorage.getItem("client") || "null");
  } catch {
    return null;
  }
};

const Sidebar = ({
  isMobile = false,
  closeSidebar,
  isOpen: propIsOpen,
  drawerWidthOpen: propDrawerWidthOpen,
  drawerWidthClosed: propDrawerWidthClosed,
}) => {
  const location = useLocation();
  const navigate = useNavigate();
  const theme = useTheme();
  const [isHovered, setIsHovered] = useState(false);
  const [userData, setUserData] = useState(() => {
    try {
      return JSON.parse(accountStorage.getItem('user') || 'null');
    } catch {
      return null;
    }
  });
  const [companyData, setCompanyData] = useState(() => {
    try {
      return JSON.parse(accountStorage.getItem('companyDetails') || 'null');
    } catch {
      return null;
    }
  });
  const [resolvedJobRoleName, setResolvedJobRoleName] = useState("");
  const [sidebarConfig, setSidebarConfig] = useState(() => readCachedSidebarConfig(userData));
  const [pagePermissions, setPagePermissions] = useState(() => (
    permissionPagesFromCatalog(getCachedPagePermissionCatalog())
  ));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [clientCompanies, setClientCompanies] = useState(() => {
    try {
      const cached = accountStorage.getItem('client_available_clients');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // ignore
    }
    const stored = readStoredClient();
    return stored ? [stored] : [];
  });
  const [selectedClientCompanyId, setSelectedClientCompanyId] = useState(() => {
    try {
      const stored = readStoredClient();
      return accountStorage.getItem(CLIENT_PORTAL_SELECTED_CLIENT_KEY) || stored?._id || stored?.id || "";
    } catch {
      return "";
    }
  });
  const [clientCompanyDropdownOpen, setClientCompanyDropdownOpen] = useState(true);
  const [telecallerWorkspaceOpen, setTelecallerWorkspaceOpen] = useState(true);
  useEffect(() => {
    if (/\/telecaller\/(call-dashboard|assigned-calls|todays-calls|pending-calls|scheduled-calls|completed-calls|call-history|call-workspace|lead-detail)(\/|$)/i.test(location.pathname)) {
      setTelecallerWorkspaceOpen(true);
    }
  }, [location.pathname]);
  const [payrollDropdownOpen, setPayrollDropdownOpen] = useState(() => isPayrollPath(location.pathname));
  const [adminCrmDropdownOpen, setAdminCrmDropdownOpen] = useState(() => isCrmPath(location.pathname));
  const [adminTelecallerDropdownOpen, setAdminTelecallerDropdownOpen] = useState(() => isTelecallerPath(location.pathname));
  const [openSections, setOpenSections] = useState(() => new Set());
  const [openAdminCrmGroups, setOpenAdminCrmGroups] = useState(() => new Set(
    location.pathname.includes('/crm/admin/add-lead') ? ['lead-management'] : ['call-management']
  ));
  const [searchQuery, setSearchQuery] = useState('');
  const [activeSearchIndex, setActiveSearchIndex] = useState(0);
  const searchInputRef = useRef(null);
  const activeItemRef = useRef(null);
  const [menuBadgeCounts, setMenuBadgeCounts] = useState({});
  const [seenBadgeCounts, setSeenBadgeCounts] = useState({});
  const [profileCompletionOverride, setProfileCompletionOverride] = useState(() => {
    const savedValue = Number(userData?.profileCompletion);
    return Number.isFinite(savedValue) ? savedValue : null;
  });
  const sidebarRef = useRef(null);
  const hoverTimer = useRef(null);
  const leaveTimer = useRef(null);
  const isAlertsPage = location.pathname === '/ciisUser/alert' || location.pathname.endsWith('/alert');
  const userId = String(userData?._id || userData?.id || '').trim();
  const sidebarCompanyId = String(
    getRecordId(userData?.company || userData?.companyId || companyData?._id || companyData?.id) || ''
  ).trim();
  const sidebarDepartmentId = String(getRecordId(userData?.department || userData?.departmentId) || '').trim();
  const sidebarBranchId = String(getRecordId(userData?.branch || userData?.branchId || userData?.branchDetails) || '').trim();
  const sidebarRoleKey = String(
    getRecordId(userData?.jobRole || userData?.role || userData?.roleId) ||
    resolvedJobRoleName ||
    userData?.jobRoleName ||
    userData?.roleName ||
    getRecordDisplayName(userData?.jobRole) ||
    getRecordDisplayName(userData?.role) ||
    getRecordDisplayName(userData?.roleId) ||
    ''
  ).trim();


  const drawerWidthOpen = propDrawerWidthOpen || 236;
  const drawerWidthClosed = propDrawerWidthClosed || 70;
  const isSidebarOpen = isMobile || (propIsOpen !== undefined ? propIsOpen : isHovered);
  const isSearching = Boolean(isSidebarOpen && searchQuery.trim());

  useEffect(() => {
    setActiveSearchIndex(0);
  }, [searchQuery]);

  useEffect(() => {
    const handleGlobalKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (!isSidebarOpen) {
          if (typeof propIsOpen === 'undefined') {
            setIsHovered(true);
          }
        }
        setTimeout(() => {
          searchInputRef.current?.focus();
        }, 60);
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [isSidebarOpen, propIsOpen]);

  useEffect(() => {
    if (isSearching && activeItemRef.current) {
      activeItemRef.current.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [activeSearchIndex, isSearching]);


  const isClientUser = useMemo(() => {
    const rawRole = userData?.companyRole || userData?.role || userData?.jobRoleName || userData?.jobRole || userData?.designation || '';
    const roleName = typeof rawRole === 'object' ? (rawRole.roleName || rawRole.name || rawRole.title || '') : String(rawRole);
    return (
      roleName.trim().toLowerCase() === 'client' ||
      String(userData?.companyRole || '').trim().toLowerCase() === 'client' ||
      location.pathname.startsWith('/client') ||
      // Only the client-portal pages under /ciisUser. A plain includes('/client-') also matched the
      // admin pages /ciisUser/client-plans and /ciisUser/client-meeting and swapped the admin
      // sidebar for the client portal menu (Clients audit bug 02).
      /^\/ciisuser\/client-(dashboard|my-services|payments|documents|support-tickets|marketplace|tasks-updates)(\/|$)/i.test(location.pathname)
    );
  }, [userData, location.pathname]);

  useEffect(() => {
    const handlePortalCompanyChange = (e) => {
      const nextId = e.detail?.clientId;
      if (nextId) {
        setSelectedClientCompanyId(String(nextId));
      }
      try {
        const cached = accountStorage.getItem('client_available_clients');
        if (cached) {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed) && parsed.length > 0) {
            setClientCompanies(parsed);
          }
        }
      } catch {
        // ignore
      }
    };
    window.addEventListener(CLIENT_PORTAL_SELECTION_EVENT, handlePortalCompanyChange);
    return () => window.removeEventListener(CLIENT_PORTAL_SELECTION_EVENT, handlePortalCompanyChange);
  }, []);

  useEffect(() => {
    if (!isClientUser || !userData) {
      setClientCompanies([]);
      setSelectedClientCompanyId("");
      return;
    }

    let cancelled = false;

    const loadClientCompanies = async () => {
      const storedClient = readStoredClient();
      try {
        const companyContext = getClientPortalCompanyContext(userData, storedClient);

        let portalCompanies = [];
        try {
          const portalRes = await axiosInstance.get("/clientsservice/portal-companies");
          if (portalRes.data?.success && Array.isArray(portalRes.data.data)) {
            portalCompanies = portalRes.data.data;
          }
        } catch {
          portalCompanies = [];
        }

        let allClients = portalCompanies;
        if (allClients.length === 0 && companyContext.companyCode) {
          try {
            const response = await axiosInstance.get("/clientsservice", {
              params: { ...getCompanyScopedClientParams(companyContext), limit: 1000 }
            });
            allClients = response.data?.data || response.data?.clients || [];
          } catch {
            allClients = [];
          }
        }

        const parsedDetails = typeof userData?.additionalDetails === 'object' && userData?.additionalDetails
          ? userData.additionalDetails
          : (() => { try { return JSON.parse(userData?.additionalDetails || '{}'); } catch { return {}; } })();
        const userAssignedClientId = String(parsedDetails?.clientId || userData?.clientId || '').trim().toLowerCase();
        const userEmail = String(userData?.email || '').trim().toLowerCase();

        let cachedCompanies = [];
        try {
          const cached = accountStorage.getItem('client_available_clients');
          if (cached) {
            const parsed = JSON.parse(cached);
            if (Array.isArray(parsed) && parsed.length > 0) cachedCompanies = parsed;
          }
        } catch {
          cachedCompanies = [];
        }

        const companyMap = new Map();
        cachedCompanies.forEach(c => {
          const cid = String(c?._id || c?.id || '');
          if (cid) companyMap.set(cid, c);
        });
        portalCompanies.forEach(c => {
          const cid = String(c?._id || c?.id || '');
          if (cid) companyMap.set(cid, c);
        });
        if (companyMap.size === 0 && Array.isArray(allClients) && allClients.length > 0) {
          const matchingClients = allClients.filter(item => isClientForLoggedInUser(item, userData));
          (matchingClients.length ? matchingClients : allClients).forEach(c => {
            const cid = String(c?._id || c?.id || '');
            if (cid) companyMap.set(cid, c);
          });
        }
        if (companyMap.size === 0 && storedClient) {
          const cid = String(storedClient?._id || storedClient?.id || '');
          if (cid) companyMap.set(cid, storedClient);
        }
        const companies = Array.from(companyMap.values());

        if (companies.length > 0) {
          try {
            accountStorage.setItem('client_available_clients', JSON.stringify(companies));
          } catch {
            // ignore
          }
        }

        const storedUser = userData;
        const userId = storedUser?._id || storedUser?.id || storedUser?.email || 'anonymous';
        const userKey = `${CLIENT_PORTAL_SELECTED_CLIENT_KEY}:${String(userId)}`;

        const selectedId =
          accountStorage.getItem(userKey) ||
          accountStorage.getItem(CLIENT_PORTAL_SELECTED_CLIENT_KEY) ||
          storedClient?._id ||
          storedClient?.id ||
          companies[0]?._id ||
          companies[0]?.id ||
          "";

        if (!cancelled) {
          setClientCompanies(companies);
          setSelectedClientCompanyId(String(selectedId));
        }
      } catch (clientCompanyError) {
        console.warn("Could not load client companies for sidebar:", clientCompanyError.message);
        if (!cancelled && storedClient) {
          setClientCompanies([storedClient]);
          setSelectedClientCompanyId(String(storedClient._id || storedClient.id || ""));
        }
      }
    };

    loadClientCompanies();
    return () => {
      cancelled = true;
    };
  }, [isClientUser, userData]);


  const isSuperAdminWithManagement = useMemo(() => {
    const normalize = value => String(value || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
    const departmentName = normalize(
      getRecordDisplayName(userData?.department) ||
      userData?.departmentName ||
      userData?.department
    );
    const jobRoleName = normalize(
      getRecordDisplayName(userData?.jobRole) ||
      userData?.jobRoleName ||
      userData?.roleName ||
      userData?.jobRole
    );
    const companyRoleName = normalize(userData?.companyRole);

    return departmentName === "management" &&
      jobRoleName === "super_admin" &&
      companyRoleName === "owner";
  }, [userData]);


  useEffect(() => {
    const fetchLocalData = async () => {
      try {
        const user = accountStorage.getItem("user");
        const companyDetails = accountStorage.getItem("companyDetails");
        let parsedUser = null;
        let parsedCompany = null;

        const getCompanyId = (company, profile) =>
          company?._id ||
          company?.id ||
          profile?.companyDetails?._id ||
          profile?.companyDetails?.id ||
          profile?.companyId ||
          (typeof profile?.company === "object" ? profile.company?._id || profile.company?.id : profile?.company);

        // The company refresh used to wait for the profile refresh; start it alongside when the
        // stored data already names the company.
        const storedUser = user ? JSON.parse(user) : null;
        const storedCompany = companyDetails ? JSON.parse(companyDetails) : null;
        const earlyCompanyId = getCompanyId(storedCompany, storedUser);
        const fetchCompany = id => axiosInstance.get(`/company/${id}`, { noCache: true })
          .then(response => ({ response }), companyError => ({ companyError }));
        const earlyCompanyRequest = earlyCompanyId ? fetchCompany(earlyCompanyId) : null;

        if (user) {
          parsedUser = storedUser;
          setUserData(parsedUser);

          const parsedUserId = parsedUser?._id || parsedUser?.id;
          if (parsedUserId && parsedUser?.companyRole !== 'client') {
            try {
              const profileResponse = await axiosInstance.get(`/users/profile/${parsedUserId}`);
              const latestProfile = profileResponse.data?.user || profileResponse.data?.data || profileResponse.data;
              if (latestProfile && typeof latestProfile === 'object') {
                const mergedProfile = { ...parsedUser, ...latestProfile };
                const latestCompletion = getProfileCompletion(mergedProfile);
                parsedUser = {
                  ...sanitizeUserForStorage(mergedProfile),
                  profileCompletion: latestCompletion
                };
                setProfileCompletionOverride(latestCompletion);
                setUserData(parsedUser);
                accountStorage.setItem('user', JSON.stringify(parsedUser));
              }
            } catch (profileError) {
              console.warn('Could not refresh profile completion data:', profileError.message);
            }
          }
        }

        if (companyDetails) {
          parsedCompany = storedCompany;
        }

        const companyId = getCompanyId(parsedCompany, parsedUser);

        if (companyId) {
          try {
            const { response, companyError } = await (
              earlyCompanyRequest && String(companyId) === String(earlyCompanyId)
                ? earlyCompanyRequest
                : fetchCompany(companyId)
            );
            if (companyError) throw companyError;
            const latestCompany = response.data?.company || response.data?.data || response.data;

            if (latestCompany?._id || latestCompany?.id) {
              parsedCompany = {
                ...parsedCompany,
                ...latestCompany,
                allowedPages: Array.isArray(latestCompany.allowedPages)
                  ? latestCompany.allowedPages
                  : parsedCompany?.allowedPages || []
              };
              accountStorage.setItem("companyDetails", JSON.stringify(parsedCompany));
            }
          } catch (companyError) {
            console.warn("Could not refresh company access, using stored company details:", companyError.message);
          }
        }

        if (parsedCompany) {
          setCompanyData(parsedCompany);
        }
      } catch (error) {
        console.error("Error parsing local storage data:", error);
        setError("Failed to load user data");
      } finally {
        setLoading(false);
      }
    };

    fetchLocalData();
  }, []);

  const fetchMenuBadgeCounts = useCallback(async ({ fresh = false } = {}) => {
    if (!userId) return;

    // One request for every badge count (/api/badges). Older backends without it fall back to the
    // individual requests below.
    try {
      const badgeRes = await axiosInstance.get('/badges', {
        params: fresh ? { fresh: 1 } : {},
        cache: false,
        _skipErrorNotify: true
      });
      const counts = badgeRes?.data?.counts;
      if (counts && typeof counts === 'object') {
        setMenuBadgeCounts(current => {
          const mergedCounts = { ...current, ...counts };
          writeBadgeCache(userId, mergedCounts);
          return mergedCounts;
        });
        return;
      }
    } catch {
      // fall back below
    }

    const requests = await Promise.allSettled([
      axiosInstance.get('/tasks/self/stats', { _skipErrorNotify: true }),
      axiosInstance.get('/tasks/assigned/to-me/stats', { _skipErrorNotify: true }),
      axiosInstance.get('/asset-requests/my-requests', { _skipErrorNotify: true }),
      axiosInstance.get(`/meetings/user/${userId}`, {
        params: { page: 1, limit: 100 },
        _skipErrorNotify: true
      }),
      // The server applies alert visibility and read state; the full alert list was only used to count.
      axiosInstance.get('/alerts/unread/count', { params: { mine: 1 }, cache: false, _skipErrorNotify: true }),
      axiosInstance.get('/leaves/status', { _skipErrorNotify: true }),
      axiosInstance.get('/users/register-requests/count', { _skipErrorNotify: true })
    ]);

    const [
      selfTasksResult,
      assignedTasksResult,
      assetsResult,
      meetingsResult,
      alertsResult,
      leavesResult,
      registerRequestsResult
    ] = requests;
    const nextCounts = {};

    if (selfTasksResult.status === 'fulfilled' || assignedTasksResult.status === 'fulfilled') {
      const selfPendingCount = selfTasksResult.status === 'fulfilled'
        ? getPendingTaskCountFromStats(selfTasksResult.value)
        : null;
      const assignedPendingCount = assignedTasksResult.status === 'fulfilled'
        ? getPendingTaskCountFromStats(assignedTasksResult.value)
        : null;

      if (selfPendingCount !== null || assignedPendingCount !== null) {
        nextCounts.tasks = Math.max(0, selfPendingCount || 0) + Math.max(0, assignedPendingCount || 0);
      } else {
        const selfTasks = selfTasksResult.status === 'fulfilled'
          ? flattenGroupedRecords(selfTasksResult.value?.data?.groupedTasks || selfTasksResult.value?.data?.data?.groupedTasks)
          : [];
        const assignedTasks = assignedTasksResult.status === 'fulfilled'
          ? flattenGroupedRecords(assignedTasksResult.value?.data?.groupedTasks || assignedTasksResult.value?.data?.data?.groupedTasks)
          : [];
        const uniquePendingTasks = new Map();

        [...selfTasks, ...assignedTasks].filter(isPendingRecord).forEach((task, index) => {
          uniquePendingTasks.set(String(task?._id || task?.id || `task-${index}`), task);
        });
        nextCounts.tasks = uniquePendingTasks.size;
      }
    }

    if (assetsResult.status === 'fulfilled') {
      const requestsData = getResponseRecords(assetsResult.value, ['requests']);
      nextCounts.assets = requestsData.filter(request => (
        String(request?.status || '').toLowerCase() === 'pending'
      )).length;
    }

    if (leavesResult.status === 'fulfilled') {
      const leaves = getResponseRecords(leavesResult.value, ['leaves']);
      nextCounts.leaves = leaves.filter(leave => (
        String(leave?.status || '').toLowerCase() === 'pending'
      )).length;
    }

    if (meetingsResult.status === 'fulfilled') {
      const meetings = getResponseRecords(meetingsResult.value, ['meetings']);
      const now = Date.now();
      nextCounts.meetings = meetings.filter(meeting => {
        const status = String(meeting?.status || '').toLowerCase();
        if (['completed', 'closed', 'cancelled', 'canceled'].includes(status)) return false;
        const dateValue = meeting?.meetingDate || meeting?.date || meeting?.startDate || meeting?.scheduledAt;
        const timestamp = dateValue ? new Date(dateValue).getTime() : NaN;
        return Number.isNaN(timestamp) || timestamp >= now;
      }).length;
    }

    if (alertsResult.status === 'fulfilled' && typeof alertsResult.value?.data?.count === 'number') {
      nextCounts.alerts = alertsResult.value.data.count;
    }

    if (registerRequestsResult?.status === 'fulfilled') {
      const count = Number(registerRequestsResult.value?.data?.count);
      if (Number.isFinite(count)) {
        nextCounts.registerRequests = Math.max(0, count);
      }
    }

    setMenuBadgeCounts(current => {
      const mergedCounts = { ...current, ...nextCounts };
      writeBadgeCache(userId, mergedCounts);
      return mergedCounts;
    });
  }, [userId]);

  const badgeSeenStorageKey = useMemo(() => {
    return userId ? `ciis-sidebar-badges-seen:${userId}` : '';
  }, [userId]);

  useEffect(() => {
    if (!badgeSeenStorageKey) {
      setSeenBadgeCounts({});
      return;
    }

    try {
      setSeenBadgeCounts(JSON.parse(accountStorage.getItem(badgeSeenStorageKey) || '{}'));
    } catch {
      setSeenBadgeCounts({});
    }
  }, [badgeSeenStorageKey]);

  useEffect(() => {
    if (!badgeSeenStorageKey) return;

    setSeenBadgeCounts(current => {
      let changed = false;
      const next = { ...current };

      Object.entries(menuBadgeCounts).forEach(([key, rawCount]) => {
        const count = Math.max(0, Number(rawCount) || 0);
        const seenCount = Math.max(0, Number(next[key]) || 0);
        if (seenCount > count) {
          next[key] = count;
          changed = true;
        }
      });

      if (changed) accountStorage.setItem(badgeSeenStorageKey, JSON.stringify(next));
      return changed ? next : current;
    });
  }, [badgeSeenStorageKey, menuBadgeCounts]);

  useEffect(() => {
    if (!userData || isAlertsPage) return undefined;

    const cachedCounts = readBadgeCache(userId);
    if (cachedCounts) {
      setMenuBadgeCounts(current => ({ ...current, ...cachedCounts }));
    } else {
      fetchMenuBadgeCounts();
    }

    // Fired after the user acts (read, approve, ...): skip the 30s server cache.
    const refreshBadges = () => fetchMenuBadgeCounts({ fresh: true });
    window.addEventListener('ciis-sidebar-badges-refresh', refreshBadges);
    const badgeInterval = setInterval(refreshBadges, BADGE_REFRESH_INTERVAL);

    return () => {
      clearInterval(badgeInterval);
      window.removeEventListener('ciis-sidebar-badges-refresh', refreshBadges);
    };
  }, [userId, fetchMenuBadgeCounts, isAlertsPage]);


  const fetchSidebarConfig = useCallback(async ({ force = false } = {}) => {
    if (!userId || !sidebarCompanyId) return;

    const configParams = {
      companyId: sidebarCompanyId,
      ...(sidebarBranchId ? { branchId: sidebarBranchId } : {}),
      ...(sidebarDepartmentId ? { departmentId: sidebarDepartmentId } : {}),
      role: sidebarRoleKey
    };
    // Login fetched this a moment ago; use that copy instead of asking again.
    const freshConfig = !force && readFreshSidebarConfig(userId, configParams);
    if (freshConfig) {
      setSidebarConfig(freshConfig);
      setLoading(false);
      return;
    }

    try {
      setError(null);

      const token = accountStorage.getItem("token");

      const response = await axiosInstance.get(`/sidebar/config`, {
        params: {
          companyId: sidebarCompanyId,
          ...(sidebarBranchId ? { branchId: sidebarBranchId } : {}),
          departmentId: sidebarDepartmentId,
          role: sidebarRoleKey
        },
        // Sidebar permissions/configuration are admin-managed data. Serving
        // a persisted GET cache here can hide newly added menu items until its
        // long cache TTL expires.
        noCache: true,
        cache: false,
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json'
        }
      });

      if (response.data && response.data.success) {
        if (response.data.data) {
          setSidebarConfig(saveSidebarConfig(response.data.data, userId, configParams));
        } else {
          const fallbackConfig = {
            useFixedDefault: true,
            message: 'No custom config found, using fixed default items',
            _cacheContext: { userId, companyId: sidebarCompanyId }
          };
          setSidebarConfig(fallbackConfig);
          accountStorage.setItem('sidebarConfig', JSON.stringify(fallbackConfig));
        }
      } else {
        throw new Error(response.data?.message || 'Failed to fetch sidebar config');
      }
    } catch (error) {
      console.error('Error fetching sidebar config:', error);
      setError(`Failed to load sidebar configuration: ${error.message}`);
      setSidebarConfig(current => current || ({
        useFixedDefault: true,
        message: 'Using fixed default items due to error'
      }));
    } finally {
      setLoading(false);
    }
  }, [userId, sidebarCompanyId, sidebarDepartmentId, sidebarBranchId, sidebarRoleKey]);

  useEffect(() => {
    if (userId && sidebarCompanyId) {
      fetchSidebarConfig();
    }
  }, [userId, sidebarCompanyId, fetchSidebarConfig]);

  useEffect(() => {
    if (!userId || !sidebarCompanyId || isClientUser) {
      setPagePermissions(null);
      return undefined;
    }

    let cancelled = false;
    let permissionRequest = 0;
    setPagePermissions(permissionPagesFromCatalog(getCachedPagePermissionCatalog()));
    const refreshPermissions = (options = {}) => {
      const request = ++permissionRequest;
      const isCurrent = () => !cancelled && request === permissionRequest;
      return loadPagePermissionCatalog(options)
        .then(async catalog => {
          if (!isCurrent()) return;
          if (Array.isArray(catalog.managedPages)) {
            setPagePermissions(getCatalogAccessPages(catalog));
            return;
          }
          const pages = Array.isArray(catalog?.pages) ? catalog.pages : [];
          // Older servers can omit CRM entries from their page catalog even
          // though by-path permissions already exist for those pages.
          const pagesByPath = new Map(pages.map(page => [String(page.path || '').toLowerCase().replace(/\/+$/, ''), page]));
          [...CRM_PAGES.map(page => ({ ...page, path: `/ciisUser/${page.path}` })), ...TELECALLER_PAGES].forEach(page => {
            const key = page.path.toLowerCase();
            if (!pagesByPath.has(key)) pagesByPath.set(key, { ...page, pageKey: page.id });
          });
          const completePages = [...pagesByPath.values()];
          const strictPages = completePages.filter(page => requiresPageAccess(page?.path));
          const detailedPages = [...(catalog.accessPages || [])];
          // Older servers do not support the batch. Bound their request concurrency.
          if (!Array.isArray(catalog.accessPages)) {
            for (let offset = 0; offset < strictPages.length && isCurrent(); offset += 4) {
              detailedPages.push(...await Promise.all(strictPages.slice(offset, offset + 4).map(async page => {
                try { return await loadPagePermission(page.path); }
                catch { return page; }
              })));
            }
          }
          const detailsByPath = new Map(detailedPages.map(page => [
            String(page?.path || '').toLowerCase().replace(/\/+$/, ''),
            page
          ]));
          const permissionPages = completePages.map(page => (
            detailsByPath.get(String(page?.path || '').toLowerCase().replace(/\/+$/, '')) || page
          ));

          if (isCurrent()) setPagePermissions(permissionPages);
        })
        // Keep the last verified permissions visible during a temporary API
        // failure. Route-level access checks still protect page navigation.
        .catch(() => undefined);
    };

    refreshPermissions();
    const refreshOnFocus = () => {
      if (!shouldRefreshPermissionsOnFocus('sidebar')) return;
      refreshPermissions({ force: true });
    };
    const refreshAfterChange = () => refreshPermissions();
    window.addEventListener('ciis:page-permissions-refresh', refreshAfterChange);
    window.addEventListener('focus', refreshOnFocus);
    return () => {
      window.removeEventListener('ciis:page-permissions-refresh', refreshAfterChange);
      window.removeEventListener('focus', refreshOnFocus);
      cancelled = true;
    };
  }, [userId, sidebarCompanyId, isClientUser]);

  useEffect(() => {
    const resolveJobRoleName = async () => {
      if (!userId) {
        setResolvedJobRoleName("");
        return;
      }

      const directRoleName =
        userData?.jobRoleName ||
        userData?.roleName ||
        userData?.designation ||
        getRecordDisplayName(userData?.jobRole) ||
        getRecordDisplayName(userData?.role) ||
        getRecordDisplayName(userData?.roleId);

      if (directRoleName) {
        setResolvedJobRoleName(directRoleName);
        return;
      }

      const roleId = getRecordId(userData?.jobRole || userData?.role || userData?.roleId);
      if (!isMongoId(roleId)) {
        setResolvedJobRoleName("");
        return;
      }

      try {
        const companyId = sidebarCompanyId;
        const companyCode = userData?.companyCode || companyData?.companyCode || companyData?.code;
        const response = await axiosInstance.get('/job-roles', {
          params: {
            ...(companyId ? { company: companyId } : {}),
            ...(companyCode ? { companyCode } : {})
          }
        });
        const roles = response.data?.jobRoles || response.data?.data || response.data || [];
        const roleName = getJobRoleNameFromList(roles, roleId);

        setResolvedJobRoleName(roleName || "");
      } catch (error) {
        console.warn("Could not resolve sidebar job role name:", error.message);
        setResolvedJobRoleName("");
      }
    };

    resolveJobRoleName();
  }, [userId, sidebarCompanyId, userData?.jobRoleName, userData?.roleName, userData?.designation, userData?.jobRole, userData?.role, userData?.roleId, companyData?.companyCode, companyData?.code]);

  useEffect(() => {
    return () => {
      if (hoverTimer.current) clearTimeout(hoverTimer.current);
      if (leaveTimer.current) clearTimeout(leaveTimer.current);
    };
  }, []);

  const handleMouseEnter = useCallback(() => {
    if (isMobile) return;

    if (leaveTimer.current) {
      clearTimeout(leaveTimer.current);
      leaveTimer.current = null;
    }

    hoverTimer.current = setTimeout(() => {
      setIsHovered(true);
    }, 50);
  }, [isMobile]);

  const handleMouseLeave = useCallback(() => {
    if (isMobile) return;

    if (searchInputRef.current && document.activeElement === searchInputRef.current) {
      return;
    }

    if (hoverTimer.current) {
      clearTimeout(hoverTimer.current);
      hoverTimer.current = null;
    }

    leaveTimer.current = setTimeout(() => {
      setIsHovered(false);
    }, 120);
  }, [isMobile]);

  const markSidebarBadgeSeen = useCallback((badgeKey) => {
    if (!badgeKey || !badgeSeenStorageKey) return;
    const currentCount = Math.max(0, Number(menuBadgeCounts[badgeKey]) || 0);

    setSeenBadgeCounts(current => {
      const next = { ...current, [badgeKey]: currentCount };
      accountStorage.setItem(badgeSeenStorageKey, JSON.stringify(next));
      return next;
    });
  }, [badgeSeenStorageKey, menuBadgeCounts]);

  const handleLogout = useCallback(() => {
    handleAppLogout({ navigate, redirectPath: "/" });
  }, [navigate]);

  const handleNavigate = useCallback((path, badgeKey) => {
    if (path === 'logout') {
      handleLogout();
      return;
    }

    if (badgeKey !== 'registerRequests') {
      markSidebarBadgeSeen(badgeKey);
    }
    setSearchQuery('');
    setActiveSearchIndex(0);
    const currentPath = location.pathname.replace(/\/+$/, '');
    const nextPath = String(path || '').replace(/\/+$/, '');
    if (nextPath && currentPath !== nextPath) {
      navigate(path);
    }
    if (isMobile) {
      closeSidebar?.();
    } else {
      setIsHovered(false);
    }
  }, [closeSidebar, handleLogout, isMobile, location.pathname, navigate, markSidebarBadgeSeen]);

  const handleClientCompanySwitch = useCallback((clientCompany) => {
    const nextId = clientCompany?._id || clientCompany?.id;
    if (!nextId) return;

    const storedUser = (() => {
      try { return JSON.parse(accountStorage.getItem("user") || "null"); } catch { return null; }
    })();
    const userId = storedUser?._id || storedUser?.id || storedUser?.email || 'anonymous';
    accountStorage.setItem(`${CLIENT_PORTAL_SELECTED_CLIENT_KEY}:${String(userId)}`, String(nextId));
    accountStorage.setItem(CLIENT_PORTAL_SELECTED_CLIENT_KEY, String(nextId));
    accountStorage.setItem("client", JSON.stringify(clientCompany));
    accountStorage.setItem("clientCompanyCode", String(clientCompany.companyCode || ""));
    accountStorage.setItem("clientCompanyIdentifier", String(clientCompany.companyIdentifier || clientCompany.companyId || clientCompany._id || ""));
    accountStorage.removeItem("sidebarConfig");
    setSelectedClientCompanyId(String(nextId));
    setClientCompanyDropdownOpen(false);

    window.dispatchEvent(new CustomEvent(CLIENT_PORTAL_SELECTION_EVENT, {
      detail: { clientId: nextId }
    }));

    if (isMobile) {
      closeSidebar?.();
    }
  }, [isMobile, closeSidebar]);

  const handleRetry = () => {
    setError(null);
    if (userData && companyData) {
      fetchSidebarConfig({ force: true });
    }
  };

  const menuItems = useMemo(() => {
    if (loading) return [];

    const removeHiddenSidebarItems = items => items.filter(item => {
      const id = String(item?.id || "").trim().toLowerCase();
      const name = String(item?.name || "").trim().replace(/\s+/g, " ").toLowerCase();
      const path = String(item?.path || "").trim().toLowerCase().split(/[?#]/)[0].replace(/\/+$/, "");
      // Saved configs can use camelCase, spaces, or underscores for retired pages.
      const isReleasePayroll = [id, name, path.split('/').pop()].some(value => (
        value.replace(/[^a-z0-9]/g, '') === 'releasepayroll'
      ));
      const removedCrmIds = new Set([
        'marketing-overview', 'marketing-follow-ups', 'visit-management', 'marketing-activity-history', 'marketing-converted-leads',
        'admin-crm-team-overview', 'admin-crm-users', 'admin-crm-add-user', 'admin-crm-user-types'
      ]);
      const removedCrmNames = new Set([
        'marketing admin', 'marketing overview', 'marketing follow-ups', 'visit management', 'marketing activity history',
        'team & access', 'team overview', 'team users', 'add team user', 'user types'
      ]);
      const removedCrmPath = path.startsWith('/ciisuser/crm/marketing/')
        || ['/ciisuser/crm/admin/team', '/ciisuser/crm/admin/users', '/ciisuser/crm/admin/add-user', '/ciisuser/crm/admin/user-type'].includes(path);
      return id !== "contact-support"
        && !isReleasePayroll
        && !removedCrmIds.has(id)
        && !removedCrmNames.has(name)
        && !removedCrmPath
        && id !== "profile"
        && name !== "support center"
        && name !== "contact support"
        && name !== "my profile"
        && !path.includes("contact-support")
        && path !== "/ciisuser/profile";
    });

    const roleValues = [
      userData?.companyRole,
      userData?.jobRole,
      userData?.role,
      userData?.jobRoleName,
      userData?.roleName,
      resolvedJobRoleName
    ];
    const isPageAccessAdmin = roleValues.some(value => PAGE_ACCESS_ROLES.has(
      normalizePermissionRole(getRecordDisplayName(value) || value)
    ));
    const configuredPages = new Map(
      (Array.isArray(pagePermissions) ? pagePermissions : [])
        .filter(page => getPermissionUserIds(page).length > 0)
        .map(page => [String(page.path || '').toLowerCase().replace(/\/+$/, ''), page])
    );
    const allPermissionPages = new Map(
      (Array.isArray(pagePermissions) ? pagePermissions : [])
        .map(page => [getManagedPermissionPath(page.path), page])
    );
    const roleConfiguredPaths = new Set(
      (Array.isArray(sidebarConfig?.menuItems) ? sidebarConfig.menuItems : [])
        .map(item => String(getCanonicalSidebarItem(item)?.path || item?.path || '').toLowerCase().replace(/\/+$/, ''))
        .filter(Boolean)
    );
    const managedPageFor = path => allPermissionPages.get(getManagedPermissionPath(path));
    const selfServiceManagedPaths = new Set([
      '/ciisuser/user-dashboard',
      '/ciisuser/dashboard-1',
      '/ciisuser/dashboard-overview',
      '/ciisuser/attendance',
      '/ciisuser/my-leaves',
      '/ciisuser/my-assets',
      '/ciisuser/profile',
      '/ciisuser/change-password',
      '/ciisuser/chat',
      '/ciisuser/alert',
      '/ciisuser/project',
      '/ciisuser/employee-meeting',
      '/ciisuser/client-meeting',
      '/ciisuser/support-desk',
    ]);
    const filterItemsByPageAccess = items => {
      items = items.filter(item => {
        if (item.category !== 'admin-telecaller') return true;
        const permission = managedPageFor(item.path);
        return Boolean(permission && permission.entitled !== false &&
          (permission.entitled === true || hasTelecallerCompanyAccess(item, companyData)) &&
          hasPageAccess(permission, userId, 'view'));
      });
      if (!pagePermissions) {
        // CRM stays hidden until its current, user-specific permissions have
        // been loaded. This prevents stale report links flashing or persisting.
        return items.filter(item => {
          const itemPath = String(item?.path || '').toLowerCase().replace(/\/+$/, '');
          return !requiresPageAccess(itemPath);
        });
      }
      return items.filter(item => {
        const itemPath = String(item?.path || '').toLowerCase().replace(/\/+$/, '');
        const managedPath = getManagedPermissionPath(itemPath);
        const managedPage = managedPageFor(itemPath);
        if (itemPath === '/ciisuser/register-request' && (managedPage?.canManageRegistrationRequests === true || managedPage?.hasAutoFullAccess === true)) return true;
        if (typeof managedPage?.entitled === 'boolean') {
          if (!managedPage.entitled) return false;
          if (managedPage.requiresExplicitGrant !== false) {
            return hasPageAccess(managedPage, userId, 'view') ||
              (!isCrmPage(itemPath) && item.category !== 'admin-telecaller' && isCompanyPageOwner(userData));
          }
          if (hasPageAccess(managedPage, userId, 'view') || isPageAccessAdmin || isCompanyPageOwner(userData)) {
            return true;
          }
          if (selfServiceManagedPaths.has(managedPath)) {
            return roleConfiguredPaths.has(itemPath) || !hasCustomSidebarConfig;
          }
          if (!hasConfiguredPageAccess(managedPage)) {
            return roleConfiguredPaths.has(itemPath) || !hasCustomSidebarConfig;
          }
          return false;
        }
        // A saved role menu controls placement, not individual CRM access.
        if (isCrmPage(itemPath)) return hasPageAccess(allPermissionPages.get(managedPath), userId, 'view');
        // Client Plans is a sensitive client-management page.  Its presence
        // in a role's saved sidebar only controls placement; it must never
        // grant a user access to the page.
        if (itemPath === '/ciisuser/client-plans') {
          return isPageAccessAdmin || hasPageAccess(allPermissionPages.get(managedPath), userId, 'view');
        }
        if (roleConfiguredPaths.has(itemPath)) return true;
        if (isPageAccessAdmin) return true;
        if (requiresPageAccess(itemPath)) {
          return hasPageAccess(allPermissionPages.get(managedPath), userId, 'view');
        }
        const page = configuredPages.get(itemPath);
        if (!page) return true;
        return getPermissionUserIds(page).includes(userId);
      });
    };

    if (isClientUser) {
      return removeHiddenSidebarItems([...clientMenuItems]);
    }

    if (isSuperAdminWithManagement) {
      return filterItemsByPageAccess(removeHiddenSidebarItems(filterItemsByCompanyAccess(allPagesItems, companyData, pagePermissions)));
    }

    let items = [];
    const hasCustomSidebarConfig = sidebarConfig && sidebarConfig.menuItems && Array.isArray(sidebarConfig.menuItems);

    if (hasCustomSidebarConfig) {
      items = sidebarConfig.menuItems
        .map((item, index) => {
          const canonicalItem = getCanonicalSidebarItem(item);
          const crmPage = allPagesItems.find(page => ['crm', 'admin-telecaller'].includes(page.category) && (
            page.id === item.id ||
            page.path.toLowerCase() === String(item.path || '').toLowerCase().replace(/\/+$/, '')
          ));
          const resolvedId = canonicalItem?.id || crmPage?.id || item.id || item._id || Math.random().toString(36).substr(2, 9);
          const rawName = canonicalItem?.name || crmPage?.name || item.name || 'Unnamed Item';
          const isMyLeavesItem = String(resolvedId).toLowerCase() === 'my-leaves'
            || String(item.id || '').toLowerCase() === 'my-leaves'
            || String(item.name || '').trim().toLowerCase() === 'my leaves';
          const isAdminLeavesItem = ['employee-leaves', 'emp-leaves'].includes(String(resolvedId).toLowerCase())
            || String(item.path || '').toLowerCase().replace(/\/+$/, '') === '/ciisuser/emp-leaves';

          const processedItem = {
            id: isMyLeavesItem ? 'my-leaves' : (isAdminLeavesItem ? 'employee-leaves' : resolvedId),
            // CRM entries always use the canonical page label. Older saved
            // configs sometimes persisted the page id in `name`, which made
            // raw ids flash in the sidebar after a refresh.
            name: isMyLeavesItem
              ? 'My Leaves'
              : isAdminLeavesItem
                ? 'Leave Management'
                : getMenuDisplayName(rawName),
            icon: canonicalItem?.icon || crmPage?.icon || item.icon || 'Dashboard',
            category: canonicalItem?.category || crmPage?.category || item.category || 'main',
            order: Number.isFinite(Number(item.order)) && Number(item.order) !== 99 ? Number(item.order) : (index + 1),
            path: isMyLeavesItem
              ? '/ciisUser/my-leaves'
              : isAdminLeavesItem
                ? '/ciisUser/emp-leaves'
                : (canonicalItem?.path || crmPage?.path || item.path || getPathFromName(item.name)),
            disabled: item.disabled || false,
            visible: item.visible !== false
          };

          return processedItem;
        })
        .filter(item => {
          const isClientPortalItem = item.category === 'clients' || item.path.startsWith('/client/');
          return item.visible
            && !item.disabled
            && (!isClientPortalItem || managementClientPageIds.has(item.id));
        });
    }
    else if (sidebarConfig && (sidebarConfig.useFixedDefault || !sidebarConfig.menuItems)) {
      void 0;
      items = isClientUser ? [...clientMenuItems] : [];
    }
    else {
      void 0;
      items = isClientUser ? [...clientMenuItems] : [];
    }

    // The dashboard is the employee's landing page. The server configuration
    // normally supplies it, but an old browser/sidebar cache can omit it even
    // after the configuration has been updated. Reuse the existing Main item
    // only when it is absent; this never creates a second Main section or a
    // duplicate Dashboard entry.
    if (!isClientUser && !items.some(item => (
      String(item?.id || '').toLowerCase() === 'dashboard' ||
      String(item?.id || '').toLowerCase() === 'user-dashboard' ||
      String(item?.id || '').toLowerCase() === 'dashboard-overview' ||
      String(item?.path || '').toLowerCase().replace(/\/+$/, '') === '/ciisuser/user-dashboard' ||
      String(item?.path || '').toLowerCase().replace(/\/+$/, '') === '/ciisuser/dashboard-overview'
    ))) {
      items = [{ ...fixedDefaultItems[0], order: 1 }, ...items];
    }

    // A saved/custom sidebar is authoritative for role defaults, while explicit
    // per-user Page Management grants also surface the assigned pages in the sidebar.
    const baseItems = hasCustomSidebarConfig
      ? items
      : addCompanyAccessFallbackItems(items, companyData, isPageAccessAdmin);

    const existingSidebarPaths = new Set(
      baseItems.map(item => getManagedPermissionPath(item?.path || '')).filter(Boolean)
    );
    const existingSidebarIds = new Set(
      baseItems.map(item => String(item?.id || '').trim().toLowerCase()).filter(Boolean)
    );
    const excludedAutoSidebarIds = new Set([
      'admin-telecaller-call-workspace',
      'admin-telecaller-lead-detail',
    ]);
    const grantedItems = Array.isArray(pagePermissions)
      ? allPagesItems.filter(page => {
          if (excludedAutoSidebarIds.has(page.id)) return false;
          if (String(page.path || '').toLowerCase().startsWith('/client/')) return false;
          const managedPath = getManagedPermissionPath(page.path);
          const idKey = String(page.id || '').trim().toLowerCase();
          if (existingSidebarPaths.has(managedPath) || existingSidebarIds.has(idKey)) return false;
          const permission = managedPageFor(page.path);
          if (!permission || permission.entitled === false) return false;
          if (!hasPageAccess(permission, userId, 'view')) return false;
          existingSidebarPaths.add(managedPath);
          existingSidebarIds.add(idKey);
          return true;
        })
      : [];

    let accessFilteredItems = filterItemsByCompanyAccess(
      grantedItems.length ? [...baseItems, ...grantedItems] : baseItems,
      companyData,
      pagePermissions
    );

    // Keep the register approval page available to the same privileged roles
    // that are allowed by the backend controller when no custom sidebar config
    // is assigned for the role.
    if (!hasCustomSidebarConfig) {
      const normalizeRole = value => String(value || '')
        .trim()
        .toLowerCase()
        .replace(/[\s-]+/g, '_');
      const registerRequestRoles = new Set([
        'owner', 'admin', 'hr', 'super_admin', 'superadmin',
        'company_owner', 'companyowner'
      ]);
      const canManageRegisterRequests =
        managedPageFor('/ciisuser/register-request')?.canManageRegistrationRequests === true ||
        managedPageFor('/ciisuser/register-request')?.hasAutoFullAccess === true || [
        userData?.companyRole,
        userData?.jobRole,
        userData?.role
      ].some(value => registerRequestRoles.has(normalizeRole(getRecordDisplayName(value) || value)));
      const hasRegisterRequest = accessFilteredItems.some(item => (
        item.id === 'register-request' || item.path === '/ciisUser/register-request'
      ));

      if (canManageRegisterRequests && !hasRegisterRequest) {
        accessFilteredItems = [
          ...accessFilteredItems,
          {
            id: 'register-request',
            name: 'Register Request',
            icon: 'Assignment',
            path: '/ciisUser/register-request',
            category: 'admin',
            order: 29.1
          }
        ];
      }
    }

    // Owner and company admin always get Employee Activity (who used which page, last login).
    // Anyone else gets it through Sidebar Management + Page Management.
    const activityAdminRoles = new Set(['owner', 'admin', 'super_admin', 'superadmin', 'company_owner', 'companyowner']);
    const isActivityAdmin = [userData?.companyRole, userData?.jobRole, userData?.role]
      .some(value => activityAdminRoles.has(String(getRecordDisplayName(value) || value || '').trim().toLowerCase().replace(/[\s-]+/g, '_')));
    if (isActivityAdmin && !accessFilteredItems.some(item => item.id === 'user-activity' || item.path === '/ciisUser/user-activity')) {
      accessFilteredItems = [
        ...accessFilteredItems,
        { id: 'user-activity', name: 'Employee Activity', icon: 'Activity', path: '/ciisUser/user-activity', category: 'admin', order: 29.2 }
      ];
    }

    // Sidebar configuration is an administrative capability. A saved role
    // configuration must never expose it to ordinary employees.
    const normalizeAdministrativeRole = value => String(value || '')
      .trim()
      .toLowerCase()
      .replace(/[\s-]+/g, '_');
    const sidebarManagementRoles = new Set([
      'owner', 'admin', 'hr', 'manager', 'super_admin', 'superadmin',
      'company_owner', 'companyowner'
    ]);
    const canManageSidebar = [
      userData?.companyRole,
      userData?.jobRole,
      userData?.role
    ].some(value => sidebarManagementRoles.has(
      normalizeAdministrativeRole(getRecordDisplayName(value) || value)
    ));

    if (!canManageSidebar && !hasPageAccess(managedPageFor('/ciisuser/sidebarmanagement'), userId, 'view')) {
      accessFilteredItems = accessFilteredItems.filter(item => (
        item.id !== 'SidebarManagement' &&
        String(item.path || '').toLowerCase() !== '/ciisuser/sidebarmanagement'
      ));
    }

    const companyAiRoles = new Set([
      'owner', 'admin', 'super_admin', 'superadmin', 'company_owner', 'companyowner', 'company_admin'
    ]);
    const canManageCompanyAi = [
      userData?.companyRole,
      userData?.jobRole,
      userData?.role
    ].some(value => companyAiRoles.has(
      normalizeAdministrativeRole(getRecordDisplayName(value) || value)
    )) || hasPageAccess(managedPageFor('/ciisuser/company-ai-settings'), userId, 'view');

    const hasAiEntitlement = Boolean(
      managedPageFor('/ciisuser/company-ai-settings')?.entitled ||
      (companyData?.allowedPages || []).some(value =>
        ['company-ai-settings', 'company-ai'].includes(String(value).trim().toLowerCase()
          .replace(/^\/+/, '').replace(/^ciisuser\//, '').replace(/\/+$/, '')))
    );

    if (!canManageCompanyAi || !hasAiEntitlement) {
      accessFilteredItems = accessFilteredItems.filter(item => (
        item.id !== 'company-ai-settings' &&
        String(item.path || '').toLowerCase() !== '/ciisuser/company-ai-settings'
      ));
    }

    // Client Plans is an administrative pricing/package configuration tool.
    // Ordinary employees must never have Client Plans in their sidebar unless granted in Page Management.
    const clientPlanAdminRoles = new Set([
      'owner', 'admin', 'super_admin', 'superadmin',
      'company_owner', 'companyowner'
    ]);
    const canManageClientPlans = [
      userData?.companyRole,
      userData?.jobRole,
      userData?.role
    ].some(value => clientPlanAdminRoles.has(
      normalizeAdministrativeRole(getRecordDisplayName(value) || value)
    )) || hasPageAccess(managedPageFor('/ciisuser/client-plans'), userId, 'view');

    if (!canManageClientPlans) {
      accessFilteredItems = accessFilteredItems.filter(item => (
        item.id !== 'client-plans' &&
        String(item.path || '').toLowerCase() !== '/ciisuser/client-plans'
      ));
    }

    // Sidebar Management stores the click/selection sequence as `order`.
    // Keep that exact sequence across categories in the employee menu.
    const sortedItems = accessFilteredItems
      .map((item, originalIndex) => ({ item, originalIndex }))
      .sort((a, b) => {
        const orderDifference = Number(a.item.order ?? 99) - Number(b.item.order ?? 99);
        return orderDifference || a.originalIndex - b.originalIndex;
      })
      .map(({ item }) => item);

    const visibleItems = removeHiddenSidebarItems(sortedItems);
    return filterItemsByPageAccess(visibleItems);
  }, [sidebarConfig, loading, isSuperAdminWithManagement, isClientUser, userData, companyData, pagePermissions, userId, resolvedJobRoleName]);

  const userSubtitle = useMemo(() => {
    if (!userData) return 'Employee';
    if (isClientUser) return 'Client Portal';

    return formatRoleDisplayLabel(
      resolvedJobRoleName ||
      getRecordDisplayName(userData.jobRole) ||
      getRecordDisplayName(userData.role) ||
      getRecordDisplayName(userData.roleId) ||
      getRecordDisplayName(userData.companyRole) ||
      'Employee'
    ) || 'Employee';
  }, [userData, isClientUser, resolvedJobRoleName]);

  useEffect(() => {
    const handleProfileUpdated = event => {
      const updatedProfile = event.detail;
      if (!updatedProfile || typeof updatedProfile !== 'object') return;
      const latestCompletion = getProfileCompletion(updatedProfile);
      setProfileCompletionOverride(latestCompletion);
      setUserData(current => ({ ...current, ...updatedProfile }));
    };

    window.addEventListener('ciis-profile-updated', handleProfileUpdated);
    return () => window.removeEventListener('ciis-profile-updated', handleProfileUpdated);
  }, []);

  const profileCompletion = useMemo(() => {
    if (Number.isFinite(Number(profileCompletionOverride))) {
      return Math.max(0, Math.min(100, Number(profileCompletionOverride)));
    }
    if (Number.isFinite(Number(userData?.profileCompletion))) {
      return Math.max(0, Math.min(100, Number(userData.profileCompletion)));
    }
    return getProfileCompletion(userData);
  }, [profileCompletionOverride, userData]);

  useEffect(() => {
    if (loading || !menuItems.length) return;
    const prefetchTargets = menuItems
      .map(item => item?.path)
      .filter(Boolean)
      .slice(0, 4);
    preloadRouteChunks(prefetchTargets);
  }, [loading, menuItems]);

  const renderMenuItem = (item, showFull) => {
    const selected = location.pathname === item.path;
    const itemKey = `${item.id || ''} ${item.name || ''} ${item.category || ''}`.toLowerCase();
    const isMyLeavesItem = (
      String(item.id || '').toLowerCase() === 'my-leaves' ||
      String(item.name || '').toLowerCase() === 'my leaves'
    );
    const badgeKey = (
      itemKey.includes('task') ? 'tasks' :
        itemKey.includes('meeting') ? 'meetings' :
          itemKey.includes('asset') ? 'assets' :
            isMyLeavesItem ? 'leaves' :
              itemKey.includes('alert') ? 'alerts' :
                (itemKey.includes('register') && itemKey.includes('request')) ? 'registerRequests' :
                  ''
    );
    const isPersistentQueueBadge = badgeKey === 'registerRequests';
    const rawBadgeValue = badgeKey ? menuBadgeCounts[badgeKey] : item.badge;
    const rawNumericBadge = Number(rawBadgeValue);
    const seenCount = (badgeKey && !isPersistentQueueBadge) ? Math.max(0, Number(seenBadgeCounts[badgeKey]) || 0) : 0;
    const badgeValue = badgeKey && Number.isFinite(rawNumericBadge)
      ? (isPersistentQueueBadge ? rawNumericBadge : Math.max(0, rawNumericBadge - seenCount))
      : rawBadgeValue;
    const numericBadge = Number(badgeValue);
    const hasBadge = badgeValue === true || (Number.isFinite(numericBadge) && numericBadge > 0);
    const icon = (
      <Box
        component="span"
        sx={{
          position: 'relative',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: 24,
          height: 24,
          flexShrink: 0,
          '& > svg': {
            width: 22,
            height: 22,
            fontSize: 22,
            flexShrink: 0
          }
        }}
      >
        {getIconComponent(getMenuItemIcon(item))}
        {hasBadge && (
          <Box
            component="span"
            sx={{
              position: 'absolute',
              top: -4,
              right: -5,
              minWidth: badgeValue === true ? 7 : 14,
              height: badgeValue === true ? 7 : 14,
              px: badgeValue === true ? 0 : '3px',
              boxSizing: 'border-box',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: '999px',
              bgcolor: '#dc2626',
              color: '#fff',
              border: `1.5px solid ${theme.palette.background.paper}`,
              fontSize: '8px',
              lineHeight: 1,
              fontWeight: 700,
              zIndex: 1
            }}
          >
            {badgeValue === true ? null : <AnimatedBadgeCount value={numericBadge} />}
          </Box>
        )}
      </Box>
    );

    const tokens = searchQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const isDirectMatch = isSearching && doesItemMatchTokens(item, tokens);
    const isKeyboardActive = isSearching && flattenedMatchedItems[activeSearchIndex]?.id === item.id;

    if (showFull) {
      return (
        // QA B08: the label is already visible when the sidebar is expanded, so no tooltip there.
        <Tooltip title="" placement="right" enterDelay={700}>
          <StyledListItemButton
            ref={isKeyboardActive ? activeItemRef : undefined}
            selected={selected}
            isCollapsed={false}
            aria-label={item.name}
            onMouseEnter={() => preloadRouteByPath(item.path)}
            onFocus={() => preloadRouteByPath(item.path)}
            onClick={() => !item.disabled && handleNavigate(item.path, badgeKey)}
            disabled={item.disabled}
            sx={{
              minHeight: 34,
              height: 34,
              alignItems: 'center',
              mx: '4px',
              px: 1,
              py: '2px',
              opacity: item.disabled ? 0.5 : 1,
              cursor: item.disabled ? 'not-allowed' : 'pointer',
              transition: 'all 0.15s ease',
              ...(isDirectMatch && !selected && {
                bgcolor: isKeyboardActive ? 'rgba(37, 99, 235, 0.14)' : 'rgba(37, 99, 235, 0.08)',
                borderLeft: isKeyboardActive ? '3.5px solid #1d4ed8' : '3px solid #2563eb',
                borderRadius: '0 7px 7px 0',
                pl: '7px',
              }),
              ...(isKeyboardActive && (!isDirectMatch || selected) && {
                bgcolor: 'rgba(37, 99, 235, 0.14)',
                borderRadius: '7px',
              }),
              ...(isKeyboardActive && {
                boxShadow: '0 0 0 1.5px #2563eb',
              })
            }}
          >
            <StyledListItemIcon sx={{ mr: 1.25, minWidth: 28, width: 28, height: 24, justifyContent: 'center', alignItems: 'center' }}>
              {icon}
            </StyledListItemIcon>
            <ListItemText
              primary={isSearching ? highlightSearchMatch(item.name, searchQuery) : item.name}
              sx={{ minWidth: 0, my: 0, overflow: 'visible' }}
              primaryTypographyProps={{
                variant: 'body2',
                sx: {
                  fontWeight: selected ? 600 : (isDirectMatch ? 600 : 500),
                  fontSize: '0.78rem',
                  lineHeight: 1.25,
                  whiteSpace: 'normal',
                  wordBreak: 'normal',
                  overflow: 'visible',
                  textOverflow: 'clip'
                }
              }}
            />
            {hasBadge && Number.isFinite(numericBadge) && numericBadge > 0 && isPersistentQueueBadge && (
              <Box
                component="span"
                sx={{
                  ml: 'auto',
                  px: '6px',
                  py: '1px',
                  borderRadius: '999px',
                  bgcolor: '#dc2626',
                  color: '#fff',
                  fontSize: '10px',
                  fontWeight: 700,
                  lineHeight: 1.2,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0
                }}
              >
                <AnimatedBadgeCount value={numericBadge} />
              </Box>
            )}
          </StyledListItemButton>
        </Tooltip>
      );
    } else {
      return (
        <Tooltip title={item.name} placement="right">
          <StyledListItemButton
            selected={selected}
            isCollapsed={true}
            aria-label={item.name}
            onMouseEnter={() => preloadRouteByPath(item.path)}
            onFocus={() => preloadRouteByPath(item.path)}
            onClick={() => !item.disabled && handleNavigate(item.path, badgeKey)}
            disabled={item.disabled}
            sx={{
              minHeight: 34,
              height: 34,
              width: 36,
              m: '2px auto',
              p: 0,
              opacity: item.disabled ? 0.5 : 1,
              cursor: item.disabled ? 'not-allowed' : 'pointer',
              justifyContent: 'center',
              alignItems: 'center',
            }}
          >
            <StyledListItemIcon sx={{ m: '0 auto', minWidth: 28, width: 28, height: 24, justifyContent: 'center', alignItems: 'center' }}>
              {icon}
            </StyledListItemIcon>
          </StyledListItemButton>
        </Tooltip>
      );
    }
  };

  const renderTelecallerMenu = (items) => {
    if (!items || !items.length) return null;

    const callSlugs = ['call-dashboard', 'assigned-calls', 'todays-calls', 'pending-calls', 'scheduled-calls', 'completed-calls', 'call-history', 'call-workspace', 'lead-detail'];
    const getSlug = item => String(item.path || '').replace(/\/+$/, '').split('/').pop();
    const children = callSlugs.map(slug => items.find(item => getSlug(item) === slug)).filter(Boolean);
    const dashboard = items.find(item => getSlug(item) === 'dashboard');
    const remaining = items.filter(item => getSlug(item) !== 'dashboard' && !callSlugs.includes(getSlug(item)));
    const isTelecallerActive = items.some(item => location.pathname === item.path)
      || isTelecallerPath(location.pathname);
    const selected = children.some(item => location.pathname === item.path)
      || /\/telecaller\/(call-workspace|lead-detail)(\/|$)/i.test(location.pathname);
    const submenuId = `telecaller-call-menu-${isMobile ? 'mobile' : 'desktop'}`;

    const toggleTelecaller = (e) => {
      const willOpen = !adminTelecallerDropdownOpen;
      setAdminTelecallerDropdownOpen(willOpen);
      if (willOpen) {
        setOpenSections(new Set());
        setAdminCrmDropdownOpen(false);
        setPayrollDropdownOpen(false);
        const target = e?.currentTarget;
        setTimeout(() => {
          target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 80);
      }
    };

    const isTelecallerOpen = isSearching || adminTelecallerDropdownOpen;

    const telecallerButton = (
      <StyledListItemButton
        selected={isTelecallerActive}
        isCollapsed={!isSidebarOpen}
        aria-label="Admin Telecaller"
        onClick={toggleTelecaller}
        sx={{
          justifyContent: isSidebarOpen ? 'flex-start' : 'center',
          alignItems: 'center',
          p: isSidebarOpen ? '5px 8px' : 0,
          minHeight: 34,
          height: 34,
          width: isSidebarOpen ? 'calc(100% - 10px)' : 36,
          m: isSidebarOpen ? '1px 5px' : '2px auto',
          borderRadius: isSidebarOpen ? '7px' : '8px',
          border: isSidebarOpen ? (isTelecallerActive ? '1px solid rgba(37, 99, 235, 0.3)' : '1px solid rgba(226, 232, 240, 0.95)') : undefined,
          backgroundColor: isSidebarOpen
            ? (isTelecallerActive ? 'rgba(37, 99, 235, 0.08)' : (isTelecallerOpen ? 'rgba(248, 250, 252, 0.95)' : '#ffffff'))
            : undefined,
          boxShadow: isSidebarOpen ? '0 1px 3px rgba(15, 23, 42, 0.04)' : undefined,
          transition: 'all 0.18s ease',
          '&:hover': {
            backgroundColor: isTelecallerActive ? 'rgba(37, 99, 235, 0.12)' : 'rgba(241, 245, 249, 1)',
            borderColor: isTelecallerActive ? 'rgba(37, 99, 235, 0.4)' : 'rgba(203, 213, 225, 0.9)',
          }
        }}
      >
        <StyledListItemIcon sx={{
          mr: isSidebarOpen ? 1.25 : 0,
          m: isSidebarOpen ? undefined : '0 auto',
          minWidth: 28,
          width: 28,
          height: 24,
          justifyContent: 'center',
          alignItems: 'center',
          color: isTelecallerActive ? 'primary.main' : '#475569'
        }}>
          <Headset size={20} strokeWidth={1.9} />
        </StyledListItemIcon>
        {isSidebarOpen && (
          <>
            <ListItemText
              primary="Admin Telecaller"
              primaryTypographyProps={{
                variant: 'body2',
                fontWeight: isTelecallerActive ? 700 : 600,
                fontSize: '0.78rem',
                whiteSpace: 'nowrap',
                color: isTelecallerActive ? 'primary.main' : '#1e293b'
              }}
            />
            <DragIndicatorIcon sx={{
              fontSize: 14,
              color: '#94a3b8',
              opacity: 0,
              mr: 0.5,
              transition: 'opacity 0.15s ease',
              '.MuiListItemButton-root:hover &': { opacity: 0.7 }
            }} />
            <ExpandMore sx={{
              fontSize: 18,
              color: isTelecallerOpen ? 'primary.main' : '#64748b',
              transform: isTelecallerOpen ? 'rotate(180deg)' : 'rotate(0deg)',
              transition: 'transform 0.22s ease'
            }} />
          </>
        )}
      </StyledListItemButton>
    );

    return (
      <List sx={{ py: 0 }}>
        <StyledListItem disablePadding>
          {isSidebarOpen ? telecallerButton : (
            <Tooltip title="Admin Telecaller" placement="right">{telecallerButton}</Tooltip>
          )}
        </StyledListItem>
        <Collapse
          in={isSidebarOpen && isTelecallerOpen}
          timeout="auto"
          unmountOnExit
          onEntered={(node) => {
            node?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          }}
        >
          <List disablePadding sx={{
            ml: 1.25,
            mr: 0.5,
            my: 0.15,
            pl: 0.5,
            borderLeft: '1.5px solid rgba(226, 232, 240, 0.9)',
            '& .MuiListItemButton-root': { minHeight: 32, width: '100%', mx: 0, py: '2px', borderRadius: '0 6px 6px 0' }
          }}>
            {dashboard && <StyledListItem disablePadding>{renderMenuItem(dashboard, isSidebarOpen)}</StyledListItem>}
            {children.length > 0 && (
              <>
                <StyledListItem disablePadding>
                  <Tooltip title={isSidebarOpen ? '' : 'Call Workspace'} placement="right">
                    <StyledListItemButton
                      component="button"
                      type="button"
                      selected={selected}
                      isCollapsed={!isSidebarOpen}
                      aria-label="Call Workspace"
                      aria-expanded={isSidebarOpen && telecallerWorkspaceOpen}
                      aria-controls={submenuId}
                      onClick={() => setTelecallerWorkspaceOpen(open => !open)}
                      sx={{
                        justifyContent: isSidebarOpen ? 'flex-start' : 'center',
                        alignItems: 'center',
                        p: isSidebarOpen ? '5px 8px' : 0,
                        minHeight: 32,
                      }}
                    >
                      <StyledListItemIcon sx={{
                        mr: isSidebarOpen ? 1.25 : 0,
                        minWidth: isSidebarOpen ? 28 : 0,
                        justifyContent: 'center',
                        alignItems: 'center'
                      }}>
                        <Mic size={20} strokeWidth={1.9} />
                      </StyledListItemIcon>
                      {isSidebarOpen && (
                        <>
                          <ListItemText primary="Call Workspace" primaryTypographyProps={{ fontSize: '0.75rem', fontWeight: selected ? 600 : 500 }} />
                          {telecallerWorkspaceOpen ? <ExpandLess sx={{ fontSize: 18 }} /> : <ExpandMore sx={{ fontSize: 18 }} />}
                        </>
                      )}
                    </StyledListItemButton>
                  </Tooltip>
                </StyledListItem>
                <Collapse id={submenuId} in={isSidebarOpen && telecallerWorkspaceOpen} timeout="auto">
                  <List disablePadding sx={{
                    ml: 1.25,
                    mr: 0.5,
                    my: 0.15,
                    pl: 0.5,
                    borderLeft: '1.5px solid rgba(226, 232, 240, 0.9)',
                    '& .MuiListItemButton-root': { minHeight: 32, width: '100%', mx: 0, py: '2px', borderRadius: '0 6px 6px 0' }
                  }}>
                    {children.map(item => (
                      <StyledListItem key={item.id} disablePadding>{renderMenuItem(item, isSidebarOpen)}</StyledListItem>
                    ))}
                  </List>
                </Collapse>
              </>
            )}
            {remaining.map(item => (
              <StyledListItem key={item.id} disablePadding>{renderMenuItem(item, isSidebarOpen)}</StyledListItem>
            ))}
          </List>
        </Collapse>
      </List>
    );
  };

  const renderAdminCrmMenu = (items) => {
    if (!items || !items.length) return null;

    const dashboardItem = items.find(item => item.id === 'admin-crm-dashboard');
    const groupedIds = new Set(ADMIN_CRM_MENU_GROUPS.flatMap(group => group.itemIds));
    const remainingItems = items.filter(item => item.id !== 'admin-crm-dashboard' && !groupedIds.has(item.id));
    const isCrmActive = items.some(item => location.pathname === item.path)
      || isCrmPath(location.pathname);

    const toggleCrm = (e) => {
      const willOpen = !adminCrmDropdownOpen;
      setAdminCrmDropdownOpen(willOpen);
      if (willOpen) {
        setOpenSections(new Set());
        setAdminTelecallerDropdownOpen(false);
        setPayrollDropdownOpen(false);
        const target = e?.currentTarget;
        setTimeout(() => {
          target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 80);
      }
    };

    const toggleGroup = (groupId) => {
      setOpenAdminCrmGroups(current => {
        const next = new Set();
        if (!current.has(groupId)) {
          next.add(groupId);
        }
        return next;
      });
    };

    const isCrmDropdownOpen = isSearching || adminCrmDropdownOpen;

    const crmButton = (
      <StyledListItemButton
        selected={isCrmActive}
        isCollapsed={!isSidebarOpen}
        aria-label="Admin CRM"
        onClick={toggleCrm}
        sx={{
          justifyContent: isSidebarOpen ? 'flex-start' : 'center',
          alignItems: 'center',
          p: isSidebarOpen ? '5px 8px' : 0,
          minHeight: 34,
          height: 34,
          width: isSidebarOpen ? 'calc(100% - 10px)' : 36,
          m: isSidebarOpen ? '1px 5px' : '2px auto',
          borderRadius: isSidebarOpen ? '7px' : '8px',
          border: isSidebarOpen ? (isCrmActive ? '1px solid rgba(37, 99, 235, 0.3)' : '1px solid rgba(226, 232, 240, 0.95)') : undefined,
          backgroundColor: isSidebarOpen
            ? (isCrmActive ? 'rgba(37, 99, 235, 0.08)' : (isCrmDropdownOpen ? 'rgba(248, 250, 252, 0.95)' : '#ffffff'))
            : undefined,
          boxShadow: isSidebarOpen ? '0 1px 3px rgba(15, 23, 42, 0.04)' : undefined,
          transition: 'all 0.18s ease',
          '&:hover': {
            backgroundColor: isCrmActive ? 'rgba(37, 99, 235, 0.12)' : 'rgba(241, 245, 249, 1)',
            borderColor: isCrmActive ? 'rgba(37, 99, 235, 0.4)' : 'rgba(203, 213, 225, 0.9)',
          }
        }}
      >
        <StyledListItemIcon sx={{
          mr: isSidebarOpen ? 1.25 : 0,
          m: isSidebarOpen ? undefined : '0 auto',
          minWidth: 28,
          width: 28,
          height: 24,
          justifyContent: 'center',
          alignItems: 'center',
          color: isCrmActive ? 'primary.main' : '#475569'
        }}>
          <Target size={20} strokeWidth={1.9} />
        </StyledListItemIcon>
        {isSidebarOpen && (
          <>
            <ListItemText
              primary="Admin CRM"
              primaryTypographyProps={{
                variant: 'body2',
                fontWeight: isCrmActive ? 700 : 600,
                fontSize: '0.78rem',
                whiteSpace: 'nowrap',
                color: isCrmActive ? 'primary.main' : '#1e293b'
              }}
            />
            <DragIndicatorIcon sx={{
              fontSize: 14,
              color: '#94a3b8',
              opacity: 0,
              mr: 0.5,
              transition: 'opacity 0.15s ease',
              '.MuiListItemButton-root:hover &': { opacity: 0.7 }
            }} />
            <ExpandMore sx={{
              fontSize: 18,
              color: isCrmDropdownOpen ? 'primary.main' : '#64748b',
              transform: isCrmDropdownOpen ? 'rotate(180deg)' : 'rotate(0deg)',
              transition: 'transform 0.22s ease'
            }} />
          </>
        )}
      </StyledListItemButton>
    );

    return (
      <List sx={{ py: 0 }}>
        <StyledListItem disablePadding>
          {isSidebarOpen ? crmButton : (
            <Tooltip title="Admin CRM" placement="right">{crmButton}</Tooltip>
          )}
        </StyledListItem>
        <Collapse
          in={isSidebarOpen && isCrmDropdownOpen}
          timeout="auto"
          unmountOnExit
          onEntered={(node) => {
            node?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          }}
        >
          <List disablePadding sx={{
            ml: 1.25,
            mr: 0.5,
            my: 0.15,
            pl: 0.5,
            borderLeft: '1.5px solid rgba(226, 232, 240, 0.9)',
            '& .MuiListItemButton-root': { minHeight: 32, width: '100%', mx: 0, py: '2px', borderRadius: '0 6px 6px 0' }
          }}>
            {dashboardItem && (
              <StyledListItem disablePadding>
                {renderMenuItem({ ...dashboardItem, name: 'Dashboard' }, isSidebarOpen)}
              </StyledListItem>
            )}

            {ADMIN_CRM_MENU_GROUPS.map(group => {
              const children = group.itemIds.map(id => items.find(item => item.id === id)).filter(Boolean);
              if (!children.length) return null;
              if (group.direct) return (
                <StyledListItem key={group.id} disablePadding>
                  {renderMenuItem(children[0], isSidebarOpen)}
                </StyledListItem>
              );
              const isOpen = isSearching || openAdminCrmGroups.has(group.id);
              const hasSelectedChild = children.some(item => location.pathname === item.path);
              const groupButton = (
                <StyledListItemButton
                  selected={hasSelectedChild}
                  isCollapsed={!isSidebarOpen}
                  aria-label={group.name}
                  onClick={() => toggleGroup(group.id)}
                  sx={{
                    justifyContent: isSidebarOpen ? 'flex-start' : 'center',
                    alignItems: 'center',
                    p: isSidebarOpen ? '5px 8px' : 0,
                    minHeight: 32,
                  }}
                >
                  <StyledListItemIcon sx={{
                    mr: isSidebarOpen ? 1.25 : 0,
                    minWidth: isSidebarOpen ? 28 : 0,
                    justifyContent: 'center',
                    alignItems: 'center'
                  }}>
                    {getIconComponent(group.icon)}
                  </StyledListItemIcon>
                  {isSidebarOpen && (
                    <>
                      <ListItemText
                        primary={isSearching ? highlightSearchMatch(group.name, searchQuery) : group.name}
                        sx={{ minWidth: 0, my: 0, overflow: 'visible' }}
                        primaryTypographyProps={{
                          variant: 'body2',
                          sx: {
                            fontWeight: hasSelectedChild ? 600 : 500,
                            fontSize: '0.78rem',
                            lineHeight: 1.25,
                            whiteSpace: 'normal',
                            wordBreak: 'normal',
                            overflow: 'visible',
                            textOverflow: 'clip'
                          }
                        }}
                      />
                      {isOpen ? <ExpandLess sx={{ fontSize: 18 }} /> : <ExpandMore sx={{ fontSize: 18 }} />}
                    </>
                  )}
                </StyledListItemButton>
              );

              return (
                <React.Fragment key={group.id}>
                  <StyledListItem disablePadding>
                    {isSidebarOpen ? groupButton : (
                      <Tooltip title={group.name} placement="right">{groupButton}</Tooltip>
                    )}
                  </StyledListItem>
                  <Collapse in={isSidebarOpen && isOpen} timeout="auto" unmountOnExit>
                    <List disablePadding sx={{
                      ml: 1.25,
                      mr: 0.5,
                      my: 0.15,
                      pl: 0.5,
                      borderLeft: '1.5px solid rgba(226, 232, 240, 0.9)',
                      '& .MuiListItemButton-root': { minHeight: 32, width: '100%', mx: 0, py: '2px', borderRadius: '0 6px 6px 0' }
                    }}>
                      {children.map(item => (
                        <StyledListItem key={item.id} disablePadding>
                          {renderMenuItem(item, isSidebarOpen)}
                        </StyledListItem>
                      ))}
                    </List>
                  </Collapse>
                </React.Fragment>
              );
            })}

            {remainingItems.map(item => (
              <StyledListItem key={item.id} disablePadding>
                {renderMenuItem(item, isSidebarOpen)}
              </StyledListItem>
            ))}
          </List>
        </Collapse>
      </List>
    );
  };

  const renderPayrollMenu = (items) => {
    if (!items || !items.length) return null;

    const isPayrollActive = items.some(item => location.pathname === item.path)
      || isPayrollPath(location.pathname);

    const togglePayroll = (e) => {
      const willOpen = !payrollDropdownOpen;
      setPayrollDropdownOpen(willOpen);
      if (willOpen) {
        setOpenSections(new Set());
        setAdminCrmDropdownOpen(false);
        setAdminTelecallerDropdownOpen(false);
        const target = e?.currentTarget;
        setTimeout(() => {
          target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 80);
      }
    };

    const isPayrollOpen = isSearching || payrollDropdownOpen;

    const payrollButton = (
      <StyledListItemButton
        selected={isPayrollActive}
        isCollapsed={!isSidebarOpen}
        aria-label="Payroll"
        onClick={togglePayroll}
        sx={{
          justifyContent: isSidebarOpen ? 'flex-start' : 'center',
          alignItems: 'center',
          p: isSidebarOpen ? '5px 8px' : 0,
          minHeight: 34,
          height: 34,
          width: isSidebarOpen ? 'calc(100% - 10px)' : 36,
          m: isSidebarOpen ? '1px 5px' : '2px auto',
          borderRadius: isSidebarOpen ? '7px' : '8px',
          border: isSidebarOpen ? (isPayrollActive ? '1px solid rgba(37, 99, 235, 0.3)' : '1px solid rgba(226, 232, 240, 0.95)') : undefined,
          backgroundColor: isSidebarOpen
            ? (isPayrollActive ? 'rgba(37, 99, 235, 0.08)' : (isPayrollOpen ? 'rgba(248, 250, 252, 0.95)' : '#ffffff'))
            : undefined,
          boxShadow: isSidebarOpen ? '0 1px 3px rgba(15, 23, 42, 0.04)' : undefined,
          transition: 'all 0.18s ease',
          '&:hover': {
            backgroundColor: isPayrollActive ? 'rgba(37, 99, 235, 0.12)' : 'rgba(241, 245, 249, 1)',
            borderColor: isPayrollActive ? 'rgba(37, 99, 235, 0.4)' : 'rgba(203, 213, 225, 0.9)',
          }
        }}
      >
        <StyledListItemIcon sx={{
          mr: isSidebarOpen ? 1.25 : 0,
          m: isSidebarOpen ? undefined : '0 auto',
          minWidth: 28,
          width: 28,
          height: 24,
          justifyContent: 'center',
          alignItems: 'center',
          color: isPayrollActive ? 'primary.main' : '#475569'
        }}>
          <Banknote size={20} strokeWidth={1.9} />
        </StyledListItemIcon>
        {isSidebarOpen && (
          <>
            <ListItemText
              primary="Payroll"
              primaryTypographyProps={{
                variant: 'body2',
                fontWeight: isPayrollActive ? 700 : 600,
                fontSize: '0.78rem',
                whiteSpace: 'nowrap',
                color: isPayrollActive ? 'primary.main' : '#1e293b'
              }}
            />
            <DragIndicatorIcon sx={{
              fontSize: 14,
              color: '#94a3b8',
              opacity: 0,
              mr: 0.5,
              transition: 'opacity 0.15s ease',
              '.MuiListItemButton-root:hover &': { opacity: 0.7 }
            }} />
            <ExpandMore sx={{
              fontSize: 18,
              color: isPayrollOpen ? 'primary.main' : '#64748b',
              transform: isPayrollOpen ? 'rotate(180deg)' : 'rotate(0deg)',
              transition: 'transform 0.22s ease'
            }} />
          </>
        )}
      </StyledListItemButton>
    );

    return (
      <List sx={{ py: 0 }}>
        <StyledListItem disablePadding>
          {isSidebarOpen ? payrollButton : (
            <Tooltip title="Payroll" placement="right">{payrollButton}</Tooltip>
          )}
        </StyledListItem>
        <Collapse
          in={isSidebarOpen && isPayrollOpen}
          timeout="auto"
          unmountOnExit
          onEntered={(node) => {
            node?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          }}
        >
          <List disablePadding sx={{
            ml: 1.25,
            mr: 0.5,
            my: 0.15,
            pl: 0.5,
            borderLeft: '1.5px solid rgba(226, 232, 240, 0.9)',
            '& .MuiListItemButton-root': { minHeight: 32, width: '100%', mx: 0, py: '2px', borderRadius: '0 6px 6px 0' }
          }}>
            {items.map(item => (
              <StyledListItem key={item.id} disablePadding>
                {renderMenuItem(item, isSidebarOpen)}
              </StyledListItem>
            ))}
          </List>
        </Collapse>
      </List>
    );
  };

  const getCategoryIcon = (category) => {
    const key = String(category || '').trim().toLowerCase();
    switch (key) {
      case 'main':
      case 'dashboard':
      case 'home':
        return <LayoutDashboard size={20} strokeWidth={1.9} />;
      case 'tasks':
      case 'task':
        return <ListChecks size={20} strokeWidth={1.9} />;
      case 'projects':
      case 'project':
        return <FolderKanban size={20} strokeWidth={1.9} />;
      case 'meetings':
      case 'meeting':
        return <Video size={20} strokeWidth={1.9} />;
      case 'communication':
      case 'chat':
      case 'messages':
        return <MessageSquare size={20} strokeWidth={1.9} />;
      case 'work':
      case 'workplace':
        return <Briefcase size={20} strokeWidth={1.9} />;
      case 'attendance':
        return <Clock size={20} strokeWidth={1.9} />;
      case 'leaves':
      case 'my-leaves':
        return <CalendarOff size={20} strokeWidth={1.9} />;
      case 'assets':
      case 'my-assets':
        return <Laptop size={20} strokeWidth={1.9} />;
      case 'clients':
      case 'client':
        return <Handshake size={20} strokeWidth={1.9} />;
      case 'administration':
      case 'admin':
        return <Contact size={20} strokeWidth={1.9} />;
      case 'settings':
      case 'setting':
        return <Settings size={20} strokeWidth={1.9} />;
      case 'payroll':
      case 'salary':
        return <Banknote size={20} strokeWidth={1.9} />;
      case 'crm':
        return <Target size={20} strokeWidth={1.9} />;
      case 'admin-telecaller':
      case 'telecaller':
        return <Headset size={20} strokeWidth={1.9} />;
      case 'reports':
      case 'analytics':
        return <BarChart3 size={20} strokeWidth={1.9} />;
      case 'billing':
      case 'payments':
      case 'finance':
        return <CreditCard size={20} strokeWidth={1.9} />;
      case 'support':
      case 'help':
        return <LifeBuoy size={20} strokeWidth={1.9} />;
      case 'documents':
      case 'files':
        return <FileText size={20} strokeWidth={1.9} />;
      default: {
        if (key.includes('task')) return <ListChecks size={20} strokeWidth={1.9} />;
        if (key.includes('meet')) return <Video size={20} strokeWidth={1.9} />;
        if (key.includes('comm') || key.includes('chat') || key.includes('message')) return <MessageSquare size={20} strokeWidth={1.9} />;
        if (key.includes('proj') || key.includes('group')) return <FolderKanban size={20} strokeWidth={1.9} />;
        if (key.includes('work')) return <Briefcase size={20} strokeWidth={1.9} />;
        if (key.includes('main') || key.includes('dash') || key.includes('home')) return <LayoutDashboard size={20} strokeWidth={1.9} />;
        if (key.includes('admin') || key.includes('user') || key.includes('people') || key.includes('member')) return <Contact size={20} strokeWidth={1.9} />;
        if (key.includes('set') || key.includes('config')) return <Settings size={20} strokeWidth={1.9} />;
        if (key.includes('client') || key.includes('customer')) return <Handshake size={20} strokeWidth={1.9} />;
        if (key.includes('pay') || key.includes('sal') || key.includes('wage')) return <Banknote size={20} strokeWidth={1.9} />;
        if (key.includes('call') || key.includes('tele') || key.includes('phone')) return <Headset size={20} strokeWidth={1.9} />;
        if (key.includes('report') || key.includes('analyt')) return <BarChart3 size={20} strokeWidth={1.9} />;
        if (key.includes('leave')) return <CalendarCheck size={20} strokeWidth={1.9} />;
        if (key.includes('attend')) return <Clock size={20} strokeWidth={1.9} />;
        if (key.includes('asset') || key.includes('device')) return <Boxes size={20} strokeWidth={1.9} />;
        if (key.includes('alert') || key.includes('notif')) return <Bell size={20} strokeWidth={1.9} />;
        return <LayoutDashboard size={20} strokeWidth={1.9} />;
      }
    }
  };

  const renderSectionDropdown = (category, items) => {
    if (!items || !items.length) return null;

    const lowerCat = String(category || '').trim().toLowerCase();
    if (lowerCat === 'main' && (!sidebarConfig || !Array.isArray(sidebarConfig.ranges) || sidebarConfig.ranges.length === 0)) {
      return (
        <List sx={{ py: 0 }}>
          {items.map(item => (
            <StyledListItem key={item.id} disablePadding>
              {renderMenuItem(item, isSidebarOpen)}
            </StyledListItem>
          ))}
        </List>
      );
    }

    const label = categoryLabels[lowerCat] || categoryLabels[category] || (
      String(category || '').charAt(0).toUpperCase() + String(category || '').slice(1)
    );
    const isOpen = isSearching || openSections.has(category);
    const isActive = items.some(item => location.pathname === item.path || (item.path && location.pathname.startsWith(item.path)));

    const handleSectionClick = (e) => {
      const willOpen = !openSections.has(category);
      toggleSection(category);
      if (willOpen) {
        const target = e?.currentTarget;
        setTimeout(() => {
          target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 80);
      }
    };

    const sectionButton = (
      <StyledListItemButton
        selected={isActive}
        isCollapsed={!isSidebarOpen}
        aria-label={label}
        onClick={handleSectionClick}
        sx={{
          justifyContent: isSidebarOpen ? 'flex-start' : 'center',
          alignItems: 'center',
          p: isSidebarOpen ? '5px 8px' : 0,
          minHeight: 34,
          height: 34,
          width: isSidebarOpen ? 'calc(100% - 10px)' : 36,
          m: isSidebarOpen ? '1px 5px' : '2px auto',
          borderRadius: isSidebarOpen ? '7px' : '8px',
          border: isSidebarOpen ? (isActive ? '1px solid rgba(37, 99, 235, 0.3)' : '1px solid rgba(226, 232, 240, 0.95)') : undefined,
          backgroundColor: isSidebarOpen
            ? (isActive ? 'rgba(37, 99, 235, 0.08)' : (isOpen ? 'rgba(248, 250, 252, 0.95)' : '#ffffff'))
            : undefined,
          boxShadow: isSidebarOpen ? '0 1px 3px rgba(15, 23, 42, 0.04)' : undefined,
          transition: 'all 0.18s ease',
          '&:hover': {
            backgroundColor: isActive ? 'rgba(37, 99, 235, 0.12)' : 'rgba(241, 245, 249, 1)',
            borderColor: isActive ? 'rgba(37, 99, 235, 0.4)' : 'rgba(203, 213, 225, 0.9)',
          }
        }}
      >
        <StyledListItemIcon sx={{
          mr: isSidebarOpen ? 1.25 : 0,
          m: isSidebarOpen ? undefined : '0 auto',
          minWidth: 28,
          width: 28,
          height: 24,
          justifyContent: 'center',
          alignItems: 'center',
          color: isActive ? 'primary.main' : '#475569'
        }}>
          {getCategoryIcon(category)}
        </StyledListItemIcon>
        {isSidebarOpen && (
          <>
            <ListItemText
              primary={isSearching ? highlightSearchMatch(label, searchQuery) : label}
              primaryTypographyProps={{
                variant: 'body2',
                fontWeight: isActive ? 700 : 600,
                fontSize: '0.78rem',
                whiteSpace: 'nowrap',
                color: isActive ? 'primary.main' : '#1e293b'
              }}
            />
            <DragIndicatorIcon sx={{
              fontSize: 14,
              color: '#94a3b8',
              opacity: 0,
              mr: 0.5,
              transition: 'opacity 0.15s ease',
              '.MuiListItemButton-root:hover &': { opacity: 0.7 }
            }} />
            <ExpandMore sx={{
              fontSize: 18,
              color: isOpen ? 'primary.main' : '#64748b',
              transform: isOpen ? 'rotate(180deg)' : 'rotate(0deg)',
              transition: 'transform 0.22s ease'
            }} />
          </>
        )}
      </StyledListItemButton>
    );

    return (
      <List sx={{ py: 0 }}>
        <StyledListItem disablePadding>
          {isSidebarOpen ? sectionButton : (
            <Tooltip title={label} placement="right">{sectionButton}</Tooltip>
          )}
        </StyledListItem>
        <Collapse
          in={isSidebarOpen && isOpen}
          timeout="auto"
          unmountOnExit
          onEntered={(node) => {
            node?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          }}
        >
          <List disablePadding sx={{
            ml: 1.25,
            mr: 0.5,
            my: 0.15,
            pl: 0.5,
            borderLeft: '1.5px solid rgba(226, 232, 240, 0.9)',
            '& .MuiListItemButton-root': { minHeight: 32, width: '100%', mx: 0, py: '2px', borderRadius: '0 6px 6px 0' }
          }}>
            {items.map(item => (
              <StyledListItem key={item.id} disablePadding>
                {renderMenuItem(item, isSidebarOpen)}
              </StyledListItem>
            ))}
          </List>
        </Collapse>
      </List>
    );
  };


  const normalizeConsolidatedCategory = (rawCat) => {
    const key = String(rawCat || '').trim().toLowerCase();
    if (!key || key === 'main' || key === 'dashboard' || key === 'home') return 'main';
    if (['work', 'tasks', 'task', 'projects', 'project', 'attendance', 'leaves'].includes(key)) return 'work';
    if (['communication', 'meetings', 'meeting', 'chat', 'messages'].includes(key)) return 'communication';
    if (['clients', 'client', 'client portal'].includes(key)) return 'clients';
    if (['payroll', 'salary'].includes(key)) return 'payroll';
    if (['crm', 'admin crm'].includes(key)) return 'crm';
    if (['admin-telecaller', 'telecaller', 'admin telecaller'].includes(key)) return 'admin-telecaller';
    if (['admin', 'administration', 'settings', 'setting'].includes(key)) return 'admin';
    return rawCat;
  };

  const getWebsiteCategory = (item) => {
    const id = String(item?.id || '').toLowerCase();
    const name = String(item?.name || '').toLowerCase();

    // Main
    if (id === 'dashboard' || name === 'dashboard') return 'main';
    if (id === 'alerts' || name === 'alerts' || name === 'notifications' || id === 'notifications') return 'main';

    // Work (includes Tasks & Projects)
    if (id === 'attendance' || name === 'attendance') return 'work';
    if (id === 'my-leaves' || name === 'my leaves') return 'work';
    if (id === 'my-assets' || name === 'my assets') return 'work';
    if (id === 'create-task' || id === 'task-management' || name === 'create task' || name === 'task management') return 'work';
    if (id === 'project' || name === 'project' || name === 'projects') return 'work';

    // Communication (includes Meetings)
    if (id === 'chat' || name === 'chat') return 'communication';
    if (id === 'employee-meeting' || id === 'meeting' || name === 'employee meeting' || name === 'meeting') return 'communication';
    if (id === 'client-meeting' || name === 'client meeting') return 'communication';

    // Clients
    if (item?.category === 'clients' || String(item?.path || '').toLowerCase().includes('/client')) return 'clients';

    // Administration (merges Admin, Settings, and Administration into a single unified section)
    if (id === 'create-user' || name === 'create user') return 'admin';
    if (id === 'register-request' || name === 'register request') return 'admin';
    if (id === 'employee-details' || id === 'emp-details' || name === 'employee details') return 'admin';
    if (id === 'admin-projects' || id === 'adminproject' || name === 'admin projects') return 'admin';
    if (id === 'manage-groups' || name === 'manage groups') return 'admin';
    if (id === 'profile' || name === 'profile' || name === 'my profile') return 'admin';
    if (id === 'change-password' || name === 'change password') return 'admin';
    if (id === 'logout' || name === 'logout') return 'admin';

    // Payroll
    if (isPayrollItem(item)) return 'payroll';

    return normalizeConsolidatedCategory(item.category || 'main');
  };

  const groupedItems = useMemo(() => {
    const groups = {};
    // Consolidated top-level navigation (at most 8 groups total including CRM & Telecaller, with Clients near the top)
    const categoryOrder = ['main', 'work', 'clients', 'communication', 'payroll', 'admin', 'crm', 'admin-telecaller'];
    // Keep CRM sections below ordinary and custom sidebar sections.
    const crmSectionOrder = category => category === 'crm' ? 1 : category === 'admin-telecaller' ? 2 : 0;
    const customRanges = sidebarConfig && Array.isArray(sidebarConfig.ranges) ? sidebarConfig.ranges : [];
    const hasCustomRanges = customRanges.length > 0;
    const customHeadingByNormalizedName = new Map(
      customRanges
        .map(range => String(range?.heading || '').trim())
        .filter(Boolean)
        .map(heading => [heading.toLowerCase(), heading])
    );

    menuItems.forEach(item => {
      let category = String(item.path || '').toLowerCase().startsWith('/ciisuser/telecaller/')
        ? 'admin-telecaller'
        : String(item.path || '').toLowerCase().startsWith('/ciisuser/crm/')
          ? 'crm'
          : isPayrollItem(item)
            ? 'payroll'
            : '';
      if (!category && hasCustomRanges && Number.isFinite(Number(item.order))) {
        const orderVal = Number(item.order);
        const matchedRange = customRanges.find(r => orderVal >= r.min && orderVal <= r.max);
        if (matchedRange) {
          category = normalizeConsolidatedCategory(matchedRange.heading);
        }
      }

      if (!category) {
        category = getWebsiteCategory(item);
      } else {
        category = normalizeConsolidatedCategory(category);
      }

      // Keep default categories with the matching custom heading in one
      // section, except admin/settings/administration which always unify under 'admin' ('Administration').
      if (category !== 'admin') {
        category = customHeadingByNormalizedName.get(String(category).trim().toLowerCase()) || category;
      }

      if (!groups[category]) {
        groups[category] = [];
      }
      groups[category].push({
        ...item,
        category
      });
    });

    Object.values(groups).forEach(items => {
      items.sort((a, b) => {
        const isDashboardA = a.id === 'dashboard' || a.name?.toLowerCase() === 'dashboard';
        const isDashboardB = b.id === 'dashboard' || b.name?.toLowerCase() === 'dashboard';

        if (isDashboardA !== isDashboardB) {
          return isDashboardA ? -1 : 1;
        }

        return (a.order ?? 99) - (b.order ?? 99);
      });
    });

    return Object.fromEntries(
      Object.entries(groups).sort(([categoryA], [categoryB]) => {
        const sectionDifference = crmSectionOrder(categoryA) - crmSectionOrder(categoryB);
        if (sectionDifference) return sectionDifference;
        const normA = normalizeConsolidatedCategory(categoryA);
        const normB = normalizeConsolidatedCategory(categoryB);
        const indexA = categoryOrder.indexOf(normA);
        const indexB = categoryOrder.indexOf(normB);
        const orderA = indexA === -1 ? 99 : indexA;
        const orderB = indexB === -1 ? 99 : indexB;
        return orderA - orderB;
      })
    );
  }, [menuItems, sidebarConfig]);

  const [customSectionOrder, setCustomSectionOrder] = useState(() => {
    try {
      const saved = accountStorage.getItem(`ciis_custom_section_order_${userId || 'default'}`);
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  const [draggedCategory, setDraggedCategory] = useState(null);
  const [dragOverCategory, setDragOverCategory] = useState(null);
  const [dropPosition, setDropPosition] = useState('after');
  const scrollContainerRef = useRef(null);
  const scrollSpeedRef = useRef(0);
  const isAutoScrollingRef = useRef(false);

  useEffect(() => {
    if (!userId) return;
    try {
      const saved = accountStorage.getItem(`ciis_custom_section_order_${userId}`);
      if (saved) {
        setCustomSectionOrder(JSON.parse(saved));
      }
    } catch {
      // ignore
    }
  }, [userId]);

  const orderedCategories = useMemo(() => {
    const available = Object.keys(groupedItems);
    if (!customSectionOrder || !Array.isArray(customSectionOrder) || customSectionOrder.length === 0) {
      return available;
    }
    const orderMap = new Map(customSectionOrder.map((cat, idx) => [cat, idx]));
    return [...available].sort((a, b) => {
      const posA = orderMap.has(a) ? orderMap.get(a) : 999;
      const posB = orderMap.has(b) ? orderMap.get(b) : 999;
      if (posA !== posB) return posA - posB;
      return available.indexOf(a) - available.indexOf(b);
    });
  }, [groupedItems, customSectionOrder]);

  const filteredGroupedItems = useMemo(() => {
    if (!isSearching) return groupedItems;
    const tokens = searchQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!tokens.length) return groupedItems;

    const result = {};
    Object.entries(groupedItems).forEach(([category, items]) => {
      const lowerCat = String(category || '').trim().toLowerCase();
      const label = String(categoryLabels[lowerCat] || categoryLabels[category] || category || '').toLowerCase();
      const categoryMatched = tokens.every(token => label.includes(token));

      const matchedItems = items.filter(item => {
        if (categoryMatched) return true;
        return doesItemMatchTokens(item, tokens, label);
      });

      if (matchedItems.length > 0) {
        result[category] = matchedItems;
      }
    });

    return result;
  }, [groupedItems, isSearching, searchQuery]);

  const displayedCategories = useMemo(() => {
    if (!isSearching) return orderedCategories;
    return orderedCategories.filter(cat => filteredGroupedItems[cat] && filteredGroupedItems[cat].length > 0);
  }, [orderedCategories, filteredGroupedItems, isSearching]);

  const flattenedMatchedItems = useMemo(() => {
    if (!isSearching) return [];
    const items = [];
    displayedCategories.forEach(category => {
      const catItems = filteredGroupedItems[category] || [];
      catItems.forEach(item => {
        items.push(item);
      });
    });
    return items;
  }, [isSearching, displayedCategories, filteredGroupedItems]);

  const clientFilteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return menuItems;
    return menuItems.filter(item => {
      const name = String(item.name || item.text || item.title || '').toLowerCase();
      const path = String(item.path || '').toLowerCase();
      return name.includes(q) || path.includes(q);
    });
  }, [menuItems, searchQuery]);

  useEffect(() => {
    if (!draggedCategory) {
      isAutoScrollingRef.current = false;
      scrollSpeedRef.current = 0;
      return;
    }

    const startAutoScroll = () => {
      if (isAutoScrollingRef.current) return;
      isAutoScrollingRef.current = true;

      const loop = () => {
        if (!isAutoScrollingRef.current || !scrollContainerRef.current) {
          isAutoScrollingRef.current = false;
          return;
        }
        if (scrollSpeedRef.current !== 0) {
          scrollContainerRef.current.scrollTop += scrollSpeedRef.current;
        }
        requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);
    };

    const handleWindowDragOver = (e) => {
      const container = scrollContainerRef.current;
      if (!container) return;

      const rect = container.getBoundingClientRect();
      const clientX = e.clientX;
      const clientY = e.clientY;

      // Only auto-scroll when cursor is within the sidebar horizontal boundaries
      if (clientX < rect.left - 20 || clientX > rect.right + 20) {
        scrollSpeedRef.current = 0;
        return;
      }

      const threshold = 100;
      const maxSpeed = 16;

      if (clientY < rect.top + threshold && clientY >= rect.top - 50) {
        // Dragging near top edge -> scroll up
        const dist = (rect.top + threshold) - clientY;
        const speedRatio = Math.min(Math.max(dist / threshold, 0.25), 1);
        scrollSpeedRef.current = -Math.round(speedRatio * maxSpeed);
        startAutoScroll();
      } else if (clientY > rect.bottom - threshold && clientY <= rect.bottom + 120) {
        // Dragging near bottom edge -> scroll down
        const dist = clientY - (rect.bottom - threshold);
        const speedRatio = Math.min(Math.max(dist / threshold, 0.25), 1);
        scrollSpeedRef.current = Math.round(speedRatio * maxSpeed);
        startAutoScroll();

        // If dragged down towards the bottom past sections, target last section
        if (orderedCategories.length > 0) {
          const lastCat = orderedCategories[orderedCategories.length - 1];
          if (lastCat && lastCat !== draggedCategory) {
            setDragOverCategory(lastCat);
            setDropPosition('after');
          }
        }
      } else {
        scrollSpeedRef.current = 0;
      }
    };

    const handleWindowDragEnd = () => {
      isAutoScrollingRef.current = false;
      scrollSpeedRef.current = 0;
    };

    window.addEventListener('dragover', handleWindowDragOver);
    window.addEventListener('dragend', handleWindowDragEnd);
    window.addEventListener('drop', handleWindowDragEnd);

    return () => {
      isAutoScrollingRef.current = false;
      scrollSpeedRef.current = 0;
      window.removeEventListener('dragover', handleWindowDragOver);
      window.removeEventListener('dragend', handleWindowDragEnd);
      window.removeEventListener('drop', handleWindowDragEnd);
    };
  }, [draggedCategory, orderedCategories]);

  const handleDragStart = (e, category) => {
    if (!isSidebarOpen) return;
    setDraggedCategory(category);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', category);
  };

  const handleDragOver = (e, category) => {
    if (!draggedCategory || draggedCategory === category) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';

    const rect = e.currentTarget.getBoundingClientRect();
    const midY = rect.top + rect.height / 2;
    const isAbove = e.clientY < midY;

    setDragOverCategory(category);
    setDropPosition(isAbove ? 'before' : 'after');
  };

  const handleDragLeave = () => {
    // Drag leave is managed at container level to prevent flickering when hovering over drop slots
  };

  const handleDrop = (e, targetCategory) => {
    e.preventDefault();
    isAutoScrollingRef.current = false;
    scrollSpeedRef.current = 0;
    if (!draggedCategory || draggedCategory === targetCategory) {
      setDraggedCategory(null);
      setDragOverCategory(null);
      return;
    }

    const currentOrder = [...orderedCategories];
    const fromIndex = currentOrder.indexOf(draggedCategory);
    if (fromIndex === -1) return;

    currentOrder.splice(fromIndex, 1);
    const toIndex = currentOrder.indexOf(targetCategory);
    const insertIndex = dropPosition === 'before' ? toIndex : toIndex + 1;
    currentOrder.splice(insertIndex, 0, draggedCategory);

    setCustomSectionOrder(currentOrder);
    try {
      accountStorage.setItem(`ciis_custom_section_order_${userId || 'default'}`, JSON.stringify(currentOrder));
    } catch (err) {
      console.warn('Could not save custom sidebar section order:', err);
    }

    setDraggedCategory(null);
    setDragOverCategory(null);
  };

  const handleDragEnd = () => {
    isAutoScrollingRef.current = false;
    scrollSpeedRef.current = 0;
    setDraggedCategory(null);
    setDragOverCategory(null);
  };

  useEffect(() => {
    if (isCrmPath(location.pathname)) {
      setAdminCrmDropdownOpen(true);
      setAdminTelecallerDropdownOpen(false);
      setPayrollDropdownOpen(false);
      setOpenSections(new Set());
      return;
    }
    if (isTelecallerPath(location.pathname)) {
      setAdminTelecallerDropdownOpen(true);
      setAdminCrmDropdownOpen(false);
      setPayrollDropdownOpen(false);
      setOpenSections(new Set());
      return;
    }
    if (isPayrollPath(location.pathname)) {
      setPayrollDropdownOpen(true);
      setAdminCrmDropdownOpen(false);
      setAdminTelecallerDropdownOpen(false);
      setOpenSections(new Set());
      return;
    }

    const matchedEntry = Object.entries(groupedItems).find(([cat, items]) =>
      items.some(item => item.path === location.pathname || (item.path && location.pathname.startsWith(item.path)))
    );

    if (matchedEntry) {
      const [matchedCat] = matchedEntry;
      setOpenSections(prev => {
        if (prev.has(matchedCat) && prev.size === 1) return prev;
        return new Set([matchedCat]);
      });
      setAdminCrmDropdownOpen(false);
      setAdminTelecallerDropdownOpen(false);
      setPayrollDropdownOpen(false);
    }
  }, [location.pathname, groupedItems]);

  const toggleSection = (category) => {
    setOpenSections(prev => {
      if (prev.has(category)) {
        return new Set();
      }
      return new Set([category]);
    });
    setAdminCrmDropdownOpen(false);
    setAdminTelecallerDropdownOpen(false);
    setPayrollDropdownOpen(false);
  };


  const Container = isMobile ? MobileSidebarContainer : SidebarContainer;


  if (loading) {
    return (
      <Container
        sx={!isMobile ? {
          width: isSidebarOpen ? drawerWidthOpen : drawerWidthClosed,
        } : undefined}
      >
        <Box sx={{
          p: 2,
          textAlign: 'center',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          height: '100%'
        }}>
          <CircularProgress size={24} sx={{ mb: 2 }} />
          <Typography variant="body2" color="text.secondary">
            Loading menu...
          </Typography>
        </Box>
      </Container>
    );
  }


  if (error && !sidebarConfig && !isSuperAdminWithManagement && !isClientUser) {
    return (
      <Container
        sx={!isMobile ? {
          width: isSidebarOpen ? drawerWidthOpen : drawerWidthClosed,
        } : undefined}
      >
        <Box sx={{ p: 2 }}>
          <Alert
            severity="error"
            sx={{ mb: 2 }}
            action={
              <Button color="inherit" size="small" onClick={handleRetry}>
                Retry
              </Button>
            }
          >
            {error}
          </Alert>
          <Typography variant="body2" color="text.secondary" sx={{ textAlign: 'center' }}>
            Using default navigation
          </Typography>
        </Box>
      </Container>
    );
  }

  const renderClientCompanySwitcher = () => {
    if (!isClientUser || clientCompanies.length === 0) return null;

    const selectedCompany = clientCompanies.find(item => (
      String(item?._id || item?.id || "") === String(selectedClientCompanyId || "")
    )) || clientCompanies[0];

    const currentName = getClientDisplayName(selectedCompany);
    const initial = currentName.trim().charAt(0).toUpperCase() || 'C';
    const logo = selectedCompany?.companyLogo || selectedCompany?.logo || selectedCompany?.logoUrl;
    const servicesCount = getClientServices(selectedCompany).length;

    if (!isSidebarOpen) {
      return (
        <Tooltip title={`Active Company: ${currentName}`} placement="right">
          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              py: 1,
              borderBottom: '1px solid rgba(0, 0, 0, 0.06)'
            }}
          >
            <Box
              sx={{
                width: 34,
                height: 34,
                borderRadius: '9px',
                background: 'linear-gradient(135deg, #3b82f6 0%, #1d4ed8 100%)',
                color: '#ffffff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 700,
                fontSize: '0.88rem',
                boxShadow: '0 2px 5px rgba(37, 99, 235, 0.25)'
              }}
            >
              {initial}
            </Box>
          </Box>
        </Tooltip>
      );
    }

    return (
      <Box sx={{ p: '8px 10px', borderBottom: '1px solid rgba(0, 0, 0, 0.06)' }}>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 0.5, px: 0.5 }}>
          <Typography
            variant="caption"
            sx={{
              fontSize: '0.67rem',
              fontWeight: 700,
              color: '#64748b',
              textTransform: 'uppercase',
              letterSpacing: '0.04em'
            }}
          >
            Connected Company
          </Typography>
          {clientCompanies.length > 1 && (
            <Box
              component="span"
              sx={{
                bgcolor: '#eff6ff',
                color: '#2563eb',
                px: 0.75,
                py: 0.1,
                borderRadius: '999px',
                fontSize: '0.64rem',
                fontWeight: 800,
                border: '1px solid #bfdbfe'
              }}
            >
              {clientCompanies.length} Connected
            </Box>
          )}
        </Box>

        <Box
          onClick={() => clientCompanies.length > 1 && setClientCompanyDropdownOpen(open => !open)}
          sx={{
            display: 'flex',
            alignItems: 'center',
            gap: 1,
            p: '7px 9px',
            borderRadius: '9px',
            bgcolor: clientCompanyDropdownOpen ? '#eff6ff' : '#ffffff',
            border: '1.5px solid',
            borderColor: clientCompanyDropdownOpen ? '#93c5fd' : '#e2e8f0',
            cursor: clientCompanies.length > 1 ? 'pointer' : 'default',
            transition: 'all 0.18s ease',
            boxShadow: '0 1px 3px rgba(15, 23, 42, 0.03)',
            '&:hover': clientCompanies.length > 1 ? {
              bgcolor: '#f8fafc',
              borderColor: '#cbd5e1',
              boxShadow: '0 2px 6px rgba(15, 23, 42, 0.06)'
            } : {}
          }}
        >
          <Box
            sx={{
              width: 32,
              height: 32,
              borderRadius: '8px',
              background: 'linear-gradient(135deg, #3b82f6 0%, #2563eb 100%)',
              color: '#ffffff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontWeight: 800,
              fontSize: '0.88rem',
              flexShrink: 0,
              overflow: 'hidden'
            }}
          >
            {logo ? (
              <img
                src={logo}
                alt=""
                style={{ width: '100%', height: '100%', objectFit: 'contain' }}
                onError={(e) => { e.target.style.display = 'none'; }}
              />
            ) : initial}
          </Box>

          <Box sx={{ minWidth: 0, flex: 1 }}>
            <Typography
              variant="body2"
              sx={{
                fontWeight: 700,
                fontSize: '0.84rem',
                color: '#0f172a',
                lineHeight: 1.25,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap'
              }}
            >
              {currentName}
            </Typography>
            <Typography
              variant="caption"
              sx={{
                fontSize: '0.69rem',
                color: '#64748b',
                display: 'block',
                lineHeight: 1.2,
                mt: 0.2
              }}
            >
              {servicesCount} services · Active
            </Typography>
          </Box>

          {clientCompanies.length > 1 && (
            <Box
              sx={{
                color: '#64748b',
                display: 'flex',
                alignItems: 'center',
                transform: clientCompanyDropdownOpen ? 'rotate(180deg)' : 'rotate(0deg)',
                transition: 'transform 0.2s ease'
              }}
            >
              <ExpandMore sx={{ fontSize: 18 }} />
            </Box>
          )}
        </Box>

        <Collapse in={clientCompanyDropdownOpen && clientCompanies.length > 1} timeout={200} unmountOnExit>
          <Box
            sx={{
              mt: 0.75,
              borderRadius: '9px',
              border: '1px solid #e2e8f0',
              bgcolor: '#ffffff',
              boxShadow: '0 4px 14px rgba(15, 23, 42, 0.08)',
              overflow: 'hidden',
              maxHeight: 220,
              overflowY: 'auto'
            }}
          >
            {clientCompanies.map((item, idx) => {
              const id = String(item?._id || item?.id || idx);
              const isSelected = String(item?._id || item?.id || "") === String(selectedClientCompanyId || "");
              const name = getClientDisplayName(item);
              const itemInitial = name.trim().charAt(0).toUpperCase() || 'C';
              const itemLogo = item?.companyLogo || item?.logo || item?.logoUrl;
              const itemServices = getClientServices(item).length;

              return (
                <Box
                  key={id}
                  onClick={() => handleClientCompanySwitch(item)}
                  sx={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 1,
                    p: '8px 10px',
                    cursor: 'pointer',
                    bgcolor: isSelected ? '#f0fdf4' : 'transparent',
                    borderLeft: isSelected ? '3px solid #16a34a' : '3px solid transparent',
                    borderBottom: idx < clientCompanies.length - 1 ? '1px solid #f1f5f9' : 'none',
                    transition: 'all 0.15s ease',
                    '&:hover': {
                      bgcolor: isSelected ? '#f0fdf4' : '#f8fafc'
                    }
                  }}
                >
                  <Box
                    sx={{
                      width: 26,
                      height: 26,
                      borderRadius: '6px',
                      background: isSelected
                        ? 'linear-gradient(135deg, #10b981 0%, #059669 100%)'
                        : 'linear-gradient(135deg, #64748b 0%, #475569 100%)',
                      color: '#ffffff',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontWeight: 700,
                      fontSize: '0.75rem',
                      flexShrink: 0
                    }}
                  >
                    {itemLogo ? (
                      <img
                        src={itemLogo}
                        alt=""
                        style={{ width: '100%', height: '100%', objectFit: 'contain' }}
                        onError={(e) => { e.target.style.display = 'none'; }}
                      />
                    ) : itemInitial}
                  </Box>

                  <Box sx={{ minWidth: 0, flex: 1 }}>
                    <Typography
                      variant="body2"
                      sx={{
                        fontWeight: isSelected ? 700 : 500,
                        fontSize: '0.8rem',
                        color: isSelected ? '#15803d' : '#1e293b',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap'
                      }}
                    >
                      {name}
                    </Typography>
                    <Typography variant="caption" sx={{ fontSize: '0.68rem', color: '#64748b' }}>
                      {itemServices} services
                    </Typography>
                  </Box>

                  {isSelected && (
                    <Box
                      component="span"
                      sx={{
                        fontSize: '0.62rem',
                        fontWeight: 700,
                        color: '#16a34a',
                        bgcolor: '#dcfce7',
                        px: 0.75,
                        py: 0.15,
                        borderRadius: '4px'
                      }}
                    >
                      Active
                    </Box>
                  )}
                </Box>
              );
            })}
          </Box>
        </Collapse>
      </Box>
    );
  };

  if (isClientUser) {
    void 0;

    return (
      <Container
        ref={sidebarRef}
        onMouseEnter={isMobile ? undefined : handleMouseEnter}
        onMouseLeave={isMobile ? undefined : handleMouseLeave}
        sx={!isMobile ? {
          width: isSidebarOpen ? drawerWidthOpen : drawerWidthClosed,
        } : undefined}
      >
        {/* Scrollable Container */}
        <Box sx={{
          flex: 1,
          minHeight: 0,
          overflowY: 'auto',
          overflowX: 'hidden',
          scrollbarWidth: 'none',
          msOverflowStyle: 'none',
          '&::-webkit-scrollbar': {
            display: 'none',
            width: 0,
            height: 0,
          },
        }}>
          <Collapse in={isSidebarOpen} timeout={250}>
            <Box sx={{ p: 1.25, borderBottom: '1px solid rgba(0, 0, 0, 0.06)' }}>
              <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 0.75 }}>
                <Box sx={{ minWidth: 0 }}>
                  <Typography variant="subtitle2" fontWeight={600} noWrap>
                    {userData?.name || 'Client User'}
                  </Typography>
                  <Typography variant="caption" color="text.secondary" noWrap>
                    Client Portal
                  </Typography>
                  {(companyData?.companyName || userData?.companyName || userData?.companyDetails?.companyName) && (
                    <Typography
                      variant="caption"
                      display="block"
                      color="text.secondary"
                      sx={{
                        fontSize: '0.7rem',
                        fontWeight: 500,
                        mt: 0.5,
                        opacity: 0.8,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        display: '-webkit-box',
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: 'vertical',
                        whiteSpace: 'normal',
                      }}
                    >
                      {companyData?.companyName || userData?.companyName || userData?.companyDetails?.companyName}
                    </Typography>
                  )}
                </Box>
                <Tooltip title="My Profile">
                  <Button
                    size="small"
                    onClick={() => handleNavigate('/client/account-settings')}
                    startIcon={<UserCheck size={16} strokeWidth={1.9} />}
                    sx={{
                      flex: '0 0 auto',
                      minWidth: 86,
                      height: 32,
                      px: 1,
                      borderRadius: 2,
                      textTransform: 'none',
                      fontSize: '0.72rem',
                      fontWeight: 700,
                      color: 'primary.main',
                      backgroundColor: 'action.hover',
                      border: '1px solid rgba(226, 232, 240, 0.8)',
                      '& .MuiButton-startIcon': {
                        mr: 0.5,
                      },
                      '&:hover': {
                        backgroundColor: 'primary.light',
                        color: 'primary.contrastText',
                      },
                    }}
                  >
                    Profile
                  </Button>
                </Tooltip>
              </Box>
            </Box>
          </Collapse>
          {renderClientCompanySwitcher()}
          <List sx={{ py: 0 }}>
            {menuItems.map((item) => (
              <StyledListItem key={item.id} disablePadding>
                {renderMenuItem(item, isSidebarOpen)}
              </StyledListItem>
            ))}
          </List>
        </Box>

        <Box sx={{
          width: '100%',
          p: isSidebarOpen ? '6px 10px' : '6px 0',
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          borderTop: '1px solid rgba(0, 0, 0, 0.06)',
          transition: 'padding 0.2s ease',
          boxSizing: 'border-box'
        }}>
          <Tooltip title={!isSidebarOpen ? "Logout" : ""} placement="right" disableHoverListener={isSidebarOpen}>
            <StyledListItemButton
              onClick={handleLogout}
              isCollapsed={!isSidebarOpen}
              aria-label="Logout"
              sx={{
                color: 'error.main',
                justifyContent: isSidebarOpen ? 'flex-start' : 'center',
                alignItems: 'center',
                width: isSidebarOpen ? '100%' : 36,
                height: 34,
                minHeight: 34,
                p: isSidebarOpen ? '5px 10px' : 0,
                m: isSidebarOpen ? 0 : '0 auto',
                borderRadius: '8px',
                borderLeft: '1px solid transparent',
                '&:hover': {
                  backgroundColor: 'rgba(239, 68, 68, 0.08)',
                  color: 'error.dark',
                  borderLeft: '1px solid transparent'
                }
              }}
            >
              <StyledListItemIcon sx={{
                color: 'inherit',
                m: isSidebarOpen ? undefined : '0 auto',
                mr: isSidebarOpen ? 1.25 : 0,
                minWidth: 28,
                width: 28,
                height: 24,
                display: 'inline-flex',
                justifyContent: 'center',
                alignItems: 'center',
                transition: 'all 0.2s ease'
              }}>
                <LogOut size={20} strokeWidth={1.9} />
              </StyledListItemIcon>
              {isSidebarOpen && (
                <ListItemText
                  primary="Logout"
                  sx={{
                    minWidth: 0,
                    my: 0,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                  primaryTypographyProps={{
                    variant: 'body2',
                    fontWeight: 600
                  }}
                />
              )}
            </StyledListItemButton>
          </Tooltip>
        </Box>
      </Container>
    );
  }


  if (menuItems.length === 0 && !loading) {
    return (
      <Container
        sx={!isMobile ? {
          width: isSidebarOpen ? drawerWidthOpen : drawerWidthClosed,
        } : undefined}
      >
        <Box sx={{
          p: 2,
          textAlign: 'center',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          height: '100%'
        }}>
          <Typography variant="body2" color="text.secondary">
            No menu items available
          </Typography>
        </Box>
      </Container>
    );
  }


  const renderCategoryHeading = (category) => {
    if (String(category || '').trim().toLowerCase() === 'main') {
      return null;
    }

    return (
      <Divider
        key={`divider-${category}`}
        sx={{
          my: 0.2,
          mx: isSidebarOpen ? 1 : 0.75,
          borderColor: 'rgba(226, 232, 240, 0.65)'
        }}
      />
    );
  };

  const renderDropSlot = (targetCategory) => (
    <Box
      onDragOver={(e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
      }}
      onDrop={(e) => handleDrop(e, targetCategory)}
      sx={{
        height: 36,
        mx: isSidebarOpen ? '6px' : '4px',
        my: '4px',
        borderRadius: '8px',
        border: '1.5px dashed #2563eb',
        backgroundColor: (theme) =>
          theme.palette.mode === 'dark' ? 'rgba(37, 99, 235, 0.16)' : 'rgba(37, 99, 235, 0.08)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 0.8,
        transition: 'all 0.15s ease-out',
        animation: 'dropSlotIn 0.18s ease-out',
        '@keyframes dropSlotIn': {
          from: { height: 0, opacity: 0, transform: 'scale(0.97)' },
          to: { height: 36, opacity: 1, transform: 'scale(1)' },
        },
      }}
    >
      <Box sx={{ width: 5, height: 5, borderRadius: '50%', bgcolor: '#2563eb', opacity: 0.8 }} />
      <Typography
        sx={{
          fontSize: '0.68rem',
          fontWeight: 700,
          color: '#2563eb',
          letterSpacing: '0.04em',
          textTransform: 'uppercase',
          userSelect: 'none',
        }}
      >
        Drop Section Here
      </Typography>
      <Box sx={{ width: 5, height: 5, borderRadius: '50%', bgcolor: '#2563eb', opacity: 0.8 }} />
    </Box>
  );

  const renderSearchInput = () => {
    if (!isSidebarOpen) {
      return null;
    }

    return (
      <Box
        sx={{
          position: 'sticky',
          top: 0,
          zIndex: 10,
          px: 1.5,
          pt: 1.1,
          pb: 0.9,
          bgcolor: '#ffffff',
          borderBottom: isSearching ? '1px solid rgba(226, 232, 240, 0.85)' : '1px solid transparent',
          boxShadow: isSearching ? '0 2px 8px -2px rgba(15, 23, 42, 0.06)' : 'none',
          transition: 'border-color 0.18s ease, box-shadow 0.18s ease',
        }}
      >
        <Box
          sx={{
            position: 'relative',
            display: 'flex',
            alignItems: 'center',
            bgcolor: '#f8fafc',
            border: '1px solid',
            borderColor: searchQuery ? '#2563eb' : 'rgba(226, 232, 240, 0.95)',
            borderRadius: '8px',
            px: 1,
            height: 35,
            transition: 'all 0.18s ease',
            boxShadow: searchQuery ? '0 0 0 2px rgba(37, 99, 235, 0.12)' : 'none',
            '&:focus-within': {
              borderColor: '#2563eb',
              bgcolor: '#ffffff',
              boxShadow: '0 0 0 2px rgba(37, 99, 235, 0.14)',
            },
            '&:hover': {
              borderColor: searchQuery ? '#2563eb' : 'rgba(203, 213, 225, 0.95)',
              bgcolor: '#ffffff',
            }
          }}
        >
          <Search
            size={15}
            strokeWidth={2}
            style={{
              color: searchQuery ? '#2563eb' : '#94a3b8',
              flexShrink: 0,
              marginRight: 6
            }}
          />
          <InputBase
            inputRef={searchInputRef}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setSearchQuery('');
                setActiveSearchIndex(0);
                e.currentTarget.blur();
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                if (flattenedMatchedItems.length > 0) {
                  setActiveSearchIndex(prev => (prev + 1) % flattenedMatchedItems.length);
                }
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                if (flattenedMatchedItems.length > 0) {
                  setActiveSearchIndex(prev => (prev - 1 + flattenedMatchedItems.length) % flattenedMatchedItems.length);
                }
              } else if (e.key === 'Enter') {
                e.preventDefault();
                if (flattenedMatchedItems.length > 0) {
                  const target = flattenedMatchedItems[activeSearchIndex] || flattenedMatchedItems[0];
                  if (target && target.path && !target.disabled) {
                    handleNavigate(target.path);
                  }
                }
              }
            }}
            placeholder="Search pages..."
            inputProps={{
              'aria-label': 'Search pages',
              role: 'searchbox',
              'aria-autocomplete': 'list'
            }}
            sx={{
              flex: 1,
              fontSize: '0.78rem',
              fontWeight: 500,
              color: '#1e293b',
              '& input': {
                p: 0,
                '&::placeholder': {
                  color: '#94a3b8',
                  opacity: 1,
                  fontSize: '0.78rem'
                }
              }
            }}
          />
          {Boolean(searchQuery) ? (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
              <Box
                sx={{
                  fontSize: '0.64rem',
                  fontWeight: 700,
                  color: flattenedMatchedItems.length > 0 ? '#2563eb' : '#94a3b8',
                  bgcolor: flattenedMatchedItems.length > 0 ? 'rgba(37, 99, 235, 0.08)' : 'rgba(148, 163, 184, 0.1)',
                  px: 0.7,
                  py: 0.1,
                  borderRadius: '999px',
                  whiteSpace: 'nowrap',
                  lineHeight: 1.4,
                  userSelect: 'none'
                }}
              >
                {flattenedMatchedItems.length}
              </Box>
              <IconButton
                size="small"
                onClick={() => {
                  setSearchQuery('');
                  setActiveSearchIndex(0);
                  searchInputRef.current?.focus();
                }}
                sx={{
                  p: '2px',
                  color: '#94a3b8',
                  '&:hover': { color: '#475569', bgcolor: 'rgba(0,0,0,0.04)' }
                }}
                aria-label="Clear search"
              >
                <X size={14} strokeWidth={2.2} />
              </IconButton>
            </Box>
          ) : (
            <Box
              sx={{
                fontSize: '0.63rem',
                fontWeight: 600,
                color: '#94a3b8',
                border: '1px solid #e2e8f0',
                bgcolor: '#f1f5f9',
                px: 0.5,
                py: 0.1,
                borderRadius: '4px',
                whiteSpace: 'nowrap',
                userSelect: 'none',
                letterSpacing: '0.02em',
                lineHeight: 1.3
              }}
            >
              Ctrl K
            </Box>
          )}
        </Box>
      </Box>
    );
  };

  const renderEmptySearchState = () => (
    <Box sx={{
      p: 3,
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      textAlign: 'center',
      gap: 1
    }}>
      <Box sx={{
        width: 40,
        height: 40,
        borderRadius: '10px',
        bgcolor: 'rgba(241, 245, 249, 0.9)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        color: '#94a3b8'
      }}>
        <SearchX size={20} strokeWidth={1.8} />
      </Box>
      <Typography sx={{ fontSize: '0.8rem', fontWeight: 600, color: '#334155' }}>
        No pages found
      </Typography>
      <Typography sx={{ fontSize: '0.72rem', color: '#94a3b8', lineHeight: 1.3, maxWidth: 190, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        No match for "{searchQuery}"
      </Typography>
      <Button
        size="small"
        onClick={() => {
          setSearchQuery('');
          setActiveSearchIndex(0);
          searchInputRef.current?.focus();
        }}
        sx={{
          mt: 0.5,
          fontSize: '0.72rem',
          fontWeight: 600,
          textTransform: 'none',
          color: 'primary.main',
          p: '2px 8px'
        }}
      >
        Clear search
      </Button>
    </Box>
  );

  return (
    <Container
      ref={sidebarRef}
      onMouseEnter={isMobile ? undefined : handleMouseEnter}
      onMouseLeave={isMobile ? undefined : handleMouseLeave}
      sx={!isMobile ? {
        width: isSidebarOpen ? drawerWidthOpen : drawerWidthClosed,
      } : undefined}
    >

      {/* Main Navigation with Scroll */}
      <Box
        ref={scrollContainerRef}
        sx={{
          flex: 1,
          minHeight: 0,
          overflowY: 'auto',
          overflowX: 'hidden',
          pb: 8,
          scrollbarWidth: 'thin',
          scrollbarColor: 'rgba(203, 213, 225, 0.5) transparent',
          '&::-webkit-scrollbar': {
            width: 4,
          },
          '&::-webkit-scrollbar-thumb': {
            backgroundColor: 'rgba(203, 213, 225, 0.5)',
            borderRadius: 2,
          },
        }}
      >
        <Collapse in={isSidebarOpen} timeout={250}>
          <Box sx={{ px: 2, py: 2.25, borderBottom: '1px solid rgba(0, 0, 0, 0.06)' }}>
            <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: 1.35 }}>
              <Box sx={{ minWidth: 0 }}>
                <Typography variant="subtitle1" fontWeight={600} noWrap sx={{ fontSize: '0.875rem', lineHeight: 1.4, color: 'text.primary' }}>
                  {userData?.name || 'User'}
                </Typography>
                <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block', mt: 0.35, textTransform: 'capitalize' }}>
                  {userSubtitle}
                </Typography>
                {(companyData?.companyName || userData?.companyName || userData?.companyDetails?.companyName) && (
                  <Typography
                    variant="caption"
                    display="block"
                    color="text.secondary"
                    sx={{
                      fontSize: '0.7rem',
                      fontWeight: 500,
                      mt: 0.5,
                      opacity: 0.8,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      display: '-webkit-box',
                      WebkitLineClamp: 2,
                      WebkitBoxOrient: 'vertical',
                      whiteSpace: 'normal',
                    }}
                  >
                    {companyData?.companyName || userData?.companyName || userData?.companyDetails?.companyName}
                  </Typography>
                )}
              </Box>
              <Tooltip title="My Profile">
                <Button
                  onClick={() => handleNavigate('/ciisUser/profile')}
                  sx={{
                    flex: '0 0 auto',
                    width: '100%',
                    minWidth: 0,
                    height: 50,
                    px: 1.5,
                    borderRadius: 2.25,
                    textTransform: 'none',
                    fontWeight: 700,
                    color: 'primary.main',
                    background: 'linear-gradient(135deg, #ffffff 0%, #f4f8ff 100%)',
                    border: '1px solid #cfe0ff',
                    boxShadow: '0 5px 14px rgba(37, 99, 235, 0.14)',
                    '&:hover': {
                      background: 'linear-gradient(135deg, #f8fbff 0%, #eaf2ff 100%)',
                      boxShadow: '0 7px 18px rgba(37, 99, 235, 0.2)',
                    },
                  }}
                >
                  <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.45, fontSize: '0.78rem', lineHeight: 1 }}>
                      <UserCheck size={18} strokeWidth={1.9} />
                      <span>Profile</span>
                    </Box>
                    <Divider orientation="vertical" flexItem sx={{ mx: 0.55 }} />
                    <Box sx={{ position: 'relative', width: 34, height: 34, flex: '0 0 34px', display: 'grid', placeItems: 'center' }}>
                      <CircularProgress
                        variant="determinate"
                        value={100}
                        size={34}
                        thickness={4}
                        sx={{ position: 'absolute', color: '#dbe7f8' }}
                      />
                      <CircularProgress
                        variant="determinate"
                        value={profileCompletion}
                        size={34}
                        thickness={4}
                        sx={{ position: 'absolute', color: '#2878db', '& .MuiCircularProgress-circle': { strokeLinecap: 'round' } }}
                      />
                      <Typography component="span" sx={{ color: '#172033', fontSize: '0.62rem', fontWeight: 700 }}>
                        {profileCompletion}%
                      </Typography>
                    </Box>
                  </Box>
                </Button>
              </Tooltip>
            </Box>
          </Box>
        </Collapse>
        {renderClientCompanySwitcher()}
        {renderSearchInput()}
        {isSearching && displayedCategories.length === 0 ? (
          renderEmptySearchState()
        ) : (
          <Box
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget)) {
                setDragOverCategory(null);
              }
            }}
          >
            {displayedCategories.map(category => {
              const isTarget = !searchQuery.trim() && draggedCategory && draggedCategory !== category && dragOverCategory === category;
              const showSlotBefore = isTarget && dropPosition === 'before';
              const showSlotAfter = isTarget && dropPosition === 'after';

              return (
                <React.Fragment key={category}>
                  {showSlotBefore && renderDropSlot(category)}
                  <Box
                    draggable={isSidebarOpen && !searchQuery.trim()}
                    onDragStart={(e) => handleDragStart(e, category)}
                    onDragOver={(e) => handleDragOver(e, category)}
                    onDrop={(e) => handleDrop(e, category)}
                    onDragEnd={handleDragEnd}
                    sx={{
                      position: 'relative',
                      opacity: draggedCategory === category ? 0.35 : 1,
                      transform: draggedCategory === category ? 'scale(0.98)' : 'none',
                      transition: 'opacity 0.18s ease, transform 0.18s ease',
                      cursor: isSidebarOpen && !searchQuery.trim() ? 'grab' : 'default',
                      '&:active': {
                        cursor: isSidebarOpen && !searchQuery.trim() ? 'grabbing' : 'default',
                      },
                    }}
                  >
                    {renderCategoryHeading(category)}

                    {category === 'crm' ? (
                      renderAdminCrmMenu(filteredGroupedItems[category])
                    ) : category === 'admin-telecaller' ? (
                      renderTelecallerMenu(filteredGroupedItems[category])
                    ) : category === 'payroll' ? (
                      renderPayrollMenu(filteredGroupedItems[category])
                    ) : (
                      renderSectionDropdown(category, filteredGroupedItems[category])
                    )}
                  </Box>
                  {showSlotAfter && renderDropSlot(category)}
                </React.Fragment>
              );
            })}
          </Box>
        )}

        {draggedCategory && (
          <Box
            onDragOver={(e) => {
              e.preventDefault();
              e.dataTransfer.dropEffect = 'move';
              if (orderedCategories.length > 0) {
                const lastCat = orderedCategories[orderedCategories.length - 1];
                if (lastCat !== draggedCategory) {
                  setDragOverCategory(lastCat);
                  setDropPosition('after');
                }
              }
            }}
            onDrop={(e) => {
              e.preventDefault();
              if (draggedCategory && orderedCategories.length > 0) {
                const lastCat = orderedCategories[orderedCategories.length - 1];
                handleDrop(e, lastCat);
              }
            }}
            sx={{
              height: 44,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          />
        )}
      </Box>

      <Box
        onDragOver={(e) => {
          if (draggedCategory) {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            if (orderedCategories.length > 0) {
              const lastCat = orderedCategories[orderedCategories.length - 1];
              if (lastCat !== draggedCategory) {
                setDragOverCategory(lastCat);
                setDropPosition('after');
              }
            }
          }
        }}
        onDrop={(e) => {
          if (draggedCategory && orderedCategories.length > 0) {
            const lastCat = orderedCategories[orderedCategories.length - 1];
            handleDrop(e, lastCat);
          }
        }}
        sx={{
          width: '100%',
          p: isSidebarOpen ? '6px 10px' : '6px 0',
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          borderTop: '1px solid rgba(0, 0, 0, 0.06)',
          transition: 'padding 0.2s ease',
          boxSizing: 'border-box'
        }}
      >
        <Tooltip title={!isSidebarOpen ? "Logout" : ""} placement="right" disableHoverListener={isSidebarOpen}>
          <StyledListItemButton
            onClick={handleLogout}
            isCollapsed={!isSidebarOpen}
            aria-label="Logout"
            sx={{
              color: 'error.main',
              justifyContent: isSidebarOpen ? 'flex-start' : 'center',
              alignItems: 'center',
              width: isSidebarOpen ? '100%' : 36,
              height: 34,
              minHeight: 34,
              p: isSidebarOpen ? '5px 10px' : 0,
              m: isSidebarOpen ? 0 : '0 auto',
              borderRadius: '8px',
              borderLeft: '1px solid transparent',
              '&:hover': {
                backgroundColor: 'rgba(239, 68, 68, 0.08)',
                color: 'error.dark',
                borderLeft: '1px solid transparent'
              }
            }}
          >
            <StyledListItemIcon sx={{
              color: 'inherit',
              m: isSidebarOpen ? undefined : '0 auto',
              mr: isSidebarOpen ? 1.25 : 0,
              minWidth: 28,
              width: 28,
              height: 24,
              display: 'inline-flex',
              justifyContent: 'center',
              alignItems: 'center',
              transition: 'all 0.2s ease'
            }}>
              <LogOut size={20} strokeWidth={1.9} />
            </StyledListItemIcon>
            {isSidebarOpen && (
              <ListItemText
                primary="Logout"
                sx={{
                  minWidth: 0,
                  my: 0,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
                primaryTypographyProps={{
                  variant: 'body2',
                  fontWeight: 600
                }}
              />
            )}
          </StyledListItemButton>
        </Tooltip>
      </Box>
    </Container>
  );
};

export default Sidebar;
