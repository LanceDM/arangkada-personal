/**
 * Calibration day: CML difficulties of the test items
 * from the complete pre-tests, written once and frozen. Run after the last
 * pre-test, before any post-test opens.
 *
 *   npx tsx scripts/raschCalibrate.ts <responses.csv> [--out analysis/rasch/frozen-calibration.json]
 *
 * Writes the frozen scale as JSON (commit it: the thesis names it by its
 * calibrationId) and the same as CSV beside it, which the optional R
 * cross-check reads. It refuses to overwrite a frozen scale.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { freezeCalibration } from './lib/rasch/anchoredScoring';
import { readResponses } from './lib/rasch/responseCsv';

const args = process.argv.slice(2);
const outAt = args.indexOf('--out');
const out = outAt >= 0 ? args[outAt + 1] : 'analysis/rasch/frozen-calibration.json';
const input = args.find((a, i) => !a.startsWith('--') && (outAt < 0 || i !== outAt + 1));
if (!input || !out?.endsWith('.json')) {
  console.error('usage: npx tsx scripts/raschCalibrate.ts <responses.csv> [--out <file>.json]');
  process.exit(1);
}
if (existsSync(out)) {
  console.error(`${out} exists. A frozen scale is never replaced; remove it by hand only if calibration day itself was wrong.`);
  process.exit(1);
}

const responses = readResponses(readFileSync(input, 'utf8'));
const calibration = freezeCalibration(responses);
writeFileSync(out, JSON.stringify(calibration, null, 2) + '\n');
const csv = out.replace(/\.json$/, '.csv');
writeFileSync(csv, [
  'item_id,competency,status,difficulty,se',
  ...calibration.items.map(i => [i.itemId, i.competency, i.status, i.difficulty ?? '', i.se ?? ''].join(',')),
].join('\n') + '\n');

const counts = (status: string) => calibration.items.filter(i => i.status === status).length;
console.log(`Calibration ${calibration.calibrationId}: ${calibration.players} pre-tests `
  + `(${calibration.extremePlayers} at an extreme score), ${counts('estimated')} items estimated, `
  + `${counts('all-correct')} all-correct and ${counts('all-wrong')} all-wrong left out of the scale. `
  + `${responses.filter(r => r.kind === 'pre' && !r.answered).length} answers left unanswered, scored wrong (amendment 5). `
  + `Wrote ${out} and ${csv}.`);
