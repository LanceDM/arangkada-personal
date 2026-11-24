/**
 * A mock-exam item. The bank is the Short Quiz's `quiz_items`,
 * `use == 'quiz'` only: nothing is bundled, and a pre/post-test item
 * (`use == 'test'`) is never one of these.
 */
import type { DrivingCompetency } from '@/domain/learner/competency';

export interface ExamQuestion {
  /** The quiz item's id. */
  id: string;
  question: string;
  choices: string[];
  correctIndex: number;
  /** The official basis the item cites. */
  lawCitation: string;
  competency: DrivingCompetency;
  /** A picture under `/arangkada_extracted_images/`, or empty. */
  image: string;
  /**
   * The item's Filipino, when the team's text may be shown. Its
   * choices sit in the English's order, so `correctIndex` holds for both.
   */
  fil?: { question: string; choices: string[] };
}

/** The item as the chosen language shows it; English where it has no Filipino. */
export const questionIn = (q: ExamQuestion, language: 'en' | 'fil'): { question: string; choices: string[] } =>
  language === 'fil' && q.fil ? q.fil : { question: q.question, choices: q.choices };
