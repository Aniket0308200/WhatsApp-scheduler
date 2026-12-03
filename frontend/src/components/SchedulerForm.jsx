import React, { useState, useEffect, useRef, useCallback } from 'react';
import toast from 'react-hot-toast';
import { format, addMinutes, addSeconds } from 'date-fns';
import { BASE_URL, scheduleMessage, rescheduleMessage, fetchContactName, resolveContactLive, importContacts, fetchAllContacts, fetchGoogleAuthUrl, fetchLinkedGoogleAccounts, syncGroups, deleteGoogleAccount } from '../api';
import DateTimePicker from './DateTimePicker';
import GifStickerPickerModal, { WhatsAppStickerIcon, WhatsAppGifIcon, convertImageFileToWebpSticker } from './GifStickerPickerModal';
import MediaGalleryModal from './MediaGalleryModal';
import PollModal from './PollModal';
import MediaEditorModal from './MediaEditorModal';
import EmojiPicker, { Theme, EmojiStyle } from 'emoji-picker-react';
import { useTheme } from '../ThemeContext';
import { getUserTimeZone, zonedTimeToUtc } from '../utils/timezoneHelper';

// ─── Complete country-code list ───────────────────────────────────────────────
// ─── Complete country-code list ───────────────────────────────────────────────
const INDIA_ITEM = { code: '91', name: 'India' };
const OTHER_COUNTRIES = [
  { code: '93', name: 'Afghanistan' }, { code: '355', name: 'Albania' },
  { code: '213', name: 'Algeria' }, { code: '376', name: 'Andorra' },
  { code: '244', name: 'Angola' }, { code: '54', name: 'Argentina' },
  { code: '374', name: 'Armenia' }, { code: '61', name: 'Australia' },
  { code: '43', name: 'Austria' }, { code: '994', name: 'Azerbaijan' },
  { code: '973', name: 'Bahrain' }, { code: '880', name: 'Bangladesh' },
  { code: '32', name: 'Belgium' }, { code: '229', name: 'Benin' },
  { code: '975', name: 'Bhutan' }, { code: '591', name: 'Bolivia' },
  { code: '387', name: 'Bosnia' }, { code: '267', name: 'Botswana' },
  { code: '55', name: 'Brazil' }, { code: '673', name: 'Brunei' },
  { code: '359', name: 'Bulgaria' }, { code: '226', name: 'Burkina Faso' },
  { code: '855', name: 'Cambodia' }, { code: '237', name: 'Cameroon' },
  { code: '1', name: 'Canada / USA' }, { code: '236', name: 'Central African Rep.' },
  { code: '56', name: 'Chile' }, { code: '86', name: 'China' },
  { code: '57', name: 'Colombia' }, { code: '243', name: 'Congo (DRC)' },
  { code: '506', name: 'Costa Rica' }, { code: '385', name: 'Croatia' },
  { code: '53', name: 'Cuba' }, { code: '357', name: 'Cyprus' },
  { code: '420', name: 'Czech Republic' }, { code: '45', name: 'Denmark' },
  { code: '593', name: 'Ecuador' }, { code: '20', name: 'Egypt' },
  { code: '503', name: 'El Salvador' }, { code: '372', name: 'Estonia' },
  { code: '251', name: 'Ethiopia' }, { code: '358', name: 'Finland' },
  { code: '33', name: 'France' }, { code: '241', name: 'Gabon' },
  { code: '995', name: 'Georgia' }, { code: '49', name: 'Germany' },
  { code: '233', name: 'Ghana' }, { code: '30', name: 'Greece' },
  { code: '502', name: 'Guatemala' }, { code: '224', name: 'Guinea' },
  { code: '509', name: 'Haiti' }, { code: '504', name: 'Honduras' },
  { code: '852', name: 'Hong Kong' }, { code: '36', name: 'Hungary' },
  { code: '354', name: 'Iceland' },
  { code: '62', name: 'Indonesia' }, { code: '98', name: 'Iran' },
  { code: '964', name: 'Iraq' }, { code: '353', name: 'Ireland' },
  { code: '972', name: 'Israel' }, { code: '39', name: 'Italy' },
  { code: '225', name: 'Ivory Coast' }, { code: '1876', name: 'Jamaica' },
  { code: '81', name: 'Japan' }, { code: '962', name: 'Jordan' },
  { code: '7', name: 'Kazakhstan' }, { code: '254', name: 'Kenya' },
  { code: '82', name: 'South Korea' }, { code: '965', name: 'Kuwait' },
  { code: '996', name: 'Kyrgyzstan' }, { code: '856', name: 'Laos' },
  { code: '371', name: 'Latvia' }, { code: '961', name: 'Lebanon' },
  { code: '231', name: 'Liberia' }, { code: '218', name: 'Libya' },
  { code: '370', name: 'Lithuania' }, { code: '352', name: 'Luxembourg' },
  { code: '853', name: 'Macau' }, { code: '261', name: 'Madagascar' },
  { code: '265', name: 'Malawi' }, { code: '60', name: 'Malaysia' },
  { code: '960', name: 'Maldives' }, { code: '223', name: 'Mali' },
  { code: '356', name: 'Malta' }, { code: '222', name: 'Mauritania' },
  { code: '230', name: 'Mauritius' }, { code: '52', name: 'Mexico' },
  { code: '373', name: 'Moldova' }, { code: '976', name: 'Mongolia' },
  { code: '212', name: 'Morocco' }, { code: '258', name: 'Mozambique' },
  { code: '95', name: 'Myanmar' }, { code: '264', name: 'Namibia' },
  { code: '977', name: 'Nepal' }, { code: '31', name: 'Netherlands' },
  { code: '64', name: 'New Zealand' }, { code: '505', name: 'Nicaragua' },
  { code: '227', name: 'Niger' }, { code: '234', name: 'Nigeria' },
  { code: '47', name: 'Norway' }, { code: '968', name: 'Oman' },
  { code: '92', name: 'Pakistan' }, { code: '507', name: 'Panama' },
  { code: '675', name: 'Papua New Guinea' }, { code: '595', name: 'Paraguay' },
  { code: '51', name: 'Peru' }, { code: '63', name: 'Philippines' },
  { code: '48', name: 'Poland' }, { code: '351', name: 'Portugal' },
  { code: '974', name: 'Qatar' }, { code: '40', name: 'Romania' },
  { code: '7', name: 'Russia' }, { code: '250', name: 'Rwanda' },
  { code: '966', name: 'Saudi Arabia' }, { code: '221', name: 'Senegal' },
  { code: '381', name: 'Serbia' }, { code: '232', name: 'Sierra Leone' },
  { code: '65', name: 'Singapore' }, { code: '421', name: 'Slovakia' },
  { code: '386', name: 'Slovenia' }, { code: '252', name: 'Somalia' },
  { code: '27', name: 'South Africa' }, { code: '211', name: 'South Sudan' },
  { code: '34', name: 'Spain' }, { code: '94', name: 'Sri Lanka' },
  { code: '249', name: 'Sudan' }, { code: '46', name: 'Sweden' },
  { code: '41', name: 'Switzerland' }, { code: '963', name: 'Syria' },
  { code: '886', name: 'Taiwan' }, { code: '992', name: 'Tajikistan' },
  { code: '255', name: 'Tanzania' }, { code: '66', name: 'Thailand' },
  { code: '228', name: 'Togo' }, { code: '216', name: 'Tunisia' },
  { code: '90', name: 'Turkey' }, { code: '993', name: 'Turkmenistan' },
  { code: '256', name: 'Uganda' }, { code: '380', name: 'Ukraine' },
  { code: '971', name: 'UAE' }, { code: '44', name: 'United Kingdom' },
  { code: '598', name: 'Uruguay' }, { code: '998', name: 'Uzbekistan' },
  { code: '58', name: 'Venezuela' }, { code: '84', name: 'Vietnam' },
  { code: '967', name: 'Yemen' }, { code: '260', name: 'Zambia' },
  { code: '263', name: 'Zimbabwe' },
].sort((a, b) => a.name.localeCompare(b.name));

const ALL_COUNTRIES = [INDIA_ITEM, ...OTHER_COUNTRIES];

