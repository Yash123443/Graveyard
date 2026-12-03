import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import type { ResultModel } from './result';
import HalloweenMark from './HalloweenMark';
import HauntedTrim from './HauntedTrim';

type RoleId = 'analyst' | 'fixer' | 'tester';

interface Props {
  stage?: string | null;
  model?: ResultModel | null;
  compact?: boolean;
  active?: boolean;
}

interface Role {
  id: RoleId;
  name: string;
  cue: string;
  intake: string;
  missing: string;
}

const ROLES: Role[] = [
  {
    id: 'analyst',
    name: 'Analyst',
    cue: 'Diagnosis',
    intake: 'Traces a failed check back to the code that caused it.',
    missing: 'No diagnosis was recorded for this case.',
  },
  {
    id: 'fixer',
    name: 'Fixer',
    cue: 'Patch',
    intake: 'Prepares a targeted patch in an isolated copy of the repository.',
    missing: 'No proposal was recorded for this case.',
  },
  {
    id: 'tester',
    name: 'Tester',
    cue: 'Verification',
    intake: 'Reruns the build and the original tests to see whether the proposed fix holds.',
    missing: 'No verification was recorded for this case.',
  },
];

const STAGE_ROLE: Record<string, RoleId> = {
  analyzing: 'analyst',
  diagnosing: 'analyst',
  repairing: 'fixer',
  building: 'tester',
  testing: 'tester',
  verifying: 'tester',
};

function reportText(id: RoleId, model: ResultModel): string | undefined {
  if (id === 'analyst') return model.diagnosis?.summary || model.diagnosis?.rootCause || model.kiroReview?.overview;
  if (id === 'fixer') return model.proposal?.summary;
  return model.verification?.detail || model.verification?.reason.replaceAll('-', ' ');
}

export default function KeeperRegister({ stage = null, model = null, compact = false, active = false }: Props) {
  const liveRole: RoleId | null = !model && stage ? STAGE_ROLE[stage] ?? null : null;
  const [pick, setPick] = useState<RoleId | null>(null);
  const refs = useRef<Record<RoleId, HTMLButtonElement | null>>({
    analyst: null,
    fixer: null,
    tester: null,
  });

  useEffect(() => {
    setPick(null);
  }, [liveRole]);

  const mode = model ? 'report' : stage ? 'progress' : 'intake';
  const selectedId: RoleId = pick ?? liveRole ?? 'analyst';
  const role = ROLES.find((r) => r.id === selectedId) ?? ROLES[0];
  const body = model ? reportText(role.id, model) || role.missing : role.intake;

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = ROLES.findIndex((r) => refs.current[r.id] === e.target);
    if (i < 0) return;
    let next = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (i + 1) % ROLES.length;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (i + ROLES.length - 1) % ROLES.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = ROLES.length - 1;
    if (next < 0) return;
    e.preventDefault();
    const target = ROLES[next].id;
    setPick(target);
    refs.current[target]?.focus();
  };

  return (
    <section className="repair-bench" data-compact={compact} data-role={selectedId} aria-label="The three keepers">
      <HauntedTrim kind="keepers" />
      <div className="bench-top">
        <h2>The keepers</h2>
        {mode !== 'intake' && <span className="bench-mode">{model ? 'Case findings' : stage === 'queued' ? 'Queued' : active ? 'Investigating' : 'Pending'}</span>}
      </div>
      <div className="station-row" role="group" aria-label="Keeper roles" onKeyDown={onKeyDown}>
        {ROLES.map((r) => {
          const live = r.id === liveRole;
          return (
            <button
              key={r.id}
              ref={(el) => {
                refs.current[r.id] = el;
              }}
              type="button"
              className="station-switch"
              data-role={r.id}
              data-live={live ? 'true' : 'false'}
              aria-current={active && live ? 'step' : undefined}
              aria-pressed={r.id === selectedId}
              onClick={() => setPick(r.id)}
            >
              <HalloweenMark kind={r.id} />
              <span className="keeper-name">
                <strong>{r.name}</strong>
                <small>{r.cue}{active && live ? ' · In progress' : ''}</small>
              </span>
              <span className="keeper-marker" aria-hidden="true" />
            </button>
          );
        })}
      </div>
      <div className="spirit-inscription" data-role={role.id} aria-live="polite" aria-atomic="true">
        <HauntedTrim kind="inscription" />
        <strong className="inscription-cue">{role.cue}</strong>
        <p className="inscription-body">
          {body.split(/(`[^`\n]+`)/g).map((part, i) =>
            part.startsWith('`') && part.endsWith('`') && part.length > 1
              ? <code key={i}>{part.slice(1, -1)}</code> : part)}
        </p>
      </div>
    </section>
  );
}
