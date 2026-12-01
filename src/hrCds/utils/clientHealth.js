// One place that decides a client's status, renewal and contact links, so Client Management,
// Active Clients and the client details page always agree (Clients audit bugs 06 and 07).

const DAY_MS = 24 * 60 * 60 * 1000;

const startOfDay = value => {
  const date = new Date(value);
  date.setHours(0, 0, 0, 0);
  return date;
};

// "3 Jan 2027" instead of the ambiguous "03/01/2027".
export const formatClientDate = value => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
};

export const getLatestSubscription = client => {
  const subscriptions = Array.isArray(client?.subscription) ? client.subscription : [];
  if (!subscriptions.length) return null;
  return [...subscriptions].sort((a, b) => {
    const byNumber = Number(b.subscriptionNo || 0) - Number(a.subscriptionNo || 0);
    if (byNumber) return byNumber;
    return new Date(b.endDate || 0) - new Date(a.endDate || 0);
  })[0];
};

// Days until the plan ends (negative once it has ended). null when there is no end date.
export const getDaysUntilRenewal = (client, now = new Date()) => {
  const latest = getLatestSubscription(client);
  if (!latest?.endDate) return null;
  const end = startOfDay(latest.endDate);
  if (Number.isNaN(end.getTime())) return null;
  return Math.round((end - startOfDay(now)) / DAY_MS);
};

// Status shown everywhere. The stored `status` stays the source for On Hold / Inactive; a client
// stored as "Active" whose latest plan has ended is shown as "Plan expired" instead of green.
export const getClientStatus = (client, now = new Date()) => {
  const stored = String(client?.status || '').trim().toLowerCase();
  if (stored === 'on hold') return { key: 'on-hold', label: 'On hold', tone: 'warning' };
  if (stored === 'inactive') return { key: 'inactive', label: 'Inactive', tone: 'muted' };
  const daysLeft = getDaysUntilRenewal(client, now);
  if (daysLeft !== null && daysLeft < 0) return { key: 'expired', label: 'Plan expired', tone: 'danger' };
  if (stored === 'active' || !stored) return { key: 'active', label: 'Active', tone: 'success' };
  return { key: stored.replace(/\s+/g, '-'), label: client.status, tone: 'info' };
};

// "Renews in 36 days" / "Expired 4 days ago" / "No plan".
export const getRenewalInfo = (client, now = new Date()) => {
  const latest = getLatestSubscription(client);
  const daysLeft = getDaysUntilRenewal(client, now);
  if (!latest || daysLeft === null) return { label: 'No plan', detail: '', tone: 'muted', daysLeft: null };
  const endLabel = formatClientDate(latest.endDate);
  if (daysLeft < 0) {
    const ago = Math.abs(daysLeft);
    return { label: `Expired ${ago} day${ago === 1 ? '' : 's'} ago`, detail: `Ended ${endLabel}`, tone: 'danger', daysLeft };
  }
  if (daysLeft === 0) return { label: 'Ends today', detail: endLabel, tone: 'danger', daysLeft };
  return {
    label: `Renews in ${daysLeft} day${daysLeft === 1 ? '' : 's'}`,
    detail: endLabel,
    tone: daysLeft <= 30 ? 'warning' : 'success',
    daysLeft,
  };
};

// Plans were created per person ("Sarla Rani – ₹90,000"). Show the price and length so the line
// describes the plan, and do not repeat a person's name as if it were a plan name (bug 03).
export const getPlanLabel = client => {
  const latest = getLatestSubscription(client);
  if (!latest) return 'No plan';
  const rawName = String(latest.planName || '').trim();
  const personNames = [client?.client, client?.contactPerson, client?.parentClientName]
    .map(value => String(value || '').trim().toLowerCase())
    .filter(Boolean);
  const looksLikePerson = !rawName || personNames.includes(rawName.toLowerCase());
  const spanDays = latest.startDate && latest.endDate ? (new Date(latest.endDate) - new Date(latest.startDate)) / DAY_MS : 0;
  const months = Number(latest.months || latest.durationMonths || 0) || (spanDays > 20 ? Math.max(1, Math.round(spanDays / 30.44)) : 0);
  const price = Number(latest.price || 0);
  const parts = [
    looksLikePerson ? 'Custom plan' : rawName,
    price > 0 ? `₹${price.toLocaleString('en-IN')}` : '',
    months > 0 ? `${months} month${months === 1 ? '' : 's'}` : '',
  ].filter(Boolean);
  return parts.join(' · ');
};

const isPaidReceipt = receipt => ['approved', 'paid', 'verified'].includes(String(receipt?.status || '').toLowerCase());
const isPaidInvoice = invoice => String(invoice?.status || '').toLowerCase() === 'paid';

// Money actually received (approved receipts + paid invoices). Plan prices are not revenue.
export const getReceivedAmount = client => {
  const receipts = (client?.paymentReceipts || []).filter(isPaidReceipt).reduce((sum, r) => sum + Number(r.amount || 0), 0);
  const invoices = (client?.dueInvoices || []).filter(isPaidInvoice).reduce((sum, i) => sum + Number(i.amount || 0), 0);
  return receipts + invoices;
};

export const getOutstandingAmount = client => (client?.dueInvoices || [])
  .filter(invoice => !isPaidInvoice(invoice) && String(invoice?.status || '').toLowerCase() !== 'cancelled')
  .reduce((sum, invoice) => sum + Number(invoice.amount || 0), 0);

// Latest received payment from receipts or paid invoices (bug 04: was "N/A" for every client).
export const getLastPayment = client => {
  const receipts = (client?.paymentReceipts || []).filter(isPaidReceipt)
    .map(r => ({ amount: Number(r.amount || 0), date: r.verifiedAt || r.uploadDate || r.createdAt }));
  const invoices = (client?.dueInvoices || []).filter(isPaidInvoice)
    .map(i => ({ amount: Number(i.amount || 0), date: i.paidAt || i.updatedAt || i.dueDate }));
  return [...receipts, ...invoices]
    .filter(item => item.date && !Number.isNaN(new Date(item.date).getTime()))
    .sort((a, b) => new Date(b.date) - new Date(a.date))[0] || null;
};

export const formatRupees = amount => {
  const value = Number(amount || 0);
  return value > 0 ? `₹${value.toLocaleString('en-IN')}` : '—';
};

// Indian numbers without a country code get +91 for WhatsApp.
export const getPhoneDigits = phone => {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10) return `91${digits}`;
  return digits.replace(/^0+/, '');
};

export const getCallLink = phone => {
  const digits = String(phone || '').replace(/[^\d+]/g, '');
  return digits ? `tel:${digits}` : '';
};

export const getWhatsAppLink = (phone, message = '') => {
  const digits = getPhoneDigits(phone);
  if (!digits) return '';
  return `https://wa.me/${digits}${message ? `?text=${encodeURIComponent(message)}` : ''}`;
};

export const pluralize = (count, singular, plural = `${singular}s`) => `${count} ${count === 1 ? singular : plural}`;
