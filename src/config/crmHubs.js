export const normalizeHubPath = (path = '') => {
  const value = String(path || '').trim().toLowerCase();
  if (!value) return '';
  const withSlash = value.startsWith('/') ? value : `/${value}`;
  return withSlash.replace(/\/+$/, '') || '/';
};

export const ADMIN_CRM_HUBS = [
  {
    key: 'dashboard',
    id: 'admin-crm-dashboard',
    name: 'Dashboard',
    subtitle: 'Overview of leads, calls, and daily team activity.',
    icon: 'Gauge',
    direct: true,
    tabs: [
      {
        id: 'admin-crm-dashboard',
        label: 'Dashboard',
        path: '/ciisUser/crm/admin/dashboard',
        aliases: ['/ciisUser/crm', '/ciisUser/crm/admin'],
      },
    ],
  },
  {
    key: 'leads',
    id: 'crm-hub-leads',
    name: 'Leads',
    subtitle: 'Search, manage, add, and import leads across your pipeline.',
    icon: 'Target',
    tabs: [
      {
        id: 'admin-crm-all-leads',
        label: 'All Leads',
        path: '/ciisUser/crm/admin/all-leads',
        aliases: ['/ciisUser/crm/leads', '/ciisUser/crm/leads/all', '/ciisUser/crm/all-leads'],
      },
      {
        id: 'admin-crm-lead-overview',
        label: 'Overview',
        path: '/ciisUser/crm/admin/lead-overview',
        aliases: ['/ciisUser/crm/lead-overview', '/ciisUser/crm/leads/overview'],
      },
      {
        id: 'admin-crm-add-lead',
        label: 'Add Lead',
        path: '/ciisUser/crm/admin/add-lead',
        aliases: ['/ciisUser/crm/leads/add', '/ciisUser/crm/add-lead'],
      },
      {
        id: 'admin-crm-import-export-leads',
        label: 'Import / Export',
        path: '/ciisUser/crm/admin/import-export-leads',
        aliases: ['/ciisUser/crm/leads/import', '/ciisUser/crm/import-leads', '/ciisUser/crm/leads/export'],
      },
    ],
  },
  {
    key: 'calls',
    id: 'crm-hub-calls',
    name: 'Calls & Follow-Ups',
    subtitle: 'Monitor calling queues, logs, recordings, and scheduled follow-ups.',
    icon: 'PhoneCall',
    tabs: [
      {
        id: 'admin-crm-call-overview',
        label: 'Overview',
        path: '/ciisUser/crm/admin/call-overview',
        aliases: ['/ciisUser/crm/call-overview', '/ciisUser/crm/calls/overview', '/ciisUser/crm/calls'],
      },
      {
        id: 'admin-crm-assigned-calls',
        label: 'Assigned',
        path: '/ciisUser/crm/admin/assigned-calls',
        aliases: ['/ciisUser/crm/calls/assigned'],
      },
      {
        id: 'admin-crm-todays-calls',
        label: "Today's",
        path: '/ciisUser/crm/admin/todays-calls',
        aliases: ['/ciisUser/crm/todays-calls', '/ciisUser/crm/calls/today', '/ciisUser/todays-calls'],
      },
      {
        id: 'admin-crm-pending-calls',
        label: 'Pending',
        path: '/ciisUser/crm/admin/pending-calls',
        aliases: ['/ciisUser/crm/pending-calls', '/ciisUser/crm/calls/pending'],
      },
      {
        id: 'admin-crm-scheduled-calls',
        label: 'Scheduled',
        path: '/ciisUser/crm/admin/scheduled-calls',
        aliases: ['/ciisUser/crm/scheduled-calls', '/ciisUser/crm/calls/scheduled', '/ciisUser/scheduled-calls'],
      },
      {
        id: 'admin-crm-completed-calls',
        label: 'Completed',
        path: '/ciisUser/crm/admin/completed-calls',
        aliases: ['/ciisUser/crm/completed-calls', '/ciisUser/crm/calls/completed'],
      },
      {
        id: 'admin-crm-converted-calls',
        label: 'Converted',
        path: '/ciisUser/crm/admin/converted-calls',
        aliases: ['/ciisUser/crm/converted-calls', '/ciisUser/crm/calls/converted'],
      },
      {
        id: 'admin-crm-transferred-calls',
        label: 'Transferred',
        path: '/ciisUser/crm/admin/transferred-calls',
        aliases: ['/ciisUser/crm/transferred-calls', '/ciisUser/crm/calls/transferred'],
      },
      {
        id: 'admin-crm-call-history',
        label: 'Call History',
        path: '/ciisUser/crm/admin/call-history',
        aliases: ['/ciisUser/crm/call-history', '/ciisUser/crm/calls/history'],
      },
      {
        id: 'admin-crm-follow-ups',
        label: 'Follow-Ups',
        path: '/ciisUser/crm/admin/follow-ups',
        aliases: ['/ciisUser/crm/follow-ups', '/ciisUser/crm/followups'],
      },
    ],
  },
  {
    key: 'allocations',
    id: 'crm-hub-allocations',
    name: 'Allocations',
    subtitle: 'Assign leads, balance team workload, and track assignment history.',
    icon: 'ListOrdered',
    tabs: [
      {
        id: 'admin-crm-assignments',
        label: 'Overview',
        path: '/ciisUser/crm/admin/assignments',
        aliases: ['/ciisUser/crm/assignments'],
      },
      {
        id: 'admin-crm-assignment-bulk',
        label: 'Bulk Assign',
        path: '/ciisUser/crm/admin/assignment-bulk',
        aliases: ['/ciisUser/crm/assignment-bulk'],
      },
      {
        id: 'admin-crm-workload',
        label: 'Workload',
        path: '/ciisUser/crm/admin/workload',
        aliases: ['/ciisUser/crm/workload'],
      },
      {
        id: 'admin-crm-assignment-history',
        label: 'History',
        path: '/ciisUser/crm/admin/assignment-history',
        aliases: ['/ciisUser/crm/assignment-history'],
      },
    ],
  },
  {
    key: 'reports',
    id: 'crm-hub-reports',
    name: 'Reports',
    subtitle: 'Analyze lead conversion, calling productivity, and team metrics.',
    icon: 'BarChart3',
    tabs: [
      {
        id: 'admin-crm-reports-overview',
        label: 'Overview',
        path: '/ciisUser/crm/reports/overview',
        aliases: ['/ciisUser/crm/reports', '/ciisUser/crm/reports/visits'],
      },
      {
        id: 'admin-crm-reports-leads',
        label: 'Leads',
        path: '/ciisUser/crm/reports/leads',
      },
      {
        id: 'admin-crm-reports-calls',
        label: 'Calls',
        path: '/ciisUser/crm/reports/calls',
      },
      {
        id: 'admin-crm-reports-follow-ups',
        label: 'Follow-Ups',
        path: '/ciisUser/crm/reports/follow-ups',
      },
      {
        id: 'admin-crm-reports-team-performance',
        label: 'Team Performance',
        path: '/ciisUser/crm/reports/team-performance',
        aliases: ['/ciisUser/crm/reports/team'],
      },
      {
        id: 'admin-crm-reports-conversion-funnel',
        label: 'Funnel',
        path: '/ciisUser/crm/reports/conversion-funnel',
        aliases: ['/ciisUser/crm/reports/funnel'],
      },
      {
        id: 'admin-crm-reports-user-activity',
        label: 'User Activity',
        path: '/ciisUser/crm/reports/user-activity',
      },
    ],
  },
  {
    key: 'setup',
    id: 'crm-hub-setup',
    name: 'CRM Setup',
    subtitle: 'Configure lead sources and lead types.',
    icon: 'Settings',
    tabs: [
      {
        id: 'admin-crm-lead-sources',
        label: 'Lead Sources',
        path: '/ciisUser/crm/admin/lead-sources',
        aliases: ['/ciisUser/crm/leads/sources', '/ciisUser/crm/lead-sources'],
      },
      {
        id: 'admin-crm-lead-types',
        label: 'Lead Types',
        path: '/ciisUser/crm/admin/lead-types',
      },
    ],
  },
];

