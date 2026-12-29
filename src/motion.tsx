import React from 'react';

/* 全站关闭动画用的轻量替身：顶掉 framer-motion 的 motion / AnimatePresence。
   1) motion.xxx 只渲染真实 DOM 元素，所有 initial/animate/exit/variants/whileHover
      等动画属性一律丢弃（不再有逐帧 requestAnimationFrame 在跑）；
   2) AnimatePresence 直接渲染 children，不做进出场；
   3) 组件按标签名缓存，避免每次 render 生成新类型导致整棵子树重挂。 */
const DROP = new Set([
  'initial', 'animate', 'exit', 'transition', 'variants', 'custom', 'viewport',
  'whileHover', 'whileTap', 'whileFocus', 'whileDrag', 'whileInView',
  'layout', 'layoutId', 'layoutDependency', 'layoutScroll',
  'drag', 'dragControls', 'dragListener', 'dragConstraints', 'dragElastic',
  'dragMomentum', 'dragPropagation', 'dragSnapToOrigin', 'dragDirectionLock',
  'onDrag', 'onDragStart', 'onDragEnd',
  'onAnimationStart', 'onAnimationComplete', 'onUpdate',
  'onViewportEnter', 'onViewportLeave', 'transformTemplate',
]);

const cache = new Map<string, React.ComponentType<any>>();

function makeTag(tag: string): React.ComponentType<any> {
  const hit = cache.get(tag);
  if (hit) return hit;
  const Comp: React.ComponentType<any> = React.forwardRef<HTMLElement, any>((props, ref) => {
    const clean: Record<string, any> = {};
    for (const k of Object.keys(props)) if (!DROP.has(k)) clean[k] = (props as any)[k];
    return React.createElement(tag, { ...clean, ref });
  });
  (Comp as any).displayName = `Still(${tag})`;
  cache.set(tag, Comp);
  return Comp;
}

export const motion: any = new Proxy({}, {
  get(_target, tag: string) { return makeTag(tag); },
});

export function AnimatePresence(props: { children?: React.ReactNode; [key: string]: any }) {
  return <>{props.children}</>;
}

export function MotionConfig(props: { children?: React.ReactNode; [key: string]: any }) {
  return <>{props.children}</>;
}
