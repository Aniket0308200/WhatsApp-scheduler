import axios from 'axios';

// Get or generate a unique session ID for this browser client
let sessionId = localStorage.getItem('wa_session_id');
if (!sessionId) {
  sessionId = 'session_' + Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15);
  localStorage.setItem('wa_session_id', sessionId);
}

// In local development use Vite's /api proxy, so the UI and the backend being
// edited in this workspace always talk to each other. Deployments can override
// this with VITE_API_BASE_URL.
export const BASE_URL = import.meta.env.VITE_API_BASE_URL ||
  (import.meta.env.DEV ? '/api' : 'https://api.wascheduler.site');
const API_BASE_URL = BASE_URL.endsWith('/api') ? BASE_URL : `${BASE_URL}/api`;

export const api = axios.create({
  baseURL: API_BASE_URL,
});

// Dynamic session mapping: Bind X-Session-ID to logged-in User Account ID
api.interceptors.request.use((config) => {
  try {
    const savedUser = localStorage.getItem('wa_auth_user');
    if (savedUser) {
      const parsed = JSON.parse(savedUser);
      if (parsed && parsed.id) {
        config.headers['X-Session-ID'] = `user_acc_${parsed.id}`;
        return config;
      }
    }
  } catch (err) {
    console.warn('[API] Error parsing auth user session:', err);
  }
  
  config.headers['X-Session-ID'] = sessionId;
  return config;
});

// ─── User Authentication (Sign Up & Sign In) ─────────────────────────────────
export const signUpUser  = (data) => api.post('/auth/signup', data).then(r => r.data);
export const signInUser  = (data) => api.post('/auth/login', data).then(r => r.data);
export const fetchAuthUser = (token) => api.get('/auth/me', { headers: { Authorization: `Bearer ${token}` } }).then(r => r.data);
export const fetchGoogleLoginUrl = () => api.get('/auth/google-login/url').then(r => r.data);
export const fetchUserQuota = () => api.get('/user/quota').then(r => r.data);

// ─── WhatsApp ─────────────────────────────────────────────────────────────────
export const fetchStatus        = ()       => api.get('/status').then(r => r.data);
export const forceReconnectSession = ()   => api.post('/reconnect').then(r => r.data);
export const requestPairingCode = (phone)  => api.post('/pairing-code', { phone }).then(r => r.data);
export const logout             = ()       => api.post('/logout').then(r => r.data);
export const syncGroups         = ()       => api.post('/contacts/sync-groups').then(r => r.data);
export const updateProfileName  = (name)   => api.put('/user/profile-name', { name }).then(r => r.data);
export const deleteGoogleAccount = (email) => api.delete('/auth/google/account', { data: { email } }).then(r => r.data);

/** Look up a contact's display name. Returns { name, exists } */
export const fetchContactName = (phone) =>
  api.get(`/contact/${phone}`).then(r => r.data);

/** Active live contact resolution for immediate name lookup */
export const resolveContactLive = (phone) =>
  api.post('/contacts/resolve', { phone }).then(r => r.data);

/** Fetch all contacts from database */
export const fetchAllContacts = () =>
  api.get('/contacts').then(r => r.data);

/** Search contacts by name or phone for autosuggest. Returns [{ phone, name }] */
export const searchContacts = (q) =>
  api.get(`/contacts/search?q=${encodeURIComponent(q)}`).then(r => r.data);

export const importContacts = (file) =>
  api.post('/contacts/import', file, {
    headers: { 'Content-Type': file.type || 'application/octet-stream', 'X-File-Name': file.name },
  }).then(r => r.data);

export function getActiveSessionId() {
  try {
    const savedUser = localStorage.getItem('wa_auth_user');
    if (savedUser) {
      const parsed = JSON.parse(savedUser);
      if (parsed && parsed.id) {
        return `user_acc_${parsed.id}`;
      }
    }
  } catch (err) {
    console.warn('[API] Error reading active session ID:', err);
  }
  return sessionId;
}

// ─── Google Contacts ─────────────────────────────────────────────────────────
export const fetchGoogleAuthUrl = () =>
  api.get(`/auth/google/url?sessionId=${getActiveSessionId()}`).then(r => r.data);

export const fetchLinkedGoogleAccounts = () =>
  api.get('/auth/google/linked').then(r => r.data);

