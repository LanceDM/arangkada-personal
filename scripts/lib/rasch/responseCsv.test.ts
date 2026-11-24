import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TEST_RESPONSE_CSV_COLUMNS } from '@/domain/assessment/testResponse';
import { parseCsv, preTestMatrix } from './responseCsv';

const header = TEST_RESPONSE_CSV_COLUMNS.join(',');
const row = (player: string, item: string, correct: 0 | 1, kind = 'pre') =>
  `${player},${kind},s-${player},1,,${item},1,signs,${kind === 'pre' ? 'pre' : 'routing'},,1,0|1,${correct ? 0 : 1},1,${correct},500,,,`;

describe('reading the response CSV', () => {
  it('parses quoted fields with commas, quotes and line breaks', () => {
    expect(parseCsv('a,"b,c","d ""e""","f\ng"\r\nh,,i\n')).toEqual([
      ['a', 'b,c', 'd "e"', 'f\ng'],
      ['h', '', 'i'],
    ]);
  });

  it('builds the pre-test matrix, ignoring the post-test', () => {
    const csv = [header, row('P02', 'B', 1), row('P01', 'B', 0), row('P01', 'A', 1), row('P02', 'A', 1), row('P01', 'A', 0, 'post')].join('\n');
    const m = preTestMatrix(csv);
    expect(m.items).toEqual(['A', 'B']);
    expect(m.players).toEqual(['P01', 'P02']);
    expect(m.patterns.map(p => p.responses)).toEqual([[1, 0], [1, 1]]);
    expect(m.competencies.get('A')).toBe('signs');
  });

  it('is the format the R scripts and the template read', () => {
    expect(readFileSync('analysis/rasch/responses.template.csv', 'utf8').trim()).toBe(header);
    const common = readFileSync('analysis/rasch/common.R', 'utf8');
    const columns = /COLUMNS <- c\(([^)]*)\)/.exec(common)![1].match(/"([^"]+)"/g)!.map(s => s.slice(1, -1));
    expect(columns).toEqual([...TEST_RESPONSE_CSV_COLUMNS]);
  });

  it('refuses an incomplete pre-test', () => {
    const csv = [header, row('P01', 'A', 1), row('P01', 'B', 1), row('P02', 'A', 0)].join('\n');
    expect(() => preTestMatrix(csv)).toThrow(/P02 answered 1 of 2/);
  });
});
