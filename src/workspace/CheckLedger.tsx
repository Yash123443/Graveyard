import type { StageRow } from './result';
import './check-ledger.css';

interface Props {
  original: StageRow[];
  patched: StageRow[];
}

type Tone = 'pass' | 'fail' | 'other';

function tone(status: string): Tone {
  const s = status.trim().toLowerCase();
  if (['passed', 'pass', 'ok', 'success', 'succeeded'].includes(s)) return 'pass';
  if (['failed', 'fail', 'error', 'errored'].includes(s)) return 'fail';
  return 'other';
}

function Cell({ row, side }: { row: StageRow | undefined; side: string }) {
  if (!row) {
    return (
      <>
        <span aria-hidden="true">{'\u2014'}</span>
        <span className="check-ledger-sr">{`Not recorded ${side}`}</span>
      </>
    );
  }
  const t = row.testCounts;
  return (
    <>
      <span className="check-ledger-status" data-tone={tone(row.status)}>
        <span className="check-ledger-mark" aria-hidden="true" />
        {row.status.replaceAll('-', ' ')}
      </span>
      <span className="check-ledger-facts">
        {row.exitCode !== null && row.exitCode !== 0 ? <span>{`Exit ${row.exitCode}`}</span> : null}
        {row.durationMs !== null ? <span>{`${row.durationMs} ms`}</span> : null}
        {t ? <span>{`Tests: ${t.passed} passed, ${t.failed} failed, ${t.total} total`}</span> : null}
      </span>
    </>
  );
}

export default function CheckLedger({ original, patched }: Props) {
  if (original.length === 0 && patched.length === 0) return null;

  const hasPatched = patched.length > 0;
  const before = new Map(original.map(row => [row.stage, row]));
  const after = new Map(patched.map(row => [row.stage, row]));
  const order = [...new Set([...before.keys(), ...after.keys()])];
  const firstFail = original.find(row => tone(row.status) === 'fail')?.stage;

  return (
    <section className="check-ledger">
      <table className="check-ledger-table">
        <caption>Check ledger</caption>
        <thead>
          <tr>
            <th scope="col">Check</th>
            <th scope="col">Original</th>
            {hasPatched ? <th scope="col">After patch</th> : null}
          </tr>
        </thead>
        <tbody>
          {order.map((stage) => {
            const o = before.get(stage);
            const p = after.get(stage);
            const fracture = stage === firstFail;
            const repaired = !!o && !!p && tone(o.status) === 'fail' && tone(p.status) === 'pass';
            return (
              <tr
                key={stage}
                data-fracture={fracture ? 'true' : undefined}
                data-repaired={repaired ? 'true' : undefined}
              >
                <th scope="row">
                  <span className="check-ledger-name">{stage}</span>
                  {fracture ? <span className="check-ledger-tag">First failure</span> : null}
                </th>
                <td>
                  <Cell row={o} side="in the original run" />
                </td>
                {hasPatched ? (
                  <td>
                    <Cell row={p} side="after the patch" />
                  </td>
                ) : null}
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}
