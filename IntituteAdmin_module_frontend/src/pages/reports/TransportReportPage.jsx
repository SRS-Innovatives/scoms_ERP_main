import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Bus, FileWarning, Loader2, MapPinOff, Printer, Route as RouteIcon, Users, Wallet } from 'lucide-react';
import DataTable from '../../components/common/DataTable';
import ErrorState from '../../components/common/ErrorState';
import FormSection from '../../components/common/FormSection';
import SummaryCard from '../../components/common/SummaryCard';
import { useNotification } from '../../context/NotificationContext';
import transportService from '../../services/transportService';

/**
 * Reports → Transport Report: routes and seats, bus papers expired / due, trips in a date range (live bus
 * tracking) and students with no stop on the map. Fares here are EXPECTED amounts (fare × students) — money
 * actually collected is in the Fee reports.
 */

const inr = (n) => `₹${Math.round(n || 0).toLocaleString('en-IN')}`;
const indiaToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const daysAgo = (n) => new Date(Date.now() - n * 86400000).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const fmtDate = (key) => (key ? new Date(`${key}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

const Pill = ({ tone, children }) => {
  const tones = {
    danger: 'bg-danger-100 text-danger-800 dark:bg-danger-950/60 dark:text-danger-300',
    warning: 'bg-warning-100 text-warning-800 dark:bg-warning-950/60 dark:text-warning-300',
    success: 'bg-success-100 text-success-800 dark:bg-success-950/60 dark:text-success-300',
    muted: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
  };
  return <span className={`inline-block px-2 py-0.5 rounded-md text-[11px] font-bold ${tones[tone]}`}>{children}</span>;
};

export const TransportReportPage = () => {
  const { notifyError } = useNotification();
  const [filters, setFilters] = useState({ from: daysAgo(29), to: indiaToday(), routeId: '' });
  const [routes, setRoutes] = useState([]);
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const load = useCallback(() => {
    transportService.getReport(filters)
      .then((r) => { setReport(r.data); setError(false); })
      .catch((err) => { notifyError(`Could not load the transport report: ${err.message}`); setError(true); })
      .finally(() => setLoading(false));
  }, [filters, notifyError]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { transportService.getRoutes().then((r) => setRoutes(r.data || [])).catch(() => {}); }, []);

  const setFilter = (patch) => { setLoading(true); setFilters((f) => ({ ...f, ...patch })); };

  if (error && !report) return <ErrorState onRetry={() => { setLoading(true); load(); }} />;
  if (!report) return <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-brand-600" /></div>;

  const { summary } = report;
  const nothingYet = !summary.routes && !summary.vehicles;

  const routeColumns = [
    { header: 'Route', key: 'routeName', render: (v, r) => <span><span className="font-bold text-slate-900 dark:text-white">{v}</span><span className="block text-[11px] text-slate-400">{r.from} → {r.to}</span></span>, exportValue: (r) => `${r.routeName} (${r.from} → ${r.to})` },
    { header: 'Bus', key: 'vehicleNumber', render: (v) => v || <Pill tone="warning">No bus</Pill>, exportValue: (r) => r.vehicleNumber || 'No bus' },
    { header: 'Driver', key: 'driverName', render: (v, r) => (v ? <span>{v}{r.driverPhone ? <span className="block text-[11px] text-slate-400">{r.driverPhone}</span> : null}</span> : '—'), exportValue: (r) => [r.driverName, r.driverPhone].filter(Boolean).join(' ') },
    { header: 'Stops', key: 'stops' },
    { header: 'Students', key: 'students' },
    { header: 'Capacity', key: 'capacity', render: (v) => (v == null ? '—' : v) },
    {
      header: 'Seats free',
      key: 'seatsFree',
      render: (v, r) => (v == null ? '—' : r.overfull ? <Pill tone="danger">Overfull by {-v}</Pill> : v),
      exportValue: (r) => (r.seatsFree == null ? '' : r.overfull ? `Overfull by ${-r.seatsFree}` : r.seatsFree),
    },
    { header: 'Fare / month', key: 'monthlyFare', render: (v) => inr(v), exportValue: (r) => r.monthlyFare },
    { header: 'Expected / month', key: 'expectedMonthly', render: (v) => <span className="font-bold">{inr(v)}</span>, exportValue: (r) => r.expectedMonthly },
  ];

  const paperColumns = [
    { header: 'Bus', key: 'vehicleNumber', render: (v) => <span className="font-bold">{v}</span> },
    { header: 'Driver', key: 'driverName', render: (v) => v || '—' },
    { header: 'Paper', key: 'paper' },
    { header: 'Expires on', key: 'expiresOn', render: (v) => fmtDate(v) },
    {
      header: 'Status',
      key: 'daysLeft',
      render: (v) => (v < 0 ? <Pill tone="danger">Expired {-v} day{v === -1 ? '' : 's'} ago</Pill> : v === 0 ? <Pill tone="danger">Expires today</Pill> : <Pill tone="warning">Due in {v} day{v === 1 ? '' : 's'}</Pill>),
      exportValue: (r) => (r.daysLeft < 0 ? `Expired ${-r.daysLeft} days ago` : `Due in ${r.daysLeft} days`),
    },
  ];

  const tripColumns = [
    { header: 'Bus', key: 'vehicleNumber', render: (v, r) => <span><span className="font-bold">{v}</span>{r.driverName ? <span className="block text-[11px] text-slate-400">{r.driverName}</span> : null}</span>, exportValue: (r) => r.vehicleNumber },
    { header: 'Trips', key: 'trips' },
    { header: 'Morning', key: 'morning' },
    { header: 'Evening', key: 'evening' },
    { header: 'Distance (km)', key: 'km' },
    { header: 'Average trip', key: 'averageMinutes', render: (v) => (v == null ? '—' : `${v} min`), exportValue: (r) => r.averageMinutes ?? '' },
    { header: 'Not ended by driver', key: 'forgotToEnd', render: (v) => (v ? <Pill tone="warning">{v}</Pill> : <Pill tone="success">0</Pill>), exportValue: (r) => r.forgotToEnd },
  ];

  const noStopColumns = [
    { header: 'Student', key: 'name', render: (v) => <span className="font-bold">{v}</span> },
    { header: 'Admission no.', key: 'admissionNumber' },
    { header: 'Route', key: 'routeName' },
    { header: 'Pickup point (typed)', key: 'pickupPoint', render: (v) => v || '—' },
  ];

  const inputCls = 'p-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-semibold';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">Transport Report</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">Routes and seats, bus papers due, trips and students without a stop. Fares are expected amounts — money collected is in the Fee reports.</p>
        </div>
        <button type="button" onClick={() => window.print()} className="no-print inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800">
          <Printer className="w-4 h-4" /> Print
        </button>
      </div>

      <div className="no-print flex flex-wrap items-end gap-3 text-xs">
        <label className="flex flex-col gap-1 font-semibold">Route
          <select value={filters.routeId} onChange={(e) => setFilter({ routeId: e.target.value })} className={inputCls}>
            <option value="">All routes</option>
            {routes.map((r) => <option key={r.id} value={r.id}>{r.routeName}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 font-semibold">Trips from
          <input type="date" value={filters.from} max={filters.to} onChange={(e) => e.target.value && setFilter({ from: e.target.value })} className={inputCls} />
        </label>
        <label className="flex flex-col gap-1 font-semibold">to
          <input type="date" value={filters.to} min={filters.from} max={indiaToday()} onChange={(e) => e.target.value && setFilter({ to: e.target.value })} className={inputCls} />
        </label>
        {loading && <Loader2 className="w-4 h-4 mb-2 animate-spin text-brand-600" />}
      </div>

      {nothingYet ? (
        <div className="py-16 text-center bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl">
          <Bus className="w-10 h-10 mx-auto mb-3 text-slate-300" />
          <p className="text-sm font-bold text-slate-700 dark:text-slate-200">No transport data yet</p>
          <p className="text-xs text-slate-500 mt-1">Add buses and routes in Transport → Bus Route Management, then assign students to routes.</p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <SummaryCard title="Routes / buses" value={`${summary.routes} / ${summary.vehicles}`} subtitle={summary.routesWithoutBus ? `${summary.routesWithoutBus} route(s) without a bus` : 'Every route has a bus'} icon={RouteIcon} color="indigo" />
            <SummaryCard title="Students on transport" value={summary.studentsOnTransport} subtitle={`${summary.seats} seats in all`} icon={Users} color="sky" />
            <SummaryCard title="Seats filled" value={summary.seatsFilledPercent == null ? '—' : `${summary.seatsFilledPercent}%`} subtitle={summary.overfullRoutes ? `${summary.overfullRoutes} route(s) overfull` : 'No route is overfull'} icon={Bus} color={summary.overfullRoutes ? 'rose' : 'emerald'} />
            <SummaryCard title="Expected fare / month" value={inr(summary.expectedMonthly)} subtitle="Route fare × students" icon={Wallet} color="amber" />
          </div>

          <FormSection title="Route-wise" subtitle="Students, seats and expected fare on each route" icon={RouteIcon}>
            <DataTable columns={routeColumns} data={report.routes} exportName="Transport - Route-wise" rowClassName={(r) => (r.overfull ? 'bg-danger-50/50 dark:bg-danger-950/20' : '')} />
          </FormSection>

          <FormSection title="Bus papers expired or due within 30 days" subtitle="Driver licence, fitness certificate (FC) and insurance" icon={FileWarning}>
            {report.papers.length
              ? <DataTable columns={paperColumns} data={report.papers} keyField="key" exportName="Transport - Bus papers due" />
              : <p className="text-xs text-slate-500">Nothing expired or due in the next 30 days.</p>}
          </FormSection>

          <FormSection title="Bus trips" subtitle={`${fmtDate(report.range.from)} to ${fmtDate(report.range.to)} — from live bus tracking`} icon={Bus}>
            {report.trips.length
              ? (
                <>
                  <DataTable columns={tripColumns} data={report.trips} keyField="vehicleId" exportName="Transport - Bus trips" />
                  {report.trips.some((t) => t.forgotToEnd) && (
                    <p className="mt-3 flex items-start gap-1.5 text-[11px] text-slate-500">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-warning-600" />
                      "Not ended by driver": the driver did not end the trip in the staff app, so it was closed automatically after 3 hours. These trips are left out of the average time.
                    </p>
                  )}
                </>
              )
              : <p className="text-xs text-slate-500">No trips in these dates. Trips appear when drivers start them in the staff app (Driver area).</p>}
          </FormSection>

          <FormSection title="Students with no stop on the map" subtitle="Their families do not get the &quot;bus is near&quot; alert until a stop is set (Transport → route stops)" icon={MapPinOff}>
            {report.noStop.length
              ? <DataTable columns={noStopColumns} data={report.noStop} keyField="studentId" exportName="Transport - Students without a stop" />
              : <p className="text-xs text-slate-500">Every student on a route has a stop on the map.</p>}
          </FormSection>
        </>
      )}
    </div>
  );
};

export default TransportReportPage;
