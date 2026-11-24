import { TEST_RESPONSE_CSV_COLUMNS } from '@/domain/assessment/testResponse';
import type { ItemResponse, ResponsePattern } from './raschModel';

/**
 * Reads the long response CSV (`TEST_RESPONSE_CSV_COLUMNS`) back
 * into the person-by-item matrix the estimators take. An unanswered item is
 * scored wrong, as the analysis plan's default; the R scripts do the same.
 */

/** RFC 4180 fields: quoted fields may hold commas, quotes ("") and line breaks. */
export const parseCsv = (text: string): string[][] => {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += ch;
  }
  if (field !== '' || row.length > 0) { row.push(field); rows.push(row); }
  return rows;
};

/** One answer, as the analysis reads it. */
export interface ResponseRow {
  readonly playerCode: string;
  readonly kind: 'pre' | 'post';
  readonly itemId: string;
  /** The item's revision in the bank when it was shown. */
  readonly revision: number;
  readonly competency: string;
  readonly stage: string;
  readonly block: string;
  readonly answered: boolean;
  readonly correct: 0 | 1;
  readonly routingScore: number | null;
  readonly routedBlock: string;
  /** The cut points a post-test was routed by; null on the pre-test. */
  readonly routingCuts: readonly [number, number] | null;
}

/** Every row of the long CSV, checked for its columns. */
export const readResponses = (csv: string): ResponseRow[] => {
  const [header, ...rows] = parseCsv(csv).filter(r => r.length > 1 || r[0] !== '');
  const missing = TEST_RESPONSE_CSV_COLUMNS.filter(c => !header.includes(c));
  if (missing.length > 0) throw new Error(`readResponses: missing columns ${missing.join(', ')}`);
  const col = (name: (typeof TEST_RESPONSE_CSV_COLUMNS)[number]) => header.indexOf(name);
  return rows.map(r => {
    const kind = r[col('kind')];
    if (kind !== 'pre' && kind !== 'post') throw new Error(`readResponses: unknown kind ${kind}`);
    if (r[col('player_code')].includes('@')) throw new Error('readResponses: a player_code looks like an email');
    const score = r[col('routing_score')];
    const cuts = r[col('routing_cuts')];
    return {
      playerCode: r[col('player_code')],
      kind,
      itemId: r[col('item_id')],
      revision: Number(r[col('revision')]),
      competency: r[col('competency')],
      stage: r[col('stage')],
      block: r[col('block')],
      answered: r[col('answered')] === '1',
      correct: r[col('correct')] === '1' ? 1 : 0,
      routingScore: score === '' ? null : Number(score),
      routedBlock: r[col('routed_block')],
      routingCuts: cuts === '' ? null : (cuts.split('|').map(Number) as [number, number]),
    };
  });
};

export interface PreTestMatrix {
  readonly items: readonly string[];
  readonly competencies: ReadonlyMap<string, string>;
  readonly players: readonly string[];
  /** One pattern per player, items in `items` order. */
  readonly patterns: readonly ResponsePattern[];
}

/** Each player's answers on one kind of sitting, by item. A repeated item is refused. */
export const answersByPlayer = (rows: readonly ResponseRow[], kind: 'pre' | 'post'): Map<string, Map<string, ResponseRow>> => {
  const answers = new Map<string, Map<string, ResponseRow>>();
  for (const r of rows) {
    if (r.kind !== kind) continue;
    const mine = answers.get(r.playerCode) ?? new Map<string, ResponseRow>();
    if (mine.has(r.itemId)) throw new Error(`${kind}: ${r.playerCode} answered ${r.itemId} twice`);
    mine.set(r.itemId, r);
    answers.set(r.playerCode, mine);
  }
  return answers;
};

/** The pre-test as a complete matrix: every player must have answered every item exactly once. */
export const preTestMatrix = (csv: string): PreTestMatrix => preTestMatrixFrom(readResponses(csv));

export const preTestMatrixFrom = (rows: readonly ResponseRow[]): PreTestMatrix => {
  const competencies = new Map<string, string>();
  for (const r of rows) if (r.kind === 'pre') competencies.set(r.itemId, r.competency);
  const answers = answersByPlayer(rows, 'pre');
  const items = [...competencies.keys()].sort();
  const players = [...answers.keys()].sort();
  const patterns = players.map(player => {
    const mine = answers.get(player)!;
    if (mine.size !== items.length) throw new Error(`preTestMatrix: ${player} answered ${mine.size} of ${items.length} items`);
    return { responses: items.map((item): ItemResponse => mine.get(item)!.correct), count: 1 };
  });
  return { items, competencies, players, patterns };
};
