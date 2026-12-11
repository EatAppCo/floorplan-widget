import { FLOOR_DEFAULT } from '../config/defaults';
import { floorEmojiList } from '../config/emojis';
import { Table, TableShape } from '../types';
import { isEmoji, isRectangleShape, ownValue } from './tables';

/** Ring stroke width, and how far its outer edge sits outside the table edge. */
export const RING_STROKE = 8;
export const RING_OUTER = 6;
/** Gap between a table (or its badge) and the labels stacked below it. */
export const LABEL_GAP = RING_OUTER;

/**
 * Labels to draw under a table: trimmed, blank-free, de-duplicated, each cut to
 * `maxChars` with an ellipsis, at most `maxLabels`, then `+N` for the rest.
 */
export const formatTableLabels = (
  labels: string[],
  {
    maxLabels = 3,
    maxChars = 16,
  }: { maxLabels?: number; maxChars?: number } = {}
): string[] => {
  const unique: string[] = [];
  labels.forEach((label) => {
    const trimmed = (label || '').trim();
    if (trimmed && !unique.includes(trimmed)) unique.push(trimmed);
  });

  const shown = unique.slice(0, maxLabels).map((label) =>
    Array.from(label).length > maxChars
      ? `${Array.from(label)
          .slice(0, maxChars - 1)
          .join('')}…`
      : label
  );
  const hidden = unique.length - shown.length;
  return hidden > 0 ? [...shown, `+${hidden}`] : shown;
};

export type RingGeometry =
  | { kind: 'rect'; width: number; height: number; rx: number }
  | { kind: 'ellipse'; rx: number; ry: number };

/**
 * Ring outline around a table: same shape, with its stroke's outer edge
 * `RING_OUTER` px outside the table (so the centreline is RING_OUTER - stroke/2).
 */
export const ringGeometry = ({
  shape,
  width,
  height,
}: {
  shape?: TableShape;
  width: number;
  height: number;
}): RingGeometry => {
  const centreline = RING_OUTER - RING_STROKE / 2;
  if (!isRectangleShape(shape)) {
    return {
      kind: 'ellipse',
      rx: Math.abs(width) / 2 + centreline,
      ry: Math.abs(height) / 2 + centreline,
    };
  }
  return {
    kind: 'rect',
    width: Math.abs(width) + centreline * 2,
    height: Math.abs(height) + centreline * 2,
    rx: FLOOR_DEFAULT.TABLE_RADIUS + centreline,
  };
};

/** The ring colour for a table, or null when it gets no ring. */
export const ringColorFor = (
  table: Table,
  rings: Record<string, string>,
  isBlocked: boolean
): string | null => {
  if (isBlocked || table.type !== 'Table') return null;
  if (isEmoji(table, floorEmojiList)) return null;
  return ownValue(rings, table.id) || null;
};

/** Top of the label stack: under the table, or under its badge when lower. */
export const belowLabelTop = ({
  tableBottom,
  badgeBottom,
}: {
  tableBottom: number;
  badgeBottom?: number;
}): number => Math.max(tableBottom, badgeBottom ?? tableBottom) + LABEL_GAP;

/** Vertical space kept between two label stacks, the same as between pills. */
export const LABEL_STACK_GAP = 2;

export interface LabelStackBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface LabelStackInput {
  /** The stack placed just under its table (or its badge). */
  box: LabelStackBox;
  /** Top edge of the stack's own table, for placing the stack above it. */
  tableTop: number;
  tableId: string;
}

export interface LabelStackTable extends LabelStackBox {
  id: string;
}

/**
 * Overlaps smaller than this are floating-point noise from fractional sizes,
 * not a collision; without it a stack can keep landing a hair over the same
 * blocker and never finish moving past it.
 */
const OVERLAP_TOLERANCE = 0.01;

const overlaps = (a: LabelStackBox, top: number, b: LabelStackBox) =>
  a.left < b.left + b.width - OVERLAP_TOLERANCE &&
  b.left < a.left + a.width - OVERLAP_TOLERANCE &&
  top < b.top + b.height + LABEL_STACK_GAP - OVERLAP_TOLERANCE &&
  b.top < top + a.height + LABEL_STACK_GAP - OVERLAP_TOLERANCE;

export interface LabelStackPosition {
  left: number;
  top: number;
}

