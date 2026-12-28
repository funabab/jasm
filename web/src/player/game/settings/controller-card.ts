import { GROUP_KEYS } from '../../../emulator/controls/controller-mapping.ts';
import { isControllerAction } from '../../../emulator/player/keys.ts';
import { controllerId, controllerName, createButtonMark, hasStandardLayout } from '../../../shared/button-marks.ts';
import { createControllerDrawing } from '../../../shared/controller-drawing.ts';
import { $, findElement } from '../../../shared/dom.ts';
import { h } from '../../../shared/elements.ts';
import { openForm } from '../../interface/dialog.ts';
import type { Form } from '../../interface/dialog.ts';
import { gameHasOwnSettings, settings } from '../../settings.ts';
import { assignableInputs, assignmentName, assignmentOf, inputName, inputsOfGroup } from '../controller-assignments.ts';
import type { Assignment } from '../controller-assignments.ts';
import { chooseSetting } from './apply-settings.ts';

type Cell = Assignment | null;

const GROUP_CHOICES: Cell[][] = [['arrows', 'digits', 'none']];
const BUTTON_CHOICES: Cell[][] = [
  ['softl', 'up', 'softr', 'left', 'fire', 'right', null, 'down', null],
  ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'star', '0', 'hash'],
  ['pause', 'keep', 'none'],
];
const SHORTER_NAMES: Partial<Record<Assignment, string>> = { softl: 'Left soft', softr: 'Right soft' };

let drawing: ReturnType<typeof createControllerDrawing> | null = null;

export const showPressedOnDrawing = (inputs: Iterable<string>): void => drawing?.showPressed(inputs);

export function controllerCard(): HTMLElement {
  drawing = hasStandardLayout() ? createControllerDrawing(controllerId()) : null;
  return h(
    'div.pad-card',
    null,
    h('p', null, h('b', null, controllerName())),
    drawing?.el,
    h('div.pad-rows', { 'data-grid': '' }, assignableInputs().map(inputRow)),
  );
}

function inputRow(input: string) {
  const name = assignmentName(assignmentOf(input));
  return h(
    'button.key',
    {
      type: 'button',
      'data-f': 'pad' + input,
      'aria-label': `${inputName(input)}: ${name}`,
      onfocus: () => drawing?.showFocused(inputsOfGroup(input) ?? [input]),
      onblur: () => drawing?.showFocused([]),
      onclick: () => askForAssignment(input),
    },
    createButtonMark(input),
    h('span', null, name),
  );
}

async function askForAssignment(input: string) {
  const current = assignmentOf(input);
  const group = inputsOfGroup(input);
  const choiceButton = (assignment: Assignment) =>
    h(
      'button.key' + (assignment === current ? '.lit' : ''),
      {
        type: 'button',
        'data-job': assignment,
        'aria-pressed': String(assignment === current),
        onclick: () => dialog.end(assignment),
      },
      h('span', null, SHORTER_NAMES[assignment] ?? assignmentName(assignment)),
    );
  const body = h(
    'div.jobs',
    { 'data-grid': '' },
    (group ? GROUP_CHOICES : BUTTON_CHOICES).map((cells) =>
      h(
        'div',
        null,
        cells.map((assignment) => (assignment ? choiceButton(assignment) : h('i'))),
      ),
    ),
  );
  const dialog: Form<Assignment | null> = openForm<Assignment | null>({
    title: [
      createButtonMark(input),
      h('span.sr', null, `${inputName(input)}: `),
      h('span', null, group ? 'What should it do?' : 'Which phone key?'),
    ],
    text: gameHasOwnSettings() ? 'Changes it for this game.' : 'Changes it for every game.',
    body,
    choices: [['Cancel', null]],
    initialFocus: findElement('.lit', body) ?? $('button', body),
  });
  const chosen = await dialog;
  if (!chosen || chosen === current) return;
  const assignments = { ...settings.pad };
  for (const [i, part] of (group ?? [input]).entries()) {
    const action = !group ? chosen : chosen === 'arrows' || chosen === 'digits' ? GROUP_KEYS[chosen][i] : undefined;
    if (isControllerAction(action)) assignments[part] = action;
    else delete assignments[part];
  }
  void chooseSetting('pad', assignments);
}
