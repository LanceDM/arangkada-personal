/** Daily Challenge's wiring, for the composition root alone. Kept out of `index.ts`. */
import { provideDailyDependencies } from './application/dependencies';
import { firebaseDailyRepository } from './infrastructure/FirebaseDailyRepository';
import { localDailyRepository } from './infrastructure/LocalDailyRepository';
import { firebaseDailyBankRepository } from './infrastructure/FirebaseDailyBankRepository';

export const composeDailyChallenge = () =>
  provideDailyDependencies({
    remote: firebaseDailyRepository,
    local: localDailyRepository,
    bank: firebaseDailyBankRepository,
  });
