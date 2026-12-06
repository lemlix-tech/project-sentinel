import React, { useState, useEffect } from 'react';
import { Gauge, ShieldAlert } from 'lucide-react';

interface PerformanceViewProps {
  apiUrl: string;
}

export const PerformanceView: React.FC<PerformanceViewProps> = ({ apiUrl }) => {
  const [summary, setSummary] = useState<any | null>(null);
  const [liveNotice, setLiveNotice] = useState('');
  const [liveIndexes, setLiveIndexes] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [question, setQuestion] = useState('');
  const [explainingId, setExplainingId] = useState('');
  const [explanation, setExplanation] = useState('');
  const [explainError, setExplainError] = useState('');

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      try {
        const [sRes, iRes] = await Promise.all([
          fetch(`${apiUrl}/api/performance/summary`),
          fetch(`${apiUrl}/api/performance/indexes?role=dba_admin`)
        ]);
        const sJson = await sRes.json();
        const iJson = await iRes.json();
        if (!sRes.ok) {
          setError(sJson.error || 'Failed to load performance evidence.');
          return;
        }
        setSummary(sJson);
        setLiveIndexes(iJson.live || []);
        setLiveNotice(iJson.live_notice || '');
      } catch (err: any) {
        setError('Failed to connect to backend server: ' + err.message);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [apiUrl]);

  const explain = async (planId: string) => {
    setExplainingId(planId);
    setExplanation('');
    setExplainError('');
    try {
      const res = await fetch(`${apiUrl}/api/ai/explain`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ planId, question })
      });
      const json = await res.json();
      if (!res.ok) {
        setExplainError(json.error || 'AI explanation failed.');
        return;
      }
      setExplanation(json.explanation);
    } catch (err: any) {
      setExplainError('Failed to connect to backend server: ' + err.message);
    } finally {
      setExplainingId('');
    }
  };

  if (loading) {
    return <p className="text-xs text-slate-400">Loading performance evidence...</p>;
  }
  if (error) {
    return (
      <div className="p-3.5 rounded-lg bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-900 text-xs text-rose-800 dark:text-rose-300">
        {error}
      </div>
    );
  }
  if (!summary) {
    return <p className="text-xs text-slate-400">No performance evidence loaded.</p>;
  }

  return (
    <div className="space-y-4">
      <div className="p-3.5 rounded-lg bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200 flex items-start space-x-2">
        <ShieldAlert className="w-4 h-4 flex-shrink-0 mt-0.5" />
        <span>
          Evidence measured in {summary.measured_in}. The 100,000-row seed data and the indexes below were never loaded or created on Supabase. Do not present these numbers as live Supabase timings.
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm">
          <p className="text-[11px] font-semibold uppercase text-slate-500">Database size</p>
          <p className="text-lg font-semibold text-slate-800 dark:text-slate-100">{summary.database_size_mb.before} MB to {summary.database_size_mb.after} MB</p>
        </div>
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm">
          <p className="text-[11px] font-semibold uppercase text-slate-500">Rows per table</p>
          <p className="text-lg font-semibold text-slate-800 dark:text-slate-100">{summary.rows_per_table.before.toLocaleString()} to {summary.rows_per_table.after.toLocaleString()}</p>
        </div>
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm">
          <p className="text-[11px] font-semibold uppercase text-slate-500">Result rows unchanged</p>
          <p className="text-lg font-semibold text-slate-800 dark:text-slate-100">Q1: 50 rows, Q2: 48 groups</p>
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm">
        <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
          Optional question for the AI DBA Assistant (evidence only, no SQL)
        </label>
        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Example: why did Q1 improve more than Q2?"
          className="w-full text-xs bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-1 focus:ring-sentinel-500"
        />
      </div>

      {summary.queries.map((q: any) => (
        <div key={q.id} className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm">
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
            <div className="flex items-center space-x-2">
              <Gauge className="w-4 h-4 text-sentinel-600 dark:text-sentinel-400" />
              <div>
                <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">{q.id}: {q.name}</p>
                <p className="text-[11px] text-slate-500">{q.result_rows} result rows, before and after</p>
              </div>
            </div>
            <button
              onClick={() => explain(q.id)}
              disabled={explainingId === q.id}
              className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-sentinel-600 hover:bg-sentinel-700 text-white disabled:opacity-50"
            >
              {explainingId === q.id ? 'Explaining...' : 'Explain with AI'}
            </button>
          </div>
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 text-slate-500 uppercase tracking-wider font-semibold">
              <tr>
                <th className="py-2.5 px-4">Measure</th>
                <th className="py-2.5 px-4">Before indexes</th>
                <th className="py-2.5 px-4">After indexes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              <tr>
                <td className="py-2 px-4 text-slate-500">Planner total cost</td>
                <td className="py-2 px-4 font-mono">{q.before.total_cost}</td>
                <td className="py-2 px-4 font-mono">{q.after.total_cost}</td>
              </tr>
              <tr>
                <td className="py-2 px-4 text-slate-500">Median execution (3 runs)</td>
                <td className="py-2 px-4 font-mono">{q.before.median_ms} ms</td>
                <td className="py-2 px-4 font-mono">{q.after.median_ms} ms</td>
              </tr>
              <tr>
                <td className="py-2 px-4 text-slate-500">Scan plan</td>
                <td className="py-2 px-4">{q.before.scan}</td>
                <td className="py-2 px-4">{q.after.scan}</td>
              </tr>
            </tbody>
          </table>
        </div>
      ))}

      {explainError && (
        <div className="p-3.5 rounded-lg bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-900 text-xs text-rose-800 dark:text-rose-300">
          AI explanation failed: {explainError}
        </div>
      )}
      {explanation && (
        <div className="p-4 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm text-xs text-slate-700 dark:text-slate-300 whitespace-pre-wrap">
          {explanation}
        </div>
      )}

      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800">
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">Covering indexes created in the sandbox</p>
          <p className="text-[11px] text-slate-500">Source: sql/05_performance.sql. Rollback statements are recorded in the report.</p>
        </div>
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 text-slate-500 uppercase tracking-wider font-semibold">
            <tr>
              <th className="py-2.5 px-4">Index</th>
              <th className="py-2.5 px-4">Definition</th>
              <th className="py-2.5 px-4">Size</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {summary.indexes.map((idx: any) => (
              <tr key={idx.name}>
                <td className="py-2 px-4 font-mono">{idx.name}</td>
                <td className="py-2 px-4 font-mono">{idx.definition}</td>
                <td className="py-2 px-4 font-mono">{idx.size_kb.toLocaleString()} kB</td>
              </tr>
            ))}
          </tbody>
        </table>
        {liveNotice && (
          <p className="p-3 text-xs text-slate-500 border-t border-slate-200 dark:border-slate-800">{liveNotice} Live rows found: {liveIndexes.length}.</p>
        )}
      </div>

      <p className="text-[11px] text-slate-400">Sources: {summary.source_files.join(', ')}. Full report: docs/performance_report.md.</p>
    </div>
  );
};