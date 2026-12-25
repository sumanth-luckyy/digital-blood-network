import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  Building2,
  CheckCircle2,
  Download,
  Droplet,
  Heart,
  Radio,
  ArrowUpRight,
  Clock,
} from 'lucide-react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Legend,
} from 'recharts';
import { MapLibreCommandMap } from '../components/maps/MapLibreCommandMap';
import { dataService, subscribeToDataChanges } from '../lib/dataService';
import { isSupabaseConfigured } from '../lib/supabase';
import { downloadCsv } from '../lib/exportCsv';
import { useToast } from '../context/ToastContext';
import type { BloodGroup } from '../types';

const BLOOD_GROUPS: BloodGroup[] = ['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'];
const STATUS_COLORS = ['#DC2626', '#2563EB', '#F59E0B', '#10B981', '#64748B', '#7C3AED'];

export const CommandCenterPage: React.FC = () => {
  const { showToast } = useToast();
  const [refreshTick, setRefreshTick] = useState(0);
  const [bloodFilter, setBloodFilter] = useState<BloodGroup | 'ALL'>('ALL');
  const [timeWindow, setTimeWindow] = useState<'all' | '24h' | '7d' | '30d'>('all');

  useEffect(() => {
    return subscribeToDataChanges(() => setRefreshTick((t) => t + 1));
  }, []);

  const { requests, stock, donors, orgs, matches, auditLogs } = useMemo(
    () => ({
      requests: dataService.getRequests(),
      stock: dataService.getStock(),
      donors: dataService.getDonors(),
      orgs: dataService.getOrganizations(),
      matches: dataService.getMatches(),
      auditLogs: dataService.getAuditLogs(),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [refreshTick]
  );

  const filteredRequests = useMemo(() => {
    const now = Date.now();
    const maxAgeMs =
      timeWindow === '24h'
        ? 86400 * 1000
        : timeWindow === '7d'
        ? 7 * 86400 * 1000
        : timeWindow === '30d'
        ? 30 * 86400 * 1000
        : Infinity;

    return requests.filter((r) => {
      if (bloodFilter !== 'ALL' && r.blood_group !== bloodFilter) return false;
      if (maxAgeMs !== Infinity) {
        const age = now - new Date(r.created_at).getTime();
        if (age > maxAgeMs) return false;
      }
      return true;
    });
  }, [requests, bloodFilter, timeWindow]);

  const activeRequests = filteredRequests.filter(
    (r) => !['fulfilled', 'cancelled', 'expired'].includes(r.status)
  );
  const fulfilledRequests = filteredRequests.filter((r) => r.status === 'fulfilled');
  const criticalShortages = stock.filter(
    (b) => b.status === 'available' && b.units_available <= 3
  );
  const expiringSoonBatches = useMemo(() => {
    const now = Date.now();
    const sevenDaysMs = 7 * 86400 * 1000;
    return stock
      .filter((b) => {
        if (b.status !== 'available' || !b.expiry_date) return false;
        const expiry = new Date(b.expiry_date).getTime();
        return !Number.isNaN(expiry) && expiry >= now - 86400 * 1000 && expiry - now <= sevenDaysMs;
      })
      .sort((a, b) => new Date(a.expiry_date).getTime() - new Date(b.expiry_date).getTime());
  }, [stock]);
  const availableUnitsTotal = stock
    .filter((b) => b.status === 'available' && (bloodFilter === 'ALL' || b.blood_group === bloodFilter))
    .reduce((sum, b) => sum + b.units_available, 0);
  const availableDonorsCount = donors.filter(
    (d) => d.is_available && (bloodFilter === 'ALL' || d.blood_group === bloodFilter)
  ).length;
  const verifiedHospitalsCount = orgs.filter(
    (o) => o.type === 'hospital' && o.verification_status === 'verified'
  ).length;

  const bloodGroupChartData = useMemo(
    () =>
      BLOOD_GROUPS.map((bg) => ({
        group: bg,
        stock: stock
          .filter((b) => b.blood_group === bg && b.status === 'available')
          .reduce((s, b) => s + b.units_available, 0),
        demand: requests
          .filter((r) => r.blood_group === bg && !['cancelled', 'expired'].includes(r.status))
          .reduce((s, r) => s + r.units_needed, 0),
      })),
    [stock, requests]
  );

  const statusDistribution = useMemo(() => {
    const map = new Map<string, number>();
    filteredRequests.forEach((r) => {
      map.set(r.status, (map.get(r.status) || 0) + 1);
    });
    return Array.from(map.entries()).map(([name, value]) => ({
      name: name.replace(/_/g, ' '),
      value,
    }));
  }, [filteredRequests]);

  const handleExport = () => {
    downloadCsv(
      `bloodlink-command-report-${new Date().toISOString().slice(0, 10)}.csv`,
      filteredRequests.map((r) => ({
        request_code: r.request_code,
        blood_group: r.blood_group,
        component: r.blood_component,
        units_needed: r.units_needed,
        units_fulfilled: r.units_fulfilled,
        urgency: r.urgency,
        status: r.status,
        hospital: r.hospital_name,
        city: r.city,
        created_at: r.created_at,
      }))
    );
    showToast('success', 'Report exported', `${filteredRequests.length} request records written to CSV.`);
  };

  const kpis = [
    {
      label: 'Active Emergencies',
      value: activeRequests.length,
      icon: Activity,
      tone: 'text-red-500 bg-red-500/10 border-red-500/20',
      to: '/hospital/requests',
    },
    {
      label: 'Critical Shortages',
      value: criticalShortages.length,
      icon: AlertTriangle,
      tone: 'text-amber-500 bg-amber-500/10 border-amber-500/20',
      to: '/blood-bank/inventory',
    },
    {
      label: 'Available Donors',
      value: availableDonorsCount,
      icon: Heart,
      tone: 'text-emerald-500 bg-emerald-500/10 border-emerald-500/20',
      to: '/hospital/donors',
    },
    {
      label: 'Verified Hospitals',
      value: verifiedHospitalsCount,
      icon: Building2,
      tone: 'text-blue-500 bg-blue-500/10 border-blue-500/20',
      to: '/blood-banks',
    },
    {
      label: 'Usable Units',
      value: availableUnitsTotal,
      icon: Droplet,
      tone: 'text-purple-500 bg-purple-500/10 border-purple-500/20',
      to: '/blood-bank/inventory',
    },
    {
      label: 'Fulfilled Requests',
      value: fulfilledRequests.length,
      icon: CheckCircle2,
      tone: 'text-emerald-500 bg-emerald-500/10 border-emerald-500/20',
      to: '/analytics',
    },
  ];

  return (
    <div className="max-w-[1480px] mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      {/* Header Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <div className="flex flex-wrap items-center gap-2 mb-1">
            <span className="inline-flex items-center gap-1.5 rounded bg-[#C62828] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
              <Radio className="h-3 w-3 animate-pulse" /> Operations Center
            </span>
            <span
              className={`text-[10px] font-semibold px-2 py-0.5 rounded ${
                isSupabaseConfigured
                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                  : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
              }`}
            >
              {isSupabaseConfigured ? 'Live Database' : 'Synthetic Demo Mode'}
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">
            Emergency Response Command Center
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Real-time situational awareness of emergency blood demand, inventory shortages, and donor mobilization.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={bloodFilter}
            onChange={(e) => setBloodFilter(e.target.value as BloodGroup | 'ALL')}
            aria-label="Filter by blood group"
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100"
          >
            <option value="ALL">All Blood Groups</option>
            {BLOOD_GROUPS.map((bg) => (
              <option key={bg} value={bg}>
                {bg}
              </option>
            ))}
          </select>

          <select
            value={timeWindow}
            onChange={(e) => setTimeWindow(e.target.value as typeof timeWindow)}
            aria-label="Filter by time window"
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100"
          >
            <option value="all">All Time</option>
            <option value="24h">Last 24h</option>
            <option value="7d">Last 7 Days</option>
            <option value="30d">Last 30 Days</option>
          </select>

          <button
            type="button"
            onClick={handleExport}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Download className="h-3.5 w-3.5" /> Export CSV
          </button>

          <Link
            to="/patient/new-request"
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#C62828] hover:bg-red-700 px-3.5 py-1.5 text-xs font-bold text-white"
          >
            New SOS
          </Link>
        </div>
      </div>

      {/* 6 KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        {kpis.map((k) => {
          const Icon = k.icon;
          return (
            <Link
              key={k.label}
              to={k.to}
              className="ops-panel p-4 hover:border-slate-400 dark:hover:border-slate-600 transition-colors group"
            >
              <div className="flex items-center justify-between">
                <div className={`h-8 w-8 rounded-lg border flex items-center justify-center ${k.tone}`}>
                  <Icon className="h-4 w-4" />
                </div>
                <ArrowUpRight className="h-3.5 w-3.5 text-slate-400 group-hover:text-slate-700 dark:group-hover:text-white" />
              </div>
              <div className="text-2xl font-black text-slate-900 dark:text-white mt-3 tabular-nums">
                {k.value}
              </div>
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mt-0.5">
                {k.label}
              </div>
            </Link>
          );
        })}
      </div>

      {/* Expiry Alerts (≤ 7 days) */}
      {expiringSoonBatches.length > 0 && (
        <div className="ops-panel p-4 border-amber-300 dark:border-amber-900/60 bg-amber-50/50 dark:bg-amber-950/20 space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-amber-900 dark:text-amber-300 flex items-center gap-2">
              <Clock className="h-4 w-4 text-amber-500" /> Inventory Expiry Warnings (≤ 7 Days)
            </h3>
            <span className="text-[11px] font-bold text-amber-700 dark:text-amber-300">
              {expiringSoonBatches.length} batch(es)
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {expiringSoonBatches.slice(0, 4).map((b) => {
              const daysLeft = Math.max(
                0,
                Math.ceil((new Date(b.expiry_date).getTime() - Date.now()) / (86400 * 1000))
              );
              return (
                <div
                  key={b.id}
                  className="rounded-lg border border-amber-200 dark:border-amber-800/70 bg-white dark:bg-slate-900 px-3 py-2 text-xs flex items-center justify-between"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900 dark:text-white truncate">
                      {b.blood_group} {b.blood_component}
                    </div>
                    <div className="text-[10px] text-slate-500 truncate">{b.batch_number}</div>
                  </div>
                  <span className="font-bold text-amber-700 dark:text-amber-300 whitespace-nowrap ml-2">
                    {daysLeft === 0 ? 'Today' : `${daysLeft}d left`}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Main Grid: Live Map + Critical Sidebar */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        <div className="xl:col-span-2 space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Live Geospatial Operations Map
            </h2>
            <Link to="/map" className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline">
              Open Fullscreen Map →
            </Link>
          </div>
          <MapLibreCommandMap className="h-[520px] w-full" compact />
        </div>

        {/* Active Queue & Critical Shortages */}
        <div className="space-y-5">
          <div className="ops-panel p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Activity className="h-4 w-4 text-red-500" /> Active Emergency Queue
              </h3>
              <span className="text-[11px] font-bold text-red-600 dark:text-red-400">
                {activeRequests.length} open
              </span>
            </div>
            <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
              {activeRequests.length === 0 ? (
                <p className="text-xs text-slate-400 py-4 text-center">No active emergencies match filters.</p>
              ) : (
                activeRequests.slice(0, 6).map((r) => (
                  <Link
                    key={r.id}
                    to={`/hospital/requests/${r.id}`}
                    className="block rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 p-2.5 hover:border-red-400 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-xs text-slate-900 dark:text-white">
                        {r.blood_group} • {r.units_needed}u {r.blood_component}
                      </span>
                      <span
                        className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded ${
                          r.urgency === 'critical'
                            ? 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300'
                            : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                        }`}
                      >
                        {r.urgency}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 truncate">
                      {r.hospital_name} — {r.city}
                    </div>
                  </Link>
                ))
              )}
            </div>
          </div>

          <div className="ops-panel p-4 space-y-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-500" /> Critical Stock Alerts (≤ 3 units)
            </h3>
            <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
              {criticalShortages.length === 0 ? (
                <p className="text-xs text-slate-400 py-4 text-center">All tracked batches are above critical level.</p>
              ) : (
                criticalShortages.slice(0, 6).map((b) => (
                  <div
                    key={b.id}
                    className="flex items-center justify-between rounded-lg border border-amber-200 dark:border-amber-900/50 bg-amber-50/70 dark:bg-amber-950/30 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900 dark:text-white">
                        {b.blood_group} — {b.blood_component}
                      </div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                        {b.organization_name || b.batch_number}
                      </div>
                    </div>
                    <span className="font-black text-red-600 dark:text-red-400 whitespace-nowrap ml-2">
                      {b.units_available}u left
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Analytics Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="ops-panel p-5 lg:col-span-2">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Blood Group Supply vs. Active Demand
            </h3>
            <Link to="/analytics" className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline">
              Full Analytics →
            </Link>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={bloodGroupChartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.2} />
                <XAxis dataKey="group" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
                <Bar dataKey="stock" name="Available Stock" fill="#10B981" radius={[4, 4, 0, 0]} />
                <Bar dataKey="demand" name="Requested Units" fill="#DC2626" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="ops-panel p-5">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-4">
            Request Status Distribution
          </h3>
          <div className="h-64">
            {statusDistribution.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">
                No requests in selected window.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={statusDistribution}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={45}
                    outerRadius={75}
                    paddingAngle={3}
                  >
                    {statusDistribution.map((_, idx) => (
                      <Cell key={idx} fill={STATUS_COLORS[idx % STATUS_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </div>

      {/* Donor Response Activity & Recent Audit Events */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="ops-panel p-5 space-y-3">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            Donor Outreach &amp; Response Activity
          </h3>
          <div className="space-y-2 max-h-56 overflow-y-auto">
            {matches.slice(0, 6).map((m) => (
              <div
                key={m.id}
                className="flex items-center justify-between rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-semibold text-slate-900 dark:text-white truncate">
                    {m.donor_blood_group || 'Compatible'} Donor • Score {m.match_score}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {m.distance_km !== undefined ? `~${m.distance_km} km` : m.donor_city || 'City match'}
                  </div>
                </div>
                <span className="capitalize text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                  {m.outreach_status}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="ops-panel p-5 space-y-3">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            Recent System &amp; Audit Events
          </h3>
          <div className="space-y-2 max-h-56 overflow-y-auto">
            {auditLogs.slice(0, 6).map((log) => (
              <div
                key={log.id}
                className="flex items-start gap-2.5 rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-xs"
              >
                <Clock className="h-3.5 w-3.5 text-slate-400 shrink-0 mt-0.5" />
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-slate-900 dark:text-white">{log.action}</div>
                  <div className="text-[11px] text-slate-500 truncate">
                    {log.actor_name} • {new Date(log.created_at).toLocaleString()}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
