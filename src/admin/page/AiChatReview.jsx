import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert, Autocomplete, Box, Button, Card, CardContent, Chip, CircularProgress,
  Divider, FormControl, InputLabel, MenuItem, Select, Stack, TextField, Tooltip, Typography,
} from '@mui/material';
import axiosInstance from '../../utils/axiosConfig';

const formatDate = value => {
  const date = new Date(Number(value) || value || Date.now());
  return Number.isNaN(date.getTime()) ? 'Unknown date' : date.toLocaleString();
};

const formatTokens = value => `${Number(value || 0).toLocaleString()} tok`;

const PHASE_LABELS = {
  agent_orchestrator: 'Agentic LLM',
  task_extractor: 'LLM Extractor',
  crm_qa: 'CRM Q&A LLM',
  crm_update_parser: 'Update LLM',
  llm_inferred: 'LLM Call (legacy session)',
  local_code: 'Local Code',
  local_guard: 'Local Guard / Error',
};

function formatPhaseSummary(exec) {
  if (!exec) return '';
  const parts = [];
  if (Array.isArray(exec.phases) && exec.phases.length > 0) {
    parts.push(exec.phases.map(p => PHASE_LABELS[p] || p).join(', '));
  }
  if (exec.model && exec.model !== 'local') {
    parts.push(exec.model);
  }
  return parts.join(' · ');
}

function ExecutionBadge({ exec, role }) {
  if (!exec || exec.executionSource === 'unknown') {
    if (role !== 'assistant') return null;
    return (
      <Chip
        size="small"
        variant="outlined"
        label="Older message (untracked)"
        sx={{ height: 20, fontSize: '0.68rem', color: 'text.secondary', borderColor: '#e2e8f0' }}
      />
    );
  }

  const isLlm = exec.executionSource === 'llm';
  const details = formatPhaseSummary(exec);
  const tokenText = Number(exec.totalTokens || 0) > 0
    ? `${Number(exec.totalTokens).toLocaleString()} tokens`
    : (exec.inferred ? 'legacy chat' : 'token N/A');
  const label = isLlm
    ? `${role === 'user' ? 'Triggered ' : ''}LLM Call · ${tokenText}`
    : `${role === 'user' ? 'Handled by ' : ''}Code Run · 0 tokens`;

  const chip = (
    <Chip
      size="small"
      label={label}
      sx={{
        height: 21,
        fontSize: '0.7rem',
        fontWeight: 600,
        bgcolor: isLlm ? '#fef3c7' : '#dcfce7',
        color: isLlm ? '#92400e' : '#166534',
        border: `1px solid ${isLlm ? '#fcd34d' : '#86efac'}`,
      }}
    />
  );

  return details ? <Tooltip title={details}>{chip}</Tooltip> : chip;
}

