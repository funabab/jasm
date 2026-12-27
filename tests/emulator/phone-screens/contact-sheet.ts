import { drawContactSheet } from '../../../tools/lib/contact-sheet.ts';
import { ROWS_OF_MENU, ScreensPhone } from './screens-phone.ts';

const SCENES: [row: number, use: (phone: ScreensPhone) => void][] = [
  [ROWS_OF_MENU.newGame, () => {}],
  [ROWS_OF_MENU.form, (phone) => phone.pressKeys('2', '2')],
  [
    ROWS_OF_MENU.form,
    (phone) => {
      for (let i = 0; i < 9; i++) phone.pressKeys('down');
    },
  ],
  [ROWS_OF_MENU.alert, () => {}],
  [ROWS_OF_MENU.textBox, (phone) => phone.pressKeys('4', '4', '5', '5', '5')],
  [ROWS_OF_MENU.canvas, (phone) => phone.pressKeys('softl')],
  [ROWS_OF_MENU.loading, () => {}],
];

export function drawScreens(jar: ArrayBuffer): Buffer {
  const pictures = SCENES.map(([row, use]) => {
    const phone = new ScreensPhone(jar);
    if (row !== ROWS_OF_MENU.newGame) phone.openFromMenu(row);
    use(phone);
    return phone.picture();
  });
  return drawContactSheet(pictures, [240, 320], { columns: SCENES.length, step: 1 });
}
