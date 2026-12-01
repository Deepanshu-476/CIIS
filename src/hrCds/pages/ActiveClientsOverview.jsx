import { accountStorage } from '../../utils/authSession';
import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import {
  FiAlertCircle,
  FiAlertTriangle,
  FiBarChart2,
  FiBriefcase,
  FiCheckCircle,
  FiChevronRight,
  FiClock,
  FiDownload,
  FiFileText,
  FiFolder,
  FiMail,
  FiMapPin,
  FiMessageCircle,
  FiMoreVertical,
  FiPhone,
  FiSearch,
  FiTrash2,
  FiUploadCloud,
  FiUser,
  FiUsers,
  FiX,
} from 'react-icons/fi';
import API_URL from '../../config';
import CIISLoader from '../../Loader/CIISLoader';
import {
  calculateTaskStats,
  getClientDisplayName,
  getClientServices,
  getTaskStatus,
  getTaskTitle,
  CLIENT_PORTAL_SELECTED_CLIENT_KEY,
  CLIENT_PORTAL_SELECTION_EVENT,
} from '../utils/clientPortalData';
import './ActiveClientsOverview.css';
import { getClientStatus, getRenewalInfo, getPlanLabel, getCallLink, getWhatsAppLink, formatClientDate } from '../utils/clientHealth';

const getAuthToken = () => accountStorage.getItem('token') || accountStorage.getItem('authToken');
const ACTIVE_CLIENTS_PAGE_SIZE = 50;
const RELATED_FETCH_CONCURRENCY = 5;
const CLIENT_DOCUMENT_FILE_LIMIT = 10 * 1024 * 1024;

const mapWithConcurrency = async (items, limit, mapper) => {
  const results = new Array(items.length);
  let nextIndex = 0;

  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (nextIndex < items.length) {
      const currentIndex = nextIndex;
      nextIndex += 1;
      results[currentIndex] = await mapper(items[currentIndex], currentIndex);
    }
  });

  await Promise.all(workers);
  return results;
};

const clientsApi = axios.create({
  baseURL: `${API_URL}/clientsservice`,
  timeout: 15000,
});

const clientTasksApi = axios.create({
  baseURL: `${API_URL}/tasks/client-tasks`,
  timeout: 15000,
});

const clientDocumentsApi = axios.create({
  baseURL: `${API_URL}/client-documents`,
  timeout: 20000,
});

[clientsApi, clientTasksApi, clientDocumentsApi].forEach(instance => {
  instance.interceptors.request.use(config => {
    const token = getAuthToken();
    if (token) config.headers.Authorization = `Bearer ${token}`;
    return config;
  });
});

const formatDate = value => {
  if (!value) return 'Not set';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Not set';
  return date.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
};

const parseStoredJson = key => {
  try {
    const raw = accountStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

const getCompanyContext = user => {
  const companyDetails = parseStoredJson('companyDetails') || {};
  const rawCompany = accountStorage.getItem('company') || '';
  const parsedCompany = parseStoredJson('company') || {};
  const userCompany = typeof user?.company === 'object' ? user.company : {};

  const companyCode = String(
    accountStorage.getItem('companyCode') ||
    companyDetails.companyCode ||
    companyDetails.code ||
    parsedCompany.companyCode ||
    parsedCompany.code ||
    user?.companyCode ||
    userCompany.companyCode ||
    userCompany.code ||
    (rawCompany && !rawCompany.trim().startsWith('{') ? rawCompany : '')
  ).trim();

  return {
    companyCode,
    companyIdentifier:
      accountStorage.getItem('companyIdentifier') ||
      companyDetails._id ||
      companyDetails.id ||
      parsedCompany._id ||
      parsedCompany.id ||
      user?.companyIdentifier ||
      userCompany._id ||
      userCompany.id ||
      '',
  };
};

const getTasksFromResponse = response => {
  const data = response.data?.data;
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.tasks)) return data.tasks;
  return [];
};

const getStatsFromResponse = response => response.data?.data?.overall || response.data?.overall || null;

