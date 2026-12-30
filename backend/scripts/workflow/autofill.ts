import { docx, p, PDF, ANNEX } from './fixtures';
import { Harness, User } from './harness';

/** Quy trình từ bộ khởi tạo với mẫu tối giản tự tạo: đủ để chạy đường đi, không đại diện bố cục mẫu thật. */
export async function presetWorkflow(h: Harness, admin: User, presetCode: string, code = presetCode, change: (draft: any) => void = () => undefined) {
  const workflow = await h.ok(admin, 'POST', '/v2/admin/workflows', { code, presetCode });
  for (const document of Object.values<any>(workflow.draft.documents)) {
    const buffer = docx(p(document.title) + (document.numberField ? p('Số {{SoVanBan}}') : '') + (document.dateField ? p('Ngày {{Ngay}} tháng {{Thang}} năm {{Nam}}') : ''));
    await h.attach(admin, workflow.id, document.code, (await h.template(admin, document.code, buffer)).versionId);
  }
  await h.editDraft(admin, workflow.id, (draft) => { h.decide(draft); change(draft); });
  const release = await h.publish(admin, workflow.id);
  return { workflowId: workflow.id as string, release };
}

const fallback = (field: any): any => ({ integer: Math.max(field.min ?? 1, 1), money: 1_000_000, decimal: '8', date: '2027-02-01', datetime: '2027-02-01T09:00:00+07:00', boolean: true, select: field.options?.[0]?.code, list: ['Căn cứ thử'], table: undefined } as any)[field.type] ?? (field.type === 'text' && field.pattern ? '0101234567' : `Thử ${field.label}`);

/** Đi hết quy trình bằng API như người dùng, dừng trước bước chỉ định nếu có. */
export async function drive(h: Harness, people: { author: User; reviewer: User; approver: User }, id: string, values: Record<string, any> = {}, stopAt?: string) {
  for (let guard = 0; guard < 80; guard += 1) {
    const view = await h.current(people.author, id);
    if (view.status === 'COMPLETED' || view.status === 'CANCELLED' || view.activeStep === stopAt) return view;
    if (view.blocked) throw new Error(`${view.title}: ${view.blocked.message}`);
    const step = view.steps.find((item: any) => item.key === view.activeStep);
    if (step.type === 'REVIEW' || step.type === 'APPROVAL') {
      if (view.status !== 'IN_REVIEW') { await h.act(people.author, id, view.status === 'REWORK' ? 'RESUBMIT' : 'SUBMIT', { recipientId: step.type === 'REVIEW' ? people.reviewer.id : people.approver.id }); continue; }
      if (step.type === 'REVIEW') await h.act(people.reviewer, id, 'FORWARD', { recipientId: people.approver.id }); else await h.act(people.approver, id, 'FINAL_APPROVE');
      continue;
    }
    const changes: Record<string, any> = {};
    for (const item of step.fields.filter((entry: any) => entry.editable)) {
      const field = view.fields[item.key];
      if (Object.prototype.hasOwnProperty.call(values, item.key)) changes[item.key] = typeof values[item.key] === 'function' ? values[item.key](view.data[item.key]) : values[item.key];
      else if (item.required && (view.data[item.key] === null || view.data[item.key] === '') && field.type !== 'table') changes[item.key] = fallback(field);
    }
    if (Object.keys(changes).length) await h.save(people.author, id, changes);
    const fresh = await h.current(people.author, id);
    const active = fresh.steps.find((item: any) => item.key === fresh.activeStep);
    for (const item of active.fields.filter((entry: any) => fresh.fields[entry.key].type === 'file' && !fresh.data[entry.key])) await h.upload(people.author, id, item.key, ANNEX('THỬ'), 'phu-luc.docx');
    for (const item of active.fields.filter((entry: any) => entry.editable && entry.required && fresh.data[entry.key] === null && fresh.fields[entry.key].type !== 'table')) await h.save(people.author, id, { [item.key]: values[item.key] ?? fallback(fresh.fields[item.key]) });
    for (const item of active.attachments.filter((entry: any) => entry.required && !fresh.artifacts.some((artifact: any) => artifact.code === entry.code))) await h.upload(people.author, id, item.code, PDF, `${item.code}.pdf`);
    await h.act(people.author, id, 'COMPLETE');
  }
  throw new Error('Quy trình không kết thúc');
}
