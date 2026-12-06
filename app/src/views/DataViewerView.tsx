import React, { useState, useEffect } from 'react';
import { Database, Search, ChevronLeft, ChevronRight } from 'lucide-react';
import { useRole } from '../context/RoleContext';
import { DatabaseRole } from '../types';

interface DataViewerViewProps {
  apiUrl: string;
}

export const DataViewerView: React.FC<DataViewerViewProps> = ({ apiUrl }) => {
  const { currentDbRole, setDbRole } = useRole();
  const tables = [
    'citizens', 'businesses', 'business_permits', 'departments', 'staff',
    'complaints', 'service_requests', 'facilities', 'assets', 'system_audit_logs'
  ];

  const [selectedTable, setSelectedTable] = useState('citizens');
  const [data, setData] = useState<any[]>([]);
  const [totalRecords, setTotalRecords] = useState(0);
  const [limit, setLimit] = useState(20);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [source, setSource] = useState('');
  const [masked, setMasked] = useState(false);

  const fetchData = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${apiUrl}/api/data/${selectedTable}?limit=${limit}&offset=${offset}&search=${encodeURIComponent(search)}&role=${currentDbRole}`);
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || 'Failed to load table data.');
        setData([]);
        setTotalRecords(0);
        return;
      }
      setError('');
      setData(json.data || []);
      setTotalRecords(json.total_records || 0);
      setSource(json.source || selectedTable);
      setMasked(Boolean(json.masked));
    } catch (err: any) {
      setError('Failed to connect to backend server: ' + err.message);
      setData([]);
      setTotalRecords(0);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setOffset(0);
    fetchData();
  }, [selectedTable, limit, currentDbRole]);

  useEffect(() => {
    fetchData();
  }, [offset]);

  const columns = data.length > 0 ? Object.keys(data[0]) : [];

  return (
    <div className="space-y-4">
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center space-x-2">
          <Database className="w-4 h-4 text-sentinel-600 dark:text-sentinel-400" />
          <span className="text-xs font-semibold uppercase text-slate-500">Table:</span>
          <select
            value={selectedTable}
            onChange={(e) => setSelectedTable(e.target.value)}
            className="text-xs font-mono font-semibold bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-1.5 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-1 focus:ring-sentinel-500"
          >
            {tables.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
          <span className="text-xs font-medium text-slate-400">
            ({totalRecords.toLocaleString()} rows)
          </span>
        </div>

        <div className="flex items-center space-x-3">
          <span className="text-xs font-semibold uppercase text-slate-500">Role:</span>
          <select
            value={currentDbRole}
            onChange={(e) => setDbRole(e.target.value as DatabaseRole)}
            className="text-xs font-mono font-semibold bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-1.5 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-1 focus:ring-sentinel-500"
          >
            <option value="dba_admin">dba_admin (raw base tables)</option>
            <option value="app_readwrite">app_readwrite (masked views)</option>
            <option value="audit_readonly">audit_readonly (masked views)</option>
          </select>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
            <input
              type="text"
              placeholder="Search in table..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && fetchData()}
              className="pl-8 pr-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-1 focus:ring-sentinel-500 w-48 text-slate-800 dark:text-slate-200"
            />
          </div>

          <select
            value={limit}
            onChange={(e) => setLimit(Number(e.target.value))}
            className="text-xs bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-800 dark:text-slate-200 focus:outline-none"
          >
            <option value={10}>10 rows</option>
            <option value={20}>20 rows</option>
            <option value={50}>50 rows</option>
            <option value={100}>100 rows</option>
          </select>
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-lg bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-900 text-xs text-rose-800 dark:text-rose-300">
          <strong className="font-semibold">Could not load this table as {currentDbRole}:</strong> {error}
        </div>
      )}

      {!error && source && (
        <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300">
          {masked
            ? `Reading masked view ${source}. Personal data is masked for ${currentDbRole}.`
            : `Reading base table ${source} as ${currentDbRole}. Raw values are shown only for dba_admin.`}
        </div>
      )}

      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm">
        <div className="overflow-x-auto max-h-[580px]">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 text-slate-500 uppercase tracking-wider font-semibold sticky top-0 z-10 backdrop-blur-sm">
              <tr>
                {columns.map((col) => (
                  <th key={col} className="py-3 px-4 font-mono text-[11px] whitespace-nowrap">
                    {col}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading ? (
                <tr>
                  <td colSpan={columns.length || 1} className="py-12 text-center text-slate-400">
                    <div className="inline-block animate-spin w-5 h-5 border-2 border-sentinel-600 border-t-transparent rounded-full mb-2"></div>
                    <p>Loading table records...</p>
                  </td>
                </tr>
              ) : data.length === 0 ? (
                <tr>
                  <td colSpan={columns.length || 1} className="py-12 text-center text-slate-400 italic">
                    No records found in {selectedTable}. Run the ETL ingestion to populate.
                  </td>
                </tr>
              ) : (
                data.map((row, idx) => (
                  <tr key={idx} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40 transition-colors">
                    {columns.map((col) => {
                      const val = row[col];
                      let displayVal = val;
                      if (typeof val === 'boolean') {
                        displayVal = val ? 'TRUE' : 'FALSE';
                      } else if (typeof val === 'object' && val !== null) {
                        displayVal = JSON.stringify(val);
                      }
                      return (
                        <td key={col} className="py-2.5 px-4 whitespace-nowrap font-sans text-slate-700 dark:text-slate-300">
                          {displayVal === null || displayVal === undefined ? (
                            <span className="text-slate-400 italic font-mono text-[10px]">NULL</span>
                          ) : String(displayVal)}
                        </td>
                      );
                    })}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="p-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500">
          <span>
            Showing <strong className="text-slate-700 dark:text-slate-300">{Math.min(offset + 1, totalRecords)}</strong> to{' '}
            <strong className="text-slate-700 dark:text-slate-300">{Math.min(offset + limit, totalRecords)}</strong> of{' '}
            <strong className="text-slate-700 dark:text-slate-300">{totalRecords.toLocaleString()}</strong> records
          </span>

          <div className="flex items-center space-x-2">
            <button
              onClick={() => setOffset(Math.max(0, offset - limit))}
              disabled={offset === 0}
              className="p-1.5 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-30 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="font-mono text-xs">
              Page {Math.floor(offset / limit) + 1} of {Math.max(1, Math.ceil(totalRecords / limit))}
            </span>
            <button
              onClick={() => setOffset(offset + limit)}
              disabled={offset + limit >= totalRecords}
              className="p-1.5 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-30 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};