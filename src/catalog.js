// BPMN エディターの要素種別、表示名、イベントトリガーの共通定義。
// モデルの編集処理と画面のパレット・設定ダイアログで使用する。
(() => {
  'use strict';

  const activityTypes = {
    task: 'タスク', userTask: 'ユーザータスク', manualTask: '手動タスク', serviceTask: 'サービスタスク',
    sendTask: '送信タスク', receiveTask: '受信タスク', businessRuleTask: 'ビジネスルールタスク',
    scriptTask: 'スクリプトタスク', subProcess: 'サブプロセス', eventSubProcess: 'イベントサブプロセス',
    transaction: 'トランザクション', adHocSubProcess: 'アドホックサブプロセス', callActivity: '呼び出しアクティビティ',
  };

  // 開始型の選択肢は、XML では eventBasedGateway の属性で区別する。
  const gatewayTypes = {
    exclusiveGateway: '排他的ゲートウェイ', inclusiveGateway: '包含的ゲートウェイ',
    parallelGateway: '並列ゲートウェイ', complexGateway: '複合ゲートウェイ',
    eventBasedGateway: 'イベントベースゲートウェイ',
    exclusiveStartGateway: '排他イベントベース（プロセス開始）',
    parallelStartGateway: '並列イベントベース（プロセス開始）',
  };

  const eventTypes = {
    startEvent: '開始イベント', intermediateCatchEvent: '中間キャッチイベント',
    intermediateThrowEvent: '中間スローイベント', boundaryEvent: '境界イベント', endEvent: '終了イベント',
  };

  const choreographyTypes = {
    choreographyTask: 'コレオグラフィタスク', subChoreography: 'サブコレオグラフィ',
    callChoreography: '呼び出しコレオグラフィ',
  };

  const dataTypes = { dataObjectReference: 'データオブジェクト', dataObjectCollection: 'データオブジェクト（コレクション）' };

  const supportingTypes = {
    dataInput: 'データ入力', dataOutput: 'データ出力', dataStoreReference: 'データストア', message: 'メッセージ',
    group: 'グループ', textAnnotation: 'テキスト注釈', conversation: '会話',
    subConversation: 'サブ会話', callConversation: '呼び出し会話',
  };

  // 条件付き・デフォルトフローなど、XML では同じ要素型を使う選択肢も含む。
  const connectionTypes = {
    sequenceFlow: 'シーケンスフロー', conditionalFlow: '条件付きシーケンスフロー', defaultFlow: 'デフォルトフロー',
    messageFlow: 'メッセージフロー', association: '関連', directedAssociation: '一方向の関連',
    bidirectionalAssociation: '双方向の関連', compensationAssociation: '補償関連',
    dataInputAssociation: 'データ入力関連', dataOutputAssociation: 'データ出力関連',
    conversationLink: '会話リンク',
  };
  const triggerNames = {
    none: 'なし', message: 'メッセージ', timer: 'タイマー', escalation: 'エスカレーション',
    conditional: '条件', link: 'リンク', error: 'エラー', cancel: 'キャンセル',
    compensate: '補償', signal: 'シグナル', terminate: '強制終了',
    multiple: '複合', parallelMultiple: '並列複合',
  };

  const normalStart = ['none', 'message', 'timer', 'conditional', 'signal', 'multiple', 'parallelMultiple'];

  // 配置先による制限をかける前の、イベント種別ごとの候補。
  const triggersByEvent = {
    startEvent: normalStart,
    intermediateCatchEvent: ['message', 'timer', 'conditional', 'link', 'signal', 'multiple', 'parallelMultiple'],
    intermediateThrowEvent: ['none', 'message', 'escalation', 'compensate', 'link', 'signal', 'multiple'],
    boundaryEvent: ['message', 'timer', 'escalation', 'conditional', 'error', 'cancel', 'compensate', 'signal', 'multiple', 'parallelMultiple'],
    endEvent: ['none', 'message', 'escalation', 'error', 'cancel', 'compensate', 'signal', 'terminate', 'multiple'],
  };

  // 境界イベントやイベントサブプロセスの開始イベントで、非割り込みを選択できるトリガー。
  const interruptible = new Set(['message', 'timer', 'escalation', 'conditional', 'signal', 'multiple', 'parallelMultiple']);

  const subprocessKinds = new Set(['subProcess', 'transaction', 'adHocSubProcess']);

  /**
   * イベント種別と配置先に応じて、設定ダイアログに表示するトリガー候補を返す。
   * @param {string} kind イベントの種別。
   * @param {string} [context] 配置先の種別。
   * @returns {string[]} 選択可能なトリガーの識別子。
   * @public 公開（BpmnCatalog から利用）
   */
  function eventTriggers(kind, context = '') {
    let options = triggersByEvent[kind] ?? [];

    if (kind === 'startEvent' && context === 'eventSubProcess') {
      // イベントサブプロセスの開始にはトリガーが必要。エラー・エスカレーション・補償も候補に加える。
      options = [...normalStart.filter(type => type !== 'none'), 'error', 'escalation', 'compensate'];
    } else if (kind === 'startEvent' && subprocessKinds.has(context)) {
      // 通常のサブプロセス内では、トリガーなしの開始イベントだけを候補にする。
      options = ['none'];
    }
    // キャンセルはトランザクションの場合だけ候補に残す。
    if (context !== 'transaction') options = options.filter(type => type !== 'cancel');
    return options;
  }

  globalThis.BpmnCatalog = {
    activityTypes, gatewayTypes, eventTypes, choreographyTypes, dataTypes, supportingTypes, connectionTypes, triggerNames,
    interruptible, subprocessKinds, eventTriggers,
  };
})();
