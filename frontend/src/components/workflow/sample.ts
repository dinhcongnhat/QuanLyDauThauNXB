import type { FieldDef, WorkflowDraft } from '@/lib/workflow-types';

/** Dữ liệu giả để xem thử. Không lấy dữ liệu của hồ sơ thật. */
function sampleValue(field: FieldDef, index = 1): any {
  switch (field.type) {
    case 'integer': return Math.max(field.min ?? 1, field.min ?? index);
    case 'money': return 120_000_000 * index;
    case 'decimal': return '10';
    case 'date': return '2027-01-15';
    case 'datetime': return '2027-01-15T02:00:00.000Z';
    case 'boolean': return true;
    case 'select': return field.options?.find((option) => !option.retired)?.code ?? null;
    case 'multiselect': return field.options?.slice(0, 1).map((option) => option.code) ?? [];
    case 'list': return ['Căn cứ mẫu thứ nhất', 'Căn cứ mẫu thứ hai'];
    case 'table': return [1, 2].map((row) => ({ id: `mau-${row}`, ...Object.fromEntries(Object.values(field.columns || {}).map((column) => [column.key, sampleValue(column, row)])) }));
    case 'file': return null;
    default: return `${field.label} mẫu${index > 1 ? ` ${index}` : ''}`;
  }
}

export function sampleInput(draft: WorkflowDraft): { data: Record<string, any>; source: Record<string, any> } {
  const data: Record<string, any> = {};
  const source: Record<string, any> = { title: 'Hồ sơ nguồn mẫu', cycle: 1, row: {} };
  for (const field of Object.values(draft.fields)) {
    if (field.source.kind === 'INPUT') { const value = sampleValue(field); if (value !== null) data[field.key] = value; }
    if (field.source.kind === 'SOURCE') {
      const keys = field.source.path.split('.');
      const last = keys.pop()!;
      const target = keys.reduce((value, key) => (value[key] ??= {}), source);
      target[last] ??= sampleValue(field);
    }
  }
  return { data, source };
}
