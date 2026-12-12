import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';

const STEPS = [
  {
    step: '01',
    title: 'Scan QR Code to Connect',
    description: 'Open WhatsApp on your mobile phone, navigate to Linked Devices, and scan the QR code to pair instant local API access.',
    icon: '📱',
    color: 'from-emerald-500 to-teal-600'
  },
  {
    step: '02',
    title: 'Choose Recipients & Compose',
    description: 'Select contacts directly from your synced Google Contacts, enter mobile numbers, or upload a bulk CSV broadcast list.',
    icon: '✍️',
    color: 'from-teal-600 to-emerald-400'
  },
  {
    step: '03',
    title: 'Set Time & Auto-Deliver',
    description: 'Pick your preferred date, time, and frequency. Sit back while the app dispatches queued messages automatically on schedule.',
    icon: '🚀',
    color: 'from-emerald-400 to-wa-green'
  }
];

const VIDEO_GUIDES = {
  hi: {
    full: {
      id: 'UGSiTNL-f2I',
      badge: 'FULL DEMO • HINDI',
      title: 'Complete Walkthrough: Login, Free Scheduling & Plan Upgrade',
      subtitle: 'Watch the complete flow from login and WhatsApp connect to upgrading plans and scheduling messages.'
    },
    part1: {
      id: '6VE9ZUdqdvk',
      badge: 'PART 1 • HINDI',
      title: 'Login, WA Connect & Free Schedule'
    },
    part2: {
      id: 'aJCMh5zwc18',
      badge: 'PART 2 • HINDI',
      title: 'Plan Upgrade & Paid Scheduling'
    }
  },
  en: {
    full: {
      id: 'xLWWA32TNJY',
      badge: 'FULL DEMO • ENGLISH',
      title: 'Complete Walkthrough: Login, Free Scheduling & Plan Upgrade',
      subtitle: 'Watch the complete flow from login and WhatsApp connect to upgrading plans and scheduling messages.'
    },
    part1: {
      id: '6VE9ZUdqdvk',
      badge: 'PART 1 • HINDI AUDIO',
      title: 'Login, WA Connect & Free Schedule'
    },
    part2: {
      id: 'aJCMh5zwc18',
      badge: 'PART 2 • HINDI AUDIO',
      title: 'Plan Upgrade & Paid Scheduling'
    }
  }
};

