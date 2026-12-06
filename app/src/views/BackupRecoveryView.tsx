import React, { useState, useEffect } from 'react';
import { HardDrive, Clock, ShieldAlert } from 'lucide-react';

interface BackupRecoveryViewProps {
  apiUrl: string;
}

export const BackupRecoveryView: React.FC<BackupRecoveryViewProps> = ({ apiUrl }) => {
  const [status, setStatus] = useState<any | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      try {
        const res = await fetch(`${apiUrl}/api/backups/status`);
        const json = await res.json();
        if (!res.ok) {
          setError(json.error || 'Failed to load backup status.');
          return;
        }
        setStatus(json);
      } catch (err: any) {
        setError('Failed to connect to backend server: ' + err.message);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [apiUrl]);

  if (loading) {
    return <p className="text-xs text-slate-400">Loading backup status...</p>;
  }
  if (error) {
    return (
      <div className="p-3.5 rounded-lg bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-900 text-xs text-rose-800 dark:text-rose-300">
        {error}
      </div>
    );
  }
  if (!status) {
    return <p className="text-xs text-slate-400">No backup status loaded.</p>;
  }

  const latest = status.latest;

  return (
    <div className="space-y-4">
      <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300">
        This panel only reads backup manifests. It never runs a backup. Backups run from the scheduled task or from backups/backup_routine.ps1.
      </div>

      {status.notice && (
        <div className="p-3.5 rounded-lg bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200">
          {status.notice}
        </div>
      )}

      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center space-x-2">
          <HardDrive className="w-4 h-4 text-sentinel-600 dark:text-sentinel-400" />
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">Latest verified backup</p>
        </div>
        {latest ? (
          <table className="w-full text-left text-xs">
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              <tr><td className="py-2 px-4 text-slate-500">File</td><td className="py-2 px-4 font-mono">{latest.file}</td></tr>
              <tr><td className="py-2 px-4 text-slate-500">Timestamp</td><td className="py-2 px-4 font-mono">{latest.timestamp}</td></tr>
              <tr><td className="py-2 px-4 text-slate-500">Host / port</td><td className="py-2 px-4 font-mono">{latest.host}:{latest.port}</td></tr>
              <tr><td className="py-2 px-4 text-slate-500">Database / user</td><td className="py-2 px-4 font-mono">{latest.database} / {latest.user}</td></tr>
              <tr><td className="py-2 px-4 text-slate-500">Size</td><td className="py-2 px-4 font-mono">{Number(latest.size_bytes).toLocaleString()} bytes</td></tr>
              <tr><td className="py-2 px-4 text-slate-500">TOC entries</td><td className="py-2 px-4 font-mono">{latest.toc_entries}</td></tr>
              <tr><td className="py-2 px-4 text-slate-500">SHA-256</td><td className="py-2 px-4 font-mono break-all">{latest.sha256}</td></tr>
              <tr><td className="py-2 px-4 text-slate-500">Verified</td><td className="py-2 px-4">{latest.verified ? 'Yes, hash and TOC re-checked by the backup script' : 'No'}</td></tr>
              <tr><td className="py-2 px-4 text-slate-500">Restore prerequisite</td><td className="py-2 px-4">{latest.restore_prerequisite}</td></tr>
            </tbody>
          </table>
        ) : (
          <p className="p-4 text-xs text-slate-400">No manifest found.</p>
        )}
      </div>

      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center space-x-2">
          <Clock className="w-4 h-4 text-sentinel-600 dark:text-sentinel-400" />
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">Schedule</p>
        </div>
        <table className="w-full text-left text-xs">
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            <tr><td className="py-2 px-4 text-slate-500">Task</td><td className="py-2 px-4 font-mono">{status.schedule.task_name}</td></tr>
            <tr><td className="py-2 px-4 text-slate-500">Frequency</td><td className="py-2 px-4">{status.schedule.frequency}</td></tr>
            <tr><td className="py-2 px-4 text-slate-500">Installed</td><td className="py-2 px-4">{status.schedule.installed}</td></tr>
            <tr><td className="py-2 px-4 text-slate-500">First scheduled run</td><td className="py-2 px-4">{status.schedule.first_scheduled_run_proof}</td></tr>
          </tbody>
        </table>
      </div>

      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center space-x-2">
          <ShieldAlert className="w-4 h-4 text-sentinel-600 dark:text-sentinel-400" />
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">PITR drill, {status.pitr_drill.date}</p>
        </div>
        <table className="w-full text-left text-xs">
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            <tr><td className="py-2 px-4 text-slate-500">Database</td><td className="py-2 px-4 font-mono">{status.pitr_drill.database}</td></tr>
            <tr><td className="py-2 px-4 text-slate-500">RPO</td><td className="py-2 px-4">{status.pitr_drill.rpo}</td></tr>
            <tr><td className="py-2 px-4 text-slate-500">Replay and promote</td><td className="py-2 px-4">{status.pitr_drill.replay_and_promote_seconds} seconds</td></tr>
            <tr><td className="py-2 px-4 text-slate-500">Whole incident</td><td className="py-2 px-4">{status.pitr_drill.whole_incident_minutes} minutes, including manual WAL staging</td></tr>
            <tr><td className="py-2 px-4 text-slate-500">Caveat</td><td className="py-2 px-4">{status.pitr_drill.caveat}</td></tr>
          </tbody>
        </table>
      </div>

      {status.manifests && status.manifests.length > 0 && (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm">
          <div className="p-4 border-b border-slate-200 dark:border-slate-800">
            <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">Recent manifests</p>
          </div>
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 text-slate-500 uppercase tracking-wider font-semibold">
              <tr>
                <th className="py-2.5 px-4">File</th>
                <th className="py-2.5 px-4">Size</th>
                <th className="py-2.5 px-4">TOC</th>
                <th className="py-2.5 px-4">Verified</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {status.manifests.map((m: any) => (
                <tr key={m.file}>
                  <td className="py-2 px-4 font-mono">{m.file}</td>
                  <td className="py-2 px-4 font-mono">{Number(m.size_bytes).toLocaleString()}</td>
                  <td className="py-2 px-4 font-mono">{m.toc_entries}</td>
                  <td className="py-2 px-4">{m.verified ? 'Yes' : 'No'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <p className="text-[11px] text-slate-400">Full procedure and drill record: backups/restore_test.md.</p>
    </div>
  );
};