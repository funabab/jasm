import { h } from './elements.ts';
import { DOT_ICONS } from './icons.ts';
import type { IconName } from './icons.ts';
import { positionWithin } from './pointer.ts';

interface ChooserOptions<Value extends string> {
  items: readonly (readonly [value: Value, name: string, note?: string])[];
  value: Value;
  label: string;
  onChange: (value: Value) => void;
  focusIdPrefix?: string;
}

const DIVIDER_KEY_STEP = 0.02;

function createDotIcon(name: IconName) {
  const [columns, rows, pathData] = DOT_ICONS[name];
  const namespace = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(namespace, 'svg');
  const path = document.createElementNS(namespace, 'path');
  svg.setAttribute('viewBox', `0 0 ${columns} ${rows}`);
  svg.setAttribute('aria-hidden', 'true');
  path.setAttribute('d', pathData);
  svg.append(path);
  return svg;
}

export function createChooser<Value extends string>({
  items,
  value,
  label,
  onChange,
  focusIdPrefix = 'choose',
}: ChooserOptions<Value>): HTMLElement {
  let selected = 0;
  const currentName = h('b');
  const currentCount = h('i');
  const listId = `${focusIdPrefix}-list`;
  const options = items.map(([itemValue, name, note], i) =>
    h(
      'button',
      {
        type: 'button',
        role: 'option',
        tabIndex: -1,
        'data-f': focusIdPrefix + itemValue,
        onclick: () => {
          setOpen(false);
          select(i);
          onChange(itemValue);
        },
      },
      h('b', null, name),
      note && h('small', null, note),
    ),
  );
  const list = h('div.chooser-list', { id: listId, role: 'listbox', 'aria-label': label, hidden: true }, options);
  const openButton = h(
    'button.key.chooser-now',
    {
      type: 'button',
      'aria-haspopup': 'listbox',
      'aria-expanded': 'false',
      'aria-controls': listId,
      'data-f': focusIdPrefix,
      onclick: () => setOpen(!!list.hidden),
    },
    currentName,
    currentCount,
    h('s'),
  );
  const createStepButton = (icon: IconName, buttonLabel: string, focusIdSuffix: string, by: number) =>
    h(
      'button.key',
      {
        type: 'button',
        'aria-label': `${label}: ${buttonLabel}`,
        'data-f': focusIdPrefix + focusIdSuffix,
        onclick: () => step(by),
      },
      createDotIcon(icon),
    );
  const root = h(
    'div.chooser',
    { role: 'group', 'aria-label': label },
    createStepButton('previous', 'the one before', '-before', -1),
    openButton,
    createStepButton('next', 'the next one', '-after', 1),
    list,
  );

  function select(index: number) {
    selected = index;
    const name = items[index]?.[1] ?? '';
    const count = `${index + 1} of ${items.length}`;
    currentName.textContent = name;
    currentCount.textContent = count;
    openButton.setAttribute('aria-label', `${label}: ${name}, ${count}`);
    for (const [i, option] of options.entries()) option.setAttribute('aria-selected', String(i === index));
  }

  function step(by: number) {
    select((selected + by + items.length) % items.length);
    const item = items[selected];
    if (item) onChange(item[0]);
  }

  const closeOnOutsidePress = (e: Event) => {
    if (!(e.target instanceof Node && root.contains(e.target))) setOpen(false);
  };

  function setOpen(isOpen: boolean) {
    if (isOpen !== list.hidden) return;
    const hadFocus = list.contains(document.activeElement);
    list.hidden = !isOpen;
    openButton.setAttribute('aria-expanded', String(isOpen));
    if (isOpen) {
      const option = options[selected];
      option?.focus({ preventScroll: true });
      list.scrollTop = (option?.offsetTop ?? 0) - list.clientHeight / 2;
      list.scrollIntoView({ block: 'nearest' });
      addEventListener('pointerdown', closeOnOutsidePress, true);
    } else {
      removeEventListener('pointerdown', closeOnOutsidePress, true);
      if (hadFocus) openButton.focus();
    }
  }

  function findNextStartingWith(letter: string, after: number): number | undefined {
    return [...options.keys()]
      .map((i) => (after + 1 + i) % options.length)
      .find((i) => items[i]?.[1].toLowerCase().startsWith(letter.toLowerCase()));
  }

  root.addEventListener('keydown', (e) => {
    if (list.hidden || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'Tab') {
      setOpen(false);
      return;
    }
    const focused = options.findIndex((option) => option === document.activeElement);
    const last = options.length - 1;
    const targetOfKey: Record<string, number> = {
      ArrowDown: Math.min(focused + 1, last),
      ArrowUp: Math.max(focused - 1, 0),
      Home: 0,
      End: last,
    };
    const isCharacter = /^\S$/.test(e.key);
    const isPress = /^( |Enter)$/.test(e.key);
    const target = targetOfKey[e.key] ?? (isCharacter ? findNextStartingWith(e.key, focused) : undefined);
    if (e.key === 'Escape') setOpen(false);
    else if (target !== undefined) options[target]?.focus();
    else if (!isCharacter && !isPress) return;
    e.stopPropagation();
    if (!isPress) e.preventDefault();
  });

  select(
    Math.max(
      0,
      items.findIndex(([itemValue]) => itemValue === value),
    ),
  );
  return root;
}

export function createDivider(
  area: HTMLElement,
  label: string,
  onMove: (position: number) => void,
): (position: number) => void {
  let position = 0.5;
  let heldPointer: number | null = null;
  const handle = h('div.divider', {
    role: 'slider',
    tabIndex: 0,
    'aria-label': label,
    'aria-valuemin': '0',
    'aria-valuemax': '100',
  });
  const place = (target: number) => {
    position = Math.min(1, Math.max(0, target));
    handle.style.left = position * 100 + '%';
    handle.setAttribute('aria-valuenow', String(Math.round(position * 100)));
  };
  const move = (target: number) => {
    place(target);
    onMove(position);
  };
  const moveToPointer = (e: MouseEvent) => move(positionWithin(e, area)[0]);

  area.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    heldPointer = e.pointerId;
    area.setPointerCapture(heldPointer);
    const couldBeScrolling = e.pointerType !== 'mouse';
    if (!couldBeScrolling) moveToPointer(e);
  });
  area.addEventListener('pointermove', (e) => {
    if (e.pointerId === heldPointer) moveToPointer(e);
  });
  for (const type of ['pointerup', 'pointercancel'] as const)
    area.addEventListener(type, (e) => {
      if (e.pointerId === heldPointer) heldPointer = null;
    });
  area.addEventListener('click', (e) => {
    if (e.detail) moveToPointer(e);
  });
  handle.addEventListener('keydown', (e) => {
    const targetOfKey: Record<string, number> = {
      ArrowLeft: position - DIVIDER_KEY_STEP,
      ArrowRight: position + DIVIDER_KEY_STEP,
      Home: 0,
      End: 1,
    };
    const target = targetOfKey[e.key];
    if (target === undefined) return;
    e.preventDefault();
    e.stopPropagation();
    move(target);
  });
  area.append(handle);
  place(position);
  return place;
}
