import { Children, isValidElement, useId, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { Check, ChevronDown } from 'lucide-react';

type Choice = { value?: string | number; children?: ReactNode; disabled?: boolean };

export function OwnerSelect({ value, onChange, children, className = '', id, disabled, 'aria-label': label }:
  { value: string | number; onChange: (event: { target: { value: string } }) => void; children: ReactNode;
    className?: string; id?: string; disabled?: boolean; 'aria-label'?: string }) {
  const options = Children.toArray(children).filter(isValidElement<Choice>).map(({ props }) => ({
    value: String(props.value ?? props.children ?? ''),
    label: props.children,
    disabled: props.disabled,
  }));
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const selected = options.findIndex(option => option.value === String(value));
  const enabled = options.flatMap((option, index) => option.disabled ? [] : [index]);

  function show() {
    if (!trigger.current || !menu.current || enabled.length === 0) return;
    const bounds = trigger.current.getBoundingClientRect();
    const menuWidth = Math.min(Math.max(bounds.width, 160), window.innerWidth - 16);
    const above = bounds.top - 8;
    const below = window.innerHeight - bounds.bottom - 8;
    const flip = below < Math.min(options.length * 38 + 8, 200) && above > below;
    Object.assign(menu.current.style, {
      width: menuWidth + 'px',
      left: Math.max(8, Math.min(bounds.left, window.innerWidth - menuWidth - 8)) + 'px',
      top: flip ? 'auto' : (bounds.bottom + 4) + 'px',
      bottom: flip ? (window.innerHeight - bounds.top + 4) + 'px' : 'auto',
      maxHeight: Math.max(36, Math.min(280, flip ? above : below)) + 'px',
    });
    setActive(enabled.includes(selected) ? selected : enabled[0]);
    menu.current.showPopover();
  }

  function choose(index: number) {
    const option = options[index];
    if (!option || option.disabled) return;
    onChange({ target: { value: option.value } });
    menu.current?.hidePopover();
    trigger.current?.focus();
  }

  function move(index: number) {
    setActive(index);
    menu.current?.children[index]?.scrollIntoView({ block: 'nearest' });
  }

  function keyDown(event: KeyboardEvent<HTMLButtonElement>) {
    const { key } = event;
    if (!open && ['ArrowDown', 'ArrowUp'].includes(key)) {
      event.preventDefault();
      show();
    } else if (open && ['Enter', ' ', 'ArrowDown', 'ArrowUp', 'Home', 'End', 'Escape', 'Tab'].includes(key)) {
      if (key !== 'Tab') event.preventDefault();
      if (key === 'Enter' || key === ' ') choose(active);
      else if (key === 'Escape' || key === 'Tab') menu.current?.hidePopover();
      else if (key === 'Home' || key === 'End') move(key === 'Home' ? enabled[0] : enabled.at(-1)!);
      else move(enabled[Math.max(0, Math.min(enabled.length - 1, enabled.indexOf(active) + (key === 'ArrowDown' ? 1 : -1)))]);
    } else if (key.length === 1 && key !== ' ' && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const start = enabled.indexOf(open ? active : selected) + 1;
      const next = [...enabled.slice(start), ...enabled.slice(0, start)].find(index => String(options[index].label).toLowerCase().startsWith(key.toLowerCase()));
      if (next !== undefined) {
        event.preventDefault();
        if (open) move(next); else choose(next);
      }
    }
  }

  return (
    <div className="owner-select">
      <button ref={trigger} id={id} type="button" role="combobox" aria-label={label} aria-haspopup="listbox"
        aria-expanded={open} aria-controls={listId} aria-activedescendant={open ? listId + '-' + active : undefined}
        disabled={disabled} className={'owner-control owner-select-trigger ' + className}
        onClick={() => open ? menu.current?.hidePopover() : show()} onKeyDown={keyDown}>
        <span>{options[selected]?.label ?? value}</span><ChevronDown size={14} aria-hidden="true" />
      </button>
      <div ref={menu} id={listId} role="listbox" aria-label={label} className="owner-select-menu" popover="auto"
        onToggle={event => setOpen(event.currentTarget.matches(':popover-open'))}>
        {options.map((option, index) => (
          <div key={option.value} id={listId + '-' + index} role="option" aria-selected={index === selected}
            aria-disabled={option.disabled} data-active={index === active}
            onMouseDown={event => event.preventDefault()} onPointerMove={() => { if (!option.disabled) setActive(index); }} onClick={() => choose(index)}>
            <span>{option.label}</span>{index === selected && <Check size={15} aria-hidden="true" />}
          </div>
        ))}
      </div>
    </div>
  );
}
