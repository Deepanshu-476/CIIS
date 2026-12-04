import { accountStorage } from '../utils/authSession';
import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useParams, useSearchParams } from 'react-router-dom';
import { toast } from 'react-toastify';
import { FiAlertTriangle, FiExternalLink, FiFile, FiImage, FiLoader, FiMessageSquare, FiTrash2, FiX } from 'react-icons/fi';
import axios from '../utils/axiosConfig';
import {
  getCurrentUserId,
  getStoredUser,
  getPageAccessUserIds,
  hasPageAccess,
  isCompanyPageOwner,
  getUserPageScope,
  loadPagePermission
} from '../utils/pageAccess';
import './CompanyAssetManagement.css';

const CompanyAssetManagement = () => {
  const { branchId: routeBranchId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedBranchId = routeBranchId || searchParams.get('branch') || searchParams.get('branchId') || '';
  const [assets, setAssets] = useState([]);
  const [requests, setRequests] = useState([]);
  const [branches, setBranches] = useState([]);
  const [selectedBranchId, setSelectedBranchId] = useState(requestedBranchId);
  const [loadingBranches, setLoadingBranches] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [loading, setLoading] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [companyInfo, setCompanyInfo] = useState(null);
  const [updatingStatus, setUpdatingStatus] = useState(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [viewMode, setViewMode] = useState('table');
  const [selectedAsset, setSelectedAsset] = useState(null);
  const [showDetailsModal, setShowDetailsModal] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(null);
  const [deletingAsset, setDeletingAsset] = useState(false);
  const [quantity, setQuantity] = useState('1');
  const [editingCommentReq, setEditingCommentReq] = useState(null);
  const [commentText, setCommentText] = useState('');
  const [previewCommentImage, setPreviewCommentImage] = useState(null);
  const [animateIn, setAnimateIn] = useState(false);
  const [pagePermLoading, setPagePermLoading] = useState(true);
  const [canViewAssets, setCanViewAssets] = useState(false);
  const [canEditAssets, setCanEditAssets] = useState(false);
  const [canDeleteAssets, setCanDeleteAssets] = useState(false);
  const [allowedBranchIds, setAllowedBranchIds] = useState(null);
  const [editBranchIds, setEditBranchIds] = useState(null);
  const [deleteBranchIds, setDeleteBranchIds] = useState(null);
  const deleteModalRef = useRef(null);
  const deleteCancelButtonRef = useRef(null);
  const deleteTriggerRef = useRef(null);
  const deletingAssetRef = useRef(false);
  const isModalOpen = Boolean(showForm || showDetailsModal || showDeleteConfirm || editingCommentReq);

  useEffect(() => {
    let active = true;
    const loadPermissions = async () => {
      try {
        const pagePerm = await loadPagePermission('/ciisUser/company-assets');
        if (!active) return;
        const currentUser = getStoredUser();
        const currentUserId = getCurrentUserId();
        const isMaster = isCompanyPageOwner(currentUser);
        const entitled = pagePerm?.entitled !== false;
        const canView = entitled && (isMaster || hasPageAccess(pagePerm, currentUserId, 'view'));
        const canEdit = entitled && (isMaster || hasPageAccess(pagePerm, currentUserId, 'edit'));
        const canDelete = entitled && (isMaster || hasPageAccess(pagePerm, currentUserId, 'delete'));

        setCanViewAssets(canView);
        setCanEditAssets(canEdit);
        setCanDeleteAssets(canDelete);

        let branchScope = null;
        if (!isMaster) {
          const scope = getUserPageScope(pagePerm, currentUserId, 'view');
          if (scope && Array.isArray(scope.branchIds) && scope.branchIds.length > 0 && !scope.branchIds.includes('all')) {
            branchScope = scope.branchIds;
          }
        }
        setAllowedBranchIds(branchScope);
        const actionBranchScope = (action) => {
          if (isMaster) return null;
          const scope = getUserPageScope(pagePerm, currentUserId, action);
          return scope?.branchIds?.length && !scope.branchIds.includes('all') ? scope.branchIds : null;
        };
        setEditBranchIds(actionBranchScope('edit'));
        setDeleteBranchIds(actionBranchScope('delete'));

        if (branchScope && branchScope.length > 0) {
          if (!selectedBranchId || !branchScope.includes(String(selectedBranchId))) {
            setSelectedBranchId(branchScope[0]);
          }
        }
      } catch (err) {
        console.error('Failed to load company-assets page permissions:', err);
        if (active) {
          setCanViewAssets(false);
          setCanEditAssets(false);
          setCanDeleteAssets(false);
        }
      } finally {
        if (active) setPagePermLoading(false);
      }
    };

    loadPermissions();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (pagePermLoading || !canViewAssets) return;
    const user = getUser();
    const companyId = resolveCompanyId(user);
    const companyCode = resolveCompanyCode(user);
    fetchAssets();
    fetchRequests();
    getCompanyInfo(user);
    fetchBranches(companyId, companyCode, user, allowedBranchIds);
    setAnimateIn(true);
  }, [selectedBranchId, pagePermLoading, canViewAssets, allowedBranchIds]);

  useEffect(() => {
    if (allowedBranchIds && allowedBranchIds.length > 0) {
      if (requestedBranchId && allowedBranchIds.includes(String(requestedBranchId))) {
        setSelectedBranchId(requestedBranchId);
      } else {
        setSelectedBranchId(allowedBranchIds[0]);
      }
    } else {
      setSelectedBranchId(requestedBranchId);
    }
  }, [requestedBranchId, allowedBranchIds]);

  useEffect(() => {
    if (!isModalOpen) return undefined;

    const bodyOverflow = document.body.style.overflow;
    const bodyPaddingRight = document.body.style.paddingRight;
    const htmlOverflow = document.documentElement.style.overflow;
    const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;

    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    if (scrollbarWidth > 0) {
      document.body.style.paddingRight = `${scrollbarWidth}px`;
    }

    return () => {
      document.body.style.overflow = bodyOverflow;
      document.body.style.paddingRight = bodyPaddingRight;
      document.documentElement.style.overflow = htmlOverflow;
    };
  }, [isModalOpen]);

  useEffect(() => {
    deletingAssetRef.current = deletingAsset;
  }, [deletingAsset]);

  useEffect(() => {
    if (!showDeleteConfirm) return undefined;

    deleteTriggerRef.current = document.activeElement;
    const focusTimer = window.setTimeout(() => deleteCancelButtonRef.current?.focus(), 0);
    const handleDeleteModalKeyDown = (event) => {
      if (event.key === 'Escape' && !deletingAssetRef.current) {
        event.preventDefault();
        setShowDeleteConfirm(null);
        return;
      }

      if (event.key !== 'Tab' || !deleteModalRef.current) return;
      const focusable = [...deleteModalRef.current.querySelectorAll(
        'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'
      )];
      if (focusable.length === 0) return;

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleDeleteModalKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', handleDeleteModalKeyDown);
      deleteTriggerRef.current?.focus?.();
    };
  }, [showDeleteConfirm]);

  const getRecordId = (record) => {
    if (!record) return '';
    if (typeof record === 'object') return record._id || record.id || '';
    return record;
  };

  const looksLikeObjectId = (value) => /^[a-f\d]{24}$/i.test(String(value || ''));

  const normalizeStatus = (status) => String(status || '').trim().toLowerCase().replace(/[\s-]+/g, '_');

  const getCommentAttachmentUrl = (imagePath) => {
    if (!imagePath) return '';
    if (/^(https?:|data:|blob:)/i.test(imagePath)) return imagePath;
    const apiBase = String(axios.defaults.baseURL || '').replace(/\/+$/, '');
    return `${apiBase}/${String(imagePath).replace(/^\/+/, '')}`;
  };

  const formatCommentDate = (comment) => {
    const value = comment?.addedAt || comment?.createdAt || comment?.updatedAt;
    if (!value) return '';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '' : date.toLocaleString();
  };

  const isImageComment = (comment) => (
    String(comment?.mimeType || '').startsWith('image/') ||
    /\.(jpe?g|png|webp|gif)$/i.test(String(comment?.image || ''))
  );

  const getRequestAssetId = (request) => getRecordId(
    request?.assetId ||
    request?.asset ||
    request?.companyAsset
  );

  const getCompanyFromStorage = () => {
    try {
      const companyStr = accountStorage.getItem('company') || accountStorage.getItem('companyDetails');
      return companyStr ? JSON.parse(companyStr) : null;
    } catch (error) {
      console.error('Error parsing company data:', error);
      return null;
    }
  };

  const resolveCompanyId = (user) => (
    getRecordId(getCompanyFromStorage()) ||
    getRecordId(getCompanyFromStorage()?.company) ||
    getRecordId(getCompanyFromStorage()?.companyId) ||
    getRecordId(user?.company) ||
    getRecordId(user?.companyId) ||
    getRecordId(user?.company_id) ||
    getRecordId(user?.companyDetails) ||
    getRecordId(user?.companyDetails?.company) ||
    getRecordId(user?.companyDetails?.companyId) ||
    getRecordId(user?.companyDetails?._id) ||
    getRecordId(user?.companyDetails?.id)
  );

  const resolveCompanyName = (user) => (
    getCompanyFromStorage()?.companyName ||
    getCompanyFromStorage()?.name ||
    user?.companyName ||
    user?.companyDetails?.companyName ||
    'Your Company'
  );

  const resolveCompanyCode = (user) => (
    getCompanyFromStorage()?.companyCode ||
    getCompanyFromStorage()?.code ||
    user?.companyCode ||
    user?.companyDetails?.companyCode ||
    'N/A'
  );

  const getBranchId = (record) => getRecordId(record?.branch || record?.branchId);

  const getRequestBranchId = (request) => (
    getBranchId(request) ||
    getBranchId(request?.asset) ||
    getBranchId(request?.user)
  );

  const getRequestBranchValue = (request) => (
    request?.branch ||
    request?.branchId ||
    request?.asset?.branch ||
    request?.asset?.branchId ||
    request?.user?.branch ||
    request?.user?.branchId
  );

  const getDepartmentLabel = (departmentValue) => {
    if (!departmentValue) return 'N/A';
    if (typeof departmentValue === 'object') {
      return departmentValue.name || departmentValue.departmentName || departmentValue.title || 'N/A';
    }
    return looksLikeObjectId(departmentValue) ? 'N/A' : departmentValue;
  };

  const getRequestDepartmentLabel = (request) => {
    if (request?.departmentName) return request.departmentName;
    const requestDepartment = getDepartmentLabel(request?.department);
    if (requestDepartment !== 'N/A') return requestDepartment;
    return getDepartmentLabel(request?.user?.department);
  };

  const normalizeBranch = (branchValue) => {
    const branchId = getRecordId(branchValue);
    if (!branchId) return null;

    if (typeof branchValue === 'object') {
      return {
        ...branchValue,
        _id: branchId,
        id: branchValue.id || branchId,
        name: branchValue.name || branchValue.branchName || branchValue.title || 'Assigned Branch',
        branchCode: branchValue.branchCode || branchValue.code || '',
      };
    }

    return {
      _id: branchId,
      id: branchId,
      name: 'Assigned Branch',
      branchCode: '',
    };
  };

  const getFallbackBranches = (user) => {
    const companyData = getCompanyFromStorage();
    const branchSources = [
      user?.branchDetails,
      user?.branch,
      user?.branchId,
      user?.branch_id,
      user?.companyDetails?.branchDetails,
      user?.companyDetails?.branch,
      user?.companyDetails?.branchId,
      companyData?.branchDetails,
      companyData?.branch,
      companyData?.branchId,
    ];

    return branchSources
      .map(normalizeBranch)
      .filter(Boolean)
      .filter((branch, index, list) => (
        list.findIndex(item => getRecordId(item) === getRecordId(branch)) === index
      ));
  };

  const getBranchLabel = (branchValue) => {
    const branchId = getRecordId(branchValue);
    const branch = branches.find(br => getRecordId(br) === branchId) || (typeof branchValue === 'object' ? branchValue : null);
    if (!branch) return 'Unassigned';
    return branch.branchCode ? `${branch.name} (${branch.branchCode})` : branch.name;
  };

  const selectedBranchLabel = selectedBranchId
    ? getBranchLabel(selectedBranchId)
    : (allowedBranchIds && allowedBranchIds.length > 0 ? 'Permitted Branches' : 'All Branches');

  
  const getUser = () => {
    try {
      let userStr = accountStorage.getItem('superAdmin');
      if (!userStr) userStr = accountStorage.getItem('user');

      
      if (userStr) {
        const user = JSON.parse(userStr);
        return user;
      }
      return null;
    } catch (error) {
      console.error('Error parsing user data:', error);
      return null;
    }
  };

  
  const getCompanyInfo = (currentUser = null) => {
    const user = currentUser || getUser();
    if (user) {
      setCompanyInfo({
        name: resolveCompanyName(user),
        code: resolveCompanyCode(user),
        id: resolveCompanyId(user)
      });
    }
  };

  const fetchBranches = async (companyId, companyCode = '', currentUser = null, branchScope = allowedBranchIds) => {
    if (!companyId && !companyCode) {
      const fallback = getFallbackBranches(currentUser || getUser());
      const filtered = branchScope && branchScope.length > 0
        ? fallback.filter(b => branchScope.includes(String(getRecordId(b))))
        : fallback;
      setBranches(filtered);
      return;
    }

    try {
      setLoadingBranches(true);
      const attempts = [
        companyId ? { url: `/branches/company/${companyId}` } : null,
      ].filter(Boolean);

      let branchData = [];
      let lastError = null;

      for (const attempt of attempts) {
        try {
          const response = await axios.get(attempt.url, {
            ...(attempt.config || {}),
            _skipErrorNotify: true,
          });
          branchData =
            response.data?.branches ||
            response.data?.data ||
            (Array.isArray(response.data) ? response.data : []);

          if (Array.isArray(branchData) && branchData.length > 0) break;
        } catch (error) {
          lastError = error;
        }
      }

      let resolvedBranches = Array.isArray(branchData) && branchData.length > 0
        ? branchData
        : getFallbackBranches(currentUser || getUser());

      if (branchScope && branchScope.length > 0) {
        resolvedBranches = resolvedBranches.filter(b => branchScope.includes(String(getRecordId(b))));
      }

      setBranches(resolvedBranches);

      if (!selectedBranchId && resolvedBranches.length === 1) {
        setSelectedBranchId(getRecordId(resolvedBranches[0]));
      }

      if ((!branchData || branchData.length === 0) && lastError) {
        console.error('Error fetching branches:', lastError);
      }
    } catch (err) {
      console.error('Error fetching branches:', err);
      const fallback = getFallbackBranches(currentUser || getUser());
      const filtered = branchScope && branchScope.length > 0
        ? fallback.filter(b => branchScope.includes(String(getRecordId(b))))
        : fallback;
      setBranches(filtered);
    } finally {
      setLoadingBranches(false);
    }
  };

  
  const fetchAssets = async () => {
    try {
      setLoading(true);
      const params = { page: 1, limit: 100, ...(selectedBranchId ? { branch: selectedBranchId } : {}) };
      const response = await axios.get('/company-assets', { params });
      if (response.data.success) {
        
        const assetsWithStatus = (response.data.assets || []).map(asset => ({
          ...asset,
          status: asset.status || 'Available'
        }));
        setAssets(assetsWithStatus);
      } else {
        toast.error(response.data.message || 'Failed to load assets');
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to load company assets');
    } finally {
      setLoading(false);
    }
  };

  const fetchRequests = async () => {
    try {
      const params = { page: 1, limit: 100, ...(selectedBranchId ? { branch: selectedBranchId } : {}) };
      const res = await axios.get('/asset-requests/all', { params });
      setRequests(res.data.requests || []);
    } catch (err) {
      console.error(err);
      toast.error(err.response?.data?.message || err.response?.data?.error || 'Failed to load asset requests');
    }
  };

  const handleCommentEditOpen = (req) => {
    setEditingCommentReq(req);
    setCommentText('');
  };

  const handleCommentUpdate = async () => {
    if (!canEditAssets) {
      toast.error('You do not have permission to add comments');
      return;
    }
    try {
      await axios.patch(`/asset-requests/update/${editingCommentReq._id}`, {
        adminComment: commentText,
      });
      toast.success("Comment added successfully");
      setCommentText('');
      setEditingCommentReq(null);
      fetchRequests();
    } catch (err) {
      toast.error("Failed to add comment");
      console.error(err);
    }
  };

  
  const handleSubmit = async (e) => {
    e.preventDefault();
    
    if (!canEditAssets) {
      toast.error('You do not have permission to create company assets');
      return;
    }

    if (!name.trim()) {
      toast.error('Asset name is required');
      return;
    }

    if (!selectedBranchId) {
      toast.error('Please select a branch');
      return;
    }
    if (editBranchIds && !editBranchIds.includes(String(selectedBranchId))) {
      toast.error('You do not have permission to create assets in this branch');
      return;
    }

    try {
      setLoading(true);
      const response = await axios.post('/company-assets', {
        name: name.trim(),
        description: description.trim(),
        quantity: Math.max(1, Number(quantity) || 1),
        branch: selectedBranchId
      });
      
      if (response.data.success) {
        toast.success('Company asset created successfully!');
        setName('');
        setDescription('');
        setQuantity('1');
        setShowForm(false);
        fetchAssets();
      } else {
        toast.error(response.data.message || 'Failed to create asset');
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to create company asset');
    } finally {
      setLoading(false);
    }
  };

  
  const handleStatusChange = async (id, newStatus) => {
    if (!canEditAssets) {
      toast.error('You do not have permission to update asset status');
      return;
    }
    const targetAsset = assets.find(asset => String(asset._id) === String(id));
    const targetBranchId = getRecordId(targetAsset?.branch);
    if (editBranchIds && (!targetBranchId || !editBranchIds.includes(String(targetBranchId)))) {
      toast.error('You do not have permission to update assets in this branch');
      return;
    }
    try {
      setUpdatingStatus(id);
      const response = await axios.put(`/company-assets/${id}/status`, { 
        status: newStatus 
      });
      
      if (response.data.success) {
        toast.success(`Status updated to ${newStatus}`);
        setAssets(prevAssets => 
          prevAssets.map(asset => 
            asset._id === id 
              ? { ...asset, status: newStatus }
              : asset
          )
        );
      } else {
        toast.error(response.data.message || 'Failed to update status');
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to update status');
    } finally {
      setUpdatingStatus(null);
    }
  };

  
  const handleDelete = async (id) => {
    if (deletingAsset || !id) return;

    if (!canDeleteAssets) {
      toast.error('You do not have permission to delete company assets');
      return;
    }
    const targetAsset = assets.find(asset => String(asset._id) === String(id));
    const targetBranchId = getRecordId(targetAsset?.branch);
    if (deleteBranchIds && (!targetBranchId || !deleteBranchIds.includes(String(targetBranchId)))) {
      toast.error('You do not have permission to delete assets in this branch');
      return;
    }

    try {
      setDeletingAsset(true);
      const response = await axios.delete(`/company-assets/${id}`);
      
      if (response.data.success) {
        toast.success('Company asset deleted successfully!');
        setAssets(prevAssets => prevAssets.filter(asset => asset._id !== id));
        setShowDeleteConfirm(null);
        await fetchAssets();
      } else {
        toast.error(response.data.message || 'Failed to delete asset');
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to delete company asset');
    } finally {
      setDeletingAsset(false);
    }
  };

  
  const getStatusBadge = (status, assignedUsersCount) => {
    
    const safeStatus = (status && typeof status === 'string') ? status : 'Available';
    
    const statusConfig = {
      'Available': { color: '#10b981', icon: '✅', label: 'Available', bg: '#d1fae5', border: '#a7f3d0' },
      'Assigned': { color: '#3b82f6', icon: '👤', label: 'Assigned', bg: '#dbeafe', border: '#bfdbfe' },
      'Maintenance': { color: '#f59e0b', icon: '🔧', label: 'Maintenance', bg: '#fed7aa', border: '#fdba74' },
    };
    
    
    const config = statusConfig[safeStatus] || statusConfig['Available'];
    const displayStatus = statusConfig[safeStatus] ? safeStatus : 'Available';
    
    return (
      <span className={`status-badge-new status-${displayStatus.toLowerCase()}`}>
        <span className="status-icon-new">{config.icon}</span>
        <span className="status-label-new">{config.label}</span>
        {Number.isFinite(assignedUsersCount) && assignedUsersCount > 0 && <span className="status-assigned-count">{assignedUsersCount}</span>}
      </span>
    );
  };

  
  const getFilteredAssets = () => {
    let filtered = [...assets];

    if (selectedBranchId) {
      filtered = filtered.filter(asset => {
        const assetBranchId = getBranchId(asset);
        return !assetBranchId || assetBranchId === selectedBranchId;
      });
    }
    
    if (statusFilter !== 'all') {
      filtered = filtered.filter(asset => normalizeStatus(asset.status) === statusFilter);
    }
    
    if (searchTerm.trim()) {
      const term = searchTerm.toLowerCase();
      filtered = filtered.filter(asset => 
        (asset.name && asset.name.toLowerCase().includes(term)) ||
        (asset.description && asset.description.toLowerCase().includes(term))
      );
    }
    
    return filtered;
  };

  
  const viewAssetDetails = (asset) => {
    setSelectedAsset(asset);
    setShowDetailsModal(true);
  };

  const filteredAssets = getFilteredAssets();
  const filteredRequests = selectedBranchId
    ? requests.filter(req => getRequestBranchId(req) === selectedBranchId)
    : requests;
  const user = getUser();
  const assignedAssetIds = new Set(
    filteredRequests
      .filter(req => normalizeStatus(req.status) === 'approved')
      .map(getRequestAssetId)
      .filter(Boolean)
  );
  const totalAssetsCount = filteredAssets.length;
  const assignedAssetsCount = filteredAssets.filter(asset => (
    normalizeStatus(asset.status) === 'assigned' || assignedAssetIds.has(getRecordId(asset))
  )).length;
  const maintenanceAssetsCount = filteredAssets.filter(asset => normalizeStatus(asset.status) === 'maintenance').length;
  const availableAssetsCount = filteredAssets.filter(asset => (
    normalizeStatus(asset.status) === 'available' && !assignedAssetIds.has(getRecordId(asset))
  )).length;

  const handleBranchFilterChange = (branchId) => {
    setSelectedBranchId(branchId);
    const nextParams = new URLSearchParams(searchParams);
    if (branchId) {
      nextParams.set('branch', branchId);
    } else {
      nextParams.delete('branch');
      nextParams.delete('branchId');
    }
    setSearchParams(nextParams, { replace: true });
  };

  
  if (!user) {
    return (
      <div className="ca-login-prompt-enhanced">
        <div className="ca-login-card-enhanced">
          <div className="ca-login-icon-enhanced">🔐</div>
          <h3>Authentication Required</h3>
          <p>Please log in to access company assets.</p>
          <button className="ca-login-btn" onClick={() => window.location.href = '/login'}>
            Go to Login
          </button>
        </div>
      </div>
    );
  }

  if (pagePermLoading) {
    return (
      <div className="ca-container-enhanced" style={{ minHeight: '60vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ textAlign: 'center', color: '#6b7280' }}>
          <FiLoader size={36} style={{ animation: 'spin 1s linear infinite' }} />
          <p style={{ marginTop: '12px', fontSize: '14px' }}>Loading permissions...</p>
        </div>
      </div>
    );
  }

  if (!canViewAssets) {
    return (
      <div className="ca-container-enhanced" style={{ minHeight: '60vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '40px 20px' }}>
        <div style={{
          maxWidth: '500px',
          width: '100%',
          backgroundColor: '#fff',
          borderRadius: '16px',
          padding: '40px 32px',
          textAlign: 'center',
          boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.1), 0 8px 10px -6px rgba(0, 0, 0, 0.1)',
          border: '1px solid #fee2e2'
        }}>
          <div style={{
            width: '64px',
            height: '64px',
            borderRadius: '50%',
            backgroundColor: '#fee2e2',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            marginBottom: '16px'
          }}>
            <FiAlertTriangle size={32} color="#dc2626" />
          </div>
          <h3 style={{ fontSize: '20px', fontWeight: 600, color: '#111827', margin: '0 0 8px 0' }}>
            Access Denied
          </h3>
          <p style={{ fontSize: '14px', color: '#6b7280', margin: '0 0 24px 0', lineHeight: 1.5 }}>
            You do not have permission to view <strong>Company Assets</strong>. Please contact your company administrator to grant access in Page Management.
          </p>
          <button
            className="ca-btn-enhanced ca-btn-primary-enhanced"
            onClick={() => window.history.back()}
            style={{ padding: '8px 20px', display: 'inline-flex', alignItems: 'center', gap: '8px', margin: '0 auto' }}
          >
            Go Back
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={`ca-container-enhanced ${animateIn ? 'fade-in' : ''}`}>
      
      <div className="ca-header-enhanced">
        <div className="ca-header-content-enhanced">
          <div className="ca-header-left-enhanced">
            <div className="ca-header-icon-enhanced">
              <svg width="32" height="32" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M20 7L12 3L4 7L12 11L20 7Z" stroke="white" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                <path d="M4 12L12 16L20 12" stroke="white" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                <path d="M4 17L12 21L20 17" stroke="white" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
            </div>
            <div>
              <h1>Asset Management</h1>
              <p>Track, manage, and monitor your company inventory</p>
            </div>
          </div>
          <div className="ca-header-right-enhanced">
            <div className="ca-branch-badge-enhanced">
              <span className="ca-branch-dot-enhanced"></span>
              <div>
                <div className="ca-branch-label-enhanced">Branch</div>
                <div className="ca-branch-name-enhanced">{selectedBranchLabel}</div>
              </div>
            </div>
            <div className="ca-company-badge-enhanced">
              <span className="ca-company-icon-enhanced">🏢</span>
              <div>
                <div className="ca-company-name-enhanced">{companyInfo?.name || 'Your Company'}</div>
                <div className="ca-company-code-enhanced">ID: {companyInfo?.code}</div>
              </div>
            </div>
            <div className="ca-user-badge-enhanced">
              <div className="ca-user-avatar-enhanced" style={{ background: `linear-gradient(135deg, #667eea, #764ba2)` }}>
                {user.name?.charAt(0).toUpperCase()}
              </div>
              <div>
                <div className="ca-user-name-enhanced">{user.name}</div>
                <div className="ca-user-email-enhanced">{user.email}</div>
              </div>
            </div>
          </div>
        </div>
      </div>

      
      <div className="ca-stats-grid-enhanced">
        <div className="ca-stat-card-enhanced stat-total">
          <div className="ca-stat-icon-enhanced">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
              <rect x="2" y="7" width="20" height="14" rx="2" />
              <path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" />
            </svg>
          </div>
          <div className="ca-stat-info-enhanced">
            <div className="ca-stat-value-enhanced">{totalAssetsCount}</div>
            <div className="ca-stat-label-enhanced">Total Assets</div>
          </div>
          <div className="stat-progress">
            <div className="progress-bar" style={{ width: '100%' }}></div>
          </div>
        </div>
        <div className="ca-stat-card-enhanced stat-available">
          <div className="ca-stat-icon-enhanced">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
              <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
              <polyline points="22 4 12 14.01 9 11.01" />
            </svg>
          </div>
          <div className="ca-stat-info-enhanced">
            <div className="ca-stat-value-enhanced">{availableAssetsCount}</div>
            <div className="ca-stat-label-enhanced">Available</div>
          </div>
          <div className="stat-progress">
            <div className="progress-bar" style={{ width: `${totalAssetsCount ? (availableAssetsCount / totalAssetsCount) * 100 : 0}%` }}></div>
          </div>
        </div>
        <div className="ca-stat-card-enhanced stat-assigned">
          <div className="ca-stat-icon-enhanced">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
              <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
              <circle cx="12" cy="7" r="4" />
            </svg>
          </div>
          <div className="ca-stat-info-enhanced">
            <div className="ca-stat-value-enhanced">{assignedAssetsCount}</div>
            <div className="ca-stat-label-enhanced">Assigned</div>
          </div>
          <div className="stat-progress">
            <div className="progress-bar" style={{ width: `${totalAssetsCount ? (assignedAssetsCount / totalAssetsCount) * 100 : 0}%` }}></div>
          </div>
        </div>
        <div className="ca-stat-card-enhanced stat-maintenance">
          <div className="ca-stat-icon-enhanced">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
              <path d="M22 12A10 10 0 0 0 12 2v10l-4.5 4.5" />
              <path d="M12 22a10 10 0 0 0 10-10" />
            </svg>
          </div>
          <div className="ca-stat-info-enhanced">
            <div className="ca-stat-value-enhanced">{maintenanceAssetsCount}</div>
            <div className="ca-stat-label-enhanced">Maintenance</div>
          </div>
          <div className="stat-progress">
            <div className="progress-bar" style={{ width: `${totalAssetsCount ? (maintenanceAssetsCount / totalAssetsCount) * 100 : 0}%` }}></div>
          </div>
        </div>
      </div>

      
      <div className="ca-action-bar-enhanced">
        <div className="ca-action-left-enhanced">
          {canEditAssets && (
            <button 
              className={`ca-btn-enhanced ca-btn-primary-enhanced ${!showForm ? 'pulse-animation' : ''}`}
              onClick={() => setShowForm(!showForm)}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M12 5v14M5 12h14" />
              </svg>
              <span>{showForm ? 'Cancel' : 'Add New Asset'}</span>
            </button>
          )}
          
          <div className="ca-view-toggle-enhanced">
            <button 
              className={`ca-view-btn-enhanced ${viewMode === 'table' ? 'active' : ''}`}
              onClick={() => setViewMode('table')}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <rect x="3" y="3" width="18" height="18" rx="2" />
                <path d="M3 9h18M3 15h18M9 3v18M15 3v18" />
              </svg>
              Assets
            </button>
            <button 
              className={`ca-view-btn-enhanced ${viewMode === 'grid' ? 'active' : ''}`}
              onClick={() => setViewMode('grid')}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <rect x="3" y="3" width="7" height="7" rx="1" />
                <rect x="14" y="3" width="7" height="7" rx="1" />
                <rect x="3" y="14" width="7" height="7" rx="1" />
                <rect x="14" y="14" width="7" height="7" rx="1" />
              </svg>
              Requests
            </button>
          </div>
        </div>
        
        <div className="ca-action-right-enhanced">
          <div className="ca-search-box-enhanced">
            <span className="ca-search-icon-enhanced">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="11" cy="11" r="8" />
                <path d="m21 21-4.35-4.35" />
              </svg>
            </span>
            <input
              type="text"
              placeholder="Search assets..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="ca-search-input-enhanced"
            />
            {searchTerm && (
              <button className="ca-search-clear-enhanced" onClick={() => setSearchTerm('')}>✕</button>
            )}
          </div>
          
          <select
            className="ca-filter-select-enhanced"
            value={selectedBranchId}
            onChange={(e) => handleBranchFilterChange(e.target.value)}
            disabled={loadingBranches || branches.length === 0}
          >
            {(!allowedBranchIds || allowedBranchIds.length === 0) ? (
              <option value="">
                {loadingBranches
                  ? 'Loading branches...'
                  : branches.length === 0
                    ? 'No branches'
                    : 'All Branches'}
              </option>
            ) : branches.length > 1 ? (
              <option value="">All Permitted Branches</option>
            ) : null}
            {branches.map(branch => (
              <option key={branch._id || branch.id} value={branch._id || branch.id}>
                {branch.name} ({branch.branchCode})
              </option>
            ))}
          </select>

          <select 
            className="ca-filter-select-enhanced"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="all">All Status</option>
            <option value="Available">✅ Available</option>
            <option value="Assigned">👤 Assigned</option>
            <option value="Maintenance">🔧 Maintenance</option>
          </select>
        </div>
      </div>

      
      {showForm && createPortal((
        <div className="ca-modal-overlay-enhanced" onClick={() => setShowForm(false)}>
          <div className="ca-form-card-enhanced" onClick={(e) => e.stopPropagation()}>
            <div className="ca-form-header-enhanced">
              <div className="ca-form-title-wrap-enhanced">
                <span className="ca-form-title-icon-enhanced" aria-hidden="true">
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M5 7h14l-1 12H6L5 7Z" />
                    <path d="M8 7V5h8v2M10 11h4" />
                  </svg>
                </span>
                <div>
                  <h3>Create New Asset</h3>
                  <p>Add asset details and inventory information</p>
                </div>
              </div>
              <button type="button" className="ca-close-btn-enhanced" onClick={() => setShowForm(false)} aria-label="Close create asset form">✕</button>
            </div>
            <form onSubmit={handleSubmit}>
              <div className="ca-form-body-enhanced">
              <div className="ca-asset-section-title-enhanced">
                <span aria-hidden="true" />
                <h4>Asset Details</h4>
              </div>
              <div className="ca-form-group-enhanced">
                <label>
                  Branch <span className="ca-required-enhanced">*</span>
                </label>
                <select
                  value={selectedBranchId}
                  onChange={(e) => handleBranchFilterChange(e.target.value)}
                  disabled={loading || loadingBranches || branches.length === 0}
                  className="ca-form-input-enhanced"
                  required
                >
                  <option value="">
                    {loadingBranches
                      ? 'Loading branches...'
                      : branches.length === 0
                        ? 'No branches available'
                        : 'Select Branch'}
                  </option>
                  {branches.map(branch => (
                    <option key={branch._id || branch.id} value={branch._id || branch.id}>
                      {branch.name} ({branch.branchCode})
                    </option>
                  ))}
                </select>
              </div>
              <div className="ca-asset-fields-grid-enhanced">
                <div className="ca-form-group-enhanced">
                  <label>
                    Asset Name <span className="ca-required-enhanced">*</span>
                  </label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Enter asset name"
                    disabled={loading}
                    className="ca-form-input-enhanced"
                  />
                </div>
                <div className="ca-form-group-enhanced">
                  <label>Quantity</label>
                  <div className="ca-quantity-stepper-enhanced">
                    <button type="button" onClick={() => setQuantity(String(Math.max(1, (Number(quantity) || 1) - 1)))} disabled={loading || Number(quantity) <= 1} aria-label="Decrease quantity">−</button>
                    <input type="number" min="1" value={quantity} onChange={(e) => setQuantity(e.target.value)} onBlur={() => setQuantity(String(Math.max(1, Number(quantity) || 1)))} disabled={loading} aria-label="Asset quantity" />
                    <button type="button" onClick={() => setQuantity(String((Number(quantity) || 0) + 1))} disabled={loading} aria-label="Increase quantity">+</button>
                  </div>
                </div>
              </div>
              <div className="ca-form-group-enhanced">
                <label>Description</label>
                <textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Enter asset description (optional)"
                  rows="3"
                  disabled={loading}
                  className="ca-form-textarea-enhanced"
                />
              </div>
              </div>
              <div className="ca-form-actions-enhanced">
                <p>Fields marked <span>*</span> are required</p>
                <div className="ca-form-action-buttons-enhanced">
                <button 
                  type="button"
                  onClick={() => {
                    setShowForm(false);
                    setName('');
                    setDescription('');
                    setQuantity('1');
                  }}
                  disabled={loading}
                  className="ca-btn-enhanced ca-btn-secondary-enhanced"
                >
                  Cancel
                </button>
                <button 
                  type="submit"
                  disabled={loading || !name.trim()}
                  className="ca-btn-enhanced ca-btn-primary-enhanced"
                >
                  {loading ? (
                    <>
                      <span className="spinner-small"></span>
                      Creating...
                    </>
                  ) : (
                    <><span className="ca-create-plus-enhanced" aria-hidden="true">+</span> Create Asset</>
                  )}
                </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      ), document.body)}

      
      <div className="ca-assets-section-enhanced">
        <div className="ca-section-header-enhanced">
          <div className="section-title">
            <span className="title-icon">
              {viewMode === 'table' ? '📋' : '📬'}
            </span>
            <h3>
              {viewMode === 'table' 
                ? (statusFilter === 'all' ? 'All Assets' : `${statusFilter} Assets`)
                : 'Asset Requests'
              }
              {searchTerm && <span className="ca-search-badge-enhanced">Search: "{searchTerm}"</span>}
            </h3>
          </div>
          <div className="ca-assets-count-enhanced">
            {viewMode === 'table' 
              ? `Showing ${filteredAssets.length} of ${assets.length} assets`
              : `${filteredRequests.length} of ${requests.length} requests`
            }
          </div>
        </div>

        {viewMode === 'table' ? (
          <>
            {!loading && filteredAssets.length === 0 ? (
              <div className="ca-empty-state-enhanced">
                <div className="ca-empty-icon-enhanced">📦</div>
                <h4>No Assets Found</h4>
                <p>
                  {searchTerm || statusFilter !== 'all' 
                    ? "No assets match your search criteria. Try adjusting your filters."
                    : "Your company doesn't have any assets yet. Click the button above to create your first asset."}
                </p>
                {(searchTerm || statusFilter !== 'all') && (
                  <button 
                    className="ca-btn-enhanced ca-btn-secondary-enhanced"
                    onClick={() => {
                      setSearchTerm('');
                      setStatusFilter('all');
                    }}
                  >
                    Clear Filters
                  </button>
                )}
              </div>
            ) : (
              <div className="ca-table-wrapper-enhanced">
                <table className="ca-table-enhanced">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Asset Name</th>
                      <th>Description</th>
                      <th>Branch</th>
                      <th>Quantity</th>
                      <th>Status</th>
                      <th>Created Date</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredAssets.map((asset, index) => (
                      <tr key={asset._id} className="ca-table-row-enhanced">
                        <td data-label="#">{index + 1}</td>
                        <td data-label="Asset Name">
                          <button 
                            className="ca-asset-link-enhanced"
                            onClick={() => viewAssetDetails(asset)}
                          >
                            {asset.name}
                          </button>
                        </td>
                        <td data-label="Description" className="ca-description-cell-enhanced">
                          {asset.description || '—'}
                        </td>
                        <td data-label="Branch">
                          <span className="department-badge">{getBranchLabel(asset.branch || asset.branchId)}</span>
                        </td>
                        <td data-label="Quantity">
                          <span className="quantity-badge">{asset.quantity || 0}</span>
                        </td>
                        <td data-label="Status">
                          {getStatusBadge(asset.status, asset.assignedUsersCount)}
                        </td>
                        <td data-label="Created Date">
                          {new Date(asset.createdAt).toLocaleDateString('en-US', {
                            year: 'numeric',
                            month: 'short',
                            day: 'numeric'
                          })}
                        </td>
                        <td data-label="Actions">
                          <div className="ca-action-buttons-enhanced">
                            <button
                              className="ca-action-btn-enhanced ca-view-btn-sm-enhanced"
                              onClick={() => viewAssetDetails(asset)}
                              title="View Details"
                            >
                              👁️
                            </button>
                            {canDeleteAssets && (
                              <button
                                className="ca-action-btn-enhanced ca-delete-btn-sm-enhanced"
                                onClick={() => setShowDeleteConfirm(asset)}
                                title="Delete Asset"
                              >
                                🗑️
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        ) : (
          <div className="ca-table-wrapper-enhanced">
            <table className="ca-table-enhanced">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Employee</th>
                  <th>Email</th>
                  <th>Asset</th>
                  <th>Branch</th>
                  <th>Department</th>
                  <th>Status</th>
                  <th>Comments</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredRequests.length > 0 ? (
                  filteredRequests.map((req, index) => (
                    <tr key={req._id} className="ca-table-row-enhanced">
                      <td>{index + 1}</td>
                      <td>
                        <div className="employee-cell">
                          <div className="employee-avatar" style={{ background: `linear-gradient(135deg, #667eea, #764ba2)` }}>
                            {req.user?.name?.charAt(0) || 'U'}
                          </div>
                          <span>{req.user?.name || 'Unknown'}</span>
                        </div>
                      </td>
                      <td>{req.user?.email}</td>
                      <td><span className="asset-name-cell">{req.assetName || req.asset?.name || 'N/A'}</span></td>
                      <td><span className="department-badge">{getBranchLabel(getRequestBranchValue(req))}</span></td>
                      <td><span className="department-badge">{getRequestDepartmentLabel(req)}</span></td>
                      <td>
                        <span className={`request-status-badge status-${req.status?.toLowerCase() || 'pending'}`}>
                          {req.status || 'Pending'}
                        </span>
                      </td>
                      <td>
                        <div className="comment-preview">
                          {req.adminComments?.length > 0 ? (
                            <span className="comment-count">{req.adminComments.length} comment(s)</span>
                          ) : (
                            <span className="no-comment">No comments</span>
                          )}
                        </div>
                      </td>
                      <td>
                        {canEditAssets && (
                          <button
                            className="comment-btn"
                            onClick={() => handleCommentEditOpen(req)}
                          >
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                              <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                            </svg>
                            Add
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan="9" className="empty-row">
                      <div className="empty-requests">
                        <span>📭</span>
                        <p>No asset requests found</p>
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      
      {showDetailsModal && selectedAsset && createPortal((
        <div className="ca-modal-overlay-enhanced" onClick={() => setShowDetailsModal(false)}>
          <div className="ca-modal-enhanced ca-asset-details-modal" onClick={(e) => e.stopPropagation()}>
            <div className="ca-modal-header-enhanced">
              <h3>Asset Details</h3>
              <button className="ca-close-btn-enhanced" onClick={() => setShowDetailsModal(false)}>✕</button>
            </div>
            <div className="ca-modal-body-enhanced">
              <div className="detail-header">
                <div className="asset-icon-large">📦</div>
                <h2>{selectedAsset.name}</h2>
                {getStatusBadge(selectedAsset.status, selectedAsset.assignedUsersCount)}
              </div>
              <div className="details-grid">
                <div className="ca-detail-item-enhanced">
                  <label>Description</label>
                  <div className="ca-detail-value-enhanced">{selectedAsset.description || 'No description provided'}</div>
                </div>
                <div className="ca-detail-item-enhanced">
                  <label>Quantity</label>
                  <div className="ca-detail-value-enhanced highlight">{selectedAsset.quantity || 0}</div>
                </div>
                <div className="ca-detail-item-enhanced">
                  <label>Branch</label>
                  <div className="ca-detail-value-enhanced">{getBranchLabel(selectedAsset.branch || selectedAsset.branchId)}</div>
                </div>
                <div className="ca-detail-item-enhanced">
                  <label>Created By</label>
                  <div className="ca-detail-value-enhanced">{selectedAsset.createdBy?.name || 'Unknown'}</div>
                </div>
                <div className="ca-detail-item-enhanced">
                  <label>Created Date</label>
                  <div className="ca-detail-value-enhanced">
                    {new Date(selectedAsset.createdAt).toLocaleString()}
                  </div>
                </div>
                <div className="ca-detail-item-enhanced full-width">
                  <label>Last Updated</label>
                  <div className="ca-detail-value-enhanced">
                    {new Date(selectedAsset.updatedAt).toLocaleString()}
                  </div>
                </div>
                <div className="ca-detail-item-enhanced full-width">
                  <label>Asset ID</label>
                  <div className="ca-detail-value-enhanced ca-monospace-enhanced">
                    <code>{selectedAsset._id}</code>
                    <button
                      type="button"
                      className="ca-copy-asset-id"
                      aria-label="Copy Asset ID"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(String(selectedAsset._id || ''));
                          toast.success('Asset ID copied');
                        } catch {
                          toast.error('Could not copy Asset ID');
                        }
                      }}
                    >
                      Copy
                    </button>
                  </div>
                </div>
              </div>
            </div>
            <div className="ca-modal-footer-enhanced">
              <button className="ca-btn-enhanced ca-btn-secondary-enhanced" onClick={() => setShowDetailsModal(false)}>
                Close
              </button>
            </div>
          </div>
        </div>
      ), document.body)}

      
      {showDeleteConfirm && createPortal((
        <div
          className="ca-delete-confirm-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !deletingAsset) setShowDeleteConfirm(null);
          }}
        >
          <section
            ref={deleteModalRef}
            className="ca-delete-confirm-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ca-delete-confirm-title"
            aria-describedby="ca-delete-confirm-description"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <header className="ca-delete-confirm-header">
              <span className="ca-delete-confirm-title-icon" aria-hidden="true"><FiTrash2 /></span>
              <h2 id="ca-delete-confirm-title">Delete asset?</h2>
              <button
                type="button"
                className="ca-delete-confirm-close"
                aria-label="Close delete confirmation"
                disabled={deletingAsset}
                onClick={() => setShowDeleteConfirm(null)}
              >
                <FiX />
              </button>
            </header>

            <div className="ca-delete-confirm-body">
              <p id="ca-delete-confirm-description">
                Are you sure you want to delete <strong>{showDeleteConfirm.name}</strong>?
              </p>
              <p className="ca-delete-confirm-supporting">This action is permanent and cannot be undone.</p>
              <div className="ca-delete-confirm-warning" role="alert">
                <FiAlertTriangle aria-hidden="true" />
                <span>This action cannot be undone.</span>
              </div>
            </div>

            <footer className="ca-delete-confirm-footer">
              <button
                ref={deleteCancelButtonRef}
                type="button"
                className="ca-delete-confirm-cancel"
                disabled={deletingAsset}
                onClick={() => setShowDeleteConfirm(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="ca-delete-confirm-submit"
                disabled={deletingAsset}
                aria-label={`Delete ${showDeleteConfirm.name || 'asset'}`}
                onClick={() => handleDelete(showDeleteConfirm._id)}
              >
                {deletingAsset ? <FiLoader className="ca-delete-confirm-spinner" aria-hidden="true" /> : <FiTrash2 aria-hidden="true" />}
                <span>{deletingAsset ? 'Deleting...' : 'Delete Asset'}</span>
              </button>
            </footer>
          </section>
        </div>
      ), document.body)}

      {showDeleteConfirm && deletingAsset === null && (
        <div className="ca-modal-overlay-enhanced" onClick={() => setShowDeleteConfirm(null)}>
          <div className="ca-modal-enhanced ca-modal-sm-enhanced" onClick={(e) => e.stopPropagation()}>
            <div className="ca-modal-header-enhanced">
              <h3>Confirm Delete</h3>
              <button className="ca-close-btn-enhanced" onClick={() => setShowDeleteConfirm(null)}>✕</button>
            </div>
            <div className="ca-modal-body-enhanced ca-delete-body-enhanced">
              <div className="ca-delete-icon-enhanced">⚠️</div>
              <p>Are you sure you want to delete <strong>"{showDeleteConfirm.name}"</strong>?</p>
              <p className="ca-delete-warning-enhanced">This action cannot be undone.</p>
            </div>
            <div className="ca-modal-footer-enhanced">
              <button className="ca-btn-enhanced ca-btn-secondary-enhanced" onClick={() => setShowDeleteConfirm(null)}>
                Cancel
              </button>
              <button className="ca-btn-enhanced ca-btn-danger-enhanced" onClick={() => handleDelete(showDeleteConfirm._id)}>
                Delete Asset
              </button>
            </div>
          </div>
        </div>
      )}

      
      {editingCommentReq && createPortal((
        <div className="ca-modal-overlay-enhanced ca-comment-overlay" onClick={() => setEditingCommentReq(null)}>
          <section className="ca-modal-enhanced ca-comment-modal" role="dialog" aria-modal="true" aria-labelledby="ca-comment-modal-title" onClick={(e) => e.stopPropagation()}>
            <div className="ca-modal-header-enhanced">
              <div className="ca-comment-title">
                <span className="ca-comment-title-icon"><FiMessageSquare /></span>
                <div>
                  <h3 id="ca-comment-modal-title">Admin Comment</h3>
                  <p>Review attachments and add a response</p>
                </div>
              </div>
              <button type="button" className="ca-close-btn-enhanced" aria-label="Close comments" onClick={() => setEditingCommentReq(null)}>
                <FiX />
              </button>
            </div>
            <div className="ca-modal-body-enhanced">
              <div className="request-info">
                <div className="info-row">
                  <span className="info-label">Asset</span>
                  <span className="info-value">{editingCommentReq.assetName}</span>
                </div>
                <div className="info-row">
                  <span className="info-label">Employee</span>
                  <span className="info-value">{editingCommentReq.user?.name}</span>
                </div>
              </div>
              
              <div className="comment-section">
                <div className="ca-comment-section-heading">
                  <label htmlFor="ca-admin-comment">Add Comment</label>
                  <span>{commentText.length}/1000</span>
                </div>
                <textarea
                  id="ca-admin-comment"
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  placeholder="Write your comment here..."
                  className="comment-textarea"
                  rows="4"
                  maxLength="1000"
                />
              </div>

              {editingCommentReq.adminComments?.length > 0 && (
                <div className="previous-comments">
                  <div className="ca-comments-heading">
                    <label>Previous Comments</label>
                    <span>{editingCommentReq.adminComments.length}</span>
                  </div>
                  <div className="comments-list">
                    {editingCommentReq.adminComments.map((c, i) => (
                      <article key={c._id || i} className="comment-item">
                        {formatCommentDate(c) && (
                          <time className="comment-date" dateTime={c.addedAt || c.createdAt}>
                            {formatCommentDate(c)}
                          </time>
                        )}
                        {c.text && <div className="comment-text">{c.text}</div>}
                        {c.image && (
                          isImageComment(c) ? (
                            <a
                              className="comment-image-link"
                              href={getCommentAttachmentUrl(c.image)}
                              onClick={(event) => {
                                event.preventDefault();
                                setPreviewCommentImage({
                                  src: getCommentAttachmentUrl(c.image),
                                  name: c.originalName || 'Comment attachment'
                                });
                              }}
                            >
                              <img src={getCommentAttachmentUrl(c.image)} alt={c.originalName || 'Comment attachment'} loading="lazy" />
                              <span><FiImage /> {c.originalName || 'View image'}</span>
                            </a>
                          ) : (
                            <a className="comment-file-link" href={getCommentAttachmentUrl(c.image)} target="_blank" rel="noreferrer">
                              <FiFile />
                              <span>{c.originalName || 'Open attachment'}</span>
                              <FiExternalLink />
                            </a>
                          )
                        )}
                      </article>
                    ))}
                  </div>
                </div>
              )}
            </div>
            <div className="ca-modal-footer-enhanced">
              <button className="ca-btn-enhanced ca-btn-secondary-enhanced" onClick={() => setEditingCommentReq(null)}>
                Cancel
              </button>
              <button className="ca-btn-enhanced ca-btn-primary-enhanced" disabled={!commentText.trim()} onClick={handleCommentUpdate}>
                Add Comment
              </button>
            </div>
          </section>
        </div>
      ), document.body)}

      {previewCommentImage && createPortal((
        <div className="ca-image-preview-overlay" onClick={() => setPreviewCommentImage(null)}>
          <section
            className="ca-image-preview-modal"
            role="dialog"
            aria-modal="true"
            aria-label={previewCommentImage.name}
            onClick={(event) => event.stopPropagation()}
          >
            <header>
              <span>{previewCommentImage.name}</span>
              <button type="button" aria-label="Close image preview" onClick={() => setPreviewCommentImage(null)}>
                <FiX />
              </button>
            </header>
            <div className="ca-image-preview-body">
              <img src={previewCommentImage.src} alt={previewCommentImage.name} />
            </div>
          </section>
        </div>
      ), document.body)}
    </div>
  );
};

export default CompanyAssetManagement;