function HighlightedText({ message }) {
  const terms = new Set((message.candidateTerms || []).map(term => term.toLocaleLowerCase()));
  const pieces = String(message.text || '').split(/([\p{L}\p{N}_'-]+)/gu);
  return <>
    {pieces.map((piece, index) => terms.has(piece.toLocaleLowerCase())
      ? <Box component="mark" key={index} sx={{ px: 0.25, borderRadius: 0.5, bgcolor: '#ffeb99', color: 'inherit' }}>{piece}</Box>
      : <React.Fragment key={index}>{piece}</React.Fragment>)}
  </>;
}

export default function AiChatReview({ onReviewPhrase }) {
  const [companies, setCompanies] = useState([]);
  const [companyId, setCompanyId] = useState('');
  const [employees, setEmployees] = useState([]);
  const [employee, setEmployee] = useState(null);
  const [employeeUsage, setEmployeeUsage] = useState(null);
  const [sessions, setSessions] = useState([]);
  const [sessionId, setSessionId] = useState('');
  const [execFilter, setExecFilter] = useState('all');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    axiosInstance.get('/ai/superadmin/analytics')
      .then(response => { if (active) setCompanies(response.data?.companies || []); })
      .catch(() => { if (active) setError('Could not load companies. Please verify Super Admin access.'); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!companyId) {
      setEmployees([]); setEmployee(null); setEmployeeUsage(null); setSessions([]); setSessionId('');
      return undefined;
    }
    let active = true;
    setLoading(true); setError(''); setEmployee(null); setEmployeeUsage(null); setSessions([]); setSessionId('');
    axiosInstance.get('/ai/superadmin/chat-review/employees', { params: { companyId } })
      .then(response => {
        if (!active) return;
        const activeOnly = (response.data?.employees || []).filter(emp => emp?.active !== false);
        setEmployees(activeOnly);
      })
      .catch(err => { if (active) setError(err.response?.data?.message || 'Could not load employees.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [companyId]);

  useEffect(() => {
    if (!companyId || !employee?.id) {
      setEmployeeUsage(null); setSessions([]); setSessionId('');
      return undefined;
    }
    let active = true;
    setLoading(true); setError(''); setEmployeeUsage(null); setSessions([]); setSessionId(''); setExecFilter('all');
    axiosInstance.get('/ai/superadmin/chat-review/sessions', { params: { companyId, employeeId: employee.id } })
      .then(response => {
        if (!active) return;
        const rows = response.data?.sessions || [];
        setEmployeeUsage(response.data?.employeeUsage || null);
        setSessions(rows);
        setSessionId(rows[0]?.id || '');
      })
      .catch(err => { if (active) setError(err.response?.data?.message || 'Could not load chat history.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [companyId, employee?.id]);

  const selectedSession = useMemo(() => sessions.find(row => row.id === sessionId) || null, [sessions, sessionId]);
  const selectedCompany = companies.find(company => company.id === companyId);

  const filteredMessages = useMemo(() => {
    const msgs = selectedSession?.messages || [];
    if (execFilter === 'all') return msgs;
    return msgs.filter(msg => {
      const exec = msg.role === 'user' ? msg.responseExecution : msg.execution;
      return exec?.executionSource === execFilter;
    });
  }, [selectedSession, execFilter]);

  const usageStats = employeeUsage || {
    totalTokens: Number(employee?.totalTokens || 0),
    todayTokens: Number(employee?.todayTokens || 0),
    platformTokens: Number(employee?.platformTokens || 0),
    byokTokens: Number(employee?.byokTokens || 0),
    totalCalls: Number(employee?.totalCalls || 0),
    todayCalls: Number(employee?.todayCalls || 0),
    sessionSummary: { llmMessages: 0, codeMessages: 0, sessionTokens: 0 },
  };

  return <Box sx={{ p: { xs: 2, md: 3 }, maxWidth: 1500, mx: 'auto' }}>
    <Typography variant="h4" fontWeight={700} sx={{ mb: 2 }}>CIIS AI Chat Review</Typography>
    {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}

    <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} sx={{ mb: 2 }}>
      <FormControl fullWidth>
        <InputLabel>Company</InputLabel>
        <Select value={companyId} label="Company" onChange={event => setCompanyId(event.target.value)}>
          <MenuItem value="">Select a company</MenuItem>
          {companies.map(company => <MenuItem key={company.id} value={company.id}>{company.name}{company.code ? ` (${company.code})` : ''}</MenuItem>)}
        </Select>
      </FormControl>
      <Autocomplete
        fullWidth
        options={employees}
        value={employee}
        onChange={(_, value) => setEmployee(value)}
        getOptionLabel={option => `${option.name}${option.email ? ` — ${option.email}` : ''}`}
        renderOption={(props, option) => (
          <Box component="li" {...props} key={option.id} sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', gap: 1 }}>
            <Box sx={{ minWidth: 0 }}>
              <Typography variant="body2" fontWeight={600} noWrap>{option.name}</Typography>
              {option.email && <Typography variant="caption" color="text.secondary" noWrap display="block">{option.email}</Typography>}
            </Box>
            <Chip
              size="small"
              label={`${Number(option.totalTokens || 0).toLocaleString()} tokens`}
              sx={{
                flexShrink: 0,
                fontSize: '0.7rem',
                fontWeight: 600,
                bgcolor: Number(option.totalTokens || 0) > 0 ? '#eef2ff' : '#f1f5f9',
                color: Number(option.totalTokens || 0) > 0 ? '#3730a3' : 'text.secondary',
              }}
            />
          </Box>
        )}
        isOptionEqualToValue={(option, value) => option.id === value.id}
        disabled={!companyId || loading}
        renderInput={params => <TextField {...params} label="Active Employee" placeholder="Search active employees by name or email" />}
      />
    </Stack>

    {selectedCompany && employee && (
      <Stack spacing={1.5} sx={{ mb: 2 }}>
        <Typography variant="body2" color="text.secondary">
          {selectedCompany.name} · {employee.name} · {sessions.length} saved chats
        </Typography>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
          <Card sx={{ flex: 1 }}>
            <CardContent sx={{ py: 1.5, '&:last-child': { pb: 1.5 } }}>
              <Typography variant="caption" color="text.secondary">Total Tokens Used (All-Time)</Typography>
              <Typography variant="h5" fontWeight={700}>{Number(usageStats.totalTokens || 0).toLocaleString()}</Typography>
              <Typography variant="caption" color="text.secondary">
                Platform: {Number(usageStats.platformTokens || 0).toLocaleString()} · BYOK: {Number(usageStats.byokTokens || 0).toLocaleString()}
              </Typography>
            </CardContent>
          </Card>
          <Card sx={{ flex: 1 }}>
            <CardContent sx={{ py: 1.5, '&:last-child': { pb: 1.5 } }}>
              <Typography variant="caption" color="text.secondary">Today&apos;s Tokens (IST)</Typography>
              <Typography variant="h5" fontWeight={700}>{Number(usageStats.todayTokens || 0).toLocaleString()}</Typography>
              <Typography variant="caption" color="text.secondary">
                {Number(usageStats.todayCalls || 0).toLocaleString()} AI calls today · {Number(usageStats.totalCalls || 0).toLocaleString()} total calls
              </Typography>
            </CardContent>
          </Card>
          <Card sx={{ flex: 1 }}>
            <CardContent sx={{ py: 1.5, '&:last-child': { pb: 1.5 } }}>
              <Typography variant="caption" color="text.secondary">Saved Chats Execution Split</Typography>
              <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap sx={{ mt: 0.5 }}>
                <Chip size="small" label={`LLM Calls: ${Number(usageStats.sessionSummary?.llmMessages || 0)}`} sx={{ bgcolor: '#fef3c7', color: '#92400e', fontWeight: 600 }} />
                <Chip size="small" label={`Code Runs: ${Number(usageStats.sessionSummary?.codeMessages || 0)}`} sx={{ bgcolor: '#dcfce7', color: '#166534', fontWeight: 600 }} />
              </Stack>
              <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 0.5 }}>
                Session-level tokens logged: {Number(usageStats.sessionSummary?.sessionTokens || 0).toLocaleString()}
              </Typography>
            </CardContent>
          </Card>
        </Stack>
      </Stack>
    )}

    {!companyId && <Card sx={{ p: 3, color: 'text.secondary' }}>Please select a company first.</Card>}
    {companyId && !employee && !loading && <Card sx={{ p: 3, color: 'text.secondary' }}>{employees.length ? 'Now select an active employee.' : 'No active employees found in this company.'}</Card>}
    {loading && <Box sx={{ display: 'flex', justifyContent: 'center', p: 3 }}><CircularProgress /></Box>}
    {employee && !loading && !sessions.length && <Card sx={{ p: 3, color: 'text.secondary' }}>No saved chat history found for this employee. New chats will appear here once saved.</Card>}

    {sessions.length > 0 && <Stack direction={{ xs: 'column', lg: 'row' }} spacing={2} alignItems="stretch">
      <Card sx={{ width: { xs: '100%', lg: 340 }, maxHeight: { lg: 690 }, overflowY: 'auto', flexShrink: 0 }}>
        <Box sx={{ p: 2 }}><Typography variant="h6" fontWeight={700}>Saved chats</Typography></Box><Divider />
        {sessions.map(session => <Box key={session.id}>
          <Button
            fullWidth
            onClick={() => setSessionId(session.id)}
            sx={{ display: 'block', textAlign: 'left', textTransform: 'none', p: 1.5, borderRadius: 0, bgcolor: session.id === sessionId ? '#eef2ff' : 'transparent', color: 'text.primary' }}
          >
            <Typography fontWeight={600} noWrap>{session.title}</Typography>
            <Typography variant="caption" color="text.secondary" display="block">
              {formatDate(session.timestamp)} · {session.messages.length} messages
            </Typography>
            {(Number(session.stats?.llmMessages || 0) > 0 || Number(session.stats?.codeMessages || 0) > 0) && (
              <Stack direction="row" spacing={0.5} flexWrap="wrap" useFlexGap sx={{ mt: 0.6 }}>
                <Chip size="small" label={`LLM: ${session.stats?.llmMessages || 0}`} sx={{ height: 18, fontSize: '0.66rem', bgcolor: '#fef3c7', color: '#92400e', fontWeight: 600 }} />
                <Chip size="small" label={`Code: ${session.stats?.codeMessages || 0}`} sx={{ height: 18, fontSize: '0.66rem', bgcolor: '#dcfce7', color: '#166534', fontWeight: 600 }} />
                {Number(session.stats?.sessionTokens || 0) > 0 && (
                  <Chip size="small" label={formatTokens(session.stats.sessionTokens)} sx={{ height: 18, fontSize: '0.66rem', bgcolor: '#eef2ff', color: '#3730a3', fontWeight: 600 }} />
                )}
              </Stack>
            )}
          </Button><Divider />
        </Box>)}
      </Card>

      <Card sx={{ flex: 1, minWidth: 0, minHeight: 500 }}>
        {selectedSession && <>
          <Box sx={{ p: 2, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
            <Box>
              <Typography variant="h6" fontWeight={700}>{selectedSession.title}</Typography>
              <Typography variant="body2" color="text.secondary">
                {formatDate(selectedSession.timestamp)} · {selectedSession.language} · LLM Calls: {selectedSession.stats?.llmMessages || 0} · Code Runs: {selectedSession.stats?.codeMessages || 0} · {Number(selectedSession.stats?.sessionTokens || 0).toLocaleString()} tokens
              </Typography>
            </Box>
            <Stack direction="row" spacing={0.75}>
              <Chip
                size="small"
                clickable
                color={execFilter === 'all' ? 'primary' : 'default'}
                variant={execFilter === 'all' ? 'filled' : 'outlined'}
                label="All"
                onClick={() => setExecFilter('all')}
              />
              <Chip
                size="small"
                clickable
                variant={execFilter === 'llm' ? 'filled' : 'outlined'}
                label={`LLM Calls (${selectedSession.stats?.llmMessages || 0})`}
                onClick={() => setExecFilter('llm')}
                sx={execFilter === 'llm' ? { bgcolor: '#d97706', color: '#fff' } : {}}
              />
              <Chip
                size="small"
                clickable
                variant={execFilter === 'code' ? 'filled' : 'outlined'}
                label={`Code Runs (${selectedSession.stats?.codeMessages || 0})`}
                onClick={() => setExecFilter('code')}
                sx={execFilter === 'code' ? { bgcolor: '#15803d', color: '#fff' } : {}}
              />
            </Stack>
          </Box><Divider />
          <Stack spacing={1.5} sx={{ p: { xs: 1.5, md: 2 }, maxHeight: 610, overflowY: 'auto' }}>
            {filteredMessages.map(message => {
              const exec = message.role === 'user' ? message.responseExecution : message.execution;
              return <Box key={message.id} sx={{ alignSelf: message.role === 'user' ? 'flex-end' : 'flex-start', maxWidth: '92%', minWidth: '35%' }}>
                <Stack direction="row" spacing={1} alignItems="center" justifyContent={message.role === 'user' ? 'flex-end' : 'flex-start'} flexWrap="wrap" useFlexGap>
                  <Typography variant="caption" color="text.secondary">
                    {message.role === 'user' ? employee?.name : 'CIIS AI'}
                  </Typography>
                  <ExecutionBadge exec={exec} role={message.role} />
                </Stack>
                <Box sx={{ mt: 0.4, p: 1.5, borderRadius: 2, bgcolor: message.role === 'user' ? '#e7f1ff' : '#f5f6f8', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                  <Typography component="div" sx={{ whiteSpace: 'pre-wrap' }}><HighlightedText message={message} /></Typography>
                </Box>
                {message.role === 'assistant' && formatPhaseSummary(exec) && exec?.executionSource !== 'unknown' && (
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.3 }}>
                    Path: {formatPhaseSummary(exec)}
                  </Typography>
                )}
                {message.candidateTerms?.length > 0 && <Stack direction="row" spacing={0.5} useFlexGap flexWrap="wrap" sx={{ mt: 0.5 }}>
                  <Typography variant="caption" color="text.secondary" sx={{ alignSelf: 'center' }}>Review:</Typography>
                  {message.candidateTerms.slice(0, 12).map(term => <Chip key={term} size="small" label={term} sx={{ bgcolor: '#fff2c6' }} />)}
                  <Button size="small" onClick={() => onReviewPhrase?.({ companyId, term: message.candidateTerms[0] })}>Phrase rule banayein</Button>
                </Stack>}
              </Box>;
            })}
            {!filteredMessages.length && (
              <Typography variant="body2" color="text.secondary" sx={{ p: 2 }}>
                No messages match this filter in this chat.
              </Typography>
            )}
          </Stack>
        </>}
      </Card>
    </Stack>}
  </Box>;
}
