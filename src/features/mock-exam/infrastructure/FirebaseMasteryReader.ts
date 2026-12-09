/**
 * The learner's BKT mastery, read from their own `users/{uid}/bkt/profile`
 * (owner-readable). Read only: the mock exam never writes BKT, and its answers
 * are not BKT evidence.
 */
import { doc, getDoc } from 'firebase/firestore';
import { db } from '@/shared/infrastructure/firebase/client';
import type { BKTProfileDoc } from '@/domain/study/bktLog';
import type { MasteryReader } from '@/features/mock-exam/application/ports';
import { masteryFromProfile } from '@/features/mock-exam/domain/interpretation';

export const firebaseMasteryReader: MasteryReader = {
  async loadMastery(uid) {
    const snap = await getDoc(doc(db, 'users', uid, 'bkt', 'profile'));
    if (!snap.exists()) return null;
    return masteryFromProfile((snap.data() as Partial<BKTProfileDoc>).competencies);
  },
};
