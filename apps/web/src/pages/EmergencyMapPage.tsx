import React from 'react';
import { Link } from 'react-router-dom';
import {
  Map as MapIcon,
  ShieldCheck,
  AlertCircle,
  Building2,
  Heart,
  Droplet,
  Radio,
} from 'lucide-react';
import { MapLibreCommandMap } from '../components/maps/MapLibreCommandMap';
import { isSupabaseConfigured } from '../lib/supabase';
import { dataService } from '../lib/dataService';

export const EmergencyMapPage: React.FC = () => {
  const requests = dataService
    .getRequests()
    .filter((r) => !['fulfilled', 'cancelled', 'expired'].includes(r.status));
  const organizations = dataService.getOrganizations();
  const donors = dataService
    .getDonors()
    .filter((d) => d.is_available && d.consent_share_approx_location);

  const hospitalsCount = organizations.filter((o) => o.type === 'hospital').length;
  const bloodBanksCount = organizations.filter((o) => o.type === 'blood_bank').length;

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5">
      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <div className="flex flex-wrap items-center gap-2 mb-1">
            <span className="inline-flex items-center gap-1 bg-[#C62828] text-white px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider">
              <MapIcon className="h-3 w-3" /> MapLibre GL Vector Grid
            </span>
            <span
              className={`inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded ${
                isSupabaseConfigured
                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                  : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
              }`}
            >
              <Radio className="h-3 w-3" />
              {isSupabaseConfigured ? 'Live Supabase Data' : 'Sandbox Demo Data'}
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">
            Geospatial Emergency Blood Grid
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1 max-w-2xl">
            Real OpenStreetMap / OpenFreeMap vector street maps with switchable light &amp; dark styles,
            marker clustering, radius filtering, and real OSRM road routing.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <Link
            to="/command-center"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            Command Center
          </Link>
          <Link
            to="/patient/new-request"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#C62828] hover:bg-red-700 text-white text-xs font-bold shadow-md shadow-red-900/20"
          >
            <AlertCircle className="h-3.5 w-3.5" />
            Create Emergency SOS
          </Link>
        </div>
      </div>

      {/* Live Telemetry Bar */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="ops-panel p-3.5 flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
            <Building2 className="h-4 w-4" />
          </div>
          <div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">Hospitals</div>
            <div className="text-lg font-extrabold text-slate-900 dark:text-white">{hospitalsCount}</div>
          </div>
        </div>

        <div className="ops-panel p-3.5 flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-purple-50 dark:bg-purple-950/60 text-purple-600 dark:text-purple-400 flex items-center justify-center shrink-0">
            <Droplet className="h-4 w-4" />
          </div>
          <div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">Blood Banks</div>
            <div className="text-lg font-extrabold text-purple-700 dark:text-purple-400">{bloodBanksCount}</div>
          </div>
        </div>

        <div className="ops-panel p-3.5 flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-red-50 dark:bg-red-950/60 text-red-600 dark:text-red-400 flex items-center justify-center shrink-0">
            <AlertCircle className="h-4 w-4" />
          </div>
          <div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">Active Requests</div>
            <div className="text-lg font-extrabold text-red-600 dark:text-red-400">{requests.length}</div>
          </div>
        </div>

        <div className="ops-panel p-3.5 flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
            <Heart className="h-4 w-4" />
          </div>
          <div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">Consented Donors</div>
            <div className="text-lg font-extrabold text-emerald-700 dark:text-emerald-400">{donors.length}</div>
          </div>
        </div>
      </div>

      {/* Real MapLibre GL JS Vector Map */}
      <MapLibreCommandMap className="h-[640px] w-full" />

      {/* Privacy & Attribution Notice */}
      <div className="ops-panel p-4 flex flex-col sm:flex-row items-start gap-3 text-xs text-slate-600 dark:text-slate-400">
        <ShieldCheck className="h-5 w-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
        <div className="space-y-0.5">
          <strong className="block text-slate-900 dark:text-white font-semibold">
            Privacy-Safe Geospatial &amp; Routing Guarantee
          </strong>
          <p>
            Exact donor home addresses and coordinates are never exposed publicly. Green markers represent approximate consent-based areas (~1 km offset). Driving directions use real OpenStreetMap road geometry via OSRM and never substitute straight-line distance as a driving route.
          </p>
        </div>
      </div>
    </div>
  );
};
