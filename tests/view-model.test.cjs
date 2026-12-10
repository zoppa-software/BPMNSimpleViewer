const assert = require('node:assert/strict');
const { test } = require('node:test');

require('../src/catalog.js');
require('../src/diagram.js');
require('../src/view-model.js');

const ViewerViewModel = globalThis.BpmnViewerViewModel;

test('toggle selection keeps the remaining node active', () => {
  const model = new ViewerViewModel('collaboration');
  model.select('task-1', { movable: true });
  model.select('task-2', { movable: true, toggle: true });
  assert.equal(model.selectedId, 'task-2');
  assert.deepEqual([...model.selectedNodeIds], ['task-1', 'task-2']);

  model.select('task-2', { movable: true, toggle: true });
  assert.equal(model.selectedId, 'task-1');
  assert.equal(model.isSelected('task-2'), false);

  model.select('edge-1');
  assert.equal(model.isSelected('edge-1'), true);
  assert.equal(model.selectedNodeIds.size, 0);
});

test('opening a file clears selection and committing an edit replaces the original file', () => {
  const model = new ViewerViewModel('collaboration');
  model.select('task-1', { movable: true });
  const file = { name: 'workflow.bpmn' };
  model.load(file, '<original/>');
  assert.equal(model.selectedId, undefined);
  assert.equal(model.selectedNodeIds.size, 0);
  assert.equal(model.openedFile, file);
  assert.equal(model.sourceXml, '<original/>');

  model.commitEdit({ title: file.name, xml: '<edited/>' });
  assert.equal(model.openedFile, undefined);
  assert.equal(model.diagramName, file.name);
  assert.equal(model.sourceXml, '<edited/>');
});
