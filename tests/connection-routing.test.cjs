const assert = require('node:assert/strict');
const { test } = require('node:test');

require('../src/catalog.js');
require('../src/diagram.js');
const { startMove, moveTask, movableEdgeSegments, startEdgeSegmentMove, moveEdgeSegment } = globalThis.BpmnDiagram;

function moveEndpoint(points, movedId, dx, dy) {
  const shape = { id: movedId, box: { x: 0, y: 0, width: 100, height: 60 } };
  const edge = { source: 'source', target: 'target', points };
  const diagram = { shapes: new Map([[movedId, shape]]), edges: [edge] };
  moveTask(diagram, startMove(diagram, shape), dx, dy);
  return edge.points;
}

test('moving the source down removes the old corner above the connector', () => {
  const points = [
    { x: 252, y: 53 }, { x: 371, y: 53 },
    { x: 371, y: 198 }, { x: 434, y: 198 },
  ];
  assert.deepEqual(moveEndpoint(points, 'source', 0, 77), [
    { x: 252, y: 130 }, { x: 371, y: 130 },
    { x: 371, y: 198 }, { x: 434, y: 198 },
  ]);
});

test('moving the target across the old bend updates the route in reverse', () => {
  const points = [
    { x: 252, y: 53 }, { x: 371, y: 53 },
    { x: 371, y: 198 }, { x: 434, y: 198 },
  ];
  assert.deepEqual(moveEndpoint(points, 'target', 0, -168), [
    { x: 252, y: 53 }, { x: 371, y: 53 },
    { x: 371, y: 30 }, { x: 434, y: 30 },
  ]);
});

test('a vertical connector drops the obsolete corner after a sideways drag', () => {
  const points = [
    { x: 50, y: 40 }, { x: 50, y: 100 },
    { x: 180, y: 100 }, { x: 180, y: 150 },
  ];
  assert.deepEqual(moveEndpoint(points, 'source', 70, 0), [
    { x: 120, y: 40 }, { x: 120, y: 100 },
    { x: 180, y: 100 }, { x: 180, y: 150 },
  ]);
});

test('the middle vertical segment moves horizontally while both ends stay fixed', () => {
  const edge = { points: [
    { x: 10, y: 20 }, { x: 60, y: 20 }, { x: 60, y: 90 }, { x: 140, y: 90 },
  ] };
  const original = edge.points;
  const move = startEdgeSegmentMove(edge);
  assert.equal(move.axis, 'x');
  assert(moveEdgeSegment(move, 40));
  assert.deepEqual(edge.points, [
    original[0], { x: 100, y: 20 }, { x: 100, y: 90 }, original[3],
  ]);
  assert.equal(moveEdgeSegment(move, 0), false);
  assert.equal(edge.points, original);
});

test('the middle horizontal segment moves vertically without crossing an endpoint', () => {
  const edge = { points: [
    { x: 15, y: 10 }, { x: 15, y: 50 }, { x: 85, y: 50 }, { x: 85, y: 100 },
  ] };
  const move = startEdgeSegmentMove(edge);
  assert.equal(move.axis, 'y');
  moveEdgeSegment(move, 200);
  assert.deepEqual(edge.points, [
    { x: 15, y: 10 }, { x: 15, y: 92 }, { x: 85, y: 92 }, { x: 85, y: 100 },
  ]);
});

test('internal orthogonal segments are found after redundant points are removed', () => {
  assert.deepEqual(movableEdgeSegments([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }]), []);
  assert.deepEqual(movableEdgeSegments([{ x: 0, y: 0 }, { x: 10, y: 2 }, { x: 10, y: 10 }, { x: 20, y: 10 }]), []);
  assert.equal(movableEdgeSegments([
    { x: 0, y: 0 }, { x: 5, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 20, y: 10 },
  ])[0].axis, 'x');
});

test('each internal segment of a four-bend connector can move independently', () => {
  const points = [
    { x: 20, y: 20 }, { x: 45, y: 20 }, { x: 45, y: 65 },
    { x: 105, y: 65 }, { x: 105, y: 120 }, { x: 170, y: 120 },
  ];
  assert.deepEqual(movableEdgeSegments(points).map(({ index, axis }) => [index, axis]),
    [[1, 'x'], [2, 'y'], [3, 'x']]);
  for (const [index, axis] of [[1, 'x'], [2, 'y'], [3, 'x']]) {
    const edge = { points };
    const move = startEdgeSegmentMove(edge, index);
    assert(moveEdgeSegment(move, 16));
    assert.deepEqual(edge.points, points.map((point, i) =>
      i === index || i === index + 1 ? { ...point, [axis]: point[axis] + 16 } : point));
    assert.equal(moveEdgeSegment(move, 0), false);
    assert.equal(edge.points, points);
  }
  assert.throws(() => startEdgeSegmentMove({ points }, 0));
  assert.throws(() => startEdgeSegmentMove({ points }, 4));
});