export const TELECALLER_HUBS = [
  {
    key: 'dashboard',
    id: 'tc-hub-dashboard',
    name: 'Dashboard',
    icon: 'Gauge',
    slugs: ['dashboard', 'call-dashboard'],
    tabs: [
      {
        slug: 'dashboard',
        id: 'admin-telecaller-dashboard',
        label: 'Overview',
        path: '/ciisUser/telecaller/dashboard',
      },
      {
        slug: 'call-dashboard',
        id: 'admin-telecaller-call-dashboard',
        label: 'Call Summary',
        path: '/ciisUser/telecaller/call-dashboard',
      },
    ],
  },
  {
    key: 'calling-desk',
    id: 'tc-hub-calling-desk',
    name: 'Calling Desk',
    icon: 'PhoneCall',
    slugs: [
      'assigned-calls',
      'todays-calls',
      'pending-calls',
      'scheduled-calls',
      'completed-calls',
      'converted-leads',
      'call-workspace',
      'lead-detail',
    ],
    tabs: [
      {
        slug: 'assigned-calls',
        id: 'admin-telecaller-assigned-calls',
        label: 'Assigned',
        path: '/ciisUser/telecaller/assigned-calls',
      },
      {
        slug: 'todays-calls',
        id: 'admin-telecaller-todays-calls',
        label: "Today's",
        path: '/ciisUser/telecaller/todays-calls',
      },
      {
        slug: 'pending-calls',
        id: 'admin-telecaller-pending-calls',
        label: 'Pending',
        path: '/ciisUser/telecaller/pending-calls',
      },
      {
        slug: 'scheduled-calls',
        id: 'admin-telecaller-scheduled-calls',
        label: 'Scheduled',
        path: '/ciisUser/telecaller/scheduled-calls',
      },
      {
        slug: 'completed-calls',
        id: 'admin-telecaller-completed-calls',
        label: 'Completed',
        path: '/ciisUser/telecaller/completed-calls',
      },
      {
        slug: 'converted-leads',
        id: 'admin-telecaller-converted-leads',
        label: 'Converted',
        path: '/ciisUser/telecaller/converted-leads',
      },
    ],
  },
  {
    key: 'follow-ups',
    id: 'tc-hub-follow-ups',
    name: 'My Follow-Ups',
    icon: 'CalendarSync',
    slugs: ['follow-ups'],
    tabs: [
      {
        slug: 'follow-ups',
        id: 'admin-telecaller-follow-ups',
        label: 'My Follow-Ups',
        path: '/ciisUser/telecaller/follow-ups',
      },
    ],
  },
  {
    key: 'call-history',
    id: 'tc-hub-call-history',
    name: 'Call History',
    icon: 'History',
    slugs: ['call-history'],
    tabs: [
      {
        slug: 'call-history',
        id: 'admin-telecaller-call-history',
        label: 'Call History',
        path: '/ciisUser/telecaller/call-history',
      },
    ],
  },
];

