const assert = require('node:assert/strict');
const { test } = require('node:test');

require('../src/catalog.js');
require('../src/diagram.js');
require('../src/render.js');

const { renderDiagram, renderFlowIcon, renderLoopIcon } = globalThis.BpmnRender;

// The renderer only needs SVG element creation, attributes, and parent/child links.
function svgElement(namespaceURI, localName) {
  assert.equal(namespaceURI, globalThis.BpmnDiagram.SVG);
  return {
    localName,
    attributes: new Map(),
    children: [],
    setAttribute(name, value) { this.attributes.set(name, String(value)); },
    append(child) {
      child.parentElement = this;
      this.children.push(child);
    },
  };
}

function descendants(element) {
  return element.children.flatMap(child => [child, ...descendants(child)]);
}

const taskKinds = ['sendTask', 'receiveTask', 'manualTask', 'serviceTask', 'businessRuleTask', 'scriptTask'];

test('palette markers use SVG geometry without text', t => {
  const originalDocument = globalThis.document;
  globalThis.document = { createElementNS: svgElement };
  t.after(() => {
    if (originalDocument === undefined) delete globalThis.document;
    else globalThis.document = originalDocument;
  });

  const kinds = [...taskKinds, 'subConversation', 'adHocSubProcess',
    ...Object.keys(globalThis.BpmnCatalog.gatewayTypes)];
  for (const kind of kinds) {
    const group = renderFlowIcon(kind).children[0];
    assert(group.children.length > 1, kind);
    assert(!descendants(group).some(child => child.localName === 'text'), kind);
  }
});

test('diagram activity markers preserve the name as the only text', t => {
  globalThis.document = { createElementNS: svgElement };
  t.after(() => { delete globalThis.document; });

  const loopMarkers = ['Standard', 'MultiInstanceSequential', 'MultiInstanceParallel'].map(loop => {
    const icon = renderLoopIcon(loop);
    assert.deepEqual(icon.children.map(child => child.localName), ['rect', 'path']);
    return icon.children[1].attributes.get('d');
  });
  assert.equal(new Set(loopMarkers).size, 3);

  for (const [index, loopType] of ['Standard', 'MultiInstanceSequential', 'MultiInstanceParallel'].entries()) {
    const shape = {
      id: 'task', kind: 'serviceTask', name: '処理する',
      box: { x: 20, y: 40, width: 150, height: 70 },
      element: { getAttribute: name => ({ loopType, isForCompensation: 'true' })[name] ?? null },
    };
    const svg = renderDiagram({ shapes: new Map([[shape.id, shape]]), edges: [] }, [0, 0, 200, 150]);
    const group = svg.children.find(child => child.attributes.get('data-bpmn-id') === shape.id);
    const elements = descendants(group);
    assert.deepEqual(elements.filter(child => child.localName === 'text').map(child => child.textContent), [shape.name]);
    const paths = elements.filter(child => child.localName === 'path');
    assert(paths.some(path => path.attributes.get('d') === loopMarkers[index]), loopType);
    assert.equal(paths.length, 3);
  }
});
