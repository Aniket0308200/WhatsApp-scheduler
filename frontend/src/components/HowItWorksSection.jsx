import React, { useState } from 'react';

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
      subtitle: 'Watch the entire flow end-to-end from account login to scheduling messages and upgrading your plan.'
    },
    part1: {
      id: '6VE9ZUdqdvk',
      badge: 'PART 1 • HINDI',
      title: 'Login, WhatsApp Connect & Free Message Scheduling',
      subtitle: 'How to sign in, pair your WhatsApp account, and schedule your first free message.'
    },
    part2: {
      id: 'aJCMh5zwc18',
      badge: 'PART 2 • HINDI',
      title: 'How to Buy a Plan & Schedule Advanced Messages',
      subtitle: 'Step-by-step guide to upgrading your plan and scheduling media, bulk, and paid features.'
    }
  },
  en: {
    full: {
      id: 'xLWWA32TNJY',
      badge: 'FULL DEMO • ENGLISH',
      title: 'Complete Walkthrough: Login, Free Scheduling & Plan Upgrade',
      subtitle: 'Watch the entire flow end-to-end from account login to scheduling messages and upgrading your plan.'
    },
    part1: {
      id: '6VE9ZUdqdvk',
      badge: 'PART 1 • HINDI AUDIO',
      title: 'Login, WhatsApp Connect & Free Message Scheduling',
      subtitle: 'How to sign in, pair your WhatsApp account, and schedule your first free message (English version coming soon).'
    },
    part2: {
      id: 'aJCMh5zwc18',
      badge: 'PART 2 • HINDI AUDIO',
      title: 'How to Buy a Plan & Schedule Advanced Messages',
      subtitle: 'Step-by-step guide to upgrading your plan and scheduling paid features (English version coming soon).'
    }
  }
};

function VideoCard({ video, isMain = false }) {
  return (
    <div
      className={`bg-white/90 dark:bg-[#0e1519] backdrop-blur-md rounded-2xl border border-slate-200/90 dark:border-wa-dbdr shadow-md hover:shadow-xl transition-all duration-300 overflow-hidden flex flex-col ${
        isMain ? 'ring-1 ring-emerald-500/20' : ''
      }`}
    >
      <div className="relative w-full aspect-video bg-slate-950">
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

      <div className="p-4 sm:p-5 flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 dark:bg-emerald-500/15 border border-emerald-500/25">
            {video.badge}
          </span>
          <a
            href={`https://youtu.be/${video.id}`}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[11px] font-semibold text-slate-500 hover:text-emerald-600 dark:text-wa-dmuted dark:hover:text-emerald-400 transition-colors"
          >
            Watch on YouTube ↗
          </a>
        </div>
        <h3 className={`${isMain ? 'text-base sm:text-lg' : 'text-sm sm:text-base'} font-bold text-slate-900 dark:text-white leading-snug`}>
          {video.title}
        </h3>
        <p className="text-xs text-slate-600 dark:text-wa-dmuted leading-relaxed">
          {video.subtitle}
        </p>
      </div>
    </div>
  );
}

export default function HowItWorksSection({ onGetStarted }) {
  const [videoLang, setVideoLang] = useState('hi');
  const activeGuide = VIDEO_GUIDES[videoLang] || VIDEO_GUIDES.hi;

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

        {/* Interactive Video Walkthrough Showcase (Hindi / English Toggle) */}
        <div className="mt-14 sm:mt-16 max-w-5xl mx-auto">
          <div className="text-center space-y-3 mb-6">
            <h3 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">
              🎬 Watch Step-by-Step <span className="bg-gradient-to-r from-wa-teal to-emerald-500 bg-clip-text text-transparent dark:from-emerald-400 dark:to-wa-green">Video Demo</span>
            </h3>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-wa-dmuted">
              Choose your preferred language to watch the full demo or quick step-by-step parts.
            </p>

            {/* Centered Language Toggle Pill */}
            <div className="pt-1 flex justify-center">
              <div
                className="inline-flex items-center p-1 rounded-2xl bg-white/90 dark:bg-[#0e1519] border border-slate-200 dark:border-wa-dbdr shadow-sm"
                role="tablist"
                aria-label="Demo video language"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={videoLang === 'hi'}
                  onClick={() => setVideoLang('hi')}
                  className={`px-5 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer ${
                    videoLang === 'hi'
                      ? 'bg-gradient-to-r from-wa-teal to-emerald-500 text-white shadow-md shadow-emerald-500/25'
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
                  className={`px-5 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer ${
                    videoLang === 'en'
                      ? 'bg-gradient-to-r from-wa-teal to-emerald-500 text-white shadow-md shadow-emerald-500/25'
                      : 'text-slate-600 dark:text-wa-dmuted hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  English
                </button>
              </div>
            </div>
          </div>

          <div className="space-y-5">
            {/* Full Video Card */}
            <VideoCard video={activeGuide.full} isMain />

            {/* Part 1 & Part 2 Side-by-Side */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <VideoCard video={activeGuide.part1} />
              <VideoCard video={activeGuide.part2} />
            </div>
          </div>
        </div>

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
