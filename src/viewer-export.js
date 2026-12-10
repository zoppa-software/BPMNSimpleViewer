// ファイルのダウンロードと、書き出し用 SVG の生成を扱う。
(() => {
  'use strict';

  /**
   * ファイル名に指定拡張子を付ける。
   * @public 公開（BpmnViewerExport から利用）
   */
  function withExtension(name, extension) {
    const suffix = `.${extension}`;
    return name.toLowerCase().endsWith(suffix) ? name : name + suffix;
  }

  /**
   * 一時的なダウンロードリンクを使ってファイルを保存する。
   * @public 公開（BpmnViewerExport から利用）
   */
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

  /**
   * 表示中の SVG を複製し、書き出し用の属性に整える。
   * @public 公開（BpmnViewerExport から利用）
   */
  function createSvgDownload(svg) {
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

  globalThis.BpmnViewerExport = { withExtension, download, createSvgDownload };
})();
