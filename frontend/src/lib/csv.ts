import { SOURCE_LABEL, STATUS_LABEL, WORK_MODE_LABEL } from '@/lib/constants';
import type { Application } from '@/lib/types';

const cell = (v: unknown) => {
  const s = v == null ? '' : String(v);
  // Quote everything that could break a row, and neutralise spreadsheet formulas.
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

export function applicationsToCsv(apps: Application[]) {
  const header = [
    'Company', 'Role', 'Status', 'Source', 'Priority', 'Applied on', 'Location', 'Work mode',
    'Salary min', 'Salary max', 'Currency', 'Next step', 'Next step due', 'Job link', 'Notes', 'Archived',
  ];
  const rows = apps.map((a) => [
    a.company, a.role, STATUS_LABEL[a.status], SOURCE_LABEL[a.source], ['', 'High', 'Medium', 'Low'][a.priority],
    a.applied_on, a.location, a.work_mode ? WORK_MODE_LABEL[a.work_mode] : '', a.salary_min, a.salary_max,
    a.currency, a.next_action, a.next_action_on, a.job_url, a.notes, a.archived ? 'yes' : 'no',
  ]);
  return [header, ...rows].map((r) => r.map(cell).join(',')).join('\r\n');
}

export function downloadText(filename: string, text: string, type = 'text/csv;charset=utf-8') {
  // BOM so Excel opens UTF-8 (₹, names with accents) correctly.
  const blob = new Blob(['﻿', text], { type });
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
