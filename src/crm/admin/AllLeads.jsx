import React, { useEffect, useState, useMemo } from 'react';
import { Link, useLocation } from 'react-router-dom';
import Select from 'react-select';
import {
  FiChevronRight,
  FiRotateCcw,
  FiUpload,
  FiPlusCircle,
  FiEye,
  FiEdit2,
  FiActivity,
  FiUser,
  FiCalendar,
  FiX,
  FiPhone,
  FiMail,
  FiMapPin,
  FiTag,
  FiFileText,
  FiClock,
  FiUserCheck,
  FiCheckCircle,
  FiUserMinus,
  FiSearch,
  FiRefreshCw,
  FiUsers,
  FiTrendingUp,
  FiTarget
} from 'react-icons/fi';
import './AllLeads.css';
import MarketingLeadDetails from '../components/MarketingLeadDetails';
import api from '../../utils/axiosConfig';
import useCrmPagedList, { optionNames, pageWindow, sumStatuses } from '../hooks/useCrmPagedList';

const formatName = (str = '') => {
  if (!str) return '';
  return String(str)
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .map(word => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
};

const getInitials = (name = '') => {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
};

const STATUS_STYLE_MAP = {
  new: 'status-new',
  interested: 'status-interested',
  'follow-up': 'status-followup',
  converted: 'status-converted',
  closed: 'status-closed',
};

const getStatusBadgeClass = (status = '') =>
  STATUS_STYLE_MAP[String(status || '').trim().toLowerCase()] || 'status-new';

const mapLead = item => {
  const hasAssignee = Boolean(item.assignedTo)
    && String(item.assignedToName || item.assignedTo?.name || item.assignedTo).trim().toLowerCase() !== 'unassigned';
  const assignedName = hasAssignee
    ? (item.assignedToName || item.assignedTo?.name || (typeof item.assignedTo === 'string' ? item.assignedTo : 'Assigned'))
    : 'Unassigned';
  return {
    ...item,
    id: item._id,
    leadId: item._id ? `#LD-${String(item._id).slice(-6).toUpperCase()}` : '#LD-000',
    note: item.remarks || '',
    source: item.leadSourceName || item.leadSource?.name || item.source || '-',
    type: item.leadTypeName || item.leadType?.name || item.type || '-',
    status: item.status ? item.status.charAt(0).toUpperCase() + item.status.slice(1) : 'New',
    assignedTo: assignedName,
    assignedUserId: item.assignedTo?._id || (hasAssignee && typeof item.assignedTo === 'string' ? item.assignedTo : '') || '',
    assignedDate: (hasAssignee && item.assignedAt) ? new Date(item.assignedAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '-',
    createdDate: item.createdAt ? new Date(item.createdAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '-',
    assignedAge: (hasAssignee && item.assignedAt) ? `${Math.max(0, Math.floor((Date.now() - new Date(item.assignedAt).getTime()) / 86400000))}d` : '-'
  };
};

export default function AllLeads() {
  const location = useLocation();
  const [leads, setLeads] = useState([]);
  const [teamMembers, setTeamMembers] = useState([]);
  const [teamError, setTeamError] = useState('');
  const [editLead, setEditLead] = useState(null);
  const [editError, setEditError] = useState('');
  const [editSaving, setEditSaving] = useState(false);
  const [activity, setActivity] = useState(null);
  const openActivity = async item => {
    setActivity({ item, loading: true, events: [], error: '' });
    try {
      const { data } = await api.get(`/crm/leads/${item.id}/activity`, { cache: false });
      setActivity(current => current?.item.id === item.id ? { ...current, loading: false, events: data.events || [] } : current);
    } catch (error) {
      setActivity(current => current?.item.id === item.id ? { ...current, loading: false, error: error.response?.data?.message || 'Could not load activity.' } : current);
    }
  };
  const [editOriginal, setEditOriginal] = useState(null);
  const [editOptions, setEditOptions] = useState({ types: [], sources: [] });
  const editFields = ['name', 'phone', 'email', 'gender', 'leadDate', 'address', 'remarks', 'customField1', 'customField2', 'customField3', 'customField4', 'customField5', 'leadSource', 'leadType'];
  const openEditLead = async item => {
    setEditError('');
    try {
      const [detail, optionsResponse] = await Promise.all([api.get(`/crm/leads/${item.id}`, { cache: false }), api.get('/crm/leads/edit-options', { cache: false })]);
      const full = { ...item, ...detail.data.item, id: item.id, leadSource: detail.data.item.leadSource || '', leadType: detail.data.item.leadType || '' };
      setEditOptions(optionsResponse.data);
      setEditOriginal(full);
      setEditLead(full);
    } catch (error) { setEditError(error.response?.data?.message || 'Could not load lead details.'); }
  };
  const saveLead = async event => {
    event.preventDefault();
    if (editSaving) return;
    setEditSaving(true);
    setEditError('');
    try {
      const payload = Object.fromEntries(editFields.filter(key => String(editLead[key] || '') !== String(editOriginal[key] || '')).map(key => [key, editLead[key] || '']));
      const { data } = await api.put(`/crm/leads/${editLead.id}`, payload);
      setLeads(current => current.map(item => item.id === editLead.id ? mapLead({ ...item, ...data.item }) : item));
      setEditLead(null);
      reloadLeads();
    } catch (error) {
      setEditError(error.response?.data?.message || 'Could not update lead.');
    } finally { setEditSaving(false); }
  };

  // Assignment Modal State
  const [assignModalLead, setAssignModalLead] = useState(null);
  const [assignTargetUserId, setAssignTargetUserId] = useState('');
  const [transferReason, setTransferReason] = useState('');
  const [assignLoading, setAssignLoading] = useState(false);
  const [assignError, setAssignError] = useState('');
  const memberOptions = useMemo(() => {
    const options = teamMembers.map(member => {
      const rawName = member.name || (member.email ? member.email.split('@')[0] : 'Team Member');
      const formattedName = formatName(rawName);
      const isObjectId = (val) => /^[a-f0-9]{24}$/i.test(String(val || '').trim());
      const roleCandidates = [
        typeof member.jobRole === 'object' ? (member.jobRole?.name || member.jobRole?.title) : '',
        member.jobRoleName,
        typeof member.jobRole === 'string' ? member.jobRole : '',
        member.designation,
        member.companyRole,
        member.role,
      ];
      const rawRole = roleCandidates
        .map(v => String(v || '').trim())
        .find(v => v && !isObjectId(v) && !['client', 'user', 'employee'].includes(v.toLowerCase())) || '';
      const cleanRole = rawRole ? formatName(rawRole.replace(/[_-]+/g, ' ')) : '';

      return {
        value: member._id,
        label: formattedName,
        detail: member.email || 'No email provided',
        role: cleanRole,
        initials: getInitials(formattedName)
      };
    });
    if (assignModalLead && assignModalLead.assignedTo !== 'Unassigned') {
      options.unshift({
        value: 'unassign',
        label: 'Unassign Lead',
        detail: 'Remove current telecaller assignment',
        role: '',
        initials: '-'
      });
    }
    return options;
  }, [teamMembers, assignModalLead]);

  const memberSelectStyles = useMemo(() => ({
    menuPortal: base => ({
      ...base,
      zIndex: 100000
    }),
    control: (base, state) => ({
      ...base,
      minHeight: '46px',
      backgroundColor: '#ffffff',
      borderRadius: '8px',
      borderColor: state.isFocused ? '#6366f1' : '#cbd5e1',
      boxShadow: state.isFocused ? '0 0 0 3px rgba(99, 102, 241, 0.15)' : 'none',
      '&:hover': {
        borderColor: state.isFocused ? '#6366f1' : '#94a3b8'
      },
      cursor: 'pointer',
      fontSize: '13px',
      transition: 'all 0.15s ease'
    }),
    valueContainer: base => ({
      ...base,
      padding: '4px 12px'
    }),
    placeholder: base => ({
      ...base,
      color: '#94a3b8',
      fontSize: '13px'
    }),
    indicatorSeparator: () => ({
      display: 'none'
    }),
    dropdownIndicator: (base, state) => ({
      ...base,
      color: state.isFocused ? '#6366f1' : '#64748b',
      padding: '8px',
      transition: 'transform 0.2s ease, color 0.15s ease',
      transform: state.selectProps.menuIsOpen ? 'rotate(180deg)' : 'rotate(0deg)',
      '&:hover': {
        color: '#4f46e5'
      }
    }),
    menu: base => ({
      ...base,
      borderRadius: '10px',
      border: '1px solid #e2e8f0',
      boxShadow: '0 16px 36px rgba(15, 23, 42, 0.14), 0 4px 10px rgba(15, 23, 42, 0.05)',
      overflow: 'hidden',
      padding: '6px',
      backgroundColor: '#ffffff',
      zIndex: 100000
    }),
    menuList: base => ({
      ...base,
      padding: '2px',
      maxHeight: '250px'
    }),
    option: (base, state) => ({
      ...base,
      borderRadius: '7px',
      padding: '8px 10px',
      marginBottom: '2px',
      cursor: 'pointer',
      backgroundColor: state.isSelected
        ? '#eef2ff'
        : state.isFocused
          ? '#f8fafc'
          : 'transparent',
      color: state.isSelected ? '#4338ca' : '#1e293b',
      '&:active': {
        backgroundColor: '#e0e7ff'
      }
    })
  }), []);

  useEffect(() => {
    let active = true;
    api.get('/crm/leads/team', {cache:false}).then(({data}) => {
      if(active && data.users) setTeamMembers(data.users);
    }).catch(() => { if (active) setTeamError('Could not load team members. Refresh the page to retry.'); });

    return () => {active=false;};
  }, []);

  const handleSaveAssignment = async (e) => {
    e.preventDefault();
    if (!assignModalLead || assignLoading || !assignTargetUserId) return;
    const isTransfer = Boolean(assignModalLead.assignedUserId)
      && assignTargetUserId !== 'unassign'
      && assignTargetUserId !== assignModalLead.assignedUserId;
    if (isTransfer && !transferReason.trim()) {
      setAssignError('Enter a transfer reason before reassigning this lead.');
      return;
    }

    setAssignLoading(true);
    setAssignError('');
    try {
      const payload = {
        userId: assignTargetUserId === 'unassign' ? null : assignTargetUserId,
        reason: isTransfer ? transferReason.trim() : ''
      };
      const res = await api.put(`/crm/leads/${assignModalLead.id}/assign`, payload);
      const updatedItem = res.data.item;

      const newAssignedTo = updatedItem.assignedTo?.name || 'Unassigned';
      const newAssignedDate = updatedItem.assignedAt
        ? new Date(updatedItem.assignedAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
        : '-';

      setLeads(prev => prev.map(l => l.id === assignModalLead.id ? {
        ...l,
        assignedTo: newAssignedTo,
        assignedUserId: updatedItem.assignedTo?._id || '',
        assignedAge: updatedItem.assignedTo ? '0 days' : '-',
        assignedDate: newAssignedDate
      } : l));

      if (selectedLead && selectedLead.id === assignModalLead.id) {
        setSelectedLead(prev => ({
          ...prev,
          assignedTo: newAssignedTo,
          assignedUserId: updatedItem.assignedTo?._id || '',
          assignedAge: updatedItem.assignedTo ? '0 days' : '-',
          assignedDate: newAssignedDate
        }));
      }

      setAssignModalLead(null);
      setTransferReason('');
    } catch (err) {
      setAssignError(err.response?.data?.message || 'Failed to update assignment. Please try again.');
    } finally {
      setAssignLoading(false);
    }
  };
  const [searchTerm, setSearchTerm] = useState('');
  const [entriesPerPage, setEntriesPerPage] = useState(10);
  const [currentPage, setCurrentPage] = useState(1);
  const [selectedLead, setSelectedLead] = useState(null);

  // Filters state
  const [filterAssignedTo, setFilterAssignedTo] = useState('All Users');
  const [filterStatus, setFilterStatus] = useState('');
  const [filterSource, setFilterSource] = useState('');
  const [filterType, setFilterType] = useState('');
  const [filterDateFrom, setFilterDateFrom] = useState('');
  const [filterDateTo, setFilterDateTo] = useState('');

  // Server-side filtering and paging; the dropdowns list values from every lead of the company.
  const {
    items, total, pages: serverPages, stats, options, loading, error, reload: reloadLeads
  } = useCrmPagedList('/crm/leads', {
    page: currentPage,
    limit: entriesPerPage,
    search: searchTerm,
    refreshInterval: 30000,
    filters: {
      assignedTo: filterAssignedTo === 'All Users' ? '' : (filterAssignedTo === 'Unassigned' ? 'unassigned' : filterAssignedTo),
      status: filterStatus,
      source: filterSource,
      type: filterType,
      from: filterDateFrom,
      to: filterDateTo,
      dateField: 'leadDate'
    }
  });
  useEffect(() => { setLeads(items.map(mapLead)); }, [items]);

  // ?lead=<id> opens that lead even when it is not on the current page.
  useEffect(() => {
    const leadId = new URLSearchParams(location.search).get('lead');
    if (!leadId) return undefined;
    let active = true;
    api.get('/crm/leads', { params: { page: 1, limit: 1, id: leadId }, cache: false, _skipErrorNotify: true })
      .then(({ data }) => { if (active && data?.items?.[0]) setSelectedLead(mapLead(data.items[0])); })
      .catch(() => {});
    return () => { active = false; };
  }, [location.search]);

  const totalEntries = total;
  const pages = serverPages;
  const page = Math.min(currentPage, pages);
  const start = (page - 1) * entriesPerPage;
  const visible = leads;
  const pageList = useMemo(() => pageWindow(page, pages), [page, pages]);

  useEffect(() => { setCurrentPage(1); }, [searchTerm, filterStatus, filterSource, filterType, filterAssignedTo, filterDateFrom, filterDateTo, entriesPerPage]);

  const byStatus = stats?.byStatus || {};
  const totalAllLeads = Number(stats?.total) || 0;
  const activePipelineCount = sumStatuses(byStatus, ['new', 'follow-up']);
  const interestedCount = Number(byStatus.interested) || 0;
  const convertedCount = Number(byStatus.converted) || 0;
  const hasActiveFilters = Boolean(
    filterAssignedTo !== 'All Users' || filterStatus || filterSource || filterType || filterDateFrom || filterDateTo || searchTerm.trim()
  );

  const openAssignModalFor = (leadItem) => {
    setAssignModalLead(leadItem);
    const currentId = leadItem.assignedUserId || (leadItem.assignedTo && leadItem.assignedTo !== 'Unassigned'
      ? (teamMembers.find(u => u._id === leadItem.assignedUserId || u.name?.toLowerCase() === leadItem.assignedTo?.toLowerCase())?._id || '')
      : '');
    setAssignTargetUserId(currentId);
    setTransferReason('');
    setAssignError('');
  };

  const handleResetFilters = () => {
    setFilterAssignedTo('All Users');
    setFilterStatus('');
    setFilterSource('');
    setFilterType('');
    setFilterDateFrom('');
    setFilterDateTo('');
    setSearchTerm('');
  };

  return (
    <div className="al-root crm-all-leads">
      {/* Header & Primary Actions */}
      <header className="al-header-shell">
        <div className="al-header-left">
          <div className="al-title-row">
            <h1>All Leads</h1>
            <span className="al-count-pill">{totalEntries.toLocaleString()} {hasActiveFilters ? 'filtered' : 'total'}</span>
          </div>
          <nav aria-label="Breadcrumb" className="al-breadcrumb">
            <Link to="/ciisUser/crm/admin/dashboard">Dashboard</Link>
            <FiChevronRight size={12} className="al-crumb-arrow" />
            <Link to="/ciisUser/crm/admin/lead-overview">Leads</Link>
            <FiChevronRight size={12} className="al-crumb-arrow" />
            <span>All Leads</span>
          </nav>
        </div>

        <div className="al-header-btns">
          <button
            type="button"
            className="al-btn-refresh"
            onClick={reloadLeads}
            disabled={loading}
            title="Refresh leads"
          >
            <FiRefreshCw size={14} className={loading ? 'al-spin' : ''} />
            <span>Refresh</span>
          </button>
          <Link
            to="/ciisUser/crm/admin/import-export-leads"
            className="al-btn-import"
          >
            <FiUpload size={14} /> Import Leads
          </Link>
          <Link to="/ciisUser/crm/admin/add-lead" className="al-btn-add">
            <FiPlusCircle size={14} /> Add Lead
          </Link>
        </div>
      </header>

      {/* Interactive Status Summary Strip */}
      <section className="al-kpi-strip" aria-label="Lead summary">
        <button
          type="button"
          className={`al-kpi-card tone-indigo${filterStatus === '' ? ' is-active' : ''}`}
          onClick={() => setFilterStatus('')}
        >
          <div className="al-kpi-meta">
            <span>All Leads</span>
            <strong>{totalAllLeads.toLocaleString()}</strong>
          </div>
          <span className="al-kpi-icon tone-indigo"><FiUsers size={16} /></span>
        </button>

        <button
          type="button"
          className={`al-kpi-card tone-blue${filterStatus === 'new,follow-up' ? ' is-active' : ''}`}
          onClick={() => setFilterStatus(filterStatus === 'new,follow-up' ? '' : 'new,follow-up')}
        >
          <div className="al-kpi-meta">
            <span>New &amp; Follow-Up</span>
            <strong>{activePipelineCount.toLocaleString()}</strong>
          </div>
          <span className="al-kpi-icon tone-blue"><FiTarget size={16} /></span>
        </button>

        <button
          type="button"
          className={`al-kpi-card tone-emerald${filterStatus === 'interested' ? ' is-active' : ''}`}
          onClick={() => setFilterStatus(filterStatus === 'interested' ? '' : 'interested')}
        >
          <div className="al-kpi-meta">
            <span>Interested</span>
            <strong>{interestedCount.toLocaleString()}</strong>
          </div>
          <span className="al-kpi-icon tone-emerald"><FiTrendingUp size={16} /></span>
        </button>

        <button
          type="button"
          className={`al-kpi-card tone-violet${filterStatus === 'converted' ? ' is-active' : ''}`}
          onClick={() => setFilterStatus(filterStatus === 'converted' ? '' : 'converted')}
        >
          <div className="al-kpi-meta">
            <span>Converted (Won)</span>
            <strong>{convertedCount.toLocaleString()}</strong>
          </div>
          <span className="al-kpi-icon tone-violet"><FiCheckCircle size={16} /></span>
        </button>
      </section>

      {/* Main Leads Card (Filters + Controls + Table + Pagination) */}
      <section className="al-card al-table-card">
        {/* Compact Filter Bar */}
        <div className="al-filter-bar">
          <div className="al-search-wrap">
            <FiSearch size={14} className="al-search-ico" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search name, phone, email, ID..."
              aria-label="Search leads"
            />
            {searchTerm && (
              <button type="button" className="al-search-clear" onClick={() => setSearchTerm('')} aria-label="Clear search">
                <FiX size={13} />
              </button>
            )}
          </div>

          <div className="al-filter-selects">
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="al-select"
              aria-label="Filter by status"
            >
              <option value="">All Statuses</option>
              <option value="new">New</option>
              <option value="interested">Interested</option>
              <option value="follow-up">Follow-up</option>
              <option value="converted">Converted</option>
              <option value="closed">Closed</option>
            </select>

            <select
              value={filterAssignedTo}
              onChange={(e) => setFilterAssignedTo(e.target.value)}
              className="al-select"
              aria-label="Filter by assignee"
            >
              <option value="All Users">All Telecallers</option>
              {(options?.assignees || []).map(assignee => <option key={assignee.id} value={assignee.id}>{assignee.name || 'Telecaller'}</option>)}
              <option value="Unassigned">Unassigned</option>
            </select>

            <select
              value={filterSource}
              onChange={(e) => setFilterSource(e.target.value)}
              className="al-select"
              aria-label="Filter by lead source"
            >
              <option value="">All Sources</option>
              {optionNames(options?.sources).map(value => <option key={value} value={value}>{value}</option>)}
            </select>

            <select
              value={filterType}
              onChange={(e) => setFilterType(e.target.value)}
              className="al-select"
              aria-label="Filter by lead type"
            >
              <option value="">All Types</option>
              {optionNames(options?.types).map(value => <option key={value} value={value}>{value}</option>)}
            </select>

            <div className="al-date-pair">
              <input
                type="date"
                aria-label="Date from"
                value={filterDateFrom}
                onChange={(e) => setFilterDateFrom(e.target.value)}
                className="al-input-date"
                title="Lead date from"
              />
              <span className="al-date-sep">to</span>
              <input
                type="date"
                aria-label="Date to"
                value={filterDateTo}
                onChange={(e) => setFilterDateTo(e.target.value)}
                className="al-input-date"
                title="Lead date to"
              />
            </div>

            {hasActiveFilters && (
              <button
                type="button"
                className="al-btn-reset"
                onClick={handleResetFilters}
                title="Reset all filters"
              >
                <FiRotateCcw size={13} /> Reset
              </button>
            )}
          </div>
        </div>

        {/* Table View */}
        <div className="al-table-wrapper">
          <table className="al-table">
            <thead>
              <tr>
                <th style={{ width: 50 }}>#</th>
                <th>Lead</th>
                <th>Contact</th>
                <th>Source</th>
                <th>Type</th>
                <th>Status</th>
                <th>Assigned To</th>
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading && !visible.length ? (
                Array.from({ length: 5 }).map((_, idx) => (
                  <tr key={idx}>
                    <td colSpan={8}><div className="al-sk-row" /></td>
                  </tr>
                ))
              ) : !visible.length ? (
                <tr>
                  <td colSpan={8} className="al-empty-cell" role="status">
                    {error || 'No leads match the selected filters.'}
                  </td>
                </tr>
              ) : (
                visible.map((item, index) => {
                  const isUnassigned = item.assignedTo === 'Unassigned';
                  return (
                    <tr key={item.id}>
                      <td className="al-td-sl">{start + index + 1}</td>
                      <td>
                        <div className="al-td-lead">
                          <div className="al-lead-name-row">
                            <span className="al-lead-code">{item.leadId}</span>
                            <strong>{item.name || 'Unnamed Lead'}</strong>
                          </div>
                          {item.note && <span className="al-lead-note" title={item.note}>{item.note}</span>}
                        </div>
                      </td>
                      <td>
                        <div className="al-td-contact">
                          <span className="al-td-phone">{item.phone || '-'}</span>
                          {item.email && <span className="al-lead-email">{item.email}</span>}
                        </div>
                      </td>
                      <td>
                        <div className="al-source-stack">
                          <span
                            className={`al-badge al-badge-source-${item.source === 'Self' ? 'purple' : 'blue'}`}
                          >
                            {item.source}
                          </span>
                          {item.marketing?.platform === 'meta' && item.marketing.channel && (
                            <span className="al-badge al-badge-source-purple">{item.marketing.channel}</span>
                          )}
                        </div>
                      </td>
                      <td>
                        <span className="al-badge al-badge-type-green">{item.type}</span>
                      </td>
                      <td>
                        <span className={`al-badge ${getStatusBadgeClass(item.status)}`}>
                          {item.status}
                        </span>
                      </td>
                      <td>
                        {isUnassigned ? (
                          <button
                            type="button"
                            className="al-unassigned-pill"
                            onClick={() => openAssignModalFor(item)}
                            title="Click to assign lead"
                          >
                            + Unassigned
                          </button>
                        ) : (
                          <div className="al-assignee-cell">
                            <span className="al-assigned-pill">
                              <FiUser size={11} /> {item.assignedTo}
                            </span>
                            {item.assignedDate !== '-' && (
                              <span className="al-assigned-sub">
                                {item.assignedDate} ({item.assignedAge})
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="al-td-action">
                        <div className="al-action-group">
                          <button
                            type="button"
                            className="al-act-btn tone-blue"
                            onClick={() => setSelectedLead(item)}
                            title="View Lead Details"
                            aria-label="View Lead Details"
                          >
                            <FiEye size={14} />
                          </button>
                          <button
                            type="button"
                            className="al-act-btn tone-slate"
                            title="Edit Lead"
                            aria-label="Edit Lead"
                            onClick={() => openEditLead(item)}
                          >
                            <FiEdit2 size={14} />
                          </button>
                          <button
                            type="button"
                            className="al-act-btn tone-amber"
                            title="Lead Activity"
                            aria-label="Lead Activity"
                            onClick={() => openActivity(item)}
                          >
                            <FiActivity size={14} />
                          </button>
                          <button
                            type="button"
                            className="al-act-btn tone-indigo"
                            onClick={() => openAssignModalFor(item)}
                            title={!isUnassigned ? 'Reassign / Unassign Lead' : 'Assign Lead'}
                            aria-label={!isUnassigned ? 'Reassign Lead' : 'Assign Lead'}
                          >
                            <FiUserCheck size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Table Footer: Counter, Per Page & Numbered Pagination */}
        <div className="al-table-footer">
          <div className="al-footer-left">
            <div className="al-counter-txt">
              Showing <strong>{totalEntries ? start + 1 : 0}–{Math.min(start + entriesPerPage, totalEntries)}</strong> of <strong>{totalEntries.toLocaleString()}</strong> leads
            </div>
            <div className="al-entries-control">
              <select
                value={entriesPerPage}
                onChange={(e) => setEntriesPerPage(Number(e.target.value))}
                className="al-entries-select"
                aria-label="Entries per page"
              >
                <option value={10}>10 / page</option>
                <option value={25}>25 / page</option>
                <option value={50}>50 / page</option>
                <option value={100}>100 / page</option>
              </select>
            </div>
          </div>

          <div className="al-pagination">
            <button type="button" className="al-pg-btn" disabled={page === 1} onClick={() => setCurrentPage(1)} aria-label="First page">&laquo;</button>
            <button type="button" className="al-pg-btn" disabled={page === 1} onClick={() => setCurrentPage(page - 1)} aria-label="Previous page">&lsaquo;</button>
            {pageList.map(p => (
              <button
                key={p}
                type="button"
                className={`al-pg-btn${p === page ? ' al-pg-active' : ''}`}
                onClick={() => setCurrentPage(p)}
              >
                {p}
              </button>
            ))}
            <button type="button" className="al-pg-btn" disabled={page === pages} onClick={() => setCurrentPage(page + 1)} aria-label="Next page">&rsaquo;</button>
            <button type="button" className="al-pg-btn" disabled={page === pages} onClick={() => setCurrentPage(pages)} aria-label="Last page">&raquo;</button>
          </div>
        </div>
      </section>

      {activity && <div className="al-modal-overlay" onClick={() => setActivity(null)}><div className="al-modal-content" role="dialog" aria-modal="true" aria-label="Lead activity" onClick={event => event.stopPropagation()}>
        <header className="al-modal-header"><h3>Lead Activity — {activity.item.name || activity.item.phone}</h3><button type="button" className="al-modal-close" aria-label="Close" onClick={() => setActivity(null)}><FiX size={18} /></button></header>
        <div className="al-modal-body al-activity-list">
          {activity.loading ? <p>Loading activity...</p> : activity.error ? <p role="alert">{activity.error}</p> : !activity.events.length ? <p>No activity available.</p> : activity.events.map((entry, index) => <article key={`${entry.createdAt}-${index}`} className="al-activity-entry"><strong>{entry.action}</strong><small>{entry.userName || 'Recorded activity'} · {new Date(entry.createdAt).toLocaleString('en-IN')}</small>{entry.changes?.map((change, i) => <p key={i}>{change.field}: {change.from || '—'} → {change.to || '—'}</p>)}</article>)}
          <p className="al-activity-note">Older activity is shown where records are available. Lead edit details are recorded from now onwards.</p>
        </div>
      </div></div>}
      {editError && !editLead && <div role="alert">{editError}</div>}
      {editLead && (
        <div className="al-modal-overlay" onClick={() => !editSaving && setEditLead(null)}>
          <div className="al-modal-content al-edit-modal" role="dialog" aria-modal="true" aria-labelledby="al-edit-lead-title" onClick={event => event.stopPropagation()}>
            <header className="al-modal-header">
              <div className="al-modal-title-box">
                {editLead.leadId && <span className="al-modal-lead-badge">{editLead.leadId}</span>}
                <h3 id="al-edit-lead-title">Edit Lead</h3>
              </div>
              <button
                type="button"
                className="al-modal-close"
                aria-label="Close"
                onClick={() => setEditLead(null)}
                disabled={editSaving}
              >
                <FiX size={18} />
              </button>
            </header>

            <form className="al-edit-modal-form" onSubmit={saveLead}>
              <div className="al-modal-body al-edit-modal-body">
                <div className="al-edit-section-label">Lead Information</div>
                <div className="al-edit-form">
                  {['name', 'phone', 'email', 'gender', 'leadDate', 'address', 'remarks'].map(key => {
                    const labelMap = {
                      name: 'Full Name',
                      phone: 'Phone *',
                      email: 'Email',
                      gender: 'Gender',
                      leadDate: 'Lead Date',
                      address: 'Address',
                      remarks: 'Remarks',
                    };
                    const isFullWidth = key === 'remarks';
                    return (
                      <label key={key} className={`al-edit-field${isFullWidth ? ' is-full' : ''}`}>
                        <span>{labelMap[key]}</span>
                        {key === 'gender' ? (
                          <select
                            value={editLead[key] || ''}
                            onChange={event => setEditLead({ ...editLead, [key]: event.target.value })}
                          >
                            <option value="">Select gender</option>
                            <option value="Male">Male</option>
                            <option value="Female">Female</option>
                            <option value="Other">Other</option>
                          </select>
                        ) : key === 'remarks' ? (
                          <textarea
                            rows={2}
                            value={editLead[key] || ''}
                            placeholder="Add remarks or follow-up notes..."
                            onChange={event => setEditLead({ ...editLead, [key]: event.target.value })}
                          />
                        ) : (
                          <input
                            type={key === 'leadDate' ? 'date' : key === 'email' ? 'email' : key === 'phone' ? 'tel' : 'text'}
                            value={editLead[key] || ''}
                            required={key === 'phone'}
                            inputMode={key === 'phone' ? 'numeric' : undefined}
                            maxLength={key === 'phone' ? 10 : undefined}
                            pattern={key === 'phone' ? '[0-9]{10}' : undefined}
                            title={key === 'phone' ? 'Enter a 10-digit phone number' : undefined}
                            onChange={event => setEditLead({ ...editLead, [key]: key === 'phone' ? event.target.value.replace(/\D/g, '').slice(0, 10) : event.target.value })}
                          />
                        )}
                      </label>
                    );
                  })}
                </div>

                <div className="al-edit-divider" />
                <div className="al-edit-section-label">Lead Classification</div>
                <div className="al-edit-form">
                  {[['leadSource', 'Lead Source', editOptions.sources], ['leadType', 'Lead Type', editOptions.types]].map(([key, label, choices]) => (
                    <label key={key} className="al-edit-field"><span>{label}</span><select value={editLead[key] || ''} onChange={event => setEditLead({ ...editLead, [key]: event.target.value })}><option value="">None</option>{editLead[key] && !choices.some(choice => choice._id === editLead[key]) && <option value={editLead[key]}>Current (inactive)</option>}{choices.map(choice => <option key={choice._id} value={choice._id}>{choice.name}</option>)}</select></label>
                  ))}
                </div>
                <div className="al-edit-divider" />
                <div className="al-edit-section-label">Custom Fields</div>
                <div className="al-edit-form">
                  {['customField1', 'customField2', 'customField3', 'customField4', 'customField5'].map((key, idx) => (
                    <label key={key} className="al-edit-field">
                      <span>{`Custom Field ${idx + 1}`}</span>
                      <input
                        type="text"
                        value={editLead[key] || ''}
                        placeholder={`Enter custom field ${idx + 1}`}
                        onChange={event => setEditLead({ ...editLead, [key]: event.target.value })}
                      />
                    </label>
                  ))}
                </div>

                {editError && (
                  <div className="al-edit-error" role="alert">
                    {editError}
                  </div>
                )}
              </div>

              <footer className="al-modal-footer al-edit-footer">
                <button
                  type="button"
                  className="al-edit-btn al-edit-btn-cancel"
                  onClick={() => setEditLead(null)}
                  disabled={editSaving}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="al-edit-btn al-edit-btn-save"
                  disabled={editSaving}
                >
                  {editSaving ? 'Saving...' : 'Save Changes'}
                </button>
              </footer>
            </form>
          </div>
        </div>
      )}

      {/* Lead Details Modal */}
      {selectedLead && (
        <div className="al-modal-overlay" onClick={() => setSelectedLead(null)}>
          <div className="al-modal-content" onClick={(e) => e.stopPropagation()}>
            <header className="al-modal-header">
              <div className="al-modal-title-box">
                <span className="al-modal-lead-badge">{selectedLead.leadId}</span>
                <h3>Lead Details</h3>
              </div>
              <button
                className="al-modal-close"
                onClick={() => setSelectedLead(null)}
                aria-label="Close modal"
              >
                <FiX size={18} />
              </button>
            </header>

            <div className="al-modal-body">
              {/* Hero Profile Box */}
              <div className="al-modal-hero">
                <div className="al-modal-avatar">
                  <FiUser size={22} />
                </div>
                <div className="al-modal-hero-info">
                  <h4 className="al-modal-name">{selectedLead.name}</h4>
                  <div className="al-modal-badges">
                    <span className="al-badge al-badge-status-mint">{selectedLead.status}</span>
                    <span className="al-badge al-badge-type-green">{selectedLead.type}</span>
                    <span className="al-badge al-badge-source-purple">{selectedLead.source || '-'}</span>
                  </div>
                </div>
              </div>

              {/* Contact Information Bar */}
              <div className="al-modal-contact-bar">
                {selectedLead.phone && (
                  <a href={`tel:${selectedLead.phone}`} className="al-modal-contact-item">
                    <FiPhone size={14} className="text-indigo" />
                    <span>{selectedLead.phone}</span>
                  </a>
                )}
                {selectedLead.email && (
                  <a href={`mailto:${selectedLead.email}`} className="al-modal-contact-item">
                    <FiMail size={14} className="text-indigo" />
                    <span>{selectedLead.email}</span>
                  </a>
                )}
              </div>

              {/* Information Grid */}
              <div className="al-modal-section-title">
                <FiTag size={13} />
                <span>LEAD INFORMATION</span>
              </div>
              <div className="al-modal-grid">
                <div className="al-modal-info-item">
                  <label>Gender:</label>
                  <span>{selectedLead.gender || 'Not Specified'}</span>
                </div>
                <div className="al-modal-info-item">
                  <label>Lead Date:</label>
                  <span><FiCalendar size={12} /> {selectedLead.leadDate ? (new Date(selectedLead.leadDate).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })) : '-'}</span>
                </div>
                <div className="al-modal-info-item">
                  <label>Assigned To:</label>
                  <div className="al-modal-assign-row">
                    <span className="al-modal-assigned-pill"><FiUser size={12} /> {selectedLead.assignedTo}</span>
                    <button
                      type="button"
                      className="al-btn-quick-assign"
                      onClick={() => {
                        setAssignModalLead(selectedLead);
                        const currentId = selectedLead.assignedUserId || (selectedLead.assignedTo && selectedLead.assignedTo !== 'Unassigned' ? (teamMembers.find(u => u._id === selectedLead.assignedUserId || u.name?.toLowerCase() === selectedLead.assignedTo?.toLowerCase())?._id || '') : '');
                        setAssignTargetUserId(currentId);
                        setTransferReason('');
                        setAssignError('');
                      }}
                    >
                      {selectedLead.assignedTo && selectedLead.assignedTo !== 'Unassigned' ? 'Change' : 'Assign'}
                    </button>
                  </div>
                </div>
                <div className="al-modal-info-item">
                  <label>Assigned Date:</label>
                  <span><FiCalendar size={12} /> {selectedLead.assignedDate || '-'}</span>
                </div>
                <div className="al-modal-info-item">
                  <label>Created Date:</label>
                  <span><FiClock size={12} /> {selectedLead.createdDate || '-'}</span>
                </div>
                <div className="al-modal-info-item full-width">
                  <label>Address:</label>
                  <span><FiMapPin size={12} /> {selectedLead.address || 'No address provided'}</span>
                </div>
              </div>

              {/* Remarks / Notes */}
              {selectedLead.note && (
                <div className="al-modal-notes-box">
                  <div className="al-modal-notes-header">
                    <FiFileText size={13} />
                    <strong>Remarks / Notes:</strong>
                  </div>
                  <p>{selectedLead.note}</p>
                </div>
              )}

              {/* Custom Fields (Render only non-empty fields) */}
              <MarketingLeadDetails {...selectedLead} />
              {[1, 2, 3, 4, 5].some(n => selectedLead[`customField${n}`]) && (
                <>
                  <div className="al-modal-section-title mt-2">
                    <FiTag size={13} />
                    <span>CUSTOM FIELDS</span>
                  </div>
                  <div className="al-modal-grid">
                    {[1, 2, 3, 4, 5].map(n => {
                      const val = selectedLead[`customField${n}`];
                      if (!val) return null;
                      return (
                        <div className="al-modal-info-item" key={n}>
                          <label>Custom Field {n}</label>
                          <span>{val}</span>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>

            <footer className="al-modal-footer">
              <button
                type="button"
                className="al-modal-btn-close"
                onClick={() => setSelectedLead(null)}
              >
                Close
              </button>
            </footer>
          </div>
        </div>
      )}

      {/* Single Assign / Unassign Modal */}
      {assignModalLead && (
        <div className="al-modal-overlay" onClick={() => setAssignModalLead(null)}>
          <div className="al-modal-content al-assign-modal-content" onClick={(e) => e.stopPropagation()}>
            <header className="al-modal-header">
              <div className="al-modal-title-box">
                <span className="al-modal-lead-badge">{assignModalLead.leadId}</span>
                <h3>Assign Lead</h3>
              </div>
              <button
                className="al-modal-close"
                onClick={() => setAssignModalLead(null)}
                aria-label="Close"
              >
                <FiX size={18} />
              </button>
            </header>

            <form onSubmit={handleSaveAssignment} className="al-assign-form">
              <div className="al-assign-lead-card">
                <div className="al-assign-lead-info">
                  <strong>{assignModalLead.name || 'Unnamed Lead'}</strong>
                  <span>
                    {assignModalLead.phone || 'No phone'}
                    {assignModalLead.type && assignModalLead.type !== '-' ? ` • ${assignModalLead.type}` : ''}
                  </span>
                </div>
                <div className="al-assign-current-badge">
                  <span className="al-assign-current-lbl">Currently</span>
                  <span className={`al-modal-assigned-pill ${assignModalLead.assignedTo === 'Unassigned' ? 'is-unassigned' : ''}`}>
                    <FiUser size={12} />
                    <span>{formatName(assignModalLead.assignedTo)}</span>
                  </span>
                </div>
              </div>

              {teamError && <div role="alert" className="al-err mb-3">{teamError}</div>}
              {assignError && <div role="alert" className="al-err mb-3">{assignError}</div>}

              <div className="al-field al-assign-field">
                <label htmlFor="al-assignment-member">
                  Select Company User <span className="req">*</span>
                </label>
                <Select
                  inputId="al-assignment-member"
                  instanceId="al-assignment-member"
                  className="al-member-select"
                  classNamePrefix="al-member"
                  options={memberOptions}
                  value={memberOptions.find(option => option.value === assignTargetUserId) || null}
                  onChange={option => setAssignTargetUserId(option?.value || '')}
                  isDisabled={assignLoading}
                  isSearchable
                  placeholder="Search by name, email, or role..."
                  noOptionsMessage={({ inputValue }) => inputValue ? 'No matching team members' : 'No team members available'}
                  filterOption={({ data }, input) => {
                    const query = input.trim().toLowerCase();
                    if (!query) return true;
                    return `${data.label} ${data.detail} ${data.role || ''}`.toLowerCase().includes(query);
                  }}
                  menuPortalTarget={document.body}
                  menuPosition="fixed"
                  menuPlacement="auto"
                  maxMenuHeight={250}
                  menuShouldScrollIntoView={false}
                  styles={memberSelectStyles}
                  formatOptionLabel={(option, { context }) => (
                    <div className={`al-member-row ${option.value === 'unassign' ? 'al-member-unassign' : ''}`}>
                      <span className="al-member-avatar" aria-hidden="true">
                        {option.value === 'unassign' ? <FiUserMinus size={15} /> : option.initials}
                      </span>
                      <span className="al-member-copy">
                        <span className="al-member-header-row">
                          <span className="al-member-name">{option.label}</span>
                          {context === 'menu' && option.role && (
                            <span className="al-member-role-badge">{option.role}</span>
                          )}
                        </span>
                        {context === 'menu' && <span className="al-member-detail">{option.detail}</span>}
                      </span>
                      {context === 'menu' && option.value === assignTargetUserId && (
                        <FiCheckCircle className="al-member-check" aria-hidden="true" size={16} />
                      )}
                    </div>
                  )}
                  aria-describedby="al-assignment-hint"
                />
                <span className="al-hint-text" id="al-assignment-hint">
                  Select a member, then confirm to update the lead assignment.
                </span>
              </div>

              {assignModalLead.assignedUserId && assignTargetUserId !== 'unassign' && assignTargetUserId !== assignModalLead.assignedUserId && (
                <div className="al-field al-assign-field">
                  <div className="al-assign-label-row">
                    <label htmlFor="al-transfer-reason">Transfer Reason <span className="req">*</span></label>
                    <span className="al-assign-char-count">{transferReason.length}/500</span>
                  </div>
                  <textarea
                    id="al-transfer-reason"
                    className="al-transfer-textarea"
                    value={transferReason}
                    onChange={event => setTransferReason(event.target.value)}
                    maxLength={500}
                    rows={3}
                    disabled={assignLoading}
                    placeholder="Explain why this lead is being transferred..."
                    required
                  />
                  <span className="al-hint-text">This reason will be saved in transfer history.</span>
                </div>
              )}

              <div className="al-assign-actions">
                <button
                  type="button"
                  className="al-btn-cancel"
                  onClick={() => setAssignModalLead(null)}
                  disabled={assignLoading}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="al-btn-save al-btn-save-assign"
                  disabled={assignLoading || !assignTargetUserId || (Boolean(assignModalLead.assignedUserId) && assignTargetUserId !== 'unassign' && assignTargetUserId !== assignModalLead.assignedUserId && !transferReason.trim())}
                >
                  <FiCheckCircle size={14} /> {assignLoading ? 'Saving...' : assignTargetUserId === 'unassign' ? 'Confirm Unassign' : 'Confirm Assignment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
}
