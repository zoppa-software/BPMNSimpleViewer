(() => {
  'use strict';

  const { createEmptyDiagram, parseDiagram } = globalThis.BpmnDiagram;

  class ViewerViewModel {
    constructor(initialKind) {
      this.initialKind = initialKind;
      this.selectedNodeIds = new Set();
      this.placementSettings = new Map();
    }

    currentDiagram() {
      return this.sourceXml ? parseDiagram(this.sourceXml, { allowEmpty: true }) : createEmptyDiagram(this.initialKind);
    }

    load(file, xml) {
      this.sourceXml = xml;
      this.diagramName = file.name;
      this.openedFile = file;
      this.select();
    }

    prepareEdit(change) {
      const diagram = this.currentDiagram();
      const name = change(diagram);
      const xml = new XMLSerializer().serializeToString(diagram.document);
      const title = this.diagramName ?? (this.initialKind === 'choreography' ? 'choreography.bpmn' : 'diagram.bpmn');
      return { name, xml, title, diagram: parseDiagram(xml, { allowEmpty: true }) };
    }

    commitEdit({ xml, title }) {
      this.sourceXml = xml;
      this.diagramName = title;
      this.openedFile = undefined;
    }

    select(id, { movable = false, toggle = false } = {}) {
      if (!toggle) this.selectedNodeIds.clear();
      if (toggle && this.selectedNodeIds.has(id)) this.selectedNodeIds.delete(id);
      else if (movable) this.selectedNodeIds.add(id);
      this.selectedId = toggle && !this.selectedNodeIds.has(id) ? [...this.selectedNodeIds].at(-1) : id;
    }

    isSelected(id) {
      return id === this.selectedId || this.selectedNodeIds.has(id);
    }

    forgetSelection(id) {
      this.selectedNodeIds.delete(id);
      if (this.selectedId === id) this.selectedId = undefined;
    }
  }

  globalThis.BpmnViewerViewModel = ViewerViewModel;
})();
