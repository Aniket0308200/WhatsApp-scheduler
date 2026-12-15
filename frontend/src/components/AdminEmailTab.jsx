import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import toast from 'react-hot-toast';
import {
  adminGetEmailAutomation,
  adminUpdateEmailWorkflow,
  adminVerifyEmailSmtp,
  adminSendTestEmail,
  adminSendManualEmail,
  adminCancelEmailJob,
  adminDeleteEmailJob
} from '../api';
import PaginationControl from './AdminPagination';

const WEEKDAYS = [
  { id: 0, short: 'Sun' },
  { id: 1, short: 'Mon' },
  { id: 2, short: 'Tue' },
  { id: 3, short: 'Wed' },
  { id: 4, short: 'Thu' },
  { id: 5, short: 'Fri' },
  { id: 6, short: 'Sat' }
];

function formatHourIST(h) {
  const hr = Number(h ?? 11);
  if (hr === 0) return '12:00 AM IST';
  if (hr < 12) return `${hr}:00 AM IST`;
  if (hr === 12) return '12:00 PM IST';
  return `${hr - 12}:00 PM IST`;
}

function formatDaysSummary(days = [2, 5]) {
  if (!Array.isArray(days) || days.length === 0) return 'No days set';
  return days
    .map(d => WEEKDAYS.find(w => w.id === d)?.short)
    .filter(Boolean)
    .join(', ');
}

function formatDateTimeIST(dt) {
  if (!dt) return '—';
  try {
    return new Date(dt).toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    });
  } catch {
    return String(dt);
  }
}

