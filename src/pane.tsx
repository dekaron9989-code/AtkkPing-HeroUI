import React, { useEffect, useMemo, useRef, useState } from 'react';

/* ==========================================================================
   v1.4.5 · 界面层通用件
   1) useSideWidth / PaneGrip —— 左参数栏可拖拽、双击复位、按页面记忆宽度
   2) useSort / SortTh / sortList —— 表头点击排序，选择结果记忆到 localStorage
   都是纯前端状态，不碰宿主协议。
   ========================================================================== */

const sideKey = (k: string) => `atkk_side_${k}`;
const SIDE_MIN = 240;
const SIDE_MAX = 620;

export function useSideWidth(key: string, def = 340) {
  const [width, setWidth] = useState(() => {
    try {
      const v = Number(localStorage.getItem(sideKey(key)));
      return Number.isFinite(v) && v >= SIDE_MIN && v <= SIDE_MAX ? v : def;
    } catch {
      return def;
    }
  });
  useEffect(() => {
    try { localStorage.setItem(sideKey(key), String(Math.round(width))); } catch {}
  }, [key, width]);
  const drag = useRef({ startX: 0, startW: def, on: false });
  const onDown = (e: React.MouseEvent) => {
    e.preventDefault();
    drag.current = { startX: e.clientX, startW: width, on: true };
    const move = (ev: MouseEvent) => {
      if (!drag.current.on) return;
      const next = drag.current.startW + ev.clientX - drag.current.startX;
      setWidth(Math.max(SIDE_MIN, Math.min(SIDE_MAX, next)));
    };
    const up = () => {
      drag.current.on = false;
      document.body.style.cursor = '';
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
    };
    document.body.style.cursor = 'col-resize';
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };
  return { width, onDown, reset: () => setWidth(def) };
}

export function PaneGrip({ onDown, onReset }: { onDown: (e: React.MouseEvent) => void; onReset: () => void }) {
  return (
    <div
      className="pane-grip"
      role="separator"
      aria-orientation="vertical"
      aria-label="拖动调整左栏宽度，双击复位"
      title="拖动调整左栏宽度 · 双击复位"
      onMouseDown={onDown}
      onDoubleClick={onReset}
    />
  );
}

/* ---------------------------- 表头排序 ---------------------------- */

export type SortState = { key: string; dir: 1 | -1 } | null;

export function useSort(tableKey: string, def: SortState = null) {
  const [sort, setSort] = useState<SortState>(() => {
    try {
      const j = JSON.parse(localStorage.getItem(`atkk_sort_${tableKey}`) || 'null');
      return j && typeof j.key === 'string' ? (j as SortState) : def;
    } catch {
      return def;
    }
  });
  useEffect(() => {
    try { localStorage.setItem(`atkk_sort_${tableKey}`, JSON.stringify(sort)); } catch {}
  }, [tableKey, sort]);
  const toggle = (k: string) =>
    setSort((cur) => (cur && cur.key === k ? { key: k, dir: cur.dir === 1 ? -1 : 1 } : { key: k, dir: 1 }));
  return { sort, toggle };
}

export function SortTh({ k, sort, onToggle, className, children }: {
  k: string;
  sort: SortState;
  onToggle: (k: string) => void;
  className?: string;
  children: React.ReactNode;
}) {
  const active = sort?.key === k;
  return (
    <th className={className} aria-sort={active ? (sort!.dir === 1 ? 'ascending' : 'descending') : 'none'}>
      <button type="button" onClick={() => onToggle(k)} className={active ? 'tbl-sort-on' : 'tbl-sort-idle'}>
        {children}
        <span aria-hidden="true">{active ? (sort!.dir === 1 ? '▲' : '▼') : '↕'}</span>
      </button>
    </th>
  );
}

/** 空值（null / undefined / 空串）永远排在最后，不受排序方向影响 */
export function sortList<T>(
  list: T[],
  sort: SortState,
  get: (t: T, k: string) => number | string | null | undefined,
): T[] {
  if (!sort) return list;
  const { key, dir } = sort;
  return list.slice().sort((a, b) => {
    const ra = get(a, key);
    const rb = get(b, key);
    const va = ra === null || ra === undefined || ra === '' ? null : ra;
    const vb = rb === null || rb === undefined || rb === '' ? null : rb;
    if (va === null && vb === null) return 0;
    if (va === null) return 1;
    if (vb === null) return -1;
    if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * dir;
    return String(va).localeCompare(String(vb), 'zh-CN') * dir;
  });
}

/* 多目标表：列显隐 + 记忆 */
export function useColumns(storeKey: string, all: string[], def: string[] = all) {
  const [visible, setVisible] = useState<string[]>(() => {
    try {
      const j = JSON.parse(localStorage.getItem(`atkk_cols_${storeKey}`) || 'null');
      return Array.isArray(j) ? all.filter((k) => j.includes(k)) : def;
    } catch {
      return def;
    }
  });
  useEffect(() => {
    try { localStorage.setItem(`atkk_cols_${storeKey}`, JSON.stringify(visible)); } catch {}
  }, [storeKey, visible]);
  const has = useMemo(() => (k: string) => visible.includes(k), [visible]);
  const toggle = (k: string) =>
    setVisible((cur) => (cur.includes(k) ? cur.filter((x) => x !== k) : all.filter((x) => cur.includes(x) || x === k)));
  return { visible, has, toggle, reset: () => setVisible(def) };
}
