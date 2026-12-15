import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupsFromCsv } from '../public/csv.js';

test('group links and names from CSV, TSV and plain lists', () => {
  const csv = `name,url,members
"Przykładowa grupa, ogłoszenia",https://www.facebook.com/groups/example-group/,12000
Hydraulicy;https://facebook.com/groups/123456789?ref=share
plain text without a link
\t987654321\tGroup by ID`;
  assert.deepEqual(groupsFromCsv(csv), [
    { link: 'https://www.facebook.com/groups/example-group/', name: 'Przykładowa grupa, ogłoszenia' },
    { link: 'https://facebook.com/groups/123456789?ref=share', name: 'Hydraulicy' },
    { link: '987654321', name: 'Group by ID' },
  ]);
});
