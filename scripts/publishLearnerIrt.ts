/**
 * Gives each participant their own IRT result: their row of the Rasch
 * analysis already published at `irt_reports/current`, reshaped, at
 * `users/{uid}/irtResult/summary`, where the progress page reads it.
 *
 *   npx tsx scripts/publishLearnerIrt.ts [--project <id>]            (a dry run: reads, prints, writes nothing)
 *   npx tsx scripts/publishLearnerIrt.ts [--project <id>] --write    (adds the missing summaries)
 *   npx tsx scripts/publishLearnerIrt.ts [--project <id>] --write --replace
 *                                                                    (also refreshes summaries this script wrote before)
 *
 * It changes no existing record. It reads `irt_reports/current`, each code's
 * `participants/{code}` (for the account it belongs to) and `users/{uid}`, and
 * writes only `users/{uid}/irtResult/summary`:
 *  - without `--write`, nothing at all;
 *  - with `--write`, each summary is created in one batch that fails whole if
 *    any of them already exists, so nothing is ever overwritten;
 *  - with `--replace` too, a summary that exists is replaced only when this
 *    script wrote it (its `source`); any other document there stops the run.
 * Run it after `publishRaschReport.ts`, whenever that report is republished.
 *
 * Skipped, and said so: a code with no participant record, a withdrawn
 * participant, and an account that no longer exists. It refuses the emulator
 * test kit's `PH-` placeholders anywhere but the emulators.
 *
 * The developers' step: it runs on a developer's machine with the service
 * account - GOOGLE_APPLICATION_CREDENTIALS set to the key's path, which this
 * script never names, reads or prints. Against the emulators instead, set
 * FIRESTORE_EMULATOR_HOST and pass `--project demo-arangkada`.
 */
import { initializeApp } from 'firebase-admin/app';
import { getFirestore, type DocumentReference } from 'firebase-admin/firestore';
import { IRT_REPORT_PATH, irtCohortOfCode, readIrtReport } from '@/domain/assessment/irtReport';
import { LEARNER_IRT_SOURCE, learnerIrtOf, learnerIrtPath, type LearnerIrtDoc } from '@/domain/assessment/learnerIrt';

const args = process.argv.slice(2);
const flag = (name: string) => {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : undefined;
};
const write = args.includes('--write');
const replace = args.includes('--replace');
if (replace && !write) {
  console.error('--replace needs --write.');
  process.exit(1);
}
const projectId = flag('--project');
const emulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);

initializeApp(projectId ? { projectId } : undefined);
const db = getFirestore();
const target = `${projectId ?? "the credential's project"}${emulator ? ' (emulators)' : ''}`;

const report = readIrtReport((await db.doc(IRT_REPORT_PATH).get()).data());
if (!report) {
  console.error(`On ${target}, ${IRT_REPORT_PATH} is missing or not a Rasch report. Run publishRaschReport.ts first. Nothing written.`);
  process.exit(1);
}
if (report.placeholder && !(emulator && projectId === 'demo-arangkada')) {
  console.error('The report holds PH- placeholders, which go only to the emulators (--project demo-arangkada). Nothing written.');
  process.exit(1);
}

type Plan =
  | { code: string; action: 'create' | 'replace'; ref: DocumentReference; doc: LearnerIrtDoc }
  | { code: string; action: 'skip'; reason: string };

const generatedAt = Date.now();
const plans: Plan[] = [];
for (const person of report.persons) {
  const code = person.playerCode;
  const participant = await db.doc(`participants/${code}`).get();
  const uid = participant.get('uid') as unknown;
  if (!participant.exists || typeof uid !== 'string' || !uid) {
    plans.push({ code, action: 'skip', reason: 'no participant record for this code' });
    continue;
  }
  if (participant.get('withdrawal') != null) {
    plans.push({ code, action: 'skip', reason: 'withdrawn from the study' });
    continue;
  }
  if (!(await db.doc(`users/${uid}`).get()).exists) {
    plans.push({ code, action: 'skip', reason: 'the account no longer exists' });
    continue;
  }
  const ref = db.doc(learnerIrtPath(uid));
  const existing = await ref.get();
  const doc = learnerIrtOf(report, person, generatedAt);
  if (!existing.exists) {
    plans.push({ code, action: 'create', ref, doc });
  } else if (existing.get('source') !== LEARNER_IRT_SOURCE) {
    console.error(`${code}: ${ref.path.replace(uid, '<uid>')} holds a document this script did not write. Nothing written.`);
    process.exit(1);
  } else if (replace) {
    plans.push({ code, action: 'replace', ref, doc });
  } else {
    plans.push({ code, action: 'skip', reason: 'already published (pass --replace to refresh it)' });
  }
}

const fmt = (x: number | null | undefined) => (typeof x === 'number' ? x.toFixed(2) : '–');
console.log(`Rasch report on ${target}: calibration ${report.calibrationId}, ${report.persons.length} person(s).`);
for (const p of plans) {
  const cohort = irtCohortOfCode(p.code);
  if (p.action === 'skip') {
    console.log(`  ${p.code} (${cohort})  skip: ${p.reason}`);
  } else {
    const items = Object.values(p.doc.difficulties).reduce((n, list) => n + list.length, 0);
    console.log(
      `  ${p.code} (${cohort})  ${p.action}  θ pre ${fmt(p.doc.pre.theta)} → post ${fmt(p.doc.post?.theta)}, ${items} calibrated item difficulties`,
    );
  }
}

const writes = plans.filter((p): p is Extract<Plan, { ref: DocumentReference }> => p.action !== 'skip');
if (!write) {
  console.log(`Dry run: ${writes.length} summary(ies) would be written, nothing else. Pass --write to write them.`);
  process.exit(0);
}
if (writes.length === 0) {
  console.log('Nothing to write.');
  process.exit(0);
}

// One batch, all or nothing: a `create` that meets an existing document fails the whole batch.
const batch = db.batch();
for (const w of writes) {
  if (w.action === 'create') batch.create(w.ref, w.doc);
  else batch.set(w.ref, w.doc);
}
await batch.commit();
const created = writes.filter(w => w.action === 'create').length;
console.log(`Wrote ${created} new and ${writes.length - created} refreshed summary(ies) under users/<uid>/irtResult/summary on ${target}. No other record was touched.`);
