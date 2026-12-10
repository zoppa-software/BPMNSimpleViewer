const assert = require('node:assert/strict');
const { test } = require('node:test');

require('../src/catalog.js');

const { eventTriggers } = globalThis.BpmnCatalog;

test('event trigger options match each event kind', () => {
  assert.deepEqual(eventTriggers('startEvent'), [
    'none', 'message', 'timer', 'conditional', 'signal', 'multiple', 'parallelMultiple',
  ]);
  assert.deepEqual(eventTriggers('intermediateCatchEvent'), [
    'message', 'timer', 'conditional', 'link', 'signal', 'multiple', 'parallelMultiple',
  ]);
  assert.deepEqual(eventTriggers('intermediateThrowEvent'), [
    'none', 'message', 'escalation', 'compensate', 'link', 'signal', 'multiple',
  ]);
  assert.deepEqual(eventTriggers('boundaryEvent'), [
    'message', 'timer', 'escalation', 'conditional', 'error', 'compensate', 'signal', 'multiple', 'parallelMultiple',
  ]);
  assert.deepEqual(eventTriggers('endEvent'), [
    'none', 'message', 'escalation', 'error', 'compensate', 'signal', 'terminate', 'multiple',
  ]);
});

test('event subprocess starts exclude none and allow escalation and compensation', () => {
  assert.deepEqual(eventTriggers('startEvent', 'eventSubProcess'), [
    'message', 'timer', 'conditional', 'signal', 'multiple', 'parallelMultiple', 'error', 'escalation', 'compensate',
  ]);
});

test('subprocess starts only allow none', () => {
  for (const kind of ['subProcess', 'transaction', 'adHocSubProcess']) {
    assert.deepEqual(eventTriggers('startEvent', kind), ['none']);
  }
});

test('cancel is excluded outside transaction context', () => {
  assert(eventTriggers('boundaryEvent', 'transaction').includes('cancel'));
  assert(!eventTriggers('boundaryEvent').includes('cancel'));
  assert(eventTriggers('endEvent', 'transaction').includes('cancel'));
});

test('unknown event kinds have no trigger options', () => {
  assert.deepEqual(eventTriggers('unknownEvent'), []);
});