// ─── Searchable Country Picker ────────────────────────────────────────────────
function CountryPicker({ value, onChange, disabled }) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const ref = useRef(null);

  const cleanSearch = search.trim().toLowerCase();
  const searchDigits = search.replace(/\D/g, '');

  const filtered = cleanSearch
    ? ALL_COUNTRIES.filter(c => {
      const matchesName = c.name.toLowerCase().includes(cleanSearch);
      const matchesCode = searchDigits ? c.code.includes(searchDigits) : false;
      return matchesName || matchesCode;
    })
    : ALL_COUNTRIES;

  const selected = ALL_COUNTRIES.find(c => c.code === value) || null;

  // Close on outside click
  useEffect(() => {
    const handler = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const pick = (code) => {
    onChange(code);
    setOpen(false);
    setSearch('');
  };

  return (
    <div className={`relative flex-shrink-0 ${disabled ? 'opacity-40 pointer-events-none' : ''}`} ref={ref}>
      {/* Trigger button */}
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen(o => !o)}
        className="flex items-center gap-1.5 border border-slate-200 dark:border-wa-dbdr rounded-xl px-3 py-2.5 text-sm bg-slate-50 dark:bg-wa-dsurf hover:bg-slate-100/80 dark:hover:bg-wa-dbdr/50 focus:outline-none focus:ring-2 focus:ring-wa-teal/40 min-w-[110px] justify-between transition-colors text-gray-700 dark:text-wa-dtext"
      >
        <span className="font-medium">
          {selected ? `+${selected.code}` : 'Code'}
        </span>
        <span className="text-gray-400 dark:text-wa-dmuted text-xs">{selected?.name?.split(' ')[0] ?? ''}</span>
        <svg className={`w-3.5 h-3.5 text-gray-400 dark:text-wa-dmuted transition-transform ${open ? 'rotate-180' : ''}`}
          fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {/* Dropdown */}
      {open && (
        <div className="absolute z-50 top-full mt-1 left-0 w-72 bg-white dark:bg-wa-dpanel border border-gray-200 dark:border-wa-dbdr rounded-xl shadow-xl overflow-hidden transition-colors">
          {/* Search box */}
          <div className="p-2 border-b border-gray-100 dark:border-wa-dbdr">
            <input
              id="country-search-input"
              name="countrySearch"
              aria-label="Search country or code"
              autoFocus
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search country or code…"
              className="w-full border border-gray-200 dark:border-wa-dbdr bg-white dark:bg-wa-dsurf text-gray-900 dark:text-wa-dtext rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-wa-teal/40"
            />
          </div>
          {/* Options */}
          <ul className="max-h-56 overflow-y-auto divide-y divide-gray-50 dark:divide-wa-dbdr/50 custom-scroll">
            {filtered.length === 0 ? (
              <li className="px-4 py-3 text-xs text-gray-400 dark:text-wa-dmuted text-center">No results</li>
            ) : filtered.map(c => (
              <li key={`${c.code}-${c.name}`}>
                <button
                  type="button"
                  onClick={() => pick(c.code)}
                  className={`w-full text-left px-4 py-2 text-sm hover:bg-teal-50 dark:hover:bg-wa-dsurf flex items-center justify-between transition-colors
                    ${c.code === value ? 'bg-teal-50 dark:bg-wa-dsurf/80 font-semibold text-wa-teal dark:text-wa-green' : 'text-gray-700 dark:text-wa-dtext'}`}
                >
                  <span>{c.name}</span>
                  <span className="text-xs text-gray-400 dark:text-wa-dmuted font-mono">+{c.code}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

// ─── SchedulerForm ────────────────────────────────────────────────────────────
function ContactsImportModal({ onClose, onImported }) {
  const [file, setFile] = useState(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const inputRef = useRef(null);

  const chooseFile = (nextFile) => {
    if (!nextFile) return;
    if (!/\.(vcf|csv)$/i.test(nextFile.name)) {
      toast.error('Please choose a .vcf or .csv contacts file.');
      return;
    }
    setFile(nextFile);
  };

  const upload = async () => {
    if (!file) return toast.error('Choose a contacts file first.');
    setUploading(true);
    try {
      const result = await importContacts(file);
      toast.success('Successfully imported ' + result.imported + ' contacts!');
      onImported?.();
      onClose();
    } catch (err) {
      toast.error(err.response?.data?.error || err.message);
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/50" role="dialog" aria-modal="true">
      <div className="w-full max-w-lg bg-white dark:bg-wa-dpanel rounded-2xl shadow-2xl border border-gray-200 dark:border-wa-dbdr overflow-hidden">
        <div className="px-5 py-4 border-b border-gray-100 dark:border-wa-dbdr flex items-center justify-between">
          <div><h3 className="font-semibold text-gray-800 dark:text-wa-dtext">Import Contacts</h3><p className="text-xs text-gray-400 mt-0.5">Supported formats: VCF / vCard and CSV</p></div>
          <button type="button" onClick={onClose} className="btn-close text-lg" aria-label="Close">✕</button>
        </div>
        <div className="p-5 space-y-4">
          <button type="button" onClick={() => inputRef.current?.click()}
            onDragOver={(e) => { e.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)}
            onDrop={(e) => { e.preventDefault(); setDragging(false); chooseFile(e.dataTransfer.files?.[0]); }}
            className={`w-full border-2 border-dashed rounded-xl p-7 text-center transition-colors ${dragging ? 'border-wa-teal bg-teal-50 dark:bg-wa-dsurf' : 'border-gray-300 dark:border-wa-dbdr hover:border-wa-teal'}`}>
            <span className="block text-sm font-medium text-gray-700 dark:text-wa-dtext">Drop your .vcf or .csv file here</span>
            <span className="block text-xs text-gray-400 mt-1">or click to select a file</span>
            {file && <span className="block mt-3 text-xs text-wa-teal dark:text-wa-green font-semibold">Selected: {file.name}</span>}
          </button>
          <input id="contacts-file-input" name="contactsFile" aria-label="Upload .vcf or .csv contacts file" ref={inputRef} type="file" accept=".vcf,.csv,text/vcard,text/csv" className="hidden" onChange={e => chooseFile(e.target.files?.[0])} />
          <div className="rounded-xl bg-gray-50 dark:bg-wa-dsurf p-3 text-xs text-gray-600 dark:text-wa-dmuted space-y-2">
            <p className="font-semibold text-gray-700 dark:text-wa-dtext">How to export contacts</p>
            <p><strong>Android:</strong> Contacts app → Fix &amp; manage / Settings → Export → save as .vcf.</p>
            <p><strong>iPhone:</strong> iCloud.com → Contacts → Select all → Export vCard. You can also export a CSV from Google Contacts.</p>
            <p>Use full international numbers where possible. A plain 10-digit number uses the default country code (+91).</p>
          </div>
          <button type="button" onClick={upload} disabled={!file || uploading}
            className="w-full rounded-xl bg-wa-teal hover:bg-wa-dark text-white py-2.5 text-sm font-semibold disabled:opacity-50 disabled:cursor-not-allowed">
            {uploading ? 'Importing contacts…' : 'Bulk Upload'}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function SchedulerForm({ isConnected, isReconnecting = false, onScheduled, isSyncing, quota, onViewQuota, editTarget = null, onCancelEdit = null }) {
  const { dark } = useTheme();
  const getFullPhone = (cc, ph) => {
    if (ph && ph.endsWith('@g.us')) {
      return ph;
    }
    const cleanedInput = ph.replace(/\D/g, '');
    if (!cleanedInput) return '';

    // If selected country is India (91)
    if (cc === '91') {
      if (cleanedInput.length === 10) {
        return '91' + cleanedInput;
      }
      if (cleanedInput.length === 12 && cleanedInput.startsWith('91')) {
        return cleanedInput;
      }
      if (cleanedInput.length === 11 && cleanedInput.startsWith('0')) {
        return '91' + cleanedInput.slice(1);
      }
    }

    if (cleanedInput.startsWith(cc) && cleanedInput.length > cc.length + 5) {
      return cleanedInput;
    }
    for (const c of ALL_COUNTRIES) {
      if (cc === '91' && cleanedInput.length === 10) {
        continue;
      }
      if (cleanedInput.startsWith(c.code) && cleanedInput.length > c.code.length + 5) {
        return cleanedInput;
      }
    }
    return cc + cleanedInput;
  };

  const getMinTime = () => {
    const d = new Date();
    return format(d, "yyyy-MM-dd'T'HH:mm:ss");
  };

  const getDefaultTime = () => {
    const d = addSeconds(new Date(), 10);
    return format(d, "yyyy-MM-dd'T'HH:mm:ss");
  };

  const [countryCode, setCountryCode] = useState('91');
  const [phone, setPhone] = useState('');
  const [contactName, setContactName] = useState(null);   // fetched name for current input
  const [contactExists, setContactExists] = useState(false);
  const [fetchingName, setFetchingName] = useState(false);
  // ── Multi-recipient chips ─────────────────────────────────────────────────
  // Each chip: { phone, name, isGroup }
  const [recipients, setRecipients] = useState([]); // confirmed recipient chips

  // Recent used recipients storage
  const [recentRecipients, setRecentRecipients] = useState(() => {
    try {
      const saved = localStorage.getItem('wa_recent_recipients');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const handleUseRecentRecipients = () => {
    if (!recentRecipients || recentRecipients.length === 0) return;
    setRecipients([...recentRecipients]);
    setPhone('');
    setContactName(null);
    setContactExists(false);
    toast.success(`Loaded ${recentRecipients.length} recent recipient(s)!`);
  };

  // Dynamic Limits based on Plan:
  // Free: 5 contacts, 2 groups
  // Starter: 20 contacts, 10 groups
  // Pro: Unlimited (1000 contacts, 100 groups)
  const userPlanKey = (quota?.plan || 'free').toLowerCase();
  const MAX_PERSONAL = userPlanKey === 'pro' ? 1000 : userPlanKey === 'starter' ? 20 : 5;
  const MAX_GROUPS = userPlanKey === 'pro' ? 100 : userPlanKey === 'starter' ? 10 : 2;
  const personalCount = recipients.filter(r => !r.isGroup).length;
  const groupCount = recipients.filter(r => r.isGroup).length;
  // ─────────────────────────────────────────────────────────────────────────
  const [message, setMessage] = useState('');
  const [scheduledAt, setScheduledAt] = useState(getDefaultTime);
  const [selectedTimeZone, setSelectedTimeZone] = useState(getUserTimeZone);
  const [timeConfirmed, setTimeConfirmed] = useState(true);  // Initialized to true for default 30s-ahead time
  const [timeManuallyChanged, setTimeManuallyChanged] = useState(false);
  const [loading, setLoading] = useState(false);
  const [isMobile, setIsMobile] = useState(() => typeof window !== 'undefined' && window.innerWidth < 640);

  useEffect(() => {
    const handleResize = () => {
      setIsMobile(window.innerWidth < 640);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // ── Helper: add a resolved contact as a chip ───────────────────────────────
  const addRecipientChip = useCallback((chipPhone, chipName, chipIsGroup) => {
    if (chipIsGroup) {
      if (groupCount >= MAX_GROUPS) {
        toast.error(`Maximum ${MAX_GROUPS} groups allowed per message.`);
        return false;
      }
    } else {
      if (personalCount >= MAX_PERSONAL) {
        toast.error(`Maximum ${MAX_PERSONAL} personal contacts allowed per message.`);
        return false;
      }
    }
    // Prevent duplicates
    if (recipients.some(r => r.phone === chipPhone)) {
      toast(`${chipName || chipPhone} already added.`, { icon: 'ℹ️' });
      return false;
    }
    setRecipients(prev => [...prev, { phone: chipPhone, name: chipName || null, isGroup: chipIsGroup }]);
    return true;
  }, [recipients, personalCount, groupCount, MAX_GROUPS, MAX_PERSONAL]);

  const removeRecipientChip = (phone) => {
    setRecipients(prev => prev.filter(r => r.phone !== phone));
  };

  // Try to add the current phone input as a chip (called on Enter / comma)
  const tryAddCurrentInputAsChip = useCallback(async () => {
    if (!phone.trim()) return;
    const fullPhone = getFullPhone(countryCode, phone);
    if (!fullPhone || fullPhone.length < 7) {
      toast.error('Enter a valid phone number.');
      return;
    }
    const isGroup = phone.trim().endsWith('@g.us');
    const chipAdded = addRecipientChip(fullPhone, contactName, isGroup);
    if (chipAdded) {
      setPhone('');
      setContactName(null);
      setContactExists(false);
    }
  }, [phone, countryCode, contactName, addRecipientChip]);
  // ─────────────────────────────────────────────────────────────────────────

  // Auto-suggest states
  const [showSettingsDropdown, setShowSettingsDropdown] = useState(false);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const formRef = useRef(null);
  const dropdownRef = useRef(null);

  // Directory and Contacts list states
  const [showDirectory, setShowDirectory] = useState(false);
  const [contactsList, setContactsList] = useState(() => {
    try {
      const cached = localStorage.getItem('wa_cached_contacts');
      return cached ? JSON.parse(cached) : { all: [], personal: [], groups: [] };
    } catch {
      return { all: [], personal: [], groups: [] };
    }
  });
  const [loadingContacts, setLoadingContacts] = useState(false);
  const [manualSyncing, setManualSyncing] = useState(false);
  const [directorySearch, setDirectorySearch] = useState('');
  const [directoryTab, setDirectoryTab] = useState('all');
  const [linkedEmails, setLinkedEmails] = useState([]);
  const [maxGoogleAccounts, setMaxGoogleAccounts] = useState(1);

  // Dynamic plan-based Google account sync limit calculation
  const planCode = (quota?.plan || '').toLowerCase();
  const isFreePlan = !planCode || planCode === 'free' || (quota?.planName || '').toLowerCase().includes('free');
  const allowedGoogleLimit = (planCode === 'starter' || planCode === 'pro') ? 2 : (maxGoogleAccounts || 1);
  const isGoogleLimitReached = linkedEmails.length >= allowedGoogleLimit;

  // Click-outside listener for Settings Dropdown
  useEffect(() => {
    const handler = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setShowSettingsDropdown(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  // One-time settings visual discovery hint
  useEffect(() => {
    if (isConnected && showDirectory) {
      const hintKey = 'hasSeenDirectorySettingsHint';
      const hasSeen = localStorage.getItem(hintKey);
      if (!hasSeen) {
        setShowSettingsDropdown(true);
        const timer = setTimeout(() => {
          setShowSettingsDropdown(false);
          localStorage.setItem(hintKey, 'true');
        }, 1500);
        return () => clearTimeout(timer);
      }
    }
  }, [isConnected, showDirectory]);

  const loadContactsList = useCallback(async (force = false) => {
    // If not forced and contacts are already in memory or localStorage, avoid hitting Render
    if (!force) {
      try {
        const cached = localStorage.getItem('wa_cached_contacts');
        if (cached) {
          const parsed = JSON.parse(cached);
          if (parsed && Array.isArray(parsed.all) && parsed.all.length > 0) {
            setContactsList(parsed);
            return;
          }
        }
      } catch { }
    }

    setLoadingContacts(true);
    try {
      const data = await fetchAllContacts();
      if (data && Array.isArray(data.all)) {
        setContactsList(data);
        try { localStorage.setItem('wa_cached_contacts', JSON.stringify(data)); } catch { }
      }
    } catch (err) {
      console.error('Failed to load contacts directory:', err);
    } finally {
      setLoadingContacts(false);
    }
  }, []);

  const loadLinkedGoogleAccounts = useCallback(async () => {
    try {
      const data = await fetchLinkedGoogleAccounts();
      setLinkedEmails(data.linkedEmails || []);
      if (data.maxAccounts) {
        setMaxGoogleAccounts(data.maxAccounts);
      }
    } catch (err) {
      console.error('Failed to load linked Google accounts:', err);
    }
  }, []);

  const handleDisconnectGmail = async (email) => {
    if (!window.confirm(`Are you sure you want to disconnect this Gmail account (${email})? Unsynced contacts will be removed.`)) {
      return;
    }
    const toastId = toast.loading('Disconnecting Google account...');
    try {
      await deleteGoogleAccount(email);
      toast.success('Gmail account disconnected successfully!', { id: toastId });
      loadLinkedGoogleAccounts();
      loadContactsList(true);
    } catch (err) {
      toast.error('Failed to disconnect account: ' + (err.response?.data?.error || err.message), { id: toastId });
    }
  };

  const handleGoogleSync = async () => {
    if (isGoogleLimitReached) {
      if (isFreePlan) {
        toast.error('Free plan allows syncing contacts from 1 Google Account only. Upgrade to Starter or Pro to connect up to 2 accounts.');
        if (onViewQuota) onViewQuota();
      } else {
        toast.error('You have reached the maximum limit of 2 connected Google Accounts.');
      }
      return;
    }
    try {
      const data = await fetchGoogleAuthUrl();
      const width = 500;
      const height = 600;
      const left = window.screen.width / 2 - width / 2;
      const top = window.screen.height / 2 - height / 2;
      window.open(
        data.url,
        'Google OAuth',
        `width=${width},height=${height},left=${left},top=${top},status=no,resizable=yes,scrollbars=yes`
      );
    } catch (err) {
      toast.error('Failed to initiate Google sync: ' + (err.response?.data?.error || err.message));
    }
  };

  const handleSyncGroups = async () => {
    setManualSyncing(true);
    const toastId = toast.loading('Syncing groups...');
    try {
      await syncGroups();
      toast.success('Group sync triggered successfully!', { id: toastId });
      await loadContactsList(true);
    } catch (err) {
      toast.error('Failed to sync groups: ' + (err.response?.data?.error || err.message), { id: toastId });
    } finally {
      setManualSyncing(false);
    }
  };

  useEffect(() => {
    const handleMessage = (e) => {
      if (e.data?.type === 'GOOGLE_SYNC_SUCCESS') {
        toast.success(`Successfully synced ${e.data.count} contacts from ${e.data.email}!`);
        loadContactsList(true);
        loadLinkedGoogleAccounts();
      } else if (e.data?.type === 'GOOGLE_SYNC_ERROR') {
        toast.error(`Google Sync Failed: ${e.data.error}`);
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [loadContactsList, loadLinkedGoogleAccounts]);

  useEffect(() => {
    loadContactsList();
    loadLinkedGoogleAccounts();
  }, [loadContactsList, loadLinkedGoogleAccounts]);

  // Emoji picker states & refs
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const textareaRef = useRef(null);
  const emojiPickerRef = useRef(null);

  // ── Media Attachment, GIF & Sticker states & refs (Exclusive to Starter & Pro) ──
  const documentInputRef = useRef(null);
  const photosVideosInputRef = useRef(null);
  const audioInputRef = useRef(null);
  const allMediaInputRef = useRef(null);
  const attachmentInputRef = useRef(null);
  const attachmentMenuRef = useRef(null);
  const [showAttachmentMenu, setShowAttachmentMenu] = useState(false);
  const stickerInputRef = useRef(null);
  const gifInputRef = useRef(null);
  const [attachedMediaList, setAttachedMediaList] = useState([]); // array of { id, type, data, name, size, preview }
  const [activeGalleryFolder, setActiveGalleryFolder] = useState(null); // 'image' | 'video' | 'audio' | 'document' | 'sticker_gif' | null
  const [showMediaPicker, setShowMediaPicker] = useState(false);
  const [mediaPickerTab, setMediaPickerTab] = useState('sticker');

  // ── Poll State & Modal ──
  const [pollData, setPollData] = useState(null); // { question, options, allowMultiple }
  const [showPollModal, setShowPollModal] = useState(false);

  // ── Smart Media Editor State (Pro) ──
  const [editingMediaItem, setEditingMediaItem] = useState(null);

  const handleOpenMediaEditor = (item) => {
    if (quota?.plan !== 'pro') {
      toast((t) => (
        <div className="flex flex-col gap-2 p-1">
          <div className="flex items-center gap-2">
            <span className="text-xl">🎨</span>
            <p className="text-xs font-bold text-slate-800 dark:text-wa-dtext">
              Smart Media Editor is a Pro Feature
            </p>
          </div>
          <p className="text-[11px] text-slate-600 dark:text-wa-dmuted">
            Upgrade to Pro to draw shapes, arrows, blur redaction, stickers and custom styled text on photos!
          </p>
          <div className="flex items-center justify-end gap-2 mt-1">
            <button
              type="button"
              onClick={() => toast.dismiss(t.id)}
              className="px-2 py-1 rounded text-xs text-slate-500 hover:text-slate-700 cursor-pointer"
            >
              Later
            </button>
            <button
              type="button"
              onClick={() => {
                toast.dismiss(t.id);
                onViewQuota?.();
              }}
              className="px-3 py-1 rounded-lg bg-gradient-to-r from-purple-600 to-indigo-600 text-white text-xs font-bold shadow-xs cursor-pointer"
            >
              Upgrade to Pro
            </button>
          </div>
        </div>
      ), { duration: 6000 });
      return;
    }
    setEditingMediaItem(item);
  };

  const handleSaveEditedMedia = (updatedItem) => {
    setAttachedMediaList(prev => prev.map(m => (m.id === updatedItem.id ? updatedItem : m)));
  };

  // Categorized lists
  const imagesList = attachedMediaList.filter(m => m.type === 'image');
  const videosList = attachedMediaList.filter(m => m.type === 'video');
  const audiosList = attachedMediaList.filter(m => m.type === 'audio');
  const documentsList = attachedMediaList.filter(m => m.type === 'document' || m.type === 'pdf');
  const stickersGifsList = attachedMediaList.filter(m => m.type === 'sticker' || m.type === 'gif');
  // First item shortcut for legacy references
  const attachedMedia = attachedMediaList[0] || null;

  // Maximum allowed per category (no limit text displayed in UI; enforced via toast popups)
  const MAX_LIMITS = {
    image: 50,
    video: 10,
    audio: 20,
    document: 20,
    sticker_gif: 50
  };

  const handleAttachmentFileInput = (e, forcedType = null) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;

    if (forcedType === 'document' && userPlanKey !== 'pro') {
      toast.error('Document sharing in original MB quality is exclusive to the Pro Plan. Upgrade to Pro!');
      if (e.target) e.target.value = '';
      return;
    }

    let currentImages = attachedMediaList.filter(m => m.type === 'image').length;
    let currentVideos = attachedMediaList.filter(m => m.type === 'video').length;
    let currentAudios = attachedMediaList.filter(m => m.type === 'audio').length;
    let currentDocs = attachedMediaList.filter(m => m.type === 'document' || m.type === 'pdf').length;
    let currentStickersGifs = attachedMediaList.filter(m => m.type === 'sticker' || m.type === 'gif').length;

    const filesToRead = [];

    for (const file of files) {
      // Allow up to 100MB for media/documents
      if (file.size > 100 * 1024 * 1024) {
        toast.error(`"${file.name}" exceeds 100MB limit.`);
        continue;
      }

      let mType = 'image';
      if (forcedType === 'document') {
        mType = 'document';
      } else if (forcedType === 'photo_video') {
        mType = file.type.startsWith('video/') ? 'video' : 'image';
      } else if (forcedType === 'audio') {
        mType = 'audio';
      } else if (forcedType === 'all') {
        if (file.type.startsWith('video/')) mType = 'video';
        else if (file.type.startsWith('audio/')) mType = 'audio';
        else mType = 'image';
      } else {
        if (file.type.startsWith('video/')) mType = 'video';
        else if (file.type.startsWith('audio/')) mType = 'audio';
        else if (file.type === 'image/gif') mType = 'gif';
        else if (file.type === 'image/webp') mType = 'sticker';
        else if (
          file.type === 'application/pdf' ||
          file.name.toLowerCase().endsWith('.pdf') ||
          file.name.toLowerCase().endsWith('.doc') ||
          file.name.toLowerCase().endsWith('.docx') ||
          file.name.toLowerCase().endsWith('.txt') ||
          file.name.toLowerCase().endsWith('.zip') ||
          file.name.toLowerCase().endsWith('.xlsx')
        ) {
          if (userPlanKey !== 'pro') {
            toast.error('Document attachments are exclusive to the Pro Plan. Upgrade to Pro!');
            continue;
          }
          mType = 'document';
        } else {
          mType = 'image';
        }
      }

      if (mType === 'image') {
        if (currentImages >= MAX_LIMITS.image) {
          toast.error('Maximum limit reached: You can attach up to 50 images at a time.');
          continue;
        }
        currentImages++;
      } else if (mType === 'video') {
        if (currentVideos >= MAX_LIMITS.video) {
          toast.error('Maximum limit reached: You can attach up to 10 videos at a time.');
          continue;
        }
        currentVideos++;
      } else if (mType === 'audio') {
        if (currentAudios >= MAX_LIMITS.audio) {
          toast.error('Maximum limit reached: You can attach up to 20 audio files at a time.');
          continue;
        }
        currentAudios++;
      } else if (mType === 'document') {
        if (currentDocs >= MAX_LIMITS.document) {
          toast.error('Maximum limit reached: You can attach up to 20 documents at a time.');
          continue;
        }
        currentDocs++;
      } else if (mType === 'sticker' || mType === 'gif') {
        if (currentStickersGifs >= MAX_LIMITS.sticker_gif) {
          toast.error('Maximum limit reached: You can attach up to 50 stickers & GIFs at a time.');
          continue;
        }
        currentStickersGifs++;
      }

      filesToRead.push({ file, mType });
    }

    if (!filesToRead.length) {
      if (e.target) e.target.value = '';
      return;
    }

    let loadedCount = 0;
    const newItems = [];

    filesToRead.forEach(({ file, mType }) => {
      const reader = new FileReader();
      reader.onload = () => {
        const id = `${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
        const processItem = (dataUrl) => {
          newItems.push({
            id,
            type: mType,
            data: dataUrl,
            name: file.name,
            size: file.size > 1024 * 1024 ? `${(file.size / (1024 * 1024)).toFixed(1)} MB` : `${Math.round(file.size / 1024)} KB`,
            preview: (mType === 'image' || mType === 'gif') ? dataUrl : null
          });

          loadedCount++;
          if (loadedCount === filesToRead.length) {
            setAttachedMediaList(prev => [...prev, ...newItems]);
            toast.success(`Attached ${newItems.length} file(s)`);
            if (e.target) e.target.value = '';
          }
        };

        // If it's a huge photo (> 2MB), optimize it down to max 1920px for fast upload and delivery
        if (mType === 'image' && file.size > 2 * 1024 * 1024) {
          try {
            const img = new Image();
            img.onload = () => {
              const maxDim = 1920;
              let w = img.width;
              let h = img.height;
              if (w > maxDim || h > maxDim) {
                if (w > h) {
                  h = Math.round((h * maxDim) / w);
                  w = maxDim;
                } else {
                  w = Math.round((w * maxDim) / h);
                  h = maxDim;
                }
              }
              const canvas = document.createElement('canvas');
              canvas.width = w;
              canvas.height = h;
              const ctx = canvas.getContext('2d', { willReadFrequently: true });
              ctx.drawImage(img, 0, 0, w, h);
              processItem(canvas.toDataURL('image/jpeg', 0.88));
            };
            img.onerror = () => processItem(reader.result);
            img.src = reader.result;
            return;
          } catch (_) {
            processItem(reader.result);
            return;
          }
        }

        processItem(reader.result);
      };
      reader.readAsDataURL(file);
    });
  };

  const handleStickerFileInput = async (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;

    let currentCount = attachedMediaList.filter(m => m.type === 'sticker' || m.type === 'gif').length;
    const newItems = [];

    for (const file of files) {
      if (currentCount >= MAX_LIMITS.sticker_gif) {
        toast.error('Maximum limit reached: You can attach up to 50 stickers & GIFs at a time.');
        break;
      }
      try {
        const webpData = await convertImageFileToWebpSticker(file);
        const id = `${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
        newItems.push({
          id,
          type: 'sticker',
          data: webpData,
          name: file.name.replace(/\.[^/.]+$/, '') + '.webp',
          size: 'Sticker (WebP)',
          preview: webpData
        });
        currentCount++;
      } catch (err) {
        console.error('Sticker conversion error:', err);
      }
    }

    if (newItems.length) {
      setAttachedMediaList(prev => [...prev, ...newItems]);
      toast.success(`Attached ${newItems.length} sticker(s)`);
    }
    if (stickerInputRef.current) stickerInputRef.current.value = '';
  };

  const handleGifFileInput = (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;

    let currentCount = attachedMediaList.filter(m => m.type === 'sticker' || m.type === 'gif').length;
    const newItems = [];
    let loaded = 0;

    const validFiles = files.filter(f => {
      if (currentCount >= MAX_LIMITS.sticker_gif) {
        toast.error('Maximum limit reached: You can attach up to 50 stickers & GIFs at a time.');
        return false;
      }
      currentCount++;
      return true;
    });

    if (!validFiles.length) {
      if (gifInputRef.current) gifInputRef.current.value = '';
      return;
    }

    validFiles.forEach(file => {
      const reader = new FileReader();
      reader.onload = () => {
        const id = `${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
        newItems.push({
          id,
          type: 'gif',
          data: reader.result,
          name: file.name,
          size: file.size > 1024 * 1024 ? `${(file.size / (1024 * 1024)).toFixed(1)} MB` : `${Math.round(file.size / 1024)} KB`,
          preview: reader.result
        });
        loaded++;
        if (loaded === validFiles.length) {
          setAttachedMediaList(prev => [...prev, ...newItems]);
          toast.success(`Attached ${newItems.length} GIF(s)`);
          if (gifInputRef.current) gifInputRef.current.value = '';
        }
      };
      reader.readAsDataURL(file);
    });
  };

  const handleAddSingleMedia = (media) => {
    const currentCount = attachedMediaList.filter(m => m.type === 'sticker' || m.type === 'gif').length;
    if (currentCount >= MAX_LIMITS.sticker_gif) {
      toast.error('Maximum limit reached: You can attach up to 50 stickers & GIFs at a time.');
      return;
    }
    const id = `${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
    setAttachedMediaList(prev => [...prev, { ...media, id }]);
    toast.success(`Attached ${media.type === 'gif' ? 'GIF' : 'Sticker'}!`);
  };

  const handleRemoveMediaItem = (id) => {
    setAttachedMediaList(prev => prev.filter(m => m.id !== id));
  };

  const handleClearCategory = (category) => {
    if (category === 'sticker_gif') {
      setAttachedMediaList(prev => prev.filter(m => m.type !== 'sticker' && m.type !== 'gif'));
    } else {
      setAttachedMediaList(prev => prev.filter(m => m.type !== category));
    }
    setActiveGalleryFolder(null);
    toast.success('Cleared category files');
  };

  const handleRemoveAllMedia = () => {
    setAttachedMediaList([]);
    if (attachmentInputRef.current) attachmentInputRef.current.value = '';
    if (stickerInputRef.current) stickerInputRef.current.value = '';
    if (gifInputRef.current) gifInputRef.current.value = '';
  };

  const handleRemoveMedia = handleRemoveAllMedia;

  // ── Reschedule Target listener & edit mode state ──
  const [editingMessageId, setEditingMessageId] = useState(null);
  const lastLoadedTargetId = useRef(null);

  useEffect(() => {
    if (!editTarget) {
      setEditingMessageId(null);
      lastLoadedTargetId.current = null;
      return;
    }

    // Only populate form fields if this is a newly selected message target,
    // so in-progress user changes and attached GIF/stickers are NEVER wiped out by re-renders!
    if (lastLoadedTargetId.current === editTarget.id) {
      return;
    }
    lastLoadedTargetId.current = editTarget.id;
    setEditingMessageId(editTarget.id);

    // Populate recipients
    if (editTarget.phone === 'status@broadcast') {
      setRecipients([{ phone: 'status@broadcast', name: 'WhatsApp Status', isGroup: false }]);
    } else {
      setRecipients([{
        phone: editTarget.phone,
        name: editTarget.recipient_name || null,
        isGroup: String(editTarget.phone).endsWith('@g.us')
      }]);
    }

    // Populate message
    setMessage(editTarget.message || '');

    // Populate poll
    setPollData(editTarget.pollData || null);

    // Populate media files
    const apiBase = BASE_URL.endsWith('/api') ? BASE_URL : `${BASE_URL}/api`;
    if (Array.isArray(editTarget.mediaList) && editTarget.mediaList.length > 0) {
      setAttachedMediaList(editTarget.mediaList.map((m, idx) => ({
        id: m.id || String(idx),
        type: m.type,
        name: m.name || 'Media File',
        size: m.size || null,
        data: m.data || `${apiBase}/media/${editTarget.id}?idx=${idx}`,
        preview: m.preview || m.data || `${apiBase}/media/${editTarget.id}?idx=${idx}`
      })));
    } else if (editTarget.mediaType && editTarget.mediaType !== 'poll' && editTarget.mediaType !== 'multiple') {
      setAttachedMediaList([{
        id: '1',
        type: editTarget.mediaType,
        name: editTarget.mediaName || 'Media File',
        size: null,
        data: editTarget.mediaData || `${apiBase}/media/${editTarget.id}`,
        preview: editTarget.mediaData || `${apiBase}/media/${editTarget.id}`
      }]);
    } else {
      setAttachedMediaList([]);
    }

    // Populate scheduled date & time
    if (editTarget.scheduled_at) {
      try {
        const clean = String(editTarget.scheduled_at).includes('T')
          ? editTarget.scheduled_at
          : String(editTarget.scheduled_at).replace(' ', 'T') + 'Z';
        const d = new Date(clean);
        if (!isNaN(d.getTime())) {
          if (d.getTime() > Date.now() + 60000) {
            const pad = n => String(n).padStart(2, '0');
            setScheduledAt(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`);
          } else {
            setScheduledAt(getDefaultTime());
          }
        }
      } catch {
        setScheduledAt(getDefaultTime());
      }
    } else {
      setScheduledAt(getDefaultTime());
    }
    setTimeConfirmed(true);
  }, [editTarget]);

  const handleCancelEdit = () => {
    lastLoadedTargetId.current = null;
    setEditingMessageId(null);
    setPhone('');
    setMessage('');
    setPollData(null);
    handleRemoveAllMedia();
    setScheduledAt(getDefaultTime());
    setTimeConfirmed(false);
    setTimeManuallyChanged(false);
    setContactName(null);
    setContactExists(false);
    setRecipients([]);
    onCancelEdit?.();
    toast('Rescheduling cancelled. Original message unchanged.', { icon: 'ℹ️' });
  };

  const handleInsertEmoji = (emoji) => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const text = textarea.value;
    const before = text.substring(0, start);
    const after = text.substring(end, text.length);

    setMessage(before + emoji + after);

    setTimeout(() => {
      textarea.focus();
      textarea.selectionStart = textarea.selectionEnd = start + emoji.length;
    }, 10);
  };

  // Close emoji picker on outside click
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (emojiPickerRef.current && !emojiPickerRef.current.contains(e.target)) {
        setShowEmojiPicker(false);
      }
      if (attachmentMenuRef.current && !attachmentMenuRef.current.contains(e.target)) {
        setShowAttachmentMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Parse full phone number into countryCode and local phone number
  const parseFullPhone = (fullPhone) => {
    let digits = fullPhone.replace(/\D/g, '');
    if (digits.length === 11 && digits.startsWith('0')) {
      digits = digits.slice(1);
    }
    if (digits.length === 10) {
      return {
        countryCode: '91',
        phone: digits
      };
    }
    if (digits.length === 12 && digits.startsWith('91')) {
      return {
        countryCode: '91',
        phone: digits.slice(2)
      };
    }
    let bestMatch = null;
    for (const c of ALL_COUNTRIES) {
      if (digits.startsWith(c.code) && digits.length > c.code.length) {
        if (!bestMatch || c.code.length > bestMatch.code.length) {
          bestMatch = c;
        }
      }
    }
    if (bestMatch) {
      return {
        countryCode: bestMatch.code,
        phone: digits.slice(bestMatch.code.length)
      };
    }
    if (digits.length > 10) {
      return {
        countryCode: digits.slice(0, 2),
        phone: digits.slice(2)
      };
    }
    return {
      countryCode: '91', // default fallback
      phone: digits
    };
  };

  const handleSelectContactFromDirectory = (c) => {
    const isGroup = Boolean(c.type === 'group' || c.isGroup || c.is_group || (c.phone && c.phone.endsWith('@g.us')) || (c.jid && c.jid.endsWith('@g.us')));
    const rawTarget = isGroup ? (c.phone || c.jid) : (c.phone || '').replace(/\D/g, '');
    const isAlreadySelected = recipients.some(r => r.phone === rawTarget);

    if (isAlreadySelected) {
      removeRecipientChip(rawTarget);
      toast(`Removed ${c.name || rawTarget}`, { icon: '🗑️' });
      return;
    }

    if (isGroup) {
      const added = addRecipientChip(rawTarget, c.name || null, true);
      if (added) toast.success(`Added group: ${c.name || rawTarget}`);
    } else {
      const added = addRecipientChip(rawTarget, c.name || null, false);
      if (added) toast.success(`Added: ${c.name || `+${rawTarget}`}`);
    }
    // Keep directory open to allow adding more recipients
  };

  const handleSelectSuggestion = (contact) => {
    const isGroup = contact.phone && contact.phone.endsWith('@g.us');
    if (isGroup) {
      const added = addRecipientChip(contact.phone, contact.name || null, true);
      if (added) {
        setPhone('');
        setContactName(null);
        setContactExists(false);
      }
    } else {
      const fullPhone = contact.phone.replace(/\D/g, '');
      const added = addRecipientChip(fullPhone, contact.name || null, false);
      if (added) {
        setPhone('');
        setContactName(null);
        setContactExists(false);
      }
    }
    setShowSuggestions(false);
  };

  // Close suggestions dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (formRef.current && !formRef.current.contains(e.target)) {
        setShowSuggestions(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // ── Auto-fetch contact name on phone change (if numeric) ──────────────────
  const nameTimer = useRef(null);

  const lookupContact = useCallback(async (cc, ph) => {
    // If it's a contact name rather than a phone number, skip lookup
    if (ph && /[A-Za-z]/.test(ph)) return;

    const full = getFullPhone(cc, ph);
    if (!isConnected || full.length < 8) {
      setContactName(null);
      setContactExists(false);
      return;
    }

    // Look up locally first!
    const found = (contactsList.all || []).find(c => {
      const cPhoneClean = c.phone ? c.phone.replace(/\D/g, '') : '';
      return cPhoneClean === full;
    });

    if (found && found.name) {
      setContactName(found.name);
      setContactExists(true);
      return;
    }

    setFetchingName(true);
    try {
      // Use the new live resolver for immediate results
      const res = await resolveContactLive(full);
      if (res.name) {
        setContactName(res.name);
        setContactExists(res.exists);
        console.log(`[Contact] Resolved ${full} -> ${res.name} (${res.source})`);
      } else {
        // Fallback to regular lookup
        const fallback = await fetchContactName(full);
        setContactName(fallback.name || null);
        setContactExists(Boolean(fallback.exists));
      }
    } catch (err) {
      console.error('[Contact] Lookup error:', err);
      setContactName(null);
      setContactExists(false);
    } finally {
      setFetchingName(false);
    }
  }, [isConnected, contactsList]);

  useEffect(() => {
    clearTimeout(nameTimer.current);
    nameTimer.current = setTimeout(() => lookupContact(countryCode, phone), 800);
    return () => clearTimeout(nameTimer.current);
  }, [countryCode, phone, lookupContact]);

  // Update time and auto-confirm if valid future time (or current minute)
  const handleDateChange = (val) => {
    setScheduledAt(val);
    setTimeManuallyChanged(true);
    const d = new Date(val ? val.replace(' ', 'T') : '');
    if (!isNaN(d.getTime()) && d.getTime() > Date.now() - 60000) {
      setTimeConfirmed(true);
    } else {
      setTimeConfirmed(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!isConnected) {
      toast.error('Please connect your WhatsApp first before scheduling a message.');
      return;
    }

    const parsedScheduled = new Date(scheduledAt ? scheduledAt.replace(' ', 'T') : '');
    const isFuture = !isNaN(parsedScheduled.getTime()) && parsedScheduled.getTime() > Date.now() - 60000;
    if (!timeConfirmed && !isFuture) {
      toast.error('Please pick a valid date & time.');
      return;
    }

    const isProOrUnlimited = Boolean(quota && (quota.isUnlimited || quota.plan === 'pro'));
    if (!isProOrUnlimited && quota && typeof quota.remaining === 'number' && quota.remaining <= 0) {
      toast.error(`Monthly quota limit reached (${quota.monthlyLimit}/${quota.monthlyLimit} used). Please upgrade your plan or wait for reset on ${quota.resetsOnFormatted}.`);
      return;
    }

    // If there's text in the input, try to add it as a chip first
    let finalRecipients = [...recipients];
    if (phone.trim()) {
      const fullPhone = getFullPhone(countryCode, phone);
      if (fullPhone && fullPhone.length >= 7) {
        const isGroup = phone.trim().endsWith('@g.us');
        const alreadyAdded = finalRecipients.some(r => r.phone === fullPhone);
        if (!alreadyAdded) {
          const personalC = finalRecipients.filter(r => !r.isGroup).length;
          const groupC = finalRecipients.filter(r => r.isGroup).length;
          if ((isGroup && groupC < MAX_GROUPS) || (!isGroup && personalC < MAX_PERSONAL)) {
            finalRecipients = [...finalRecipients, { phone: fullPhone, name: contactName, isGroup }];
          }
        }
      }
    }

    if (finalRecipients.length === 0) {
      toast.error('Add at least one recipient.');
      return;
    }
    if (!message.trim() && attachedMediaList.length === 0 && !pollData) {
      toast.error('Please enter a message, attach media, or create a poll.');
      return;
    }

    // Check quota against total recipients being scheduled (skip quota deduction if editing existing 1-recipient message)
    if (!editingMessageId && !isProOrUnlimited && quota && typeof quota.remaining === 'number' && quota.remaining < finalRecipients.length) {
      toast.error(`Not enough quota. You have ${quota.remaining} message(s) remaining but are trying to send to ${finalRecipients.length} recipients.`);
      return;
    }

    let effectiveScheduledDate = zonedTimeToUtc(scheduledAt, selectedTimeZone);
    if (!editingMessageId && !timeManuallyChanged && effectiveScheduledDate.getTime() < Date.now() - 60000) {
      // If user kept the untouched default "Send Now" timestamp while preparing attachments, refresh to current time
      effectiveScheduledDate = addSeconds(new Date(), 10);
      setScheduledAt(getDefaultTime());
    } else if (effectiveScheduledDate.getTime() < Date.now() - 4 * 60 * 1000) {
      toast.error('Selected date & time is in the past. Please pick a future date & time.');
      return;
    }

    const utcISO = effectiveScheduledDate.toISOString();
    setLoading(true);

    try {
      // Send single batch request with all recipients — media files are uploaded ONLY ONCE!
      const payload = {
        recipients: finalRecipients.map(r => ({
          phone: r.phone,
          name: r.name,
          isGroup: r.isGroup
        })),
        phone: finalRecipients[0]?.phone,
        recipientName: finalRecipients[0]?.name,
        message: message.trim(),
        scheduledAt: utcISO,
        mediaType: attachedMediaList.length === 1 ? attachedMediaList[0].type : attachedMediaList.length > 1 ? 'multiple' : (pollData ? 'poll' : null),
        mediaData: attachedMediaList.length === 1 ? attachedMediaList[0].data : null,
        mediaName: attachedMediaList.length === 1 ? attachedMediaList[0].name : attachedMediaList.length > 1 ? `${attachedMediaList.length} items` : null,
        mediaList: attachedMediaList,
        pollData: pollData || null
      };

      if (editingMessageId) {
        // Rescheduling existing message
        await rescheduleMessage(editingMessageId, payload);

        // If extra recipients were added during reschedule, schedule them as well
        if (finalRecipients.length > 1) {
          const additionalRecipients = finalRecipients.slice(1);
          await scheduleMessage({
            ...payload,
            recipients: additionalRecipients
          });
        }

        toast.success('Message rescheduled successfully!');
        lastLoadedTargetId.current = null;
        setEditingMessageId(null);
        onCancelEdit?.();
      } else {
        const res = await scheduleMessage(payload);
        const totalScheduled = res?.count || finalRecipients.length;
        toast.success(totalScheduled === 1 ? 'Message scheduled successfully!' : `${totalScheduled} messages scheduled successfully!`);
      }

      // Save recent used recipients
      if (Array.isArray(finalRecipients) && finalRecipients.length > 0) {
        try {
          localStorage.setItem('wa_recent_recipients', JSON.stringify(finalRecipients));
          setRecentRecipients(finalRecipients);
        } catch (_) {}
      }

      // Reset form
      setPhone('');
      setMessage('');
      setPollData(null);
      handleRemoveAllMedia();
      setScheduledAt(getDefaultTime());
      setTimeConfirmed(false);
      setTimeManuallyChanged(false);
      setContactName(null);
      setContactExists(false);
      setRecipients([]);

      // Trigger instant refresh and auto-followup refreshes
      onScheduled?.();
      setTimeout(() => onScheduled?.(), 400);
      setTimeout(() => onScheduled?.(), 1500);
    } catch (err) {
      toast.error(err.response?.data?.error || err.message || 'Failed to schedule message.');
    } finally {
      setLoading(false);
    }
  };

  const minTime = getMinTime();

  const cleanPhoneSearch = phone.trim().toLowerCase();
  const phoneSearchDigits = cleanPhoneSearch.replace(/\D/g, '');
  const suggestions = cleanPhoneSearch.length >= 2
    ? (contactsList.all || []).filter(c => {
      const nameMatch = c.name && c.name.toLowerCase().includes(cleanPhoneSearch);
      const phoneMatch = c.phone && (c.phone.includes(cleanPhoneSearch) || (phoneSearchDigits && c.phone.replace(/\D/g, '').includes(phoneSearchDigits)));
      return nameMatch || phoneMatch;
    }).slice(0, 10)
    : [];

  const cleanDirSearch = directorySearch.trim().toLowerCase();
  const dirSearchDigits = cleanDirSearch.replace(/\D/g, '');
  const activeList = directoryTab === 'group' ? (contactsList.groups || []) : (directoryTab === 'personal' ? (contactsList.personal || []) : (contactsList.all || []));
  const filteredContacts = activeList.filter(c => {
    if (!cleanDirSearch) return true;
    const matchesName = c.name ? String(c.name).toLowerCase().includes(cleanDirSearch) : false;
    const matchesPhone = dirSearchDigits ? (c.phone ? String(c.phone).includes(dirSearchDigits) : false) : false;
    return matchesName || matchesPhone;
  });

  return (
    <div className={`bg-white dark:bg-wa-dpanel rounded-2xl shadow-sm border overflow-visible transition-colors duration-200 mt-3
      ${isConnected ? 'border-slate-200 dark:border-wa-dbdr' : 'border-slate-200 dark:border-wa-dbdr opacity-60 pointer-events-none select-none'}`}>

      {/* ── Panel header ───────────────────────────────────────────────── */}
      <div className="px-5 py-4 border-b border-slate-200 dark:border-wa-dbdr">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 sm:gap-4">
          <div>
            <h2 className="font-semibold text-gray-800 dark:text-wa-dtext">Schedule a Message</h2>
            <p className="text-xs text-gray-400 dark:text-wa-dmuted mt-0.5">
              {isConnected ? 'Fill in the details below.' : 'Connect WhatsApp first.'}
            </p>
          </div>
          <div className="flex items-center gap-2 self-start sm:self-auto">
            {/* Quota mini-badge */}
            {quota && (
              <button
                type="button"
                onClick={onViewQuota}
                title={`${quota.planName || 'Monthly'} Quota: ${quota.remaining} of ${quota.monthlyLimit} messages left. Click to view plan details & usage.`}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold transition-all hover:scale-[1.02] ${(quota.isUnlimited || quota.plan === 'pro')
                    ? 'bg-purple-500/10 dark:bg-purple-500/20 border-purple-500/30 text-purple-700 dark:text-purple-300'
                    : quota.remaining <= 0
                      ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900/50 text-rose-700 dark:text-rose-400'
                      : quota.remaining <= 10
                        ? 'bg-amber-50 dark:bg-amber-950/20 border-amber-200 dark:border-amber-800/40 text-amber-700 dark:text-amber-400'
                        : 'bg-emerald-50 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800/40 text-emerald-700 dark:text-emerald-400'
                  }`}
              >
                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M3 13.125C3 12.504 3.504 12 4.125 12h2.25c.621 0 1.125.504 1.125 1.125v6.75C7.5 20.496 6.996 21 6.375 21h-2.25A1.125 1.125 0 013 19.875v-6.75zM9.75 8.625c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125v11.25c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V8.625zM16.5 4.125c0-.621.504-1.125 1.125-1.125h2.25C20.496 3 21 3.504 21 4.125v15.75c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V4.125z" />
                </svg>
                <span>
                  {(quota.isUnlimited || quota.plan === 'pro')
                    ? '👑 Pro Plan: Unlimited Messages'
                    : quota.remaining <= 0
                      ? `Monthly Quota: Full (0/${quota.monthlyLimit})`
                      : `Monthly Quota: ${quota.remaining}/${quota.monthlyLimit} Left`}
                </span>
                <svg className="w-3 h-3 opacity-60" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
                </svg>
              </button>
            )}
            {isConnected ? (
              <button
                type="button"
                onClick={() => {
                  setShowDirectory(true);
                  loadContactsList();
                }}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-wa-teal bg-wa-teal/10 px-3 py-2 sm:py-1.5 text-xs font-semibold text-[#12b5a2] hover:bg-wa-teal/20 backdrop-blur-xs transition-colors focus:outline-none"
              >
                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15 19.128a9.38 9.38 0 002.625.372 9.337 9.337 0 004.121-.952 4.125 4.125 0 00-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 018.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0111.964-3.07M12 6.375a3.375 3.375 0 11-6.75 0 3.375 3.375 0 016.75 0zm8.25 2.25a2.625 2.625 0 11-5.25 0 2.625 2.625 0 015.25 0z" />
                </svg>
                Contacts Directory
              </button>
            ) : (
              <span className="text-xs bg-amber-100 text-amber-700 px-2.5 py-1 rounded-full font-medium w-fit">
                Not connected
              </span>
            )}
          </div>
        </div>

        {/* Quota exhausted banner */}
        {quota && !quota.isUnlimited && quota.plan !== 'pro' && typeof quota.remaining === 'number' && quota.remaining <= 0 && (
          <div className="mt-3 flex items-center justify-between gap-3 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/25 border border-rose-200 dark:border-rose-900/40 text-xs">
            <div className="flex items-center gap-2 text-rose-700 dark:text-rose-400">
              <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
              </svg>
              <span><strong>Monthly quota reached</strong> — {quota.monthlyLimit}/{quota.monthlyLimit} messages used. Resets on {quota.resetsOnFormatted}.</span>
            </div>
            {onViewQuota && (
              <button type="button" onClick={onViewQuota} className="shrink-0 text-xs font-bold text-rose-700 dark:text-rose-400 hover:underline">
                View Details →
              </button>
            )}
          </div>
        )}
      </div>

      <form onSubmit={handleSubmit} className="p-5 space-y-5">

        {/* ── Rescheduling In-Progress Banner ────────────────────────────── */}
        {editingMessageId && (
          <div className="p-3.5 sm:p-4 bg-emerald-50 dark:bg-emerald-950/40 border-2 border-emerald-500/30 dark:border-emerald-700/50 rounded-2xl flex items-center justify-between gap-3 text-xs shadow-xs animate-fade-in">
            <div className="flex items-center gap-2.5">
              <span className="p-2 rounded-xl bg-emerald-100 dark:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 text-base flex-shrink-0">
                ✏️
              </span>
              <div>
                <p className="font-bold text-emerald-950 dark:text-emerald-200 text-sm">
                  Rescheduling Message
                </p>
                <p className="text-[11px] text-emerald-700 dark:text-emerald-400">
                  Update recipients, message text, media attachments, or scheduled date/time below.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleCancelEdit}
              className="px-3 py-1.5 rounded-xl bg-white dark:bg-wa-dsurf text-slate-700 dark:text-wa-dtext font-semibold border border-slate-200 dark:border-wa-dbdr hover:bg-slate-50 dark:hover:bg-wa-dsurf/80 shadow-2xs transition-colors cursor-pointer shrink-0"
            >
              ✕ Cancel
            </button>
          </div>
        )}

        {/* ── Recipients (multi-chip) ────────────────────────────────────── */}
        <div>
          <div className="mb-2 flex items-start justify-between flex-wrap gap-2">
            <div>
              <label htmlFor="scheduler-recipient-input" className="block text-sm font-medium text-gray-700 dark:text-wa-dtext">
                Recipients
              </label>
              <p className="text-[11px] text-gray-400 dark:text-wa-dmuted mt-0.5">
                {userPlanKey === 'pro' ? (
                  <><strong>Unlimited personal contacts</strong> + <strong>unlimited groups</strong> at once.</>
                ) : userPlanKey === 'starter' ? (
                  <>Up to <strong>20 personal contacts</strong> + <strong>10 groups</strong> at once.</>
                ) : (
                  <>Up to <strong>5 personal contacts</strong> + <strong>2 groups</strong> at once.</>
                )}{' '}
                Search or type a number, then press <kbd className="px-1 py-0.5 rounded bg-slate-100 dark:bg-wa-dsurf text-[10px] font-mono border border-slate-200 dark:border-wa-dbdr">Enter</kbd> or select from suggestions.
              </p>
            </div>
            {recentRecipients && recentRecipients.length > 0 && (
              <button
                type="button"
                onClick={handleUseRecentRecipients}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:hover:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60 shadow-2xs transition-all cursor-pointer shrink-0"
                title={`Load ${recentRecipients.length} recently used recipient(s)`}
              >
                <span>🕒</span>
                <span>Recent Used ({recentRecipients.length})</span>
              </button>
            )}
          </div>

          {/* Input row: country picker + search box — always clean, no chips inside */}
          <div className="flex gap-1.5 items-center border border-slate-200 dark:border-wa-dbdr rounded-xl bg-white dark:bg-wa-dsurf focus-within:ring-2 focus-within:ring-wa-teal/40 focus-within:border-wa-teal transition-all px-2.5 py-1.5 min-h-[48px]">
            <CountryPicker value={countryCode} onChange={setCountryCode} disabled={phone && phone.endsWith('@g.us')} />
            <div className="flex-1 relative" ref={formRef}>
              <input
                id="scheduler-recipient-input"
                name="recipient"
                type="text"
                value={phone}
                onFocus={() => setShowSuggestions(true)}
                onChange={e => {
                  setPhone(e.target.value);
                  setShowSuggestions(true);
                }}
                onKeyDown={e => {
                  if ((e.key === 'Enter' || e.key === ',') && phone.trim()) {
                    e.preventDefault();
                    tryAddCurrentInputAsChip();
                  }
                  // Backspace on empty input removes last chip
                  if (e.key === 'Backspace' && !phone && recipients.length > 0) {
                    setRecipients(prev => prev.slice(0, -1));
                  }
                }}
                placeholder={isMobile ? 'Search name or number…' : 'Search name or type number…'}
                className="w-full bg-transparent text-sm text-gray-900 dark:text-wa-dtext focus:outline-none py-1 pl-1"
              />
              {phone && (
                <button
                  type="button"
                  onClick={() => {
                    setPhone('');
                    setContactName(null);
                    setContactExists(false);
                  }}
                  className={`absolute top-1/2 -translate-y-1/2 btn-close text-xs p-1 ${fetchingName ? 'right-7' : 'right-0'}`}
                  title="Clear"
                >
                  ✕
                </button>
              )}
              {fetchingName && (
                <span className="absolute right-1 top-1/2 -translate-y-1/2 w-3.5 h-3.5 border-2 border-wa-teal border-t-transparent rounded-full animate-spin" />
              )}

              {/* Suggestions dropdown */}
              {showSuggestions && suggestions.length > 0 && (
                <ul className="absolute left-0 right-0 mt-1 bg-white dark:bg-wa-dpanel border border-gray-200 dark:border-wa-dbdr rounded-xl shadow-xl max-h-52 overflow-y-auto z-50 divide-y divide-gray-100 dark:divide-wa-dbdr/50 custom-scroll">
                  {suggestions.map((c) => {
                    const isGroup = c.isGroup || c.is_group || (c.phone && c.phone.endsWith('@g.us')) || (c.jid && c.jid.endsWith('@g.us'));
                    const alreadyAdded = recipients.some(r => r.phone === (isGroup ? c.phone : c.phone.replace(/\D/g, '')));
                    return (
                      <li key={c.jid || c.phone || c.name}>
                        <button
                          type="button"
                          onClick={() => !alreadyAdded && handleSelectSuggestion(c)}
                          disabled={alreadyAdded}
                          className={`w-full text-left px-4 py-2.5 text-sm flex items-center justify-between transition-colors ${alreadyAdded ? 'opacity-50 cursor-not-allowed bg-gray-50 dark:bg-wa-dsurf/30' : 'hover:bg-teal-50 dark:hover:bg-wa-dsurf'
                            }`}
                        >
                          <span className="flex flex-col">
                            <span className="font-semibold text-gray-800 dark:text-wa-dtext flex items-center gap-1.5">
                              {isGroup ? '👥 ' : '👤 '}{c.name || (isGroup ? c.phone : `+${c.phone}`)}
                            </span>
                            <span className="text-xs text-gray-400 dark:text-wa-dmuted font-mono">
                              {isGroup ? 'Group' : `+${c.phone}`}
                            </span>
                          </span>
                          {alreadyAdded && <span className="text-[10px] text-emerald-500 font-bold">Added ✓</span>}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {/* Add button when there's text in input */}
            {phone.trim() && (
              <button
                type="button"
                onClick={tryAddCurrentInputAsChip}
                className="flex-shrink-0 px-2.5 py-1.5 text-xs font-bold rounded-lg bg-wa-teal/10 text-wa-teal dark:text-wa-green border border-wa-teal/20 hover:bg-wa-teal/20 transition-colors"
                title="Add recipient"
              >
                + Add
              </button>
            )}
          </div>

          {/* Selected recipients chips — shown below the search box */}
          {recipients.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {recipients.map(r => (
                <span
                  key={r.phone}
                  className={`inline-flex items-center gap-2 pl-3 pr-2 py-1 rounded-full text-xs font-medium border shadow-2xs transition-all ${r.isGroup
                      ? 'bg-purple-50 dark:bg-purple-950/40 text-purple-900 dark:text-purple-200 border-purple-200/80 dark:border-purple-800/60'
                      : 'bg-white dark:bg-wa-dpanel text-slate-800 dark:text-slate-100 border-slate-300 dark:border-wa-dbdr'
                    }`}
                >
                  <span className="text-[11px] opacity-75">{r.isGroup ? '👥' : '👤'}</span>
                  <span className="max-w-[150px] truncate font-semibold">
                    {r.name || (r.isGroup ? r.phone : `+${r.phone}`)}
                  </span>
                  <button
                    type="button"
                    onClick={() => removeRecipientChip(r.phone)}
                    className="w-4 h-4 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-800 dark:hover:text-white hover:bg-slate-200/80 dark:hover:bg-slate-700 transition-colors flex-shrink-0 text-[10px]"
                    title="Remove"
                  >
                    ✕
                  </button>
                </span>
              ))}
            </div>
          )}

          {/* Quota bar for recipients */}
          <div className="mt-2 flex items-center gap-3 flex-wrap">
            <span className="text-[11px] text-gray-400 dark:text-wa-dmuted flex items-center gap-1">
              <span className={`font-bold ${personalCount >= MAX_PERSONAL ? 'text-rose-500' : 'text-emerald-600 dark:text-emerald-400'}`}>{personalCount}/{MAX_PERSONAL}</span> contacts
            </span>
            <span className="text-gray-200 dark:text-wa-dbdr">·</span>
            <span className="text-[11px] text-gray-400 dark:text-wa-dmuted flex items-center gap-1">
              <span className={`font-bold ${groupCount >= MAX_GROUPS ? 'text-rose-500' : 'text-purple-600 dark:text-purple-400'}`}>{groupCount}/{MAX_GROUPS}</span> groups
            </span>
            {recipients.length > 0 && (
              <>
                <span className="text-gray-200 dark:text-wa-dbdr">·</span>
                <span className="text-[11px] font-semibold text-slate-600 dark:text-wa-dtext">{recipients.length} recipient{recipients.length !== 1 ? 's' : ''} added</span>
                <button
                  type="button"
                  onClick={() => setRecipients([])}
                  className="text-[11px] text-rose-500 hover:text-rose-700 font-semibold transition-colors"
                >
                  Clear all
                </button>
              </>
            )}
            {/* Resolved contact name hint */}
            {contactExists && phone && (
              <span className="text-xs bg-green-100 dark:bg-green-950/40 text-green-700 dark:text-green-400 px-2 py-0.5 rounded-full font-medium flex items-center gap-1 border border-green-200/50 dark:border-green-900/30">
                <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 20 20">
                  <path fillRule="evenodd" d="M10 9a3 3 0 100-6 3 3 0 000 6zm-7 9a7 7 0 1114 0H3z" clipRule="evenodd" />
                </svg>
                {contactName || `+${getFullPhone(countryCode, phone)}`}
                {!contactName && ' ✓ Valid'}
              </span>
            )}
          </div>
        </div>

        {/* ── Message ───────────────────────────────────────────────────── */}
        <div>
          <label htmlFor="scheduler-message-textarea" className="block text-sm font-medium text-gray-700 dark:text-wa-dtext mb-1.5">
            Message
          </label>
          <div className="relative z-10 border border-slate-200 dark:border-wa-dbdr rounded-xl overflow-visible focus-within:z-20 focus-within:ring-2 focus-within:ring-wa-teal/40 focus-within:border-wa-teal bg-slate-50 focus-within:bg-white dark:bg-wa-dsurf transition-colors">
            <textarea
              id="scheduler-message-textarea"
              name="message"
              ref={textareaRef}
              value={message}
              onChange={e => setMessage(e.target.value)}
              placeholder={
                pollData
                  ? "Add an optional message or note for your poll..."
                  : attachedMediaList.length > 0
                    ? "Add an optional caption for your media..."
                    : "Type your message here… (e.g: Happy birthday 🎉)"
              }
              rows={4}
              required={attachedMediaList.length === 0 && !pollData}
              className="w-full px-4 py-2.5 text-sm bg-transparent text-gray-900 dark:text-wa-dtext focus:outline-none resize-y min-h-[80px] custom-scroll"
            />

            {/* ── Single Item Direct Preview Card ── */}
            {attachedMediaList.length === 1 && (
              <div className="mx-3 mb-2.5 p-2 rounded-xl bg-emerald-50/90 dark:bg-wa-dpanel border border-emerald-200/90 dark:border-wa-dbdr flex items-center justify-between gap-3 shadow-xs animate-fade-in">
                <div className="flex items-center gap-2.5 min-w-0">
                  {attachedMediaList[0].preview ? (
                    <img
                      src={attachedMediaList[0].preview}
                      alt={attachedMediaList[0].name}
                      className="w-12 h-12 rounded-lg object-cover border border-emerald-200/80 dark:border-wa-dbdr shadow-xs shrink-0 bg-white dark:bg-black/20"
                    />
                  ) : (
                    <div className="w-12 h-12 rounded-lg bg-emerald-100 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800/60 flex items-center justify-center text-xl shrink-0">
                      {attachedMediaList[0].type === 'video' ? '🎥' : attachedMediaList[0].type === 'audio' ? '🎵' : '📎'}
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-200/80 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300">
                        {attachedMediaList[0].type === 'image' ? '📷 Image' : attachedMediaList[0].type === 'video' ? '🎥 Video' : attachedMediaList[0].type === 'audio' ? '🎵 Audio' : attachedMediaList[0].type === 'gif' ? '🎞️ GIF' : '🏷️ Sticker'}
                      </span>
                      {attachedMediaList[0].size && (
                        <span className="text-[10px] text-gray-500 dark:text-wa-dmuted font-medium">
                          {attachedMediaList[0].size}
                        </span>
                      )}
                    </div>
                    <p className="text-xs font-semibold text-gray-800 dark:text-wa-dtext truncate mt-0.5 max-w-[200px] sm:max-w-[320px]" title={attachedMediaList[0].name}>
                      {attachedMediaList[0].name}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {attachedMediaList[0].type === 'image' && (
                    <button
                      type="button"
                      onClick={() => handleOpenMediaEditor(attachedMediaList[0])}
                      className="px-2.5 py-1 rounded-lg text-xs font-bold text-purple-700 dark:text-purple-300 bg-purple-100/90 dark:bg-purple-950/60 hover:bg-purple-200 dark:hover:bg-purple-900/60 border border-purple-300/80 dark:border-purple-800/60 transition-colors flex items-center gap-1 cursor-pointer"
                      title="Edit photo with shapes, arrows, blur, stickers & text (Pro)"
                    >
                      <span>🎨</span>
                      <span>Edit</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleRemoveMediaItem(attachedMediaList[0].id)}
                    className="p-1.5 text-gray-400 hover:text-red-500 dark:text-wa-dmuted dark:hover:text-red-400 rounded-lg hover:bg-white dark:hover:bg-wa-dsurf transition-colors shrink-0"
                    title="Remove attachment"
                  >
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                    </svg>
                  </button>
                </div>
              </div>
            )}

            {/* ── Multiple Items: Folders UI ── */}
            {attachedMediaList.length > 1 && (
              <div className="mx-3 mb-2.5 p-3 rounded-2xl bg-gradient-to-r from-emerald-50/90 via-teal-50/60 to-slate-50/90 dark:from-wa-dpanel dark:via-wa-dpanel dark:to-wa-dsurf/40 border border-emerald-200/90 dark:border-wa-dbdr shadow-xs animate-fade-in">
                <div className="flex items-center justify-between gap-2 mb-2 pb-1.5 border-b border-emerald-100 dark:border-wa-dbdr/50">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-sm">📁</span>
                    <span className="text-xs font-bold text-slate-800 dark:text-wa-dtext truncate">
                      Attached Media ({attachedMediaList.length} files total)
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleRemoveAllMedia}
                    className="text-[11px] font-semibold text-rose-600 hover:text-rose-700 dark:text-rose-400 hover:underline shrink-0"
                  >
                    Clear All
                  </button>
                </div>

                {/* Folder Category Cards */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {/* Images Folder */}
                  {imagesList.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setActiveGalleryFolder('image')}
                      className="p-2.5 rounded-xl bg-white dark:bg-wa-dsurf border border-slate-200/90 dark:border-wa-dbdr/60 hover:border-wa-teal dark:hover:border-wa-green transition-all text-left group shadow-2xs hover:shadow-xs flex items-center justify-between"
                      title="Open Images Gallery"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-base">📷</span>
                          <span className="text-xs font-bold text-slate-900 dark:text-white truncate">Images</span>
                        </div>
                        <p className="text-[10px] text-slate-500 dark:text-wa-dmuted mt-0.5 font-medium">
                          {imagesList.length} {imagesList.length === 1 ? 'photo' : 'photos'}
                        </p>
                      </div>
                      <span className="text-[11px] text-emerald-600 dark:text-emerald-400 group-hover:translate-x-0.5 transition-transform font-bold">
                        ↗
                      </span>
                    </button>
                  )}

                  {/* Videos Folder */}
                  {videosList.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setActiveGalleryFolder('video')}
                      className="p-2.5 rounded-xl bg-white dark:bg-wa-dsurf border border-slate-200/90 dark:border-wa-dbdr/60 hover:border-wa-teal dark:hover:border-wa-green transition-all text-left group shadow-2xs hover:shadow-xs flex items-center justify-between"
                      title="Open Videos Gallery"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-base">🎥</span>
                          <span className="text-xs font-bold text-slate-900 dark:text-white truncate">Videos</span>
                        </div>
                        <p className="text-[10px] text-slate-500 dark:text-wa-dmuted mt-0.5 font-medium">
                          {videosList.length} {videosList.length === 1 ? 'video' : 'videos'}
                        </p>
                      </div>
                      <span className="text-[11px] text-emerald-600 dark:text-emerald-400 group-hover:translate-x-0.5 transition-transform font-bold">
                        ↗
                      </span>
                    </button>
                  )}

                  {/* Audio Folder */}
                  {audiosList.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setActiveGalleryFolder('audio')}
                      className="p-2.5 rounded-xl bg-white dark:bg-wa-dsurf border border-slate-200/90 dark:border-wa-dbdr/60 hover:border-wa-teal dark:hover:border-wa-green transition-all text-left group shadow-2xs hover:shadow-xs flex items-center justify-between"
                      title="Open Audio Files"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-base">🎵</span>
                          <span className="text-xs font-bold text-slate-900 dark:text-white truncate">Audio</span>
                        </div>
                        <p className="text-[10px] text-slate-500 dark:text-wa-dmuted mt-0.5 font-medium">
                          {audiosList.length} {audiosList.length === 1 ? 'track' : 'tracks'}
                        </p>
                      </div>
                      <span className="text-[11px] text-emerald-600 dark:text-emerald-400 group-hover:translate-x-0.5 transition-transform font-bold">
                        ↗
                      </span>
                    </button>
                  )}

                  {/* Documents Folder (Original MB) */}
                  {documentsList.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setActiveGalleryFolder('document')}
                      className="p-2.5 rounded-xl bg-white dark:bg-wa-dsurf border border-slate-200/90 dark:border-wa-dbdr/60 hover:border-violet-500 dark:hover:border-violet-400 transition-all text-left group shadow-2xs hover:shadow-xs flex items-center justify-between"
                      title="Open Documents (Original Quality)"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-base text-violet-500">📄</span>
                          <span className="text-xs font-bold text-slate-900 dark:text-white truncate">Documents</span>
                        </div>
                        <p className="text-[10px] text-violet-600 dark:text-violet-400 mt-0.5 font-medium">
                          {documentsList.length} {documentsList.length === 1 ? 'doc' : 'docs'} (Real MB)
                        </p>
                      </div>
                      <span className="text-[11px] text-violet-600 dark:text-violet-400 group-hover:translate-x-0.5 transition-transform font-bold">
                        ↗
                      </span>
                    </button>
                  )}

                  {/* Stickers & GIFs Folder */}
                  {stickersGifsList.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setActiveGalleryFolder('sticker_gif')}
                      className="p-2.5 rounded-xl bg-white dark:bg-wa-dsurf border border-slate-200/90 dark:border-wa-dbdr/60 hover:border-wa-teal dark:hover:border-wa-green transition-all text-left group shadow-2xs hover:shadow-xs flex items-center justify-between"
                      title="Open Stickers & GIFs Gallery"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-base">🏷️</span>
                          <span className="text-xs font-bold text-slate-900 dark:text-white truncate">Stickers & GIFs</span>
                        </div>
                        <p className="text-[10px] text-slate-500 dark:text-wa-dmuted mt-0.5 font-medium">
                          {stickersGifsList.length} items
                        </p>
                      </div>
                      <span className="text-[11px] text-emerald-600 dark:text-emerald-400 group-hover:translate-x-0.5 transition-transform font-bold">
                        ↗
                      </span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* ── WhatsApp Poll Preview Card ── */}
            {pollData && (
              <div className="mx-3 mb-2.5 p-3 rounded-2xl bg-emerald-50/90 dark:bg-[#1f2c34] border border-emerald-300/80 dark:border-emerald-600/40 shadow-xs animate-fade-in group">
                <div className="flex items-start justify-between gap-2.5">
                  <div
                    onClick={() => setShowPollModal(true)}
                    className="flex items-start gap-3 flex-1 cursor-pointer min-w-0"
                    title="Click to edit poll"
                  >
                    <div className="w-9 h-9 rounded-xl bg-emerald-500/10 dark:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0 mt-0.5">
                      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
                      </svg>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-200/80 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300">
                          📊 Poll
                        </span>
                        <span className="text-[11px] text-slate-500 dark:text-wa-dmuted font-medium">
                          {pollData.allowMultiple ? 'Multiple answers' : 'Single answer'}
                        </span>
                      </div>
                      <p className="text-sm font-bold text-slate-900 dark:text-slate-100 mt-1 line-clamp-2">
                        {pollData.question}
                      </p>
                      <div className="mt-2 space-y-1.5">
                        {pollData.options.map((opt, idx) => (
                          <div key={idx} className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                            <span className={`w-3.5 h-3.5 border border-slate-400 dark:border-slate-500 shrink-0 ${pollData.allowMultiple ? 'rounded-xs' : 'rounded-full'}`} />
                            <span className="truncate">{opt}</span>
                          </div>
                        ))}
                      </div>
                      <p className="mt-2 text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold group-hover:underline flex items-center gap-1">
                        <span>✏️</span> Tap here to edit question or options
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setPollData(null);
                      toast.success('Poll removed');
                    }}
                    className="p-1.5 text-slate-400 hover:text-red-500 dark:text-wa-dmuted dark:hover:text-red-400 rounded-lg hover:bg-white dark:hover:bg-wa-dsurf transition-colors shrink-0"
                    title="Remove Poll"
                  >
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                    </svg>
                  </button>
                </div>
              </div>
            )}

            {/* Toolbar under textarea */}
            <div className="flex flex-wrap items-center justify-between gap-1.5 px-2.5 sm:px-3 py-2 border-t border-slate-200/60 dark:border-wa-dbdr/50 bg-slate-50/50 dark:bg-wa-dpanel/50 transition-colors">
              <div className="flex items-center flex-wrap gap-1 sm:gap-1.5 min-w-0">
                {/* Emoji button */}
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setShowEmojiPicker(!showEmojiPicker)}
                    className="p-1.5 rounded-lg text-gray-400 hover:text-wa-teal dark:text-wa-dmuted dark:hover:text-wa-green hover:bg-gray-200 dark:hover:bg-wa-dsurf transition-colors"
                    title="Insert emoji"
                  >
                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M14.828 14.828a4 4 0 01-5.656 0M9 10h.01M15 10h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                  </button>

                  {/* Emoji Picker Popup */}
                  {showEmojiPicker && (
                    <div
                      ref={emojiPickerRef}
                      className="absolute left-0 mb-2 z-[90] shadow-2xl rounded-2xl overflow-hidden border border-slate-200 dark:border-wa-dbdr animate-fade-in"
                    >
                      <EmojiPicker
                        onEmojiClick={(emojiData) => {
                          if (emojiData && emojiData.emoji) {
                            handleInsertEmoji(emojiData.emoji);
                          }
                        }}
                        autoFocusSearch={false}
                        theme={dark ? Theme.DARK : Theme.LIGHT}
                        emojiStyle={EmojiStyle.APPLE}
                        searchPlaceHolder="Search emojis..."
                        lazyLoadEmojis={true}
                        width={typeof window !== 'undefined' && window.innerWidth < 420 ? 290 : 340}
                        height={380}
                        previewConfig={{
                          showPreview: false
                        }}
                      />
                    </div>
                  )}
                </div>

                {/* ── Attachment Pin, GIF & Sticker buttons (Visible ONLY for Starter & Pro plans) ── */}
                {!isFreePlan && (
                  <>
                    {/* Attachment Pin button with WhatsApp Web-Style Popup Menu */}
                    <div className="relative" ref={attachmentMenuRef}>
                      <button
                        type="button"
                        onClick={() => setShowAttachmentMenu(prev => !prev)}
                        className={`p-1.5 rounded-lg transition-colors cursor-pointer ${attachedMediaList.length > 0
                            ? 'text-wa-teal dark:text-wa-green bg-emerald-100/70 dark:bg-emerald-950/60 ring-1 ring-emerald-400/40'
                            : 'text-gray-400 hover:text-wa-teal dark:text-wa-dmuted dark:hover:text-wa-green hover:bg-gray-200 dark:hover:bg-wa-dsurf'
                          }`}
                        title="Attach Media or Document"
                      >
                        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M18.375 12.739l-7.693 7.693a4.5 4.5 0 01-6.364-6.364l10.94-10.94A3 3 0 1119.5 7.37l-9.878 9.878a1.5 1.5 0 01-2.122-2.122l8.82-8.82" />
                        </svg>
                      </button>

                      {/* WhatsApp Web-Style Attachment Popup Menu */}
                      {showAttachmentMenu && (
                        <div className="absolute left-0 bottom-full mb-3 z-[95] w-60 max-w-[calc(100vw-2.5rem)] bg-white dark:bg-[#1f2c34] border border-slate-200/90 dark:border-wa-dbdr rounded-2xl shadow-2xl p-1.5 overflow-hidden animate-fade-in backdrop-blur-md">
                          {/* 1. Document (Original Uncompressed Quality) */}
                          <button
                            type="button"
                            onClick={() => {
                              setShowAttachmentMenu(false);
                              documentInputRef.current?.click();
                            }}
                            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-slate-100 dark:hover:bg-[#111b21] transition-colors text-left group cursor-pointer"
                            title="Share original uncompressed files in real MB/GB"
                          >
                            <span className="w-8 h-8 rounded-full bg-violet-100 dark:bg-violet-950/60 flex items-center justify-center text-violet-600 dark:text-violet-400 shrink-0">
                              <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6zm1 7V3.5L18.5 8H15zM7 14h10v2H7v-2zm0 4h7v2H7v-2z" />
                              </svg>
                            </span>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <p className="text-xs font-bold text-slate-800 dark:text-slate-100">Document</p>
                                <span className="px-1.5 py-0.2 rounded text-[9px] font-extrabold bg-violet-100 dark:bg-violet-900/50 text-violet-700 dark:text-violet-300">PRO</span>
                              </div>
                              <p className="text-[10px] text-slate-400 dark:text-wa-dmuted truncate">Real MB / Original Quality</p>
                            </div>
                          </button>

                          {/* 2. Photos & videos */}
                          <button
                            type="button"
                            onClick={() => {
                              setShowAttachmentMenu(false);
                              photosVideosInputRef.current?.click();
                            }}
                            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-slate-100 dark:hover:bg-[#111b21] transition-colors text-left group cursor-pointer"
                            title="Share photos and video clips"
                          >
                            <span className="w-8 h-8 rounded-full bg-sky-100 dark:bg-sky-950/60 flex items-center justify-center text-sky-600 dark:text-sky-400 shrink-0">
                              <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                                <path d="M4 4h3l2-2h6l2 2h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zm8 3a5 5 0 1 0 0 10 5 5 0 0 0 0-10zm0 2a3 3 0 1 1 0 6 3 3 0 0 1 0-6z" />
                              </svg>
                            </span>
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-slate-800 dark:text-slate-100">Photos & videos</p>
                              <p className="text-[10px] text-slate-400 dark:text-wa-dmuted truncate">Images & Video clips</p>
                            </div>
                          </button>

                          {/* 3. Audio */}
                          <button
                            type="button"
                            onClick={() => {
                              setShowAttachmentMenu(false);
                              audioInputRef.current?.click();
                            }}
                            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-slate-100 dark:hover:bg-[#111b21] transition-colors text-left group cursor-pointer"
                            title="Share audio files & songs"
                          >
                            <span className="w-8 h-8 rounded-full bg-orange-100 dark:bg-orange-950/60 flex items-center justify-center text-orange-600 dark:text-orange-400 shrink-0">
                              <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                                <path d="M12 3a9 9 0 0 0-9 9v7a3 3 0 0 0 3 3h1a2 2 0 0 0 2-2v-5a2 2 0 0 0-2-2H5v-1a7 7 0 1 1 14 0v1h-2a2 2 0 0 0-2 2v5a2 2 0 0 0 2 2h1a3 3 0 0 0 3-3v-7a9 9 0 0 0-9-9z" />
                              </svg>
                            </span>
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-slate-800 dark:text-slate-100">Audio</p>
                              <p className="text-[10px] text-slate-400 dark:text-wa-dmuted truncate">Voice & Music</p>
                            </div>
                          </button>

                          {/* 4. All Media (Photos, Videos & Audio together) */}
                          <button
                            type="button"
                            onClick={() => {
                              setShowAttachmentMenu(false);
                              allMediaInputRef.current?.click();
                            }}
                            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-slate-100 dark:hover:bg-[#111b21] transition-colors text-left group cursor-pointer border-t border-slate-100 dark:border-wa-dbdr/40"
                            title="Select any photos, videos or audio together"
                          >
                            <span className="w-8 h-8 rounded-full bg-pink-100 dark:bg-pink-950/60 flex items-center justify-center text-pink-600 dark:text-pink-400 shrink-0">
                              <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                                <path d="M4 6H2v14c0 1.1.9 2 2 2h14v-2H4V6zm16-4H8c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm-1 9H9V9h10v2zm-4 4H9v-2h6v2zm4-8H9V5h10v2z" />
                              </svg>
                            </span>
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-slate-800 dark:text-slate-100">All Media</p>
                              <p className="text-[10px] text-slate-400 dark:text-wa-dmuted truncate">Photos, Videos & Audio</p>
                            </div>
                          </button>
                        </div>
                      )}
                    </div>

                    {/* GIF button */}
                    <button
                      type="button"
                      onClick={() => {
                        setMediaPickerTab('gif');
                        setShowMediaPicker(true);
                      }}
                      className={`p-1.5 rounded-lg transition-colors cursor-pointer ${attachedMediaList.some(m => m.type === 'gif')
                          ? 'text-violet-600 dark:text-violet-400 bg-violet-100/70 dark:bg-violet-950/60 ring-1 ring-violet-400/40'
                          : 'text-gray-400 hover:text-violet-500 dark:text-wa-dmuted dark:hover:text-violet-400 hover:bg-gray-200 dark:hover:bg-wa-dsurf'
                        }`}
                      title="Search & Attach WhatsApp GIF"
                    >
                      <WhatsAppGifIcon className="w-5 h-5" />
                    </button>

                    {/* Sticker button (WhatsApp folded corner icon) */}
                    <button
                      type="button"
                      onClick={() => {
                        setMediaPickerTab('sticker');
                        setShowMediaPicker(true);
                      }}
                      className={`p-1.5 rounded-lg transition-colors cursor-pointer ${attachedMediaList.some(m => m.type === 'sticker')
                          ? 'text-pink-600 dark:text-pink-400 bg-pink-100/70 dark:bg-pink-950/60 ring-1 ring-pink-400/40'
                          : 'text-gray-400 hover:text-pink-500 dark:text-wa-dmuted dark:hover:text-pink-400 hover:bg-gray-200 dark:hover:bg-wa-dsurf'
                        }`}
                      title="Search & Attach WhatsApp Sticker"
                    >
                      <WhatsAppStickerIcon className="w-5 h-5" />
                    </button>

                    {/* WhatsApp Poll button */}
                    <button
                      type="button"
                      onClick={() => setShowPollModal(true)}
                      className={`p-1.5 rounded-lg transition-colors cursor-pointer ${pollData
                          ? 'text-emerald-600 dark:text-emerald-400 bg-emerald-100/70 dark:bg-emerald-950/60 ring-1 ring-emerald-400/40'
                          : 'text-gray-400 hover:text-emerald-500 dark:text-wa-dmuted dark:hover:text-emerald-400 hover:bg-gray-200 dark:hover:bg-wa-dsurf'
                        }`}
                      title={pollData ? "Edit WhatsApp Poll" : "Create WhatsApp Poll"}
                    >
                      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
                      </svg>
                    </button>

                    {/* Smart Name Variable Pills (Starter & Pro) */}
                    <div className="flex items-center gap-1 sm:gap-1.5 ml-0.5 sm:ml-1 border-l border-slate-200 dark:border-wa-dbdr pl-1.5 sm:pl-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setMessage(prev => prev + (prev && !prev.endsWith(' ') ? ' ' : '') + '{Name}');
                          toast.success('Added {Name} variable!');
                        }}
                        className="px-1.5 sm:px-2 py-0.5 rounded-md text-[10px] sm:text-[11px] font-bold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        title="Auto-replaces with each recipient's actual name"
                      >
                        + {'{Name}'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMessage(prev => prev + (prev && !prev.endsWith(' ') ? ' ' : '') + '{FirstName}');
                          toast.success('Added {FirstName} variable!');
                        }}
                        className="px-1.5 sm:px-2 py-0.5 rounded-md text-[10px] sm:text-[11px] font-bold bg-teal-50 dark:bg-teal-950/40 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-800/60 hover:bg-teal-100 dark:hover:bg-teal-900/40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        title="Auto-replaces with recipient's first name"
                      >
                        + {'{FirstName}'}
                      </button>
                    </div>

                    {/* Dedicated hidden file inputs */}
                    <input
                      ref={documentInputRef}
                      type="file"
                      multiple
                      accept="*/*"
                      className="hidden"
                      onChange={(e) => handleAttachmentFileInput(e, 'document')}
                    />
                    <input
                      ref={photosVideosInputRef}
                      type="file"
                      multiple
                      accept="image/*,video/mp4,video/3gpp,video/quicktime,video/webm"
                      className="hidden"
                      onChange={(e) => handleAttachmentFileInput(e, 'photo_video')}
                    />
                    <input
                      ref={audioInputRef}
                      type="file"
                      multiple
                      accept="audio/*"
                      className="hidden"
                      onChange={(e) => handleAttachmentFileInput(e, 'audio')}
                    />
                    <input
                      ref={allMediaInputRef}
                      type="file"
                      multiple
                      accept="image/*,video/mp4,video/3gpp,video/quicktime,video/webm,audio/*"
                      className="hidden"
                      onChange={(e) => handleAttachmentFileInput(e, 'all')}
                    />
                    <input
                      ref={attachmentInputRef}
                      type="file"
                      multiple
                      accept="image/*,video/mp4,video/3gpp,video/quicktime,video/webm,audio/*,.pdf,.doc,.docx,.txt"
                      className="hidden"
                      onChange={(e) => handleAttachmentFileInput(e, 'all')}
                    />
                    <input
                      ref={stickerInputRef}
                      type="file"
                      multiple
                      accept="image/webp,image/png,image/jpeg,image/svg+xml"
                      className="hidden"
                      onChange={handleStickerFileInput}
                    />
                    <input
                      ref={gifInputRef}
                      type="file"
                      multiple
                      accept="image/gif,video/mp4"
                      className="hidden"
                      onChange={handleGifFileInput}
                    />
                  </>
                )}
              </div>
              <p className="text-[10px] sm:text-[11px] text-gray-400 dark:text-wa-dmuted shrink-0 font-medium">
                {message.length} chars
              </p>
            </div>
          </div>
        </div>

        {/* ── Date & Time ───────────────────────────────────────────────── */}
        <div>
          <label className="block text-sm font-semibold text-slate-800 dark:text-wa-dtext mb-2">
            Scheduled Date & Time
          </label>
          <DateTimePicker
            value={scheduledAt}
            onChange={handleDateChange}
            min={minTime}
            timeConfirmed={timeConfirmed}
            setTimeConfirmed={setTimeConfirmed}
            timeZone={selectedTimeZone}
            onTimeZoneChange={setSelectedTimeZone}
          />
        </div>

        {/* ── Quota Exhausted Warning ───────────────────────────────────── */}
        {quota && !quota.isUnlimited && quota.plan !== 'pro' && typeof quota.remaining === 'number' && quota.remaining <= 0 && (
          <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 flex items-center gap-2.5 text-xs text-rose-800 dark:text-rose-300">
            <span className="text-base shrink-0">🚫</span>
            <div className="flex-1">
              <span className="font-bold">Monthly Quota Exhausted:</span> You have reached your limit of {quota.monthlyLimit} scheduled messages for {quota.monthName || 'this month'}. Quota resets on {quota.resetsOnFormatted}.
            </div>
          </div>
        )}

        {/* ── Submit ────────────────────────────────────────────────────── */}
        {(() => {
          const scheduledDateObj = scheduledAt ? new Date(scheduledAt.replace(' ', 'T')) : null;
          const isScheduledInFuture = Boolean(scheduledDateObj && !isNaN(scheduledDateObj.getTime()) && scheduledDateObj.getTime() > Date.now());
          const hasValidRecipient = recipients.length > 0 || Boolean(phone.trim());
          const hasValidContent = Boolean(message.trim() || attachedMediaList.length > 0 || pollData);
          const canConnect = isConnected;
          const isQuotaExhausted = Boolean(!editingMessageId && quota && !quota.isUnlimited && quota.plan !== 'pro' && typeof quota.remaining === 'number' && quota.remaining <= 0);

          const isSubmitDisabled = loading ||
            !canConnect ||
            isQuotaExhausted ||
            !hasValidRecipient ||
            !hasValidContent ||
            (!timeConfirmed && !isScheduledInFuture);

          const isReady = !isSubmitDisabled;

          return editingMessageId ? (
            <div className="flex flex-col sm:flex-row items-center gap-3 w-full">
              <button
                type="button"
                onClick={handleCancelEdit}
                disabled={loading}
                className="w-full sm:w-1/3 py-3 px-4 rounded-xl text-sm font-semibold border border-slate-300 dark:border-wa-dbdr text-slate-700 dark:text-wa-dtext bg-slate-100 hover:bg-slate-200 dark:bg-wa-dsurf dark:hover:bg-slate-700 transition-all cursor-pointer text-center"
              >
                ✕ Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitDisabled}
                className={`w-full sm:w-2/3 font-semibold py-3 rounded-xl text-sm shadow-sm flex items-center justify-center gap-2 transition-colors
                  ${isReady
                    ? 'bg-wa-green hover:bg-wa-teal text-white cursor-pointer active:scale-[0.99]'
                    : 'bg-gray-200 dark:bg-wa-dsurf text-gray-400 dark:text-wa-dmuted cursor-not-allowed border dark:border-wa-dbdr'}`}
              >
                {loading && (
                  <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                )}
                {loading ? 'Rescheduling…' : '📅 Reschedule Message'}
              </button>
            </div>
          ) : (
            <button
              type="submit"
              disabled={isSubmitDisabled}
              className={`w-full font-semibold py-3 rounded-xl text-sm shadow-sm flex items-center justify-center gap-2 transition-colors
                ${isReady
                  ? 'bg-wa-green hover:bg-wa-teal text-white cursor-pointer active:scale-[0.99]'
                  : 'bg-gray-200 dark:bg-wa-dsurf text-gray-400 dark:text-wa-dmuted cursor-not-allowed border dark:border-wa-dbdr'}`}
            >
              {loading && (
                <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
              )}
              {loading ? (
                'Scheduling…'
              ) : isQuotaExhausted ? (
                '🚫 Monthly Limit Reached'
              ) : !canConnect ? (
                '⚠️ Connect WhatsApp First'
              ) : !hasValidRecipient ? (
                '📱 Add at Least One Recipient'
              ) : !hasValidContent ? (
                '✍️ Enter Message, Poll, or Attach Media'
              ) : (!timeConfirmed && !isScheduledInFuture) ? (
                '⏰ Pick a Future Date & Time'
              ) : recipients.length > 1 ? (
                `📅 Schedule to ${recipients.length} Recipients`
              ) : (
                '📅 Schedule Message'
              )}
            </button>
          );
        })()}
      </form>

      {/* WhatsApp GIF & Sticker Picker Modal (outside <form> to prevent accidental submission) */}
      <GifStickerPickerModal
        isOpen={showMediaPicker}
        initialTab={mediaPickerTab}
        onClose={() => setShowMediaPicker(false)}
        onSelectMedia={(media) => {
          handleAddSingleMedia(media);
        }}
        customStickerInputRef={stickerInputRef}
        customGifInputRef={gifInputRef}
      />

      {/* In-Page Phone Gallery Modal for Folders */}
      <MediaGalleryModal
        isOpen={activeGalleryFolder !== null}
        onClose={() => setActiveGalleryFolder(null)}
        title={
          activeGalleryFolder === 'image'
            ? '📷 Photos & Images Gallery'
            : activeGalleryFolder === 'video'
              ? '🎥 Videos Gallery'
              : activeGalleryFolder === 'audio'
                ? '🎵 Audio Files'
                : activeGalleryFolder === 'document'
                  ? '📄 Documents (Original Uncompressed Quality)'
                  : '🏷️ Stickers & GIFs'
        }
        category={activeGalleryFolder || 'all'}
        items={
          activeGalleryFolder === 'image'
            ? imagesList
            : activeGalleryFolder === 'video'
              ? videosList
              : activeGalleryFolder === 'audio'
                ? audiosList
                : activeGalleryFolder === 'document'
                  ? documentsList
                  : stickersGifsList
        }
        onRemoveItem={handleRemoveMediaItem}
        onClearCategory={() => handleClearCategory(activeGalleryFolder)}
        onEditItem={handleOpenMediaEditor}
        onAddMore={() => {
          if (activeGalleryFolder === 'document') {
            documentInputRef.current?.click();
          } else if (activeGalleryFolder === 'image' || activeGalleryFolder === 'video') {
            photosVideosInputRef.current?.click();
          } else if (activeGalleryFolder === 'audio') {
            audioInputRef.current?.click();
          } else {
            setShowMediaPicker(true);
          }
        }}
      />

      {/* WhatsApp Poll Creator Modal */}
      <PollModal
        isOpen={showPollModal}
        onClose={() => setShowPollModal(false)}
        initialData={pollData}
        onSave={(newPoll) => {
          setPollData(newPoll);
          toast.success(pollData ? 'Poll updated!' : 'WhatsApp Poll attached!');
        }}
      />

      {/* Smart Media & Photo Editor Modal (Pro) */}
      {editingMediaItem && (
        <MediaEditorModal
          isOpen={Boolean(editingMediaItem)}
          onClose={() => setEditingMediaItem(null)}
          mediaItem={editingMediaItem}
          onSave={handleSaveEditedMedia}
          plan={quota?.plan || 'free'}
          onUpgrade={onViewQuota}
        />
      )}
      {showImportModal && (
        <ContactsImportModal
          onClose={() => setShowImportModal(false)}
          onImported={() => {
            // setSuggestions([]);
            setShowSuggestions(false);
            loadContactsList(true);
          }}
        />
      )}

      {/* Sliding Contacts Directory Drawer */}
      {showDirectory && (
        <div className="fixed inset-0 z-50 flex justify-end overflow-hidden">
          {/* Backdrop overlay */}
          <div className="absolute inset-0 bg-black/40 backdrop-blur-xs transition-opacity" onClick={() => setShowDirectory(false)} />

          {/* Drawer Panel */}
          <div className="relative w-full max-w-sm sm:max-w-md h-full bg-white dark:bg-wa-dpanel shadow-2xl border-l border-slate-200 dark:border-wa-dbdr flex flex-col z-10 animate-slide-in">
            {/* Drawer Header */}
            <div className="px-5 py-4 border-b border-slate-200 dark:border-wa-dbdr flex items-center justify-between bg-emerald-600 dark:bg-wa-dpanel text-white">
              <div>
                <h3 className="font-semibold text-white dark:text-wa-dtext flex items-center gap-1.5 text-base">
                  👥 Contacts Directory
                  <span className="text-xs px-2 py-0.5 bg-white/20 text-white dark:bg-wa-green/20 dark:text-wa-green rounded-full font-bold">
                    {contactsList.all?.length || 0}
                  </span>
                </h3>
                <p className="text-[11px] text-emerald-100/90 dark:text-wa-dmuted mt-0.5">Click contacts to add them as recipients (up to 5 personal + 2 groups)</p>
              </div>
              <button type="button" onClick={() => setShowDirectory(false)} className="btn-close text-[18px]">
                ✕
              </button>
            </div>

            {/* Syncing status indicator in directory */}
            {isSyncing ? (
              <div className="bg-blue-50 dark:bg-blue-950/20 px-5 py-3 border-b border-blue-100/50 dark:border-wa-dbdr/30 flex flex-col gap-1.5 text-xs text-blue-700 dark:text-blue-300 font-medium">
                <div className="flex items-center gap-2 font-semibold text-blue-800 dark:text-blue-300 animate-pulse">
                  <span className="w-3.5 h-3.5 border-2 border-blue-500 border-t-transparent rounded-full animate-spin flex-shrink-0" />
                  <span>Syncing contacts in progress...</span>
                </div>
                <p className="text-gray-500 dark:text-wa-dmuted pl-5">
                  Loaded <strong>{contactsList.all?.length || 0}</strong> contacts in batches. Names are populating progressively.
                </p>
              </div>
            ) : (
              <div className="bg-slate-50 dark:bg-wa-dsurf/30 px-1 py-2.5 border-b border-slate-100 dark:border-wa-dbdr/30 text-xs text-gray-500 dark:text-wa-dmuted">
                💡 Missing contacts? Sync via Google or [import a CSV/VCF file (optional)] below.
              </div>
            )}

            {/* Google Sync & Import Action Bar */}
            <div className="px-4 py-2 border-b border-slate-100 dark:border-wa-dbdr/30 bg-slate-50 dark:bg-wa-dsurf/10 flex items-center justify-between">
              {/* Linked Accounts List */}
              <div className="flex-1 min-w-0">
                {linkedEmails.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5 items-center">
                    {linkedEmails.map(email => (
                      <span key={email} className="inline-flex items-center gap-1 text-[9px] bg-emerald-50 dark:bg-emerald-950/20 text-emerald-600 dark:text-emerald-400 font-semibold px-2 py-0.5 rounded-full border border-emerald-100/50 shrink-0">
                        <span>📧</span> {email}
                        <button
                          type="button"
                          onClick={() => handleDisconnectGmail(email)}
                          className="btn-close p-0.5 text-[9px] hover:bg-red-500/20 text-red-500 ml-0.5 shrink-0"
                          title="Disconnect Gmail Account"
                        >
                          ✕
                        </button>
                      </span>
                    ))}
                    <span className="text-[9px] text-gray-400 dark:text-wa-dmuted font-medium ml-1">
                      ({linkedEmails.length}/{allowedGoogleLimit} linked{isGoogleLimitReached ? ' • Limit reached' : ''})
                    </span>
                  </div>
                ) : (
                  <div className="text-[10px] text-gray-400 dark:text-wa-dmuted font-medium italic">
                    No Gmail linked (Max {allowedGoogleLimit} for {isFreePlan ? 'Free Plan' : 'Pro Plan'}).
                  </div>
                )}
              </div>

              {/* Settings Dropdown Wrapper */}
              <div className="relative shrink-0 ml-2" ref={dropdownRef}>
                <button
                  type="button"
                  onClick={() => setShowSettingsDropdown(prev => !prev)}
                  className="w-8 h-8 rounded-full flex items-center justify-center bg-white dark:bg-wa-dsurf border border-slate-200 dark:border-wa-dbdr hover:bg-slate-50 dark:hover:bg-wa-dbdr/50 text-gray-600 dark:text-wa-dtext shadow-xs transition-all focus:outline-none"
                  title="Directory Settings & Sync"
                >
                  ⚙️
                </button>

                {showSettingsDropdown && (
                  <div className="absolute right-0 mt-1 w-56 bg-white dark:bg-wa-dpanel border border-gray-200 dark:border-wa-dbdr rounded-xl shadow-xl z-50 p-2 space-y-1.5 animate-fade-in">
                    <button
                      type="button"
                      onClick={() => {
                        setShowSettingsDropdown(false);
                        handleGoogleSync();
                      }}
                      disabled={isGoogleLimitReached}
                      className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-left text-xs font-semibold rounded-lg transition-colors ${isGoogleLimitReached
                          ? 'text-gray-400 dark:text-wa-dmuted bg-gray-50/70 dark:bg-wa-dsurf/40 cursor-not-allowed opacity-60'
                          : 'text-gray-700 dark:text-wa-dtext hover:bg-slate-50 dark:hover:bg-wa-dsurf'
                        }`}
                      title={
                        isGoogleLimitReached
                          ? (isFreePlan
                            ? 'Free plan allows 1 Google Account. Disconnect current account or upgrade to add another.'
                            : 'Maximum 2 Google Accounts reached. Disconnect one to add another.')
                          : 'Sync Google Contacts'
                      }
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24">
                          <path
                            fill="#EA4335"
                            d="M5.266 9.765A7.077 7.077 0 0 1 12 4.909c1.69 0 3.218.6 4.418 1.582L19.91 3C17.782 1.145 15.055 0 12 0 7.355 0 3.39 2.673 1.473 6.564l3.793 3.201z"
                          />
                          <path
                            fill="#4285F4"
                            d="M23.49 12.275c0-.827-.074-1.624-.21-2.395H12v4.51h6.46c-.279 1.481-1.116 2.733-2.37 3.582l3.69 2.861c2.16-1.993 3.71-4.916 3.71-8.558z"
                          />
                          <path
                            fill="#FBBC05"
                            d="M5.266 14.235L1.473 17.44C3.39 21.327 7.355 24 12 24c3.055 0 5.782-1.01 7.782-2.736l-3.69-2.861c-1.108.74-2.527 1.182-4.092 1.182-4.136 0-7.627-2.79-8.877-6.545-.078-.235-.138-.477-.184-.725l.027.02z"
                          />
                          <path
                            fill="#34A853"
                            d="M12 4.909c2.455 0 4.218 1.055 5.164 1.945l3.855-3.855C18.673 1.018 15.655 0 12 0 7.355 0 3.39 2.673 1.473 6.564l3.793 3.201C6.518 6.018 9.073 4.909 12 4.909z"
                          />
                        </svg>
                        <span className="truncate">Sync Google Contacts</span>
                      </div>
                      {isGoogleLimitReached && (
                        <span className="shrink-0 text-[9px] font-bold text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 px-1.5 py-0.5 rounded-full border border-amber-200 dark:border-amber-800/40">
                          {isFreePlan ? '1/1 (Upgrade)' : '2/2 (Max)'}
                        </span>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setShowSettingsDropdown(false);
                        setShowImportModal(true);
                      }}
                      className="w-full flex items-center gap-2 px-3 py-2 text-left text-xs font-semibold text-gray-700 dark:text-wa-dtext hover:bg-slate-50 dark:hover:bg-wa-dsurf rounded-lg transition-colors"
                    >
                      <span className="text-sm shrink-0">📥</span>
                      Import CSV / VCF File
                    </button>

                    <div className="border-t border-gray-100 dark:border-wa-dbdr my-1"></div>

                    <div className="group/syncbtn relative w-full">
                      <button
                        type="button"
                        disabled={manualSyncing || isSyncing}
                        onClick={handleSyncGroups}
                        className="w-full flex items-center gap-2 px-3 py-2 text-left text-xs font-semibold text-emerald-600 dark:text-wa-green hover:bg-emerald-50 dark:hover:bg-wa-dsurf disabled:opacity-50 rounded-lg transition-colors"
                      >
                        {manualSyncing ? (
                          <span className="w-3.5 h-3.5 border-2 border-emerald-600 border-t-transparent rounded-full animate-spin shrink-0" />
                        ) : (
                          <svg className="w-3.5 h-3.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0l3.181 3.183a8.25 8.25 0 0013.803-3.7M4.031 9.865a8.25 8.25 0 0113.803-3.7l3.181 3.182m0-4.991v4.99" />
                          </svg>
                        )}
                        {manualSyncing ? 'Syncing Groups...' : 'Sync Groups'}
                      </button>
                      <div className="absolute left-3 top-6 mr-2 hidden group-hover/syncbtn:block px-2 py-1 bg-white text-black text-[10px] rounded-sm shadow-xl text-center z-50 pointer-events-none border-2 border-slate-500">
                        Group sync takes up to 30 seconds.
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Search Input */}
            <div className="p-4 pb-2 bg-slate-50/20 dark:bg-transparent">
              <div className="relative">
                <input
                  id="directory-search-input"
                  name="directorySearch"
                  aria-label="Search by name or number"
                  type="text"
                  value={directorySearch}
                  onChange={e => setDirectorySearch(e.target.value)}
                  placeholder="Search by name or number…"
                  className="w-full border border-slate-200 dark:border-wa-dbdr rounded-xl pl-9 pr-4 py-2 text-sm bg-white dark:bg-wa-dsurf text-gray-900 dark:text-wa-dtext focus:outline-none focus:ring-2 focus:ring-wa-teal/40 focus:border-wa-teal transition-all"
                />
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm">🔍</span>
                {directorySearch && (
                  <button type="button" onClick={() => setDirectorySearch('')} className="absolute right-2 top-1/2 -translate-y-1/2 btn-close p-1 text-xs">
                    ✕
                  </button>
                )}
              </div>
            </div>

            {/* Tabs inside directory */}
            <div className="px-4 pb-3 flex gap-1.5 border-b border-slate-100 dark:border-wa-dbdr/40 bg-slate-50/20 dark:bg-transparent">
              <button
                type="button"
                onClick={() => setDirectoryTab('all')}
                className={`flex-1 py-1.5 text-xs font-semibold rounded-lg transition-colors ${directoryTab === 'all' ? 'bg-wa-teal text-white' : 'bg-slate-100 dark:bg-wa-dsurf text-gray-600 dark:text-wa-dmuted hover:bg-slate-200/70 dark:hover:bg-wa-dbdr/50'}`}
              >
                All ({contactsList.all?.length || 0})
              </button>
              <button
                type="button"
                onClick={() => setDirectoryTab('personal')}
                className={`flex-1 py-1.5 text-xs font-semibold rounded-lg transition-colors ${directoryTab === 'personal' ? 'bg-wa-teal text-white' : 'bg-slate-100 dark:bg-wa-dsurf text-gray-600 dark:text-wa-dmuted hover:bg-slate-200/70 dark:hover:bg-wa-dbdr/50'}`}
              >
                Personal ({contactsList.personal?.length || 0})
              </button>
              <button
                type="button"
                onClick={() => setDirectoryTab('group')}
                className={`flex-1 py-1.5 text-xs font-semibold rounded-lg transition-colors ${directoryTab === 'group' ? 'bg-wa-teal text-white' : 'bg-slate-100 dark:bg-wa-dsurf text-gray-600 dark:text-wa-dmuted hover:bg-slate-200/70 dark:hover:bg-wa-dbdr/50'}`}
              >
                Groups ({contactsList.groups?.length || 0})
              </button>
            </div>

            {/* Scrollable list */}
            <div className="flex-1 overflow-y-auto custom-scroll divide-y divide-slate-100 dark:divide-wa-dbdr/40 p-2">
              {loadingContacts ? (
                <div className="flex flex-col items-center justify-center py-16 gap-3 text-gray-400 dark:text-wa-dmuted">
                  <span className="w-6 h-6 border-2 border-wa-teal border-t-transparent rounded-full animate-spin" />
                  <p className="text-xs">Loading contacts directory…</p>
                </div>
              ) : filteredContacts.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-16 text-gray-400 dark:text-wa-dmuted gap-2">
                  <span className="text-2xl">👥</span>
                  <p className="text-xs">{directorySearch ? 'No matching contacts found' : 'No contacts saved yet.'}</p>
                </div>
              ) : (
                filteredContacts.map((c) => {
                  const isGroup = Boolean(c.type === 'group' || c.isGroup || c.is_group || String(c.phone || '').endsWith('@g.us'));
                  const contactNameDisplay = c.name || (isGroup ? c.phone : `+${c.phone}`);
                  const hasName = Boolean(c.name);

                  // Simple source pill styling
                  const isVcf = c.source === 'import_vcf';
                  const isCsv = c.source === 'import_csv';
                  const isLive = c.source === 'live_lookup' || c.source === 'whatsapp';
                  const isGroupSource = c.source === 'group_sync' || isGroup;
                  const badgeCls = isVcf
                    ? 'bg-blue-50 dark:bg-blue-950/20 text-blue-600 border border-blue-100/50'
                    : isCsv
                      ? 'bg-indigo-50 dark:bg-indigo-950/20 text-indigo-600 border border-indigo-100/50'
                      : isLive
                        ? 'bg-emerald-50 dark:bg-emerald-950/20 text-emerald-600 border border-emerald-100/50'
                        : isGroupSource
                          ? 'bg-purple-50 dark:bg-purple-950/20 text-purple-600 border border-purple-100/50'
                          : 'bg-slate-50 dark:bg-wa-dsurf text-gray-600';

                  const sourceLabel = isVcf
                    ? 'VCF Import'
                    : isCsv
                      ? 'CSV Import'
                      : isLive
                        ? 'WhatsApp Live'
                        : isGroupSource
                          ? 'Group Sync'
                          : c.source || 'WhatsApp';

                  const rawTarget = isGroup ? (c.phone || c.jid) : (c.phone || '').replace(/\D/g, '');
                  const isSelected = recipients.some(r => r.phone === rawTarget);

                  return (
                    <button
                      key={c.phone + '-' + c.jid}
                      type="button"
                      onClick={() => handleSelectContactFromDirectory(c)}
                      className={`w-full text-left px-4 py-3.5 rounded-xl flex items-center justify-between gap-3 transition-all group border-b ${isSelected
                          ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/40'
                          : 'hover:bg-emerald-500/5 dark:hover:bg-emerald-500/10 border-slate-100/50 dark:border-wa-dbdr/20'
                        }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {/* Initial/Avatar */}
                        <div className={`w-10 h-10 rounded-full flex items-center justify-center font-bold text-sm shrink-0 border ${isSelected
                            ? 'bg-emerald-500 text-white border-emerald-600'
                            : 'bg-emerald-500/10 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/20'
                          }`}>
                          {isSelected ? '✓' : (hasName ? c.name.charAt(0).toUpperCase() : '#')}
                        </div>
                        <div className="min-w-0">
                          <p className={`text-sm font-semibold truncate ${isSelected ? 'text-emerald-800 dark:text-emerald-300' : hasName ? 'text-gray-800 dark:text-wa-dtext' : 'text-gray-500 dark:text-wa-dmuted font-mono'}`}>
                            {contactNameDisplay}
                          </p>
                          <p className="text-xs text-gray-400 dark:text-wa-dmuted font-mono truncate">
                            {String(c.phone || '').endsWith('@g.us') ? c.phone : `+${c.phone}`}
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-col items-end gap-1.5 shrink-0">
                        <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full capitalize ${badgeCls}`}>
                          {sourceLabel}
                        </span>
                        {isSelected ? (
                          <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-bold flex items-center gap-0.5">
                            Added ✓
                          </span>
                        ) : (
                          <span className="text-[10px] text-wa-teal dark:text-wa-green opacity-0 group-hover:opacity-100 transition-opacity font-semibold flex items-center gap-0.5">
                            + Add ➔
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
