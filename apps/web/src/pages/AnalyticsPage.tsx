import React, { useMemo, useState } from 'react';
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
import { Download, BarChart3, Radio } from 'lucide-react';
import { dataService } from '../lib/dataService';
import { isSupabaseConfigured } from '../lib/supabase';
import { downloadCsv } from '../lib/exportCsv';
import { useToast } from '../context/ToastContext';
import type { BloodGroup } from '../types';

const BLOOD_GROUPS: BloodGroup[] = ['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'];
const COLORS = ['#DC2626', '#2563EB', '#10B981', '#F59E0B', '#7C3AED', '#0EA5E9'];

export const AnalyticsPage: React.FC = () => {
  const { showToast } = useToast();
  const [bloodFilter, setBloodFilter] = useState<BloodGroup | 'ALL'>('ALL');
  const [range, setRange] = useState<'all' | '7d' | '30d'>('all');

  const requests = dataService.getRequests();
  const stock = dataService.getStock();
  const orgs = dataService.getOrganizations();

  const filteredRequests = useMemo(() => {
    const cutoff =
      range === '7d'
        ? Date.now() - 7 * 86400 * 1000
        : range === '30d'
        ? Date.now() - 30 * 86400 * 1000
        : 0;
    return requests.filter((r) => {
      if (bloodFilter !== 'ALL' && r.blood_group !== bloodFilter) return false;
      if (cutoff && new Date(r.created_at).getTime() < cutoff) return false;
      return true;
    });
  }, [requests, bloodFilter, range]);

  const fulfilmentRate = useMemo(() => {
    if (filteredRequests.length === 0) return 0;
    const fulfilled = filteredRequests.filter((r) => r.status === 'fulfilled').length;
    return Math.round((fulfilled / filteredRequests.length) * 100);
  }, [filteredRequests]);

  const supplyVsDemand = useMemo(
    () =>
      BLOOD_GROUPS.map((bg) => ({
        group: bg,
        available: stock
          .filter((b) => b.blood_group === bg && b.status === 'available')
          .reduce((s, b) => s + b.units_available, 0),
        reserved: stock
          .filter((b) => b.blood_group === bg)
          .reduce((s, b) => s + b.units_reserved, 0),
        requested: filteredRequests
          .filter((r) => r.blood_group === bg)
          .reduce((s, r) => s + r.units_needed, 0),
      })),
    [stock, filteredRequests]
  );

  const componentBreakdown = useMemo(() => {
    const map = new Map<string, number>();
    stock
      .filter((b) => bloodFilter === 'ALL' || b.blood_group === bloodFilter)
      .forEach((b) => map.set(b.blood_component, (map.get(b.blood_component) || 0) + b.units_available));
    return Array.from(map.entries()).map(([name, value]) => ({ name, value }));
  }, [stock, bloodFilter]);

  const regionalDistribution = useMemo(() => {
    const map = new Map<string, { hospitals: number; bloodBanks: number; requests: number }>();
    orgs.forEach((o) => {
      const key = o.city || 'Unknown';
      const entry = map.get(key) || { hospitals: 0, bloodBanks: 0, requests: 0 };
      if (o.type === 'hospital') entry.hospitals += 1;
      else entry.bloodBanks += 1;
      map.set(key, entry);
    });
    filteredRequests.forEach((r) => {
      const key = r.city || 'Unknown';
      const entry = map.get(key) || { hospitals: 0, bloodBanks: 0, requests: 0 };
      entry.requests += 1;
      map.set(key, entry);
    });
    return Array.from(map.entries()).map(([city, vals]) => ({ city, ...vals }));
  }, [orgs, filteredRequests]);

  const handleExportCsv = () => {
    downloadCsv(
      `bloodlink-analytics-${new Date().toISOString().slice(0, 10)}.csv`,
      supplyVsDemand.map((row) => ({
        blood_group: row.group,
        available_units: row.available,
        reserved_units: row.reserved,
        requested_units: row.requested,
      }))
    );
    showToast('success', 'Analytics exported', 'Blood group supply & demand CSV downloaded.');
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="inline-flex items-center gap-1 rounded bg-blue-600 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
              <BarChart3 className="h-3 w-3" /> Intelligence &amp; Reporting
            </span>
            <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">
              <Radio className="h-3 w-3" />
              {isSupabaseConfigured ? 'Live Records' : 'Synthetic Demo Data'}
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white">
            Operational Analytics
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
            Computed directly from active database records. No fabricated metrics.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={bloodFilter}
            onChange={(e) => setBloodFilter(e.target.value as BloodGroup | 'ALL')}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100"
          >
            <option value="ALL">All Groups</option>
            {BLOOD_GROUPS.map((bg) => (
              <option key={bg} value={bg}>
                {bg}
              </option>
            ))}
          </select>
          <select
            value={range}
            onChange={(e) => setRange(e.target.value as typeof range)}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100"
          >
            <option value="all">All Time</option>
            <option value="7d">Last 7 Days</option>
            <option value="30d">Last 30 Days</option>
          </select>
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-blue-600 text-white px-3.5 py-1.5 text-xs font-semibold hover:opacity-90"
          >
            <Download className="h-3.5 w-3.5" /> Export CSV
          </button>
        </div>
      </div>

      {/* Summary Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="ops-panel p-4">
          <div className="text-[11px] font-semibold uppercase text-slate-500">Total Requests</div>
          <div className="text-2xl font-black text-slate-900 dark:text-white mt-1">
            {filteredRequests.length}
          </div>
        </div>
        <div className="ops-panel p-4">
          <div className="text-[11px] font-semibold uppercase text-slate-500">Fulfilment Rate</div>
          <div className="text-2xl font-black text-emerald-600 dark:text-emerald-400 mt-1">
            {fulfilmentRate}%
          </div>
        </div>
        <div className="ops-panel p-4">
          <div className="text-[11px] font-semibold uppercase text-slate-500">Usable Stock Units</div>
          <div className="text-2xl font-black text-blue-600 dark:text-blue-400 mt-1">
            {stock
              .filter((b) => b.status === 'available' && (bloodFilter === 'ALL' || b.blood_group === bloodFilter))
              .reduce((s, b) => s + b.units_available, 0)}
          </div>
        </div>
        <div className="ops-panel p-4">
          <div className="text-[11px] font-semibold uppercase text-slate-500">Registered Facilities</div>
          <div className="text-2xl font-black text-purple-600 dark:text-purple-400 mt-1">
            {orgs.length}
          </div>
        </div>
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="ops-panel p-5 lg:col-span-2">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white mb-4">
            Blood Group Supply, Reserved &amp; Demand
          </h2>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={supplyVsDemand}>
                <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.2} />
                <XAxis dataKey="group" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
                <Bar dataKey="available" name="Available" fill="#10B981" radius={[4, 4, 0, 0]} />
                <Bar dataKey="reserved" name="Reserved" fill="#F59E0B" radius={[4, 4, 0, 0]} />
                <Bar dataKey="requested" name="Requested" fill="#DC2626" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="ops-panel p-5">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white mb-4">
            Component Availability
          </h2>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={componentBreakdown}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={48}
                  outerRadius={80}
                  paddingAngle={3}
                >
                  {componentBreakdown.map((_, idx) => (
                    <Cell key={idx} fill={COLORS[idx % COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Regional Coverage Table */}
      <div className="ops-panel overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">
            Regional Facility &amp; Request Distribution
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 uppercase tracking-wider">
              <tr>
                <th className="py-2.5 px-5">City</th>
                <th className="py-2.5 px-5">Hospitals</th>
                <th className="py-2.5 px-5">Blood Banks</th>
                <th className="py-2.5 px-5">Requests</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {regionalDistribution.map((row) => (
                <tr key={row.city} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                  <td className="py-3 px-5 font-semibold text-slate-900 dark:text-white">{row.city}</td>
                  <td className="py-3 px-5 text-blue-600 dark:text-blue-400 font-bold">{row.hospitals}</td>
                  <td className="py-3 px-5 text-purple-600 dark:text-purple-400 font-bold">{row.bloodBanks}</td>
                  <td className="py-3 px-5 text-red-600 dark:text-red-400 font-bold">{row.requests}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
