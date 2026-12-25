import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Activity,
  AlertCircle,
  ArrowRight,
  Building2,
  ChevronDown,
  Droplet,
  Heart,
  Map as MapIcon,
  Search,
  ShieldCheck,
  TrendingUp,
  Lock,
  Radio,
} from 'lucide-react';
import { dataService } from '../lib/dataService';
import { isSupabaseConfigured } from '../lib/supabase';
import type { BloodGroup } from '../types';

const BLOOD_GROUPS: BloodGroup[] = ['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'];

export const LandingPage: React.FC = () => {
  const navigate = useNavigate();
  const [selectedGroup, setSelectedGroup] = useState<BloodGroup>('O-');
  const [searchCity, setSearchCity] = useState('Hyderabad');
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  const requests = dataService.getRequests();
  const orgs = dataService.getOrganizations();
  const donors = dataService.getDonors();
  const stock = dataService.getStock();

  const activeRequests = requests.filter(
    (r) => !['fulfilled', 'cancelled', 'expired'].includes(r.status)
  );
  const verifiedHospitals = orgs.filter(
    (o) => o.type === 'hospital' && o.verification_status === 'verified'
  ).length;
  const verifiedBloodBanks = orgs.filter(
    (o) => o.type === 'blood_bank' && o.verification_status === 'verified'
  ).length;
  const availableUnits = stock
    .filter((b) => b.status === 'available')
    .reduce((sum, b) => sum + b.units_available, 0);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    navigate(
      `/find-blood?group=${encodeURIComponent(selectedGroup)}&city=${encodeURIComponent(searchCity)}`
    );
  };

  const faqs = [
    {
      q: 'How does BloodLink verify emergency blood requests?',
      a: 'Patient and caregiver submissions are reviewed by authorized hospital staff before wide donor outreach is triggered. This prevents false alarms, duplicates, and misuse.',
    },
    {
      q: 'Are donor addresses and contact details exposed on the public map?',
      a: 'No. Exact donor home coordinates and contact numbers are never exposed publicly. Opted-in donors appear only as approximate consent-based zones (~1 km offset), and Row-Level Security blocks anonymous access to personal profiles.',
    },
    {
      q: 'Can AI override clinical blood compatibility?',
      a: 'Never. ABO/Rh blood group compatibility and minimum recovery intervals (for example, 56 days for Whole Blood) are enforced as hard non-overridable filters prior to ranking candidates. On-site medical screening is always required before donation.',
    },
    {
      q: 'How are driving routes calculated on the map?',
      a: 'When you enable location services and request directions, BloodLink queries OSRM for real OpenStreetMap road geometry, driving distance, and estimated travel time. Straight-line distances are never presented as driving routes.',
    },
  ];

  return (
    <div className="space-y-16 pb-20">
      {/* Command-Center Hero */}
      <section className="relative bg-[#0B1120] text-white ops-grid-bg border-b border-slate-800 overflow-hidden">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 lg:py-24">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
            <div className="lg:col-span-7 space-y-6">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-red-500/15 border border-red-500/40 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-red-400">
                  <Radio className="h-3.5 w-3.5 animate-pulse" /> BloodLink 2.0 Command Center
                </span>
                {!isSupabaseConfigured && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 border border-amber-500/40 px-2.5 py-1 text-[10px] font-semibold text-amber-300">
                    Sandbox Demo Data
                  </span>
                )}
              </div>

              <h1 className="text-4xl sm:text-5xl lg:text-6xl font-extrabold tracking-tight leading-[1.08]">
                Emergency Blood Coordination,{' '}
                <span className="text-red-500">Engineered for Speed.</span>
              </h1>

              <p className="text-base sm:text-lg text-slate-300 max-w-2xl leading-relaxed">
                Unifying voluntary donors, patients, verified hospitals, and accredited blood banks on a single real-time geospatial command platform with strict clinical safety and explainable AI matching.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Link
                  to="/command-center"
                  className="inline-flex items-center gap-2 rounded-xl bg-[#C62828] hover:bg-red-700 px-5 py-3 text-sm font-bold text-white shadow-lg shadow-red-900/30 transition-colors"
                >
                  <Activity className="h-4 w-4" /> Open Command Center
                </Link>
                <Link
                  to="/map"
                  className="inline-flex items-center gap-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 px-5 py-3 text-sm font-semibold text-white transition-colors"
                >
                  <MapIcon className="h-4 w-4 text-blue-400" /> Live Vector Map
                </Link>
                <Link
                  to="/auth/register"
                  className="inline-flex items-center gap-1.5 px-3 py-3 text-sm font-semibold text-emerald-400 hover:text-emerald-300"
                >
                  Register as Donor <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            </div>

            {/* Emergency Search Card */}
            <div className="lg:col-span-5">
              <div className="rounded-2xl border border-slate-700/80 bg-slate-900/90 backdrop-blur-md p-6 shadow-2xl space-y-5">
                <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                  <div>
                    <h2 className="text-base font-bold text-white">Emergency Blood Search</h2>
                    <p className="text-xs text-slate-400">Check nearby blood banks &amp; active requests</p>
                  </div>
                  <AlertCircle className="h-5 w-5 text-red-500" />
                </div>

                <form onSubmit={handleSearch} className="space-y-4">
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                      Required Blood Group
                    </label>
                    <select
                      value={selectedGroup}
                      onChange={(e) => setSelectedGroup(e.target.value as BloodGroup)}
                      className="w-full rounded-lg border border-slate-700 bg-slate-800 px-3 py-2.5 text-sm font-semibold text-white focus:border-red-500"
                    >
                      {BLOOD_GROUPS.map((bg) => (
                        <option key={bg} value={bg}>
                          {bg} {bg === 'O-' ? '(Universal RBC Donor)' : bg === 'AB+' ? '(Universal Plasma)' : ''}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                      City or Region
                    </label>
                    <input
                      type="text"
                      value={searchCity}
                      onChange={(e) => setSearchCity(e.target.value)}
                      placeholder="Hyderabad, Vijayawada, Visakhapatnam..."
                      className="w-full rounded-lg border border-slate-700 bg-slate-800 px-3 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-red-500"
                    />
                  </div>

                  <button
                    type="submit"
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#C62828] hover:bg-red-700 py-3 text-sm font-bold text-white transition-colors"
                  >
                    <Search className="h-4 w-4" /> Search Available Supply
                  </button>
                </form>

                <div className="pt-2 border-t border-slate-800 flex items-center justify-between text-xs">
                  <span className="text-slate-400">Hospital or caregiver in crisis?</span>
                  <Link to="/patient/new-request" className="font-bold text-red-400 hover:underline">
                    Create SOS Request →
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Live Records KPI Strip (No fabricated numbers) */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 -mt-10 relative z-10">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            { label: 'Active Emergency Requests', value: activeRequests.length, color: 'text-red-600 dark:text-red-400' },
            { label: 'Verified Hospitals', value: verifiedHospitals, color: 'text-blue-600 dark:text-blue-400' },
            { label: 'Accredited Blood Banks', value: verifiedBloodBanks, color: 'text-purple-600 dark:text-purple-400' },
            { label: 'Usable Units / Consented Donors', value: `${availableUnits} / ${donors.length}`, color: 'text-emerald-600 dark:text-emerald-400' },
          ].map((item) => (
            <div key={item.label} className="ops-panel p-5 shadow-lg">
              <div className={`text-2xl sm:text-3xl font-black tabular-nums ${item.color}`}>
                {item.value}
              </div>
              <div className="text-xs font-medium text-slate-600 dark:text-slate-400 mt-1">
                {item.label}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Core Operational Modules */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
          <div>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white">
              Operational Capabilities
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
              Built for hospitals, blood banks, voluntary donors, and emergency coordinators.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            {
              title: 'Live Vector Map',
              desc: 'MapLibre GL + OpenFreeMap light/dark street maps, clustering, and real OSRM driving routes.',
              to: '/map',
              icon: MapIcon,
              color: 'text-blue-500 bg-blue-500/10',
            },
            {
              title: 'Verified Blood Banks',
              desc: 'Directory of accredited blood centers with component-level stock and licensing metadata.',
              to: '/blood-banks',
              icon: Building2,
              color: 'text-purple-500 bg-purple-500/10',
            },
            {
              title: 'AI Demand Forecast',
              desc: 'Ridge regression time-series forecasting with confidence intervals and shortage warnings.',
              to: '/forecast',
              icon: TrendingUp,
              color: 'text-amber-500 bg-amber-500/10',
            },
            {
              title: 'Donor Portal',
              desc: 'Manage availability, donation cooldown eligibility, travel radius, and emergency alerts.',
              to: '/donor/dashboard',
              icon: Heart,
              color: 'text-emerald-500 bg-emerald-500/10',
            },
          ].map((card) => {
            const Icon = card.icon;
            return (
              <Link
                key={card.title}
                to={card.to}
                className="ops-panel p-5 hover:border-slate-400 dark:hover:border-slate-600 transition-colors flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  <div className={`h-10 w-10 rounded-xl flex items-center justify-center ${card.color}`}>
                    <Icon className="h-5 w-5" />
                  </div>
                  <h3 className="font-bold text-slate-900 dark:text-white">{card.title}</h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">{card.desc}</p>
                </div>
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#C62828] dark:text-red-400">
                  Explore <ArrowRight className="h-3.5 w-3.5" />
                </span>
              </Link>
            );
          })}
        </div>
      </section>

      {/* How It Works */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
        <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white">
          How BloodLink Coordinates Emergencies
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          {[
            { step: '01', title: 'Request & Intake', desc: 'Patients or hospitals submit blood group, component, urgency, and hospital location.' },
            { step: '02', title: 'Clinical Verification', desc: 'Hospital staff validate requests before mobilizing donors or reserving stock.' },
            { step: '03', title: 'Safe Matching', desc: 'Hard ABO/Rh rules, consent, and cooldown intervals filter donors before AI ranking.' },
            { step: '04', title: 'Reserve & Fulfil', desc: 'Atomic PostgreSQL row locks prevent double-allocation during blood bank reservation.' },
          ].map((item) => (
            <div key={item.step} className="ops-panel p-5 space-y-2">
              <span className="text-xs font-black text-red-600 dark:text-red-400 tracking-widest">
                STEP {item.step}
              </span>
              <h3 className="font-bold text-slate-900 dark:text-white">{item.title}</h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">{item.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Trust & Safety */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="ops-panel p-6 sm:p-8 grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="space-y-2">
            <ShieldCheck className="h-6 w-6 text-emerald-500" />
            <h3 className="font-bold text-slate-900 dark:text-white">Non-Overridable Clinical Rules</h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Transfusion compatibility and recovery windows are enforced strictly before any scoring model runs.
            </p>
          </div>
          <div className="space-y-2">
            <Lock className="h-6 w-6 text-blue-500" />
            <h3 className="font-bold text-slate-900 dark:text-white">Row-Level Security &amp; Privacy</h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Anonymous access to personal profiles and exact donor coordinates is denied via PostgreSQL RLS and hardened Edge Functions.
            </p>
          </div>
          <div className="space-y-2">
            <Droplet className="h-6 w-6 text-red-500" />
            <h3 className="font-bold text-slate-900 dark:text-white">Atomic Stock Integrity</h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Inventory reservations use <code className="text-[11px]">SELECT ... FOR UPDATE</code> locks to eliminate race conditions and negative stock.
            </p>
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-4">
        <h2 className="text-2xl font-extrabold text-slate-900 dark:text-white text-center">
          Frequently Asked Questions
        </h2>
        <div className="space-y-2.5">
          {faqs.map((faq, idx) => (
            <div key={faq.q} className="ops-panel overflow-hidden">
              <button
                type="button"
                onClick={() => setOpenFaq(openFaq === idx ? null : idx)}
                className="w-full flex items-center justify-between px-5 py-4 text-left text-sm font-semibold text-slate-900 dark:text-white"
              >
                <span>{faq.q}</span>
                <ChevronDown
                  className={`h-4 w-4 text-slate-400 transition-transform ${
                    openFaq === idx ? 'rotate-180' : ''
                  }`}
                />
              </button>
              {openFaq === idx && (
                <div className="px-5 pb-4 text-xs text-slate-600 dark:text-slate-400 leading-relaxed border-t border-slate-100 dark:border-slate-800 pt-3">
                  {faq.a}
                </div>
              )}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