export default function AdminEmailTab({ token, adminEmail = 'aniketchouhan314@gmail.com', users = [] }) {
  const [loading, setLoading] = useState(true);
  const [smtp, setSmtp] = useState(null);
  const [workflows, setWorkflows] = useState([]);
  const [drafts, setDrafts] = useState({});
  const [logs, setLogs] = useState([]);
  const [stats, setStats] = useState({ pending: 0, sent: 0, failed: 0 });
  const [savingKey, setSavingKey] = useState(null);
  const [verifyingSmtp, setVerifyingSmtp] = useState(false);
  const [testingKey, setTestingKey] = useState(null);
  const [sendingManualKey, setSendingManualKey] = useState(null);
  const [testEmailMap, setTestEmailMap] = useState({});
  const [manualRecipientMap, setManualRecipientMap] = useState({});
  const [logFilter, setLogFilter] = useState('all');
  const [logPage, setLogPage] = useState(1);
  const [logPageSize, setLogPageSize] = useState(10);
  const [showSmtpGuide, setShowSmtpGuide] = useState(false);
  const [editingKey, setEditingKey] = useState(null);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const dropdownRef = useRef(null);

  const loadData = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const data = await adminGetEmailAutomation(token);
      setSmtp(data.smtp || null);
      const list = data.workflows || [];
      setWorkflows(list);
      setLogs(data.logs || []);
      setStats(data.stats || { pending: 0, sent: 0, failed: 0 });

      setDrafts(() => {
        const next = {};
        for (const wf of list) {
          next[wf.key] = {
            enabled: Boolean(wf.enabled),
            delayMinutes: wf.delayMinutes ?? 1,
            scheduleDays: Array.isArray(wf.scheduleDays) ? wf.scheduleDays : [2, 5],
            scheduleHourIST: wf.scheduleHourIST ?? 11,
            inactivityDays: wf.inactivityDays ?? 5,
            cooldownDays: wf.cooldownDays ?? 3,
            targetAudience: wf.targetAudience || 'connected_only',
            subject: wf.subject || '',
            body: wf.body || ''
          };
        }
        return next;
      });
    } catch (err) {
      toast.error(err?.response?.data?.error || 'Failed to load email workflows.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    setDropdownOpen(false);
    if (!editingKey) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setDropdownOpen(false);
        setEditingKey(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editingKey]);

  useEffect(() => {
    if (!dropdownOpen) return undefined;
    const handleOutside = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [dropdownOpen]);

  const updateDraft = (key, field, value) => {
    setDrafts(prev => ({
      ...prev,
      [key]: {
        ...(prev[key] || {}),
        [field]: value
      }
    }));
  };

  const toggleScheduleDay = (key, dayId) => {
    setDrafts(prev => {
      const curr = prev[key]?.scheduleDays || [2, 5];
      const exists = curr.includes(dayId);
      if (exists && curr.length <= 1) {
        toast.error('Keep at least 1 day selected.');
        return prev;
      }
      const nextDays = exists
        ? curr.filter(d => d !== dayId)
        : [...curr, dayId].sort((a, b) => a - b);
      return {
        ...prev,
        [key]: {
          ...(prev[key] || {}),
          scheduleDays: nextDays
        }
      };
    });
  };

  const buildUpdatePayload = (draft, overrideEnabled = null) => ({
    enabled: overrideEnabled !== null ? overrideEnabled : Boolean(draft.enabled),
    delayMinutes: Number(draft.delayMinutes ?? 0),
    scheduleDays: draft.scheduleDays,
    scheduleHourIST: Number(draft.scheduleHourIST ?? 11),
    inactivityDays: Number(draft.inactivityDays ?? 5),
    cooldownDays: Number(draft.cooldownDays ?? 3),
    targetAudience: draft.targetAudience || 'connected_only',
    subject: draft.subject,
    body: draft.body
  });

  const handleToggleWorkflow = async (wf) => {
    if (wf.isManual) return;
    const draft = drafts[wf.key] || wf;
    const nextEnabled = !Boolean(draft.enabled);
    setSavingKey(wf.key);
    try {
      const res = await adminUpdateEmailWorkflow(token, wf.key, buildUpdatePayload(draft, nextEnabled));
      toast.success(nextEnabled ? `${wf.name} activated` : `${wf.name} paused`);
      if (res.workflow) {
        await loadData();
      }
    } catch (err) {
      toast.error(err?.response?.data?.error || 'Failed to toggle workflow.');
    } finally {
      setSavingKey(null);
    }
  };

  const handleSaveWorkflow = async (wf) => {
    const draft = drafts[wf.key];
    if (!draft) return;
    if (!String(draft.subject || '').trim() || !String(draft.body || '').trim()) {
      toast.error('Subject and Body both are required.');
      return;
    }
    setSavingKey(wf.key);
    try {
      await adminUpdateEmailWorkflow(token, wf.key, buildUpdatePayload(draft));
      toast.success(`Saved "${wf.name}"`);
      await loadData();
      if (!wf.isManual) {
        setEditingKey(null);
      }
    } catch (err) {
      toast.error(err?.response?.data?.error || 'Failed to save template.');
    } finally {
      setSavingKey(null);
    }
  };

  const handleVerifySmtp = async () => {
    setVerifyingSmtp(true);
    try {
      const res = await adminVerifyEmailSmtp(token);
      toast.success(res.message || 'SMTP connection verified!');
      if (res.smtp) setSmtp(res.smtp);
    } catch (err) {
      toast.error(err?.response?.data?.error || 'SMTP verification failed.');
    } finally {
      setVerifyingSmtp(false);
    }
  };

  const handleSendTest = async (wf) => {
    const draft = drafts[wf.key] || wf;
    const toEmail = (testEmailMap[wf.key] || adminEmail || '').trim();
    if (!toEmail || !toEmail.includes('@')) {
      toast.error('Please enter a valid test email.');
      return;
    }
    setTestingKey(wf.key);
    try {
      const res = await adminSendTestEmail(token, {
        toEmail,
        subject: draft.subject,
        body: draft.body,
        sampleName: 'Aniket'
      });
      toast.success(res.message || `Test email sent to ${toEmail}`);
    } catch (err) {
      toast.error(err?.response?.data?.error || 'Failed to send test email.');
    } finally {
      setTestingKey(null);
    }
  };

  const handleSendManual = async (wf) => {
    const draft = drafts[wf.key] || wf;
    const rec = manualRecipientMap[wf.key] || {};
    const toEmail = String(rec.email || '').trim();
    const recipientName = String(rec.name || '').trim();

    if (!toEmail || !toEmail.includes('@')) {
      toast.error('Please enter customer email address first.');
      return;
    }
    if (!String(draft.subject || '').trim() || !String(draft.body || '').trim()) {
      toast.error('Subject and Body both are required.');
      return;
    }

    setSendingManualKey(wf.key);
    try {
      const res = await adminSendManualEmail(token, {
        workflowKey: wf.key,
        workflowName: wf.name,
        toEmail,
        recipientName,
        subject: draft.subject,
        body: draft.body
      });
      toast.success(res.message || `Email sent to ${toEmail}!`);
      setManualRecipientMap(prev => ({
        ...prev,
        [wf.key]: { email: '', name: '' }
      }));
      await loadData();
      setEditingKey(null);
    } catch (err) {
      toast.error(err?.response?.data?.error || 'Failed to send email.');
    } finally {
      setSendingManualKey(null);
    }
  };

  const handleCancelJob = async (id) => {
    try {
      await adminCancelEmailJob(token, id);
      toast.success('Pending email cancelled.');
      await loadData();
    } catch (err) {
      toast.error(err?.response?.data?.error || 'Could not cancel job.');
    }
  };

  const handleDeleteJob = async (id) => {
    try {
      await adminDeleteEmailJob(token, id);
      setLogs(prev => prev.filter(item => item._id !== id));
      toast.success('Log deleted.');
    } catch (err) {
      toast.error(err?.response?.data?.error || 'Could not delete log.');
    }
  };

  const autoWorkflows = workflows.filter(w => !w.isManual);
  const manualTemplates = workflows.filter(w => Boolean(w.isManual));
  const filteredLogs = logs.filter(l => logFilter === 'all' || l.status === logFilter);
  const totalLogPages = Math.max(1, Math.ceil(filteredLogs.length / logPageSize));
  const safeLogPage = Math.min(Math.max(1, logPage), totalLogPages);
  const paginatedLogs = filteredLogs.slice(
    (safeLogPage - 1) * logPageSize,
    safeLogPage * logPageSize
  );

  const emailUsers = useMemo(() => {
    const seen = new Set();
    const list = [];
    for (const u of users) {
      const em = String(u?.email || '').trim();
      if (!em || !em.includes('@') || em.toLowerCase().includes('no email')) continue;
      const lower = em.toLowerCase();
      if (seen.has(lower)) continue;
      seen.add(lower);
      list.push({
        id: u.id || lower,
        email: em,
        name: u.name && u.name !== 'User' ? u.name : '',
        phone: u.phone || '',
        plan: u.plan || 'free'
      });
    }
    return list;
  }, [users]);

  const editingWorkflow = editingKey ? workflows.find(w => w.key === editingKey) : null;
  const editingDraft = editingWorkflow ? drafts[editingWorkflow.key] || editingWorkflow : null;
  const editingManualRec = editingWorkflow ? manualRecipientMap[editingWorkflow.key] || { email: '', name: '' } : { email: '', name: '' };

  const filteredDropdownUsers = useMemo(() => {
    const q = String(editingManualRec.email || '').trim().toLowerCase();
    if (!q) return emailUsers.slice(0, 50);
    return emailUsers
      .filter(
        u =>
          u.email.toLowerCase().includes(q) ||
          u.name.toLowerCase().includes(q) ||
          String(u.phone || '').includes(q)
      )
      .slice(0, 50);
  }, [emailUsers, editingManualRec.email]);

  const getWorkflowIcon = (wf) => {
    if (wf.triggerEvent === 'signup') return '👋';
    if (wf.triggerEvent === 'whatsapp_connect') return '📱';
    if (wf.triggerEvent === 'inactivity_reminder') return '⏰';
    if (wf.key.includes('pro')) return '🚀';
    return '🌱';
  };

  return (
    <div className="space-y-6">
      {/* ── Top Bar: Sender SMTP Status + Queue Counts ──────────────────────── */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-5 shadow-xl space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2 className="text-base sm:text-lg font-black text-white flex items-center gap-2">
                <span>✉️</span>
                <span>Email Workflows &amp; Plan Templates</span>
              </h2>
              {smtp?.configured ? (
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                  ● SMTP Configured ({smtp.fromAddress})
                </span>
              ) : (
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                  ● SMTP Not Set in .env
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400">
              Click any card below to edit Subject/Body, adjust schedule, or send a mail manually.
            </p>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            <div className="flex items-center gap-2 text-[11px] bg-slate-950 border border-slate-800 px-3 py-1.5 rounded-xl">
              <span className="text-amber-300 font-bold">⏳ {stats.pending} Pending</span>
              <span className="text-slate-700">|</span>
              <span className="text-emerald-300 font-bold">✓ {stats.sent} Sent</span>
              <span className="text-slate-700">|</span>
              <span className="text-rose-300 font-bold">✕ {stats.failed} Failed</span>
            </div>

            <button
              type="button"
              onClick={handleVerifySmtp}
              disabled={verifyingSmtp || !smtp?.configured}
              className="px-3.5 py-2 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 disabled:opacity-40 transition-all"
            >
              {verifyingSmtp ? 'Testing…' : 'Verify Email SMTP'}
            </button>

            <button
              type="button"
              onClick={() => setShowSmtpGuide(p => !p)}
              className="px-3.5 py-2 rounded-xl text-xs font-bold bg-emerald-950/50 hover:bg-emerald-900/60 text-emerald-300 border border-emerald-800/60 transition-all"
            >
              {showSmtpGuide ? 'Hide SMTP Info' : 'SMTP Setup Info'}
            </button>
          </div>
        </div>

        {showSmtpGuide && (
          <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 text-xs text-slate-300 space-y-2">
            <div className="font-bold text-emerald-300">Resend SMTP `.env` Settings (VPS):</div>
            <pre className="p-3 rounded-xl bg-slate-900 border border-slate-800 text-[11px] text-emerald-200 overflow-x-auto font-mono leading-relaxed">
{`EMAIL_SMTP_HOST=smtp.resend.com
EMAIL_SMTP_PORT=465
EMAIL_SMTP_SECURE=true
EMAIL_SMTP_USER=resend
EMAIL_SMTP_PASS=YOUR_RESEND_API_KEY
EMAIL_FROM_NAME=WA Scheduler Support
EMAIL_FROM_ADDRESS=support@wascheduler.site`}
            </pre>
          </div>
        )}
      </div>

      {/* ── Section 1: Automated Workflows (Signup, WA Connect, Reminder) ──── */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2 px-1">
          <div>
            <h3 className="text-sm font-black text-white">⚡ Automated Email Workflows</h3>
            <p className="text-[11px] text-slate-400">
              Signup &amp; WhatsApp Connect trigger strictly for new users; Weekly Reminder runs on your chosen days.
            </p>
          </div>
        </div>

        {loading && workflows.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-400 bg-slate-900/90 border border-slate-800 rounded-3xl">
            Loading email workflows…
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {autoWorkflows.map((wf) => {
              const draft = drafts[wf.key] || wf;
              const isSaving = savingKey === wf.key;
              const isActive = Boolean(draft.enabled);
              const isReminder = wf.triggerEvent === 'inactivity_reminder';

              return (
                <div
                  key={wf.key}
                  role="button"
                  tabIndex={0}
                  onClick={() => setEditingKey(wf.key)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setEditingKey(wf.key);
                    }
                  }}
                  className={`group text-left bg-slate-900/90 hover:bg-slate-900 border rounded-3xl p-5 shadow-xl cursor-pointer transition-all duration-200 flex flex-col justify-between gap-4 ${
                    isActive
                      ? 'border-emerald-700/60 hover:border-emerald-500/80'
                      : 'border-slate-800 hover:border-slate-600'
                  }`}
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-base">{getWorkflowIcon(wf)}</span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            isActive
                              ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                              : 'bg-slate-800 text-slate-400 border-slate-700'
                          }`}
                        >
                          {isActive ? 'ACTIVE' : 'PAUSED'}
                        </span>
                      </div>

                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleToggleWorkflow(wf);
                        }}
                        className={`shrink-0 px-2.5 py-1 rounded-xl text-[11px] font-bold border transition-all ${
                          isActive
                            ? 'bg-emerald-600 hover:bg-emerald-500 text-white border-emerald-500'
                            : 'bg-slate-800 hover:bg-slate-700 text-slate-300 border-slate-700'
                        }`}
                      >
                        {isActive ? '● Active' : '○ Paused'}
                      </button>
                    </div>

                    <div className="space-y-1">
                      <h4 className="text-sm font-black text-white group-hover:text-emerald-300 transition-colors">
                        {wf.name}
                      </h4>
                      <p className="text-xs text-slate-400 leading-relaxed">
                        {wf.description}
                      </p>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-slate-800/90 flex items-center justify-between gap-2 flex-wrap text-[11px]">
                    {isReminder ? (
                      <span className="px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-800 font-semibold text-slate-200">
                        📅 {formatDaysSummary(draft.scheduleDays)} • {draft.inactivityDays ?? 5}d inactive
                      </span>
                    ) : (
                      <span className="px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-800 font-semibold text-slate-200">
                        ⏱ {draft.delayMinutes ?? 1} min delay
                      </span>
                    )}

                    <span className="text-emerald-400 font-bold group-hover:translate-x-0.5 transition-transform">
                      Edit →
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ── Section 2: Manual Plan Approval Templates (Never Auto) ──────────── */}
      <div className="space-y-3">
        <div className="px-1">
          <h3 className="text-sm font-black text-white">💳 Plan Approval Email Templates (Manual Send Only)</h3>
          <p className="text-[11px] text-slate-400">
            Admin Panel se plan manually approve karne ke baad card khol kar customer ka email daalein aur bhej dein — ye automatic kabhi nahi chalenge.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {manualTemplates.map((wf) => (
            <div
              key={wf.key}
              role="button"
              tabIndex={0}
              onClick={() => setEditingKey(wf.key)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setEditingKey(wf.key);
                }
              }}
              className="group text-left bg-slate-900/90 hover:bg-slate-900 border border-slate-800 hover:border-emerald-600/60 rounded-3xl p-4 sm:p-5 shadow-xl cursor-pointer transition-all duration-200 flex flex-col justify-between gap-3"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-base">{getWorkflowIcon(wf)}</span>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                    MANUAL ONLY
                  </span>
                </div>
                <h4 className="text-sm font-black text-white group-hover:text-emerald-300 transition-colors">
                  {wf.name}
                </h4>
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  {wf.description}
                </p>
              </div>

              <div className="pt-2.5 border-t border-slate-800/80 flex items-center justify-between text-[11px]">
                <span className="text-slate-500">Click to enter email</span>
                <span className="text-emerald-400 font-bold group-hover:translate-x-0.5 transition-transform">
                  Open &amp; Send →
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* ── Expanded Workflow / Manual Template Modal (Portal to document.body to avoid parent space-y margin) ── */}
      {editingWorkflow && editingDraft && createPortal(
        <div
          className="fixed inset-0 z-[9999] m-0 flex items-center justify-center p-3 sm:p-5 bg-[#00000090] backdrop-blur-md animate-fade-in"
          onClick={() => setEditingKey(null)}
        >
          <div
            className="max-w-2xl w-full bg-slate-900 border border-slate-700/80 rounded-3xl overflow-hidden max-h-[92vh] flex flex-col"
            style={{ boxShadow: '0 0 100px -12px rgb(255 255 255 / 25%)' }}
            onClick={e => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="p-4 sm:p-5 bg-slate-950/90 border-b border-slate-800 flex items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-lg">{getWorkflowIcon(editingWorkflow)}</span>
                  <h3 className="text-base sm:text-lg font-black text-white">
                    {editingWorkflow.name}
                  </h3>
                  {editingWorkflow.isManual ? (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                      MANUAL SEND
                    </span>
                  ) : (
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                        editingDraft.enabled
                          ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                          : 'bg-slate-800 text-slate-400 border-slate-700'
                      }`}
                    >
                      {editingDraft.enabled ? 'ACTIVE' : 'PAUSED'}
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-400">
                  {editingWorkflow.description}
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {!editingWorkflow.isManual && (
                  <button
                    type="button"
                    disabled={savingKey === editingWorkflow.key}
                    onClick={() => handleToggleWorkflow(editingWorkflow)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all ${
                      editingDraft.enabled
                        ? 'bg-emerald-600 hover:bg-emerald-500 text-white border-emerald-500'
                        : 'bg-slate-800 hover:bg-slate-700 text-slate-300 border-slate-700'
                    }`}
                  >
                    {editingDraft.enabled ? '● Active (Pause)' : '○ Paused (Activate)'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setEditingKey(null)}
                  className="w-8 h-8 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white flex items-center justify-center text-sm font-bold"
                  title="Close"
                >
                  ✕
                </button>
              </div>
            </div>

            {/* Modal Body */}
            <div className="p-4 sm:p-6 overflow-y-auto space-y-4">
              {/* Inbox-Style Recipient Picker + Name (For Manual Plan Templates) */}
              {editingWorkflow.isManual && (
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-start">
                  <div className="sm:col-span-8 space-y-1.5 relative" ref={dropdownRef}>
                    <label className="block text-xs font-bold text-slate-200">
                      To (Select User or Type Email)
                    </label>
                    <div className="relative">
                      <input
                        type="email"
                        value={editingManualRec.email}
                        onFocus={() => setDropdownOpen(true)}
                        onClick={() => setDropdownOpen(true)}
                        onChange={e => {
                          const val = e.target.value;
                          setDropdownOpen(true);
                          setManualRecipientMap(prev => ({
                            ...prev,
                            [editingWorkflow.key]: {
                              ...(prev[editingWorkflow.key] || {}),
                              email: val
                            }
                          }));
                        }}
                        placeholder="Click to choose user or type email..."
                        className="w-full pl-3.5 pr-14 py-2.5 rounded-xl bg-slate-950 border border-slate-700 focus:border-emerald-500 text-xs sm:text-sm text-white placeholder-slate-500 outline-none transition-all"
                      />
                      <div className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center gap-1">
                        {editingManualRec.email && (
                          <button
                            type="button"
                            onClick={() => {
                              setManualRecipientMap(prev => ({
                                ...prev,
                                [editingWorkflow.key]: { email: '', name: '' }
                              }));
                              setDropdownOpen(true);
                            }}
                            className="text-slate-400 hover:text-white text-xs px-1"
                            title="Clear"
                          >
                            ✕
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setDropdownOpen(p => !p)}
                          className="text-slate-400 hover:text-emerald-400 text-xs px-1"
                          title="Toggle user list"
                        >
                          ▾
                        </button>
                      </div>
                    </div>

                    {/* Searchable User Email Dropdown */}
                    {dropdownOpen && (
                      <div className="absolute left-0 right-0 top-full mt-1.5 z-50 max-h-60 overflow-y-auto bg-slate-950 border border-slate-700 rounded-2xl shadow-2xl divide-y divide-slate-800/80">
                        {filteredDropdownUsers.length === 0 ? (
                          <div className="px-3.5 py-3 text-xs text-slate-400">
                            No matching registered user — you can still send directly to this typed email.
                          </div>
                        ) : (
                          filteredDropdownUsers.map(u => (
                            <button
                              key={u.id}
                              type="button"
                              onClick={() => {
                                setManualRecipientMap(prev => ({
                                  ...prev,
                                  [editingWorkflow.key]: {
                                    email: u.email,
                                    name: u.name || 'Sir'
                                  }
                                }));
                                setDropdownOpen(false);
                              }}
                              className="w-full text-left px-3.5 py-2.5 hover:bg-slate-800/80 transition-colors flex items-center justify-between gap-2"
                            >
                              <div className="min-w-0">
                                <div className="text-xs font-bold text-white truncate">
                                  {u.email}
                                </div>
                                <div className="text-[11px] text-slate-400 truncate">
                                  {u.name || 'Sir'}{u.phone ? ` • +${u.phone}` : ''}
                                </div>
                              </div>
                              <span className="shrink-0 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-slate-800 text-slate-300 border border-slate-700">
                                {u.plan}
                              </span>
                            </button>
                          ))
                        )}
                      </div>
                    )}
                  </div>

                  <div className="sm:col-span-4 space-y-1.5">
                    <label className="block text-xs font-bold text-slate-200">
                      Name (Blank = Sir)
                    </label>
                    <input
                      type="text"
                      value={editingManualRec.name}
                      onChange={e =>
                        setManualRecipientMap(prev => ({
                          ...prev,
                          [editingWorkflow.key]: {
                            ...(prev[editingWorkflow.key] || {}),
                            name: e.target.value
                          }
                        }))
                      }
                      placeholder="Sir"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 focus:border-emerald-500 text-xs sm:text-sm text-white placeholder-slate-500 outline-none transition-all"
                    />
                  </div>
                </div>
              )}

              {/* Weekly Reminder Schedule Controls (only for inactivity_reminder) */}
              {editingWorkflow.triggerEvent === 'inactivity_reminder' && (
                <div className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-3.5">
                  <div className="space-y-1.5">
                    <label className="block text-xs font-bold text-slate-200">
                      Select Days of Week (e.g. 2 Days / Week)
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {WEEKDAYS.map(day => {
                        const selected = (editingDraft.scheduleDays || []).includes(day.id);
                        return (
                          <button
                            key={day.id}
                            type="button"
                            onClick={() => toggleScheduleDay(editingWorkflow.key, day.id)}
                            className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all ${
                              selected
                                ? 'bg-emerald-600 text-white border-emerald-500'
                                : 'bg-slate-900 text-slate-400 border-slate-700 hover:text-white'
                            }`}
                          >
                            {day.short}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="space-y-1">
                      <label className="block text-[11px] font-bold text-slate-300">Send Time (IST)</label>
                      <select
                        value={editingDraft.scheduleHourIST ?? 11}
                        onChange={e => updateDraft(editingWorkflow.key, 'scheduleHourIST', Number(e.target.value))}
                        className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 focus:border-emerald-500 text-xs text-white outline-none"
                      >
                        {Array.from({ length: 24 }, (_, hr) => (
                          <option key={hr} value={hr}>
                            {formatHourIST(hr)}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="block text-[11px] font-bold text-slate-300">Inactive For (Days)</label>
                      <input
                        type="number"
                        min={1}
                        max={90}
                        value={editingDraft.inactivityDays ?? 5}
                        onChange={e => updateDraft(editingWorkflow.key, 'inactivityDays', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 focus:border-emerald-500 text-xs text-white outline-none"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="block text-[11px] font-bold text-slate-300">Gap Between Mails (Days)</label>
                      <input
                        type="number"
                        min={1}
                        max={60}
                        value={editingDraft.cooldownDays ?? 3}
                        onChange={e => updateDraft(editingWorkflow.key, 'cooldownDays', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 focus:border-emerald-500 text-xs text-white outline-none"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="block text-[11px] font-bold text-slate-300">Target Users</label>
                    <select
                      value={editingDraft.targetAudience || 'connected_only'}
                      onChange={e => updateDraft(editingWorkflow.key, 'targetAudience', e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 focus:border-emerald-500 text-xs text-white outline-none"
                    >
                      <option value="connected_only">WhatsApp Connected Users (Who are not using recently)</option>
                      <option value="all_inactive">All Inactive Signed-Up Users</option>
                    </select>
                  </div>
                </div>
              )}

              {/* Delay Setting (Only for Signup / WhatsApp Connect triggers) */}
              {(editingWorkflow.triggerEvent === 'signup' || editingWorkflow.triggerEvent === 'whatsapp_connect') && (
                <div className="flex items-center justify-between gap-3 bg-slate-950/70 border border-slate-800 rounded-2xl px-4 py-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-200">
                      Send Delay (Minutes)
                    </label>
                    <span className="text-[11px] text-slate-500">
                      Trigger ke kitne minute baad mail bhejna hai (0 = turant)
                    </span>
                  </div>
                  <input
                    type="number"
                    min={0}
                    max={10080}
                    value={editingDraft.delayMinutes}
                    onChange={e => updateDraft(editingWorkflow.key, 'delayMinutes', e.target.value)}
                    className="w-24 px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 focus:border-emerald-500 text-xs font-bold text-white text-center outline-none"
                  />
                </div>
              )}

              {/* Separate Subject Field */}
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-200">
                  Email Subject
                </label>
                <input
                  type="text"
                  value={editingDraft.subject}
                  onChange={e => updateDraft(editingWorkflow.key, 'subject', e.target.value)}
                  placeholder="Enter email subject..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 focus:border-emerald-500 text-xs sm:text-sm text-white placeholder-slate-500 outline-none transition-all"
                />
              </div>

              {/* Separate Body Field */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <label className="text-xs font-bold text-slate-200">
                    Email Body
                  </label>
                  <div className="flex items-center gap-1.5 text-[11px]">
                    <span className="text-slate-500">Insert variable:</span>
                    <button
                      type="button"
                      onClick={() => updateDraft(editingWorkflow.key, 'body', `${editingDraft.body || ''}{{name}}`)}
                      className="px-2 py-0.5 rounded-md bg-slate-800 hover:bg-slate-700 text-emerald-300 font-mono border border-slate-700"
                    >
                      {'{{name}}'}
                    </button>
                    <button
                      type="button"
                      onClick={() => updateDraft(editingWorkflow.key, 'body', `${editingDraft.body || ''}{{email}}`)}
                      className="px-2 py-0.5 rounded-md bg-slate-800 hover:bg-slate-700 text-emerald-300 font-mono border border-slate-700"
                    >
                      {'{{email}}'}
                    </button>
                  </div>
                </div>
                <textarea
                  rows={9}
                  value={editingDraft.body}
                  onChange={e => updateDraft(editingWorkflow.key, 'body', e.target.value)}
                  placeholder="Write your email message here..."
                  className="w-full px-3.5 py-3 rounded-xl bg-slate-950 border border-slate-700 focus:border-emerald-500 text-xs sm:text-sm text-slate-100 placeholder-slate-500 outline-none transition-all resize-y leading-relaxed"
                />
              </div>

              {/* Quick Send Test Email (For Automated Workflows) */}
              {!editingWorkflow.isManual && (
                <div className="flex items-center gap-2 bg-slate-950/70 border border-slate-800 rounded-2xl p-2.5">
                  <input
                    type="email"
                    value={testEmailMap[editingWorkflow.key] ?? adminEmail}
                    onChange={e => setTestEmailMap(prev => ({ ...prev, [editingWorkflow.key]: e.target.value }))}
                    placeholder="Test recipient email..."
                    className="flex-1 min-w-0 px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 focus:border-emerald-500 text-xs text-white outline-none"
                  />
                  <button
                    type="button"
                    disabled={testingKey === editingWorkflow.key}
                    onClick={() => handleSendTest(editingWorkflow)}
                    className="shrink-0 px-3.5 py-1.5 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 disabled:opacity-50 transition-all"
                  >
                    {testingKey === editingWorkflow.key ? 'Sending…' : 'Send Test Mail'}
                  </button>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="p-4 sm:px-6 bg-slate-950 border-t border-slate-800 flex items-center justify-between gap-3 flex-wrap">
              {editingWorkflow.isManual ? (
                <>
                  <button
                    type="button"
                    disabled={savingKey === editingWorkflow.key}
                    onClick={() => handleSaveWorkflow(editingWorkflow)}
                    className="px-3.5 py-2 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 disabled:opacity-50 transition-all"
                  >
                    {savingKey === editingWorkflow.key ? 'Saving…' : 'Save Template'}
                  </button>

                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => setEditingKey(null)}
                      className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors"
                    >
                      Close
                    </button>
                    <button
                      type="button"
                      disabled={sendingManualKey === editingWorkflow.key}
                      onClick={() => handleSendManual(editingWorkflow)}
                      className="px-5 py-2 rounded-xl text-xs font-black bg-emerald-600 hover:bg-emerald-500 text-white shadow-md shadow-emerald-500/20 disabled:opacity-50 transition-all"
                    >
                      {sendingManualKey === editingWorkflow.key ? 'Sending…' : '✉️ Send Email'}
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <span className="text-[11px] text-slate-500">
                    Last saved: {formatDateTimeIST(editingWorkflow.updatedAt)}
                  </span>

                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => setEditingKey(null)}
                      className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors"
                    >
                      Close
                    </button>
                    <button
                      type="button"
                      disabled={savingKey === editingWorkflow.key}
                      onClick={() => handleSaveWorkflow(editingWorkflow)}
                      className="px-5 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white shadow-md shadow-emerald-500/20 disabled:opacity-50 transition-all"
                    >
                      {savingKey === editingWorkflow.key ? 'Saving…' : 'Save Template'}
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* ── Recent Automated & Manual Email Logs ────────────────────────────── */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-3xl overflow-hidden shadow-xl">
        <div className="p-4 sm:p-5 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-black text-white">Recent Sent &amp; Queued Emails ({filteredLogs.length})</h3>
            <p className="text-[11px] text-slate-400">Latest 50 automated and manual emails sent from Admin Panel.</p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {['all', 'pending', 'sent', 'failed'].map(statusKey => (
              <button
                key={statusKey}
                type="button"
                onClick={() => {
                  setLogFilter(statusKey);
                  setLogPage(1);
                }}
                className={`px-3 py-1 rounded-lg text-xs font-bold capitalize border transition-all ${
                  logFilter === statusKey
                    ? 'bg-emerald-500 text-white border-emerald-500'
                    : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-white'
                }`}
              >
                {statusKey}
              </button>
            ))}
            <button
              type="button"
              onClick={loadData}
              className="px-3 py-1 rounded-lg text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
            >
              ↻ Refresh
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-950/70 text-slate-400 border-b border-slate-800">
                <th className="py-3 px-4 font-bold">Recipient</th>
                <th className="py-3 px-4 font-bold">Template / Workflow</th>
                <th className="py-3 px-4 font-bold">Status</th>
                <th className="py-3 px-4 font-bold">Scheduled / Sent</th>
                <th className="py-3 px-4 font-bold">Note / Error</th>
                <th className="py-3 px-4 font-bold text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {paginatedLogs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    No email logs yet.
                  </td>
                </tr>
              ) : (
                paginatedLogs.map(log => (
                  <tr key={log._id} className="hover:bg-slate-800/30 transition-colors">
                    <td className="py-3 px-4">
                      <div className="font-bold text-white">{log.recipientName || 'User'}</div>
                      <div className="text-[11px] text-slate-400">{log.recipientEmail}</div>
                    </td>
                    <td className="py-3 px-4 text-slate-300 font-medium">
                      {log.workflowName || log.workflowKey}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          log.status === 'sent'
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                            : log.status === 'pending' || log.status === 'sending'
                            ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                            : log.status === 'failed'
                            ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                            : 'bg-slate-800 text-slate-400 border border-slate-700'
                        }`}
                      >
                        {log.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-slate-300 whitespace-nowrap">
                      {log.sentAt ? formatDateTimeIST(log.sentAt) : formatDateTimeIST(log.scheduledFor)}
                    </td>
                    <td className="py-3 px-4 text-slate-400 max-w-[240px] truncate" title={log.error || log.subject}>
                      {log.error ? <span className="text-rose-300">{log.error}</span> : log.subject}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                      {log.status === 'pending' && (
                        <button
                          type="button"
                          onClick={() => handleCancelJob(log._id)}
                          className="px-2.5 py-1 rounded-lg bg-amber-950/50 hover:bg-amber-900/60 text-amber-300 border border-amber-800/60 text-[11px] font-bold"
                        >
                          Cancel
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDeleteJob(log._id)}
                        className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-rose-950/60 text-slate-400 hover:text-rose-300 border border-slate-700 text-[11px] font-bold"
                      >
                        Delete
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <PaginationControl
          currentPage={safeLogPage}
          totalItems={filteredLogs.length}
          pageSize={logPageSize}
          onPageChange={setLogPage}
          onPageSizeChange={setLogPageSize}
          pageSizeOptions={[5, 10, 15, 25, 50]}
        />
      </div>
    </div>
  );
}
