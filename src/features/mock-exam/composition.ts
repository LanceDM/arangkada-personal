/** Mock Exam's wiring, for the composition root alone. Kept out of `index.ts`. */
import { provideMockExamDependencies } from './application/dependencies';
import { firebaseExamRepository } from './infrastructure/FirebaseExamRepository';
import { firebaseMasteryReader } from './infrastructure/FirebaseMasteryReader';

export const composeMockExam = () => provideMockExamDependencies({ exam: firebaseExamRepository, mastery: firebaseMasteryReader });
