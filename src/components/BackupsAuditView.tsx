import { DatabaseBackup, Download, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { TranslationKey } from '../lib/i18n.ts';
import { hasPermission } from '../lib/rbac.ts';
import {
  exportTenantSnapshot,
  recordBackupMetadata,
  writeAuditLog,
} from '../services/posDatabase.ts';
import type { AuditLog, BackupRecord, Tenant, TenantMember } from '../types/pos.ts';

interface BackupsAuditViewProps {
  t: (k: TranslationKey) => string;
  tenant: Tenant;
  member: TenantMember;
  backups: BackupRecord[];
  auditLogs: AuditLog[];
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

export function BackupsAuditView({
  t,
  tenant,
  member,
  backups,
  auditLogs,
  onNotify,
}: BackupsAuditViewProps) {
  const [label, setLabel] = useState(`Snapshot ${new Date().toISOString().slice(0, 10)}`);
  const [retentionDays, setRetentionDays] = useState(30);
  const [creating, setCreating] = useState(false);
  const [auditSearch, setAuditSearch] = useState('');

  const canBackup = hasPermission(member, 'backups.manage');
  const canAudit = hasPermission(member, 'audit.view');

  const filteredLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    if (!q) return auditLogs;
    return auditLogs.filter(
      (l) =>
        l.action.toLowerCase().includes(q) ||
        l.entityType.toLowerCase().includes(q) ||
        (l.details ?? '').toLowerCase().includes(q)
    );
  }, [auditLogs, auditSearch]);

  const handleCreateBackup = async () => {
    if (!canBackup) {
      onNotify('error', t('permissionDeniedNotice'));
      return;
    }
    setCreating(true);
    try {
      const snapshot = await exportTenantSnapshot(tenant.id);
      const jsonText = JSON.stringify(snapshot, null, 2);
      const buf = new TextEncoder().encode(jsonText);
      const digest = await crypto.subtle.digest('SHA-256', buf);
      const checksum = Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');

      await recordBackupMetadata({
        tenantId: tenant.id,
        label: label.trim() || 'Manual Backup',
        recordCount: snapshot.recordCount,
        checksum,
        retentionDays,
        actorUid: member.uid,
      });

      await writeAuditLog({
        tenantId: tenant.id,
        actorUid: member.uid,
        actorEmail: member.email,
        action: 'BACKUP_CREATED',
        entityType: 'backup',
        entityId: checksum.slice(0, 12),
        details: `${snapshot.recordCount} records · SHA-256 ${checksum.slice(0, 16)}`,
      });

      const blob = new Blob([jsonText], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `roguebyte-backup-${tenant.id}-${Date.now()}.json`;
      a.click();
      URL.revokeObjectURL(url);

      onNotify('success', `Backup snapshot downloaded (${snapshot.recordCount} records).`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Backup failed.');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold">{t('navBackups')}</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          Verified SHA-256 tenant snapshots, retention policies, and immutable security audit logs.
        </p>
      </div>

      {/* Backup Panel */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <DatabaseBackup className="w-4 h-4 text-blue-600" />
            <h2 className="text-sm font-bold">{t('createBackup')}</h2>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Backup label"
              className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
            <select
              value={retentionDays}
              onChange={(e) => setRetentionDays(Number(e.target.value))}
              className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            >
              <option value={7}>Retain 7 days</option>
              <option value={30}>Retain 30 days</option>
              <option value={90}>Retain 90 days</option>
              <option value={365}>Retain 365 days</option>
            </select>
            <button
              type="button"
              disabled={creating || !canBackup}
              onClick={() => void handleCreateBackup()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-semibold cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              {creating ? t('processing') : t('downloadBackup')}
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="py-2 text-left font-medium">Snapshot Label</th>
                <th className="py-2 text-right font-medium">Records</th>
                <th className="py-2 text-right font-medium">Retention</th>
                <th className="py-2 text-left font-medium pl-4">SHA-256 Verification</th>
              </tr>
            </thead>
            <tbody>
              {backups.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-6 text-center text-slate-500">
                    No backup snapshots created yet.
                  </td>
                </tr>
              ) : (
                backups.map((b) => (
                  <tr key={b.id} className="border-b border-slate-100 dark:border-slate-800/60">
                    <td className="py-2.5 font-semibold">{b.label}</td>
                    <td className="py-2.5 text-right font-mono tabular-nums">{b.recordCount}</td>
                    <td className="py-2.5 text-right font-mono">{b.retentionDays ?? 30}d</td>
                    <td className="py-2.5 pl-4 font-mono text-[11px] text-slate-500 truncate max-w-xs">
                      {b.checksum}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Audit Log Panel */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-bold">{t('auditLogTitle')}</h2>
          <div className="relative w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={auditSearch}
              onChange={(e) => setAuditSearch(e.target.value)}
              placeholder="Filter action or entity..."
              className="w-full ps-8 pe-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
            />
          </div>
        </div>

        {!canAudit ? (
          <p className="text-xs text-slate-500">{t('permissionDeniedNotice')}</p>
        ) : (
          <div className="overflow-x-auto max-h-96 overflow-y-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="py-2 text-left font-medium">Action</th>
                  <th className="py-2 text-left font-medium">Entity</th>
                  <th className="py-2 text-left font-medium">Details</th>
                  <th className="py-2 text-left font-medium">Actor</th>
                </tr>
              </thead>
              <tbody>
                {filteredLogs.map((log) => (
                  <tr key={log.id} className="border-b border-slate-100 dark:border-slate-800/60">
                    <td className="py-2 font-mono font-semibold text-blue-700 dark:text-blue-400">
                      {log.action}
                    </td>
                    <td className="py-2 font-mono text-slate-500">
                      {log.entityType} · {log.entityId.slice(0, 12)}
                    </td>
                    <td className="py-2 text-slate-700 dark:text-slate-300">{log.details}</td>
                    <td className="py-2 font-mono text-[11px] text-slate-500">
                      {log.actorEmail ?? log.actorUid}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