export const getAdminHubByKey = (key) =>
  ADMIN_CRM_HUBS.find((hub) => hub.key === key) || null;

export const isHubTabActive = (tab, pathname) => {
  const current = normalizeHubPath(pathname);
  if (!current || !tab) return false;
  if (current === normalizeHubPath(tab.path)) return true;
  return Array.isArray(tab.aliases) && tab.aliases.some((alias) => current === normalizeHubPath(alias));
};

export const findAdminHubForPath = (pathname) =>
  ADMIN_CRM_HUBS.find((hub) => hub.tabs.some((tab) => isHubTabActive(tab, pathname))) || null;

export const findTelecallerHubForSlug = (slug) => {
  const normalized = String(slug || '').trim().toLowerCase();
  if (!normalized) return null;
  return TELECALLER_HUBS.find((hub) => hub.slugs.includes(normalized)) || null;
};

// Management screens group real page grants; group labels are never permission IDs.
export const getCrmManagementGroup = (page = {}) => {
  const id = String(page.id || page.pageKey || '').toLowerCase();
  const path = normalizeHubPath(page.path || '').replace(/^\/(?!ciisuser\/)/, '/ciisuser/');
  const adminHub = ADMIN_CRM_HUBS.find(hub => hub.tabs.some(tab =>
    id === tab.id || isHubTabActive(tab, path)
  ));
  if (adminHub) return `Admin CRM · ${adminHub.name}`;
  const telecallerPage = id.startsWith('admin-telecaller-') || path.startsWith('/ciisuser/telecaller/');
  if (!telecallerPage) return '';
  const slug = path.startsWith('/ciisuser/telecaller/')
    ? path.split('/')[3]
    : id.replace(/^admin-telecaller-/, '');
  if (slug === 'call-workspace') return 'Admin Telecaller · Call Workspace';
  if (slug === 'lead-detail') return 'Admin Telecaller · Lead Detail';
  if (slug === 'add-lead') return 'Admin Telecaller · Call Workspace';
  const hub = findTelecallerHubForSlug(slug);
  return hub ? `Admin Telecaller · ${hub.name}` : '';
};
