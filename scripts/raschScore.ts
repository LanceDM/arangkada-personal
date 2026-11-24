/**
 * The study's Rasch analysis: every pre-test and
 * post-test scored by WLE at the frozen calibration-day difficulties, the
 * gains, the group's paired test and d_z, the items and the routing check,
 * and the same with unanswered items treated as not given, as a sensitivity
 * analysis (amendment 5).
 *
 *   npx tsx scripts/raschScore.ts <responses.csv>
 *     [--calibration analysis/rasch/frozen-calibration.json] [--design <design>.json] [--out analysis/rasch/output]
 *
 * Writes persons.csv, items.csv, routing.csv and summary.txt. The output
 * holds player codes: its folder is git-ignored. Exploratory: there is no
 * comparison group.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TwoStageDesign } from '@/domain/assessment/twoStageDesign';
import type { FrozenCalibration } from './lib/rasch/anchoredScoring';
import { scoreAnchored } from './lib/rasch/anchoredScoring';
import { readResponses } from './lib/rasch/responseCsv';

const args = process.argv.slice(2);
const flag = (name: string, fallback: string | undefined) => {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : fallback;
};
const flagValues = new Set(['--calibration', '--design', '--out'].map(f => args.indexOf(f) + 1).filter(i => i > 0));
const input = args.find((a, i) => !a.startsWith('--') && !flagValues.has(i));
if (!input) {
  console.error('usage: npx tsx scripts/raschScore.ts <responses.csv> [--calibration <file>] [--design <file>] [--out <dir>]');
  process.exit(1);
}
const calibration = JSON.parse(readFileSync(flag('--calibration', 'analysis/rasch/frozen-calibration.json')!, 'utf8')) as FrozenCalibration;
const designPath = flag('--design', undefined);
const design = designPath ? (JSON.parse(readFileSync(designPath, 'utf8')) as TwoStageDesign) : undefined;
const out = flag('--out', 'analysis/rasch/output')!;
mkdirSync(out, { recursive: true });

const report = scoreAnchored(readResponses(readFileSync(input, 'utf8')), calibration, design);

const cell = (v: string | number | boolean | null) => (v === null ? '' : typeof v === 'boolean' ? (v ? 1 : 0) : v);
const table = (header: string[], body: (string | number | boolean | null)[][]) =>
  [header.join(','), ...body.map(r => r.map(cell).join(','))].join('\n') + '\n';

writeFileSync(join(out, 'persons.csv'), table(
  ['player_code', 'theta_pre', 'se_pre', 'score_pre', 'items_pre', 'theta_post', 'se_post', 'score_post', 'items_post', 'gain', 'gain_se', 'gain_beyond_error',
    'unanswered_pre', 'unanswered_post', 'theta_pre_answered_only', 'theta_post_answered_only', 'gain_answered_only'],
  report.persons.map(p => [p.playerCode, p.pre.theta, p.pre.se, p.pre.score, p.pre.items,
    p.post?.theta ?? null, p.post?.se ?? null, p.post?.score ?? null, p.post?.items ?? null, p.gain, p.gainSe, p.gainBeyondError,
    p.unanswered.pre, p.unanswered.post, p.answeredOnly.pre?.theta ?? null, p.answeredOnly.post?.theta ?? null, p.answeredOnly.gain]),
));
writeFileSync(join(out, 'items.csv'), table(
  ['item_id', 'competency', 'status', 'difficulty', 'se', 'pct_correct_pre', 'n_pre', 'pct_correct_post', 'n_post', 'post_residual', 'infit', 'outfit', 'unanswered_pre', 'unanswered_post'],
  report.items.map(i => [i.itemId, i.competency, i.status, i.difficulty, i.se, i.pctCorrectPre, i.nPre,
    i.pctCorrectPost, i.nPost, i.postResidual, i.infit, i.outfit, i.unansweredPre, i.unansweredPost]),
));
writeFileSync(join(out, 'routing.csv'), table(
  ['player_code', 'routing_score', 'routing_cuts', 'routed', 'consistent', 'most_informative_at_final_theta'],
  report.routing.map(r => [r.playerCode, r.routingScore, r.cuts ? r.cuts.join('|') : null, r.routed, r.consistent, r.mostInformative]),
));

const f = (x: number, d = 3) => x.toFixed(d);
const g = report.gain;
const a = report.gainAnsweredOnly;
const left = (sitting: 'pre' | 'post') => report.persons.reduce((sum, p) => sum + p.unanswered[sitting], 0);
const lines = [
  `Calibration ${report.calibrationId}: ${report.scaleItems} items on the frozen scale`,
  `Pre-tests: ${report.pre.n}; Ability Estimation Error (RMSE of SE) ${f(report.pre.rmse)}; WLE reliability ${f(report.pre.reliability)}; KR-20 ${f(report.kr20Pre)}`,
  report.post
    ? `Post-tests: ${report.post.n}; Ability Estimation Error (RMSE of SE) ${f(report.post.rmse)}; WLE reliability ${f(report.post.reliability)}`
    : 'Post-tests: fewer than two',
  g
    ? `Gain (logits): mean ${f(g.mean)}, 95% CI [${f(g.meanCi[0])}, ${f(g.meanCi[1])}]; paired t(${g.df}) = ${f(g.t)}, p = ${f(g.p, 4)}; `
      + `d_z = ${f(g.dz)}, 95% CI [${f(g.dzCi[0])}, ${f(g.dzCi[1])}]; gains beyond 1.96 SE: ${g.beyondError} of ${g.n}`
    : 'Gain: fewer than two pairs',
  `Unanswered items, scored wrong: ${left('pre')} on the pre-tests, ${left('post')} on the post-tests`,
  a
    ? `Sensitivity, unanswered as not given: mean gain ${f(a.mean)}, 95% CI [${f(a.meanCi[0])}, ${f(a.meanCi[1])}]; d_z = ${f(a.dz)}`
    : 'Sensitivity, unanswered as not given: fewer than two pairs',
  `Routing re-checked (score, cut points${design ? ', the design' : ''}): ${report.routing.filter(r => !r.consistent).length} of ${report.routing.length} inconsistent`,
  ...(report.designMatchesCalibration === false ? ['WARNING: the design was not built from this calibration'] : []),
  `Post-test answers at another revision than the pre-test: ${report.revisionChanges.length}`,
  `Routed to a block other than the most informative at the final post-test WLE: `
    + `${report.routing.filter(r => r.mostInformative && r.routed !== r.mostInformative).length} of ${report.routing.length}`,
  'Exploratory: one group, no comparison group. Gains show the course teaches; they are not evidence of the optimization.',
];
writeFileSync(join(out, 'summary.txt'), lines.join('\n') + '\n');
console.log(lines.join('\n'));
