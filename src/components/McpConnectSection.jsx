import React, { useState, useEffect, useCallback } from 'react';
import axios from '../utils/axiosConfig';
import { API_URL } from '../config';
import {
  Link2,
  Copy,
  Check,
  ShieldCheck,
  Trash2,
  KeyRound,
  PlusCircle,
  RefreshCw,
  Users,
  AlertCircle,
} from 'lucide-react';

export default function McpConnectSection() {
  const productionMcpUrl = 'https://backendcds.ciisnetwork.in/api/mcp';
  const currentEnvMcpUrl = `${API_URL.replace(/\/+$/, '')}/mcp`;

  const [sessions, setSessions] = useState([]);
  const [apiKeys, setApiKeys] = useState([]);
  const [loading, setLoading] = useState(true);
  const [copiedId, setCopiedId] = useState('');
  const [newKeyName, setNewKeyName] = useState('Claude / Cursor MCP Key');
  const [creatingKey, setCreatingKey] = useState(false);
  const [freshKey, setFreshKey] = useState(null);
  const [notice, setNotice] = useState(null);

  const loadMcpData = useCallback(async () => {
    setLoading(true);
    try {
      const [sessRes, keyRes] = await Promise.allSettled([
        axios.get('/mcp/oauth/sessions'),
        axios.get('/mcp/keys'),
      ]);
      if (sessRes.status === 'fulfilled') {
        setSessions(sessRes.value?.data?.sessions || []);
      }
      if (keyRes.status === 'fulfilled') {
        setApiKeys(keyRes.value?.data?.keys || []);
      }
    } catch (err) {
      setNotice({ type: 'error', text: err?.response?.data?.message || 'Failed to load MCP connections.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMcpData();
  }, [loadMcpData]);

  const handleCopy = async (text, id) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? '' : prev)), 2000);
    } catch {
      setNotice({ type: 'error', text: 'Copy failed. Please copy manually.' });
    }
  };

  const handleRevokeSession = async (id) => {
    try {
      await axios.delete(`/mcp/oauth/sessions/${id}`);
      setSessions((prev) => prev.filter((s) => s.id !== id));
      setNotice({ type: 'success', text: 'OAuth session disconnected. Employee must re-authenticate on next ChatGPT call.' });
    } catch (err) {
      setNotice({ type: 'error', text: err?.response?.data?.message || 'Failed to disconnect session.' });
    }
  };

  const handleCreateKey = async (e) => {
    e.preventDefault();
    if (!newKeyName.trim()) return;
    setCreatingKey(true);
    try {
      const res = await axios.post('/mcp/keys', { name: newKeyName.trim() });
      setFreshKey(res.data?.apiKey || null);
      setNotice({ type: 'success', text: res.data?.message || 'API key created.' });
      await loadMcpData();
    } catch (err) {
      setNotice({ type: 'error', text: err?.response?.data?.message || 'Failed to generate API key.' });
    } finally {
      setCreatingKey(false);
    }
  };

  const handleRevokeKey = async (id) => {
    try {
      await axios.delete(`/mcp/keys/${id}`);
      setApiKeys((prev) => prev.filter((k) => k.id !== id));
      setNotice({ type: 'success', text: 'API key revoked.' });
    } catch (err) {
      setNotice({ type: 'error', text: err?.response?.data?.message || 'Failed to revoke API key.' });
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {notice && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            padding: '12px 16px',
            borderRadius: '10px',
            fontSize: '13px',
            background: notice.type === 'error' ? '#fef2f2' : '#ecfdf5',
            color: notice.type === 'error' ? '#b91c1c' : '#065f46',
            border: `1px solid ${notice.type === 'error' ? '#fecaca' : '#a7f3d0'}`,
          }}
        >
          <AlertCircle size={16} />
          <span>{notice.text}</span>
        </div>
      )}

      {/* Permanent OAuth URL Card */}
      <div className="company-ai-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginBottom: '12px' }}>
          <h2 className="company-ai-card-title" style={{ margin: 0 }}>
            <Link2 size={20} color="#2563eb" /> Universal ChatGPT MCP URL (OAuth 2.1 — Same URL for All Employees)
          </h2>
          <button
            type="button"
            onClick={loadMcpData}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '6px 12px',
              borderRadius: '8px',
              border: '1px solid #cbd5e1',
              background: '#fff',
              cursor: 'pointer',
              fontSize: '13px',
            }}
          >
            <RefreshCw size={14} /> Refresh
          </button>
        </div>

        <p style={{ fontSize: '13.5px', color: '#475569', marginTop: 0, marginBottom: '14px', lineHeight: 1.55 }}>
          Share this <strong>single permanent MCP URL</strong> with all employees. Nobody needs to paste API keys in the URL—when an employee connects in ChatGPT, they sign in with their own CIIS email &amp; password and automatically receive only their own role permissions.
        </p>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: '10px', padding: '10px 14px', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '11px', fontWeight: 700, color: '#2563eb', textTransform: 'uppercase' }}>Production URL</span>
            <code style={{ flex: 1, fontSize: '13px', color: '#0f172a', wordBreak: 'break-all' }}>{productionMcpUrl}</code>
            <button
              type="button"
              onClick={() => handleCopy(productionMcpUrl, 'prod-url')}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '6px 12px',
                borderRadius: '8px',
                border: 'none',
                background: '#2563eb',
                color: '#fff',
                cursor: 'pointer',
                fontSize: '12px',
                fontWeight: 600,
              }}
            >
              {copiedId === 'prod-url' ? <Check size={14} /> : <Copy size={14} />}
              {copiedId === 'prod-url' ? 'Copied' : 'Copy URL'}
            </button>
          </div>

          {currentEnvMcpUrl !== productionMcpUrl && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', background: '#f8fafc', border: '1px dashed #cbd5e1', borderRadius: '10px', padding: '8px 14px', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>Current Env</span>
              <code style={{ flex: 1, fontSize: '12.5px', color: '#334155', wordBreak: 'break-all' }}>{currentEnvMcpUrl}</code>
              <button
                type="button"
                onClick={() => handleCopy(currentEnvMcpUrl, 'env-url')}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '5px 10px',
                  borderRadius: '8px',
                  border: '1px solid #cbd5e1',
                  background: '#fff',
                  color: '#334155',
                  cursor: 'pointer',
                  fontSize: '12px',
                }}
              >
                {copiedId === 'env-url' ? <Check size={13} /> : <Copy size={13} />}
                {copiedId === 'env-url' ? 'Copied' : 'Copy'}
              </button>
            </div>
          )}
        </div>

        <div style={{ background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '10px', padding: '12px 16px', fontSize: '13px', color: '#1e3a8a', lineHeight: 1.6 }}>
          <strong>How Employees Connect in ChatGPT:</strong>
          <ol style={{ margin: '6px 0 0 18px', padding: 0 }}>
            <li>Open ChatGPT &rarr; Settings / Apps &rarr; Create Custom Connector / App.</li>
            <li>Paste <code>{productionMcpUrl}</code> as the MCP Server URL and choose <strong>Authentication: OAuth</strong>.</li>
            <li>Click <strong>Connect</strong> and log in once using your CIIS Work Email &amp; Password.</li>
          </ol>
        </div>
      </div>

      {/* Connected OAuth Sessions Card */}
      <div className="company-ai-card">
        <h2 className="company-ai-card-title">
          <Users size={20} color="#7c3aed" /> Connected ChatGPT / OAuth Sessions ({sessions.length})
        </h2>
        {loading ? (
          <p style={{ fontSize: '13px', color: '#64748b' }}>Loading connected sessions...</p>
        ) : sessions.length === 0 ? (
          <p style={{ fontSize: '13px', color: '#64748b', margin: 0 }}>
            No active OAuth sessions yet. Once employees sign in through ChatGPT, their sessions appear here and can be revoked anytime.
          </p>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table className="company-ai-table">
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Role</th>
                  <th>App Client</th>
                  <th>Token Prefix</th>
                  <th>Last Used</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {sessions.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <strong>{s.userName}</strong>
                      <div style={{ fontSize: '11.5px', color: '#64748b' }}>{s.userEmail}</div>
                    </td>
                    <td><span style={{ textTransform: 'capitalize', fontSize: '12.5px' }}>{s.userRole}</span></td>
                    <td>{s.clientName}</td>
                    <td><code>{s.accessPrefix}</code></td>
                    <td style={{ fontSize: '12px', color: '#475569' }}>
                      {s.lastUsedAt ? new Date(s.lastUsedAt).toLocaleString() : 'Never used'}
                    </td>
                    <td>
                      <button
                        type="button"
                        onClick={() => handleRevokeSession(s.id)}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          padding: '5px 10px',
                          borderRadius: '6px',
                          border: '1px solid #fecaca',
                          background: '#fef2f2',
                          color: '#b91c1c',
                          cursor: 'pointer',
                          fontSize: '12px',
                          fontWeight: 600,
                        }}
                      >
                        <Trash2 size={13} /> Disconnect
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Personal / Desktop API Keys Card (Claude Desktop / Cursor fallback) */}
      <div className="company-ai-card">
        <h2 className="company-ai-card-title">
          <KeyRound size={20} color="#059669" /> Personal API Keys (Claude Desktop / Cursor / Developer Fallback)
        </h2>
        <p style={{ fontSize: '13px', color: '#475569', marginTop: 0 }}>
          Desktop MCP tools (Claude Desktop, Cursor) use personal <code>ciis_live_...</code> Bearer keys instead of OAuth. Do not share one Admin key across multiple employees.
        </p>

        <form onSubmit={handleCreateKey} style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginBottom: '14px' }}>
          <input
            type="text"
            value={newKeyName}
            onChange={(e) => setNewKeyName(e.target.value)}
            placeholder="Key label (e.g. Claude Desktop Key)"
            style={{ flex: 1, minWidth: '220px', padding: '9px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '13px' }}
          />
          <button
            type="submit"
            disabled={creatingKey}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '9px 16px',
              borderRadius: '8px',
              border: 'none',
              background: '#059669',
              color: '#fff',
              cursor: creatingKey ? 'wait' : 'pointer',
              fontSize: '13px',
              fontWeight: 600,
            }}
          >
            <PlusCircle size={15} /> {creatingKey ? 'Generating...' : 'Generate My Key'}
          </button>
        </form>

        {freshKey && (
          <div style={{ background: '#fffbeb', border: '1px solid #fde68a', borderRadius: '10px', padding: '12px 14px', marginBottom: '14px', fontSize: '12.5px', color: '#92400e' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
              <strong><ShieldCheck size={14} style={{ verticalAlign: 'middle' }} /> Copy this key now (shown once):</strong>
              <button
                type="button"
                onClick={() => handleCopy(freshKey, 'fresh-key')}
                style={{ padding: '4px 10px', borderRadius: '6px', border: '1px solid #f59e0b', background: '#fff', cursor: 'pointer', fontSize: '12px', fontWeight: 600 }}
              >
                {copiedId === 'fresh-key' ? 'Copied!' : 'Copy Token'}
              </button>
            </div>
            <code style={{ display: 'block', marginTop: '6px', wordBreak: 'break-all', color: '#78350f' }}>{freshKey}</code>
          </div>
        )}

        {apiKeys.length > 0 && (
          <div style={{ overflowX: 'auto' }}>
            <table className="company-ai-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Owner</th>
                  <th>Prefix</th>
                  <th>Last Used</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {apiKeys.map((k) => (
                  <tr key={k.id}>
                    <td><strong>{k.name}</strong></td>
                    <td>{k.userName} ({k.userEmail})</td>
                    <td><code>{k.keyPrefix}</code></td>
                    <td style={{ fontSize: '12px', color: '#475569' }}>
                      {k.lastUsedAt ? new Date(k.lastUsedAt).toLocaleString() : 'Never'}
                    </td>
                    <td>
                      <button
                        type="button"
                        onClick={() => handleRevokeKey(k.id)}
                        style={{ padding: '4px 10px', borderRadius: '6px', border: '1px solid #fecaca', background: '#fef2f2', color: '#b91c1c', cursor: 'pointer', fontSize: '12px' }}
                      >
                        Revoke
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
