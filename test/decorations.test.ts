import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  belowLabelTop,
  formatTableLabels,
  renderLayers,
  ringColorFor,
  ringGeometry,
  ringGlow,
  placeLabelStacks,
} from '../src/helpers/decorations';
import { buildRenderer, room, stubCanvas, table } from './support/renderer';
import type { Table } from '../src/types';

test('formatTableLabels trims, dedupes, keeps three and counts the rest', () => {
  assert.deepEqual(
    formatTableLabels([
      ' Garden terrace ',
      'Outdoor',
      'Outdoor',
      'Accessible',
      'Quiet',
    ]),
    ['Garden terrace', 'Outdoor', 'Accessible', '+1']
  );
});

test('the design example keeps all three labels', () => {
  assert.deepEqual(
    formatTableLabels(['Garden terrace', 'Outdoor', 'Accessible']),
    ['Garden terrace', 'Outdoor', 'Accessible']
  );
});

test('long labels are cut to 16 characters with an ellipsis', () => {
  const [label] = formatTableLabels(['Sunset Dinner (Terrace - Open Smoking)']);
  assert.equal(label.length, 16);
  assert.ok(label.endsWith('…'));
});

test('no labels stay empty', () => {
  assert.deepEqual(formatTableLabels([]), []);
  assert.deepEqual(formatTableLabels(['  ', '']), []);
});

test('ring geometry puts a 6px band outside the table', () => {
  assert.deepEqual(
    ringGeometry({ shape: 'rectangle', width: 40, height: 20 }),
    {
      kind: 'rect',
      width: 44,
      height: 24,
      rx: 6,
    }
  );
  assert.deepEqual(ringGeometry({ shape: 'circle', width: 30, height: 30 }), {
    kind: 'ellipse',
    rx: 17,
    ry: 17,
  });
});

test('ringColorFor only rings bookable, unblocked tables with a colour', () => {
  const rings = { t: '#F5B94A', s: '#7DB9F2' };
  assert.equal(ringColorFor(table('t'), rings, false), '#F5B94A');
  assert.equal(ringColorFor(table('t'), rings, true), null);
  assert.equal(ringColorFor(table('s', { type: 'Shape' }), rings, false), null);
  assert.equal(ringColorFor(table('none'), rings, false), null);
});

test('below labels sit under the table, or under its badge', () => {
  assert.equal(belowLabelTop({ tableBottom: 100 }), 106);
  assert.equal(belowLabelTop({ tableBottom: 100, badgeBottom: 110 }), 116);
  assert.equal(belowLabelTop({ tableBottom: 100, badgeBottom: 90 }), 106);
});

test('renderLayers splits décor from tables and keeps the given order', () => {
  const list: Table[] = [
    table('wall', { type: 'Shape', number: '' }),
    table('emoji', { type: 'Shape', number: '🌳' }),
    table('a'),
    table('untyped', { type: undefined }),
    table('selected'),
  ];
  const { decor, tables } = renderLayers(list);
  assert.deepEqual(
    decor.map((t) => t.id),
    ['wall', 'emoji']
  );
  assert.deepEqual(
    tables.map((t) => t.id),
    ['a', 'untyped', 'selected']
  );
});

function layeredRender(options: Parameters<typeof buildRenderer>[0]) {
  const tables = [
    table('t1'),
    table('emoji', { type: 'Shape', number: '🌳' }),
    table('t2'),
    table('wall', { type: 'Shape', number: '' }),
  ];
  const { renderer } = buildRenderer({
    rooms: [room('r', tables)],
    ...options,
  });
  const canvas = stubCanvas(renderer);
  let row = 0;
  renderer.createTableObject = (t: Table) => {
    const box = { left: 0, top: (row += 200), width: 40, height: 40 };
    return {
      tableGroup: { name: `group:${t.id}`, getBoundingRect: () => box },
      labelGroup: t.id === 't1' ? `badge:${t.id}` : null,
    };
  };
  renderer.createRing = (t: Table) => `ring:${t.id}`;
  // Label stacks are measured and spread out after positioning, so they need
  // just enough of a Fabric object to be laid out side by side.
  let column = 0;
  renderer.createTableLabels = (t: Table) =>
    renderer.tableLabels[t.id]
      ? {
          name: `labels:${t.id}`,
          box: { left: (column += 100), top: 0, width: 50, height: 16 },
          setCoords() {},
          getBoundingRect() {
            return this.box;
          },
        }
      : null;
  renderer.positionLabel = () => {};
  renderer.render();
  return canvas.added.map((object: any) =>
    typeof object === 'string' ? object : object.name
  );
}

test('with rings and labels: décor, rings, tables + badges, then labels', () => {
  assert.deepEqual(
    layeredRender({
      tableRings: { t1: '#F5B94A', t2: '#7DB9F2' },
      tableLabels: { t1: ['Garden terrace'], t2: ['Outdoor'] },
    }),
    [
      'group:wall',
      'group:emoji',
      'ring:t1',
      'ring:t2',
      'group:t1',
      'badge:t1',
      'group:t2',
      'labels:t1',
      'labels:t2',
    ]
  );
});

test('without rings or labels the order is exactly today’s', () => {
  assert.deepEqual(layeredRender({}), [
    'group:wall',
    'group:emoji',
    'group:t1',
    'badge:t1',
    'group:t2',
  ]);
});