const formatBytes = bytes => {
  const size = Number(bytes || 0);
  if (!size) return '0 KB';
  if (size < 1024 * 1024) return `${Math.max(1, Math.round(size / 1024))} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
};

const formatUploadedDocument = doc => ({
  ...doc,
  name: doc.name || doc.originalName || 'Document',
  type: doc.type || 'Uploaded Document',
  category: doc.category || 'General',
  date: formatDate(doc.updatedAt || doc.createdAt),
  by: doc.uploadedBy || 'User',
  size: formatBytes(doc.size),
  icon: 'uploaded',
  isUploaded: true,
});

const getInitials = value => {
  const name = String(value || '').trim();
  if (!name) return 'CL';
  const parts = name.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
};

const getStatusClass = value => String(value || 'pending').toLowerCase().replace(/\s+/g, '-');

// Many plan tasks have no due date. The old fallback to createdAt showed the creation day
// ("21 May 2026") as if it were the due date, which looked six months overdue while the
// Overdue card said 0. Show "No due date" instead.
const getTaskDueDate = task => task.dueDate || task.dueDateTime || task.deadline || task.endDate || null;
const formatTaskDue = task => {
  const due = getTaskDueDate(task);
  return due ? formatDate(due) : 'No due date';
};
const isTaskUnassigned = task => !(
  task.assignedToName || task.assigneeName || task.assignedUserName || task.employeeName ||
  task.assignedTo || task.assignee || task.assigneeId ||
  (Array.isArray(task.assignedUsers) && task.assignedUsers.length)
);

const getNameFromValue = value => {
  if (!value) return '';
  if (typeof value === 'string') return value;
  return value.name || value.fullName || value.email || value.username || '';
};

const getAssignedName = task => {
  const assignedUsers = Array.isArray(task.assignedUsers)
    ? task.assignedUsers.map(getNameFromValue).filter(Boolean)
    : [];

  return (
    task.assignedToName ||
    task.assigneeName ||
    task.assignedUserName ||
    task.employeeName ||
    getNameFromValue(task.assignedTo) ||
    getNameFromValue(task.assignee) ||
    getNameFromValue(task.assigneeId) ||
    assignedUsers.join(', ') ||
    'Not assigned'
  );
};

const getDocumentKind = doc => {
  const source = `${doc.name || ''} ${doc.type || ''}`.toLowerCase();
  if (source.includes('pdf')) return 'PDF';
  if (source.includes('sheet') || source.includes('excel') || source.includes('xls')) return 'XLSX';
  if (source.includes('word') || source.includes('doc')) return 'DOCX';
  if (source.includes('zip')) return 'ZIP';
  return 'FILE';
};

const getTaskFilterLabel = filter => ({
  all: 'All Tasks',
  completed: 'Completed Tasks',
  'in-progress': 'In Progress Tasks',
  open: 'Open Tasks',
  overdue: 'Overdue Tasks',
}[filter] || 'All Tasks');

const taskMatchesFilter = (task, filter) => {
  if (filter === 'all') return true;
  const status = getStatusClass(getTaskStatus(task));
  if (filter === 'completed') return status === 'completed';
  if (filter === 'in-progress') return status === 'in-progress';
  if (filter === 'open') return status !== 'completed';
  if (filter === 'overdue') return status === 'overdue';
  return true;
};

const normalizePlanText = value => String(value || '').trim().toLowerCase();

const getTaskSubscription = (client, task) => {
  const subscriptions = Array.isArray(client?.subscription) ? client.subscription : [];
  if (!subscriptions.length) return null;

  const taskSubscriptionId = normalizePlanText(task.subscriptionId?._id || task.subscriptionId);
  if (taskSubscriptionId) {
    const match = subscriptions.find(sub => normalizePlanText(sub._id || sub.id) === taskSubscriptionId);
    if (match) return match;
  }

  if (task.subscriptionNo) {
    const match = subscriptions.find(sub => Number(sub.subscriptionNo) === Number(task.subscriptionNo));
    if (match) return match;
  }

  return subscriptions.find(sub => String(sub.status || '').toLowerCase() === 'active') || subscriptions[subscriptions.length - 1];
};

const isExtraClientTask = (client, task) => {
  if (task?.isPlanTask === false) return true;
  if (task?.isPlanTask === true) return false;

  const subscription = getTaskSubscription(client, task);
  const serviceName = normalizePlanText(task.serviceName || task.service);
  const taskName = normalizePlanText(getTaskTitle(task));
  const serviceSnapshot = (subscription?.servicesSnapshot || []).find(item => normalizePlanText(item.service) === serviceName);

  if (!serviceSnapshot) return Boolean(subscription?.servicesSnapshot?.length);

  return !(serviceSnapshot.tasks || []).some(item => normalizePlanText(item.name) === taskName);
};

const normalizeTaskStats = (tasks, apiStats = null) => {
  const calculated = calculateTaskStats(tasks);
  if (!apiStats) return calculated;

  const totalTasks = Number(apiStats.totalTasks ?? calculated.totalTasks);
  const completedTasks = Number(apiStats.completedTasks ?? calculated.completedTasks);
  const overdueTasks = Number(apiStats.overdueTasks ?? calculated.overdueTasks);
  const pendingTasks = Number(apiStats.pendingTasks ?? calculated.pendingTasks);

  return {
    totalTasks,
    completedTasks,
    overdueTasks,
    pendingTasks,
    inProgressTasks: Number(apiStats.inProgressTasks ?? calculated.inProgressTasks),
    completionRate: Number(apiStats.completionRate ?? (totalTasks ? Math.round((completedTasks / totalTasks) * 100) : 0)),
  };
};

const ActiveClientsOverview = () => {
  const navigate = useNavigate();
  const [clients, setClients] = useState([]);
  const [clientTaskMap, setClientTaskMap] = useState({});
  const [clientStatsMap, setClientStatsMap] = useState({});
  const [clientDocumentMap, setClientDocumentMap] = useState({});
  const [selectedClientId, setSelectedClientId] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [apiInfo, setApiInfo] = useState({ totalItems: 0, companyCode: '' });
  const [activeTab, setActiveTab] = useState('tasks');
  // Notes tab (Clients audit bug 10): notes per client id, plus the composer state.
  const [clientNotesMap, setClientNotesMap] = useState({});
  const [noteText, setNoteText] = useState('');
  const [noteFollowUp, setNoteFollowUp] = useState('');
  const [savingNote, setSavingNote] = useState(false);
  const [notesError, setNotesError] = useState('');
  const [taskFilter, setTaskFilter] = useState('all');
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [showTasksModal, setShowTasksModal] = useState(false);
  const [modalTasks, setModalTasks] = useState([]);
  const [modalTasksLoading, setModalTasksLoading] = useState(false);
  const [showDocumentsModal, setShowDocumentsModal] = useState(false);
  const [deleteCandidate, setDeleteCandidate] = useState(null);
  const [deletingDocument, setDeletingDocument] = useState(false);
  const [showAllServices, setShowAllServices] = useState(false);
  const [showServicesPopover, setShowServicesPopover] = useState(false);

  useEffect(() => {
    setShowAllServices(false);
    setShowServicesPopover(false);
  }, [selectedClientId]);

  const user = useMemo(() => {
    try {
      return JSON.parse(accountStorage.getItem('user') || '{}');
    } catch {
      return {};
    }
  }, []);

  const isClientUser = String(user?.companyRole || user?.role || '').toLowerCase() === 'client';

  // Company first, contact person second: "Ashutosh Rai" appeared 4 times in the list.
  const getClientPrimaryName = client => (
    String(client?.company || client?.businessName || client?.client || client?.name || client?.clientName || client?.contactPerson || 'Client').trim()
  );

  const getClientSubtitle = client => {
    if (!client) return 'Active Client';
    const primary = getClientPrimaryName(client);
    const company = String(client.company || client.businessName || '').trim();
    const code = client.clientCode || client.code || `CL-${String(client._id || '').slice(-4).toUpperCase()}`;
    if (company && company.toLowerCase() !== primary.toLowerCase()) {
      return `${company} • ${code}`;
    }
    const contact = String(client.client || client.contactPerson || '').trim();
    if (contact && contact.toLowerCase() !== primary.toLowerCase()) {
      return `${contact}${client.city ? ` • ${client.city}` : ''} • ${code}`;
    }
    if (client.city) {
      return `${client.city} • ${code}`;
    }
    return code;
  };

  const activeClients = useMemo(() => clients, [clients]);

  const enrichedClients = useMemo(() => (
    activeClients.map(client => {
      const tasks = clientTaskMap[client._id] || [];
      const stats = normalizeTaskStats(tasks, clientStatsMap[client._id]);
      const uploadedDocuments = (clientDocumentMap[client._id] || []).map(formatUploadedDocument);
      const documents = uploadedDocuments;
      const services = getClientServices(client);
      return { client, tasks, stats, documents, uploadedDocuments, services };
    })
  ), [activeClients, clientTaskMap, clientStatsMap, clientDocumentMap]);

  const filteredClients = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return enrichedClients;

    return enrichedClients.filter(({ client, services }) => {
      const haystack = [
        getClientPrimaryName(client),
        getClientDisplayName(client),
        client.company,
        client.clientCode,
        ...services,
      ].filter(Boolean).join(' ').toLowerCase();

      return haystack.includes(query);
    });
  }, [enrichedClients, search]);

  const selectedClient = useMemo(() => (
    enrichedClients.find(item => item.client._id === selectedClientId) || filteredClients[0] || null
  ), [enrichedClients, filteredClients, selectedClientId]);

  const totals = useMemo(() => (
    enrichedClients.reduce((acc, item) => ({
      totalTasks: acc.totalTasks + item.stats.totalTasks,
      completedTasks: acc.completedTasks + item.stats.completedTasks,
      pendingTasks: acc.pendingTasks + item.stats.pendingTasks,
      overdueTasks: acc.overdueTasks + item.stats.overdueTasks,
      documents: acc.documents + item.documents.length,
    }), {
      totalTasks: 0,
      completedTasks: 0,
      pendingTasks: 0,
      overdueTasks: 0,
      documents: 0,
    })
  ), [enrichedClients]);

  const selectedStats = selectedClient?.stats || {};
  const selectedTasks = selectedClient?.tasks || [];
  const selectedDocuments = selectedClient?.documents || [];
  const selectedName = selectedClient ? getClientPrimaryName(selectedClient.client) : '';
  const selectedInitials = getInitials(selectedName);
  const selectedServices = selectedClient?.services || [];
  const filteredSelectedTasks = useMemo(() => (
    selectedTasks.filter(task => taskMatchesFilter(task, taskFilter))
  ), [selectedTasks, taskFilter]);
  const filteredModalTasks = useMemo(() => (
    modalTasks.filter(task => taskMatchesFilter(task, taskFilter))
  ), [modalTasks, taskFilter]);

  useEffect(() => {
    if (!selectedClient?.client?._id || (!showTasksModal && taskFilter === 'all')) return undefined;

    const expectedTaskCount = Number(({
      completed: selectedClient.stats?.completedTasks,
      'in-progress': selectedClient.stats?.inProgressTasks,
      open: Math.max(0, Number(selectedClient.stats?.totalTasks || 0) - Number(selectedClient.stats?.completedTasks || 0)),
      overdue: selectedClient.stats?.overdueTasks,
      all: selectedClient.stats?.totalTasks,
    })[taskFilter] || 0);
    const alreadyLoadedForFilter = selectedTasks.filter(task => taskMatchesFilter(task, taskFilter));
    if (taskFilter !== 'all' && expectedTaskCount === 0) {
      setModalTasks(alreadyLoadedForFilter);
      return undefined;
    }
    if (expectedTaskCount > 0 && alreadyLoadedForFilter.length >= expectedTaskCount) {
      setModalTasks(taskFilter === 'all' ? selectedTasks : alreadyLoadedForFilter);
      return undefined;
    }

    let cancelled = false;
    const loadAllModalTasks = async () => {
      setModalTasksLoading(true);
      try {
        const clientId = selectedClient.client._id;
        const filterParams = taskFilter === 'completed'
          ? { completed: true }
          : (taskFilter === 'all' ? {} : { completed: false });
        const firstResponse = await clientTasksApi.get(`/client/${clientId}`, {
          params: { page: 1, limit: 100, ...filterParams },
        });
        const firstTasks = getTasksFromResponse(firstResponse);
        const total = Number(firstResponse.data?.total || firstResponse.data?.pagination?.total || firstTasks.length);
        const totalPages = Math.max(1, Math.ceil(total / 100));
        const remainingResponses = totalPages > 1
          ? await Promise.all(Array.from({ length: totalPages - 1 }, (_, index) => (
            clientTasksApi.get(`/client/${clientId}`, { params: { page: index + 2, limit: 100, ...filterParams } })
          )))
          : [];
        const allTasks = [
          ...firstTasks,
          ...remainingResponses.flatMap(getTasksFromResponse),
        ].map(task => ({ ...task, serviceName: task.serviceName || task.service }));
        if (!cancelled) {
          setModalTasks(allTasks);
          setClientTaskMap(current => {
            const existingTasks = current[clientId] || [];
            const mergedTasks = new Map(existingTasks.map(task => [String(task._id), task]));
            allTasks.forEach(task => mergedTasks.set(String(task._id), task));
            return { ...current, [clientId]: [...mergedTasks.values()] };
          });
        }
      } catch (err) {
        console.error(`Failed to load all tasks for ${selectedName}`, err);
        if (!cancelled) setModalTasks(selectedTasks);
      } finally {
        if (!cancelled) setModalTasksLoading(false);
      }
    };

    loadAllModalTasks();
    return () => { cancelled = true; };
  }, [showTasksModal, taskFilter, selectedClient?.client?._id]);

  const selectedClientIdForNotes = selectedClient?.client?._id;
  useEffect(() => {
    if (activeTab !== 'notes' || !selectedClientIdForNotes || clientNotesMap[selectedClientIdForNotes]) return undefined;
    let cancelled = false;
    clientsApi.get(`/${selectedClientIdForNotes}/notes`)
      .then(response => { if (!cancelled) setClientNotesMap(prev => ({ ...prev, [selectedClientIdForNotes]: response.data?.data || [] })); })
      .catch(err => { if (!cancelled) setNotesError(err.response?.data?.message || 'Could not load notes'); });
    return () => { cancelled = true; };
  }, [activeTab, selectedClientIdForNotes, clientNotesMap]);

  const handleSaveNote = async () => {
    const text = noteText.trim();
    if (!text || !selectedClientIdForNotes) return;
    setSavingNote(true);
    setNotesError('');
    try {
      const response = await clientsApi.post(`/${selectedClientIdForNotes}/notes`, {
        text,
        followUpAt: noteFollowUp ? new Date(noteFollowUp).toISOString() : null,
      });
      const note = response.data?.data;
      if (note) {
        setClientNotesMap(prev => ({ ...prev, [selectedClientIdForNotes]: [note, ...(prev[selectedClientIdForNotes] || [])] }));
      }
      setNoteText('');
      setNoteFollowUp('');
    } catch (err) {
      setNotesError(err.response?.data?.message || 'Could not save the note');
    } finally {
      setSavingNote(false);
    }
  };

  const applyTaskFilter = filter => {
    setTaskFilter(filter);
    setActiveTab('tasks');
  };

  const openTaskModal = (filter = taskFilter) => {
    applyTaskFilter(filter);
    setModalTasks(selectedTasks);
    setShowTasksModal(true);
  };

  const openDocumentsModal = () => {
    setActiveTab('documents');
    setShowDocumentsModal(true);
  };

  const handleSummaryCardKeyDown = (event, filter) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      applyTaskFilter(filter);
    }
  };

  const fetchActiveClients = async companyCode => {
    const params = {
      companyCode,
      limit: ACTIVE_CLIENTS_PAGE_SIZE,
      sortBy: 'client',
      sortOrder: 'asc',
    };
    const firstResponse = await clientsApi.get('/', { params: { ...params, page: 1 } });
    const pagination = firstResponse.data?.pagination || {};
    const allClients = [...(firstResponse.data?.data || [])];
    const totalPages = Number(pagination.totalPages ||
      Math.ceil(Number(pagination.totalItems || pagination.total || 0) / ACTIVE_CLIENTS_PAGE_SIZE) || 1);
    const pages = await mapWithConcurrency(
      Array.from({ length: Math.max(0, totalPages - 1) }, (_, index) => index + 2),
      RELATED_FETCH_CONCURRENCY,
      page => clientsApi.get('/', { params: { ...params, page } })
    );
    pages.forEach(response => allClients.push(...(response.data?.data || [])));
    return { clients: allClients, pagination };
  };

  const fetchClientTasks = async client => {
    try {
      const response = await clientTasksApi.get(`/client/${client._id}`, {
        params: { page: 1, limit: 50 },
      });
      return {
        tasks: getTasksFromResponse(response).map(task => ({
          ...task,
          serviceName: task.serviceName || task.service,
        })),
      };
    } catch (err) {
      console.error(`Failed to load tasks for ${getClientDisplayName(client)}`, err);
      return { tasks: [] };
    }
  };

  const fetchClientStats = async client => {
    try {
      const response = await clientTasksApi.get(`/client/${client._id}/stats`);
      return getStatsFromResponse(response);
    } catch (err) {
      console.error(`Failed to load task stats for ${getClientDisplayName(client)}`, err);
      return null;
    }
  };

  const fetchClientDocuments = async client => {
    try {
      const response = await clientDocumentsApi.get('/', {
        params: { clientId: client._id },
      });
      return response.data?.data || [];
    } catch (err) {
      console.error(`Failed to load documents for ${getClientDisplayName(client)}`, err);
      return [];
    }
  };

  const handleUploadDocument = async event => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !selectedClient?.client?._id) return;

    if (file.size > CLIENT_DOCUMENT_FILE_LIMIT) {
      setError('File size must be 10 MB or less.');
      return;
    }

    try {
      setUploading(true);
      setError('');

      const formData = new FormData();
      formData.append('clientId', selectedClient.client._id);
      formData.append('category', 'Company Upload');
      formData.append('document', file);

      const response = await clientDocumentsApi.post('/', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });

      const uploaded = response.data?.data;
      if (uploaded) {
        setClientDocumentMap(prev => ({
          ...prev,
          [selectedClient.client._id]: [uploaded, ...(prev[selectedClient.client._id] || [])],
        }));
      }
    } catch (err) {
      console.error('Document upload failed', err);
      setError(err.response?.data?.message || 'Document upload failed');
    } finally {
      setUploading(false);
    }
  };

  const handleDownloadDocument = async doc => {
    if (!doc?._id) return;

    try {
      const response = await clientDocumentsApi.get(`/${doc._id}/download`, {
        responseType: 'blob',
      });
      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement('a');
      link.href = url;
      link.download = doc.name || doc.originalName || 'document';
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      console.error('Document download failed', err);
      setError(err.response?.data?.message || 'Document download failed');
    }
  };

  const getDocumentFileName = doc => (
    doc?.name ||
    doc?.originalName ||
    doc?.storedName ||
    'document'
  );

  const getDocumentMimeType = (doc, response) => {
    const fileName = String(getDocumentFileName(doc)).toLowerCase();

    if (fileName.endsWith('.pdf')) return 'application/pdf';
    if (fileName.endsWith('.png')) return 'image/png';
    if (fileName.endsWith('.jpg') || fileName.endsWith('.jpeg')) return 'image/jpeg';
    if (fileName.endsWith('.webp')) return 'image/webp';
    if (fileName.endsWith('.gif')) return 'image/gif';
    if (fileName.endsWith('.svg')) return 'image/svg+xml';
    if (fileName.endsWith('.txt')) return 'text/plain';
    if (fileName.endsWith('.html') || fileName.endsWith('.htm')) return 'text/html';
    if (fileName.endsWith('.csv')) return 'text/csv';

    const headerType = (
      response?.headers?.['content-type'] ||
      doc?.mimeType ||
      doc?.type ||
      response?.data?.type ||
      ''
    ).split(';')[0].trim().toLowerCase();

    if (headerType && headerType !== 'application/octet-stream') {
      return headerType;
    }

    return 'application/pdf';
  };

  const canPreviewDocument = mimeType => {
    const type = String(mimeType || '').toLowerCase();
    return (
      type === 'application/pdf' ||
      type.startsWith('image/') ||
      type.startsWith('text/') ||
      type === 'text/html' ||
      type === 'text/csv'
    );
  };

  const escapeHtml = value => String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');

  const handleOpenDocument = async doc => {
    if (!doc?._id) return;

    let previewWindow = null;
    try {
      previewWindow = window.open('about:blank', '_blank');
      if (previewWindow && previewWindow.document) {
        previewWindow.document.write(`
          <!doctype html>
          <html>
            <head>
              <title>Opening ${escapeHtml(getDocumentFileName(doc))}...</title>
              <style>
                body {
                  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
                  display: flex; align-items: center; justify-content: center;
                  height: 100vh; margin: 0; background: #0f172a; color: #f8fafc;
                }
                .box { text-align: center; padding: 28px 36px; border-radius: 12px; background: #1e293b; border: 1px solid #334155; }
                .spinner { width: 36px; height: 36px; border: 3px solid #334155; border-top-color: #3b82f6; border-radius: 50%; animation: spin 0.8s linear infinite; margin: 0 auto 14px; }
                @keyframes spin { to { transform: rotate(360deg); } }
                p { margin: 0; font-size: 14px; color: #94a3b8; }
              </style>
            </head>
            <body>
              <div class="box">
                <div class="spinner"></div>
                <p>Opening ${escapeHtml(getDocumentFileName(doc))}...</p>
              </div>
            </body>
          </html>
        `);
        previewWindow.document.close();
      }
    } catch {
      // popup blocker handled
    }

    try {
      setError('');
      let response;
      try {
        response = await clientDocumentsApi.get(`/${doc._id}/view`, {
          responseType: 'blob',
        });
      } catch (viewErr) {
        // Fallback to /download endpoint if /view returns 404 or fails
        console.warn('View endpoint failed, falling back to download endpoint:', viewErr.message);
        response = await clientDocumentsApi.get(`/${doc._id}/download`, {
          responseType: 'blob',
        });
      }

      const mimeType = getDocumentMimeType(doc, response);
      const blob = new Blob([response.data], { type: mimeType });
      const url = window.URL.createObjectURL(blob);
      const fileName = getDocumentFileName(doc);

      if (!canPreviewDocument(mimeType)) {
        if (previewWindow && !previewWindow.closed) {
          previewWindow.close();
        }
        const link = document.createElement('a');
        link.href = url;
        link.download = fileName;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => window.URL.revokeObjectURL(url), 60000);
        return;
      }

      let navigated = false;
      if (previewWindow && !previewWindow.closed) {
        try {
          previewWindow.location.replace(url);
          navigated = true;
        } catch {
          try {
            previewWindow.location.href = url;
            navigated = true;
          } catch {
            navigated = false;
          }
        }
      }

      if (!navigated) {
        const opened = window.open(url, '_blank');
        if (!opened && previewWindow && !previewWindow.closed) {
          try {
            previewWindow.location.href = url;
          } catch {
            // ignore
          }
        }
      }

      setTimeout(() => window.URL.revokeObjectURL(url), 180000);
    } catch (err) {
      console.error('Document open failed', err);
      if (previewWindow && !previewWindow.closed) {
        previewWindow.close();
      }
      let errMsg = 'Document open failed';
      if (err.response?.data instanceof Blob) {
        try {
          const parsed = JSON.parse(await err.response.data.text());
          errMsg = parsed.message || errMsg;
        } catch {
          // keep fallback errMsg
        }
      } else if (err.response?.data?.message) {
        errMsg = err.response.data.message;
      } else if (err.message) {
        errMsg = err.message;
      }
      setError(errMsg);
    }
  };

  const requestDeleteDocument = doc => {
    if (!doc?.canDelete) {
      setError('Only the uploader can delete this document');
      return;
    }
    setDeleteCandidate(doc);
  };

  const handleConfirmDeleteDocument = async () => {
    if (!deleteCandidate?._id || !selectedClient?.client?._id) return;

    try {
      setDeletingDocument(true);
      setError('');
      await clientDocumentsApi.delete(`/${deleteCandidate._id}`);
      setClientDocumentMap(prev => ({
        ...prev,
        [selectedClient.client._id]: (prev[selectedClient.client._id] || []).filter(doc => doc._id !== deleteCandidate._id),
      }));
      setDeleteCandidate(null);
    } catch (err) {
      console.error('Document delete failed', err);
      setError(err.response?.data?.message || 'Document delete failed');
    } finally {
      setDeletingDocument(false);
    }
  };

  const loadData = async () => {
    if (isClientUser) {
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      setError('');

      const { companyCode } = getCompanyContext(user);

      if (!companyCode) {
        setClients([]);
        setClientTaskMap({});
        setClientStatsMap({});
        setApiInfo({ totalItems: 0, companyCode: '' });
        setError('Company code not found. Please login again.');
        return;
      }

      const { clients: loadedClients } = await fetchActiveClients(companyCode);
      const active = loadedClients;
      // Show the list right away; task counters fill in when the summary request returns.
      setClients(loadedClients);
      setLoading(false);

      let bulkStatsMap = {};
      if (active.length > 0) {
        try {
          const bulkRes = await clientTasksApi.get('/summary/bulk', {
            params: { clientIds: active.map(c => c._id).join(',') }
          });
          const summaries = bulkRes.data?.data || {};
          bulkStatsMap = Object.fromEntries(
            active.map(client => {
              const s = summaries[client._id] || {};
              const total = Number(s.total || 0);
              const completed = Number(s.completed || 0);
              return [
                client._id,
                {
                  totalTasks: total,
                  completedTasks: completed,
                  pendingTasks: Number(s.pending || 0),
                  overdueTasks: Number(s.overdue || 0),
                  inProgressTasks: Number(s.inProgress || 0),
                  completionRate: total ? Math.round((completed / total) * 100) : 0,
                }
              ];
            })
          );
        } catch {
          bulkStatsMap = {};
        }
      }

      setClients(loadedClients);
      setClientStatsMap(bulkStatsMap);
      setApiInfo({ totalItems: active.length, companyCode });
      const storedClientId = accountStorage.getItem(CLIENT_PORTAL_SELECTED_CLIENT_KEY);
      setSelectedClientId(current => {
        if (storedClientId && active.some(client => client._id === storedClientId)) {
          return storedClientId;
        }
        return active.some(client => client._id === current) ? current : active[0]?._id || '';
      });
    } catch (err) {
      console.error('Failed to load active clients overview', err);
      setError(err.response?.data?.message || 'Failed to load active clients');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  // Listen to global client selection events (e.g. from Sidebar switcher)
  useEffect(() => {
    const handlePortalSelection = (e) => {
      const nextId = e?.detail?.clientId;
      if (nextId) {
        setSelectedClientId(nextId);
        setTaskFilter('all');
        setActiveTab('tasks');
      }
    };
    window.addEventListener(CLIENT_PORTAL_SELECTION_EVENT, handlePortalSelection);
    return () => {
      window.removeEventListener(CLIENT_PORTAL_SELECTION_EVENT, handlePortalSelection);
    };
  }, []);

  useEffect(() => {
    const clientObj = selectedClient?.client;
    if (!clientObj?._id) return undefined;
    let cancelled = false;
    const clientId = clientObj._id;

    const loadSelectedClientDetails = async () => {
      try {
        const [taskResult, statsResult, docsResult] = await Promise.all([
          fetchClientTasks(clientObj),
          fetchClientStats(clientObj),
          fetchClientDocuments(clientObj),
        ]);
        if (cancelled) return;
        setClientTaskMap(prev => ({ ...prev, [clientId]: taskResult.tasks }));
        if (statsResult) {
          setClientStatsMap(prev => ({ ...prev, [clientId]: statsResult }));
        }
        setClientDocumentMap(prev => ({ ...prev, [clientId]: docsResult }));
      } catch (err) {
        if (!cancelled) console.error('Failed to lazy-load selected client details', err);
      }
    };

    loadSelectedClientDetails();
    return () => { cancelled = true; };
  }, [selectedClient?.client?._id]);

  if (isClientUser) {
    return (
      <section className="ActiveClientsOverview-page">
        <div className="ActiveClientsOverview-empty">
          <FiAlertCircle />
          <h2>Employee access only</h2>
          <p>This client work overview is available for company users, not client portal users.</p>
        </div>
      </section>
    );
  }

  return (
    <section className="ActiveClientsOverview-page">


      {error && (
        <div className="ActiveClientsOverview-alert">
          <FiAlertCircle /> {error}
        </div>
      )}

      {loading ? (
        <CIISLoader />
      ) : (
        <div className="ActiveClientsOverview-layout">
          <aside className="ActiveClientsOverview-clientList">
            <div className="ActiveClientsOverview-listTitle">
              <span><FiUsers /></span>
              <strong>Clients ({activeClients.length})</strong>
            </div>
            <label className="ActiveClientsOverview-search">
              <FiSearch />
              <input
                type="search"
                value={search}
                onChange={event => setSearch(event.target.value)}
                placeholder="Search company, contact or code"
                aria-label="Search clients"
              />
            </label>

            <div className="ActiveClientsOverview-clientRows">
              {filteredClients.length === 0 ? (
                <div className="ActiveClientsOverview-empty ActiveClientsOverview-listEmpty">
                  <FiBriefcase />
                  <h2>No clients found</h2>
                  <p>Active clients will appear here once they are added in client management.</p>
                </div>
              ) : filteredClients.map(({ client }) => {
                const name = getClientPrimaryName(client);
                return (
                  <button
                    key={client._id}
                    type="button"
                    className={`ActiveClientsOverview-clientRow ${selectedClient?.client._id === client._id ? 'is-selected' : ''}`}
                    onClick={() => {
                      setSelectedClientId(client._id);
                      accountStorage.setItem(CLIENT_PORTAL_SELECTED_CLIENT_KEY, String(client._id));
                      accountStorage.setItem("client", JSON.stringify(client));
                      window.dispatchEvent(new CustomEvent(CLIENT_PORTAL_SELECTION_EVENT, {
                        detail: { clientId: client._id, client }
                      }));
                      setTaskFilter('all');
                      setActiveTab('tasks');
                    }}
                  >
                    <span className="ActiveClientsOverview-avatar">{getInitials(name)}</span>
                    <span className="ActiveClientsOverview-clientText">
                      <strong>{name}</strong>
                      <small>{getClientSubtitle(client)}</small>
                    </span>
                    {(() => {
                      // Real status: On hold / Plan expired / Active, instead of "Active" for everyone.
                      const status = getClientStatus(client);
                      return <em className={`ActiveClientsOverview-status--${status.tone}`}>{status.label}</em>;
                    })()}
                    <FiChevronRight />
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              className="ActiveClientsOverview-viewAll"
              onClick={() => navigate('/ciisUser/emp-client')}
            >
              View All Clients <FiChevronRight />
            </button>
          </aside>

          <main className="ActiveClientsOverview-main">
            {selectedClient ? (
              <>
                <section className="ActiveClientsOverview-hero">
                  <div className="ActiveClientsOverview-profile">
                    <span className="ActiveClientsOverview-profileAvatar">{selectedInitials}</span>
                    <div>
                      <div className="ActiveClientsOverview-nameLine">
                        <h1>{selectedName}</h1>
                        <span className={`ActiveClientsOverview-status--${getClientStatus(selectedClient.client).tone}`}>{getClientStatus(selectedClient.client).label}</span>
                      </div>
                      <p>
                        {getClientSubtitle(selectedClient.client)}
                      </p>
                      <div className="ActiveClientsOverview-serviceLine">
                        <small>Services:</small>
                        {(showAllServices ? selectedServices : selectedServices.slice(0, 4)).map((service, index) => {
                          const label = typeof service === 'string' ? service : (service?.service || service?.name || `Service ${index + 1}`);
                          return <span key={`${label}-${index}`}>{label}</span>;
                        })}
                        {selectedServices.length > 4 && !showAllServices && (
                          <div
                            className="ActiveClientsOverview-moreServicesWrap"
                            onMouseEnter={() => setShowServicesPopover(true)}
                            onMouseLeave={() => setShowServicesPopover(false)}
                          >
                            <button
                              type="button"
                              className="ActiveClientsOverview-moreServicesBtn"
                              onClick={() => setShowAllServices(true)}
                              title={selectedServices.slice(4).map(s => (typeof s === 'string' ? s : s?.service || s?.name || '')).filter(Boolean).join(', ')}
                              aria-label={`Show ${selectedServices.length - 4} more services`}
                            >
                              +{selectedServices.length - 4}
                            </button>
                            {showServicesPopover && (
                              <div className="ActiveClientsOverview-servicesPopover">
                                <span className="ActiveClientsOverview-servicesPopoverTitle">
                                  Remaining Services ({selectedServices.length - 4})
                                </span>
                                <div className="ActiveClientsOverview-servicesPopoverList">
                                  {selectedServices.slice(4).map((service, index) => {
                                    const label = typeof service === 'string' ? service : (service?.service || service?.name || `Service ${index + 5}`);
                                    return <span key={`${label}-${index}`}>{label}</span>;
                                  })}
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                        {selectedServices.length > 4 && showAllServices && (
                          <button
                            type="button"
                            className="ActiveClientsOverview-moreServicesBtn ActiveClientsOverview-lessBtn"
                            onClick={() => setShowAllServices(false)}
                          >
                            Show Less
                          </button>
                        )}
                        {!selectedServices.length && <em>No services assigned</em>}
                      </div>
                    </div>
                  </div>

                  <div className="ActiveClientsOverview-profileActions">
                    <div className="ActiveClientsOverview-profileActionRow">
                      {/* Opens the full client page instead of a pop-up that repeated the header numbers. */}
                      <button type="button" onClick={() => navigate(`/ciisUser/emp-client/${selectedClient.client._id}`, { state: { client: selectedClient.client } })}><FiUser /> Open client profile</button>
                    </div>
                    <div className="ActiveClientsOverview-contactRow">
                      <a
                        className={`ActiveClientsOverview-contactBtn ${getCallLink(selectedClient.client.phone) ? '' : 'is-disabled'}`}
                        href={getCallLink(selectedClient.client.phone) || undefined}
                        title={selectedClient.client.phone ? `Call ${selectedClient.client.phone}` : 'No phone number saved'}
                      ><FiPhone /> Call</a>
                      <a
                        className={`ActiveClientsOverview-contactBtn ActiveClientsOverview-contactBtn--whatsapp ${getWhatsAppLink(selectedClient.client.phone) ? '' : 'is-disabled'}`}
                        href={getWhatsAppLink(selectedClient.client.phone, `Hello ${selectedClient.client.client || ''},`) || undefined}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={selectedClient.client.phone ? 'WhatsApp' : 'No phone number saved'}
                      ><FiMessageCircle /> WhatsApp</a>
                    </div>
                    <label className="ActiveClientsOverview-uploadSecondary" title={selectedClient ? `Upload document for ${selectedName}` : 'Select a client first'}>
                      <FiUploadCloud /> {uploading ? 'Uploading...' : 'Upload Document'}
                      <input
                        type="file"
                        onChange={handleUploadDocument}
                        disabled={uploading || !selectedClient}
                        accept=".pdf,.doc,.docx,.xls,.xlsx,.jpg,.jpeg,.png,.webp,.txt"
                      />
                    </label>
                  </div>

                  <div className="ActiveClientsOverview-summaryGrid">
                    <article
                      className={taskFilter === 'all' ? 'is-active' : ''}
                      role="button"
                      tabIndex={0}
                      onClick={() => applyTaskFilter('all')}
                      onKeyDown={event => handleSummaryCardKeyDown(event, 'all')}
                    >
                      <span className="tone-blue"><FiBriefcase /></span>
                      <div><p>Total Tasks</p><strong>{selectedStats.totalTasks || 0}</strong></div>
                      <button type="button" onClick={event => { event.stopPropagation(); openTaskModal('all'); }}>View all tasks <FiChevronRight /></button>
                    </article>
                    <article
                      className={taskFilter === 'completed' ? 'is-active' : ''}
                      role="button"
                      tabIndex={0}
                      onClick={() => applyTaskFilter('completed')}
                      onKeyDown={event => handleSummaryCardKeyDown(event, 'completed')}
                    >
                      <span className="tone-green"><FiCheckCircle /></span>
                      <div><p>Completed</p><strong>{selectedStats.completedTasks || 0}</strong></div>
                      <button type="button" onClick={event => { event.stopPropagation(); openTaskModal('completed'); }}>View completed <FiChevronRight /></button>
                    </article>
                    {/* 49 total = 11 completed + 38 pending, but there was no Pending card and
                        "In Progress 0" hid the 38 open tasks. This card shows all open work. */}
                    <article
                      className={taskFilter === 'open' ? 'is-active' : ''}
                      role="button"
                      tabIndex={0}
                      onClick={() => applyTaskFilter('open')}
                      onKeyDown={event => handleSummaryCardKeyDown(event, 'open')}
                    >
                      <span className="tone-orange"><FiClock /></span>
                      <div>
                        <p>Open</p>
                        <strong>{Math.max(0, (selectedStats.totalTasks || 0) - (selectedStats.completedTasks || 0))}</strong>
                        <small className="ActiveClientsOverview-cardHint">{selectedStats.inProgressTasks || 0} in progress</small>
                      </div>
                      <button type="button" onClick={event => { event.stopPropagation(); openTaskModal('open'); }}>View open <FiChevronRight /></button>
                    </article>
                    <article
                      className={taskFilter === 'overdue' ? 'is-active' : ''}
                      role="button"
                      tabIndex={0}
                      onClick={() => applyTaskFilter('overdue')}
                      onKeyDown={event => handleSummaryCardKeyDown(event, 'overdue')}
                    >
                      <span className="tone-red"><FiAlertTriangle /></span>
                      <div><p>Overdue</p><strong>{selectedStats.overdueTasks || 0}</strong></div>
                      <button type="button" onClick={event => { event.stopPropagation(); openTaskModal('overdue'); }}>View overdue <FiChevronRight /></button>
                    </article>
                    <article
                      className={taskFilter === 'all' ? 'is-active' : ''}
                      role="button"
                      tabIndex={0}
                      onClick={() => applyTaskFilter('all')}
                      onKeyDown={event => handleSummaryCardKeyDown(event, 'all')}
                    >
                      <span className="tone-purple"><FiBarChart2 /></span>
                      <div><p>Completion Rate</p><strong>{selectedStats.completionRate || 0}%</strong></div>
                      <i><b style={{ width: `${selectedStats.completionRate || 0}%` }} /></i>
                    </article>
                  </div>
                </section>

                {(() => {
                  // Recommended next actions: flag what needs doing instead of hiding it (audit 6).
                  const openTasks = selectedTasks.filter(task => getStatusClass(getTaskStatus(task)) !== 'completed');
                  const unassigned = openTasks.filter(isTaskUnassigned).length;
                  const noDue = openTasks.filter(task => !getTaskDueDate(task)).length;
                  const renewal = getRenewalInfo(selectedClient.client);
                  const items = [
                    unassigned > 0 && `${unassigned} open task${unassigned === 1 ? ' is' : 's are'} not assigned to anyone`,
                    noDue > 0 && `${noDue} open task${noDue === 1 ? ' has' : 's have'} no due date`,
                    renewal.daysLeft !== null && renewal.daysLeft < 0 && `Plan ${renewal.label.toLowerCase()} – send a renewal reminder`,
                    renewal.daysLeft !== null && renewal.daysLeft >= 0 && renewal.daysLeft <= 30 && `Plan ${renewal.label.toLowerCase()}`,
                  ].filter(Boolean);
                  if (!items.length) return null;
                  return (
                    <section className="ActiveClientsOverview-nextActions" aria-label="Recommended next actions">
                      <strong><FiAlertTriangle /> Needs attention</strong>
                      <ul>{items.map(item => <li key={item}>{item}</li>)}</ul>
                    </section>
                  );
                })()}

                <section className="ActiveClientsOverview-tabsPanel">
                  <nav className="ActiveClientsOverview-tabs">
                    {[
                      ['tasks', 'Tasks'],
                      ['documents', `Documents (${selectedDocuments.length})`],
                      ['details', 'Client Details'],
                      ['notes', 'Notes'],
                    ].map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        className={activeTab === id ? 'active' : ''}
                        onClick={() => setActiveTab(id)}
                      >
                        {label}
                      </button>
                    ))}
                  </nav>

                  <div className="ActiveClientsOverview-workGrid">
                    <div className="ActiveClientsOverview-taskTable">
                      {activeTab === 'tasks' ? (
                        <table>
                          <thead>
                            <tr>
                              <th>Task</th>
                              <th>Status</th>
                              <th>Due Date</th>
                              <th>Assigned To</th>
                            </tr>
                          </thead>
                          <tbody>
                            {filteredSelectedTasks.slice(0, 5).map(task => {
                              const status = getTaskStatus(task);
                              const assigned = getAssignedName(task);
                              const isExtra = isExtraClientTask(selectedClient.client, task);
                              return (
                                <tr key={task._id || `${getTaskTitle(task)}-${task.createdAt}`}>
                                  <td>
                                    <div className="ActiveClientsOverview-taskNameCell">
                                      <span>{getTaskTitle(task)}</span>
                                      {isExtra && <b>Extra</b>}
                                    </div>
                                  </td>
                                  <td><span className={`status-${getStatusClass(status)}`}>{status}</span></td>
                                  <td className={getTaskDueDate(task) ? '' : 'ActiveClientsOverview-noDue'}>{formatTaskDue(task)}</td>
                                  <td>
                                    <div className="ActiveClientsOverview-assignee">
                                      <span>{getInitials(assigned)}</span>
                                      {assigned}
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                            {!filteredSelectedTasks.length && (
                              <tr>
                                <td colSpan="4">
                                  {modalTasksLoading
                                    ? `Loading ${getTaskFilterLabel(taskFilter).toLowerCase()}...`
                                    : `No ${getTaskFilterLabel(taskFilter).toLowerCase()} found for this client.`}
                                </td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      ) : (
                        activeTab === 'details' ? (
                          // Real contact details instead of "details are shown in the profile header".
                          <dl className="ActiveClientsOverview-detailsGrid">
                            <div><dt><FiUser /> Contact person</dt><dd>{selectedClient.client.client || '—'}</dd></div>
                            <div><dt><FiPhone /> Phone</dt><dd>{selectedClient.client.phone ? <a href={getCallLink(selectedClient.client.phone)}>{selectedClient.client.phone}</a> : '—'}</dd></div>
                            <div><dt><FiMail /> Email</dt><dd>{selectedClient.client.email ? <a href={`mailto:${selectedClient.client.email}`}>{selectedClient.client.email}</a> : '—'}</dd></div>
                            <div><dt><FiMapPin /> Address</dt><dd>{[selectedClient.client.address, selectedClient.client.city, selectedClient.client.state].filter(Boolean).join(', ') || '—'}</dd></div>
                            <div><dt><FiFileText /> GST / PAN</dt><dd>{[selectedClient.client.gst, selectedClient.client.pan].filter(Boolean).join(' · ') || '—'}</dd></div>
                            <div><dt><FiBriefcase /> Plan</dt><dd>{getPlanLabel(selectedClient.client)}</dd></div>
                            <div><dt><FiClock /> Renewal</dt><dd>{getRenewalInfo(selectedClient.client).label}{getRenewalInfo(selectedClient.client).detail ? ` (${getRenewalInfo(selectedClient.client).detail})` : ''}</dd></div>
                            <div><dt><FiUsers /> Account managers</dt><dd>{(selectedClient.client.projectManager || []).join(', ') || '—'}</dd></div>
                          </dl>
                        ) : activeTab === 'notes' ? (
                          <div className="ActiveClientsOverview-notes">
                            <label className="ActiveClientsOverview-noteComposer">
                              <span>New note</span>
                              <textarea
                                value={noteText}
                                onChange={event => setNoteText(event.target.value)}
                                placeholder="Summarise the call or meeting…"
                                rows={3}
                                maxLength={2000}
                              />
                            </label>
                            <div className="ActiveClientsOverview-noteActions">
                              <label>
                                <span>Follow-up (optional)</span>
                                <input type="datetime-local" value={noteFollowUp} onChange={event => setNoteFollowUp(event.target.value)} />
                              </label>
                              <button type="button" onClick={handleSaveNote} disabled={savingNote || !noteText.trim()}>
                                {savingNote ? 'Saving…' : 'Save note'}
                              </button>
                            </div>
                            {notesError && <p className="ActiveClientsOverview-notesError">{notesError}</p>}
                            <ul className="ActiveClientsOverview-noteList">
                              {(clientNotesMap[selectedClient.client._id] || []).map(note => (
                                <li key={note._id || note.createdAt}>
                                  <p>{note.text}</p>
                                  <small>
                                    {note.authorName || 'Team member'} · {formatClientDate(note.createdAt)}
                                    {note.followUpAt ? ` · Follow up ${formatClientDate(note.followUpAt)}` : ''}
                                  </small>
                                </li>
                              ))}
                              {clientNotesMap[selectedClient.client._id] && !clientNotesMap[selectedClient.client._id].length && (
                                <li className="ActiveClientsOverview-noteEmpty">No notes yet. Add the first note above.</li>
                              )}
                            </ul>
                          </div>
                        ) : (
                          <div className="ActiveClientsOverview-placeholder">
                            {`${selectedDocuments.length} documents are available in the recent documents panel.`}
                          </div>
                        )
                      )}
                      <button type="button" className="ActiveClientsOverview-tableFooter" onClick={() => openTaskModal(taskFilter)}>
                        View All Tasks <FiChevronRight />
                      </button>
                    </div>

                    <div className="ActiveClientsOverview-docPanel">
                      <div className="ActiveClientsOverview-docHeader">
                        <h2>Recent Documents</h2>
                        <button type="button" onClick={openDocumentsModal}>View All</button>
                      </div>
                      <div className="ActiveClientsOverview-docList">
                        {selectedDocuments.slice(0, 5).map(doc => {
                          const kind = getDocumentKind(doc);
                          return (
                            <div
                              key={`${doc._id || doc.name}-${doc.category}`}
                              className="ActiveClientsOverview-docRow"
                              role="button"
                              tabIndex={0}
                              onClick={() => handleOpenDocument(doc)}
                              onKeyDown={event => {
                                if (event.key === 'Enter' || event.key === ' ') {
                                  event.preventDefault();
                                  handleOpenDocument(doc);
                                }
                              }}
                            >
                              <span className={`ActiveClientsOverview-fileIcon file-${kind.toLowerCase()}`}>{kind}</span>
                              <div>
                                <strong>{doc.name}</strong>
                                <small>{kind} <b /> {doc.size}</small>
                              </div>
                              <p>{doc.date}<small>{doc.by}</small></p>
                              {doc.isUploaded && (
                                <div className="ActiveClientsOverview-docActions">
                                  <button
                                    type="button"
                                    className="ActiveClientsOverview-downloadButton"
                                    onClick={event => {
                                      event.stopPropagation();
                                      handleDownloadDocument(doc);
                                    }}
                                    aria-label={`Download ${doc.name}`}
                                  >
                                    <FiDownload />
                                  </button>
                                  {doc.canDelete && (
                                    <button
                                      type="button"
                                      className="ActiveClientsOverview-deleteButton"
                                      onClick={event => {
                                        event.stopPropagation();
                                        requestDeleteDocument(doc);
                                      }}
                                      aria-label={`Delete ${doc.name}`}
                                    >
                                      <FiTrash2 />
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                        {!selectedDocuments.length && <p className="ActiveClientsOverview-docEmpty">No documents uploaded yet.</p>}
                      </div>
                      <button type="button" className="ActiveClientsOverview-tableFooter" onClick={openDocumentsModal}>
                        View All Documents <FiChevronRight />
                      </button>
                    </div>
                  </div>
                </section>
              </>
            ) : (
              <div className="ActiveClientsOverview-empty">
                <FiBriefcase />
                <h2>No clients found</h2>
                <p>Active clients will appear here once they are added in client management.</p>
              </div>
            )}
          </main>
        </div>
      )}

      {showProfileModal && selectedClient && (
        <div className="ActiveClientsOverview-modalBackdrop" role="presentation" onClick={() => setShowProfileModal(false)}>
          <section className="ActiveClientsOverview-modal ActiveClientsOverview-profileModal" role="dialog" aria-modal="true" aria-label="Client profile" onClick={event => event.stopPropagation()}>
            <header>
              <div>
                <span className="ActiveClientsOverview-profileAvatar">{selectedInitials}</span>
                <div>
                  <h2>{selectedName}</h2>
                  <p>{getClientSubtitle(selectedClient.client)}</p>
                </div>
              </div>
              <button type="button" aria-label="Close profile" onClick={() => setShowProfileModal(false)}><FiX /></button>
            </header>
            <div className="ActiveClientsOverview-profileDetails">
              <article><span>Status</span><strong>{getClientStatus(selectedClient.client).label}</strong></article>
              <article><span>Total Tasks</span><strong>{selectedStats.totalTasks || 0}</strong></article>
              <article><span>Documents</span><strong>{selectedDocuments.length}</strong></article>
              <article><span>Completion</span><strong>{selectedStats.completionRate || 0}%</strong></article>
            </div>
            <div className="ActiveClientsOverview-modalServices">
              <h3>Services</h3>
              <div>
                {selectedServices.length ? selectedServices.map(service => <span key={service}>{service}</span>) : <em>No services assigned</em>}
              </div>
            </div>
          </section>
        </div>
      )}

      {showTasksModal && selectedClient && (
        <div className="ActiveClientsOverview-modalBackdrop ActiveClientsOverview-taskModalBackdrop" role="presentation" onClick={() => setShowTasksModal(false)}>
          <section className="ActiveClientsOverview-modal ActiveClientsOverview-wideModal" role="dialog" aria-modal="true" aria-label="All client tasks" onClick={event => event.stopPropagation()}>
            <header>
              <div>
                <h2>{getTaskFilterLabel(taskFilter)}</h2>
                <p>{selectedName} - {modalTasksLoading ? 'Loading tasks...' : `${filteredModalTasks.length} tasks`}</p>
              </div>
              <button type="button" aria-label="Close tasks" onClick={() => setShowTasksModal(false)}><FiX /></button>
            </header>
            <div className="ActiveClientsOverview-modalFilters">
              {['all', 'completed', 'open', 'overdue'].map(filter => (
                <button
                  key={filter}
                  type="button"
                  className={taskFilter === filter ? 'active' : ''}
                  onClick={() => applyTaskFilter(filter)}
                >
                  {getTaskFilterLabel(filter)}
                </button>
              ))}
            </div>
            <div className="ActiveClientsOverview-modalTable">
              <table>
                <thead>
                  <tr>
                    <th>Task</th>
                    <th>Status</th>
                    <th>Due Date</th>
                    <th>Assigned To</th>
                    <th>Service</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredModalTasks.map(task => {
                    const status = getTaskStatus(task);
                    const assigned = getAssignedName(task);
                    const isExtra = isExtraClientTask(selectedClient.client, task);
                    return (
                      <tr key={task._id || `${getTaskTitle(task)}-${task.createdAt}`}>
                        <td>
                          <div className="ActiveClientsOverview-taskNameCell">
                            <span>{getTaskTitle(task)}</span>
                            {isExtra && <b>Extra</b>}
                          </div>
                        </td>
                        <td><span className={`status-${getStatusClass(status)}`}>{status}</span></td>
                        <td className={getTaskDueDate(task) ? '' : 'ActiveClientsOverview-noDue'}>{formatTaskDue(task)}</td>
                        <td>{assigned}</td>
                        <td>{task.serviceName || task.service || 'Service task'}</td>
                      </tr>
                    );
                  })}
                  {!modalTasksLoading && !filteredModalTasks.length && (
                    <tr><td colSpan="5">No {getTaskFilterLabel(taskFilter).toLowerCase()} found.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {showDocumentsModal && selectedClient && (
        <div className="ActiveClientsOverview-modalBackdrop" role="presentation" onClick={() => setShowDocumentsModal(false)}>
          <section className="ActiveClientsOverview-modal ActiveClientsOverview-wideModal" role="dialog" aria-modal="true" aria-label="All client documents" onClick={event => event.stopPropagation()}>
            <header>
              <div>
                <h2>All Documents</h2>
                <p>{selectedName} - {selectedDocuments.length} documents</p>
              </div>
              <button type="button" aria-label="Close documents" onClick={() => setShowDocumentsModal(false)}><FiX /></button>
            </header>
            <div className="ActiveClientsOverview-modalDocs">
              {selectedDocuments.map(doc => {
                const kind = getDocumentKind(doc);
                return (
                  <div
                    key={`${doc._id || doc.name}-${doc.category}`}
                    className="ActiveClientsOverview-docRow"
                    role="button"
                    tabIndex={0}
                    onClick={() => handleOpenDocument(doc)}
                    onKeyDown={event => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        handleOpenDocument(doc);
                      }
                    }}
                  >
                    <span className={`ActiveClientsOverview-fileIcon file-${kind.toLowerCase()}`}>{kind}</span>
                    <div>
                      <strong>{doc.name}</strong>
                      <small>{doc.category} - {kind} - {doc.size} - {doc.by}</small>
                    </div>
                    <p>{doc.date}</p>
                    {doc.isUploaded && (
                      <div className="ActiveClientsOverview-docActions">
                        <button
                          type="button"
                          onClick={event => {
                            event.stopPropagation();
                            handleDownloadDocument(doc);
                          }}
                          aria-label={`Download ${doc.name}`}
                        >
                          <FiDownload />
                        </button>
                        {doc.canDelete && (
                          <button
                            type="button"
                            className="ActiveClientsOverview-deleteButton"
                            onClick={event => {
                              event.stopPropagation();
                              requestDeleteDocument(doc);
                            }}
                            aria-label={`Delete ${doc.name}`}
                          >
                            <FiTrash2 />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
              {!selectedDocuments.length && <p className="ActiveClientsOverview-docEmpty">No documents uploaded yet.</p>}
            </div>
          </section>
        </div>
      )}

      {deleteCandidate && (
        <div className="ActiveClientsOverview-modalBackdrop" role="presentation" onClick={() => !deletingDocument && setDeleteCandidate(null)}>
          <section className="ActiveClientsOverview-modal ActiveClientsOverview-confirmModal" role="dialog" aria-modal="true" aria-label="Confirm document delete" onClick={event => event.stopPropagation()}>
            <header>
              <div>
                <h2>Delete Document?</h2>
                <p>{deleteCandidate.name || deleteCandidate.originalName || 'Document'}</p>
              </div>
              <button type="button" aria-label="Close delete confirmation" onClick={() => setDeleteCandidate(null)} disabled={deletingDocument}><FiX /></button>
            </header>
            <div className="ActiveClientsOverview-confirmBody">
              <FiAlertTriangle />
              <p>This document will move to trash. Only the uploader can delete uploaded documents.</p>
            </div>
            <footer className="ActiveClientsOverview-confirmActions">
              <button type="button" onClick={() => setDeleteCandidate(null)} disabled={deletingDocument}>Cancel</button>
              <button type="button" className="is-danger" onClick={handleConfirmDeleteDocument} disabled={deletingDocument}>
                {deletingDocument ? 'Deleting...' : 'Delete'}
              </button>
            </footer>
          </section>
        </div>
      )}
    </section>
  );


};

export default ActiveClientsOverview;
