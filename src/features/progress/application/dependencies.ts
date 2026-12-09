/** The bound implementation of Progress's port. Provided by `app/dependencies`. */
import type { ProgressRepository } from './ports';

export interface ProgressDependencies {
  progress: ProgressRepository;
}

let bound: ProgressDependencies | null = null;

export const provideProgressDependencies = (dependencies: ProgressDependencies) => {
  bound = dependencies;
};

export const progressDeps = (): ProgressDependencies => {
  if (!bound) {
    throw new Error('Progress dependencies were not provided. app/dependencies must run first.');
  }
  return bound;
};