/**
 * Best-effort positions for the label stacks under tables: on the canvas and
 * clear of other stacks and other tables (and so their numbers) whenever the
 * steps below find such a spot.
 *
 * Each stack is first held inside the canvas sideways; a stack wider than the
 * canvas starts at its left edge and overflows to the right. Stacks are then
 * placed one by one, top to bottom and left to right, each trying in order:
 * 1. under its table, moving down past stacks in the way;
 * 2. above its table, moving up past stacks;
 * 3. the nearer of further down or further up, moving past tables as well as
 *    stacks (down wins a tie).
 * A try fails when it would cover another table or leave the canvas. When all
 * of them fail, the stack ignores tables and only avoids other stacks; if even
 * that cannot fit, it stays under its table, moved up to fit the canvas where
 * it can (a stack taller than the canvas starts at its top and overflows), and
 * may cover a stack. Placement is greedy: a stack placed earlier keeps its spot even if
 * it takes the only clear spot a later stack had. Returns the positions in
 * the input order.
 */
export const placeLabelStacks = ({
  stacks,
  tables,
  canvasWidth,
  canvasHeight,
}: {
  stacks: LabelStackInput[];
  tables: LabelStackTable[];
  canvasWidth: number;
  canvasHeight: number;
}): LabelStackPosition[] => {
  const held = stacks.map((stack) => ({
    ...stack,
    box: {
      ...stack.box,
      left: Math.max(
        0,
        Math.min(stack.box.left, canvasWidth - stack.box.width)
      ),
    },
  }));
  const order = held
    .map((stack, index) => ({ stack, index }))
    .sort(
      (a, b) =>
        a.stack.box.top - b.stack.box.top || a.stack.box.left - b.stack.box.left
    );
  const placed: LabelStackBox[] = [];
  const positions: LabelStackPosition[] = new Array(stacks.length);

  const slide = (
    box: LabelStackBox,
    start: number,
    direction: 1 | -1,
    blockers: LabelStackBox[],
    stoppers: LabelStackBox[]
  ): number | null => {
    let top = start;
    // Each step moves strictly past one blocker, so this many steps is enough.
    for (let step = 0; step <= blockers.length; step += 1) {
      if (top < 0 || top + box.height > canvasHeight) return null;
      if (stoppers.some((other) => overlaps(box, top, other))) return null;
      const blocker = blockers.find((other) => overlaps(box, top, other));
      if (!blocker) return top;
      top =
        direction === 1
          ? blocker.top + blocker.height + LABEL_STACK_GAP
          : blocker.top - LABEL_STACK_GAP - box.height;
    }
    return null;
  };

  order.forEach(({ stack, index }) => {
    const { box } = stack;
    const others = tables.filter((table) => table.id !== stack.tableId);
    const below = box.top;
    const above = stack.tableTop - LABEL_GAP - box.height;
    const inside = Math.max(0, Math.min(below, canvasHeight - box.height));
    const everything = [...placed, ...others];
    const nearest = (): number | null => {
      const down = slide(box, below, 1, everything, []);
      const up = slide(box, above, -1, everything, []);
      if (down === null) return up;
      if (up === null) return down;
      return down - below <= above - up ? down : up;
    };
    const top =
      slide(box, below, 1, placed, others) ??
      slide(box, above, -1, placed, others) ??
      nearest() ??
      slide(box, inside, 1, placed, []) ??
      slide(box, inside, -1, placed, []) ??
      inside;

    placed.push({ ...box, top });
    positions[index] = { left: box.left, top };
  });

  return positions;
};

/**
 * Split an already filtered and sorted list into décor (shapes and emojis,
 * drawn first) and everything else (tables, plus untyped entries, as before).
 */
export const renderLayers = (
  sorted: Table[]
): { decor: Table[]; tables: Table[] } => ({
  decor: sorted.filter((table) => table.type === 'Shape'),
  tables: sorted.filter((table) => table.type !== 'Shape'),
});

/** A translucent version of a ring colour, for its soft glow. */
export const ringGlow = (color: string, alpha = 0.45): string => {
  const hex = color.replace(/^#/, '');
  const full =
    hex.length === 3
      ? hex
          .split('')
          .map((c) => c + c)
          .join('')
      : hex;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return 'rgba(0, 0, 0, 0)';
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16));
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
};
