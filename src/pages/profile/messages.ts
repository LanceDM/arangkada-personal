import type { Localized } from '@/shared/lib/localized';

// English only: the team writes the Filipino.
export const profileMessages = {
  back: { en: 'Back' },
  settings: { en: 'Settings' },
  signIn: { en: 'Sign in to see your progress.' },
  admin: { en: 'Admin' },
  player: { en: 'Player account' },
  courseFinished: { en: 'Course finished' },
  tutorial: { en: 'Tutorial' },
  finalMission: { en: 'Final Mission' },
  notStarted: { en: 'Course not started' },
  level: (id: number, name: string): Localized => ({ en: `Level ${id}: ${name}` }),
  masteryTitle: { en: 'Competency mastery (BKT)' },
  masteryNote: {
    en: 'Your chance of knowing each competency, from every pre-test, quiz and drive answer so far. It moves with each answer.',
  },
  answers: (total: number, preTest: number, quiz: number, drive: number): Localized => ({
    en: `${total} answers (${preTest} pre-test, ${quiz} quiz, ${drive} drive)`,
  }),
} satisfies Record<string, Localized | ((...args: never[]) => Localized)>;
