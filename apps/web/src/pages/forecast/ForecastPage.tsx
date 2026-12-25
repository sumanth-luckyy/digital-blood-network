import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  AlertTriangle,
  Info,
  RefreshCw,
  MapPin,
  Radio,
} from 'lucide-react';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import { Button } from '../../components/common/Button';
import { Card } from '../../components/common/Card';
import { dataService, subscribeToDataChanges } from '../../lib/dataService';
import {
  requestDemandForecast,
  requestRegionalShortageRisk,
  type RegionalRiskInputItem,
  type RegionalRiskResponse,
} from '../../lib/aiServiceClient';
import type { BloodGroup, BloodComponent, DemandForecastResult } from '../../types';

const BLOOD_GROUPS: BloodGroup[] = ['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'];
const COMPONENTS: BloodComponent[] = [
  'Whole Blood',
  'Red Blood Cells',
  'Platelets',
  'Fresh Frozen Plasma',
  'Cryoprecipitate',
];

export const ForecastPage: React.FC = () => {
  const [selectedGroup, setSelectedGroup] = useState<BloodGroup>('O-');
  const [selectedComponent, setSelectedComponent] = useState<BloodComponent>('Red Blood Cells');
  const [horizonDays, setHorizonDays] = useState<number>(7);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [forecastData, setForecastData] = useState<DemandForecastResult | null>(null);
  const [regionalRisk, setRegionalRisk] = useState<RegionalRiskResponse | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    return subscribeToDataChanges(() => setRefreshTick((t) => t + 1));
  }, []);

  const { stock, requests, orgs } = useMemo(
    () => ({
      stock: dataService.getStock(),
      requests: dataService.getRequests(),
      orgs: dataService.getOrganizations(),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [refreshTick]
  );

  // Filter strictly by BOTH blood group AND blood component (no fake fallback)
  const currentAvailableUnits = useMemo(
    () =>
      stock
        .filter(
          (s) =>
            s.blood_group === selectedGroup &&
            s.blood_component === selectedComponent &&
            s.status === 'available'
        )
        .reduce((acc, curr) => acc + curr.units_available, 0),
    [stock, selectedGroup, selectedComponent]
  );

  const regionalItems = useMemo<RegionalRiskInputItem[]>(() => {
    const orgCity = new Map<string, string>();
    orgs.forEach((o) => orgCity.set(o.id, o.city));

    const items: RegionalRiskInputItem[] = [];
    stock
      .filter((s) => s.status === 'available')
      .forEach((s) => {
        const city = orgCity.get(s.organization_id) || 'Unknown';
        items.push({
          city,
          blood_group: s.blood_group,
          units_available: s.units_available,
          units_requested: 0,
        });
      });

    requests
      .filter((r) => !['fulfilled', 'cancelled', 'expired'].includes(r.status))
      .forEach((r) => {
        items.push({
          city: r.city || 'Unknown',
          blood_group: r.blood_group,
          units_available: 0,
          units_requested: r.units_needed,
        });
      });

    return items;
  }, [stock, requests, orgs]);

  const fetchForecast = useCallback(async () => {
    setIsLoading(true);
    try {
      const [forecastRes, riskRes] = await Promise.all([
        requestDemandForecast(
          selectedGroup,
          selectedComponent,
          currentAvailableUnits,
          horizonDays
        ),
        requestRegionalShortageRisk(regionalItems),
      ]);
      setForecastData(forecastRes);
      setRegionalRisk(riskRes);
    } finally {
      setIsLoading(false);
    }
  }, [selectedGroup, selectedComponent, currentAvailableUnits, horizonDays, regionalItems]);

  useEffect(() => {
    fetchForecast();
  }, [fetchForecast]);

  const isLiveModel = Boolean(forecastData && forecastData.baseline_rolling_mae > 0);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
        <div>
          <div className="flex flex-wrap items-center gap-2 mb-1">
            <span className="text-[10px] font-bold uppercase tracking-wider bg-purple-100 dark:bg-purple-950 text-purple-800 dark:text-purple-300 px-2 py-0.5 rounded">
              AI Intelligence Center
            </span>
            <span
              className={`inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded ${
                isLiveModel
                  ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300'
                  : 'bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300'
              }`}
            >
              <Radio className="h-3 w-3" />
              {isLiveModel ? 'Live FastAPI Ridge Model' : 'Local Heuristic Fallback'}
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">
            AI Blood Demand Forecasting &amp; Risk Matrix
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
            Component-accurate stock gap projections, confidence bounds, and aggregated regional shortage risk.
          </p>
        </div>

        <Button
          size="sm"
          variant="outline"
          onClick={fetchForecast}
          isLoading={isLoading}
          leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
        >
          Re-run Model
        </Button>
      </div>

      {/* Simulation Notice */}
      <div className="bg-slate-100 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex items-start gap-3 text-xs text-slate-600 dark:text-slate-400">
        <Info className="h-4 w-4 text-slate-500 dark:text-slate-400 shrink-0 mt-0.5" />
        <p className="leading-relaxed">
          <strong className="text-slate-900 dark:text-white font-semibold block mb-0.5">
            Probabilistic Forecasting &amp; Clinical Reserve Notice
          </strong>
          Projections use time-series Ridge Regression with a 7-day rolling baseline (or local heuristic fallback if the FastAPI engine is unreachable). Forecasts are decision-support indicators, never guaranteed outcomes.
        </p>
      </div>

      {/* Controls */}
      <div className="ops-panel p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-4">
          <div>
            <label className="block text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1">
              Blood Group
            </label>
            <select
              value={selectedGroup}
              onChange={(e) => setSelectedGroup(e.target.value as BloodGroup)}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100"
            >
              {BLOOD_GROUPS.map((bg) => (
                <option key={bg} value={bg}>
                  {bg}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1">
              Blood Component
            </label>
            <select
              value={selectedComponent}
              onChange={(e) => setSelectedComponent(e.target.value as BloodComponent)}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100"
            >
              {COMPONENTS.map((comp) => (
                <option key={comp} value={comp}>
                  {comp}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1">
              Horizon
            </label>
            <select
              value={horizonDays}
              onChange={(e) => setHorizonDays(Number(e.target.value))}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100"
            >
              <option value={7}>7 Days</option>
              <option value={14}>14 Days</option>
              <option value={30}>30 Days</option>
            </select>
          </div>
        </div>

        <div className="text-right">
          <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
            Exact {selectedGroup} {selectedComponent} On Hand
          </span>
          <strong className="text-lg font-black text-slate-900 dark:text-white tabular-nums">
            {currentAvailableUnits} units
          </strong>
        </div>
      </div>

      {/* Shortage Risk Banner */}
      {forecastData && (
        <div
          className={`p-5 rounded-2xl border flex items-start gap-4 ${
            forecastData.shortage_risk === 'high'
              ? 'bg-red-50 dark:bg-red-950/40 border-red-300 dark:border-red-900 text-red-900 dark:text-red-200'
              : forecastData.shortage_risk === 'moderate'
              ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-900 text-amber-900 dark:text-amber-200'
              : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-900 text-emerald-900 dark:text-emerald-200'
          }`}
        >
          <AlertTriangle className="h-6 w-6 shrink-0 mt-0.5" />
          <div className="space-y-1 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <strong className="text-sm font-bold uppercase tracking-wider">
                Shortage Risk: {forecastData.shortage_risk}
              </strong>
              <span className="font-mono text-[10px] bg-black/10 dark:bg-white/10 px-1.5 py-0.5 rounded">
                {forecastData.model_version}
              </span>
            </div>
            <p className="leading-relaxed">{forecastData.shortage_warning}</p>
          </div>
        </div>
      )}

      {/* Metrics Row */}
      {forecastData && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <Card className="p-5">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase">
              Projected {horizonDays}-Day Demand
            </span>
            <div className="text-2xl font-black text-slate-900 dark:text-white mt-2 tabular-nums">
              {forecastData.total_projected_demand} units
            </div>
            <span className="text-[11px] text-slate-400 mt-1 block">Expected draw</span>
          </Card>

          <Card className="p-5">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase">
              Usable Inventory
            </span>
            <div className="text-2xl font-black text-slate-900 dark:text-white mt-2 tabular-nums">
              {forecastData.current_available_stock} units
            </div>
            <span className="text-[11px] text-slate-400 mt-1 block">
              {selectedGroup} • {selectedComponent}
            </span>
          </Card>

          <Card className="p-5">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase">
              Projected Net Gap
            </span>
            <div
              className={`text-2xl font-black mt-2 tabular-nums ${
                forecastData.stock_gap < 0
                  ? 'text-red-600 dark:text-red-400'
                  : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              {forecastData.stock_gap > 0 ? `+${forecastData.stock_gap}` : forecastData.stock_gap}{' '}
              units
            </div>
            <span className="text-[11px] text-slate-400 mt-1 block">
              {forecastData.stock_gap < 0 ? 'Projected deficit' : 'Surplus margin'}
            </span>
          </Card>

          <Card className="p-5">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase">
              Model Accuracy (MAE)
            </span>
            <div className="text-2xl font-black text-slate-900 dark:text-white mt-2 tabular-nums">
              {isLiveModel ? `${forecastData.model_mae} units` : 'N/A'}
            </div>
            <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium mt-1 block">
              {isLiveModel
                ? `+${forecastData.performance_improvement_pct}% vs rolling baseline`
                : 'Heuristic fallback (AI offline)'}
            </span>
          </Card>
        </div>
      )}

      {/* Main Chart */}
      <Card className="p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
          <div>
            <h2 className="font-bold text-base text-slate-900 dark:text-white">
              Projected Daily Demand &amp; Confidence Interval (±1.5 MAE)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Showing predicted units along with upper and lower confidence boundaries.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-[#DC2626]" /> Predicted
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-slate-400" /> Upper Bound
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-blue-500" /> Lower Bound
            </span>
          </div>
        </div>

        {isLoading ? (
          <div className="h-72 flex items-center justify-center text-xs text-slate-400">
            Evaluating time-series regression models...
          </div>
        ) : (
          <div className="h-80 w-full pt-2">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={forecastData?.forecast_points || []}>
                <defs>
                  <linearGradient id="predictedGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#DC2626" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#DC2626" stopOpacity={0.0} />
                  </linearGradient>
                  <linearGradient id="bandGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#94A3B8" stopOpacity={0.18} />
                    <stop offset="95%" stopColor="#94A3B8" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.25} />
                <XAxis dataKey="day" stroke="#64748b" fontSize={12} />
                <YAxis stroke="#64748b" fontSize={12} />
                <Tooltip
                  content={({ active, payload }) => {
                    if (active && payload && payload.length) {
                      const data = payload[0].payload;
                      return (
                        <div className="bg-slate-900 border border-slate-700 text-white p-3 rounded-lg shadow-lg text-xs space-y-1">
                          <strong className="block text-slate-200">
                            {data.date} ({data.day})
                          </strong>
                          <p className="text-red-400 font-bold">
                            Predicted: {data.predicted_units} units
                          </p>
                          <p className="text-slate-300 text-[11px]">
                            Band: {data.lower_bound} – {data.upper_bound} units
                          </p>
                        </div>
                      );
                    }
                    return null;
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="upper_bound"
                  stroke="#94a3b8"
                  fill="url(#bandGrad)"
                  strokeDasharray="4 4"
                />
                <Area
                  type="monotone"
                  dataKey="predicted_units"
                  stroke="#DC2626"
                  strokeWidth={2.5}
                  fill="url(#predictedGrad)"
                />
                <Area
                  type="monotone"
                  dataKey="lower_bound"
                  stroke="#3b82f6"
                  fill="transparent"
                  strokeDasharray="3 3"
                  strokeWidth={1.5}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </Card>

      {/* Regional Shortage Risk Matrix */}
      <Card className="overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <MapPin className="h-4 w-4 text-red-500" /> Regional Shortage Risk Matrix
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Aggregated supply vs. active demand by city &amp; blood group (no personal donor data exposed).
            </p>
          </div>
          {regionalRisk && (
            <div className="flex items-center gap-2 text-[11px]">
              <span className="px-2 py-0.5 rounded font-bold bg-red-100 dark:bg-red-950 text-red-700 dark:text-red-300">
                {regionalRisk.critical_count} Critical
              </span>
              <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-mono text-[10px]">
                {regionalRisk.source}
              </span>
            </div>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 uppercase tracking-wider">
              <tr>
                <th className="py-3 px-6">City</th>
                <th className="py-3 px-6">Blood Group</th>
                <th className="py-3 px-6">Available</th>
                <th className="py-3 px-6">Active Demand</th>
                <th className="py-3 px-6">Net Gap</th>
                <th className="py-3 px-6">Risk Level</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {!regionalRisk || regionalRisk.risk_matrix.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-400">
                    No regional inventory or request records available.
                  </td>
                </tr>
              ) : (
                regionalRisk.risk_matrix.slice(0, 16).map((row) => (
                  <tr
                    key={`${row.city}-${row.blood_group}`}
                    className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30"
                  >
                    <td className="py-3 px-6 font-semibold text-slate-900 dark:text-white">
                      {row.city}
                    </td>
                    <td className="py-3 px-6 font-bold text-red-600 dark:text-red-400">
                      {row.blood_group}
                    </td>
                    <td className="py-3 px-6 tabular-nums text-slate-700 dark:text-slate-200">
                      {row.units_available} u
                    </td>
                    <td className="py-3 px-6 tabular-nums text-slate-700 dark:text-slate-200">
                      {row.units_requested} u
                    </td>
                    <td
                      className={`py-3 px-6 font-bold tabular-nums ${
                        row.net_gap < 0
                          ? 'text-red-600 dark:text-red-400'
                          : 'text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      {row.net_gap > 0 ? `+${row.net_gap}` : row.net_gap} u
                    </td>
                    <td className="py-3 px-6">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          row.risk_level === 'critical'
                            ? 'bg-red-100 dark:bg-red-950 text-red-700 dark:text-red-300'
                            : row.risk_level === 'moderate'
                            ? 'bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300'
                            : 'bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300'
                        }`}
                      >
                        {row.risk_level}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
};
