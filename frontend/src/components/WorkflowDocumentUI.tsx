'use client';

export function WorkflowFormSection({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-xl border border-gray-200 bg-white">
      <div className="border-b border-gray-200 bg-slate-50 px-4 py-3">
        <h3 className="text-sm font-bold text-gray-900">{title}</h3>
        {description && (
          <p className="mt-0.5 text-sm leading-5 text-gray-500">
            {description}
          </p>
        )}
      </div>
      <div className="p-4">{children}</div>
    </section>
  );
}

export type WorkflowStageStatus = 'completed' | 'active' | 'pending';

export type WorkflowArrowStage = {
  label: string;
  description?: string;
  status: WorkflowStageStatus;
  number?: string | number;
  onClick?: () => void;
  disabled?: boolean;
  selected?: boolean;
  meta?: string;
};

const stageLabels: Record<WorkflowStageStatus, string> = {
  completed: 'Hoàn thành',
  active: 'Đang thực hiện',
  pending: 'Chưa bắt đầu',
};

export function WorkflowArrowStepper({
  stages,
  title = 'Tiến trình xử lý',
}: {
  stages: WorkflowArrowStage[];
  title?: string;
}) {
  return (
    <section className="rounded-lg border bg-white p-4">
      {title && <h3 className="mb-3 font-semibold">{title}</h3>}
      <ol className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
        {stages.map((stage, index) => {
          const current = stage.selected ?? stage.status === 'active';
          const className = `flex w-full items-start gap-3 rounded-md border px-3 py-2 text-left ${
            current ? 'border-primary-700 bg-primary-50' : 'bg-white'
          }`;
          const content = (
            <>
              <span aria-hidden="true" className={`inline-grid size-7 shrink-0 place-items-center rounded-full text-sm font-semibold tabular-nums ${stage.status === 'completed' ? 'bg-green-50 text-green-800' : 'bg-slate-100 text-slate-700'}`}>
                {stage.status === 'completed' ? '✓' : (stage.number ?? index + 1)}
              </span>
              <span className="min-w-0">
                <span className="block break-words font-semibold">{stage.label}</span>
                <span className="block break-words text-sm text-slate-600">{stage.description || stage.meta || stageLabels[stage.status]}</span>
                {stage.description && stage.meta && <span className="block break-words text-sm text-slate-600">{stage.meta}</span>}
              </span>
            </>
          );
          return (
            <li key={index} aria-label={`Bước ${stage.number ?? index + 1}: ${stageLabels[stage.status]}`} aria-current={current ? 'step' : undefined}>
              {stage.onClick ? (
                <button type="button" onClick={stage.onClick} disabled={stage.disabled} className={className}>
                  {content}
                </button>
              ) : <div className={className}>{content}</div>}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

export function WorkflowStageStepper({
  stages,
}: {
  stages: Array<{
    label: string;
    description: string;
    status: WorkflowStageStatus;
    number?: string | number;
  }>;
}) {
  return <WorkflowArrowStepper stages={stages} />;
}
