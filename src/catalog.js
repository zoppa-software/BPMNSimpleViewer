(() => {
  'use strict';

  const activityTypes = {
    task: 'タスク', userTask: 'ユーザータスク', manualTask: '手動タスク', serviceTask: 'サービスタスク',
    sendTask: '送信タスク', receiveTask: '受信タスク', businessRuleTask: 'ビジネスルールタスク',
    scriptTask: 'スクリプトタスク', subProcess: 'サブプロセス', eventSubProcess: 'イベントサブプロセス',
    transaction: 'トランザクション', adHocSubProcess: 'アドホックサブプロセス', callActivity: '呼び出しアクティビティ',
  };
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
  const triggersByEvent = {
    startEvent: normalStart,
    intermediateCatchEvent: ['message', 'timer', 'conditional', 'link', 'signal', 'multiple', 'parallelMultiple'],
    intermediateThrowEvent: ['none', 'message', 'escalation', 'compensate', 'link', 'signal', 'multiple'],
    boundaryEvent: ['message', 'timer', 'escalation', 'conditional', 'error', 'cancel', 'compensate', 'signal', 'multiple', 'parallelMultiple'],
    endEvent: ['none', 'message', 'escalation', 'error', 'cancel', 'compensate', 'signal', 'terminate', 'multiple'],
  };
  const interruptible = new Set(['message', 'timer', 'escalation', 'conditional', 'signal', 'multiple', 'parallelMultiple']);
  const subprocessKinds = new Set(['subProcess', 'transaction', 'adHocSubProcess']);

  function eventTriggers(kind, context = '') {
    let options = triggersByEvent[kind] ?? [];
    if (kind === 'startEvent' && context === 'eventSubProcess') {
      options = [...normalStart.filter(type => type !== 'none'), 'error', 'escalation', 'compensate'];
    } else if (kind === 'startEvent' && subprocessKinds.has(context)) {
      options = ['none'];
    }
    if (context !== 'transaction') options = options.filter(type => type !== 'cancel');
    return options;
  }

  globalThis.BpmnCatalog = {
    activityTypes, gatewayTypes, eventTypes, choreographyTypes, dataTypes, supportingTypes, connectionTypes, triggerNames,
    interruptible, subprocessKinds, eventTriggers,
  };
})();
