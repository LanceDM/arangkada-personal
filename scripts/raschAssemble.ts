/**
 * Calibration day, second step: the post-test's design
 * from the frozen scale. Run after `raschCalibrate.ts`, before any post-test
 * opens.
 *
 *   npx tsx scripts/raschAssemble.ts [--calibration analysis/rasch/frozen-calibration.json]
 *     [--out analysis/rasch/post-test-design.json]
 *
 * Writes the design (commit it: every post-test sitting names it by its
 * designId) and, beside it, the routing table its cut points come from. It
 * refuses to overwrite a design, and writes nothing when a block rule or the
 * cut points cannot be met: a person decides. `publishPostTestDesign.ts` then
 * puts it where the app reads it.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import type { FrozenCalibration } from './lib/rasch/anchoredScoring';
import { freezeDesign } from './lib/rasch/twoStageAssembly';

const args = process.argv.slice(2);
const flag = (name: string, fallback: string) => {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : fallback;
};
const calibrationPath = flag('--calibration', 'analysis/rasch/frozen-calibration.json');
const out = flag('--out', 'analysis/rasch/post-test-design.json');
if (!out?.endsWith('.json') || !calibrationPath) {
  console.error('usage: npx tsx scripts/raschAssemble.ts [--calibration <file>] [--out <file>.json]');
  process.exit(1);
}
if (existsSync(out)) {
  console.error(`${out} exists. A design is never replaced once post-tests may have been routed by it.`);
  process.exit(1);
}

const calibration = JSON.parse(readFileSync(calibrationPath, 'utf8')) as FrozenCalibration;
const { design, table, spread } = freezeDesign(calibration);
writeFileSync(out, JSON.stringify(design, null, 2) + '\n');
const tablePath = out.replace(/\.json$/, '.routing.csv');
writeFileSync(tablePath, [
  'routing_score,theta,block,information_easy,information_medium,information_hard',
  ...table.map(r => [r.score, r.theta, r.block, r.information.easy, r.information.medium, r.information.hard].join(',')),
].join('\n') + '\n');

const f = (x: number) => x.toFixed(2);
console.log([
  `Design ${design.designId} from calibration ${design.calibrationId}: cut points [${design.cuts.join(', ')}].`,
  `Routing block: difficulty ${f(spread.min)} to ${f(spread.max)}, mean ${f(spread.mean)}; `
    + `${spread.belowMedian} below and ${spread.aboveMedian} above the pool median `
    + `(pool quartiles ${spread.poolQuartiles.map(f).join(' / ')}).`,
  `Wrote ${out} and ${tablePath}.`,
].join('\n'));
