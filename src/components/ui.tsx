import React from 'react';
import { AnimatePresence, motion } from '../motion';
import { Checkbox, Input, Radio } from '@heroui/react';
import { ChevronDown } from 'lucide-react';
import { num } from '../types';

/* Shared presentational primitives, moved verbatim out of src/App.tsx
   (Phase 2 split). No behaviour change. */

export const fadeUp = {
  hidden: { opacity: 1, y: 0 },
  show: () => ({ opacity: 1, y: 0, transition: { duration: 0 } }),
};

export function TinyNum({ value, onChange, min = 0, max = 999999, disabled, w = 'w-[70px]', suffix }: {
  value: number; onChange: (n: number) => void; min?: number; max?: number; disabled?: boolean; w?: string; suffix?: string;
}) {
  return (
    <div className="flex items-center gap-1">
      <Input
        type="number" size="sm" min={min} max={max} value={String(value)} disabled={disabled}
        onValueChange={(v) => onChange(num(v, value))}
        classNames={{
          inputWrapper: `input-shell h-9 min-h-9 ${w} !px-2 rounded-lg border border-slate-200 bg-white shadow-none data-[hover=true]:border-blue-300 group-data-[focus=true]:border-blue-500 group-data-[focus=true]:bg-white`,
          input: 'text-center font-mono !text-[13.5px] !text-slate-800',
        }}
      />
      {suffix && <span className="text-[12px] text-slate-400">{suffix}</span>}
    </div>
  );
}

export function Chk({ children, checked, onChange, className = '' }: {
  children: React.ReactNode; checked: boolean; onChange: (v: boolean) => void; className?: string;
}) {
  return (
    <Checkbox size="sm" isSelected={checked} onValueChange={onChange}
      classNames={{
        base: `m-0 p-0 min-w-0 ${className}`,
        wrapper: 'h-[19px] w-[19px] rounded-[5px] after:rounded-[5px]',
        label: '!text-[13.5px] !text-slate-600 ps-1.5 pe-0 leading-none',
      }}>
      {children}
    </Checkbox>
  );
}

export function Rad({ children, value }: { children: React.ReactNode; value: string; key?: React.Key }) {
  return (
    <Radio value={value} size="sm"
      classNames={{
        base: 'm-0 p-0 min-w-0',
        wrapper: 'h-[19px] w-[19px]',
        label: '!text-[13.5px] !text-slate-600 ps-1.5 pe-0 leading-none',
      }}>
      {children}
    </Radio>
  );
}

export function Section({ title, icon, open, onToggle, children, custom = 0 }: {
  title: string; icon: React.ReactNode; open: boolean; onToggle: () => void; children: React.ReactNode; custom?: number;
}) {
  return (
    <motion.div variants={fadeUp} initial="hidden" animate="show" custom={custom} className="glass-card rounded-xl px-3 py-2">
      <button className="flex w-full items-center gap-1.5" onClick={onToggle} type="button">
        <span className="section-caption">{icon}{title}</span>
        <ChevronDown size={13} className={`ml-auto text-slate-400 transition-transform ${open ? '' : '-rotate-90'}`} />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }} style={{ overflow: 'hidden' }}>
            <div className="mt-1.5">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

/* 静态弹窗：不用 HeroUI Modal —— WebView2 下 Modal 的 presence/measure 会先渲染一帧测量尺寸，
   视觉上就是闪一下。这里打开即定型，零动画零重绘。 */
export function StaticModal({ open, onClose, title, icon, width = 440, footer, children }: {
  open: boolean; onClose: () => void; title: string; icon?: React.ReactNode; width?: number;
  footer?: React.ReactNode; children: React.ReactNode;
}) {
  if (!open) return null;
  return (
    <div className="static-mask" onClick={onClose}>
      <div className="static-card" style={{ width }} onClick={(e) => e.stopPropagation()}>
        <div className="static-head">
          {icon}
          <span>{title}</span>
          <button className="static-x" type="button" aria-label="关闭" onClick={onClose}>×</button>
        </div>
        <div className="static-body">{children}</div>
        {footer && <div className="static-foot">{footer}</div>}
      </div>
    </div>
  );
}
