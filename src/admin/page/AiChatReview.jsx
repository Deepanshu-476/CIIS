import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert, Autocomplete, Box, Button, Card, Chip, CircularProgress,
  Divider, FormControl, InputLabel, MenuItem, Select, Stack, TextField, Typography,
} from '@mui/material';
import axiosInstance from '../../utils/axiosConfig';

const formatDate = value => {
  const date = new Date(Number(value) || value || Date.now());
  return Number.isNaN(date.getTime()) ? 'Unknown date' : date.toLocaleString();
};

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
  const [sessions, setSessions] = useState([]);
  const [sessionId, setSessionId] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    axiosInstance.get('/ai/superadmin/analytics')
      .then(response => { if (active) setCompanies(response.data?.companies || []); })
      .catch(() => { if (active) setError('Companies load nahi ho sakin. Super Admin access check karein.'); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!companyId) { setEmployees([]); setEmployee(null); setSessions([]); setSessionId(''); return undefined; }
    let active = true;
    setLoading(true); setError(''); setEmployee(null); setSessions([]); setSessionId('');
    axiosInstance.get('/ai/superadmin/chat-review/employees', { params: { companyId } })
      .then(response => { if (active) setEmployees(response.data?.employees || []); })
      .catch(err => { if (active) setError(err.response?.data?.message || 'Employees load nahi ho sake.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [companyId]);

  useEffect(() => {
    if (!companyId || !employee?.id) { setSessions([]); setSessionId(''); return undefined; }
    let active = true;
    setLoading(true); setError(''); setSessions([]); setSessionId('');
    axiosInstance.get('/ai/superadmin/chat-review/sessions', { params: { companyId, employeeId: employee.id } })
      .then(response => {
        if (!active) return;
        const rows = response.data?.sessions || [];
        setSessions(rows);
        setSessionId(rows[0]?.id || '');
      })
      .catch(err => { if (active) setError(err.response?.data?.message || 'Chat history load nahi ho saki.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [companyId, employee?.id]);

  const selectedSession = useMemo(() => sessions.find(row => row.id === sessionId) || null, [sessions, sessionId]);
  const selectedCompany = companies.find(company => company.id === companyId);

  return <Box sx={{ p: { xs: 2, md: 3 }, maxWidth: 1500, mx: 'auto' }}>
    <Typography variant="h4" fontWeight={700}>CIIS AI Chat Review</Typography>
    <Typography color="text.secondary" sx={{ mb: 2 }}>Company chunein, phir employee aur uski saved chats dekhein. Ye view read-only hai.</Typography>
    <Alert severity="info" sx={{ mb: 2 }}>
      Sirf account mein saved chats yahan dikhengi (har employee ke aakhri 30 sessions tak). Peeli highlighting wale words current shortcut vocabulary se bahar hain; ye review candidates hain, pakka code gap nahi. Puri chat Super Admin ko visible hogi.
    </Alert>
    {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}

    <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} sx={{ mb: 2 }}>
      <FormControl fullWidth>
        <InputLabel>Company</InputLabel>
        <Select value={companyId} label="Company" onChange={event => setCompanyId(event.target.value)}>
          <MenuItem value="">Company select karein</MenuItem>
          {companies.map(company => <MenuItem key={company.id} value={company.id}>{company.name}{company.code ? ` (${company.code})` : ''}</MenuItem>)}
        </Select>
      </FormControl>
      <Autocomplete
        fullWidth
        options={employees}
        value={employee}
        onChange={(_, value) => setEmployee(value)}
        getOptionLabel={option => `${option.name}${option.email ? ` — ${option.email}` : ''}${option.active ? '' : ' (Inactive)'}`}
        isOptionEqualToValue={(option, value) => option.id === value.id}
        disabled={!companyId || loading}
        renderInput={params => <TextField {...params} label="Employee" placeholder="Name ya email search karein" />}
      />
    </Stack>
    {selectedCompany && employee && <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>{selectedCompany.name} · {employee.name} · {sessions.length} saved chats</Typography>}

    {!companyId && <Card sx={{ p: 3, color: 'text.secondary' }}>Pehle company select karein.</Card>}
    {companyId && !employee && !loading && <Card sx={{ p: 3, color: 'text.secondary' }}>{employees.length ? 'Ab employee select karein.' : 'Is company mein employees nahi mile.'}</Card>}
    {loading && <Box sx={{ display: 'flex', justifyContent: 'center', p: 3 }}><CircularProgress /></Box>}
    {employee && !loading && !sessions.length && <Card sx={{ p: 3, color: 'text.secondary' }}>Is employee ki saved chat history nahi mili. Nayi chats save hone ke baad yahan dikhengi.</Card>}

    {sessions.length > 0 && <Stack direction={{ xs: 'column', lg: 'row' }} spacing={2} alignItems="stretch">
      <Card sx={{ width: { xs: '100%', lg: 330 }, maxHeight: { lg: 690 }, overflowY: 'auto', flexShrink: 0 }}>
        <Box sx={{ p: 2 }}><Typography variant="h6" fontWeight={700}>Saved chats</Typography></Box><Divider />
        {sessions.map(session => <Box key={session.id}>
          <Button
            fullWidth
            onClick={() => setSessionId(session.id)}
            sx={{ display: 'block', textAlign: 'left', textTransform: 'none', p: 1.5, borderRadius: 0, bgcolor: session.id === sessionId ? '#eef2ff' : 'transparent', color: 'text.primary' }}
          >
            <Typography fontWeight={600} noWrap>{session.title}</Typography>
            <Typography variant="caption" color="text.secondary">{formatDate(session.timestamp)} · {session.messages.length} messages</Typography>
          </Button><Divider />
        </Box>)}
      </Card>

      <Card sx={{ flex: 1, minWidth: 0, minHeight: 500 }}>
        {selectedSession && <>
          <Box sx={{ p: 2 }}>
            <Typography variant="h6" fontWeight={700}>{selectedSession.title}</Typography>
            <Typography variant="body2" color="text.secondary">{formatDate(selectedSession.timestamp)} · {selectedSession.language}</Typography>
          </Box><Divider />
          <Stack spacing={1.5} sx={{ p: { xs: 1.5, md: 2 }, maxHeight: 610, overflowY: 'auto' }}>
            {selectedSession.messages.map(message => <Box key={message.id} sx={{ alignSelf: message.role === 'user' ? 'flex-end' : 'flex-start', maxWidth: '92%', minWidth: '35%' }}>
              <Typography variant="caption" color="text.secondary">{message.role === 'user' ? employee?.name : 'CIIS AI'}</Typography>
              <Box sx={{ mt: 0.4, p: 1.5, borderRadius: 2, bgcolor: message.role === 'user' ? '#e7f1ff' : '#f5f6f8', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                <Typography component="div" sx={{ whiteSpace: 'pre-wrap' }}><HighlightedText message={message} /></Typography>
              </Box>
              {message.candidateTerms?.length > 0 && <Stack direction="row" spacing={0.5} useFlexGap flexWrap="wrap" sx={{ mt: 0.5 }}>
                <Typography variant="caption" color="text.secondary" sx={{ alignSelf: 'center' }}>Review:</Typography>
                {message.candidateTerms.slice(0, 12).map(term => <Chip key={term} size="small" label={term} sx={{ bgcolor: '#fff2c6' }} />)}
                <Button size="small" onClick={() => onReviewPhrase?.({ companyId, term: message.candidateTerms[0] })}>Phrase rule banayein</Button>
              </Stack>}
            </Box>)}
          </Stack>
        </>}
      </Card>
    </Stack>}
  </Box>;
}
