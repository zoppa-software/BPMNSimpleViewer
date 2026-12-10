// 編集中の BPMN、図形の選択、パレットの配置設定を管理する。
(() => {
  'use strict';

  const { createEmptyDiagram, parseDiagram } = globalThis.BpmnDiagram;

  class ViewerViewModel {
    /**
     * 初期の図の種類と、選択・配置設定を保持する状態を用意する。
     * @public 公開（BpmnViewerViewModel の生成に利用）
     */
    constructor(initialKind) {
      this.initialKind = initialKind;
      this.selectedNodeIds = new Set();
      this.placementSettings = new Map();
    }

    /**
     * 編集中の XML を解析する。XML がなければ空の図を作る。
     * @public 公開（ViewModel のインスタンスから利用）
     */
    currentDiagram() {
      return this.sourceXml ? parseDiagram(this.sourceXml, { allowEmpty: true }) : createEmptyDiagram(this.initialKind);
    }

    /**
     * 読み込んだファイルと XML を保持し、選択を解除する。
     * @public 公開（ViewModel のインスタンスから利用）
     */
    load(file, xml) {
      this.sourceXml = xml;
      this.diagramName = file.name;
      this.openedFile = file;
      this.select();
    }

    /**
     * 図の作業用データに変更を適用し、再解析した編集結果を返す。
     * @public 公開（ViewModel のインスタンスから利用）
     */
    prepareEdit(change) {
      const diagram = this.currentDiagram();
      const name = change(diagram);
      const xml = new XMLSerializer().serializeToString(diagram.document);
      const title = this.diagramName ?? (this.initialKind === 'choreography' ? 'choreography.bpmn' : 'diagram.bpmn');
      return { name, xml, title, diagram: parseDiagram(xml, { allowEmpty: true }) };
    }

    /**
     * 編集結果を保存用の状態に反映し、読み込み元ファイルの参照を解除する。
     * @public 公開（ViewModel のインスタンスから利用）
     */
    commitEdit({ xml, title }) {
      this.sourceXml = xml;
      this.diagramName = title;
      this.openedFile = undefined;
    }

    /**
     * 単独選択または複数選択の切り替えを行い、操作対象の ID を更新する。
     * @public 公開（ViewModel のインスタンスから利用）
     */
    select(id, { movable = false, toggle = false } = {}) {
      if (!toggle) this.selectedNodeIds.clear();
      if (toggle && this.selectedNodeIds.has(id)) this.selectedNodeIds.delete(id);
      else if (movable) this.selectedNodeIds.add(id);
      this.selectedId = toggle && !this.selectedNodeIds.has(id) ? [...this.selectedNodeIds].at(-1) : id;
    }

    /**
     * 指定 ID が操作対象または複数選択に含まれるか判定する。
     * @public 公開（ViewModel のインスタンスから利用）
     */
    isSelected(id) {
      return id === this.selectedId || this.selectedNodeIds.has(id);
    }

    /**
     * 指定 ID を選択状態から取り除く。
     * @public 公開（ViewModel のインスタンスから利用）
     */
    forgetSelection(id) {
      this.selectedNodeIds.delete(id);
      if (this.selectedId === id) this.selectedId = undefined;
    }
  }

  globalThis.BpmnViewerViewModel = ViewerViewModel;
})();
