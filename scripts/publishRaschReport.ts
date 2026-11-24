/**
 * Puts the Rasch analysis where the admin area's IRT section reads it,
 * `irt_reports/current`. The page computes no Rasch
 * estimate: it shows what this script publishes.
 *
 *   npx tsx scripts/publishRaschReport.ts <responses.csv>
 *     [--calibration analysis/rasch/frozen-calibration.json]
 *     [--design analysis/rasch/post-test-design.json] [--project <id>]
 *
 * It runs `scoreAnchored` (what `raschScore.ts` writes) and, with the design,
 * its routing table and each block's information curve, over the same
 * responses the analysis reads, and replaces the report whole. Run it on
 * calibration day, on the pre-tests, and again after the post-tests. The
 * design defaults to the committed one when it exists, and must be the one
 * published at `test_designs/post`.
 *
 * The report names participants by code only. It refuses the emulator test
 * kit's `PH-` placeholders anywhere but the emulators. No client may write
 * the path, and only an admin reads it (firestore.rules).
 *
 * The developers' step: it runs on a developer's machine with the service
 * account - GOOGLE_APPLICATION_CREDENTIALS set to the key's path, which this
 * script never names, reads or prints. Against the emulators instead, set
 * FIRESTORE_EMULATOR_HOST and pass `--project demo-arangkada`.
 */
import { existsSync, readFileSync } from 'node:fs';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { IRT_REPORT_PATH } from '@/domain/assessment/irtReport';
import { readTwoStageDesign } from '@/domain/assessment/twoStageDesign';
import type { FrozenCalibration } from './lib/rasch/anchoredScoring';
import { irtPublishRefusals, irtReportOf } from './lib/rasch/irtReport';
import { readResponses } from './lib/rasch/responseCsv';

const args = process.argv.slice(2);
const flag = (name: string, fallback: string | undefined) => {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : fallback;
};
const flagValues = new Set(['--calibration', '--design', '--project'].map(f => args.indexOf(f) + 1).filter(i => i > 0));
const input = args.find((a, i) => !a.startsWith('--') && !flagValues.has(i));
if (!input) {
  console.error('usage: npx tsx scripts/publishRaschReport.ts <responses.csv> [--calibration <file>] [--design <file>] [--project <id>]');
  process.exit(1);
}
const projectId = flag('--project', undefined);
const calibration = JSON.parse(readFileSync(flag('--calibration', 'analysis/rasch/frozen-calibration.json')!, 'utf8')) as FrozenCalibration;
const designPath = flag('--design', existsSync('analysis/rasch/post-test-design.json') ? 'analysis/rasch/post-test-design.json' : undefined);
const design = designPath ? readTwoStageDesign(JSON.parse(readFileSync(designPath, 'utf8')) as Record<string, unknown>) : undefined;
if (design === null) {
  console.error(`${designPath} is not a two-stage design.`);
  process.exit(1);
}

const report = irtReportOf(readResponses(readFileSync(input, 'utf8')), calibration, design, Date.now());
const emulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
const refusals = irtPublishRefusals(report, { projectId, emulator });
if (refusals.length > 0) {
  console.error(`Nothing written:\n- ${refusals.join('\n- ')}`);
  process.exit(1);
}

initializeApp(projectId ? { projectId } : undefined);
const db = getFirestore();
const target = `${projectId ?? "the credential's project"}${emulator ? ' (emulators)' : ''}`;

if (design) {
  const published = await db.doc('test_designs/post').get();
  if (published.exists && published.get('designId') !== design.designId) {
    console.error(`On ${target}, test_designs/post holds design ${String(published.get('designId'))}, not ${design.designId}. Nothing written.`);
    process.exit(1);
  }
  if (!published.exists) console.warn(`Note: design ${design.designId} is not published on ${target} yet.`);
}

await db.doc(IRT_REPORT_PATH).set(report);
const postTests = report.persons.filter(p => p.thetaPost !== null).length;
console.log(
  `Published the Rasch report to ${IRT_REPORT_PATH} on ${target}: calibration ${report.calibrationId}, `
  + `${design ? `design ${design.designId}` : 'no design'}, ${report.persons.length} pre-test(s), ${postTests} post-test(s)`
  + `${report.placeholder ? ', PLACEHOLDER data' : ''}.`,
);