function VideoCard({ video, isMain = false, onOpenModal }) {
  if (!isMain) {
    return (
      <div
        role="button"
        tabIndex={0}
        onClick={() => onOpenModal?.(video)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onOpenModal?.(video);
          }
        }}
        className="group bg-white/90 dark:bg-[#0e1519] backdrop-blur-md rounded-2xl border border-slate-200/90 dark:border-wa-dbdr hover:border-emerald-500/60 dark:hover:border-emerald-500/50 shadow-md hover:shadow-xl transition-all duration-300 overflow-hidden flex flex-col h-full cursor-pointer text-left"
      >
        <div className="relative w-full aspect-video bg-slate-950 shrink-0 overflow-hidden">
          <img
            src={`https://i.ytimg.com/vi/${video.id}/maxresdefault.jpg`}
            onError={(e) => {
              if (!e.currentTarget.dataset.fallback) {
                e.currentTarget.dataset.fallback = '1';
                e.currentTarget.src = `https://i.ytimg.com/vi/${video.id}/hqdefault.jpg`;
              }
            }}
            alt={video.title}
            loading="lazy"
            className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
          />
          <div className="absolute inset-0 bg-black/30 group-hover:bg-black/45 transition-colors flex items-center justify-center">
            <div className="w-12 h-12 rounded-full bg-emerald-500/95 group-hover:bg-emerald-400 text-white flex items-center justify-center shadow-lg shadow-emerald-500/40 group-hover:scale-110 transition-all">
              <svg viewBox="0 0 24 24" className="w-5 h-5 fill-current ml-0.5" aria-hidden="true">
                <path d="M8 5v14l11-7z" />
              </svg>
            </div>
          </div>
          <span className="absolute top-2 right-2 px-2 py-0.5 rounded-md bg-black/70 text-[10px] font-bold text-white backdrop-blur-xs border border-white/15">
            ⛶ Big View
          </span>
        </div>

        <div className="px-3 py-2 flex-1 justify-center flex flex-col gap-1">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-wider bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 dark:bg-emerald-500/15 border border-emerald-500/25">
              {video.badge}
            </span>
            <a
              href={`https://youtu.be/${video.id}`}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="text-[10px] font-semibold text-slate-500 hover:text-emerald-600 dark:text-wa-dmuted dark:hover:text-emerald-400 transition-colors shrink-0"
            >
              YouTube ↗
            </a>
          </div>

          <h3 className="text-[11px] sm:text-xs line-clamp-1 font-bold text-slate-900 dark:text-white leading-snug group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors">
            {video.title}
          </h3>
        </div>
      </div>
    );
  }

  return (
    <div
      className="bg-white/90 dark:bg-[#0e1519] backdrop-blur-md rounded-2xl border border-slate-200/90 dark:border-wa-dbdr shadow-md hover:shadow-xl transition-all duration-300 overflow-hidden flex flex-col h-full ring-1 ring-emerald-500/20"
    >
      <div className="relative w-full aspect-video bg-slate-950 shrink-0">
        <iframe
          key={video.id}
          src={`https://www.youtube.com/embed/${video.id}?rel=0`}
          title={video.title}
          loading="lazy"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          allowFullScreen
          className="absolute inset-0 w-full h-full border-0"
        />
      </div>

      <div className="p-4 flex-1 justify-between flex flex-col gap-1">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-wider bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 dark:bg-emerald-500/15 border border-emerald-500/25">
            {video.badge}
          </span>
          <a
            href={`https://youtu.be/${video.id}`}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[10px] font-semibold text-slate-500 hover:text-emerald-600 dark:text-wa-dmuted dark:hover:text-emerald-400 transition-colors shrink-0"
          >
            YouTube ↗
          </a>
        </div>

        <div>
          <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white leading-snug">
            {video.title}
          </h3>
          {video.subtitle && (
            <p className="mt-1 text-xs text-slate-600 dark:text-wa-dmuted leading-relaxed line-clamp-2">
              {video.subtitle}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

export default function HowItWorksSection({ onGetStarted }) {
  const [videoLang, setVideoLang] = useState('hi');
  const [activeModalVideo, setActiveModalVideo] = useState(null);
  const activeGuide = VIDEO_GUIDES[videoLang] || VIDEO_GUIDES.hi;

  useEffect(() => {
    if (!activeModalVideo) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setActiveModalVideo(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeModalVideo]);

  return (
    <section id="how-it-works" className="w-screen relative left-1/2 right-1/2 -ml-[50vw] -mr-[50vw] py-12 sm:py-16 bg-slate-50/40 dark:bg-wa-dsurf/30 backdrop-blur-[2px] border-y border-slate-200/60 dark:border-wa-dbdr/60">
      <div className="max-w-6xl mx-auto px-4 sm:px-6">

        {/* Section Header */}
        <div className="text-center max-w-3xl mx-auto mb-12 sm:mb-16">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 dark:bg-emerald-500/20 border border-emerald-500/20 mb-3 backdrop-blur-sm">
            <span>⚡ 3 Easy Steps</span>
          </div>
          <h2 className="text-3xl sm:text-4xl font-extrabold text-slate-900 dark:text-white tracking-tight">
            How WA Scheduler <span className="bg-gradient-to-r from-wa-teal to-emerald-500 bg-clip-text text-transparent dark:from-emerald-400 dark:to-wa-green">Works</span>
          </h2>
          <p className="mt-3 text-base text-slate-600 dark:text-wa-dmuted">
            Get up and running in under 2 minutes. No technical expertise or complex API setup needed.
          </p>
        </div>

        {/* Steps Grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-8 relative">

          {/* Connector Line for Desktop */}
          <div className="hidden md:block absolute top-1/2 left-1/6 right-1/6 h-0.5 bg-gradient-to-r from-emerald-500/20 via-wa-teal/40 to-emerald-500/20 -translate-y-6 z-0" />

          {STEPS.map((stepItem, idx) => (
            <div
              key={idx}
              className="bg-white/80 dark:bg-[#0e1519] backdrop-blur-md rounded-2xl p-6 sm:p-8 border border-slate-200 dark:border-wa-dbdr shadow-md hover:shadow-xl transition-all duration-300 relative z-10 flex flex-col justify-between group"
            >
              <div>
                <div className="flex items-center justify-between mb-6">
                  <span className={`w-12 h-12 rounded-2xl bg-gradient-to-br ${stepItem.color} text-white flex items-center justify-center font-black text-lg shadow-md group-hover:scale-110 transition-transform`}>
                    {stepItem.step}
                  </span>
                  <span className="text-3xl">{stepItem.icon}</span>
                </div>

                <h3 className="text-xl font-bold text-slate-900 dark:text-white mb-2">
                  {stepItem.title}
                </h3>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-wa-dmuted leading-relaxed">
                  {stepItem.description}
                </p>
              </div>

              <div className="mt-6 pt-4 border-t border-slate-100 dark:border-wa-dbdr/60 flex items-center justify-between text-xs text-slate-400 dark:text-wa-dmuted">
                <span className="font-semibold text-emerald-600 dark:text-emerald-400">Step {idx + 1} of 3</span>
                <span>Fast Setup</span>
              </div>
            </div>
          ))}
        </div>

        {/* Interactive Video Walkthrough Showcase (Left: Full Video, Right: Part 1 + Part 2 Stacked Equal Height) */}
        <div className="mt-12 max-w-[70rem] mx-auto">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 mb-4">
            <h3 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white tracking-tight">
              🎬 Watch <span className="bg-gradient-to-r from-wa-teal to-emerald-500 bg-clip-text text-transparent dark:from-emerald-400 dark:to-wa-green">Video Demo</span>
            </h3>

            {/* Language Toggle Pill */}
            <div
              className="inline-flex items-center p-1 rounded-xl bg-white/90 dark:bg-[#0e1519] border border-slate-200 dark:border-wa-dbdr shadow-sm"
              role="tablist"
              aria-label="Demo video language"
            >
              <button
                type="button"
                role="tab"
                aria-selected={videoLang === 'hi'}
                onClick={() => setVideoLang('hi')}
                className={`px-4 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  videoLang === 'hi'
                    ? 'bg-gradient-to-r from-wa-teal to-emerald-500 text-white shadow-sm shadow-emerald-500/25'
                    : 'text-slate-600 dark:text-wa-dmuted hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Hindi
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={videoLang === 'en'}
                onClick={() => setVideoLang('en')}
                className={`px-4 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  videoLang === 'en'
                    ? 'bg-gradient-to-r from-wa-teal to-emerald-500 text-white shadow-sm shadow-emerald-500/25'
                    : 'text-slate-600 dark:text-wa-dmuted hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                English
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
            {/* Left: Full Demo Video */}
            <div className="lg:col-span-8">
              <VideoCard video={activeGuide.full} isMain />
            </div>

            {/* Right: Part 1 (Top) + Part 2 (Bottom) matching Left height — click opens big modal */}
            <div className="lg:col-span-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 lg:grid-rows-2 gap-4">
              <VideoCard video={activeGuide.part1} onOpenModal={setActiveModalVideo} />
              <VideoCard video={activeGuide.part2} onOpenModal={setActiveModalVideo} />
            </div>
          </div>
        </div>

        {/* Big Video Modal for Part 1 / Part 2 */}
        {activeModalVideo && createPortal(
          <div
            className="fixed inset-0 z-[9999] m-0 flex items-center justify-center p-3 sm:p-6 bg-[#00000090] backdrop-blur-md animate-fade-in"
            onClick={() => setActiveModalVideo(null)}
          >
            <div
              className="max-w-4xl w-full bg-slate-950 border border-slate-700/80 rounded-3xl overflow-hidden flex flex-col"
              style={{ boxShadow: '0 0 100px -12px rgb(255 255 255 / 25%)' }}
              onClick={(e) => e.stopPropagation()}
            >
              {/* Modal Top Bar with Close Cross Button */}
              <div className="px-4 sm:px-5 py-3 bg-slate-900/95 border-b border-slate-800 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="shrink-0 inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                    {activeModalVideo.badge}
                  </span>
                  <h4 className="text-xs sm:text-sm font-bold text-white truncate">
                    {activeModalVideo.title}
                  </h4>
                </div>

                <button
                  type="button"
                  onClick={() => setActiveModalVideo(null)}
                  className="shrink-0 w-8 h-8 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white flex items-center justify-center text-sm font-bold transition-colors cursor-pointer"
                  aria-label="Close video"
                  title="Close"
                >
                  ✕
                </button>
              </div>

              {/* Big 16:9 Video Player */}
              <div className="relative w-full aspect-video bg-black">
                <iframe
                  key={activeModalVideo.id}
                  src={`https://www.youtube.com/embed/${activeModalVideo.id}?autoplay=1&rel=0`}
                  title={activeModalVideo.title}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                  allowFullScreen
                  className="absolute inset-0 w-full h-full border-0"
                />
              </div>
            </div>
          </div>,
          document.body
        )}

        {/* CTA Button */}
        <div className="mt-12 text-center">
          <button
            onClick={onGetStarted}
            className="inline-flex items-center gap-2 px-8 py-3.5 rounded-xl font-bold text-sm text-white bg-gradient-to-r from-wa-teal to-emerald-500 dark:from-emerald-500 dark:to-wa-teal hover:from-emerald-600 hover:to-wa-teal shadow-lg shadow-emerald-500/25 dark:shadow-emerald-500/30 border border-emerald-400/20 dark:border-emerald-400/40 transition-all duration-300 transform hover:scale-[1.02] hover:-translate-y-0.5 focus:outline-none tracking-wider"
          >
            <span>Start Step 1: Connect WhatsApp Now</span>
            <span>→</span>
          </button>
        </div>

      </div>
    </section>
  );
}
