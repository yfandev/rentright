// Live check of the official-source research module. Prints exactly what was retrieved
// live, what fell back to the dated snapshot, and which sources blocked automated access.
//   npm run research:check
import { createResearcher } from '../server/research/research.js';

const r = createResearcher({ contextKey: process.env.CONTEXT_DEV_API_KEY || null });
const t = Date.now();
const out = await r.research();
console.log(`Research finished in ${Date.now() - t} ms. Context.dev: ${out.mode.contextDev ? 'enabled' : 'not configured (direct fetch only)'}`);
console.log(`Rules retrieved live: ${out.mode.liveRules}/${out.mode.totalRules}\n`);
for (const d of out.diagnostics) {
  console.log(`${d.ok ? 'OK  ' : 'FAIL'} ${d.source.padEnd(15)} via=${d.via || '-'} ${d.ms}ms ${d.error ? `error=${d.error}` : ''}`);
}
console.log(`\nRate table: ${out.rates.retrieval} (${out.rates.rows.length} periods) newest=${JSON.stringify(out.rates.rows[0])}`);
for (const n of out.rates.notes) console.log(`  note: ${n}`);
console.log('');
for (const [id, v] of Object.entries(out.rules)) {
  console.log(`${id.padEnd(28)} ${v.retrieval.padEnd(9)} ${v.passageKind.padEnd(10)} ${v.note ? `[${v.note}] ` : ''}${(v.passage || '').slice(0, 80)}`);
}
