/** Progress's wiring, for the composition root alone. Kept out of `index.ts`. */
import { provideProgressDependencies } from './application/dependencies';
import { firebaseProgressRepository } from './infrastructure/FirebaseProgressRepository';

export const composeProgress = () => provideProgressDependencies({ progress: firebaseProgressRepository });
