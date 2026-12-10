// BPMN XML と配置情報（BPMN DI）の入出力を支える共通処理。
// XML DOM を保持し、図形・接続線と対応する BPMN 要素を結び付ける。
// 編集処理には名前空間付きの要素生成、ID 発行、座標の書き込みを提供する。
(() => {
  'use strict';

  const BPMN = 'http://www.omg.org/spec/BPMN/20100524/MODEL';
  const DIAGRAM = 'http://www.omg.org/spec/BPMN/20100524/DI';
  const DC = 'http://www.omg.org/spec/DD/20100524/DC';
  const DI = 'http://www.omg.org/spec/DD/20100524/DI';
  const SVG = 'http://www.w3.org/2000/svg';
  const EDITOR = 'urn:bpmn-editor:extensions';

  /**
   * 指定した名前空間とローカル名の直下の子要素を取得する。
   * 
   * @param {Element} element - 親要素
   * @param {string} namespace - 名前空間 URI
   * @param {string} name - ローカル名
   * @returns {Element[]} 直下の子要素の配列
   * @public 公開（モジュールから直接公開）
   */
  function children(element, namespace, name) {
    return [...element.children].filter(
      child => child.namespaceURI === namespace && child.localName === name
    );
  }

  /**
   * 指定した配置属性を数値化し、欠落・空文字・有限でない値を拒否する。
   * 
   * @param {Element} element - 配置情報を持つ要素
   * @param  {...string} keys - 取得する属性名
   * @returns {Object<string, number>} 属性名をキー、数値化した値を値とするオブジェクト
   * @private 非公開（内部処理専用）
   */
  function numbers(element, ...keys) {
    if (!element) throw new Error('図形や接続線の配置がありません。');
    
    return Object.fromEntries(keys.map(key => {
      const raw = element.getAttribute(key);
      const value = Number(raw);
      if (!raw?.trim() || !Number.isFinite(value)) {
        throw new Error('配置に無効な座標があります。');
      }
      return [key, value];
    }));
  }

  /**
   * 図形の Bounds を読み取り、幅と高さが正であることを確認する。
   * 
   * @param {Element} element - 図形の配置情報を持つ要素
   * @returns {Object<string, number>} x, y, width, height を含むオブジェクト
   * @private 非公開（内部処理専用）
   */
  function readBounds(element) {
    const box = children(element, DC, 'Bounds')[0];
    const bounds = numbers(box, 'x', 'y', 'width', 'height');
    if (bounds.width <= 0 || bounds.height <= 0) {
      throw new Error('図形の幅または高さが無効です。');
    }
    return bounds;
  }
  
  /**
   * ラベルの Bounds を読み取り、存在しなければ null を返す。
   * 
   * @param {Element} element - 図形の配置情報を持つ要素
   * @returns {Object<string, number> | null} x, y, width, height を含むオブジェクト、または null
   * @private 非公開（内部処理専用）
   */
  // ラベルに Bounds がなければ null を返し、描画側で既定の位置を使えるようにする。
  function readLabel(element) {
    const label = children(element, DIAGRAM, 'BPMNLabel')[0];
    const box = label && children(label, DC, 'Bounds')[0];
    return box ? numbers(box, 'x', 'y', 'width', 'height') : null;
  }

  /**
   * 配置情報付きの図を 1 枚読み込み、allowEmpty を指定した場合は空の図も受け付ける。
   * 
   * @param {string} xml - BPMN 2.0 の XML ファイルの内容
   * @param {Object} [options] - オプション
   * @param {boolean} [options.allowEmpty=false] - 空の図を許可するかどうか
   * @returns {Object} 図の情報を含むオブジェクト
   * @public 公開（モジュールから直接公開）
   */
  function parseDiagram(xml, { allowEmpty = false } = {}) {
    // XML をパースして DOM を作成する。
    const document = new DOMParser().parseFromString(xml, 'application/xml');

    // 文書型宣言を含まない、BPMN 2.0 の definitions をルートとする文書を受け付ける。
    if (document.doctype || document.documentElement.namespaceURI !== BPMN ||
        document.documentElement.localName !== 'definitions') {
      throw new Error('BPMN 2.0 の XML ファイルを選択してください。');
    }
    // ファイル内に BPMNDiagram が 1 つあり、その直下に BPMNPlane があることを確認する。
    const diagrams = document.getElementsByTagNameNS(DIAGRAM, 'BPMNDiagram');
    if (diagrams.length !== 1) {
      throw new Error('配置情報を持つ図が１つの BPMN ファイルに対応しています。');
    }

    // 図形と接続線の配置を収める BPMNPlane を取得する。
    const plane = children(diagrams[0], DIAGRAM, 'BPMNPlane')[0];
    if (!plane) {
      throw new Error('BPMN の配置情報がありません。');
    }

    // 配置情報から意味モデルを引けるよう、BPMN 要素を ID で索引化する。
    const elements = new Map([...document.getElementsByTagNameNS(BPMN, '*')]
      .filter(element => element.hasAttribute('id')).map(element => [element.id, element]));
    // 各レーンの flowNodeRef を逆引きし、図形に所属レーンを紐付ける。
    const lanes = new Map();
    for (const lane of document.getElementsByTagNameNS(BPMN, 'lane')) {
      for (const ref of children(lane, BPMN, 'flowNodeRef')) {
        lanes.set(ref.textContent.trim(), lane.id);
      }
    }

    const shapes = new Map();

    // 参加者バンドは独立した図形にせず、対応するコレオグラフィ活動に紐付ける。
    const bands = children(plane, DIAGRAM, 'BPMNShape').filter(item => item.hasAttribute('choreographyActivityShape'));
    for (const item of children(plane, DIAGRAM, 'BPMNShape')) {
      if (item.hasAttribute('choreographyActivityShape')) continue;

      // 配置先の BPMN 要素が存在し、同じ ID の図形が重複していないことを確認する。
      const id = item.getAttribute('bpmnElement');
      const element = elements.get(id);
      if (!element || shapes.has(id)) {
        throw new Error('図形の参照が無効です。');
      }
      // 参照先のデータオブジェクトから表示名の代替値とコレクション属性を取得する。
      const dataObject = element.localName === 'dataObjectReference'
        ? elements.get(element.getAttribute('dataObjectRef')?.split(':').at(-1))
        : element.localName === 'dataObject' ? element : undefined;
      // 直接定義と参照を数えて複合イベントを判定する。単一の記号は直接の定義から読み取る。
      const definitions = [...element.children].filter(
        child => child.namespaceURI === BPMN && child.localName.endsWith('EventDefinition')
      );
      // イベント定義の数を数え、複合イベントかどうかを判定するための準備。
      const count = definitions.length + children(element, BPMN, 'eventDefinitionRef').length;
      // 定義が複数あれば parallelMultiple 属性で並列複合と複合を区別する。
      const trigger = count > 1 ? (element.getAttribute('parallelMultiple') === 'true' ? 'parallelMultiple' : 'multiple')
        : definitions[0]?.localName.replace(/EventDefinition$/, '');
      // グループの表示名は、categoryValueRef が指すカテゴリ値から取得する。
      const category = elements.get(element.getAttribute('categoryValueRef'));
      // 注釈は本文、グループはカテゴリ値を表示する。他の要素は name を優先する。
      const name = element.localName === 'textAnnotation' ? children(element, BPMN, 'text')[0]?.textContent
        : element.localName === 'group' ? category?.getAttribute('value') : element.getAttribute('name') ?? dataObject?.getAttribute('name');
      
      // 描画用の座標と、編集時に書き戻す BPMN・DI の DOM 要素をまとめて保持する。
      shapes.set(id, { id, item, element, kind: element.localName, name: name ?? '', trigger,
        isCollection: ['true', '1'].includes(dataObject?.getAttribute('isCollection')),
        bands: bands.filter(band => band.getAttribute('choreographyActivityShape') === item.id)
          .map(band => ({ item: band, box: readBounds(band), name: elements.get(band.getAttribute('bpmnElement'))?.getAttribute('name') ?? '' })),
        lane: lanes.get(id), box: readBounds(item), label: readLabel(item) });
    }
    if (!shapes.size && !allowEmpty) throw new Error('表示できる図形がありません。');

    // 図形の索引ができてから、接続線の端点と経路を読み取る。
    const edges = [];
    for (const item of children(plane, DIAGRAM, 'BPMNEdge')) {
      // 接続線には対応する BPMN 要素と、順序付きの経由点が最低 2 点必要になる。
      const element = elements.get(item.getAttribute('bpmnElement'));
      const points = children(item, DI, 'waypoint').map(point => numbers(point, 'x', 'y'));
      if (!element || points.length < 2) throw new Error('接続線の参照または配置が無効です。');
      /**
       * DI の図形 ID を BPMN 要素 ID に解決する。解決できなければ BPMN 側の属性または子要素を参照する。
       * @private 非公開（内部処理専用）
       */
      const endpoint = (key, diKey) => {
        const diId = item.getAttribute(diKey);
        return (diId && [...shapes.values()].find(shape => shape.item.id === diId)?.id) ||
          (element.getAttribute(key) ?? children(element, BPMN, key)[0]?.textContent.trim());
      };
      // メッセージ名と、エディター拡張で保存した接続線ラベルを読み取る。
      const message = elements.get(element.getAttribute('messageRef'));
      const extensions = children(element, BPMN, 'extensionElements')[0];
      const edgeName = extensions && children(extensions, EDITOR, 'edgeLabel')[0]?.textContent;
      // 拡張ラベルを name より優先し、メッセージ名は DI に表示指定があるときだけ保持する。
      edges.push({ id: element.id, item, element, kind: element.localName, points, label: readLabel(item),
        name: edgeName ?? element.getAttribute('name') ?? '', message: message && item.hasAttribute('messageVisibleKind') ? message.getAttribute('name') : null,
        source: endpoint('sourceRef', 'sourceElement'), target: endpoint('targetRef', 'targetElement'),
        isDefault: elements.get(element.getAttribute('sourceRef'))?.getAttribute('default') === element.id,
        isConditional: Boolean(children(element, BPMN, 'conditionExpression').length) });
    }
    return { document, plane, shapes, edges };
  }

  /**
   * 座標を小数第 3 位に丸めて XML 属性に書き込む。
   * 
   * @param {Element} element - 配置情報を更新する XML 要素
   * @param {Object<string, number>} values - 属性名と数値の組
   * @public 公開（モジュールから直接公開）
   */
  function writeNumbers(element, values) {
    for (const [key, value] of Object.entries(values)) element.setAttribute(key, String(Math.round(value * 1000) / 1000));
  }

  /**
   * 同じ XML DOM で使う要素生成と ID 発行の関数をまとめる。
   * 
   * @param {Document} document - 編集対象の XML DOM
   * @returns {{create: Function, uniqueId: Function}} 名前空間付きの要素生成と、一意な ID の発行に使う関数
   * @public 公開（モジュールから直接公開）
   */
  function diagramElements(document) {
    // 図形以外の BPMN 要素も含め、文書全体の ID を先に集める。
    const ids = new Set([...document.getElementsByTagName('*')].map(element => element.getAttribute('id')));
    /**
     * 名前空間に対応する接頭辞を付け、指定の属性を持つ要素を生成する。
     * @public 公開（diagramElements の戻り値から利用）
     */
    const create = (namespace, tag, attributes) => {
      const prefix = { [BPMN]: 'bpmn', [DIAGRAM]: 'bpmndi', [DC]: 'dc', [DI]: 'di' }[namespace];
      const element = document.createElementNS(namespace, `${prefix}:${tag}`);
      for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
      return element;
    };
    /**
     * 既存の ID と、この生成処理で発行済みの ID の両方との重複を避ける。
     * @public 公開（diagramElements の戻り値から利用）
     */
    const uniqueId = prefix => {
      let number = 1;
      while (ids.has(`${prefix}_${number}`)) number++;
      const id = `${prefix}_${number}`;
      ids.add(id);
      return id;
    };
    return { create, uniqueId };
  }

  // エクスポート用のオブジェクトを作成。
  const diagramXml = { BPMN, DIAGRAM, DC, DI, SVG, EDITOR, children, parseDiagram, writeNumbers, diagramElements };
  if (typeof module === 'object' && module.exports) {
    module.exports = diagramXml;
  } else {
    globalThis.BpmnDiagramXml = diagramXml;
  }
})();