// ─── Messages ────────────────────────────────────────────────────────────────
export const fetchMessages      = ()        => api.get('/messages', { params: { browserSessionId: sessionId } }).then(r => r.data);
export const scheduleMessage    = (payload) => api.post('/messages', payload).then(r => r.data);
export const rescheduleMessage  = (id, payload) => api.put(`/messages/${id}/reschedule`, payload).then(r => r.data);
export const cancelMessage      = (id)      => api.delete(`/messages/${id}`).then(r => r.data);
export const deleteMessage      = (id)      => api.delete(`/messages/${id}?permanent=true`).then(r => r.data);

// ─── Feedback & Support ──────────────────────────────────────────────────────
export const fetchPublicFeedback   = ()        => api.get('/feedback/public').then(r => r.data);
export const fetchPersonalFeedback = ()        => api.get('/feedback/personal').then(r => r.data);
export const submitFeedback        = (payload) => api.post('/feedback', payload).then(r => r.data);
export const toggleFeedbackLike    = (id)      => api.post(`/feedback/${id}/like`).then(r => r.data);
export const submitAdminReply      = (id, reply) => api.post(`/feedback/${id}/admin-reply`, { reply }).then(r => r.data);

// ─── Contact Us & Support Inquiries ──────────────────────────────────────────
export const submitContactForm     = (payload) => api.post('/contact', payload).then(r => r.data);
export const adminGetContactMessages = (token) =>
  api.get('/contact/messages', { headers: { Authorization: `Bearer ${token}` } }).then(r => r.data);
export const adminUpdateContactStatus = (token, id, data) =>
  api.put(`/contact/messages/${id}`, data, { headers: { Authorization: `Bearer ${token}` } }).then(r => r.data);
export const adminDeleteContactMessage = (token, id) =>
  api.delete(`/contact/messages/${id}`, { headers: { Authorization: `Bearer ${token}` } }).then(r => r.data);

// ─── Subscription & UPI Manual Verification ──────────────────────────────────
export const fetchSubscriptionConfig = () =>
  api.get('/subscription/config').then(r => r.data);

export const submitSubscriptionPayment = (payload) =>
  api.post('/subscription/submit', payload).then(r => r.data);

export const fetchSubscriptionStatus = (email) =>
  api.get(`/subscription/status${email ? `?email=${encodeURIComponent(email)}` : ''}`).then(r => r.data);

// ─── Live Presence Heartbeat ─────────────────────────────────────────────────
export const sendUserHeartbeat = (token) => {
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  return api.post('/auth/heartbeat', {}, { headers }).then(r => r.data).catch(() => {});
};

// ─── Super Admin APIs ────────────────────────────────────────────────────────
export const adminLogin = (data) =>
  api.post('/admin/login', data).then(r => r.data);

export const adminGetMe = (token) =>
  api.get('/admin/me', { headers: { Authorization: `Bearer ${token}` } }).then(r => r.data);

export const adminGetStats = (token) =>
  api.get('/admin/stats', { headers: { Authorization: `Bearer ${token}` } }).then(r => r.data);

export const adminGetUsers = (token) =>
  api.get('/admin/users', { headers: { Authorization: `Bearer ${token}` } }).then(r => r.data);

export const adminGetUserActivity = (token, userId) =>
  api.get(`/admin/users/${userId}/activity`, { headers: { Authorization: `Bearer ${token}` } }).then(r => r.data);

export const adminUpdateUserPlan = (token, userId, plan, billingCycle = 'monthly') =>
  api.post(`/admin/users/${userId}/plan`, { plan, billingCycle }, { headers: { Authorization: `Bearer ${token}` } }).then(r => r.data);

export const adminUpdateUserLock = (token, userId, isLocked) =>
  api.post(`/admin/users/${userId}/lock`, { isLocked }, { headers: { Authorization: `Bearer ${token}` } }).then(r => r.data);

export const adminGetSubscriptions = (token, status) =>
  api.get(`/admin/subscriptions${status ? `?status=${status}` : ''}`, { headers: { Authorization: `Bearer ${token}` } }).then(r => r.data);

export const adminApproveSubscription = (token, id, adminNotes) =>
  api.post(`/admin/subscriptions/${id}/approve`, { adminNotes }, { headers: { Authorization: `Bearer ${token}` } }).then(r => r.data);

