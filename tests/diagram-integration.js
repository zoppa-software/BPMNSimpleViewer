(() => {
  'use strict';

  const model = globalThis.BpmnDiagram;
  const results = document.getElementById('results');
  const serializer = new XMLSerializer();
  const emptyProcessXml = serializer.serializeToString(model.createEmptyDiagram().document)
    .replaceAll('bpmn:collaboration', 'bpmn:process');

  let passed = 0;
  let failed = 0;
  function test(name, run) {
    try {
      run();
      passed++;
      results.textContent += `PASS ${name}\n`;
    } catch (error) {
      failed++;
      results.textContent += `FAIL ${name}\n  ${error.message}\n`;
    }
  }

  function equal(actual, expected) {
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
      throw new Error(`Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
    }
  }

  function throws(run, pattern) {
    try {
      run();
    } catch (error) {
      if (pattern.test(error.message)) return;
      throw error;
    }
    throw new Error(`Expected an error matching ${pattern}`);
  }

  function reload(diagram) {
    return model.parseDiagram(serializer.serializeToString(diagram.document), { allowEmpty: true });
  }

  function twoTasks() {
    const empty = model.parseDiagram(emptyProcessXml, { allowEmpty: true });
    model.appendNode(empty, undefined, 'userTask', { point: { x: 150, y: 100 } });
    model.appendNode(empty, undefined, 'serviceTask', { point: { x: 400, y: 100 } });
    const diagram = reload(empty);
    const [source, target] = diagram.shapes.keys();
    return { diagram, source, target };
  }

  test('配置情報がない XML と複数図を拒否する', () => {
    throws(() => model.parseDiagram('<root/>'), /BPMN 2.0/);
    throws(() => model.parseDiagram(emptyProcessXml.replace(/<bpmndi:BPMNDiagram[\s\S]*?<\/bpmndi:BPMNDiagram>/, '')), /配置情報/);
    const extra = emptyProcessXml.match(/<bpmndi:BPMNDiagram[\s\S]*?<\/bpmndi:BPMNDiagram>/)[0];
    throws(() => model.parseDiagram(emptyProcessXml.replace('</bpmn:definitions>', `${extra}</bpmn:definitions>`)), /図が１つ/);
  });

  test('プールのないプロセスに指定座標で配置して再読込できる', () => {
    const { diagram, source } = twoTasks();
    equal(model.diagramRoot(diagram).localName, 'process');
    equal(diagram.shapes.size, 2);
    equal(diagram.shapes.get(source).box, { x: 75, y: 65, width: 150, height: 70 });
  });

  test('プールにレーンを作成して、レーンに所属するタスクを追加できる', () => {
    const empty = model.createEmptyDiagram();
    model.appendPool(empty);
    const withPool = reload(empty);
    const [pool] = withPool.shapes.keys();
    model.appendLane(withPool, pool);
    const withLane = reload(withPool);
    const lane = [...withLane.shapes.values()].find(shape => shape.kind === 'lane');
    model.appendNode(withLane, lane.id, 'task');
    const task = [...reload(withLane).shapes.values()].find(shape => shape.kind === 'task');
    equal(task.lane, lane.id);
  });

  test('無効な接続では XML が変わらない', () => {
    const { diagram, source } = twoTasks();
    const before = serializer.serializeToString(diagram.document);
    throws(() => model.appendConnection(diagram, source, source, 'sequenceFlow'), /異なる始点と終点/);
    equal(serializer.serializeToString(diagram.document), before);
  });

  test('複数移動を保存すると図形と接続線が同じ量だけ動く', () => {
    const { diagram, source, target } = twoTasks();
    model.appendConnection(diagram, source, target, 'sequenceFlow');
    const connected = reload(diagram);
    const before = connected.edges[0].points.map(point => ({ ...point }));
    const move = model.startNodeMove(connected, source, [source, target]);
    model.moveTask(connected, move, 20, 35);
    model.commitMove(connected, move);
    const moved = reload(connected);
    equal([...moved.shapes.values()].map(({ box }) => [box.x, box.y]), [[95, 100], [345, 100]]);
    equal(moved.edges[0].points, before.map(({ x, y }) => ({ x: x + 20, y: y + 35 })));
  });

  test('名前と接続線ラベルが再読込と SVG 描画に反映され、削除で接続線が消える', () => {
    const { diagram, source, target } = twoTasks();
    model.appendConnection(diagram, source, target, 'sequenceFlow');
    const connected = reload(diagram);
    model.renameShape(connected, source, '申請を確認');
    model.renameEdgeLabel(connected, connected.edges[0].id, '確認済み');
    const renamed = reload(connected);
    const svg = globalThis.BpmnRender.renderDiagram(renamed, model.diagramBounds(renamed));
    equal([...svg.querySelectorAll('text')].map(text => text.textContent).includes('申請を確認'), true);
    equal(svg.querySelector('[data-flow-label-id]').textContent, '確認済み');
    model.deleteShape(renamed, source);
    const deleted = reload(renamed);
    equal([...deleted.shapes.keys()], [target]);
    equal(deleted.edges.length, 0);
    equal(deleted.shapes.get(target).element.getElementsByTagNameNS('*', 'incoming').length, 0);
  });

  results.textContent += `\n${passed} passed, ${failed} failed\n`;
  document.title = `BPMN: ${passed} passed, ${failed} failed`;
})();
