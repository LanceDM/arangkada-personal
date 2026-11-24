/**
 * Puts the post-test's frozen design where the app reads it,
 * `test_designs/post`. Until it is there, no post-test
 * opens.
 *
 *   npx tsx scripts/publishPostTestDesign.ts [<design>.json] [--project <id>]
 *
 * The file defaults to `analysis/rasch/post-test-design.json`, written by
 * `raschAssemble.ts`. The design is checked first: its blocks and cuts, its id
 * recomputed, and every item a switched-on `test` item of the bank. It is
 * written once. The same design again is reported and left; a different one
 * is refused, because post-tests may already have been routed by the first.
 * No client may write the path (firestore.rules).
 *
 * The developers' step: it runs on a developer's machine with the service
 * account - GOOGLE_APPLICATION_CREDENTIALS set to the key's path, which this
 * script never names, reads or prints. Against the emulators instead, set
 * FIRESTORE_EMULATOR_HOST and pass `--project demo-arangkada`.
 */
import { readFileSync } from 'node:fs';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { readTwoStageDesign, twoStageDesignProblems } from '@/domain/assessment/twoStageDesign';
import { designIdOf } from './lib/rasch/twoStageAssembly';

const args = process.argv.slice(2);
const at = args.indexOf('--project');
const projectId = at >= 0 ? args[at + 1] : undefined;
const path = args.find((a, i) => !a.startsWith('--') && (at < 0 || i !== at + 1)) ?? 'analysis/rasch/post-test-design.json';

const design = readTwoStageDesign(JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>);
if (!design) {
  console.error(`${path} is not a two-stage design.`);
  process.exit(1);
}
const problems = twoStageDesignProblems(design);
if (designIdOf(design) !== design.designId) problems.push(`designId ${design.designId} is not the id of these blocks and cuts`);
if (problems.length > 0) {
  console.error(`${path} cannot be used:\n- ${problems.join('\n- ')}`);
  process.exit(1);
}

initializeApp(projectId ? { projectId } : undefined);
const db = getFirestore();
const target = `${projectId ?? "the credential's project"}${process.env.FIRESTORE_EMULATOR_HOST ? ' (emulators)' : ''}`;

const ids = [...design.routing, ...design.easy, ...design.medium, ...design.hard];
const items = await db.getAll(...ids.map(id => db.doc(`quiz_items/${id}`)));
const unusable = items
  .filter(snap => !snap.exists || snap.get('use') !== 'test' || snap.get('isActive') !== true)
  .map(snap => snap.id);
if (unusable.length > 0) {
  console.error(`On ${target}, these design items are not switched-on test items: ${unusable.join(', ')}. Nothing written.`);
  process.exit(1);
}

const ref = db.doc('test_designs/post');
const existing = await ref.get();
if (existing.exists) {
  if (existing.get('designId') === design.designId) {
    console.log(`Design ${design.designId} is already published on ${target}. Nothing written.`);
    process.exit(0);
  }
  console.error(`On ${target}, test_designs/post holds design ${String(existing.get('designId'))}, not ${design.designId}. A design is never replaced.`);
  process.exit(1);
}
await ref.create(design);
console.log(`Published design ${design.designId} (calibration ${design.calibrationId}, cut points [${design.cuts.join(', ')}]) to ${target}.`);
