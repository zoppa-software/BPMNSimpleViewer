(() => {
  'use strict';

  const BPMN = 'http://www.omg.org/spec/BPMN/20100524/MODEL';
  const DIAGRAM = 'http://www.omg.org/spec/BPMN/20100524/DI';
  const DC = 'http://www.omg.org/spec/DD/20100524/DC';
  const DI = 'http://www.omg.org/spec/DD/20100524/DI';
  const SVG = 'http://www.w3.org/2000/svg';
  const EDITOR = 'urn:bpmn-editor:extensions';
  const { activityTypes, gatewayTypes, eventTypes, choreographyTypes, dataTypes, supportingTypes, connectionTypes,
    triggerNames, interruptible, subprocessKinds, eventTriggers } = globalThis.BpmnCatalog;
  const isConversation = kind => ['conversation', 'subConversation', 'callConversation'].includes(kind);
  const isArtifact = kind => ['group', 'textAnnotation'].includes(kind);
  const isData = kind => ['dataObject', 'dataObjectReference', 'dataInput', 'dataOutput', 'dataStoreReference'].includes(kind);
  function children(element, namespace, name) {
    return [...element.children].filter(child => child.namespaceURI === namespace && child.localName === name);
  }

  function numbers(element, ...keys) {
    if (!element) throw new Error('図形や接続線の配置がありません。');
    return Object.fromEntries(keys.map(key => {
      const raw = element.getAttribute(key);
      const value = Number(raw);
      if (!raw?.trim() || !Number.isFinite(value)) throw new Error('配置に無効な座標があります。');
      return [key, value];
    }));
  }

  function readBounds(element) {
    const box = children(element, DC, 'Bounds')[0];
    const bounds = numbers(box, 'x', 'y', 'width', 'height');
    if (bounds.width <= 0 || bounds.height <= 0) throw new Error('図形の幅または高さが無効です。');
    return bounds;
  }

  function readLabel(element) {
    const label = children(element, DIAGRAM, 'BPMNLabel')[0];
    const box = label && children(label, DC, 'Bounds')[0];
    return box ? numbers(box, 'x', 'y', 'width', 'height') : null;
  }

  function parseDiagram(xml, { allowEmpty = false } = {}) {
    const document = new DOMParser().parseFromString(xml, 'application/xml');
    if (document.doctype || document.documentElement.namespaceURI !== BPMN ||
        document.documentElement.localName !== 'definitions') {
      throw new Error('BPMN 2.0 の XML ファイルを選択してください。');
    }
    const diagrams = document.getElementsByTagNameNS(DIAGRAM, 'BPMNDiagram');
    if (diagrams.length !== 1) throw new Error('配置情報を持つ図が１つの BPMN ファイルに対応しています。');
    const plane = children(diagrams[0], DIAGRAM, 'BPMNPlane')[0];
    if (!plane) throw new Error('BPMN の配置情報がありません。');

    const elements = new Map([...document.getElementsByTagNameNS(BPMN, '*')]
      .filter(element => element.hasAttribute('id')).map(element => [element.id, element]));
    const lanes = new Map();
    for (const lane of document.getElementsByTagNameNS(BPMN, 'lane')) {
      for (const ref of children(lane, BPMN, 'flowNodeRef')) lanes.set(ref.textContent.trim(), lane.id);
    }

    const shapes = new Map();
    const bands = children(plane, DIAGRAM, 'BPMNShape').filter(item => item.hasAttribute('choreographyActivityShape'));
    for (const item of children(plane, DIAGRAM, 'BPMNShape')) {
      if (item.hasAttribute('choreographyActivityShape')) continue;
      const id = item.getAttribute('bpmnElement');
      const element = elements.get(id);
      if (!element || shapes.has(id)) throw new Error('図形の参照が無効です。');
      const dataObject = element.localName === 'dataObjectReference'
        ? elements.get(element.getAttribute('dataObjectRef')?.split(':').at(-1))
        : element.localName === 'dataObject' ? element : undefined;
      const definitions = [...element.children].filter(child => child.namespaceURI === BPMN && child.localName.endsWith('EventDefinition'));
      const count = definitions.length + children(element, BPMN, 'eventDefinitionRef').length;
      const trigger = count > 1 ? (element.getAttribute('parallelMultiple') === 'true' ? 'parallelMultiple' : 'multiple')
        : definitions[0]?.localName.replace(/EventDefinition$/, '');
      const category = elements.get(element.getAttribute('categoryValueRef'));
      const name = element.localName === 'textAnnotation' ? children(element, BPMN, 'text')[0]?.textContent
        : element.localName === 'group' ? category?.getAttribute('value') : element.getAttribute('name') ?? dataObject?.getAttribute('name');
      shapes.set(id, { id, item, element, kind: element.localName, name: name ?? '', trigger,
        isCollection: ['true', '1'].includes(dataObject?.getAttribute('isCollection')),
        bands: bands.filter(band => band.getAttribute('choreographyActivityShape') === item.id)
          .map(band => ({ item: band, box: readBounds(band), name: elements.get(band.getAttribute('bpmnElement'))?.getAttribute('name') ?? '' })),
        lane: lanes.get(id), box: readBounds(item), label: readLabel(item) });
    }
    if (!shapes.size && !allowEmpty) throw new Error('表示できる図形がありません。');

    const edges = [];
    for (const item of children(plane, DIAGRAM, 'BPMNEdge')) {
      const element = elements.get(item.getAttribute('bpmnElement'));
      const points = children(item, DI, 'waypoint').map(point => numbers(point, 'x', 'y'));
      if (!element || points.length < 2) throw new Error('接続線の参照または配置が無効です。');
      const endpoint = (key, diKey) => {
        const diId = item.getAttribute(diKey);
        return (diId && [...shapes.values()].find(shape => shape.item.id === diId)?.id) ||
          (element.getAttribute(key) ?? children(element, BPMN, key)[0]?.textContent.trim());
      };
      const message = elements.get(element.getAttribute('messageRef'));
      const extensions = children(element, BPMN, 'extensionElements')[0];
      const edgeName = extensions && children(extensions, EDITOR, 'edgeLabel')[0]?.textContent;
      edges.push({ id: element.id, item, element, kind: element.localName, points, label: readLabel(item),
        name: edgeName ?? element.getAttribute('name') ?? '', message: message && item.hasAttribute('messageVisibleKind') ? message.getAttribute('name') : null,
        source: endpoint('sourceRef', 'sourceElement'), target: endpoint('targetRef', 'targetElement'),
        isDefault: elements.get(element.getAttribute('sourceRef'))?.getAttribute('default') === element.id,
        isConditional: Boolean(children(element, BPMN, 'conditionExpression').length) });
    }
    return { document, plane, shapes, edges };
  }

  function isTask(shape) {
    return shape.kind === 'task' || (Object.hasOwn(activityTypes, shape.kind) && shape.kind.endsWith('Task'));
  }

  function isDataObject(shape) {
    return shape?.kind === 'dataObject' || shape?.kind === 'dataObjectReference' || shape?.kind === 'dataObjectCollection';
  }

  function containsCenter(container, shape) {
    const { x, y, width, height } = container.box;
    const centerX = shape.box.x + shape.box.width / 2;
    const centerY = shape.box.y + shape.box.height / 2;
    return centerX >= x && centerX <= x + width && centerY >= y && centerY <= y + height;
  }

  function startMove(diagram, shape, members = []) {
    const positions = [shape, ...members].map(item => ({
      shape: item, box: { ...item.box }, label: item.label && { ...item.label },
      bands: item.bands?.map(band => ({ ...band, box: { ...band.box } })),
    }));
    const ids = new Set(positions.map(position => position.shape.id));
    return {
      ...positions[0], positions, ids,
      edges: diagram.edges.filter(edge => ids.has(edge.source) || ids.has(edge.target))
        .map(edge => ({ edge, points: edge.points.map(point => ({ ...point })),
          label: edge.label && { ...edge.label } })),
    };
  }

  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const samePoint = (a, b) => a.x === b.x && a.y === b.y;

  function simplifyRoute(points) {
    const result = [];
    for (const point of points) {
      while (result.length >= 2) {
        const before = result[result.length - 2], previous = result.at(-1);
        const sameLine = (before.x === previous.x && previous.x === point.x) ||
          (before.y === previous.y && previous.y === point.y);
        if (!sameLine) break;
        result.pop();
      }
      if (!result.length || !samePoint(result.at(-1), point)) result.push(point);
    }
    return result.length >= 2 ? result : [points[0], points.at(-1)];
  }

  function route(points, sourceMoved, targetMoved, dx, dy) {
    if (sourceMoved && targetMoved) return points.map(({ x, y }) => ({ x: x + dx, y: y + dy }));
    const fromEnd = targetMoved;
    const ordered = fromEnd ? [...points].reverse() : points;
    const [start, next, ...rest] = ordered;
    const endpoint = { x: start.x + dx, y: start.y + dy };
    let updated = [endpoint, next, ...rest];
    if (start.y === next.y && dy) {
      if (rest[0]?.x === next.x) {
        updated = [endpoint, { x: next.x, y: endpoint.y }, ...rest];
      } else {
        const bend = (endpoint.x + next.x) / 2;
        updated = [endpoint, { x: bend, y: endpoint.y }, { x: bend, y: next.y }, next, ...rest];
      }
    } else if (start.x === next.x && dx) {
      if (rest[0]?.y === next.y) {
        updated = [endpoint, { x: endpoint.x, y: next.y }, ...rest];
      } else {
        const bend = (endpoint.y + next.y) / 2;
        updated = [endpoint, { x: endpoint.x, y: bend }, { x: next.x, y: bend }, next, ...rest];
      }
    }
    const result = simplifyRoute(updated);
    return fromEnd ? result.reverse() : result;
  }

  function movableEdgeSegments(points) {
    const compact = simplifyRoute(points);
    const segments = [];
    for (let index = 1; index < compact.length - 2; index++) {
      const before = compact[index - 1], first = compact[index];
      const second = compact[index + 1], after = compact[index + 2];
      const vertical = first.x === second.x && before.y === first.y && second.y === after.y;
      const horizontal = first.y === second.y && before.x === first.x && second.x === after.x;
      if (!vertical && !horizontal) continue;

      const axis = vertical ? 'x' : 'y';
      const position = first[axis];
      let min = -Infinity, max = Infinity;
      for (const neighbor of [before, after]) {
        const distance = position - neighbor[axis];
        const gap = Math.min(8, Math.abs(distance));
        if (distance > 0) min = Math.max(min, neighbor[axis] + gap);
        else max = Math.min(max, neighbor[axis] - gap);
      }
      segments.push({ points: compact, index, axis, position, min, max });
    }
    return segments;
  }

  function startEdgeSegmentMove(edge, index = 1) {
    const segment = movableEdgeSegments(edge.points).find(candidate => candidate.index === index);
    if (!segment) throw new Error('移動できる接続線の中間の線分を選んでください。');
    return { ...segment, edge, originalPoints: edge.points, label: edge.label };
  }

  function moveEdgeSegment(move, delta) {
    const position = clamp(move.position + Math.round(delta), move.min, move.max);
    const changed = position !== move.position;
    move.edge.points = changed ? move.points.map((point, index) =>
      index === move.index || index === move.index + 1 ? { ...point, [move.axis]: position } : point) : move.originalPoints;
    move.edge.label = labelOnRoute(move.label, move.originalPoints, move.edge.points);
    return changed;
  }

  function edgePort(shape, point) {
    const { x, y, width, height } = shape.box;
    const rx = width / 2, ry = height / 2;
    const cx = x + rx, cy = y + ry;
    if (shape.kind.endsWith('Event') || shape.kind.endsWith('Gateway')) {
      const dx = (point.x - cx) / rx || 0, dy = (point.y - cy) / ry || 0;
      const radius = shape.kind.endsWith('Event') ? Math.hypot(dx, dy) : Math.abs(dx) + Math.abs(dy);
      if (!radius) return { point: { x, y: cy }, axis: 'x', direction: -1 };
      const axis = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y';
      return { point: { x: cx + rx * dx / radius, y: cy + ry * dy / radius },
        axis, direction: Math.sign(axis === 'x' ? dx : dy) };
    }
    if (shape.kind === 'textAnnotation') {
      return { point: { x, y: clamp(point.y, y, y + height) }, axis: 'x', direction: -1 };
    }
    if (isDataObject(shape) || ['dataInput', 'dataOutput'].includes(shape.kind)) {
      const fold = Math.min(width, height) / 3;
      return polygonPort(point, [[x, y], [x + width - fold, y], [x + width, y + fold],
        [x + width, y + height], [x, y + height]]);
    }
    if (isConversation(shape.kind)) {
      return polygonPort(point, [[x + width / 4, y], [x + width * .75, y], [x + width, cy],
        [x + width * .75, y + height], [x + width / 4, y + height], [x, cy]]);
    }
    const rounded = isTask(shape) || subprocessKinds.has(shape.kind) || shape.kind === 'callActivity';
    const insetX = rounded ? Math.min(8, width / 3) : 0;
    const insetY = rounded ? Math.min(8, height / 3) : 0;
    const alongX = clamp(point.x, x + insetX, x + width - insetX);
    const alongY = clamp(point.y, y + insetY, y + height - insetY);
    const sides = [
      { point: { x, y: alongY }, axis: 'x', direction: -1 },
      { point: { x: x + width, y: alongY }, axis: 'x', direction: 1 },
      { point: { x: alongX, y }, axis: 'y', direction: -1 },
      { point: { x: alongX, y: y + height }, axis: 'y', direction: 1 },
    ];
    const distance = side => Math.hypot(point.x - side.point.x, point.y - side.point.y);
    return sides.reduce((best, side) => distance(side) < distance(best) ? side : best);
  }

  function polygonPort(point, vertices) {
    const sides = vertices.map(([x, y], index) => {
      const [nextX, nextY] = vertices[(index + 1) % vertices.length];
      const dx = nextX - x, dy = nextY - y;
      const fraction = clamp(((point.x - x) * dx + (point.y - y) * dy) / (dx * dx + dy * dy), 0, 1);
      const anchor = { x: x + dx * fraction, y: y + dy * fraction };
      const axis = Math.abs(dy) >= Math.abs(dx) ? 'x' : 'y';
      return { point: anchor, axis, direction: Math.sign(axis === 'x' ? dy : -dx),
        distance: Math.hypot(point.x - anchor.x, point.y - anchor.y) };
    });
    return sides.reduce((best, side) => side.distance < best.distance ? side : best);
  }

  function clearSegment(a, b, box) {
    if (a.x !== b.x && a.y !== b.y) return false;
    if (!box || samePoint(a, b)) return true;
    if (a.x === b.x) {
      return a.x <= box.x || a.x >= box.x + box.width || Math.max(a.y, b.y) <= box.y ||
        Math.min(a.y, b.y) >= box.y + box.height;
    }
    return a.y <= box.y || a.y >= box.y + box.height || Math.max(a.x, b.x) <= box.x ||
      Math.min(a.x, b.x) >= box.x + box.width;
  }

  function leavesPort(point, port) {
    const cross = port.axis === 'x' ? 'y' : 'x';
    return point[cross] === port.point[cross] && (point[port.axis] - port.point[port.axis]) * port.direction > 0;
  }

  function outsidePort(port, box, otherBox) {
    const { point, axis, direction } = port;
    const extent = axis === 'x' ? 'width' : 'height';
    const side = box ? box[axis] + (direction > 0 ? box[extent] : 0) : point[axis];
    for (const padding of [14, 8, 4, 1, 0]) {
      const next = { ...point, [axis]: side + direction * padding };
      if (leavesPort(next, port) && clearSegment(point, next, otherBox)) return next;
    }
    return point;
  }

  function routeBetweenPorts(first, last, firstBox, lastBox) {
    const a = outsidePort(first, firstBox, lastBox), b = outsidePort(last, lastBox, firstBox);
    const boxes = [firstBox, lastBox].filter(Boolean);
    const xs = [a.x, b.x, (a.x + b.x) / 2, ...boxes.flatMap(box => [box.x - 14, box.x + box.width + 14])];
    const ys = [a.y, b.y, (a.y + b.y) / 2, ...boxes.flatMap(box => [box.y - 14, box.y + box.height + 14])];
    const candidates = [
      ...xs.map(x => [a, { x, y: a.y }, { x, y: b.y }, b]),
      ...ys.map(y => [a, { x: a.x, y }, { x: b.x, y }, b]),
    ].filter(points => points.slice(1).every((point, index) => boxes.every(box => clearSegment(points[index], point, box))))
      .map(points => simplifyRoute([first.point, ...points, last.point]));
    const score = points => points.length * 8 + points.slice(1).reduce((length, point, index) =>
      length + Math.abs(point.x - points[index].x) + Math.abs(point.y - points[index].y), 0);
    return candidates.reduce((best, points) => !best || score(points) < score(best) ? points : best, undefined)
      ?? simplifyRoute([first.point, a, { x: b.x, y: a.y }, b, last.point]);
  }

  function startEdgeEndpointMove(diagram, edge, end) {
    const fromEnd = end === 'target';
    const shape = diagram.shapes.get(edge[end]);
    if (!shape) throw new Error('位置を変更できる接続点が見つかりません。');
    const other = diagram.shapes.get(edge[fromEnd ? 'source' : 'target']);
    const originalPoints = edge.points;
    const ordered = fromEnd ? [...originalPoints].reverse() : originalPoints;
    return { edge, shape, other, fromEnd, originalPoints, ordered, label: edge.label };
  }

  function moveEdgeEndpoint(move, position) {
    const { edge, shape, other, ordered, originalPoints, fromEnd, label } = move;
    const reset = () => {
      edge.points = originalPoints;
      edge.label = label;
      return false;
    };
    if (!position) return reset();
    const first = edgePort(shape, position);
    for (const axis of ['x', 'y']) first.point[axis] = Math.round(first.point[axis] * 1000) / 1000;
    if (samePoint(first.point, ordered[0])) return reset();
    const point = ordered.at(-1);
    const neighbor = ordered.at(-2);
    const axis = Math.abs(neighbor.x - point.x) >= Math.abs(neighbor.y - point.y) ? 'x' : 'y';
    const last = other ? { ...edgePort(other, point), point } : { point, axis, direction: Math.sign(neighbor[axis] - point[axis]) || 1 };
    const shifted = route(ordered, true, false, first.point.x - ordered[0].x, first.point.y - ordered[0].y);
    const reusable = leavesPort(shifted[1], first) && leavesPort(shifted.at(-2), last) &&
      shifted.slice(1).every((next, i) =>
        clearSegment(shifted[i], next, i ? shape.box : undefined) &&
        clearSegment(shifted[i], next, i < shifted.length - 2 ? other?.box : undefined));
    const points = reusable ? shifted : routeBetweenPorts(first, last, shape.box, other?.box);
    edge.points = fromEnd ? points.reverse() : points;
    edge.label = labelOnRoute(label, originalPoints, edge.points);
    return true;
  }

  function labelOnRoute(label, oldPoints, newPoints) {
    if (!label || oldPoints === newPoints) return label;
    const center = { x: label.x + label.width / 2, y: label.y + label.height / 2 };
    function segments(points) {
      return points.slice(1).map((end, index) => {
        const start = points[index], x = end.x - start.x, y = end.y - start.y;
        return { start, x, y, length: Math.hypot(x, y) };
      }).filter(segment => segment.length);
    }
    const old = segments(oldPoints);
    const next = segments(newPoints);
    if (!old.length || !next.length) return label;
    let best, traveled = 0;
    for (const segment of old) {
      const { start, x, y, length } = segment;
      const t = clamp(((center.x - start.x) * x + (center.y - start.y) * y) / length ** 2, 0, 1);
      const anchor = { x: start.x + x * t, y: start.y + y * t };
      const distance = Math.hypot(center.x - anchor.x, center.y - anchor.y);
      if (!best || distance < best.distance) best = { anchor, distance, along: traveled + t * length };
      traveled += length;
    }
    let remaining = best.along / traveled * next.reduce((sum, segment) => sum + segment.length, 0);
    for (const { start, x, y, length } of next.slice(0, -1)) {
      if (remaining <= length) {
        return { ...label, x: label.x + start.x + x * remaining / length - best.anchor.x,
          y: label.y + start.y + y * remaining / length - best.anchor.y };
      }
      remaining -= length;
    }
    const { start, x, y, length } = next.at(-1);
    return { ...label, x: label.x + start.x + x * remaining / length - best.anchor.x,
      y: label.y + start.y + y * remaining / length - best.anchor.y };
  }

  function moveTask(diagram, move, dx, dy) {
    for (const member of move.memberMoves ?? [move]) {
      [dx, dy] = constrainNodeOffset(diagram, member, dx, dy);
    }
    return offsetMove(move, dx, dy);
  }

  function constrainNodeOffset(diagram, move, dx, dy) {
    const { shape, box } = move;
    const lane = move.container ?? diagram.shapes.get(shape.lane);
    if (lane) {
      const hasHeader = ['participant', 'lane'].includes(lane.kind);
      const horizontal = lane.item.getAttribute('isHorizontal') !== 'false';
      const left = lane.box.x + (hasHeader && horizontal ? 30 : 0);
      const top = lane.box.y + (hasHeader && !horizontal ? 30 : 0);
      const right = lane.box.x + lane.box.width - box.width;
      const bottom = lane.box.y + lane.box.height - box.height;
      dx = clamp(Math.round(dx), Math.min(left - box.x, 0), Math.max(right - box.x, 0));
      dy = clamp(Math.round(dy), Math.min(top - box.y, 0), Math.max(bottom - box.y, 0));
    } else {
      dx = Math.round(dx);
      dy = Math.round(dy);
    }
    if (move.attachedTo && (dx || dy)) {
      const host = move.attachedTo.box;
      const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
      const x = clamp(cx + dx, host.x, host.x + host.width);
      const y = clamp(cy + dy, host.y, host.y + host.height);
      const points = [[host.x, y], [host.x + host.width, y], [x, host.y], [x, host.y + host.height]];
      const [nextX, nextY] = points.reduce((best, point) =>
        Math.hypot(point[0] - cx - dx, point[1] - cy - dy) < Math.hypot(best[0] - cx - dx, best[1] - cy - dy) ? point : best);
      dx = nextX - cx;
      dy = nextY - cy;
    }
    return [dx, dy];
  }

  function offsetMove(move, dx, dy) {
    for (const position of move.positions) {
      const { shape: item, box: previous, label } = position;
      item.box = { ...previous, x: previous.x + dx, y: previous.y + dy };
      if (label) item.label = { ...label, x: label.x + dx, y: label.y + dy };
      if (position.bands) item.bands = position.bands.map(band =>
        ({ ...band, box: { ...band.box, x: band.box.x + dx, y: band.box.y + dy } }));
    }
    for (const { edge, points, label } of move.edges) {
      edge.points = dx || dy ? route(points, move.ids.has(edge.source), move.ids.has(edge.target), dx, dy) : points;
      edge.label = labelOnRoute(label, points, edge.points);
    }
    return Boolean(dx || dy);
  }

  function writeNumbers(element, values) {
    for (const [key, value] of Object.entries(values)) element.setAttribute(key, String(Math.round(value * 1000) / 1000));
  }

  function commitMove(diagram, move) {
    for (const { shape } of move.positions) {
      writeNumbers(children(shape.item, DC, 'Bounds')[0], shape.box);
      for (const band of shape.bands ?? []) writeNumbers(children(band.item, DC, 'Bounds')[0], band.box);
      if (shape.label) {
        const label = children(shape.item, DIAGRAM, 'BPMNLabel')[0];
        writeNumbers(children(label, DC, 'Bounds')[0], shape.label);
      }
    }
    for (const { edge } of move.edges) commitEdgeLayout(diagram, edge);
  }

  function commitEdgeLayout(diagram, edge) {
    const item = edge.item;
    const label = children(item, DIAGRAM, 'BPMNLabel')[0];
    const waypoints = children(item, DI, 'waypoint');
    const reference = waypoints.at(-1).nextSibling;
    for (const point of waypoints) point.remove();
    for (const coordinates of edge.points) {
      const point = diagram.document.createElementNS(DI, waypoints[0].tagName);
      writeNumbers(point, coordinates);
      item.insertBefore(point, reference);
    }
    if (edge.label) writeNumbers(children(label, DC, 'Bounds')[0], edge.label);
  }

  function diagramBounds(diagram) {
    const boxes = [...diagram.shapes.values()].flatMap(shape => [shape.box, shape.label]);
    for (const edge of diagram.edges) {
      boxes.push(edge.label, ...edge.points.map(point => ({ ...point, width: 0, height: 0 })));
    }
    const items = boxes.filter(Boolean);
    if (!items.length) return [0, 0, 0, 0];
    const left = Math.min(...items.map(box => box.x)) - 30;
    const top = Math.min(...items.map(box => box.y)) - 30;
    const right = Math.max(...items.map(box => box.x + box.width)) + 30;
    const bottom = Math.max(...items.map(box => box.y + box.height)) + 30;
    return [left, top, right - left, bottom - top];
  }

  function createEmptyDiagram(kind = 'collaboration') {
    const root = kind === 'choreography' ? 'choreography' : 'collaboration';
    return parseDiagram(`<bpmn:definitions xmlns:bpmn="${BPMN}"
      xmlns:bpmndi="${DIAGRAM}" id="Definitions_1" targetNamespace="urn:bpmn-editor">
      <bpmn:${root} id="Root_1" />
      <bpmndi:BPMNDiagram id="Diagram_1">
        <bpmndi:BPMNPlane id="Plane_1" bpmnElement="Root_1" />
      </bpmndi:BPMNDiagram>
    </bpmn:definitions>`, { allowEmpty: true });
  }

  function diagramElements(document) {
    const ids = new Set([...document.getElementsByTagName('*')].map(element => element.getAttribute('id')));
    const create = (namespace, tag, attributes) => {
      const prefix = { [BPMN]: 'bpmn', [DIAGRAM]: 'bpmndi', [DC]: 'dc', [DI]: 'di' }[namespace];
      const element = document.createElementNS(namespace, `${prefix}:${tag}`);
      for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
      return element;
    };
    const uniqueId = prefix => {
      let number = 1;
      while (ids.has(`${prefix}_${number}`)) number++;
      const id = `${prefix}_${number}`;
      ids.add(id);
      return id;
    };
    return { create, uniqueId };
  }

  function appendPool(diagram, selectedId) {
    const { document, plane } = diagram;
    const definitions = document.documentElement;
    const { create, uniqueId } = diagramElements(document);

    const rootId = plane.getAttribute('bpmnElement');
    let collaboration = children(definitions, BPMN, 'collaboration').find(element => element.id === rootId);
    const process = children(definitions, BPMN, 'process').find(element => element.id === rootId);
    if (!collaboration && !process) throw new Error('この図にはプールを追加できません。');

    const [left, top, width, height] = diagramBounds(diagram);
    const firstDiagram = children(definitions, DIAGRAM, 'BPMNDiagram')[0];
    function participant(name, processId, box, beforeShape) {
      const element = create(BPMN, 'participant', { id: uniqueId('Participant'), name, processRef: processId });
      const participants = children(collaboration, BPMN, 'participant');
      const reference = participants.length
        ? participants.at(-1).nextSibling
        : [...collaboration.children].find(child => child.namespaceURI === BPMN &&
          !['documentation', 'extensionElements'].includes(child.localName)) ?? null;
      collaboration.insertBefore(element, reference);

      const shape = create(DIAGRAM, 'BPMNShape', {
        id: uniqueId('Shape_Pool'), bpmnElement: element.id, isHorizontal: 'true',
      });
      const bounds = create(DC, 'Bounds', {});
      writeNumbers(bounds, box);
      shape.append(bounds);
      plane.insertBefore(shape, beforeShape);
    }

    if (!collaboration) {
      collaboration = create(BPMN, 'collaboration', { id: uniqueId('Collaboration') });
      definitions.insertBefore(collaboration, firstDiagram);
      plane.setAttribute('bpmnElement', collaboration.id);
      participant(process.getAttribute('name') || '既存のプロセス', process.id,
        { x: left - 18, y: top, width: width + 18, height },
        children(plane, DIAGRAM, 'BPMNShape')[0]);
    }

    const names = new Set(children(collaboration, BPMN, 'participant').map(element => element.getAttribute('name')));
    let number = 1;
    while (names.has(`プール ${number}`)) number++;
    const name = `プール ${number}`;
    const poolProcess = create(BPMN, 'process', { id: uniqueId('Process'), isExecutable: 'false' });
    definitions.insertBefore(poolProcess, firstDiagram);
    const anchor = diagram.shapes.get(selectedId);
    const owner = poolForShape(diagram, anchor);
    const box = { x: left + (process ? -18 : 30), y: top + height + 16,
      width: Math.max(400, process ? width + 18 : width - 60), height: 120 };
    if (!diagram.shapes.size) Object.assign(box, { x: 80, y: 60, width: 640 });
    if (owner) {
      const boundary = owner.box.y + owner.box.height;
      box.x = anchor.box.x;
      box.y = boundary + 36;
      box.width = Math.max(400, anchor.box.width);
      moveDiagramAfter(diagram, 'y', boundary, box.height + 72, owner);
    }
    participant(name, poolProcess.id, box, children(plane, DIAGRAM, 'BPMNEdge')[0] ?? null);
    return name;
  }

  function laneTargets(diagram) {
    const definitions = diagram.document.documentElement;
    const processes = children(definitions, BPMN, 'process');
    const collaboration = children(definitions, BPMN, 'collaboration')
      .find(element => element.id === diagram.plane.getAttribute('bpmnElement'));
    if (!collaboration) return [];
    return children(collaboration, BPMN, 'participant').flatMap(participant => {
      const pool = diagram.shapes.get(participant.id);
      const process = processes.find(element => element.id === participant.getAttribute('processRef'));
      return pool && process ? [{ pool, process }] : [];
    });
  }

  function poolForShape(diagram, shape) {
    if (shape?.kind === 'participant') return shape;
    if (shape?.kind !== 'lane') return undefined;
    return laneTargets(diagram).find(({ process }) =>
      [...process.getElementsByTagNameNS(BPMN, 'lane')].some(lane => lane.id === shape.id))?.pool;
  }

  function resizeContainer(diagram, id, dx, dy) {
    const selected = diagram.shapes.get(id);
    if (!selected || !['participant', 'lane', 'group'].includes(selected.kind)) {
      throw new Error('サイズを変更するプール、レーン、またはグループを選んでください。');
    }
    if (selected.kind === 'group') {
      const box = selected.box;
      const width = Math.max(Math.min(48, box.width), box.width + Math.round(dx));
      const height = Math.max(Math.min(48, box.height), box.height + Math.round(dy));
      if (width === box.width && height === box.height) return false;
      writeNumbers(children(selected.item, DC, 'Bounds')[0], { ...box, width, height });
      if (selected.label) writeLabelOffset(diagram, selected.item, selected.label, (width - box.width) / 2, height - box.height);
      return true;
    }
    const pool = poolForShape(diagram, selected);
    const base = pool ?? selected;
    const process = laneTargets(diagram).find(target => target.pool === pool)?.process;
    const lanes = [...(process ?? selected.element).getElementsByTagNameNS(BPMN, 'lane')]
      .map(element => diagram.shapes.get(element.id)).filter(Boolean);
    if (!pool) lanes.unshift(selected);
    const horizontal = base.item.getAttribute('isHorizontal') !== 'false';
    const stackAxis = horizontal ? 'y' : 'x';
    const stackExtent = horizontal ? 'height' : 'width';
    const crossAxis = horizontal ? 'x' : 'y';
    const crossExtent = horizontal ? 'width' : 'height';
    const end = (box, axis, extent) => box[axis] + box[extent];
    const trailing = (shape, parent, axis, extent) =>
      Math.abs(end(shape.box, axis, extent) - end(parent.box, axis, extent)) < 0.01;
    const contains = (parent, child) => parent.element.contains(child.element);

    const trailingLanes = lanes.filter(lane => trailing(lane, selected, stackAxis, stackExtent) &&
      (selected.kind === 'participant' || contains(selected, lane)));
    const segment = selected.kind === 'lane' ? selected
      : trailingLanes.find(lane => !trailingLanes.some(other => other !== lane && contains(other, lane))) ?? selected;

    function minimumDelta(region, axis, extent, resizing, fixed = []) {
      const { box } = region;
      const boundary = end(box, axis, extent);
      let required = boundary - box[extent] + 60;
      for (const shape of resizing) {
        const minimum = extent === stackExtent ? Math.max(60, shape.name.length * 14 + 24) : 60;
        required = Math.max(required, shape.box[axis] + minimum);
      }
      for (const shape of fixed) required = Math.max(required, end(shape.box, axis, extent));
      for (const shape of diagram.shapes.values()) {
        if (shape.kind === 'participant' || shape.kind === 'lane') continue;
        const centerX = shape.box.x + shape.box.width / 2;
        const centerY = shape.box.y + shape.box.height / 2;
        if (centerX < box.x || centerX > box.x + box.width || centerY < box.y || centerY > box.y + box.height) continue;
        const content = Math.max(end(shape.box, axis, extent),
          shape.label ? end(shape.label, axis, extent) : -Infinity);
        required = Math.max(required, content + 8);
      }
      return Math.min(0, Math.ceil(required - boundary));
    }

    const crossShapes = [base, ...lanes.filter(lane =>
      lane !== base && trailing(lane, base, crossAxis, crossExtent))];
    const stackShapes = new Set([base, selected, ...trailingLanes]);
    if (selected.kind === 'lane') {
      for (const lane of lanes) if (contains(lane, selected)) stackShapes.add(lane);
    }
    const cross = Math.max(Math.round(horizontal ? dx : dy), minimumDelta(base, crossAxis, crossExtent,
      crossShapes, lanes.filter(lane => !crossShapes.includes(lane))));
    const stack = Math.max(Math.round(horizontal ? dy : dx), minimumDelta(segment, stackAxis, stackExtent,
      [segment, ...trailingLanes.filter(lane => lane !== segment)],
      selected.kind === 'participant' ? lanes.filter(lane => !stackShapes.has(lane)) : []));

    if (stack) {
      moveDiagramAfter(diagram, stackAxis, end(selected.box, stackAxis, stackExtent), stack, base, true);
      for (const shape of stackShapes) {
        children(shape.item, DC, 'Bounds')[0].setAttribute(stackExtent, shape.box[stackExtent] + stack);
      }
    }
    if (cross) {
      for (const shape of crossShapes) {
        children(shape.item, DC, 'Bounds')[0].setAttribute(crossExtent, shape.box[crossExtent] + cross);
      }
    }
    return Boolean(cross || stack);
  }

  function moveDiagramAfter(diagram, coordinate, boundary, distance, pool, preserveLabelOffset = false) {
    const move = (element, force = false) => {
      if (element && (force || Number(element.getAttribute(coordinate)) >= boundary)) {
        element.setAttribute(coordinate, Number(element.getAttribute(coordinate)) + distance);
        return true;
      }
      return false;
    };
    const movedShapes = new Set();
    for (const shape of diagram.shapes.values()) {
      if (shape === pool) continue;
      const moved = move(children(shape.item, DC, 'Bounds')[0]);
      const label = children(shape.item, DIAGRAM, 'BPMNLabel')[0];
      if (label && (!preserveLabelOffset || moved)) move(children(label, DC, 'Bounds')[0], preserveLabelOffset);
      if (moved) {
        movedShapes.add(shape.id);
        for (const band of shape.bands ?? []) move(children(band.item, DC, 'Bounds')[0], true);
      }
    }
    for (const { item, source, target } of diagram.edges) {
      const points = children(item, DI, 'waypoint');
      for (const [index, waypoint] of points.entries()) {
        const endpoint = index === 0 ? source : index === points.length - 1 ? target : undefined;
        if (preserveLabelOffset && diagram.shapes.has(endpoint)) {
          if (movedShapes.has(endpoint)) move(waypoint, true);
        } else {
          move(waypoint);
        }
      }
      const label = children(item, DIAGRAM, 'BPMNLabel')[0];
      if (label) move(children(label, DC, 'Bounds')[0]);
    }
  }

  function appendLane(diagram, containerId) {
    const parent = diagram.shapes.get(containerId);
    const owner = poolForShape(diagram, parent);
    const target = laneTargets(diagram).find(({ pool }) => pool === owner);
    if (!target) throw new Error('レーンを追加するプールまたはレーンを選んでください。');
    const { pool, process } = target;
    const { document, plane } = diagram;
    const { create, uniqueId } = diagramElements(document);
    const nested = parent.kind === 'lane';
    const horizontal = parent.item.getAttribute('isHorizontal') !== 'false';
    const laneSetType = nested ? 'childLaneSet' : 'laneSet';
    const parentElement = nested ? parent.element : process;
    const laneSets = children(parentElement, BPMN, laneSetType);
    const lanes = laneSets.flatMap(set => children(set, BPMN, 'lane'));
    let laneSet = laneSets[0];
    if (!laneSet) {
      laneSet = create(BPMN, laneSetType, { id: uniqueId('LaneSet') });
      if (nested) parentElement.append(laneSet);
      else {
        const leading = ['documentation', 'extensionElements', 'auditing', 'monitoring', 'property'];
        const reference = [...process.children].find(child => !leading.includes(child.localName));
        process.insertBefore(laneSet, reference ?? null);
      }
    }

    const names = new Set(lanes.map(lane => lane.getAttribute('name')));
    let number = 1;
    while (names.has(`レーン ${number}`)) number++;
    const name = `レーン ${number}`;
    const lane = create(BPMN, 'lane', { id: uniqueId('Lane'), name });
    laneSet.append(lane);

    const box = { ...parent.box };
    const headerExtent = horizontal ? 'width' : 'height';
    const headerAxis = horizontal ? 'x' : 'y';
    const header = Math.min(30, box[headerExtent] / 2);
    box[headerAxis] += header;
    box[headerExtent] -= header;
    if (lanes.length) {
      const axis = horizontal ? 'y' : 'x';
      const extent = horizontal ? 'height' : 'width';
      const size = 120;
      const boundary = parent.box[axis] + parent.box[extent];
      if (nested) extendLaneStack(diagram, parent, parentElement, size);
      else {
        moveDiagramAfter(diagram, axis, boundary, size, pool, true);
        const poolBounds = children(pool.item, DC, 'Bounds')[0];
        poolBounds.setAttribute(extent, pool.box[extent] + size);
      }
      box[axis] = boundary;
      box[extent] = size;
    } else if (nested) {
      const refs = children(parentElement, BPMN, 'flowNodeRef');
      makeRoomForChildLane(diagram, parent, refs, box, headerAxis, headerExtent);
      for (const ref of refs) lane.append(ref);
    } else {
      for (const node of process.children) {
        const kind = node.localName;
        if (node.namespaceURI !== BPMN || !node.id ||
            !(/(Task|Event|Gateway)$/.test(kind) ||
              ['task', 'callActivity', 'subProcess', 'adHocSubProcess', 'transaction'].includes(kind))) continue;
        const ref = create(BPMN, 'flowNodeRef', {});
        ref.textContent = node.id;
        lane.append(ref);
      }
    }

    const shape = create(DIAGRAM, 'BPMNShape', {
      id: uniqueId('Shape_Lane'), bpmnElement: lane.id, isHorizontal: String(horizontal),
    });
    const bounds = create(DC, 'Bounds', {});
    writeNumbers(bounds, box);
    shape.append(bounds);
    plane.insertBefore(shape, children(plane, DIAGRAM, 'BPMNEdge')[0] ?? null);
    return name;
  }

  function makeRoomForChildLane(diagram, parent, refs, box, axis, extent) {
    const ids = new Set(refs.map(ref => ref.textContent.trim()));
    for (const id of [...ids]) {
      const shape = diagram.shapes.get(id);
      for (const item of shape?.element.getElementsByTagNameNS(BPMN, '*') ?? []) {
        if (item.id) ids.add(item.id);
      }
    }
    const content = [...diagram.shapes.values()].filter(shape => ids.has(shape.id) ||
      (isDataObject(shape) && containsCenter(parent, shape)) ||
      (shape.kind === 'boundaryEvent' && ids.has(shape.element.getAttribute('attachedToRef'))));
    if (!content.length) return;

    const left = Math.min(...content.map(shape => shape.box[axis]));
    const shift = Math.max(0, Math.ceil(box[axis] + Math.min(30, box[extent] / 2) + 6 - left));
    if (!shift) return;
    const right = Math.max(...content.flatMap(shape => [shape.box, shape.label].filter(Boolean))
      .map(item => item[axis] + item[extent]));
    const growth = Math.max(0, Math.ceil(right + shift + 8 - box[axis] - box[extent]));
    if (growth) {
      resizeContainer(diagram, parent.id, axis === 'x' ? growth : 0, axis === 'y' ? growth : 0);
      box[extent] += growth;
    }
    const move = startMove(diagram, content[0], content.slice(1));
    offsetMove(move, axis === 'x' ? shift : 0, axis === 'y' ? shift : 0);
    commitMove(diagram, move);
  }

  function canRename(shape) {
    return Boolean(shape && (['participant', 'lane'].includes(shape.kind) || shape.kind.endsWith('Event') || canMoveNode(shape)));
  }

  function nodeLabelBounds(shape) {
    const { x, y, width, height } = shape.box;
    return shape.label ?? { x, y: y + height + 4, width, height: 16 };
  }

  function edgeLabelBounds(edge) {
    const middle = edge.points[Math.floor(edge.points.length / 2)];
    return edge.label ?? { x: middle.x, y: middle.y - 20, width: 0, height: 14 };
  }

  function canMoveNode(shape) {
    return Boolean(shape && (isTask(shape) || isData(shape.kind) || isArtifact(shape.kind) || isConversation(shape.kind) ||
      subprocessKinds.has(shape.kind) || Object.hasOwn(choreographyTypes, shape.kind) ||
      shape.kind === 'callActivity' || shape.kind.endsWith('Gateway') || shape.kind === 'boundaryEvent' ||
      /^(startEvent|intermediateCatchEvent|intermediateThrowEvent|endEvent)$/.test(shape.kind)));
  }

  function startNodeMove(diagram, id, selectedIds = []) {
    if (selectedIds.length > 1) {
      const moves = selectedIds.map(selectedId => startNodeMove(diagram, selectedId));
      const roots = moves.filter(candidate => !moves.some(other =>
        other !== candidate && other.ids.has(candidate.shape.id)));
      const shapes = new Set(roots.flatMap(move => move.positions.map(({ shape }) => shape)));
      const primary = diagram.shapes.get(id);
      shapes.delete(primary);
      const move = startMove(diagram, primary, [...shapes]);
      move.memberMoves = roots;
      return move;
    }
    const shape = diagram.shapes.get(id);
    if (!canMoveNode(shape)) throw new Error('移動する要素を選んでください。');
    const node = [...diagram.document.getElementsByTagNameNS(BPMN, shape.kind)].find(element => element.id === id);
    const descendants = subprocessKinds.has(shape.kind) || shape.kind === 'subChoreography'
      ? [...node.getElementsByTagNameNS(BPMN, '*')] : [];
    const attached = [...diagram.document.getElementsByTagNameNS(BPMN, 'boundaryEvent')]
      .filter(event => event.getAttribute('attachedToRef') === id);
    const members = [...new Set([...descendants, ...attached].map(element => diagram.shapes.get(element.id)).filter(Boolean))];
    const move = startMove(diagram, shape, members);
    for (let parent = node.parentElement; parent && !move.container; parent = parent.parentElement) {
      if (parent.namespaceURI === BPMN && (subprocessKinds.has(parent.localName) || parent.localName === 'subChoreography')) {
        move.container = diagram.shapes.get(parent.id);
      }
    }
    if (!move.container && !shape.lane) {
      const target = laneTargets(diagram).find(({ process }) =>
        [...process.getElementsByTagNameNS(BPMN, shape.kind)].some(element => element.id === id));
      if (target && isDataObject(shape)) {
        move.container = [...target.process.getElementsByTagNameNS(BPMN, 'lane')]
          .map(element => diagram.shapes.get(element.id))
          .filter(lane => lane && containsCenter(lane, shape))
          .sort((a, b) => a.box.width * a.box.height - b.box.width * b.box.height)[0];
      }
      move.container ??= target?.pool;
    }
    if (shape.kind === 'boundaryEvent') {
      move.attachedTo = diagram.shapes.get(node.getAttribute('attachedToRef'));
    }
    return move;
  }

  function moveNodeLabel(diagram, id, dx, dy) {
    const shape = diagram.shapes.get(id);
    if (!shape?.name || (!/(Event|Gateway)$/.test(shape.kind) && !isData(shape.kind) && shape.kind !== 'group')) {
      throw new Error('移動するラベルが見つかりません。');
    }
    writeLabelOffset(diagram, shape.item, nodeLabelBounds(shape), dx, dy);
    return shape.name;
  }

  function moveEdgeLabel(diagram, id, dx, dy) {
    const edge = diagram.edges.find(candidate => candidate.id === id);
    if (!edge?.name) throw new Error('移動する接続線のラベルが見つかりません。');
    writeLabelOffset(diagram, edge.item, edgeLabelBounds(edge), dx, dy);
    return edge.name;
  }

  function renameEdgeLabel(diagram, id, name) {
    const edge = diagram.edges.find(candidate => candidate.id === id);
    if (!edge) throw new Error('ラベルを変更する接続線を選んでください。');
    const element = edge.element;
    let extensions = children(element, BPMN, 'extensionElements')[0];
    let label = extensions && children(extensions, EDITOR, 'edgeLabel')[0];
    if (['sequenceFlow', 'messageFlow', 'conversationLink'].includes(edge.kind)) {
      if (name) element.setAttribute('name', name);
      else element.removeAttribute('name');
      label?.remove();
    } else if (name) {
      if (!extensions) {
        extensions = diagramElements(diagram.document).create(BPMN, 'extensionElements', {});
        const reference = [...element.children].find(child => !(child.namespaceURI === BPMN && child.localName === 'documentation'));
        element.insertBefore(extensions, reference ?? null);
      }
      if (!label) {
        label = diagram.document.createElementNS(EDITOR, 'editor:edgeLabel');
        extensions.append(label);
      }
      element.removeAttribute('name');
      label.textContent = name;
    } else {
      element.removeAttribute('name');
      label?.remove();
    }
    return name;
  }

  function writeLabelOffset(diagram, item, box, dx, dy) {
    const { create } = diagramElements(diagram.document);
    let label = children(item, DIAGRAM, 'BPMNLabel')[0];
    if (!label) {
      label = create(DIAGRAM, 'BPMNLabel', {});
      item.append(label);
    }
    let bounds = children(label, DC, 'Bounds')[0];
    if (!bounds) {
      bounds = create(DC, 'Bounds', {});
      label.append(bounds);
    }
    writeNumbers(bounds, { ...box, x: box.x + dx, y: box.y + dy });
  }

  function renameShape(diagram, id, name, minimumExtent = 0) {
    const shape = diagram.shapes.get(id);
    if (!canRename(shape)) {
      throw new Error('名前を変更する要素を選んでください。');
    }
    const element = [...diagram.document.getElementsByTagNameNS(BPMN, shape.kind)]
      .find(candidate => candidate.id === id);
    if (shape.kind === 'textAnnotation') {
      let text = children(element, BPMN, 'text')[0];
      if (!text) {
        text = diagramElements(diagram.document).create(BPMN, 'text', {});
        element.append(text);
      }
      text.textContent = name;
    } else if (shape.kind === 'group') {
      const definitions = diagram.document.documentElement;
      let categoryValue = [...diagram.document.getElementsByTagNameNS(BPMN, 'categoryValue')]
        .find(value => value.id === element.getAttribute('categoryValueRef'));
      if (!categoryValue) {
        const { create, uniqueId } = diagramElements(diagram.document);
        const category = create(BPMN, 'category', { id: uniqueId('Category') });
        categoryValue = create(BPMN, 'categoryValue', { id: uniqueId('CategoryValue') });
        category.append(categoryValue);
        definitions.insertBefore(category, children(definitions, DIAGRAM, 'BPMNDiagram')[0]);
        element.setAttribute('categoryValueRef', categoryValue.id);
      }
      categoryValue.setAttribute('value', name);
    } else element.setAttribute('name', name);
    if (shape.kind === 'lane') growLane(diagram, shape, element, minimumExtent);
    return name;
  }

  function growLane(diagram, lane, element, minimumExtent) {
    const horizontal = lane.item.getAttribute('isHorizontal') !== 'false';
    const extent = horizontal ? 'height' : 'width';
    const growth = Math.ceil(minimumExtent - lane.box[extent]);
    if (growth > 0) extendLaneStack(diagram, lane, element, growth);
  }

  function extendLaneStack(diagram, lane, element, growth) {
    const horizontal = lane.item.getAttribute('isHorizontal') !== 'false';
    const extent = horizontal ? 'height' : 'width';
    const axis = horizontal ? 'y' : 'x';
    const pool = poolForShape(diagram, lane);
    const boundary = lane.box[axis] + lane.box[extent];
    moveDiagramAfter(diagram, axis, boundary, growth, pool ?? lane, true);

    const growing = new Set([lane, pool]);
    for (let parent = element.parentElement; parent; parent = parent.parentElement) {
      if (parent.namespaceURI === BPMN && parent.localName === 'lane') {
        growing.add(diagram.shapes.get(parent.id));
      }
    }
    for (const shape of growing) {
      if (!shape) continue;
      const bounds = children(shape.item, DC, 'Bounds')[0];
      bounds.setAttribute(extent, shape.box[extent] + growth);
    }
  }

  function nodePosition(diagram, container, footprintWidth, footprintHeight) {
    const { x, y, width, height } = container.box;
    const hasHeader = ['lane', 'participant'].includes(container.kind);
    const horizontal = container.item.getAttribute('isHorizontal') !== 'false';
    const occupied = [...diagram.shapes.values()]
      .filter(shape => shape !== container && shape.kind !== 'participant' && shape.kind !== 'lane' &&
        !shape.element?.contains?.(container.element))
      .flatMap(shape => [shape.box, shape.label]).filter(Boolean);
    for (let top = y + (hasHeader && !horizontal ? 42 : 12); top + footprintHeight <= y + height; top += 16) {
      for (let left = x + (hasHeader && horizontal ? 36 : 6); left + footprintWidth <= x + width; left += 16) {
        const clear = occupied.every(box => left + footprintWidth + 8 <= box.x || left >= box.x + box.width + 8 ||
          top + footprintHeight + 8 <= box.y || top >= box.y + box.height + 8);
        if (clear) return { x: left, y: top };
      }
    }
    throw new Error('選択したプールやレーンに要素を置ける空きがありません。');
  }

  function diagramRoot(diagram) {
    const id = diagram.plane.getAttribute('bpmnElement');
    return [...diagram.document.documentElement.children].find(element => element.namespaceURI === BPMN && element.id === id);
  }

  function nodeContext(diagram, selectedId, boundary = false) {
    const root = diagramRoot(diagram);
    const selected = diagram.shapes.get(selectedId);
    const element = selected?.element;
    const pool = poolForShape(diagram, selected);
    const owner = laneTargets(diagram).find(target => target.pool === pool);
    const eventHost = boundary && element && (isTask(selected) || subprocessKinds.has(selected.kind) ||
      selected.kind === 'callActivity' || Object.hasOwn(choreographyTypes, selected.kind));
    if (boundary && !eventHost) return null;

    let process = owner?.process ?? (['process', 'choreography'].includes(root?.localName) ? root : undefined);
    if (eventHost) process = element.parentElement;
    else if (element && (subprocessKinds.has(selected.kind) || selected.kind === 'subChoreography')) process = element;
    if (!process) return null;

    const lanes = [...process.getElementsByTagNameNS(BPMN, 'lane')];
    let lane = selected?.kind === 'lane' ? lanes.find(candidate => candidate.id === selectedId)
      : eventHost ? lanes.find(candidate => candidate.id === selected.lane)
      : process === owner?.process ? lanes.find(candidate => diagram.shapes.has(candidate.id)) : undefined;
    while (lane && !eventHost) {
      const child = children(lane, BPMN, 'childLaneSet')
        .flatMap(set => children(set, BPMN, 'lane')).find(candidate => diagram.shapes.has(candidate.id));
      if (!child) break;
      lane = child;
    }
    const container = diagram.shapes.get(lane?.id) ?? (process === element ? selected : pool);
    return {
      root, process, lane, container, host: eventHost ? selected : undefined,
      kind: (eventHost && element.localName === 'transaction') ||
        (eventHost && process.localName === 'transaction') ? 'transaction'
        : process.getAttribute('triggeredByEvent') === 'true' ? 'eventSubProcess' : process.localName,
    };
  }

  function nodeOptions(diagram, id, kind) {
    const root = diagramRoot(diagram);
    const collaboration = root?.localName === 'collaboration';
    if (Object.hasOwn(connectionTypes, kind)) {
      if (['messageFlow', 'conversationLink'].includes(kind) && !collaboration) return null;
      if (['dataInputAssociation', 'dataOutputAssociation'].includes(kind) && root?.localName === 'choreography') return null;
      return diagram.shapes.size >= 2 ? { triggers: [] } : null;
    }
    if (Object.hasOwn(supportingTypes, kind)) {
      if (kind === 'message') return diagram.edges.some(edge => edge.kind === 'messageFlow') ? { triggers: [] } : null;
      if (isConversation(kind)) return collaboration && children(root, BPMN, 'participant').length >= 2 ? { triggers: [] } : null;
      if (isArtifact(kind)) return root ? { triggers: [] } : null;
      const context = nodeContext(diagram, id);
      return context?.process && root?.localName !== 'choreography' ? { triggers: [] } : null;
    }
    if (![activityTypes, gatewayTypes, eventTypes, choreographyTypes, dataTypes].some(types => Object.hasOwn(types, kind))) return null;
    const context = nodeContext(diagram, id, kind === 'boundaryEvent');
    if (!context) return null;
    const choreography = context.root?.localName === 'choreography';
    if (choreography && (Object.hasOwn(activityTypes, kind) || Object.hasOwn(dataTypes, kind))) return null;
    if (!choreography && Object.hasOwn(choreographyTypes, kind)) return null;
    if (!Object.hasOwn(eventTypes, kind)) {
      return { triggers: [], loop: Object.hasOwn(activityTypes, kind) || Object.hasOwn(choreographyTypes, kind),
        compensation: Object.hasOwn(activityTypes, kind) };
    }
    return eventOptions(kind, context.kind, choreography, context.host?.kind);
  }

  function eventOptions(kind, contextKind, choreography, hostKind) {
    let triggers = eventTriggers(kind, contextKind);
    if (hostKind !== 'transaction' && kind === 'boundaryEvent') {
      triggers = triggers.filter(trigger => trigger !== 'cancel');
    }
    if (choreography) {
      const allowed = {
        startEvent: ['none', 'timer', 'conditional', 'signal', 'multiple'],
        intermediateCatchEvent: ['timer', 'conditional', 'link', 'signal'],
        intermediateThrowEvent: ['none', 'link'],
        boundaryEvent: ['timer', 'conditional', 'signal', ...(hostKind === 'choreographyTask' ? ['message'] : [])],
        endEvent: ['none', 'signal', 'terminate'],
      };
      triggers = triggers.filter(trigger => allowed[kind].includes(trigger));
    }
    return triggers.length ? { triggers, nonInterrupting:
      kind === 'boundaryEvent' || (kind === 'startEvent' && contextKind === 'eventSubProcess') ? [...interruptible] : [] } : null;
  }

  function flowTypeOptions(diagram, id) {
    const shape = diagram.shapes.get(id);
    if (!shape) return null;
    const { element, kind } = shape;
    if (Object.hasOwn(eventTypes, kind)) {
      const parent = element.parentElement;
      const host = diagram.shapes.get(element.getAttribute('attachedToRef'));
      const context = host?.kind === 'transaction' ? 'transaction'
        : parent?.getAttribute('triggeredByEvent') === 'true' ? 'eventSubProcess' : parent?.localName;
      const options = eventOptions(kind, context, diagramRoot(diagram)?.localName === 'choreography', host?.kind);
      if (!options) return null;
      return { ...options, kind, trigger: shape.trigger ?? 'none',
        isNonInterrupting: element.getAttribute('cancelActivity') === 'false' || element.getAttribute('isInterrupting') === 'false' };
    }
    if (isTask(shape)) {
      return { kind, types: Object.keys(activityTypes).filter(type => isTask({ kind: type })) };
    }
    if (Object.hasOwn(gatewayTypes, kind)) {
      const current = element.getAttribute('instantiate') === 'true' && kind === 'eventBasedGateway'
        ? element.getAttribute('eventGatewayType') === 'Parallel' ? 'parallelStartGateway' : 'exclusiveStartGateway' : kind;
      const hasIncoming = [...diagram.document.getElementsByTagNameNS(BPMN, 'sequenceFlow')]
        .some(flow => flow.getAttribute('targetRef') === id);
      return { kind: current, types: Object.keys(gatewayTypes).filter(type => !hasIncoming || !type.endsWith('StartGateway')) };
    }
    if (subprocessKinds.has(kind)) {
      const current = kind === 'subProcess' && element.getAttribute('triggeredByEvent') === 'true' ? 'eventSubProcess' : kind;
      const hasFlow = diagram.edges.some(edge => edge.source === id || edge.target === id);
      const hasContent = [...element.children].some(child => child.namespaceURI === BPMN && (
        canMoveNode({ kind: child.localName }) || child.localName === 'sequenceFlow'));
      const types = hasContent ? [current] : ['subProcess', 'eventSubProcess', 'transaction', 'adHocSubProcess']
        .filter(type => type !== 'eventSubProcess' || !hasFlow);
      return { kind: current, types };
    }
    return null;
  }

  function changeFlowType(diagram, id, kind, trigger, nonInterrupting) {
    const options = flowTypeOptions(diagram, id);
    const shape = diagram.shapes.get(id);
    if (!options) return;
    const original = shape.element;
    const { create, uniqueId } = diagramElements(diagram.document);
    if (options.triggers) {
      if (trigger !== options.trigger && options.triggers.includes(trigger)) {
        for (const child of [...original.children]) {
          if (child.namespaceURI === BPMN &&
              (child.localName.endsWith('EventDefinition') || child.localName === 'eventDefinitionRef')) child.remove();
        }
        original.removeAttribute('parallelMultiple');
        const definitions = diagram.document.documentElement;
        addEventDefinitions(original, shape.kind, trigger, false, create, uniqueId, definitions,
          children(definitions, DIAGRAM, 'BPMNDiagram')[0], diagramRoot(diagram)?.localName === 'choreography');
      }
      if (options.nonInterrupting.includes(trigger) || options.isNonInterrupting) {
        const attribute = shape.kind === 'boundaryEvent' ? 'cancelActivity' : 'isInterrupting';
        if (nonInterrupting && options.nonInterrupting.includes(trigger)) original.setAttribute(attribute, 'false');
        else original.removeAttribute(attribute);
      }
      return;
    }
    if (kind === options.kind || !options.types?.includes(kind)) return;
    const tag = kind === 'eventSubProcess' ? 'subProcess' : kind.endsWith('StartGateway') ? 'eventBasedGateway' : kind;
    const replacement = create(BPMN, tag, {});
    const reset = new Set(isTask(shape) ? ['implementation', 'messageRef', 'operationRef', 'instantiate', 'scriptFormat']
      : shape.kind.endsWith('Gateway') ? ['instantiate', 'eventGatewayType'] : ['triggeredByEvent', 'method', 'ordering', 'cancelRemainingInstances']);
    if (shape.kind.endsWith('Gateway') && !['exclusiveGateway', 'inclusiveGateway', 'complexGateway'].includes(tag)) reset.add('default');
    for (const attribute of original.attributes) {
      if (!attribute.namespaceURI && reset.has(attribute.localName)) continue;
      replacement.setAttributeNS(attribute.namespaceURI, attribute.name, attribute.value);
    }
    const removedChildren = new Set(['script', 'rendering', 'activationCondition', 'completionCondition']);
    for (const child of [...original.childNodes]) {
      if (child.namespaceURI !== BPMN || !removedChildren.has(child.localName)) replacement.append(child);
    }
    if (kind === 'eventSubProcess') replacement.setAttribute('triggeredByEvent', 'true');
    if (kind.endsWith('StartGateway')) {
      replacement.setAttribute('instantiate', 'true');
      replacement.setAttribute('eventGatewayType', kind === 'parallelStartGateway' ? 'Parallel' : 'Exclusive');
    }
    original.replaceWith(replacement);
  }

  function addEventDefinitions(node, kind, trigger, nonInterrupting, create, uniqueId, definitions, firstDiagram, choreography) {
    if (trigger === 'parallelMultiple') node.setAttribute('parallelMultiple', 'true');
    if (nonInterrupting) node.setAttribute(kind === 'boundaryEvent' ? 'cancelActivity' : 'isInterrupting', 'false');
    const variants = ['multiple', 'parallelMultiple'].includes(trigger)
      ? choreography ? ['timer', 'signal'] : ['message', 'signal'] : [trigger];
    for (const variant of variants) {
      if (variant === 'none') continue;
      const event = create(BPMN, variant + 'EventDefinition', { id: uniqueId('EventDefinition') });
      if (['message', 'signal', 'error', 'escalation'].includes(variant)) {
        const root = create(BPMN, variant, { id: uniqueId(variant), name: triggerNames[variant] });
        definitions.insertBefore(root, firstDiagram);
        event.setAttribute(variant + 'Ref', root.id);
      }
      if (variant === 'timer' || variant === 'conditional') {
        const expression = create(BPMN, variant === 'timer' ? 'timeDuration' : 'condition', {});
        expression.textContent = variant === 'timer' ? 'PT1M' : 'false';
        event.append(expression);
      }
      if (variant === 'link') event.setAttribute('name', triggerNames.link);
      node.append(event);
    }
  }

  function ioItem(owner, kind, name, create, uniqueId) {
    let io = children(owner, BPMN, 'ioSpecification')[0];
    if (!io) {
      io = create(BPMN, 'ioSpecification', {});
      const preceding = ['documentation', 'extensionElements', 'auditing', 'monitoring', 'supportedInterfaceRef',
        'categoryValueRef', 'incoming', 'outgoing'];
      const following = [...owner.children].find(node => node.namespaceURI === BPMN && !preceding.includes(node.localName));
      owner.insertBefore(io, following ?? null);
    }
    for (const setType of ['inputSet', 'outputSet']) {
      if (!children(io, BPMN, setType).length) {
        const set = create(BPMN, setType, { id: uniqueId(setType) });
        io.insertBefore(set, setType === 'inputSet' ? children(io, BPMN, 'outputSet')[0] ?? null : null);
      }
    }
    const item = create(BPMN, kind, { id: uniqueId(kind), name });
    io.insertBefore(item, [...io.children].find(node => node.namespaceURI === BPMN &&
      (['inputSet', 'outputSet'].includes(node.localName) || kind === 'dataInput' && node.localName === 'dataOutput')) ?? null);
    const input = kind === 'dataInput';
    const set = children(io, BPMN, input ? 'inputSet' : 'outputSet')[0];
    const ref = create(BPMN, input ? 'dataInputRefs' : 'dataOutputRefs', {});
    ref.textContent = item.id;
    const following = [...set.children].find(node => node.namespaceURI === BPMN &&
      !['documentation', 'extensionElements', ref.localName].includes(node.localName));
    set.insertBefore(ref, following ?? null);
    return item;
  }

  function dropPosition(point, width, height, container) {
    const x = Math.round(point.x - width / 2);
    const y = Math.round(point.y - height / 2);
    if (!container) return { x, y };
    const box = container.box;
    const strip = ['participant', 'lane'].includes(container.kind);
    const horizontal = container.item.getAttribute('isHorizontal') !== 'false';
    return {
      x: clamp(x, box.x + (strip && horizontal ? 30 : 0), box.x + box.width - width),
      y: clamp(y, box.y + (strip && !horizontal ? 30 : 0), box.y + box.height - height),
    };
  }

  function appendSupporting(diagram, selectedId, kind, point) {
    const root = diagramRoot(diagram);
    const context = nodeContext(diagram, selectedId);
    const definitions = diagram.document.documentElement;
    const diagramElement = children(definitions, DIAGRAM, 'BPMNDiagram')[0];
    const { create, uniqueId } = diagramElements(diagram.document);
    const name = supportingTypes[kind];
    const [left, top, span] = diagramBounds(diagram);
    const width = kind === 'group' ? 190 : kind === 'textAnnotation' ? 145
      : isConversation(kind) ? 100 : kind === 'dataStoreReference' ? 64 : 42;
    const height = kind === 'group' ? 105 : kind === 'textAnnotation' || isConversation(kind) ? 70 : 48;
    const container = isConversation(kind) || kind === 'group' ? undefined : context?.container;
    const external = isData(kind) || isConversation(kind) || kind === 'group';
    const footprint = external ? Math.max(width, name.length * 14 + 12) : width;
    const position = point ? dropPosition(point, width, height, container)
      : container ? nodePosition(diagram, container, footprint, height + (external ? 22 : 0))
      : { x: diagram.shapes.size ? left + span + 25 : 90, y: diagram.shapes.size ? top + 30 : 90 };
    if (external && !point) position.x += (footprint - width) / 2;
    const process = context?.process;
    let node;
    if (kind === 'dataInput' || kind === 'dataOutput') {
      let owner = process;
      while (owner?.parentElement?.localName && owner.localName !== 'process') owner = owner.parentElement;
      if (owner?.localName !== 'process') throw new Error('プロセスを持つプールまたはレーンを選んでください。');
      node = ioItem(owner, kind, name, create, uniqueId);
    } else if (kind === 'dataStoreReference') {
      const store = create(BPMN, 'dataStore', { id: uniqueId('DataStore'), name, isUnlimited: 'true' });
      definitions.insertBefore(store, diagramElement);
      node = create(BPMN, kind, { id: uniqueId(kind), name, dataStoreRef: store.id });
      const following = [...process.children].find(child => ['association', 'group', 'textAnnotation', 'resourceRole',
        'performer', 'humanPerformer', 'potentialOwner', 'correlationSubscription', 'supports'].includes(child.localName));
      process.insertBefore(node, following ?? null);
    } else if (isArtifact(kind)) {
      node = create(BPMN, kind, { id: uniqueId(kind) });
      if (kind === 'textAnnotation') {
        const text = create(BPMN, 'text', {});
        text.textContent = name;
        node.append(text);
      } else {
        const category = create(BPMN, 'category', { id: uniqueId('Category') });
        const value = create(BPMN, 'categoryValue', { id: uniqueId('CategoryValue'), value: name });
        category.append(value);
        definitions.insertBefore(category, diagramElement);
        node.setAttribute('categoryValueRef', value.id);
      }
      insertArtifact(process ?? root, node);
    } else if (isConversation(kind)) {
      const participants = children(root, BPMN, 'participant');
      if (participants.length < 2) throw new Error('会話を追加するには、プールを２つ以上追加してください。');
      node = create(BPMN, kind, { id: uniqueId(kind), name });
      for (const participant of participants.slice(0, 2)) {
        const ref = create(BPMN, 'participantRef', {});
        ref.textContent = participant.id;
        node.append(ref);
      }
      if (kind === 'callConversation') {
        const called = create(BPMN, 'collaboration', { id: uniqueId('CalledCollaboration'), name: '呼び出し先' });
        for (const participant of participants.slice(0, 2)) {
          const shadow = create(BPMN, 'participant', { id: uniqueId('Participant'), name: participant.getAttribute('name') ?? '' });
          called.append(shadow);
          const association = create(BPMN, 'participantAssociation', { id: uniqueId('ParticipantAssociation') });
          for (const [tag, id] of [['innerParticipantRef', shadow.id], ['outerParticipantRef', participant.id]]) {
            const ref = create(BPMN, tag, {});
            ref.textContent = id;
            association.append(ref);
          }
          node.append(association);
        }
        definitions.insertBefore(called, diagramElement);
        node.setAttribute('calledCollaborationRef', called.id);
      }
      const following = [...root.children].find(child =>
        ['conversationAssociation', 'participantAssociation', 'messageFlowAssociation', 'correlationKey', 'conversationLink'].includes(child.localName));
      root.insertBefore(node, following ?? null);
    }
    if (!node) throw new Error('追加する要素の種類が無効です。');
    const shape = create(DIAGRAM, 'BPMNShape', { id: uniqueId('Shape'), bpmnElement: node.id });
    const bounds = create(DC, 'Bounds', {});
    writeNumbers(bounds, { ...position, width, height });
    shape.append(bounds);
    if (external) {
      const label = create(DIAGRAM, 'BPMNLabel', {});
      const labelBounds = create(DC, 'Bounds', {});
      writeNumbers(labelBounds, { x: position.x + (width - footprint) / 2, y: position.y + height + 4, width: footprint, height: 16 });
      label.append(labelBounds);
      shape.append(label);
    }
    diagram.plane.insertBefore(shape, children(diagram.plane, DIAGRAM, 'BPMNEdge')[0] ?? null);
    return name;
  }

  function insertArtifact(owner, artifact) {
    const after = ['resourceRole', 'performer', 'humanPerformer', 'potentialOwner', 'correlationSubscription', 'supports',
      'conversation', 'subConversation', 'callConversation', 'conversationAssociation', 'participantAssociation',
      'messageFlowAssociation', 'correlationKey', 'conversationLink'];
    const following = [...owner.children].find(node => node.namespaceURI === BPMN && after.includes(node.localName));
    owner.insertBefore(artifact, following ?? null);
  }

  function appendNode(diagram, selectedId, kind, { trigger = 'none', nonInterrupting = false, loop = '', compensation = false, point } = {}) {
    const options = nodeOptions(diagram, selectedId, kind);
    if (!options) throw new Error('この要素を追加できるプール、レーン、またはアクティビティを選んでください。');
    if (Object.hasOwn(supportingTypes, kind) && kind !== 'message') return appendSupporting(diagram, selectedId, kind, point);
    if (options.triggers.length && !options.triggers.includes(trigger)) {
      throw new Error('この位置で使えるイベントの種類を選んでください。');
    }
    const { root, process, lane, container, host, kind: contextKind } = nodeContext(diagram, selectedId, kind === 'boundaryEvent');
    const event = Object.hasOwn(eventTypes, kind);
    const gateway = Object.hasOwn(gatewayTypes, kind);
    const choreography = Object.hasOwn(choreographyTypes, kind);
    const data = Object.hasOwn(dataTypes, kind);
    const baseName = eventTypes[kind] ?? gatewayTypes[kind] ?? activityTypes[kind] ?? choreographyTypes[kind] ?? dataTypes[kind];
    if (!baseName) throw new Error('追加する要素の種類が無効です。');
    const name = data ? dataTypes.dataObjectReference : event && trigger !== 'none' ? triggerNames[trigger] + '・' + baseName : baseName;
    const tag = kind === 'eventSubProcess' ? 'subProcess'
      : ['exclusiveStartGateway', 'parallelStartGateway'].includes(kind) ? 'eventBasedGateway'
      : data ? 'dataObjectReference' : kind;
    const externalLabel = event || gateway || data;
    const width = event ? 36 : gateway ? 50 : data ? 42 : isTask({ kind }) ? 150 : 200;
    const height = event ? 36 : gateway ? 50 : data ? 56 : choreography ? 100 : isTask({ kind }) ? 70 : 84;
    const footprintWidth = externalLabel ? Math.max(80, name.length * 14 + 20) : width;
    const placementWidth = externalLabel && container
      ? Math.max(width, Math.min(footprintWidth, container.box.width - 42)) : footprintWidth;
    const footprintHeight = externalLabel ? height + 24 : height;
    const [left, top, span] = diagramBounds(diagram);
    let position = point && !host ? dropPosition(point, width, height, container)
      : !host && container ? nodePosition(diagram, container, placementWidth, footprintHeight)
      : { x: diagram.shapes.size ? left + span + 25 : 90, y: diagram.shapes.size ? top + 30 : 90 };
    if (externalLabel && !host && !point) position.x += (placementWidth - width) / 2;
    if (host) {
      const used = [...diagram.shapes.values()].filter(shape => shape.element?.getAttribute('attachedToRef') === host.id);
      const step = 40;
      const slots = Math.max(1, Math.floor((host.box.width - 16) / step));
      const slot = Array.from({ length: slots }, (_, index) => host.box.x + 24 + index * step)
        .find(x => used.every(shape => Math.abs(shape.box.x + shape.box.width / 2 - x) >= 36 ||
          Math.abs(shape.box.y + shape.box.height / 2 - host.box.y - host.box.height) >= 18));
      if (slot === undefined) throw new Error('選択したアクティビティの下辺に境界イベントを置ける空きがありません。');
      position = { x: slot - width / 2, y: host.box.y + host.box.height - height / 2 };
    }
    const document = diagram.document;
    const definitions = document.documentElement;
    const firstDiagram = children(definitions, DIAGRAM, 'BPMNDiagram')[0];
    const { create, uniqueId } = diagramElements(document);
    const idPrefix = event ? 'Event' : gateway ? 'Gateway' : data ? 'DataObjectReference' : isTask({ kind }) ? 'Task' : 'Activity';
    const node = create(BPMN, tag, { id: uniqueId(idPrefix), name });
    if (host) node.setAttribute('attachedToRef', host.id);
    if (compensation && options.compensation) node.setAttribute('isForCompensation', 'true');
    if (options.loop && ['Standard', 'MultiInstanceSequential', 'MultiInstanceParallel'].includes(loop)) {
      if (choreography) node.setAttribute('loopType', loop);
      else if (loop === 'Standard') node.append(create(BPMN, 'standardLoopCharacteristics', {}));
      else {
        const characteristics = create(BPMN, 'multiInstanceLoopCharacteristics',
          { isSequential: String(loop === 'MultiInstanceSequential') });
        const cardinality = create(BPMN, 'loopCardinality', {});
        cardinality.textContent = '1';
        characteristics.append(cardinality);
        node.append(characteristics);
      }
    }
    if (kind === 'eventSubProcess') node.setAttribute('triggeredByEvent', 'true');
    if (kind === 'exclusiveStartGateway' || kind === 'parallelStartGateway') {
      node.setAttribute('instantiate', 'true');
      node.setAttribute('eventGatewayType', kind === 'parallelStartGateway' ? 'Parallel' : 'Exclusive');
    }
    if (kind === 'callActivity' || kind === 'callChoreography') {
      const calledKind = kind === 'callActivity' ? 'process' : 'choreography';
      const called = create(BPMN, calledKind, { id: uniqueId('Called'), name: '呼び出し先' });
      if (calledKind === 'process') called.setAttribute('isExecutable', 'false');
      definitions.insertBefore(called, firstDiagram);
      node.setAttribute(kind === 'callActivity' ? 'calledElement' : 'calledChoreographyRef', called.id);
    }
    if (event) {
      addEventDefinitions(node, kind, trigger, nonInterrupting && interruptible.has(trigger) &&
        (kind === 'boundaryEvent' || (kind === 'startEvent' && contextKind === 'eventSubProcess')),
      create, uniqueId, definitions, firstDiagram, root?.localName === 'choreography');
    }

    const trailing = ['association', 'group', 'textAnnotation', 'resourceRole', 'performer',
      'humanPerformer', 'potentialOwner', 'correlationSubscription', 'supports'];
    const reference = [...process.children].find(child => child.namespaceURI === BPMN && trailing.includes(child.localName));
    if (data) {
      const definition = create(BPMN, 'dataObject', { id: uniqueId('DataObject'), name,
        isCollection: String(kind === 'dataObjectCollection') });
      node.setAttribute('dataObjectRef', definition.id);
      process.insertBefore(definition, reference ?? null);
    }
    process.insertBefore(node, reference ?? null);

    if (lane && !data) {
      const ref = create(BPMN, 'flowNodeRef', {});
      ref.textContent = node.id;
      lane.insertBefore(ref, children(lane, BPMN, 'childLaneSet')[0] ?? null);
    }

    const shape = create(DIAGRAM, 'BPMNShape', { id: uniqueId(`Shape_${idPrefix}`), bpmnElement: node.id });
    if (subprocessKinds.has(tag) || ['subChoreography', 'callActivity', 'callChoreography'].includes(tag)) {
      shape.setAttribute('isExpanded', 'false');
    }
    if (container && (subprocessKinds.has(container.kind) || container.kind === 'subChoreography')) {
      container.item.setAttribute('isExpanded', 'true');
    }
    const bounds = create(DC, 'Bounds', {});
    writeNumbers(bounds, { ...position, width, height });
    shape.append(bounds);
    if (externalLabel) {
      const label = create(DIAGRAM, 'BPMNLabel', {});
      const labelBounds = create(DC, 'Bounds', {});
      writeNumbers(labelBounds, { x: position.x + (width - footprintWidth) / 2,
        y: position.y + height + 4, width: footprintWidth, height: 16 });
      label.append(labelBounds);
      shape.append(label);
    }
    diagram.plane.insertBefore(shape, children(diagram.plane, DIAGRAM, 'BPMNEdge')[0] ?? null);
    if (choreography) appendChoreographyBands(diagram, root, node, shape, { ...position, width, height }, create, uniqueId);
    return name;
  }

  function appendChoreographyBands(diagram, root, node, shape, box, create, uniqueId) {
    const participants = children(root, BPMN, 'participant');
    while (participants.length < 2) {
      const participant = create(BPMN, 'participant', { id: uniqueId('Participant'), name: `参加者 ${participants.length + 1}` });
      const reference = participants.at(-1)?.nextSibling ??
        [...root.children].find(element => !['documentation', 'extensionElements', 'participant'].includes(element.localName)) ?? null;
      root.insertBefore(participant, reference);
      participants.push(participant);
    }
    const [sender, receiver] = participants;
    node.setAttribute('initiatingParticipantRef', sender.id);
    const reference = (parent, tag, id) => {
      const ref = create(BPMN, tag, {});
      ref.textContent = id;
      parent.append(ref);
    };
    const drawBand = (participant, offset, bandKind) => {
      reference(node, 'participantRef', participant.id);
      const band = create(DIAGRAM, 'BPMNShape', { id: uniqueId('Shape_Band'), bpmnElement: participant.id,
        choreographyActivityShape: shape.id, participantBandKind: bandKind, isMessageVisible: 'false' });
      const bounds = create(DC, 'Bounds', {});
      writeNumbers(bounds, { ...box, y: box.y + offset, height: 22 });
      band.append(bounds);
      diagram.plane.insertBefore(band, children(diagram.plane, DIAGRAM, 'BPMNEdge')[0] ?? null);
    };
    drawBand(sender, 0, 'top_initiating');
    drawBand(receiver, box.height - 22, 'bottom_non_initiating');
    if (node.localName === 'choreographyTask') {
      const flow = create(BPMN, 'messageFlow', { id: uniqueId('MessageFlow'),
        sourceRef: sender.id, targetRef: receiver.id });
      const preceding = children(root, BPMN, 'messageFlow').at(-1) ?? participants.at(-1);
      root.insertBefore(flow, preceding.nextSibling);
      reference(node, 'messageFlowRef', flow.id);
    }
  }

  function processOwner(element) {
    for (let node = element; node; node = node.parentElement) {
      if (node.namespaceURI === BPMN && (node.localName === 'process' || subprocessKinds.has(node.localName) ||
        node.localName === 'choreography' || node.localName === 'subChoreography')) return node;
    }
  }

  function appendConnection(diagram, sourceId, targetId, kind) {
    const source = diagram.shapes.get(sourceId), target = diagram.shapes.get(targetId);
    if (!source || !target || source === target) throw new Error('異なる始点と終点を選んでください。');
    if (!Object.hasOwn(connectionTypes, kind)) throw new Error('接続線の種類が無効です。');
    const { create, uniqueId } = diagramElements(diagram.document);
    const root = diagramRoot(diagram);
    const sourceScope = processOwner(source.element.parentElement), targetScope = processOwner(target.element.parentElement);
    const name = connectionTypes[kind];
    const sequence = ['sequenceFlow', 'conditionalFlow', 'defaultFlow'].includes(kind);
    const data = ['dataInputAssociation', 'dataOutputAssociation'].includes(kind);
    const association = ['association', 'directedAssociation', 'bidirectionalAssociation', 'compensationAssociation'].includes(kind);
    const tag = sequence ? 'sequenceFlow' : association ? 'association' : kind;
    const edge = create(BPMN, tag, { id: uniqueId(tag) });
    const addRef = (parent, type, id) => {
      const ref = create(BPMN, type, {});
      ref.textContent = id;
      parent.append(ref);
    };
    const activity = shape => isTask(shape) || subprocessKinds.has(shape.kind) || shape.kind === 'callActivity';
    const setEnds = () => {
      edge.setAttribute('sourceRef', sourceId);
      edge.setAttribute('targetRef', targetId);
    };

    if (sequence) {
      const flowNode = shape => activity(shape) || shape.kind.endsWith('Gateway') || shape.kind.endsWith('Event') ||
        Object.hasOwn(choreographyTypes, shape.kind);
      if (!sourceScope || sourceScope !== targetScope || !flowNode(source) || !flowNode(target) ||
          source.kind === 'endEvent' || ['startEvent', 'boundaryEvent'].includes(target.kind) ||
          source.element.getAttribute('triggeredByEvent') === 'true' || target.element.getAttribute('triggeredByEvent') === 'true') {
        throw new Error('同じプロセス内でシーケンスフローを接続できる要素を選んでください。');
      }
      const conditionalSource = activity(source) || ['exclusiveGateway', 'inclusiveGateway', 'complexGateway'].includes(source.kind);
      if (kind !== 'sequenceFlow' && !conditionalSource) {
        throw new Error('条件付き・デフォルトフローの始点にはアクティビティか対応するゲートウェイを選んでください。');
      }
      if (kind === 'defaultFlow' && source.element.hasAttribute('default')) {
        throw new Error('始点にはすでにデフォルトフローがあります。');
      }
      setEnds();
      const heading = ['documentation', 'extensionElements', 'auditing', 'monitoring', 'categoryValueRef', 'incoming', 'outgoing'];
      for (const [shape, refKind] of [[source, 'outgoing'], [target, 'incoming']]) {
        const ref = create(BPMN, refKind, {});
        ref.textContent = edge.id;
        const after = [...shape.element.children].find(child => !heading.includes(child.localName) ||
          (refKind === 'incoming' && child.localName === 'outgoing'));
        shape.element.insertBefore(ref, after ?? null);
      }
      if (kind === 'defaultFlow') source.element.setAttribute('default', edge.id);
      if (kind === 'conditionalFlow') {
        const condition = create(BPMN, 'conditionExpression', {});
        condition.textContent = 'true';
        edge.append(condition);
      }
      const following = [...sourceScope.children].find(child => ['association', 'group', 'textAnnotation', 'resourceRole',
        'performer', 'humanPerformer', 'potentialOwner', 'correlationSubscription', 'supports'].includes(child.localName));
      sourceScope.insertBefore(edge, following ?? null);
    } else if (kind === 'messageFlow') {
      const topProcess = shape => {
        for (let node = shape.element; node; node = node.parentElement) {
          if (node.localName === 'process') return node.id;
        }
        return '';
      };
      const participant = shape => shape.kind === 'participant' ? shape.id
        : children(root, BPMN, 'participant').find(node => node.getAttribute('processRef') === topProcess(shape))?.id;
      const supported = (shape, outgoing) => shape.kind === 'participant' || activity(shape) ||
        shape.kind.endsWith('Event') && shape.trigger === 'message' &&
        (outgoing ? ['intermediateThrowEvent', 'endEvent'].includes(shape.kind)
          : ['startEvent', 'intermediateCatchEvent', 'boundaryEvent'].includes(shape.kind));
      const sender = root?.localName === 'collaboration' && participant(source);
      const receiver = root?.localName === 'collaboration' && participant(target);
      if (!sender || !receiver || sender === receiver || !supported(source, true) || !supported(target, false)) {
        throw new Error('異なるプールの参加者、アクティビティ、または方向が合うメッセージイベントを選んでください。');
      }
      setEnds();
      const preceding = children(root, BPMN, 'messageFlow').at(-1) ?? children(root, BPMN, 'participant').at(-1);
      root.insertBefore(edge, preceding?.nextSibling ?? null);
    } else if (data) {
      const input = kind === 'dataInputAssociation';
      const object = input ? source : target;
      const task = input ? target : source;
      if (!isData(object.kind) || !activity(task) || sourceScope !== targetScope || !sourceScope) {
        throw new Error(input ? '同じプロセス内のデータからアクティビティへ接続してください。'
          : '同じプロセス内のアクティビティからデータへ接続してください。');
      }
      const item = ioItem(task.element, input ? 'dataInput' : 'dataOutput',
        input ? '入力' : '出力', create, uniqueId);
      addRef(edge, 'sourceRef', input ? object.id : item.id);
      addRef(edge, 'targetRef', input ? item.id : object.id);
      const after = ['resourceRole', 'performer', 'humanPerformer', 'potentialOwner', 'standardLoopCharacteristics',
        'multiInstanceLoopCharacteristics', 'laneSet', 'completionCondition', 'script'];
      if (input) after.push('dataOutputAssociation');
      const following = [...task.element.children].find(child => after.includes(child.localName));
      task.element.insertBefore(edge, following ?? null);
    } else if (kind === 'conversationLink') {
      if (root?.localName !== 'collaboration' || source.kind !== 'participant' || !isConversation(target.kind)) {
        throw new Error('会話リンクはプールから会話へ接続してください。');
      }
      setEnds();
      if (!children(target.element, BPMN, 'participantRef').some(ref => ref.textContent.trim() === source.id)) {
        const reference = create(BPMN, 'participantRef', {});
        reference.textContent = source.id;
        const following = [...target.element.children].find(child =>
          !['documentation', 'extensionElements', 'participantRef'].includes(child.localName));
        target.element.insertBefore(reference, following ?? null);
      }
      root.append(edge);
    } else if (association) {
      if (kind === 'compensationAssociation' && (source.trigger !== 'compensate' || !activity(target) ||
          target.element.getAttribute('isForCompensation') !== 'true' || sourceScope !== targetScope)) {
        throw new Error('補償イベントから、補償に設定したアクティビティへ接続してください。');
      }
      const owner = sourceScope === targetScope && sourceScope ? sourceScope : root;
      if (!owner) throw new Error('関連を追加できるプロセスまたはコラボレーションがありません。');
      setEnds();
      edge.setAttribute('associationDirection', kind === 'association' ? 'None'
        : kind === 'bidirectionalAssociation' ? 'Both' : 'One');
      insertArtifact(owner, edge);
    }

    const shape = create(DIAGRAM, 'BPMNEdge', { id: uniqueId('Edge'), bpmnElement: edge.id,
      sourceElement: source.item.id, targetElement: target.item.id });
    const ax = source.box.x + source.box.width / 2, ay = source.box.y + source.box.height / 2;
    const bx = target.box.x + target.box.width / 2, by = target.box.y + target.box.height / 2;
    const horizontal = Math.abs(bx - ax) >= Math.abs(by - ay);
    const direction = Math.sign(horizontal ? bx - ax : by - ay) || 1;
    const start = horizontal ? { x: ax + direction * source.box.width / 2, y: ay }
      : { x: ax, y: ay + direction * source.box.height / 2 };
    const end = horizontal ? { x: bx - direction * target.box.width / 2, y: by }
      : { x: bx, y: by - direction * target.box.height / 2 };
    const middle = horizontal ? (start.x + end.x) / 2 : (start.y + end.y) / 2;
    const points = horizontal ? [start, { x: middle, y: start.y }, { x: middle, y: end.y }, end]
      : [start, { x: start.x, y: middle }, { x: end.x, y: middle }, end];
    for (const [index, point] of points.entries()) {
      if (index && index < points.length - 1 && (samePoint(point, points[index - 1]) || samePoint(point, end))) continue;
      const waypoint = create(DI, 'waypoint', {});
      writeNumbers(waypoint, point);
      shape.append(waypoint);
    }
    diagram.plane.append(shape);
    return name;
  }

  function appendMessage(diagram, edgeId) {
    const edge = diagram.edges.find(candidate => candidate.id === edgeId && candidate.kind === 'messageFlow');
    if (!edge) throw new Error('メッセージを追加するメッセージフローを選んでください。');
    const { create, uniqueId } = diagramElements(diagram.document);
    const definitions = diagram.document.documentElement;
    if (!edge.element.hasAttribute('messageRef')) {
      const message = create(BPMN, 'message', { id: uniqueId('Message'), name: 'メッセージ' });
      definitions.insertBefore(message, children(definitions, DIAGRAM, 'BPMNDiagram')[0]);
      edge.element.setAttribute('messageRef', message.id);
    }
    edge.item.setAttribute('messageVisibleKind', 'initiating');
    return 'メッセージ';
  }

  function deleteShape(diagram, id) {
    const shape = diagram.shapes.get(id) ?? diagram.edges.find(edge => edge.id === id);
    if (!shape || (!canRename(shape) && !shape.points)) throw new Error('削除する要素を選んでください。');
    const elements = [...diagram.document.getElementsByTagNameNS(BPMN, '*')];
    const element = elements.find(node => node.id === id);
    const removed = new Set();
    function markSubtree(root) {
      removed.add(root);
      for (const node of root.getElementsByTagNameNS(BPMN, '*')) removed.add(node);
    }
    markSubtree(element);
    if (shape.kind === 'dataObjectReference') {
      const objectId = element.getAttribute('dataObjectRef');
      const underlying = elements.find(node => node.localName === 'dataObject' && node.id === objectId);
      const reused = elements.some(node => node !== element && (
        ['dataObjectRef', 'sourceRef', 'targetRef'].some(key => node.getAttribute(key) === objectId) ||
        (['sourceRef', 'targetRef'].includes(node.localName) && node.textContent.trim() === objectId)));
      if (underlying && !reused && !diagram.shapes.has(objectId)) markSubtree(underlying);
    }
    if (Object.hasOwn(choreographyTypes, shape.kind)) {
      const flowIds = new Set([...removed].filter(node => node.localName === 'messageFlowRef')
        .map(node => node.textContent.trim()));
      for (const node of elements) {
        if (node.localName === 'messageFlowRef' && !removed.has(node)) flowIds.delete(node.textContent.trim());
      }
      for (const node of elements) {
        if (node.localName === 'messageFlow' && flowIds.has(node.id)) markSubtree(node);
      }
    }
    if (shape.kind === 'participant') {
      const processId = element.getAttribute('processRef');
      const shared = elements.some(node => node !== element && node.localName === 'participant' &&
        node.getAttribute('processRef') === processId);
      const process = elements.find(node => node.localName === 'process' && node.id === processId);
      if (process && !shared) markSubtree(process);
    }

    const removedIds = new Set();
    const collectIds = () => {
      for (const node of removed) if (node.id) removedIds.add(node.id);
    };
    collectIds();
    let previousSize;
    do {
      previousSize = removed.size;
      for (const node of elements) {
        if (removed.has(node)) continue;
        const dangling = ['sourceRef', 'targetRef', 'attachedToRef', 'dataObjectRef']
          .some(attribute => removedIds.has(node.getAttribute(attribute)));
        const association = ['dataInputAssociation', 'dataOutputAssociation'].includes(node.localName) &&
          ['sourceRef', 'targetRef'].some(tag => children(node, BPMN, tag)
            .some(ref => removedIds.has(ref.textContent.trim())));
        if (dangling || association) markSubtree(node);
      }
      collectIds();
    } while (removed.size !== previousSize);

    const referenceTags = ['incoming', 'outgoing', 'flowNodeRef', 'participantRef', 'messageFlowRef', 'dataInputRefs', 'dataOutputRefs',
      'optionalInputRefs', 'whileExecutingInputRefs', 'optionalOutputRefs', 'whileExecutingOutputRefs'];
    for (const node of elements) {
      if (removed.has(node) || (referenceTags.includes(node.localName) &&
          removedIds.has(node.textContent.trim()))) {
        node.remove();
      } else if (removedIds.has(node.getAttribute('default'))) {
        node.removeAttribute('default');
      }
    }
    const removedShapeIds = new Set(children(diagram.plane, DIAGRAM, 'BPMNShape')
      .filter(item => removedIds.has(item.getAttribute('bpmnElement'))).map(item => item.id));
    for (const tag of ['BPMNShape', 'BPMNEdge']) {
      for (const item of children(diagram.plane, DIAGRAM, tag)) {
        if (removedIds.has(item.getAttribute('bpmnElement')) ||
            removedShapeIds.has(item.getAttribute('choreographyActivityShape'))) item.remove();
      }
    }
    return shape.name || shape.id;
  }

  globalThis.BpmnDiagram = {
    SVG, parseDiagram, isDataObject, isTask, startMove, moveTask, commitMove, diagramBounds, appendPool, laneTargets, poolForShape, appendLane,
    canRename, renameShape, appendNode, createEmptyDiagram, nodeLabelBounds, edgeLabelBounds, moveNodeLabel, moveEdgeLabel, canMoveNode, startNodeMove,
    deleteShape, diagramRoot, nodeOptions, eventTriggers, resizeContainer, flowTypeOptions, changeFlowType,
    appendConnection, appendMessage, movableEdgeSegments, startEdgeSegmentMove, moveEdgeSegment, commitEdgeLayout,
    startEdgeEndpointMove, moveEdgeEndpoint, renameEdgeLabel,
    catalog: { activityTypes, gatewayTypes, eventTypes, choreographyTypes, dataTypes, supportingTypes, connectionTypes, triggerNames },
  };
})();