test('ringGlow turns a section hex into a translucent glow colour', () => {
  assert.equal(ringGlow('#F5B94A'), 'rgba(245, 185, 74, 0.45)');
  assert.equal(ringGlow('7db'), 'rgba(119, 221, 187, 0.45)');
  assert.equal(ringGlow('not-a-colour'), 'rgba(0, 0, 0, 0)');
});

test('ring geometry follows the renderer: no shape means an ellipse', () => {
  assert.equal(ringGeometry({ width: 30, height: 30 }).kind, 'ellipse');
  assert.equal(
    ringGeometry({ shape: 'square', width: 30, height: 30 }).kind,
    'rect'
  );
});

test('ringColorFor ignores ids that match built-in object keys', () => {
  for (const id of ['constructor', 'toString', '__proto__']) {
    assert.equal(ringColorFor(table(id), {}, false), null);
  }
});

const stack = (
  left: number,
  top: number,
  height = 16,
  tableTop = top - 36
) => ({
  box: { left, top, width: 70, height },
  tableTop,
  tableId: `t${left}-${top}`,
});

type PlaceArgs = Omit<
  Parameters<typeof placeLabelStacks>[0],
  'canvasWidth' | 'canvasHeight'
> & { canvasWidth?: number; canvasHeight?: number };

const place = ({
  canvasWidth = 1000,
  canvasHeight = 1000,
  ...rest
}: PlaceArgs) => placeLabelStacks({ canvasWidth, canvasHeight, ...rest });
const topsOf = (args: PlaceArgs) => place(args).map((position) => position.top);

test("placeLabelStacks leaves stacks that don't touch where they are", () => {
  assert.deepEqual(
    place({ stacks: [stack(0, 50), stack(80, 50)], tables: [] }),
    [
      { left: 0, top: 50 },
      { left: 80, top: 50 },
    ]
  );
});

test('placeLabelStacks moves a stack below one it would cover', () => {
  assert.deepEqual(
    topsOf({
      stacks: [stack(0, 50), stack(40, 50, 34), stack(90, 52)],
      tables: [],
    }),
    [50, 68, 104]
  );
});

test('placeLabelStacks keeps the input order and places upper stacks first', () => {
  assert.deepEqual(
    topsOf({ stacks: [stack(40, 60), stack(0, 50)], tables: [] }),
    [68, 50]
  );
});

test('placeLabelStacks puts a stack above its table when below would leave the canvas', () => {
  assert.deepEqual(
    topsOf({ stacks: [stack(0, 90, 16, 60)], tables: [], canvasHeight: 100 }),
    [38]
  );
});

test('placeLabelStacks puts a stack above its table rather than over the table below', () => {
  const own = { id: 'a', left: 0, top: 40, width: 40, height: 30 };
  const below = { id: 'b', left: 0, top: 80, width: 40, height: 30 };
  assert.deepEqual(
    topsOf({
      stacks: [
        {
          box: { left: 0, top: 76, width: 50, height: 16 },
          tableTop: 40,
          tableId: 'a',
        },
      ],
      tables: [own, below],
    }),
    [18]
  );
});

// Two columns by three rows of 40 px tables, 10 px apart, with labels on the
// middle row only: under and above each middle table is another table.
const grid = ['l', 'r'].flatMap((column, c) =>
  [150, 200, 250].map((top, r) => ({
    id: `${column}${r}`,
    left: 150 + c * 60,
    top,
    width: 40,
    height: 40,
  }))
);
const middle = (id: string, centre: number) => ({
  box: { left: centre - 35, top: 246, width: 70, height: 16 },
  tableTop: 200,
  tableId: id,
});

test('placeLabelStacks looks past the tables around it for the nearest clear spot', () => {
  assert.deepEqual(
    topsOf({
      stacks: [middle('l1', 170), middle('r1', 230)],
      tables: grid,
      canvasHeight: 440,
    }),
    [292, 132]
  );
});

test('placeLabelStacks searches upwards past tables when below runs out of canvas', () => {
  assert.deepEqual(
    topsOf({
      stacks: [middle('l1', 170), middle('r1', 230)],
      tables: grid,
      canvasHeight: 300,
    }),
    [132, 114]
  );
});

test('placeLabelStacks never puts two stacks on top of each other, even when nothing fits', () => {
  assert.deepEqual(
    topsOf({
      stacks: [stack(0, 30, 16, 0), stack(20, 30, 16, 0)],
      tables: [],
      canvasHeight: 40,
    }),
    [24, 6]
  );
});

test('placeLabelStacks keeps a stack inside the left and right edges', () => {
  assert.deepEqual(
    place({
      stacks: [stack(-22, 50), stack(950, 200)],
      tables: [],
      canvasWidth: 1000,
    }).map((position) => position.left),
    [0, 930]
  );
});

test(
  'placeLabelStacks finishes when fractional sizes leave a hair of overlap',
  { timeout: 2000 },
  () => {
    const blockers = [
      { id: 'up', left: 0, top: 51.4, width: 70, height: 20 },
      { id: 'down', left: 0, top: 120, width: 70, height: 20 },
    ];
    assert.deepEqual(
      topsOf({
        stacks: [
          {
            box: { left: 0, top: 114, width: 70, height: 17.2 },
            tableTop: 91,
            tableId: 'own',
          },
        ],
        tables: blockers,
      }),
      [142]
    );
  }
);
