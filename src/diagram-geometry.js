// ドラッグ中の図形移動、接続点と経路、ラベルの座標計算。
// 座標の保存は呼び出し側が担当する。
(() => {
  'use strict';

  /**
   * 図形種別の判定関数を受け取り、配置計算に使う関数を返す。
   * @public 公開（モジュールから直接公開）
   */
  function createGeometry({ isDataObject, isConversation, isTask, subprocessKinds }) {
    // ドラッグ中は、毎回このスナップショットを基準に移動量を適用する。
    /**
     * 関連する図形と接続線の座標をドラッグ開始時の状態として保存する。
     * @public 公開（createGeometry の戻り値から利用）
     */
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

    /**
     * 値を下限と上限の間に収める。
     * @public 公開（createGeometry の戻り値から利用）
     */
    const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
    /**
     * 2 点の座標が一致するか判定する。
     * @public 公開（createGeometry の戻り値から利用）
     */
    const samePoint = (a, b) => a.x === b.x && a.y === b.y;

    /**
     * 重複点と同一直線上の中間点を取り除く。
     * @private 非公開（内部処理専用）
     */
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

    // 両端が動くときは経路全体を平行移動し、片端だけが動くときはその端の折れを調整する。
    /**
     * 端点の移動に合わせて既存の経路を調整する。
     * @private 非公開（内部処理専用）
     */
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

    /**
     * 両隣と直交する中間線分を抽出し、動かせる範囲を求める。
     * @public 公開（createGeometry の戻り値から利用）
     */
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

    /**
     * 対象線分の可動範囲と、移動前の経路・ラベルを記録する。
     * @public 公開（createGeometry の戻り値から利用）
     */
    function startEdgeSegmentMove(edge, index = 1) {
      const segment = movableEdgeSegments(edge.points).find(candidate => candidate.index === index);
      if (!segment) throw new Error('移動できる接続線の中間の線分を選んでください。');
      return { ...segment, edge, originalPoints: edge.points, label: edge.label };
    }

    /**
     * 中間線分を可動範囲内で移動し、経路とラベルの座標を更新する。
     * @public 公開（createGeometry の戻り値から利用）
     */
    function moveEdgeSegment(move, delta) {
      const position = clamp(move.position + Math.round(delta), move.min, move.max);
      const changed = position !== move.position;
      move.edge.points = changed ? move.points.map((point, index) =>
        index === move.index || index === move.index + 1 ? { ...point, [move.axis]: position } : point) : move.originalPoints;
      move.edge.label = labelOnRoute(move.label, move.originalPoints, move.edge.points);
      return changed;
    }

    /**
     * 図形の輪郭上で指定点に近い接続点と引き出し方向を求める。
     * @private 非公開（内部処理専用）
     */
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
      /**
       * 候補の接続点から指定点までの距離を返す。
       * @private 非公開（内部処理専用）
       */
      const distance = side => Math.hypot(point.x - side.point.x, point.y - side.point.y);
      return sides.reduce((best, side) => distance(side) < distance(best) ? side : best);
    }

    /**
     * 指定点を多角形の各辺に投影し、最も近い接続点を求める。
     * @private 非公開（内部処理専用）
     */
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

    /**
     * 線分が水平または垂直で、指定枠の内側を通らないか判定する。
     * @private 非公開（内部処理専用）
     */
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

    /**
     * 指定点が接続点の引き出し方向と同じ軸の外側にあるか判定する。
     * @private 非公開（内部処理専用）
     */
    function leavesPort(point, port) {
      const cross = port.axis === 'x' ? 'y' : 'x';
      return point[cross] === port.point[cross] && (point[port.axis] - port.point[port.axis]) * port.direction > 0;
    }

    /**
     * 接続点から枠の外へ線を引き出す中継点を探す。
     * @private 非公開（内部処理専用）
     */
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

    /**
     * 両端の図形を避ける候補から、経由点が少なく短い直交経路を選ぶ。
     * @private 非公開（内部処理専用）
     */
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
      /**
       * 経由点の数と線分の長さを使って候補経路の比較値を計算する。
       * @private 非公開（内部処理専用）
       */
      const score = points => points.length * 8 + points.slice(1).reduce((length, point, index) =>
        length + Math.abs(point.x - points[index].x) + Math.abs(point.y - points[index].y), 0);
      return candidates.reduce((best, points) => !best || score(points) < score(best) ? points : best, undefined)
        ?? simplifyRoute([first.point, a, { x: b.x, y: a.y }, b, last.point]);
    }

    /**
     * 動かす端点を点列の先頭にそろえ、元の経路とラベルを記録する。
     * @public 公開（createGeometry の戻り値から利用）
     */
    function startEdgeEndpointMove(diagram, edge, end) {
      const fromEnd = end === 'target';
      const shape = diagram.shapes.get(edge[end]);
      if (!shape) throw new Error('位置を変更できる接続点が見つかりません。');
      const other = diagram.shapes.get(edge[fromEnd ? 'source' : 'target']);
      const originalPoints = edge.points;
      const ordered = fromEnd ? [...originalPoints].reverse() : originalPoints;
      return { edge, shape, other, fromEnd, originalPoints, ordered, label: edge.label };
    }

    /**
     * 端点を図形の輪郭上に移し、経路を調整するか引き直す。
     * @public 公開（createGeometry の戻り値から利用）
     */
    function moveEdgeEndpoint(move, position) {
      const { edge, shape, other, ordered, originalPoints, fromEnd, label } = move;
      /**
       * ドラッグ開始前の経路とラベルへ戻す。
       * @private 非公開（内部処理専用）
       */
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

    /**
     * 旧経路でのラベルの相対位置と、線からのずれを新しい経路へ引き継ぐ。
     * @private 非公開（内部処理専用）
     */
    function labelOnRoute(label, oldPoints, newPoints) {
      if (!label || oldPoints === newPoints) return label;
      const center = { x: label.x + label.width / 2, y: label.y + label.height / 2 };
      /**
       * 経路を始点・変位・長さを持つ線分に分け、長さゼロの線分を除く。
       * @private 非公開（内部処理専用）
       */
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

    /**
     * 選択図形に共通の移動量を適用し、関連する接続線を更新する。
     * @public 公開（createGeometry の戻り値から利用）
     */
    function moveTask(diagram, move, dx, dy) {
      for (const member of move.memberMoves ?? [move]) {
        [dx, dy] = constrainNodeOffset(diagram, member, dx, dy);
      }
      return offsetMove(move, dx, dy);
    }

    /**
     * コンテナー内に移動量を収め、境界イベントを取り付け先の輪郭に沿わせる。
     * @private 非公開（内部処理専用）
     */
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

    /**
     * 開始時の座標を基準に、図形・ラベル・参加者バンドと接続線を移動する。
     * @public 公開（createGeometry の戻り値から利用）
     */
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

    return {
      clamp, samePoint, startMove, moveTask, offsetMove, movableEdgeSegments,
      startEdgeSegmentMove, moveEdgeSegment, startEdgeEndpointMove, moveEdgeEndpoint,
    };
  }

  if (typeof module === 'object' && module.exports) module.exports = createGeometry;
  else globalThis.createBpmnDiagramGeometry = createGeometry;
})();
