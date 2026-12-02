import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert, Box, Button, Card, CardContent, CircularProgress, FormControl,
  InputLabel, MenuItem, Select, Stack, Table, TableBody, TableCell,
  TableHead, TableRow, Tabs, Tab, TextField, Typography,
} from '@mui/material';
import axiosInstance from '../../utils/axiosConfig';
import AiChatReview from './AiChatReview';

const INTENTS = [
  ['self_task', 'Personal task'], ['task_assigned_user', 'Assign task'],
  ['task_project', 'Project task'], ['create_client_task', 'Client task'],
];

function AiUsageInsights({ initialCompanyId = '', initialPhrase = '', initialSample = '' }) {
  const [data, setData] = useState(null);
  const [rules, setRules] = useState([]);
  const [companyId, setCompanyId] = useState(initialCompanyId);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [phrase, setPhrase] = useState(initialPhrase);
  const [intent, setIntent] = useState('self_task');
  const [sample, setSample] = useState(initialSample);
  const [tested, setTested] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [analyticsRes, rulesRes] = await Promise.all([
        axiosInstance.get('/ai/superadmin/analytics', { params: companyId ? { companyId } : {} }),
        axiosInstance.get('/ai/superadmin/phrase-rules'),
      ]);
      setData(analyticsRes.data);
      setRules(rulesRes.data?.rules || []);
      setNotice('');
    } catch (error) {
      setNotice(error.response?.data?.message || 'AI analytics load nahi ho saki. Super Admin access check karein.');
    } finally { setLoading(false); }
  }, [companyId]);

  useEffect(() => { load(); }, [load]);

  const testPhrase = async () => {
    setBusy(true);
    try {
      const response = await axiosInstance.post('/ai/superadmin/phrase-rules/test', { phrase, intent, sample: sample || phrase, companyId: companyId || undefined });
      setTested(Boolean(response.data?.matches));
      setNotice(response.data?.matches ? 'Test pass: sample mein phrase match hui. Rule enable kar sakte hain.' : 'Test pass nahi hua: sample mein exact phrase nahi mili.');
    } catch (error) {
      setTested(false);
      setNotice(error.response?.data?.message || 'Phrase test nahi ho saka.');
    } finally { setBusy(false); }
  };

  const saveRule = async () => {
    setBusy(true);
    try {
      await axiosInstance.post('/ai/superadmin/phrase-rules', { phrase, intent, enabled: true, testSample: sample || phrase, companyId: companyId || undefined });
      setNotice('Approved phrase rule enabled.');
      setPhrase(''); setSample(''); setTested(false);
      await load();
    } catch (error) {
      setNotice(error.response?.data?.message || 'Rule save nahi ho saka.');
    } finally { setBusy(false); }
  };

  const toggleRule = async (rule) => {
    setBusy(true);
    try {
      await axiosInstance.post('/ai/superadmin/phrase-rules', {
        phrase: rule.phrase, intent: rule.intent, enabled: !rule.enabled,
        testSample: rule.phrase, companyId: companyId || undefined,
      });
      await load();
    } catch (error) { setNotice(error.response?.data?.message || 'Rule update nahi ho saka.'); }
    finally { setBusy(false); }
  };

  const deleteRule = async (ruleId) => {
    setBusy(true);
    try { await axiosInstance.delete(`/ai/superadmin/phrase-rules/${ruleId}`); await load(); }
    catch (error) { setNotice(error.response?.data?.message || 'Rule delete nahi ho saka.'); }
    finally { setBusy(false); }
  };

  if (loading && !data) return <Box sx={{ p: 4, display: 'flex', justifyContent: 'center' }}><CircularProgress /></Box>;
  return <Box sx={{ p: { xs: 2, md: 3 }, maxWidth: 1400, mx: 'auto' }}>
    <Stack direction={{ xs: 'column', sm: 'row' }} justifyContent="space-between" alignItems={{ sm: 'center' }} spacing={2} sx={{ mb: 3 }}>
      <Box><Typography variant="h4" fontWeight={700}>CIIS AI Usage Analytics</Typography><Typography color="text.secondary">Company-level trends only. Chat messages and employee identities are not shown.</Typography><Typography variant="body2" color="text.secondary">Data is collected from new AI requests after analytics was enabled; older chats are not included. Local means parser route, LLM means model route, and Unknown means route details were unavailable.</Typography></Box>
      <FormControl size="small" sx={{ minWidth: 240 }}><InputLabel>Company</InputLabel><Select value={companyId} label="Company" onChange={e => setCompanyId(e.target.value)}><MenuItem value="">All companies</MenuItem>{(data?.companies || []).map(c => <MenuItem value={c.id} key={c.id}>{c.name}{c.code ? ` (${c.code})` : ''}</MenuItem>)}</Select></FormControl>
    </Stack>
    {notice && <Alert severity={notice.includes('pass') || notice.includes('enabled') ? 'success' : 'info'} sx={{ mb: 2 }}>{notice}</Alert>}
    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ mb: 3 }}>
      <Card sx={{ flex: 1 }}><CardContent><Typography color="text.secondary">AI requests · last 12 months</Typography><Typography variant="h4">{data?.totals?.requests || 0}</Typography></CardContent></Card>
      <Card sx={{ flex: 1 }}><CardContent><Typography color="text.secondary">Tracked chat tokens</Typography><Typography variant="h4">{(data?.totals?.tokens || 0).toLocaleString()}</Typography></CardContent></Card>
      <Card sx={{ flex: 1 }}><CardContent><Typography color="text.secondary">Voice transcription audio</Typography><Typography variant="h4">{Math.round(data?.totals?.audioSeconds || 0)} sec</Typography></CardContent></Card>
    </Stack>
    <Card sx={{ mb: 3 }}><CardContent><Typography variant="h6" fontWeight={700} sx={{ mb: 1 }}>Common intent and safe phrase patterns</Typography>
      <Table size="small"><TableHead><TableRow><TableCell>Date (IST)</TableCell><TableCell>Company</TableCell><TableCell>Pattern (safe words only)</TableCell><TableCell>Intent</TableCell><TableCell>Language</TableCell><TableCell>Path</TableCell><TableCell align="right">Requests</TableCell><TableCell align="right">Tokens</TableCell><TableCell align="right">Audio sec</TableCell></TableRow></TableHead>
        <TableBody>{(data?.rows || []).slice(0, 100).map((row, i) => <TableRow key={`${row.companyId}-${row.date}-${row.intent}-${row.pattern}-${i}`}><TableCell>{row.date}</TableCell><TableCell>{row.company}{row.companyCode ? ` (${row.companyCode})` : ''}</TableCell><TableCell>{row.pattern || '—'}</TableCell><TableCell>{row.intent}</TableCell><TableCell>{row.language}</TableCell><TableCell>{row.path}</TableCell><TableCell align="right">{row.count}</TableCell><TableCell align="right">{row.tokens.toLocaleString()}</TableCell><TableCell align="right">{Math.round(row.audioSeconds || 0)}</TableCell></TableRow>)}{!data?.rows?.length && <TableRow><TableCell colSpan={9}>{companyId ? 'Is company ke liye abhi analytics request record nahi hui. All companies select karke dekhein ki recent records kis company ke naam par aaye hain.' : 'Analytics abhi collect nahi hui hain. Nayi CIIS AI requests aane ke baad yahan company-wise daily summary dikhegi.'}</TableCell></TableRow>}</TableBody>
      </Table>
    </CardContent></Card>
    <Card sx={{ mb: 3 }}><CardContent>
      <Typography variant="h6" fontWeight={700} sx={{ mb: 0.5 }}>Possible missing word candidates</Typography>
      <Typography color="text.secondary" sx={{ mb: 1.5 }}>Words outside the analytics vocabulary may point to parser gaps. Counts are company-wide; email addresses, phone numbers, known employee/client/project names, common filler words, and full messages are excluded. A candidate appears after 3 total uses.</Typography>
      <Table size="small"><TableHead><TableRow><TableCell>Company</TableCell><TableCell>Word not in vocabulary</TableCell><TableCell align="right">Times used</TableCell><TableCell>Last seen</TableCell><TableCell>Action</TableCell></TableRow></TableHead>
        <TableBody>{(data?.unknownTerms || []).map((row, i) => <TableRow key={`${row.companyId}-${row.term}-${i}`}><TableCell>{row.company}{row.companyCode ? ` (${row.companyCode})` : ''}</TableCell><TableCell>{row.term}</TableCell><TableCell align="right">{row.count}</TableCell><TableCell>{row.lastSeen ? new Date(row.lastSeen).toLocaleDateString() : '—'}</TableCell><TableCell><Button size="small" onClick={() => { setCompanyId(row.companyId); setPhrase(`create task ${row.term}`); setSample(`create task ${row.term}`); setTested(false); setIntent('self_task'); }}>Add to rule</Button></TableCell></TableRow>)}{!data?.unknownTerms?.length && <TableRow><TableCell colSpan={5}>Abhi 3 baar use hua koi naya word nahi mila. Naye AI requests ke baad yahan terms dikhne lagenge.</TableCell></TableRow>}</TableBody>
      </Table>
    </CardContent></Card>
    <Card sx={{ mb: 3 }}><CardContent><Typography variant="h6" fontWeight={700} sx={{ mb: 1 }}>Test and approve a phrase rule</Typography>
      <Typography color="text.secondary" sx={{ mb: 2 }}>Only tested phrases are mapped to an intent. A candidate word can be used after it appears 3 times; select that company first. Ambiguous requests continue to the LLM, and rule matches still require preview confirmation.</Typography>
      <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
        <TextField label="Phrase" value={phrase} onChange={e => { setPhrase(e.target.value); setTested(false); }} fullWidth inputProps={{ maxLength: 120 }} />
        <FormControl sx={{ minWidth: 190 }}><InputLabel>Intent</InputLabel><Select value={intent} label="Intent" onChange={e => { setIntent(e.target.value); setTested(false); }}>{INTENTS.map(([value, label]) => <MenuItem key={value} value={value}>{label}</MenuItem>)}</Select></FormControl>
        <TextField label="Sample to test" value={sample} onChange={e => { setSample(e.target.value); setTested(false); }} fullWidth inputProps={{ maxLength: 300 }} />
        <Button variant="outlined" onClick={testPhrase} disabled={busy || !phrase.trim() || !sample.trim()}>Test</Button>
        <Button variant="contained" onClick={saveRule} disabled={busy || !tested}>Approve & Enable</Button>
      </Stack>
    </CardContent></Card>
    <Card><CardContent><Typography variant="h6" fontWeight={700} sx={{ mb: 1 }}>Approved rules</Typography>
      <Table size="small"><TableHead><TableRow><TableCell>Phrase</TableCell><TableCell>Intent</TableCell><TableCell>Status</TableCell><TableCell align="right">Actions</TableCell></TableRow></TableHead><TableBody>{rules.map(rule => <TableRow key={rule._id}><TableCell>{rule.phrase}</TableCell><TableCell>{rule.intent}</TableCell><TableCell>{rule.enabled ? 'Enabled' : 'Disabled'}</TableCell><TableCell align="right"><Button size="small" onClick={() => toggleRule(rule)} disabled={busy}>{rule.enabled ? 'Disable' : 'Enable'}</Button><Button size="small" color="error" onClick={() => deleteRule(rule._id)} disabled={busy}>Delete</Button></TableCell></TableRow>)}{!rules.length && <TableRow><TableCell colSpan={4}>No phrase rules added yet.</TableCell></TableRow>}</TableBody></Table>
    </CardContent></Card>
  </Box>;
}

export default function AiUsageAnalytics() {
  const [tab, setTab] = useState(0);
  const [phraseSeed, setPhraseSeed] = useState({ companyId: '', phrase: '', sample: '' });
  const openPhraseRule = ({ companyId, term }) => {
    const phrase = `create task ${term}`;
    setPhraseSeed({ companyId, phrase, sample: phrase });
    setTab(1);
  };

  return <Box>
    <Box sx={{ px: { xs: 2, md: 3 }, pt: 2, borderBottom: 1, borderColor: 'divider' }}>
      <Tabs value={tab} onChange={(_, value) => setTab(value)}>
        <Tab label="Chat Review" />
        <Tab label="Usage & Phrase Rules" />
      </Tabs>
    </Box>
    {tab === 0
      ? <AiChatReview onReviewPhrase={openPhraseRule} />
      : <AiUsageInsights key={`${phraseSeed.companyId}-${phraseSeed.phrase}`} {...phraseSeed} />}
  </Box>;
}
