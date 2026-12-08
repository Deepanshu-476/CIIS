import React, { useEffect, useMemo, useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { FiPlusCircle } from 'react-icons/fi';
import { getAdminHubByKey, isHubTabActive } from '../../config/crmHubs';
import { resolveCrmPermissionPath } from '../../config/crmPages';
import {
  getCachedPagePermissionCatalog,
  getCatalogAccessPages,
  getCurrentUserId,
  getManagedPermissionPath,
  hasPageAccess,
  loadPagePermissionCatalog,
} from '../../utils/pageAccess';
import { accountStorage } from '../../utils/authSession';
import QuickAddLeadDrawer from './QuickAddLeadDrawer';
import './CrmHubShell.css';
import { expandAllowedPagesWithCrmHubs } from '../../config/crmHubGroups';

const readCompanyAllowedPages = () => {
  try {
    const company = JSON.parse(accountStorage.getItem('companyDetails') || '{}');
    return Array.isArray(company?.allowedPages) ? expandAllowedPagesWithCrmHubs(company.allowedPages) : [];
  } catch {
    return [];
  }
};

const hasCompanyAccessForTab = (tab, allowedList) => {
  if (!Array.isArray(allowedList) || allowedList.length === 0) return true;
  const keys = new Set(
    allowedList.map((value) =>
      String(value || '')
        .trim()
        .toLowerCase()
        .replace(/^\/+/, '')
        .replace(/^ciisuser\//, '')
    )
  );
  if (keys.has('crm') || keys.has('admin-crm')) return true;
  const targetPath = String(tab.permissionPath || tab.path || '')
    .trim()
    .toLowerCase()
    .replace(/^\/+/, '')
    .replace(/^ciisuser\//, '');
  const idKey = String(tab.id || '').toLowerCase();
  return keys.has(targetPath) || (idKey && keys.has(idKey));
};

export default function AdminCrmHubLayout({ hubKey }) {
  const location = useLocation();
  const navigate = useNavigate();
  const hub = getAdminHubByKey(hubKey);

  const [catalog, setCatalog] = useState(() => getCachedPagePermissionCatalog());
  const [addDrawerOpen, setAddDrawerOpen] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    let active = true;
    loadPagePermissionCatalog()
      .then((data) => {
        if (active && data) setCatalog(data);
      })
      .catch(() => {
        // Keep cached or fallback access state if catalog fails
      });
    return () => {
      active = false;
    };
  }, []);

  const userId = getCurrentUserId();
  const companyAllowedPages = useMemo(() => readCompanyAllowedPages(), []);

  const { visibleTabs, canAddLead } = useMemo(() => {
    if (!hub) return { visibleTabs: [], canAddLead: false };
    const accessPages = catalog ? getCatalogAccessPages(catalog) : [];
    const pageByPath = new Map(
      accessPages.map((page) => [getManagedPermissionPath(page?.path), page])
    );

    const checkTabAccess = (tab, accessType = 'view') => {
      if (!hasCompanyAccessForTab(tab, companyAllowedPages)) return false;
      if (!catalog || !accessPages.length) return true;
      const checkPath = tab.permissionPath || tab.path;
      const resolvedPath = getManagedPermissionPath(resolveCrmPermissionPath(checkPath));
      const page = pageByPath.get(resolvedPath);
      if (!page) return true;
      return hasPageAccess(page, userId, accessType);
    };

    const filteredTabs = hub.tabs.filter(
      (tab) => checkTabAccess(tab, 'view') || isHubTabActive(tab, location.pathname)
    );

    const addLeadTab = hub.tabs.find((tab) => tab.id === 'admin-crm-add-lead');
    const allowQuickAdd = Boolean(
      hubKey === 'leads' &&
        addLeadTab &&
        hasCompanyAccessForTab(addLeadTab, companyAllowedPages) &&
        (!catalog ||
          !accessPages.length ||
          (() => {
            const addPage = pageByPath.get(
              getManagedPermissionPath(resolveCrmPermissionPath(addLeadTab.path))
            );
            return !addPage || hasPageAccess(addPage, userId, 'edit');
          })())
    );

    return {
      visibleTabs: filteredTabs,
      canAddLead: allowQuickAdd,
    };
  }, [hub, hubKey, catalog, userId, companyAllowedPages, location.pathname]);

  if (!hub) {
    return <Outlet />;
  }

  const isOnAddLeadRoute = hub.tabs.some(
    (tab) => tab.id === 'admin-crm-add-lead' && isHubTabActive(tab, location.pathname)
  );

  return (
    <div className="crm-hub-shell">
      <header className="crm-hub-header">
        <div className="crm-hub-top-row">
          <div className="crm-hub-title-group">
            <h1 className="crm-hub-title">{hub.name}</h1>
            {hub.subtitle && <p className="crm-hub-subtitle">{hub.subtitle}</p>}
          </div>
          {canAddLead && !isOnAddLeadRoute && (
            <div className="crm-hub-actions">
              <button
                type="button"
                className="crm-hub-primary-btn"
                onClick={() => setAddDrawerOpen(true)}
              >
                <FiPlusCircle size={15} /> Quick Add Lead
              </button>
            </div>
          )}
        </div>

        {visibleTabs.length > 0 && (
          <nav className="crm-hub-tabs" role="tablist" aria-label={`${hub.name} sections`}>
            {visibleTabs.map((tab) => {
              const active = isHubTabActive(tab, location.pathname);
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={`crm-hub-tab${active ? ' is-active' : ''}`}
                  onClick={() => {
                    if (!active) navigate(tab.path);
                  }}
                >
                  {tab.label}
                </button>
              );
            })}
          </nav>
        )}
      </header>

      <div className="crm-hub-content">
        <div key={refreshKey} className="crm-hub-outlet">
          <Outlet />
        </div>
      </div>

      {hubKey === 'leads' && (
        <QuickAddLeadDrawer
          open={addDrawerOpen}
          onClose={() => setAddDrawerOpen(false)}
          title="Quick Add Lead"
          addLeadProps={{
            savedLeadPath: (id) =>
              `/ciisUser/crm/admin/all-leads${id ? `?lead=${encodeURIComponent(id)}` : ''}`,
          }}
          onSaved={() => setRefreshKey((prev) => prev + 1)}
        />
      )}
    </div>
  );
}
