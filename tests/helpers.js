import { normalizeFacts } from '../server/engine/facts.js';
import { evaluate } from '../server/engine/evaluate.js';
import { snapshotResearch } from '../server/research/snapshot.js';

export const research = snapshotResearch();

export function run(raw, today = '2026-12-04') {
  const { facts, errors } = normalizeFacts({ deliveryMethod: 'personal', ...raw });
  if (errors.length) throw new Error('unexpected validation errors: ' + JSON.stringify(errors));
  return evaluate(facts, research, { today });
}

export const byId = (report, id) => report.checks.find((c) => c.id === id);
