import React, { useState, useEffect, useCallback } from 'react';
import toast from 'react-hot-toast';
import {
  adminGetEmailAutomation,
  adminUpdateEmailWorkflow,
  adminVerifyEmailSmtp,
  adminSendTestEmail,
  adminCancelEmailJob,
  adminDeleteEmailJob
} from '../api';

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

export default function AdminEmailTab({ token, adminEmail = 'aniketchouhan314@gmail.com' }) {
  const [loading, setLoading] = useState(true);
  const [smtp, setSmtp] = useState(null);
  const [workflows, setWorkflows] = useState([]);
  const [drafts, setDrafts] = useState({});
  const [logs, setLogs] = useState([]);
  const [stats, setStats] = useState({ pending: 0, sent: 0, failed: 0 });
  const [savingKey, setSavingKey] = useState(null);
  const [verifyingSmtp, setVerifyingSmtp] = useState(false);
  const [testingKey, setTestingKey] = useState(null);
  const [testEmailMap, setTestEmailMap] = useState({});
  const [logFilter, setLogFilter] = useState('all');
  const [showSmtpGuide, setShowSmtpGuide] = useState(false);
  const [editingKey, setEditingKey] = useState(null);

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

      setDrafts(prev => {
        const next = { ...prev };
        for (const wf of list) {
          next[wf.key] = {
            enabled: Boolean(wf.enabled),
            delayMinutes: wf.delayMinutes ?? 1,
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
    if (!editingKey) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setEditingKey(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editingKey]);

  const updateDraft = (key, field, value) => {
    setDrafts(prev => ({
      ...prev,
      [key]: {
        ...(prev[key] || {}),
        [field]: value
      }
    }));
  };

  const handleToggleWorkflow = async (wf) => {
    const draft = drafts[wf.key] || wf;
    const nextEnabled = !Boolean(draft.enabled);
    setSavingKey(wf.key);
    try {
      const res = await adminUpdateEmailWorkflow(token, wf.key, {
        enabled: nextEnabled,
        delayMinutes: Number(draft.delayMinutes ?? 1),
        subject: draft.subject,
        body: draft.body
      });
      toast.success(nextEnabled ? `${wf.name} activated (New users only)` : `${wf.name} paused`);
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
      await adminUpdateEmailWorkflow(token, wf.key, {
        enabled: Boolean(draft.enabled),
        delayMinutes: Number(draft.delayMinutes ?? 1),
        subject: draft.subject,
        body: draft.body
      });
      toast.success(`Saved "${wf.name}"`);
      await loadData();
      setEditingKey(null);
    } catch (err) {
      toast.error(err?.response?.data?.error || 'Failed to save workflow.');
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

  const filteredLogs = logs.filter(l => logFilter === 'all' || l.status === logFilter);
  const editingWorkflow = editingKey ? workflows.find(w => w.key === editingKey) : null;
  const editingDraft = editingWorkflow
    ? drafts[editingWorkflow.key] || {
        enabled: editingWorkflow.enabled,
        delayMinutes: editingWorkflow.delayMinutes,
        subject: editingWorkflow.subject,
        body: editingWorkflow.body
      }
    : null;

  return (
    <div className="space-y-6">
      {/* ── Top Bar: Sender SMTP Status + Queue Counts ──────────────────────── */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-5 shadow-xl space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2 className="text-base sm:text-lg font-black text-white flex items-center gap-2">
                <span>✉️</span>
                <span>Auto Email Workflows</span>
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
              Strictly triggers for <strong className="text-slate-200">new users going forward</strong> — click any workflow card below to edit its email template, delay, or send a test mail.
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
            <p className="text-slate-400">
              Resend domain verify karne ke baad VPS ke `.env` me ye settings use hoti hain (replies Zoho inbox me aate hain):
            </p>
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

      {/* ── Compact Workflow Summary Cards (Click to Open Editor Modal) ─────── */}
      {loading && workflows.length === 0 ? (
        <div className="p-10 text-center text-sm text-slate-400 bg-slate-900/90 border border-slate-800 rounded-3xl">
          Loading email workflows…
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {workflows.map((wf) => {
            const draft = drafts[wf.key] || wf;
            const isSaving = savingKey === wf.key;
            const isActive = Boolean(draft.enabled);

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
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-base">
                        {wf.triggerEvent === 'signup' ? '👋' : '📱'}
                      </span>
                      <h3 className="text-sm sm:text-base font-black text-white group-hover:text-emerald-300 transition-colors">
                        {wf.name}
                      </h3>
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
                    <p className="text-xs text-slate-400 leading-relaxed">
                      {wf.description}
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleToggleWorkflow(wf);
                    }}
                    className={`shrink-0 px-3 py-1.5 rounded-xl text-xs font-bold border transition-all ${
                      isActive
                        ? 'bg-emerald-600 hover:bg-emerald-500 text-white border-emerald-500'
                        : 'bg-slate-800 hover:bg-slate-700 text-slate-300 border-slate-700'
                    }`}
                    title={isActive ? 'Click to pause workflow' : 'Click to activate workflow'}
                  >
                    {isActive ? '● Active' : '○ Paused'}
                  </button>
                </div>

                <div className="pt-3 border-t border-slate-800/90 flex items-center justify-between gap-3 flex-wrap text-[11px]">
                  <div className="flex items-center gap-2 flex-wrap text-slate-400">
                    <span className="px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-800 font-semibold text-slate-200">
                      ⏱ {draft.delayMinutes ?? 1} min delay
                    </span>
                    <span>
                      Since {formatDateTimeIST(wf.activeSince)}
                    </span>
                  </div>

                  <span className="text-emerald-400 font-bold group-hover:translate-x-0.5 transition-transform">
                    Edit Mail &amp; Test →
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ── Expanded Workflow Editor Modal ──────────────────────────────────── */}
      {editingWorkflow && editingDraft && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/80 backdrop-blur-md animate-fade-in"
          onClick={() => setEditingKey(null)}
        >
          <div
            className="max-w-2xl w-full bg-slate-900 border border-slate-800 rounded-3xl shadow-2xl overflow-hidden max-h-[92vh] flex flex-col"
            onClick={e => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="p-4 sm:p-5 bg-slate-950/90 border-b border-slate-800 flex items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-lg">
                    {editingWorkflow.triggerEvent === 'signup' ? '👋' : '📱'}
                  </span>
                  <h3 className="text-base sm:text-lg font-black text-white">
                    {editingWorkflow.name}
                  </h3>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                      editingDraft.enabled
                        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                        : 'bg-slate-800 text-slate-400 border-slate-700'
                    }`}
                  >
                    {editingDraft.enabled ? 'ACTIVE' : 'PAUSED'}
                  </span>
                </div>
                <p className="text-xs text-slate-400">
                  {editingWorkflow.description}
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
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
              {/* Delay Setting */}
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
                  rows={10}
                  value={editingDraft.body}
                  onChange={e => updateDraft(editingWorkflow.key, 'body', e.target.value)}
                  placeholder="Write your email message here..."
                  className="w-full px-3.5 py-3 rounded-xl bg-slate-950 border border-slate-700 focus:border-emerald-500 text-xs sm:text-sm text-slate-100 placeholder-slate-500 outline-none transition-all resize-y leading-relaxed"
                />
              </div>

              {/* Quick Send Test Email */}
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
            </div>

            {/* Modal Footer */}
            <div className="p-4 sm:px-6 bg-slate-950 border-t border-slate-800 flex items-center justify-between gap-3 flex-wrap">
              <span className="text-[11px] text-slate-500">
                Active since: {formatDateTimeIST(editingWorkflow.activeSince)} • Last saved: {formatDateTimeIST(editingWorkflow.updatedAt)}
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
            </div>
          </div>
        </div>
      )}

      {/* ── Recent Automated Email Logs ─────────────────────────────────────── */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-3xl overflow-hidden shadow-xl">
        <div className="p-4 sm:p-5 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-black text-white">Recent Automated Emails ({filteredLogs.length})</h3>
            <p className="text-[11px] text-slate-400">Latest 50 scheduled, sent, or failed workflow emails.</p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {['all', 'pending', 'sent', 'failed'].map(statusKey => (
              <button
                key={statusKey}
                type="button"
                onClick={() => setLogFilter(statusKey)}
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
                <th className="py-3 px-4 font-bold">Workflow</th>
                <th className="py-3 px-4 font-bold">Status</th>
                <th className="py-3 px-4 font-bold">Scheduled / Sent</th>
                <th className="py-3 px-4 font-bold">Note / Error</th>
                <th className="py-3 px-4 font-bold text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    No automated email logs yet. Only brand-new users after workflow activation will appear here.
                  </td>
                </tr>
              ) : (
                filteredLogs.map(log => (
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
      </div>
    </div>
  );
}
