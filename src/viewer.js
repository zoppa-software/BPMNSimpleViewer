(() => {
  'use strict';

  const { appendConnection, appendMessage, appendNode, appendLane, appendPool, canMoveNode, canRename, catalog, changeFlowType,
    commitEdgeLayout, commitMove, createEmptyDiagram, deleteShape, diagramBounds, diagramRoot, flowTypeOptions, laneTargets,
    movableEdgeSegments, moveEdgeEndpoint, moveEdgeLabel, moveEdgeSegment, moveNodeLabel, moveTask, nodeOptions, parseDiagram, poolForShape,
    renameEdgeLabel, renameShape, resizeContainer, startEdgeEndpointMove, startEdgeSegmentMove, startNodeMove } = globalThis.BpmnDiagram;
  const { edgeLabelBounds, edgeMessageTransform, renderDiagram, renderFlowIcon, renderLoopIcon } = globalThis.BpmnRender;

  const board = document.getElementById('board');
  const input = document.getElementById('file');
  const filename = document.getElementById('filename');
  const status = document.getElementById('status');
  const addPool = document.getElementById('add-pool');
  const addLane = document.getElementById('add-lane');
  addPool.append(renderFlowIcon('participant'));
  addLane.append(renderFlowIcon('lane'));
  const flowPalette = document.getElementById('flow-palette');
  const flowButtons = new Map();
  const flowTrigger = document.getElementById('flow-trigger');
  const flowTypes = document.getElementById('flow-types');
  const typeField = document.getElementById('flow-types-field');
  const triggerField = document.getElementById('flow-trigger-field');
  const nonInterrupting = document.getElementById('non-interrupting');
  const interruptLabel = document.getElementById('non-interrupting-label');
  const flowLoop = document.getElementById('flow-loop');
  const loopField = document.getElementById('flow-loop-field');
  const loopNames = { '': 'なし', Standard: 'ループ', MultiInstanceSequential: '逐次マルチインスタンス',
    MultiInstanceParallel: '並列マルチインスタンス' };
  const compensation = document.getElementById('flow-compensation');
  const initialKind = new URLSearchParams(location.search).get('diagram') === 'choreography'
    ? 'choreography' : 'collaboration';
  const save = document.getElementById('save');
  const exportSvg = document.getElementById('export');
  const downloadDialog = document.getElementById('download-dialog');
  const downloadName = document.getElementById('download-filename');
  const downloadTitle = document.getElementById('download-title');
  const confirmDownload = document.getElementById('confirm-download');
  const zoomOut = document.getElementById('zoom-out');
  const zoomIn = document.getElementById('zoom-in');
  const zoomFit = document.getElementById('zoom-fit');
  const zoomLevel = document.getElementById('zoom-level');
  const renameDialog = document.getElementById('rename-dialog');
  const nameInput = document.getElementById('shape-name');
  const nameFields = document.getElementById('rename-fields');
  const dialogTitle = document.getElementById('rename-title');
  const confirmDialog = document.getElementById('confirm-flow-dialog');
  let openedFile;
  let diagramName;
  let sourceXml;
  let selectedId;
  const selectedNodeIds = new Set();
  let selectedFlowKind;
  const placementSettings = new Map();
  const flowNames = Object.assign({}, catalog.eventTypes, catalog.activityTypes, catalog.gatewayTypes, catalog.choreographyTypes,
    catalog.dataTypes, catalog.supportingTypes, catalog.connectionTypes);
  const supportedShapeKinds = new Set(['participant', 'lane', 'dataObject',
    ...Object.keys(catalog.eventTypes), ...Object.keys(catalog.activityTypes), ...Object.keys(catalog.gatewayTypes),
    ...Object.keys(catalog.choreographyTypes), ...Object.keys(catalog.dataTypes), ...Object.keys(catalog.supportingTypes)]);
  const paletteGroups = [
    ['イベント', [
      ['開始イベント', ['startEvent']],
      ['中間イベント', ['intermediateThrowEvent', 'intermediateCatchEvent']],
      ['境界イベント', ['boundaryEvent']],
      ['終了イベント', ['endEvent']],
    ]],
    ['アクティビティ', [
      ['タスク', Object.keys(catalog.activityTypes).filter(kind => kind === 'task' || kind.endsWith('Task'))],
      ['サブプロセス', ['subProcess', 'eventSubProcess', 'transaction', 'adHocSubProcess']],
      ['呼び出しアクティビティ', ['callActivity']],
    ]],
    ['ゲートウェイ', [['ゲートウェイ', Object.keys(catalog.gatewayTypes)]]],
    ['データ', [
      ['データオブジェクト', Object.keys(catalog.dataTypes)],
      ['データ入出力', ['dataInput', 'dataOutput']],
      ['データストア', ['dataStoreReference']],
      ['メッセージ', ['message']],
    ]],
    ['会話', [['会話', ['conversation', 'subConversation', 'callConversation']]]],
    ['接続線', [
      ['シーケンスフロー', ['sequenceFlow', 'conditionalFlow', 'defaultFlow']],
      ['メッセージフロー', ['messageFlow']],
      ['関連', ['association', 'directedAssociation', 'bidirectionalAssociation', 'compensationAssociation']],
      ['データ関連', ['dataInputAssociation', 'dataOutputAssociation']],
      ['会話リンク', ['conversationLink']],
    ]],
    ['アーティファクト', [['グループ', ['group']], ['テキスト注釈', ['textAnnotation']]]],
    ['コレオグラフィ', [['コレオグラフィ', Object.keys(catalog.choreographyTypes)]]],
  ];
  let selectedPoolId;
  let renameTarget;
  let downloadRequest;
  let nodeDrag;
  let resizeDrag;
  let edgeDrag;
  let connectionDraft;
  let ignoreDragClick = false;
  let latestRequest = 0;
  let zoom = 1;
  const minimumZoom = 0.25;
  const maximumZoom = 4;
  const zoomStep = 0.25;

  function parseViewerDiagram(xml) {
    return parseDiagram(xml, { allowEmpty: true });
  }

  function drawSelection(svg) {
    for (const item of svg.querySelectorAll('[data-selection-overlay]')) item.remove();
    for (const element of svg.querySelectorAll('[data-selectable][aria-pressed="true"]')) {
      drawSelectionOutline(svg, element);
    }
  }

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
      element.setAttribute('aria-pressed', String(shape.id === selection || selectedNodeIds.has(shape.id)));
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

  function applyZoom() {
    const svg = board.firstElementChild;
    const hasShapes = Boolean(svg?.querySelector('g[data-bpmn-id]'));
    zoomOut.disabled = !hasShapes || zoom <= minimumZoom;
    zoomIn.disabled = !hasShapes || zoom >= maximumZoom;
    zoomFit.disabled = !hasShapes;
    zoomLevel.textContent = `${Math.round(zoom * 100)}%`;
    if (!svg) return;
    const { width, height } = svg.viewBox.baseVal;
    const fit = Math.min(1, (board.offsetWidth - 2) / width, (board.offsetHeight - 2) / height);
    svg.style.width = `${Math.max(1, width * fit * zoom)}px`;
  }

  function showSvg(svg) {
    board.replaceChildren(svg);
    applyZoom();
  }

  function setZoom(next, fit = false) {
    const svg = board.firstElementChild;
    if (!svg || nodeDrag || resizeDrag || edgeDrag) return;
    const box = board.getBoundingClientRect();
    const center = new DOMPoint(box.left + board.clientLeft + board.clientWidth / 2,
      box.top + board.clientTop + board.clientHeight / 2);
    const anchor = center.matrixTransform(svg.getScreenCTM().inverse());
    zoom = Math.min(maximumZoom, Math.max(minimumZoom, next));
    applyZoom();
    if (fit) {
      board.scrollTo(0, 0);
    } else {
      const position = anchor.matrixTransform(svg.getScreenCTM());
      board.scrollBy(position.x - center.x, position.y - center.y);
    }
  }

  zoomOut.addEventListener('click', () => setZoom(zoom - zoomStep));
  zoomIn.addEventListener('click', () => setZoom(zoom + zoomStep));
  zoomFit.addEventListener('click', () => setZoom(1, true));
  new ResizeObserver(applyZoom).observe(board);

  function updateLaneTarget() {
    selectedPoolId = board.querySelector('[data-selectable][aria-pressed="true"]')?.dataset.poolId;
    addLane.disabled = !selectedPoolId;
  }

  function currentDiagram() {
    return sourceXml ? parseViewerDiagram(sourceXml) : createEmptyDiagram(initialKind);
  }

  function updateCatalog() {
    const diagram = currentDiagram();
    const root = diagramRoot(diagram)?.localName;
    addPool.disabled = root === 'choreography';
    for (const { button, types } of flowButtons.values()) {
      const emptyCollaboration = root === 'collaboration' && !diagram.shapes.size;
      button.disabled = !emptyCollaboration && !types.some(kind => nodeOptions(diagram, selectedId, kind));
    }
    if (!selectedFlowKind || flowButtons.get(selectedFlowKind)?.button.disabled) {
      selectedFlowKind = [...flowButtons].find(([, { button }]) => !button.disabled)?.[0];
    }
    updatePaletteSelection();
  }

  function updatePaletteSelection() {
    for (const [kind, { button }] of flowButtons) button.setAttribute('aria-pressed', String(kind === selectedFlowKind));
  }

  function flowTile(kind, caption, trigger, icon) {
    const tile = document.createElement('span');
    tile.className = 'flow-tile';
    const button = document.createElement('button');
    button.className = 'flow-icon';
    button.type = 'button';
    button.setAttribute('aria-label', caption);
    button.setAttribute('aria-pressed', 'false');
    button.append(icon ?? renderFlowIcon(kind, trigger));
    const tooltip = document.createElement('span');
    tooltip.className = 'flow-tooltip';
    tooltip.setAttribute('aria-hidden', 'true');
    tooltip.textContent = caption;
    tile.append(button, tooltip);
    return { tile, button };
  }

  for (const [category, families] of paletteGroups) {
    const section = document.createElement('section');
    section.className = 'flow-category';
    section.style.setProperty('--category-count', families.length);
    const heading = document.createElement('h3');
    heading.textContent = category;
    const grid = document.createElement('div');
    grid.className = 'flow-grid';
    for (const [caption, types] of families) {
      const [id] = types;
      const { tile, button } = flowTile(id, caption);
      button.draggable = true;
      button.addEventListener('dblclick', () => openAddDialog(id));
      button.addEventListener('click', () => {
        selectedFlowKind = id;
        updatePaletteSelection();
        status.textContent = `${caption}を選択しました。ボードへドラッグして追加できます。`;
      });
      button.addEventListener('dragstart', event => {
        selectedFlowKind = id;
        updatePaletteSelection();
        event.dataTransfer.setData('application/x-bpmn-kind', id);
        event.dataTransfer.effectAllowed = 'copy';
      });
      grid.append(tile);
      flowButtons.set(id, { button, types });
    }
    section.append(heading, grid);
    flowPalette.append(section);
  }

  function updateDialogIcons(grid, values, current, describe, choose) {
    const tiles = values.map(value => {
      const { kind, caption, trigger, icon } = describe(value);
      const { tile, button } = flowTile(kind, caption, trigger, icon);
      button.setAttribute('aria-pressed', String(value === current));
      button.addEventListener('click', () => {
        for (const sibling of grid.querySelectorAll('button')) sibling.setAttribute('aria-pressed', String(sibling === button));
        choose(value);
      });
      return tile;
    });
    grid.replaceChildren(...tiles);
  }

  function updateDialogOptions() {
    const target = renameTarget;
    const options = target.adding ? target.addOptions.get(target.kind) : target.options;
    const triggers = options?.triggers ?? [];
    if (!triggers.includes(target.trigger) && target.adding) target.trigger = triggers[0] ?? 'none';
    triggerField.hidden = !triggers.length;
    updateDialogIcons(flowTrigger, triggers, target.trigger,
      trigger => ({ kind: target.kind, caption: catalog.triggerNames[trigger], trigger }),
      trigger => {
        target.trigger = trigger;
        updateInterruptOption(options);
      });
    updateInterruptOption(options);
    loopField.hidden = !(target.adding && options?.loop);
    document.getElementById('compensation-label').hidden = !(target.adding && options?.compensation);
    if (loopField.hidden) target.loop = '';
    updateDialogIcons(flowLoop, loopField.hidden ? [] : Object.keys(loopNames), target.loop,
      loop => ({ caption: loopNames[loop], icon: renderLoopIcon(loop) }), loop => { target.loop = loop; });
    if (document.getElementById('compensation-label').hidden) compensation.checked = false;
  }

  function updateInterruptOption(options) {
    interruptLabel.hidden = !options?.nonInterrupting?.includes(renameTarget.trigger);
    if (interruptLabel.hidden) nonInterrupting.checked = false;
  }

  function showFlowDialog() {
    const target = renameTarget;
    nameFields.hidden = target.adding;
    nameInput.disabled = target.adding;
    nameInput.required = !target.edge;
    dialogTitle.textContent = target.adding ? '追加する要素の設定'
      : target.edge ? '接続線のラベルを変更' : '名前・種類を変更';
    confirmDialog.textContent = target.adding ? '設定を保存' : '変更する';
    typeField.hidden = !target.types?.length;
    updateDialogIcons(flowTypes, target.types ?? [], target.kind, kind => ({ kind, caption: flowNames[kind] }),
      kind => {
        target.kind = kind;
        updateDialogOptions();
      });
    target.loop ??= '';
    compensation.checked = Boolean(target.compensation);
    nonInterrupting.checked = Boolean(target.nonInterrupting ?? target.options?.isNonInterrupting);
    updateDialogOptions();
    renameDialog.showModal();
    if (!target.adding) nameInput.select();
    else (flowTypes.querySelector('[aria-pressed="true"]') ?? confirmDialog).focus();
  }

  function preparePlacement(diagram, id) {
    if (diagramRoot(diagram)?.localName !== 'collaboration' || diagram.shapes.size) return id;
    appendPool(diagram);
    Object.assign(diagram, parseViewerDiagram(new XMLSerializer().serializeToString(diagram.document)));
    return diagram.shapes.keys().next().value;
  }

  function openAddDialog(familyId) {
    if (renameDialog.open) return;
    const diagram = currentDiagram();
    const id = preparePlacement(diagram, selectedId);
    const { button, types } = flowButtons.get(familyId);
    const addOptions = new Map(types.map(kind => [kind, nodeOptions(diagram, id, kind)]));
    const available = types.filter(kind => addOptions.get(kind));
    if (!available.length) return;
    const saved = placementSettings.get(familyId);
    renameTarget = { ...saved, adding: true, familyId, addOptions, types: available,
      kind: available.includes(saved?.kind) ? saved.kind : available[0], opener: button };
    showFlowDialog();
  }

  async function showDiagram(file) {
    const request = ++latestRequest;
    addPool.disabled = true;
    status.textContent = 'BPMN ファイルを読み込んでいます。';
    status.removeAttribute('data-error');

    try {
      const xml = await file.text();
      if (request !== latestRequest) return;

      const diagram = parseViewerDiagram(xml);
      connectionDraft = undefined;
      cancelNodeDrag();
      cancelResizeDrag();
      cancelEdgeDrag();
      zoom = 1;
      selectedNodeIds.clear();
      showSvg(makeSvg(diagram, file.name));
      board.scrollTo(0, 0);
      updateLaneTarget();
      openedFile = file;
      diagramName = file.name;
      sourceXml = xml;
      selectedId = undefined;
      updateCatalog();
      filename.textContent = file.name;
      save.disabled = false;
      exportSvg.disabled = false;
      const unsupported = new Map();
      for (const shape of diagram.shapes.values()) {
        if (!supportedShapeKinds.has(shape.kind)) {
          unsupported.set(shape.kind, (unsupported.get(shape.kind) ?? 0) + 1);
        }
      }
      for (const edge of diagram.edges) {
        if (!Object.hasOwn(catalog.connectionTypes, edge.kind)) {
          unsupported.set(edge.kind, (unsupported.get(edge.kind) ?? 0) + 1);
        }
      }
      if (unsupported.size) {
        const details = [...unsupported].map(([kind, count]) => `${kind}（${count}件）`).join('、');
        status.textContent = `「${file.name}」を読み込みました。未対応の図要素があります。 ${details}`;
      } else {
        status.textContent = 'BPMN 図を表示しました。';
      }
    } catch (error) {
      if (request !== latestRequest) return;
      status.setAttribute('data-error', '');
      status.textContent = error instanceof Error ? error.message : 'BPMN ファイルを読み込めませんでした。';
    } finally {
      if (request === latestRequest) updateCatalog();
    }
  }

  function withExtension(name, extension) {
    const suffix = `.${extension}`;
    return name.toLowerCase().endsWith(suffix) ? name : name + suffix;
  }

  function download(data, name) {
    const url = URL.createObjectURL(data);
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  document.getElementById('open').addEventListener('click', () => input.click());
  input.addEventListener('change', () => {
    const file = input.files[0];
    if (file) showDiagram(file);
    input.value = '';
  });
  function selectShape(element, toggle = false) {
    const id = element?.dataset.bpmnId;
    if (!toggle) selectedNodeIds.clear();
    if (toggle && selectedNodeIds.has(id)) selectedNodeIds.delete(id);
    else if (element?.hasAttribute('data-movable-node')) selectedNodeIds.add(id);
    selectedId = toggle && !selectedNodeIds.has(id) ? [...selectedNodeIds].at(-1) : id;
    for (const shape of board.querySelectorAll('[data-selectable]')) {
      const shapeId = shape.dataset.bpmnId;
      shape.setAttribute('aria-pressed', String(shapeId === selectedId || selectedNodeIds.has(shapeId)));
    }
    if (board.firstElementChild) drawSelection(board.firstElementChild);
    updateLaneTarget();
    updateCatalog();
    status.removeAttribute('data-error');
    status.textContent = selectedNodeIds.size > 1 ? `${selectedNodeIds.size}個の要素を選択しました。`
      : selectedId && element ? `「${element.getAttribute('aria-label')}」を選択しました。` : '選択を解除しました。';
  }

  function selectableAt(target) {
    const hit = target.closest('[data-flow-label-id], [data-edge-segment]');
    if (hit) {
      const id = hit.dataset.flowLabelId ?? hit.dataset.edgeSegment;
      return [...board.querySelectorAll('polyline[data-selectable]')].find(line => line.dataset.bpmnId === id);
    }
    return target.closest('[data-selectable]');
  }

  board.addEventListener('click', event => {
    if (ignoreDragClick || event.target.closest('[data-resize-axis]')) return;
    const element = selectableAt(event.target);
    if (connectionDraft && element) {
      pickConnectionEnd(element);
      return;
    }
    if ((event.shiftKey || event.ctrlKey || event.metaKey) &&
        element?.hasAttribute('data-movable-node') && currentDiagram().shapes.get(element.dataset.bpmnId)?.kind !== 'boundaryEvent') {
      if (currentDiagram().shapes.get(selectedId)?.kind === 'boundaryEvent') selectedNodeIds.clear();
      selectShape(element, true);
      return;
    }
    if (element || event.target === board || event.target === board.firstElementChild) selectShape(element);
  });

  function startConnection(kind) {
    connectionDraft = { kind };
    status.removeAttribute('data-error');
    status.textContent = kind === 'message' ? 'メッセージフローを選んでください。'
      : `${flowNames[kind]}の始点を選んでください。`;
  }

  function pickConnectionEnd(element) {
    const { kind, sourceId } = connectionDraft;
    const id = element.dataset.bpmnId;
    if (kind === 'message') {
      if (editDiagram(diagram => appendMessage(diagram, id), 'メッセージを追加できませんでした。')) connectionDraft = undefined;
    } else if (element.localName !== 'polyline') {
      if (!sourceId) {
        selectShape(element);
        connectionDraft.sourceId = id;
        status.textContent = `${flowNames[kind]}の終点を選んでください。`;
      } else if (editDiagram(diagram => appendConnection(diagram, sourceId, id, kind), '接続線を追加できませんでした。')) {
        connectionDraft = undefined;
      }
    }
  }

  function pointerPoint(event) {
    const matrix = board.firstElementChild.getScreenCTM();
    return new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
  }

  board.addEventListener('dragover', event => {
    if (event.dataTransfer.types.includes('application/x-bpmn-kind')) {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
    }
  });

  board.addEventListener('drop', event => {
    const familyId = event.dataTransfer.getData('application/x-bpmn-kind');
    if (!flowButtons.has(familyId) || renameDialog.open) return;
    event.preventDefault();
    const dropTarget = selectableAt(event.target);
    const targetId = dropTarget?.dataset.bpmnId ?? selectedId;
    const settings = placementSettings.get(familyId);
    const kind = settings?.kind ?? familyId;
    if (Object.hasOwn(catalog.connectionTypes, kind) || kind === 'message') {
      if (!nodeOptions(currentDiagram(), targetId, kind)) return;
      if (kind !== 'message' && (!dropTarget || dropTarget.localName === 'polyline')) {
        connectionDraft = undefined;
        status.removeAttribute('data-error');
        status.textContent = '接続線のアイコンを始点にしたい図形へドロップしてください。';
        return;
      }
      startConnection(kind);
      if (kind !== 'message') pickConnectionEnd(dropTarget);
      return;
    }
    const point = board.firstElementChild?.getScreenCTM() ? pointerPoint(event)
      : { x: event.clientX - board.getBoundingClientRect().left, y: event.clientY - board.getBoundingClientRect().top };
    if (editDiagram(diagram => {
      const id = preparePlacement(diagram, targetId);
      const options = nodeOptions(diagram, id, kind);
      return appendNode(diagram, id, kind, {
        ...settings, point, trigger: settings?.trigger ?? options?.triggers[0] ?? 'none',
      });
    }, '要素を配置できませんでした。')) connectionDraft = undefined;
  });

  function cancelResizeDrag() {
    if (!resizeDrag) return;
    const drag = resizeDrag;
    resizeDrag = undefined;
    if (board.firstElementChild !== drag.svg) showSvg(drag.svg);
    if (board.hasPointerCapture(drag.pointerId)) board.releasePointerCapture(drag.pointerId);
  }

  function resizeOffset(event, drag) {
    const point = pointerPoint(event);
    return {
      dx: drag.axis.includes('x') ? point.x - drag.origin.x : 0,
      dy: drag.axis.includes('y') ? point.y - drag.origin.y : 0,
    };
  }

  function setLabelOffset(drag, dx, dy) {
    drag.part.setAttribute('x', drag.x + dx);
    drag.part.setAttribute('y', drag.y + dy);
  }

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

  function paintEdge(edge, line, text, message) {
    if (!line) return;
    const points = edge.points.map(point => `${point.x},${point.y}`).join(' ');
    line.setAttribute('points', points);
    updateSegmentHandles(line, edge);
    if (line.dataset.bpmnId === selectedId) {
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

  function cancelEdgeDrag() {
    if (!edgeDrag) return;
    const drag = edgeDrag;
    edgeDrag = undefined;
    if (drag.end) moveEdgeEndpoint(drag.move, null);
    else moveEdgeSegment(drag.move, 0);
    paintEdge(drag.move.edge, drag.line, drag.label, drag.message);
    if (drag.handle.hasPointerCapture(drag.pointerId)) drag.handle.releasePointerCapture(drag.pointerId);
  }

  function edgeDragPosition(drag, event) {
    const point = pointerPoint(event);
    if (!drag.end) return point[drag.move.axis] - drag.origin[drag.move.axis];
    if (Math.hypot(event.clientX - drag.clientX, event.clientY - drag.clientY) < 3) return null;
    const anchor = drag.move.ordered[0];
    return { x: anchor.x + point.x - drag.origin.x, y: anchor.y + point.y - drag.origin.y };
  }

  function previewNodeMove(drag, dx, dy) {
    moveTask(drag.diagram, drag.move, dx, dy);
    dx = drag.move.shape.box.x - drag.move.box.x;
    dy = drag.move.shape.box.y - drag.move.box.y;
    const outlines = board.querySelectorAll('[data-selection-overlay]');
    for (const element of [...drag.groups, ...outlines]) {
      if (!element) continue;
      if (dx || dy) element.setAttribute('transform', `translate(${dx} ${dy})`);
      else element.removeAttribute('transform');
    }
    for (const { edge } of drag.move.edges) {
      paintEdge(edge, drag.lines.get(edge.id), drag.edgeLabels.get(edge.id), drag.messages.get(edge.id));
    }
    return [dx, dy];
  }

  function cancelNodeDrag() {
    if (!nodeDrag) return;
    const drag = nodeDrag;
    nodeDrag = undefined;
    if (drag.move) previewNodeMove(drag, 0, 0);
    if (drag.labelOnly) setLabelOffset(drag, 0, 0);
    if (drag.part.hasPointerCapture(drag.pointerId)) drag.part.releasePointerCapture(drag.pointerId);
  }

  board.addEventListener('pointerdown', event => {
    if (nodeDrag || resizeDrag || edgeDrag || connectionDraft || event.shiftKey || event.ctrlKey || event.metaKey || event.button !== 0) return;
    const edgeHandle = event.target.closest('[data-edge-segment], [data-endpoint-handle]');
    if (edgeHandle) {
      const end = edgeHandle.dataset.endpointHandle;
      const id = end ? selectedId : edgeHandle.dataset.edgeSegment;
      const diagram = currentDiagram();
      const edge = diagram.edges.find(item => item.id === id);
      const line = end ? board.querySelector('polyline[data-selectable][aria-pressed="true"]') : selectableAt(edgeHandle);
      if (!edge || !line) return;
      event.preventDefault();
      const move = end ? startEdgeEndpointMove(diagram, edge, end) : startEdgeSegmentMove(edge, Number(edgeHandle.dataset.segmentIndex));
      edgeDrag = {
        id, end, move, line, handle: edgeHandle, pointerId: event.pointerId, origin: pointerPoint(event),
        clientX: event.clientX, clientY: event.clientY,
        label: [...board.querySelectorAll('[data-flow-label-id]')].find(text => text.dataset.flowLabelId === id),
        message: [...board.querySelectorAll('[data-edge-message-id]')].find(icon => icon.dataset.edgeMessageId === id),
      };
      edgeHandle.setPointerCapture(event.pointerId);
      if (!end) selectShape(line);
      line.focus({ preventScroll: true });
      return;
    }
    const handle = event.target.closest('[data-resize-axis]');
    if (handle && selectedId) {
      event.preventDefault();
      const svg = board.firstElementChild;
      resizeDrag = {
        axis: handle.dataset.resizeAxis, pointerId: event.pointerId, id: selectedId,
        origin: pointerPoint(event), svg, view: svg.getAttribute('viewBox').split(/\s+/).map(Number),
      };
      board.setPointerCapture(event.pointerId);
      board.focus({ preventScroll: true });
      return;
    }
    const part = event.target.closest('[data-flow-label-id], [data-node-label], [data-movable-node]');
    if (!part) return;
    const group = selectableAt(part);
    if (!group) return;
    const edgeLabel = part.hasAttribute('data-flow-label-id');
    nodeDrag = {
      part, group, edgeLabel, labelOnly: edgeLabel || part.hasAttribute('data-node-label'),
      pointerId: event.pointerId, origin: pointerPoint(event),
      clientX: event.clientX, clientY: event.clientY,
      x: Number(part.getAttribute('x')), y: Number(part.getAttribute('y')),
      moved: false,
    };
    part.setPointerCapture(event.pointerId);
  });

  board.addEventListener('pointermove', event => {
    if (edgeDrag?.pointerId === event.pointerId) {
      const drag = edgeDrag;
      const position = edgeDragPosition(drag, event);
      if (drag.end) moveEdgeEndpoint(drag.move, position);
      else moveEdgeSegment(drag.move, position);
      paintEdge(drag.move.edge, drag.line, drag.label, drag.message);
      return;
    }
    if (resizeDrag?.pointerId === event.pointerId) {
      const drag = resizeDrag;
      const { dx, dy } = resizeOffset(event, drag);
      const diagram = currentDiagram();
      if (resizeContainer(diagram, drag.id, dx, dy)) {
        const preview = makeSvg(parseViewerDiagram(new XMLSerializer().serializeToString(diagram.document)),
          diagramName, drag.id, drag.view);
        preview.style.overflow = 'visible';
        showSvg(preview);
      } else if (board.firstElementChild !== drag.svg) showSvg(drag.svg);
      return;
    }
    const drag = nodeDrag;
    if (drag?.pointerId !== event.pointerId) return;
    if (!drag.moved) {
      if (Math.hypot(event.clientX - drag.clientX, event.clientY - drag.clientY) < 4) return;
      drag.moved = true;
      const id = drag.group.dataset.bpmnId;
      if (drag.labelOnly || !selectedNodeIds.has(id)) selectShape(drag.group);
      drag.selectedIds = [...selectedNodeIds];
      drag.group.focus({ preventScroll: true });
      if (!drag.labelOnly) {
        drag.diagram = parseDiagram(sourceXml);
        drag.move = startNodeMove(drag.diagram, id, drag.selectedIds);
        drag.groups = [...board.querySelectorAll('g[data-bpmn-id]')]
          .filter(element => drag.move.ids.has(element.dataset.bpmnId));
        drag.lines = new Map([...board.querySelectorAll('polyline[data-bpmn-id]')]
          .map(line => [line.dataset.bpmnId, line]));
        drag.edgeLabels = new Map([...board.querySelectorAll('[data-flow-label-id]')]
          .map(text => [text.dataset.flowLabelId, text]));
        drag.messages = new Map([...board.querySelectorAll('[data-edge-message-id]')]
          .map(icon => [icon.dataset.edgeMessageId, icon]));
      }
    }
    const point = pointerPoint(event);
    const dx = point.x - drag.origin.x, dy = point.y - drag.origin.y;
    if (drag.labelOnly) setLabelOffset(drag, dx, dy);
    else previewNodeMove(drag, dx, dy);
  });

  board.addEventListener('pointerup', event => {
    if (edgeDrag?.pointerId === event.pointerId) {
      const drag = edgeDrag;
      const position = edgeDragPosition(drag, event);
      const changed = drag.end ? moveEdgeEndpoint(drag.move, position) : moveEdgeSegment(drag.move, position);
      cancelEdgeDrag();
      if (changed) {
        ignoreDragClick = true;
        setTimeout(() => { ignoreDragClick = false; }, 0);
        editDiagram(diagram => {
          const edge = diagram.edges.find(item => item.id === drag.id);
          if (drag.end) moveEdgeEndpoint(startEdgeEndpointMove(diagram, edge, drag.end), position);
          else moveEdgeSegment(startEdgeSegmentMove(edge, drag.move.index), position);
          commitEdgeLayout(diagram, edge);
          return edge.name || '接続線';
        }, '接続線を移動できませんでした。', name => `「${name}」の${drag.end ? '接続位置' : '線分'}を移動しました。`);
      }
      return;
    }
    if (resizeDrag?.pointerId === event.pointerId) {
      const drag = resizeDrag;
      const { dx, dy } = resizeOffset(event, drag);
      cancelResizeDrag();
      ignoreDragClick = true;
      setTimeout(() => { ignoreDragClick = false; }, 0);
      if (resizeContainer(currentDiagram(), drag.id, dx, dy)) {
        editDiagram(diagram => {
          resizeContainer(diagram, drag.id, dx, dy);
          const shape = diagram.shapes.get(drag.id);
          return shape.name || shape.id;
        }, 'サイズを変更できませんでした。', name => `「${name}」のサイズを変更しました。`);
      }
      return;
    }
    const drag = nodeDrag;
    if (drag?.pointerId !== event.pointerId) return;
    const point = pointerPoint(event);
    let dx = point.x - drag.origin.x, dy = point.y - drag.origin.y;
    if (drag.move) [dx, dy] = previewNodeMove(drag, dx, dy);
    const id = drag.group.dataset.bpmnId;
    cancelNodeDrag();
    if (!drag.moved) return;
    ignoreDragClick = true;
    setTimeout(() => { ignoreDragClick = false; }, 0);
    if (Math.hypot(dx, dy) < 0.001) return;
    if (drag.labelOnly) {
      const moveLabel = drag.edgeLabel ? moveEdgeLabel : moveNodeLabel;
      editDiagram(diagram => moveLabel(diagram, id, dx, dy),
        'ラベルを移動できませんでした。', name => `「${name}」のラベルを移動しました。`);
    } else {
      editDiagram(diagram => {
        const move = startNodeMove(diagram, id, drag.selectedIds);
        moveTask(diagram, move, dx, dy);
        commitMove(diagram, move);
        return move.shape.name || move.shape.id;
      }, '要素を移動できませんでした。', name => drag.selectedIds.length > 1
        ? `${drag.selectedIds.length}個の要素を移動しました。` : `「${name}」を移動しました。`);
    }
  });

  for (const type of ['pointercancel', 'lostpointercapture']) {
    board.addEventListener(type, event => {
      if (nodeDrag?.pointerId === event.pointerId) cancelNodeDrag();
      if (resizeDrag?.pointerId === event.pointerId) cancelResizeDrag();
      if (edgeDrag?.pointerId === event.pointerId) cancelEdgeDrag();
    });
  }

  function openRename(element) {
    selectShape(element);
    const id = element.dataset.bpmnId;
    const edge = element.localName === 'polyline';
    const options = edge ? null : flowTypeOptions(currentDiagram(), id);
    renameTarget = {
      id, edge, kind: options?.kind ?? element.dataset.renameable, types: options?.types,
      options, trigger: options?.trigger,
    };
    nameInput.setCustomValidity('');
    nameInput.value = element.dataset.shapeName;
    showFlowDialog();
  }

  function measureName(name) {
    const svg = board.firstElementChild;
    const text = document.createElementNS(svg.namespaceURI, 'text');
    text.setAttribute('visibility', 'hidden');
    text.textContent = name;
    svg.append(text);
    try {
      return text.getComputedTextLength() + 24;
    } finally {
      text.remove();
    }
  }

  board.addEventListener('dblclick', event => {
    if (ignoreDragClick || connectionDraft || event.target.closest('[data-endpoint-handle], [data-resize-axis]')) return;
    const element = selectableAt(event.target);
    if (element) openRename(element);
  });
  board.addEventListener('keydown', event => {
    if (event.key === 'Escape' && edgeDrag) {
      cancelEdgeDrag();
      return;
    }
    if (event.key === 'Escape' && connectionDraft) {
      connectionDraft = undefined;
      status.removeAttribute('data-error');
      status.textContent = '接続を取り消しました。';
      return;
    }
    if (event.key === 'Escape' && resizeDrag) {
      cancelResizeDrag();
      return;
    }
    if (event.key === 'Escape' && nodeDrag) {
      cancelNodeDrag();
      return;
    }
    if (event.key === 'Escape' && selectedId) {
      selectShape();
      return;
    }
    const element = event.target.closest('[data-selectable]');
    if (!element) return;
    const activate = ['Enter', ' '].includes(event.key);
    if (event.key === 'F2' && !connectionDraft) {
      event.preventDefault();
      openRename(element);
      return;
    }
    if (activate) {
      event.preventDefault();
      if (connectionDraft) pickConnectionEnd(element);
      else selectShape(element);
    }
  });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Delete' || event.defaultPrevented || !selectedId || renameDialog.open ||
        event.target.isContentEditable || event.target.closest?.('input, textarea, select')) return;
    event.preventDefault();
    const id = selectedId;
    if (editDiagram(diagram => deleteShape(diagram, id), '要素を削除できませんでした。',
      name => `「${name}」を削除しました。`)) {
      selectedNodeIds.delete(id);
      selectedId = undefined;
      updateCatalog();
      board.focus({ preventScroll: true });
    }
  });

  function editDiagram(change, failureMessage, describe = name => `「${name}」を追加しました。`) {
    try {
      cancelNodeDrag();
      cancelResizeDrag();
      cancelEdgeDrag();
      const diagram = currentDiagram();
      const title = diagramName ?? (initialKind === 'choreography' ? 'choreography.bpmn' : 'diagram.bpmn');
      const name = change(diagram);
      const xml = new XMLSerializer().serializeToString(diagram.document);
      const next = parseViewerDiagram(xml);
      showSvg(makeSvg(next, title, selectedId));
      updateLaneTarget();
      sourceXml = xml;
      updateCatalog();
      diagramName = title;
      openedFile = undefined;
      filename.textContent = title;
      save.disabled = false;
      exportSvg.disabled = false;
      status.removeAttribute('data-error');
      status.textContent = describe(name);
      return true;
    } catch (error) {
      status.setAttribute('data-error', '');
      status.textContent = error instanceof Error ? error.message : failureMessage;
      return false;
    }
  }
  addPool.addEventListener('click', () => {
    editDiagram(diagram => appendPool(diagram, selectedId), 'プールを追加できませんでした。');
  });
  addLane.addEventListener('click', () => {
    if (selectedPoolId) {
      editDiagram(diagram => appendLane(diagram, selectedId), 'レーンを追加できませんでした。');
    }
  });
  nameInput.addEventListener('input', () => nameInput.setCustomValidity(''));
  document.getElementById('cancel-rename').addEventListener('click', () => renameDialog.close());
  document.getElementById('rename-form').addEventListener('submit', event => {
    event.preventDefault();
    const target = renameTarget;
    if (!target) return;
    if (target.adding) {
      const { familyId, kind, trigger, loop } = target;
      placementSettings.set(familyId, { kind, trigger, loop,
        nonInterrupting: nonInterrupting.checked, compensation: compensation.checked });
      const { button } = flowButtons.get(familyId);
      button.replaceChildren(renderFlowIcon(kind, trigger));
      button.setAttribute('aria-label', flowNames[kind]);
      button.nextElementSibling.textContent = flowNames[kind];
      renameDialog.close();
      status.removeAttribute('data-error');
      status.textContent = '設定を保存しました。アイコンをボードへドラッグしてください。';
      return;
    }
    const name = nameInput.value.trim();
    if (!name && !target.edge) {
      nameInput.setCustomValidity('名前を入力してください。');
      nameInput.reportValidity();
      return;
    }
    if (target.edge) {
      if (editDiagram(diagram => renameEdgeLabel(diagram, target.id, name), 'ラベルを変更できませんでした。',
        () => '接続線のラベルを更新しました。')) renameDialog.close();
      return;
    }
    const minimumExtent = target.kind === 'lane' ? measureName(name) : 0;
    if (editDiagram(diagram => {
      renameShape(diagram, target.id, name, minimumExtent);
      changeFlowType(diagram, target.id, target.kind, target.trigger, nonInterrupting.checked);
      return name;
    }, '名前や種類を変更できませんでした。', value => `「${value}」を更新しました。`)) {
      renameDialog.close();
    }
  });
  renameDialog.addEventListener('close', () => {
    if (renameTarget?.adding && connectionDraft) board.focus({ preventScroll: true });
    else if (renameTarget?.adding) renameTarget.opener?.focus();
    else [...board.querySelectorAll('[data-selectable]')]
      .find(element => element.dataset.bpmnId === renameTarget?.id)?.focus();
    renameTarget = undefined;
  });
  function createSvgDownload() {
    const svg = board.firstElementChild;
    if (!svg) return;
    const copy = svg.cloneNode(true);
    copy.style.removeProperty('width');
    copy.style.removeProperty('overflow');
    if (!copy.style.length) copy.removeAttribute('style');
    for (const item of copy.querySelectorAll('[data-selection-overlay]')) item.remove();
    for (const handle of copy.querySelectorAll('[data-edge-segment]')) handle.remove();
    for (const hit of copy.querySelectorAll('[data-group-hit]')) hit.remove();
    for (const label of copy.querySelectorAll('[data-flow-label-id]')) {
      label.removeAttribute('paint-order');
      label.removeAttribute('stroke-width');
      label.setAttribute('stroke', 'none');
    }
    copy.setAttribute('role', 'img');
    for (const element of copy.querySelectorAll('[data-renameable]')) {
      for (const attribute of ['data-renameable', 'data-selectable', 'data-movable-node', 'data-shape-name', 'data-pool-id', 'role',
        'tabindex', 'aria-label', 'aria-pressed']) {
        element.removeAttribute(attribute);
      }
    }
    for (const line of copy.querySelectorAll('polyline[data-selectable]')) {
      for (const attribute of ['data-selectable', 'data-shape-name', 'data-endpoint-source', 'data-endpoint-target', 'role',
        'tabindex', 'aria-label', 'aria-pressed']) line.removeAttribute(attribute);
    }
    const xml = new XMLSerializer().serializeToString(copy);
    return new Blob([xml], { type: 'image/svg+xml;charset=utf-8' });
  }

  function openDownloadDialog(extension, opener) {
    if (!sourceXml || downloadDialog.open) return;
    cancelNodeDrag();
    cancelResizeDrag();
    cancelEdgeDrag();
    const bpmn = extension === 'bpmn';
    const stem = diagramName.replace(/\.(bpmn|xml)$/i, '') || 'diagram';
    downloadRequest = { extension, opener };
    downloadName.setCustomValidity('');
    downloadName.value = withExtension(stem, extension);
    downloadTitle.textContent = bpmn ? 'BPMNファイルを保存' : 'SVGファイルをエクスポート';
    confirmDownload.textContent = bpmn ? '保存する' : 'エクスポートする';
    downloadDialog.showModal();
    downloadName.setSelectionRange(0, downloadName.value.length - extension.length - 1);
  }

  save.addEventListener('click', () => openDownloadDialog('bpmn', save));
  exportSvg.addEventListener('click', () => openDownloadDialog('svg', exportSvg));
  downloadName.addEventListener('input', () => downloadName.setCustomValidity(''));
  document.getElementById('cancel-download').addEventListener('click', () => downloadDialog.close());
  downloadDialog.addEventListener('close', () => {
    downloadRequest?.opener.focus();
    downloadRequest = undefined;
  });
  document.getElementById('download-form').addEventListener('submit', event => {
    event.preventDefault();
    if (!downloadRequest) return;
    const name = downloadName.value.trim();
    if (!name || name === '.' || name === '..' || /[<>:"/\\|?*]/.test(name)) {
      downloadName.setCustomValidity('ファイル名を入力してください。記号 < > : " / \\ | ? * は使えません。');
      downloadName.reportValidity();
      return;
    }
    const { extension } = downloadRequest;
    const data = extension === 'bpmn'
      ? openedFile ?? new Blob([sourceXml], { type: 'application/xml;charset=utf-8' })
      : createSvgDownload();
    if (!data) return;
    download(data, withExtension(name, extension));
    downloadDialog.close();
  });
  updateCatalog();
  if (initialKind === 'choreography') status.textContent = 'フローオブジェクトを選んでコレオグラフィ図を作成してください。';
})();
