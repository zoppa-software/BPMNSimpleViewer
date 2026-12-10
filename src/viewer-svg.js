// 編集用 SVG の選択枠、操作ハンドル、接続線のプレビューを管理する。
(() => {
  'use strict';

  const { canMoveNode, canRename, diagramBounds, laneTargets, movableEdgeSegments, poolForShape } = globalThis.BpmnDiagram;
  const { edgeLabelBounds, edgeMessageTransform, renderDiagram } = globalThis.BpmnRender;

  /**
   * エディターの状態に応じて図と操作用の装飾を描画する関数を返す。
   * @public 公開（viewer.js から利用）
   */
  function createEditorSvg({ board, viewModel, flowNames }) {
    /**
     * 現在選ばれている要素に合わせて選択枠を描き直す。
     * @public 公開（createEditorSvg の戻り値から利用）
     */
    function drawSelection(svg) {
      for (const item of svg.querySelectorAll('[data-selection-overlay]')) item.remove();
      for (const element of svg.querySelectorAll('[data-selectable][aria-pressed="true"]')) {
        drawSelectionOutline(svg, element);
      }
    }

    /**
     * 要素の輪郭に沿った選択枠を描画する。
     * @private 非公開（内部処理専用）
     */
    function drawSelectionOutline(svg, selected) {
      const bounds = selected?.localName === 'polyline' ? selected : selected?.querySelector('rect, ellipse, polygon, path');
      if (!bounds) return;

      const outline = document.createElementNS(svg.namespaceURI, bounds.localName);
      const geometry = bounds.localName === 'path' ? ['d']
        : ['polygon', 'polyline'].includes(bounds.localName) ? ['points']
        : bounds.localName === 'ellipse' ? ['cx', 'cy', 'rx', 'ry'] : ['x', 'y', 'width', 'height'];
      for (const attribute of geometry) {
        outline.setAttribute(attribute, bounds.getAttribute(attribute));
      }
      outline.setAttribute('data-selection-overlay', '');
      outline.setAttribute('fill', 'none');
      outline.setAttribute('stroke', '#087b78');
      outline.setAttribute('stroke-width', '3');
      outline.setAttribute('vector-effect', 'non-scaling-stroke');
      outline.setAttribute('pointer-events', 'none');
      outline.setAttribute('aria-hidden', 'true');
      svg.append(outline);
      if (selected.localName === 'polyline') {
        for (const end of ['source', 'target']) {
          if (!selected.hasAttribute(`data-endpoint-${end}`)) continue;
          const { points } = selected;
          const point = points.getItem(end === 'source' ? 0 : points.numberOfItems - 1);
          const handle = document.createElementNS(svg.namespaceURI, 'circle');
          for (const [key, value] of Object.entries({
            cx: point.x, cy: point.y, r: 6, 'data-selection-overlay': '', 'data-endpoint-handle': end,
            'vector-effect': 'non-scaling-stroke', 'aria-hidden': 'true',
          })) handle.setAttribute(key, value);
          svg.append(handle);
        }
        return;
      }
      if (!['participant', 'lane', 'group'].includes(selected.dataset.renameable)) return;
      const x = Number(bounds.getAttribute('x')), y = Number(bounds.getAttribute('y'));
      const right = x + Number(bounds.getAttribute('width')), bottom = y + Number(bounds.getAttribute('height'));
      for (const [axis, cx, cy] of [['x', right, (y + bottom) / 2], ['y', (x + right) / 2, bottom], ['xy', right, bottom]]) {
        const handle = document.createElementNS(svg.namespaceURI, 'rect');
        for (const [attribute, value] of Object.entries({
          x: cx - 6, y: cy - 6, width: 12, height: 12, rx: 2, fill: '#fff', stroke: '#087b78',
          'data-selection-overlay': '', 'data-resize-axis': axis, 'vector-effect': 'non-scaling-stroke', 'aria-hidden': 'true',
        })) handle.setAttribute(attribute, value);
        svg.append(handle);
      }
    }

    /**
     * BPMN 図を描画し、選択やドラッグに必要な属性を付ける。
     * @public 公開（createEditorSvg の戻り値から利用）
     */
    function makeSvg(diagram, name, selection, view = diagram.shapes.size || diagram.edges.length
      ? diagramBounds(diagram) : [0, 0, 640, 120]) {
      const svg = renderDiagram(diagram, view);
      svg.setAttribute('role', 'group');
      svg.setAttribute('aria-label', name);
      svg.querySelector('title').textContent = name;
      const lanePoolIds = new Set(laneTargets(diagram).map(({ pool }) => pool.id));
      for (const element of svg.querySelectorAll('g[data-bpmn-id]')) {
        const shape = diagram.shapes.get(element.dataset.bpmnId);
        if (!canRename(shape)) continue;
        element.setAttribute('data-selectable', '');
        element.dataset.renameable = shape.kind;
        element.dataset.shapeName = shape.name;
        if (canMoveNode(shape)) element.setAttribute('data-movable-node', '');
        element.setAttribute('role', 'button');
        element.setAttribute('tabindex', '0');
        element.setAttribute('aria-label', shape.name || shape.id);
        element.setAttribute('aria-pressed', String(shape.id === selection || viewModel.selectedNodeIds.has(shape.id)));
        if (shape.kind === 'group') {
          const border = element.querySelector('rect');
          const hit = border.cloneNode(false);
          hit.removeAttribute('stroke-dasharray');
          hit.setAttribute('data-group-hit', '');
          hit.setAttribute('aria-hidden', 'true');
          hit.setAttribute('vector-effect', 'non-scaling-stroke');
          border.after(hit);
        }
        if (!['participant', 'lane'].includes(shape.kind)) continue;
        const pool = poolForShape(diagram, shape);
        if (pool && lanePoolIds.has(pool.id)) element.dataset.poolId = pool.id;
      }
      for (const line of svg.querySelectorAll('polyline[data-bpmn-id]')) {
        const edge = diagram.edges.find(item => item.id === line.dataset.bpmnId);
        line.setAttribute('data-selectable', '');
        line.setAttribute('role', 'button');
        line.setAttribute('tabindex', '0');
        line.setAttribute('aria-label', edge.name || flowNames[edge.kind] || '接続線');
        line.setAttribute('aria-pressed', String(edge.id === selection));
        line.dataset.shapeName = edge.name;
        for (const end of ['source', 'target']) {
          if (diagram.shapes.has(edge[end])) line.setAttribute(`data-endpoint-${end}`, '');
        }
        updateSegmentHandles(line, edge);
      }
      drawSelection(svg);
      return svg;
    }

    /**
     * 移動可能な中間線分の操作ハンドルを更新する。
     * @private 非公開（内部処理専用）
     */
    function updateSegmentHandles(line, edge) {
      const existing = new Map();
      for (let handle = line.nextElementSibling; handle?.dataset.edgeSegment === edge.id; handle = handle.nextElementSibling) {
        existing.set(Number(handle.dataset.segmentIndex), handle);
      }
      let previous = line;
      for (const { points, index, axis } of movableEdgeSegments(edge.points)) {
        let handle = existing.get(index);
        if (handle) {
          existing.delete(index);
        } else {
          handle = document.createElementNS(line.namespaceURI, 'line');
          handle.dataset.edgeSegment = edge.id;
          handle.dataset.segmentIndex = index;
          handle.setAttribute('aria-hidden', 'true');
          handle.setAttribute('vector-effect', 'non-scaling-stroke');
        }
        if (previous.nextElementSibling !== handle) previous.after(handle);
        const first = points[index], second = points[index + 1];
        handle.dataset.segmentAxis = axis;
        for (const [key, value] of Object.entries({ x1: first.x, y1: first.y, x2: second.x, y2: second.y })) {
          handle.setAttribute(key, value);
        }
        previous = handle;
      }
      for (const handle of existing.values()) handle.remove();
    }

    /**
     * 経路、ラベル、メッセージ記号を現在の座標で描き直す。
     * @public 公開（createEditorSvg の戻り値から利用）
     */
    function paintEdge(edge, line, text, message) {
      if (!line) return;
      const points = edge.points.map(point => `${point.x},${point.y}`).join(' ');
      line.setAttribute('points', points);
      updateSegmentHandles(line, edge);
      if (line.dataset.bpmnId === viewModel.selectedId) {
        board.querySelector('polyline[data-selection-overlay]')?.setAttribute('points', points);
        for (const handle of board.querySelectorAll('[data-endpoint-handle]')) {
          const point = handle.dataset.endpointHandle === 'source' ? edge.points[0] : edge.points.at(-1);
          handle.setAttribute('cx', point.x);
          handle.setAttribute('cy', point.y);
        }
      }
      if (text) {
        const box = edgeLabelBounds(edge);
        text.setAttribute('x', box.x + box.width / 2);
        text.setAttribute('y', box.y + box.height / 2);
      }
      message?.setAttribute('transform', edgeMessageTransform(edge));
    }

    return { drawSelection, makeSvg, paintEdge };
  }

  globalThis.createBpmnEditorSvg = createEditorSvg;
})();
