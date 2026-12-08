// CRM pages are shown to people as hubs (see crmHubs.js), but permissions,
// sidebar configs and company access are still stored per page. These helpers
// let the admin screens show one entry per hub while reading and writing the
// same per-page ids underneath.
import { ADMIN_CRM_HUBS, TELECALLER_HUBS, normalizeHubPath } from './crmHubs';
import { resolveCrmPermissionPath } from './crmPages';

// Telecaller pages that open from inside a hub instead of having a sidebar tab.
const TELECALLER_HUB_EXTRA_SLUGS = {
  'calling-desk': ['add-lead'],
};

const toFullPath = (path) => {
  let value = String(path || '').trim();
  if (!value) return '';
  if (!value.startsWith('/')) value = `/${value}`;
  if (!/^\/ciisuser\//i.test(value)) value = `/ciisUser${value}`;
  return normalizeHubPath(resolveCrmPermissionPath(value));
};

export const CRM_HUB_GROUPS = [
  ...ADMIN_CRM_HUBS.map((hub) => ({
    key: `admin-${hub.key}`,
    hubId: hub.id,
    name: hub.name,
    icon: hub.icon,
    category: 'admin-crm',
    ids: hub.tabs.map((tab) => String(tab.id).toLowerCase()),
    labels: hub.tabs.map((tab) => tab.label),
    paths: hub.tabs
      .flatMap((tab) => [tab.path, ...(Array.isArray(tab.aliases) ? tab.aliases : [])])
      .map(toFullPath),
  })),
  ...TELECALLER_HUBS.map((hub) => {
    const slugs = [...(hub.slugs || []), ...(TELECALLER_HUB_EXTRA_SLUGS[hub.key] || [])];
    return {
      key: `telecaller-${hub.key}`,
      hubId: hub.id,
      name: hub.name,
      icon: hub.icon,
      category: 'admin-telecaller',
      ids: slugs.map((slug) => `admin-telecaller-${slug}`),
      labels: hub.tabs.map((tab) => tab.label),
      paths: slugs.map((slug) => toFullPath(`/ciisUser/telecaller/${slug}`)),
    };
  }),
];

export const findCrmHubGroup = (page) => {
  if (!page) return null;
  const ids = [page.id, page.pageKey]
    .filter(Boolean)
    .map((value) => String(value).toLowerCase());
  const path = toFullPath(page.path);
  return (
    CRM_HUB_GROUPS.find(
      (group) => ids.some((id) => group.ids.includes(id)) || (path && group.paths.includes(path))
    ) || null
  );
};

// Replaces every CRM page in `pages` with one entry for its hub, placed where
// the hub's first page was. Each hub entry keeps its pages in `_members`.
export const collapseToCrmHubs = (pages = [], getId = (page) => page.id) => {
  const result = [];
  const hubEntries = new Map();

  pages.forEach((page) => {
    const group = findCrmHubGroup(page);
    if (!group) {
      result.push(page);
      return;
    }
    if (!hubEntries.has(group.key)) {
      const entry = {
        ...page,
        id: `hub:${group.key}`,
        name: group.name,
        icon: group.icon || page.icon,
        category: page.category || group.category,
        _hub: group,
        _members: [],
        _memberIds: [],
      };
      hubEntries.set(group.key, entry);
      result.push(entry);
    }
    const entry = hubEntries.get(group.key);
    entry._members.push(page);
    entry._memberIds.push(getId(page));
  });

  hubEntries.forEach((entry) => {
    entry.path = entry._hub.labels.join(' · ');
    entry.hubPageCount = entry._members.length;
  });

  // Keep hubs in the same order as the sidebar.
  const slots = result.reduce((list, item, index) => (item._hub ? [...list, index] : list), []);
  const orderedHubs = slots
    .map((index) => result[index])
    .sort((a, b) => CRM_HUB_GROUPS.indexOf(a._hub) - CRM_HUB_GROUPS.indexOf(b._hub));
  slots.forEach((slot, i) => {
    result[slot] = orderedHubs[i];
  });

  return result;
};

// Selection state of an entry from `collapseToCrmHubs`: 'all', 'some' or 'none'.
export const getHubSelectionState = (entry, selectedIds = []) => {
  const ids = entry?._memberIds || [entry?.id];
  const selected = new Set(selectedIds);
  const count = ids.filter((id) => selected.has(id)).length;
  if (!count) return 'none';
  return count === ids.length ? 'all' : 'some';
};

// ---------------------------------------------------------------------------
// Access across a hub: access to any page of a hub counts for every page of it.
// Pages of the old CRM menu were combined into hubs, so someone who could open
// one of them keeps working across the whole hub without anyone re-saving it.
// ---------------------------------------------------------------------------
const PERMISSION_LIST_FIELDS = [
  'viewUsers',
  'editUsers',
  'deleteUsers',
  'approvers',
  'generateUsers',
  'lockUsers',
  'unlockUsers',
];

const recordKey = (value) => {
  if (value && typeof value === 'object') return String(value._id || value.id || value.user || '');
  return String(value || '');
};

const mergeRecordLists = (lists) => {
  const seen = new Map();
  lists.flat().forEach((item) => {
    const key = recordKey(item);
    if (key && !seen.has(key)) seen.set(key, item);
  });
  return [...seen.values()];
};

const scopeKey = (scope) =>
  `${recordKey(scope?.user)}|${String(scope?.accessType || '').toLowerCase()}`;

// Returns `page` with the user lists and scopes of `others` added to it.
export const mergeHubPagePermissions = (page, others = []) => {
  if (!page || !others.length) return page;
  const all = [page, ...others];
  const merged = { ...page };
  PERMISSION_LIST_FIELDS.forEach((field) => {
    if (all.some((item) => Array.isArray(item?.[field]))) {
      merged[field] = mergeRecordLists(all.map((item) => (Array.isArray(item?.[field]) ? item[field] : [])));
    }
  });
  if (all.some((item) => Array.isArray(item?.userAccessScopes))) {
    const scopes = new Map();
    all.forEach((item) => {
      (Array.isArray(item?.userAccessScopes) ? item.userAccessScopes : []).forEach((scope) => {
        const key = scopeKey(scope);
        if (!scopes.has(key)) scopes.set(key, scope);
      });
    });
    merged.userAccessScopes = [...scopes.values()];
  }
  if (all.some((item) => item?.entitled !== false)) {
    if (merged.entitled === false) merged.entitled = true;
  }
  if (all.some((item) => item?.hasAutoFullAccess === true)) merged.hasAutoFullAccess = true;
  return merged;
};

// Every page in `pages` gets the combined permissions of its hub.
export const mergePermissionsAcrossCrmHubs = (pages = []) => {
  if (!Array.isArray(pages) || !pages.length) return pages;
  const byHub = new Map();
  pages.forEach((page) => {
    const group = findCrmHubGroup(page);
    if (!group) return;
    if (!byHub.has(group.key)) byHub.set(group.key, []);
    byHub.get(group.key).push(page);
  });
  if (!byHub.size) return pages;
  return pages.map((page) => {
    const group = findCrmHubGroup(page);
    const mates = group ? byHub.get(group.key).filter((item) => item !== page) : [];
    return mates.length ? mergeHubPagePermissions(page, mates) : page;
  });
};

// Company/plan page lists: one allowed page of a hub allows the whole hub.
export const expandAllowedPagesWithCrmHubs = (allowedList = []) => {
  if (!Array.isArray(allowedList) || !allowedList.length) return allowedList;
  const extra = new Set();
  allowedList.forEach((value) => {
    const raw = String(value || '').trim();
    if (!raw) return;
    const group = findCrmHubGroup({ id: raw, path: raw.includes('/') ? raw : '' });
    if (group) group.ids.forEach((id) => extra.add(id));
  });
  if (!extra.size) return allowedList;
  return [...new Set([...allowedList, ...extra])];
};