export const adminRejectSubscription = (token, id, adminNotes) =>
  api.post(`/admin/subscriptions/${id}/reject`, { adminNotes }, { headers: { Authorization: `Bearer ${token}` } }).then(r => r.data);

export const adminDeleteSubscription = (token, id) =>
  api.delete(`/admin/subscriptions/${id}`, { headers: { Authorization: `Bearer ${token}` } }).then(r => r.data);

export const adminGetFeedbacks = (token) =>
  api.get('/admin/feedbacks', { headers: { Authorization: `Bearer ${token}` } }).then(r => r.data);

export const adminReplyFeedback = (token, id, reply) =>
  api.post(`/admin/feedbacks/${id}/reply`, { reply }, { headers: { Authorization: `Bearer ${token}` } }).then(r => r.data);

export const adminEditFeedbackReply = (token, id, replyIndex, reply) =>
  api.put(`/admin/feedbacks/${id}/reply/${replyIndex}`, { reply }, { headers: { Authorization: `Bearer ${token}` } }).then(r => r.data);

export const adminDeleteFeedbackReply = (token, id, replyIndex) =>
  api.delete(`/admin/feedbacks/${id}/reply/${replyIndex}`, { headers: { Authorization: `Bearer ${token}` } }).then(r => r.data);

export const adminToggleRepliedFeedback = (token, id, isReplied) =>
  api.post(`/admin/feedbacks/${id}/toggle-replied`, { isReplied }, { headers: { Authorization: `Bearer ${token}` } }).then(r => r.data);

export const adminDeleteFeedback = (token, id) =>
  api.delete(`/admin/feedbacks/${id}`, { headers: { Authorization: `Bearer ${token}` } }).then(r => r.data);

// ─── Analytics APIs ──────────────────────────────────────────────────────────
export const trackAnalyticsVisit = (payload) => {
  try {
    const hasAdminToken = Boolean(localStorage.getItem('wa_admin_token'));
    const authUser = localStorage.getItem('wa_auth_user') || '';
    const adminUser = localStorage.getItem('wa_admin_user') || '';
    if (
      hasAdminToken ||
      authUser.toLowerCase().includes('aniketchouhan314@gmail.com') ||
      adminUser.toLowerCase().includes('aniketchouhan314@gmail.com')
    ) {
      return Promise.resolve({ success: true, ignored: true });
    }
  } catch {}
  return api.post('/analytics/track', payload).then(r => r.data).catch(() => {});
};

export const adminGetAnalytics = (token, params = {}) => {
  const query = new URLSearchParams(params).toString();
  return api.get(`/admin/analytics${query ? `?${query}` : ''}`, {
    headers: { Authorization: `Bearer ${token}` }
  }).then(r => r.data);
};

// ─── Email Automation APIs ───────────────────────────────────────────────────
export const adminGetEmailAutomation = (token) =>
  api.get('/admin/email-automation', { headers: { Authorization: `Bearer ${token}` } }).then(r => r.data);

export const adminUpdateEmailWorkflow = (token, key, data) =>
  api.put(`/admin/email-automation/workflows/${key}`, data, { headers: { Authorization: `Bearer ${token}` } }).then(r => r.data);

export const adminVerifyEmailSmtp = (token) =>
  api.post('/admin/email-automation/verify-smtp', {}, { headers: { Authorization: `Bearer ${token}` } }).then(r => r.data);

export const adminSendTestEmail = (token, data) =>
  api.post('/admin/email-automation/test', data, { headers: { Authorization: `Bearer ${token}` } }).then(r => r.data);

export const adminSendManualEmail = (token, data) =>
  api.post('/admin/email-automation/send-manual', data, { headers: { Authorization: `Bearer ${token}` } }).then(r => r.data);

export const adminCancelEmailJob = (token, id) =>
  api.post(`/admin/email-automation/jobs/${id}/cancel`, {}, { headers: { Authorization: `Bearer ${token}` } }).then(r => r.data);

export const adminDeleteEmailJob = (token, id) =>
  api.delete(`/admin/email-automation/jobs/${id}`, { headers: { Authorization: `Bearer ${token}` } }).then(r => r.data);


