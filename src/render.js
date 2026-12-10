// BPMN 図とパレット用アイコンを SVG として描画する。
(() => {
  'use strict';

  const { SVG, catalog, edgeLabelBounds, nodeLabelBounds, isDataObject, isTask } = globalThis.BpmnDiagram;

  /**
   * SVG 要素を生成し、属性と内容を設定して親に追加する。
   * @private 非公開（内部処理専用）
   */
  function add(parent, tag, attributes = {}, text = '') {
    const element = document.createElementNS(SVG, tag);
    for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
    if (text) element.textContent = text;
    parent.append(element);
    return element;
  }

  /**
   * 指定した枠の中央にラベルを配置する。
   * @private 非公開（内部処理専用）
   */
  function label(parent, name, box, attributes) {
    if (!name || !box) return;
    add(parent, 'text', {
      x: box.x + box.width / 2, y: box.y + box.height / 2,
      'text-anchor': 'middle', 'dominant-baseline': 'central', ...attributes,
    }, name);
  }

  /**
   * 要素が図形より先に描画する背景の枠かどうか判定する。
   * @private 非公開（内部処理専用）
   */
  function container(shape) {
    return ['participant', 'lane', 'group'].includes(shape.kind) ||
      (['subProcess', 'transaction', 'adHocSubProcess', 'subChoreography'].includes(shape.kind) &&
        shape.item.getAttribute('isExpanded') !== 'false');
  }

  /**
   * イベント種別と捕捉・スローに応じた内部記号を描く。
   * @private 非公開（内部処理専用）
   */
  function drawEventMarker(group, shape, cx, cy, stroke) {
    const trigger = shape.trigger;
    if (!trigger) return;
    const throwing = ['endEvent', 'intermediateThrowEvent'].includes(shape.kind);
    const fill = throwing ? stroke : '#fff';
    const paths = {
      message: 'M -8 -5 H 8 V 5 H -8 Z M -8 -5 L 0 1 L 8 -5',
      escalation: 'M 0 -8 L 7 7 L 0 3 L -7 7 Z',
      error: 'M -7 6 L -2 -7 L 2 0 L 7 -6 L 3 7 L -1 0 Z',
      signal: 'M 0 -7 L 7 6 H -7 Z',
      compensate: 'M 0 0 L 7 -6 V 6 Z M -7 0 L 0 -6 V 6 Z',
      link: 'M -8 -3 H 1 V -7 L 8 0 L 1 7 V 3 H -8 Z',
      multiple: 'M 0 -8 L 7.5 -2.5 L 4.5 6.5 H -4.5 L -7.5 -2.5 Z',
      parallelMultiple: 'M -2.5 -8 H 2.5 V -2.5 H 8 V 2.5 H 2.5 V 8 H -2.5 V 2.5 H -8 V -2.5 H -2.5 Z',
      conditional: 'M -5 -8 H 5 V 8 H -5 Z M -3 -4 H 3 M -3 0 H 3 M -3 4 H 3',
      cancel: 'M -6 -8 L 0 -2 L 6 -8 L 8 -6 L 2 0 L 8 6 L 6 8 L 0 2 L -6 8 L -8 6 L -2 0 L -8 -6 Z',
    };
    if (trigger === 'timer' || trigger === 'terminate') {
      add(group, 'circle', { cx, cy, r: 7.5, fill: trigger === 'terminate' ? stroke : 'none', stroke });
      if (trigger === 'timer') add(group, 'path', { d: `M ${cx} ${cy - 5} v 5 l 4 2`, fill: 'none', stroke });
    } else if (paths[trigger]) {
      add(group, 'path', { d: paths[trigger], transform: `translate(${cx} ${cy})`, fill, stroke });
      if (trigger === 'message' && throwing) {
        add(group, 'path', { d: 'M -8 -5 L 0 1 L 8 -5', transform: `translate(${cx} ${cy})`, fill: 'none', stroke: '#fff' });
      }
    }
  }

  /**
   * ゲートウェイの種類と並列設定に応じた内部記号を描く。
   * @private 非公開（内部処理専用）
   */
  function drawGatewayMarker(group, kind, cx, cy, stroke, parallel = false) {
    const line = { stroke, 'stroke-width': 2, fill: 'none', 'stroke-linecap': 'round' };
    if (kind === 'exclusiveGateway') {
      add(group, 'path', { d: `M ${cx - 5} ${cy - 5} L ${cx + 5} ${cy + 5} M ${cx + 5} ${cy - 5} L ${cx - 5} ${cy + 5}`, ...line });
    } else if (kind === 'parallelGateway') {
      add(group, 'path', { d: `M ${cx - 6} ${cy} H ${cx + 6} M ${cx} ${cy - 6} V ${cy + 6}`, ...line });
    } else if (kind === 'inclusiveGateway') {
      add(group, 'circle', { cx, cy, r: 6, ...line });
    } else if (kind === 'complexGateway') {
      add(group, 'path', { d: `M ${cx} ${cy - 7} V ${cy + 7} M ${cx - 7} ${cy} H ${cx + 7} M ${cx - 5} ${cy - 5} L ${cx + 5} ${cy + 5} M ${cx + 5} ${cy - 5} L ${cx - 5} ${cy + 5}`, ...line });
    } else if (kind === 'eventBasedGateway') {
      if (parallel) add(group, 'circle', { cx, cy, r: 7, ...line });
      else add(group, 'polygon', { points: `${cx},${cy - 7} ${cx + 6.7},${cy - 2.2} ${cx + 4.1},${cy + 5.7} ${cx - 4.1},${cy + 5.7} ${cx - 6.7},${cy - 2.2}`, ...line });
      if (parallel) add(group, 'path', { d: `M ${cx - 4} ${cy} H ${cx + 4} M ${cx} ${cy - 4} V ${cy + 4}`, ...line });
    }
  }

  const taskMarkerPaths = {
    sendTask: 'M -7 -5 H 7 V 5 H -7 Z',
    receiveTask: 'M -7 -5 H 7 V 5 H -7 Z M -7 -5 L 0 1 L 7 -5',
    manualTask: 'M -3 7 L -7 0 Q -7 -2 -5 -1 L -3 1 V -6 Q -2 -8 -1 -6 V -2 H 1 V -7 Q 2 -8 3 -7 V -2 H 5 Q 7 -2 7 0 L 5 7 Z',
    serviceTask: 'M -2 -7 H 2 L 3 -5 L 5 -5 L 7 -2 L 5 0 L 7 2 L 5 5 H 3 L 2 7 H -2 L -3 5 H -5 L -7 2 L -5 0 L -7 -2 L -5 -5 H -3 Z',
    businessRuleTask: 'M -7 -5 H 7 V 5 H -7 Z M -7 -2 H 7 M -7 1 H 7 M -2 -2 V 5',
    scriptTask: 'M -5 -7 H 6 Q 4 -5 5 -2 L 6 4 Q 6 7 3 7 H -6 Q -4 5 -5 2 L -6 -4 Q -6 -6 -5 -7 Z M -3 -3 H 2 M -2 0 H 2 M -2 3 H 3',
  };

  const loopMarkerPaths = {
    Standard: 'M -4 5 a 6 6 0 1 1 9 -1 M 5 -2 V 4 H -1',
    MultiInstanceSequential: 'M -6 -4 H 6 M -6 0 H 6 M -6 4 H 6',
    MultiInstanceParallel: 'M -4 -6 V 6 M 0 -6 V 6 M 4 -6 V 6',
  };

  /**
   * 原点を基準とするマーカーパスを指定位置に配置する。
   * @private 非公開（内部処理専用）
   */
  function drawMarkerPath(parent, d, x, y, stroke, fill = 'none') {
    add(parent, 'path', { d, transform: `translate(${x} ${y})`, stroke, fill,
      'stroke-width': 1.3, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
  }

  /**
   * 図形の種類に応じて輪郭、内部記号、ラベルを描く。
   * @private 非公開（内部処理専用）
   */
  function drawShape(svg, shape, interactive, selected) {
    const { box, kind, name } = shape;
    const { x, y, width, height } = box;
    const cx = x + width / 2, cy = y + height / 2;
    const group = add(svg, 'g', interactive && isTask(shape) ? {
      'data-task': shape.id, tabindex: 0, role: 'button', 'aria-label': name || shape.id,
      'aria-pressed': shape.id === selected,
    } : {});
    group.setAttribute('data-bpmn-id', shape.id);
    const stroke = '#385775';
    if (kind === 'participant' || kind === 'lane') {
      const horizontal = shape.item.getAttribute('isHorizontal') !== 'false';
      const strip = { ...box, width: horizontal ? Math.min(30, width) : width,
        height: horizontal ? height : Math.min(30, height) };
      add(group, 'rect', { ...box, fill: kind === 'lane' ? '#f3f8fc' : '#fff',
        'fill-opacity': kind === 'lane' ? .75 : 1, stroke: '#8fa5b8' });
      add(group, 'rect', { ...strip, fill: '#e2ecf4', stroke: '#8fa5b8' });
      const center = [strip.x + strip.width / 2, strip.y + strip.height / 2];
      label(group, name, strip, horizontal ? { transform: `rotate(-90 ${center.join(' ')})` } : {});
    } else if (isDataObject(shape) || ['dataInput', 'dataOutput'].includes(kind)) {
      const fold = Math.min(width, height) / 3;
      add(group, 'path', { d: `M ${x} ${y} H ${x + width - fold} L ${x + width} ${y + fold}
        V ${y + height} H ${x} Z`, fill: '#fff', stroke, 'stroke-width': 1.7 });
      add(group, 'path', { d: `M ${x + width - fold} ${y} V ${y + fold} H ${x + width}`, fill: 'none', stroke });
      if (shape.isCollection) {
        add(group, 'path', { d: `M ${cx - 4} ${y + height - 11} v 6 m 4 -6 v 6 m 4 -6 v 6`,
          fill: 'none', stroke, 'stroke-width': 1.5 });
      }
      if (kind === 'dataInput' || kind === 'dataOutput') {
        add(group, 'path', { d: `M ${x + 6} ${y + 8} h 7 v -3 l 6 6 l -6 6 v -3 h -7 Z`,
          fill: kind === 'dataOutput' ? stroke : '#fff', stroke });
      }
      label(group, name, nodeLabelBounds(shape), { 'data-node-label': '' });
    } else if (kind === 'dataStoreReference') {
      const ry = height / 7;
      add(group, 'path', { d: `M ${x} ${y + ry} v ${height - ry * 2} a ${width / 2} ${ry} 0 0 0 ${width} 0
        V ${y + ry} Z`, fill: '#fff', stroke, 'stroke-width': 1.7 });
      add(group, 'ellipse', { cx, cy: y + ry, rx: width / 2, ry, fill: '#fff', stroke, 'stroke-width': 1.7 });
      for (const offset of [ry * 2, ry * 3]) {
        add(group, 'path', { d: `M ${x} ${y + offset} a ${width / 2} ${ry} 0 0 0 ${width} 0`, fill: 'none', stroke });
      }
      label(group, name, nodeLabelBounds(shape));
    } else if (kind === 'group') {
      add(group, 'rect', { ...box, rx: 8, fill: 'none', stroke, 'stroke-width': 1.7, 'stroke-dasharray': '8 4 2 4' });
      label(group, name, nodeLabelBounds(shape), { 'data-node-label': '' });
    } else if (kind === 'textAnnotation') {
      add(group, 'rect', { ...box, fill: 'transparent', stroke: 'none' });
      add(group, 'path', { d: `M ${x + 10} ${y} H ${x} V ${y + height} H ${x + 10}`, fill: 'none', stroke, 'stroke-width': 1.7 });
      add(group, 'text', { x: x + 14, y: y + 18 }, name);
    } else if (['conversation', 'subConversation', 'callConversation'].includes(kind)) {
      add(group, 'polygon', { points: `${x + width / 4},${y} ${x + width * .75},${y} ${x + width},${cy}
        ${x + width * .75},${y + height} ${x + width / 4},${y + height} ${x},${cy}`, fill: '#fff', stroke,
        'stroke-width': kind === 'callConversation' ? 3 : 1.7 });
      if (kind === 'subConversation') drawMarkerPath(group, 'M -5 0 H 5 M 0 -5 V 5', cx, cy, stroke);
      label(group, name, nodeLabelBounds(shape));
    } else if (kind.endsWith('Event')) {
      const dash = shape.element?.getAttribute('cancelActivity') === 'false' ||
        shape.element?.getAttribute('isInterrupting') === 'false' ? '4 3' : 'none';
      add(group, 'ellipse', { cx, cy, rx: width / 2, ry: height / 2, fill: '#fff', stroke,
        'stroke-width': kind === 'endEvent' ? 3 : 1.6, 'stroke-dasharray': dash });
      if (kind !== 'startEvent' && kind !== 'endEvent') {
        add(group, 'ellipse', { cx, cy, rx: width * .4, ry: height * .4, fill: 'none', stroke, 'stroke-dasharray': dash });
      }
      drawEventMarker(group, shape, cx, cy, stroke);
      label(group, name, nodeLabelBounds(shape), { 'data-node-label': '' });
    } else if (kind.endsWith('Gateway')) {
      add(group, 'polygon', { points: `${cx},${y} ${x + width},${cy} ${cx},${y + height} ${x},${cy}`,
        fill: '#fff0c9', stroke: '#805f24', 'stroke-width': 1.6 });
      drawGatewayMarker(group, kind, cx, cy, '#805f24', shape.element?.getAttribute('eventGatewayType') === 'Parallel');
      label(group, name, nodeLabelBounds(shape), { 'data-node-label': '' });
    } else {
      const call = ['callActivity', 'callChoreography'].includes(kind);
      const dash = shape.element?.getAttribute('triggeredByEvent') === 'true' ? '5 3' : 'none';
      add(group, 'rect', { ...box, rx: 8, fill: '#fff', stroke, 'stroke-width': call ? 3 : 1.7, 'stroke-dasharray': dash });
      if (kind === 'transaction') {
        add(group, 'rect', { x: x + 4, y: y + 4, width: width - 8, height: height - 8, rx: 5, fill: 'none', stroke });
      }
      if (kind === 'userTask') {
        add(group, 'circle', { cx: x + 13, cy: y + 10, r: 2.5, fill: 'none', stroke });
        add(group, 'path', { d: `M ${x + 8} ${y + 19} a 5 5 0 0 1 10 0 Z`, fill: 'none', stroke });
      }
      if (Object.hasOwn(taskMarkerPaths, kind)) {
        const markerX = x + 13, markerY = y + 12;
        drawMarkerPath(group, taskMarkerPaths[kind], markerX, markerY, stroke, kind === 'sendTask' ? stroke : 'none');
        if (kind === 'sendTask') drawMarkerPath(group, 'M -6 -4 L 0 1 L 6 -4', markerX, markerY, '#fff');
        if (kind === 'serviceTask') add(group, 'circle', { cx: markerX, cy: markerY, r: 2.5, fill: 'none', stroke });
      }
      if (Object.hasOwn(catalog.choreographyTypes, kind)) {
        for (const band of shape.bands ?? []) {
          const initiating = band.item.getAttribute('participantBandKind')?.endsWith('_initiating');
          add(group, 'rect', { ...band.box, rx: 5, fill: initiating ? '#fff' : '#e2ecf4', stroke });
          label(group, band.name, band.box, { 'font-size': 12 });
        }
      }
      if (['subProcess', 'transaction', 'adHocSubProcess', 'subChoreography', 'callActivity', 'callChoreography'].includes(kind) &&
          shape.item.getAttribute('isExpanded') === 'false') {
        const markerY = y + height - (shape.bands?.length ? 31 : 15);
        add(group, 'rect', { x: cx - 6, y: markerY - 6, width: 12, height: 12, fill: '#fff', stroke });
        add(group, 'path', { d: `M ${cx - 3.5} ${markerY} h 7 m -3.5 -3.5 v 7`, stroke, fill: 'none' });
      }
      if (kind === 'adHocSubProcess') {
        drawMarkerPath(group, 'M -6 1 Q -3 -4 0 0 T 6 -1', cx + 17.5, y + height - 16, stroke);
      }
      const loop = [...(shape.element?.children ?? [])].find(element => element.localName.endsWith('LoopCharacteristics'));
      const loopType = shape.element?.getAttribute('loopType') ??
        (loop?.localName === 'standardLoopCharacteristics' ? 'Standard'
          : loop?.getAttribute('isSequential') === 'true' ? 'MultiInstanceSequential' : loop ? 'MultiInstanceParallel' : '');
      const markerY = y + height - (shape.bands?.length ? 36 : 15);
      if (Object.hasOwn(loopMarkerPaths, loopType)) drawMarkerPath(group, loopMarkerPaths[loopType], cx - 21, markerY, stroke);
      if (shape.element?.getAttribute('isForCompensation') === 'true') {
        drawMarkerPath(group, 'M 0 0 L 7 -5 V 5 Z M -7 0 L 0 -5 V 5 Z', cx - 40, markerY, stroke);
      }
      label(group, name, shape.label ?? box, { 'font-weight': '600' });
    }
  }

  /**
   * 背景の枠、接続線、図形、接続線ラベルの順に SVG を組み立てる。
   * @public 公開（BpmnRender から利用）
   */
  function renderDiagram(diagram, view, { interactive = false, selected } = {}) {
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', view.join(' '));
    svg.setAttribute('width', Math.ceil(view[2]));
    svg.setAttribute('height', Math.ceil(view[3]));
    svg.setAttribute('font-family', 'system-ui, Noto Sans CJK JP, sans-serif');
    svg.setAttribute('font-size', '14');
    svg.setAttribute('fill', '#1c354a');
    if (interactive) svg.setAttribute('aria-label', '編集可能な BPMN 図');
    else add(svg, 'title', {}, 'BPMN 図');
    const marker = add(add(svg, 'defs'), 'marker', { id: 'flow-arrow', viewBox: '0 0 10 10',
      refX: 10, refY: 5, markerWidth: 9, markerHeight: 9, markerUnits: 'userSpaceOnUse', orient: 'auto' });
    add(marker, 'path', { d: 'M 0 0 L 10 5 L 0 10 Z', fill: '#3d556d' });
    const defs = marker.parentElement;
    const open = add(defs, 'marker', { id: 'flow-open-arrow', viewBox: '0 0 10 10',
      refX: 9, refY: 5, markerWidth: 10, markerHeight: 10, markerUnits: 'userSpaceOnUse', orient: 'auto-start-reverse' });
    add(open, 'path', { d: 'M 1 1 L 9 5 L 1 9', fill: 'none', stroke: '#3d556d', 'stroke-width': 1.3 });
    const messageStart = add(defs, 'marker', { id: 'message-start', viewBox: '0 0 10 10',
      refX: 5, refY: 5, markerWidth: 9, markerHeight: 9, markerUnits: 'userSpaceOnUse' });
    add(messageStart, 'circle', { cx: 5, cy: 5, r: 4, fill: '#fff', stroke: '#3d556d' });

    const shapes = [...diagram.shapes.values()];
    const containers = shapes.filter(container).sort((a, b) => Number(a.kind === 'group') - Number(b.kind === 'group') ||
      b.box.width * b.box.height - a.box.width * a.box.height);
    for (const shape of containers) drawShape(svg, shape, interactive, selected);
    for (const edge of diagram.edges) {
      const association = edge.kind === 'association';
      const data = ['dataInputAssociation', 'dataOutputAssociation'].includes(edge.kind);
      const message = edge.kind === 'messageFlow';
      const direction = edge.element?.getAttribute('associationDirection');
      const endMarker = association ? ['One', 'Both'].includes(direction) ? 'flow-open-arrow' : ''
        : data || message ? 'flow-open-arrow' : edge.kind === 'conversationLink' ? '' : 'flow-arrow';
      const startMarker = message ? 'message-start' : direction === 'Both' ? 'flow-open-arrow' : '';
      add(svg, 'polyline', { points: edge.points.map(({ x, y }) => `${x},${y}`).join(' '),
        'data-bpmn-id': edge.id,
        fill: 'none', stroke: '#3d556d', 'stroke-width': edge.kind === 'conversationLink' ? 4 : 1.7,
        'stroke-linejoin': 'round', 'stroke-dasharray': association || data ? '2 4' : message ? '7 4' : 'none',
        'marker-start': startMarker ? `url(#${startMarker})` : 'none',
        'marker-end': endMarker ? `url(#${endMarker})` : 'none' });
      if (edge.isDefault || edge.isConditional) {
        const [start, next] = edge.points;
        const angle = Math.atan2(next.y - start.y, next.x - start.x) * 180 / Math.PI;
        add(svg, 'path', { d: edge.isDefault ? 'M 5 5 L 11 -5' : 'M 1 0 L 6 -4 L 11 0 L 6 4 Z',
          transform: `translate(${start.x} ${start.y}) rotate(${angle})`, stroke: '#3d556d', fill: '#fff' });
      }
    }
    for (const shape of shapes.filter(shape => !container(shape))) drawShape(svg, shape, interactive, selected);
    for (const edge of diagram.edges) {
      if (edge.message !== null && edge.message !== undefined) {
        const icon = add(svg, 'g', { 'pointer-events': 'none', 'data-edge-message-id': edge.id, transform: edgeMessageTransform(edge) });
        add(icon, 'path', { d: 'M -9 -6 H 9 V 6 H -9 Z M -9 -6 L 0 1 L 9 -6', fill: '#fff', stroke: '#385775' });
      }
      label(svg, edge.name, edgeLabelBounds(edge),
        { 'data-flow-label-id': edge.id, 'font-size': 13, 'pointer-events': 'none',
          'paint-order': 'stroke', stroke: '#f8fbfd', 'stroke-width': 4 });
    }
    return svg;
  }

  /**
   * パレット用アイコンの表示領域と既定の属性を設定する。
   * @private 非公開（内部処理専用）
   */
  function flowIconSvg() {
    const svg = document.createElementNS(SVG, 'svg');
    for (const [name, value] of Object.entries({
      viewBox: '0 0 48 48', width: 36, height: 36, 'aria-hidden': 'true', 'font-size': 14, fill: '#1c354a',
    })) svg.setAttribute(name, value);
    return svg;
  }

  /**
   * BPMN の要素種別やイベントトリガーを表すアイコンを返す。
   * @public 公開（BpmnRender から利用）
   */
  function renderFlowIcon(kind, trigger) {
    const svg = flowIconSvg();
    if (Object.hasOwn(catalog.connectionTypes, kind)) {
      const sequence = ['sequenceFlow', 'conditionalFlow', 'defaultFlow'].includes(kind);
      const message = kind === 'messageFlow';
      const conversation = kind === 'conversationLink';
      const input = kind === 'dataInputAssociation';
      const output = kind === 'dataOutputAssociation';
      const compensation = kind === 'compensationAssociation';
      const stroke = '#385775';
      const outline = { stroke, 'stroke-width': 1.7, fill: 'none' };
      const start = input || output || compensation || conversation ? 13 : 6;
      const end = input || output || compensation || conversation ? 35 : 42;
      add(svg, 'path', { d: `M ${start} 24 H ${end}`, ...outline,
        'stroke-width': conversation ? 3.5 : 1.7,
        'stroke-dasharray': sequence || conversation ? 'none' : message ? '6 4' : '2 3' });
      if (sequence) {
        add(svg, 'path', { d: 'M 33 19 L 42 24 L 33 29 Z', fill: stroke });
      } else if (kind !== 'association' && !conversation) {
        add(svg, 'path', { d: `M ${end - 7} 19 L ${end} 24 L ${end - 7} 29`, ...outline });
      }
      if (kind === 'bidirectionalAssociation') {
        add(svg, 'path', { d: 'M 13 19 L 6 24 L 13 29', ...outline });
      }
      if (message) add(svg, 'circle', { ...outline, cx: start, cy: 24, r: 3.5, fill: '#fff' });
      if (kind === 'conditionalFlow') {
        add(svg, 'path', { ...outline, d: 'M 6 24 L 12 20 L 18 24 L 12 28 Z', fill: '#fff' });
      }
      if (kind === 'defaultFlow') add(svg, 'path', { d: 'M 9 30 L 15 18', ...outline });
      if (input || output) {
        const documentX = input ? 2 : 35;
        const taskX = input ? 35 : 2;
        add(svg, 'path', { ...outline, d: 'M 0 17 H 7 L 11 21 V 31 H 0 Z M 7 17 V 21 H 11',
          transform: `translate(${documentX} 0)`, fill: '#fff' });
        add(svg, 'rect', { ...outline, x: taskX, y: 18, width: 11, height: 12, rx: 2, fill: '#fff' });
      }
      if (compensation) {
        add(svg, 'circle', { ...outline, cx: 7, cy: 24, r: 6, fill: '#fff' });
        add(svg, 'path', { d: 'M 2 24 L 7 21 V 27 Z M 7 24 L 12 21 V 27 Z', fill: stroke });
        add(svg, 'rect', { ...outline, x: 35, y: 18, width: 11, height: 12, rx: 2, fill: '#fff' });
      }
      if (conversation) {
        add(svg, 'rect', { ...outline, x: 2, y: 17, width: 11, height: 14, fill: '#fff' });
        add(svg, 'path', { ...outline, d: 'M 35 24 L 38 18 H 44 L 47 24 L 44 30 H 38 Z', fill: '#fff' });
      }
      return svg;
    }
    if (kind === 'message') {
      add(svg, 'path', { d: 'M 6 12 H 42 V 36 H 6 Z M 6 12 L 24 27 L 42 12', fill: '#fff',
        stroke: '#385775', 'stroke-width': 2 });
      return svg;
    }
    if (kind === 'participant' || kind === 'lane') {
      const stroke = '#385775';
      add(svg, 'rect', { x: 4, y: 10, width: 40, height: 28, rx: 2, fill: '#fff', stroke, 'stroke-width': 1.7 });
      add(svg, 'path', { d: 'M 12 10 V 38', stroke, 'stroke-width': 1.7 });
      if (kind === 'lane') {
        add(svg, 'rect', { x: 12, y: 19, width: 32, height: 10, fill: '#c8ebe6' });
        add(svg, 'path', { d: 'M 12 19 H 44 M 12 29 H 44', stroke, 'stroke-width': 1.4 });
      }
      return svg;
    }
    const gateway = kind.endsWith('Gateway');
    const event = kind.endsWith('Event');
    const choreography = Object.hasOwn(catalog.choreographyTypes, kind);
    const attributes = {
      triggeredByEvent: kind === 'eventSubProcess' ? 'true' : null,
      eventGatewayType: kind === 'parallelStartGateway' ? 'Parallel' : null,
      isExpanded: 'false',
    };
    const subtype = kind === 'eventSubProcess' ? 'subProcess'
      : ['exclusiveStartGateway', 'parallelStartGateway'].includes(kind) ? 'eventBasedGateway' : kind;
    const data = isDataObject({ kind });
    const box = data || ['dataInput', 'dataOutput'].includes(kind) ? { x: 12, y: 7, width: 24, height: 34 }
      : event || gateway ? { x: 9, y: 9, width: 30, height: 30 }
      : { x: 4, y: 9, width: 40, height: 30 };
    const bands = choreography ? [9, 32].map((y, index) => ({
      box: { x: 4, y, width: 40, height: 7 }, name: '',
      item: { getAttribute: () => index === 0 ? 'top_initiating' : 'bottom_non_initiating' },
    })) : [];
    const item = { getAttribute: key => attributes[key] ?? null };
    drawShape(svg, { id: '', kind: subtype, box, name: '', item, element: item, bands, trigger,
      isCollection: kind === 'dataObjectCollection' }, false);
    if (kind === 'exclusiveStartGateway') add(svg, 'circle', { cx: 24, cy: 24, r: 9, fill: 'none', stroke: '#805f24' });
    return svg;
  }

  /**
   * ループまたはマルチインスタンスの選択用アイコンを返す。
   * @public 公開（BpmnRender から利用）
   */
  function renderLoopIcon(loop) {
    const svg = flowIconSvg();
    const stroke = '#385775';
    add(svg, 'rect', { x: 4, y: 9, width: 40, height: 30, rx: 7, fill: '#fff', stroke, 'stroke-width': 1.7 });
    if (Object.hasOwn(loopMarkerPaths, loop)) drawMarkerPath(svg, loopMarkerPaths[loop], 24, 24, stroke);
    return svg;
  }

  /**
   * 接続線の中央付近の線分からメッセージ記号の位置と角度を求める。
   * @public 公開（BpmnRender から利用）
   */
  function edgeMessageTransform(edge) {
    const index = Math.floor((edge.points.length - 1) / 2);
    const a = edge.points[index], b = edge.points[index + 1];
    return `translate(${(a.x + b.x) / 2} ${(a.y + b.y) / 2})`;
  }

  globalThis.BpmnRender = { edgeLabelBounds, edgeMessageTransform, renderDiagram, renderFlowIcon, renderLoopIcon };
})();
