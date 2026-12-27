// Every pictogram of the site, drawn on a small board of dots: [columns, rows, path]. Only whole
// numbers, no curves; `h1v1h-1z` is one dot. components/Icon.astro puts one into a page.
const ICONS = {
  play: [7, 9, 'M0 0h2v1h2v1h1v1h1v1h1v1H6v1H5v1H4v1H2v1H0z'],
  keypad: [
    11,
    14,
    'M0 0h3v2h-3zM4 0h3v2h-3zM8 0h3v2h-3zM0 4h3v2h-3zM4 4h3v2h-3zM8 4h3v2h-3zM0 8h3v2h-3zM4 8h3v2h-3zM8 8h3v2h-3zM0 12h3v2h-3zM4 12h3v2h-3zM8 12h3v2h-3z',
  ],
  close: [
    7,
    7,
    'M0 0h1v1H0zM1 1h1v1H1zM2 2h1v1H2zM3 3h1v1H3zM4 4h1v1H4zM5 5h1v1H5zM6 6h1v1H6zM6 0h1v1H6zM5 1h1v1H5zM4 2h1v1H4zM2 4h1v1H2zM1 5h1v1H1zM0 6h1v1H0z',
  ],
  search: [
    11,
    11,
    'M2 0h4v1H2zM1 1h1v1H1zM6 1h1v1H6zM0 2h1v4H0zM7 2h1v4H7zM1 6h1v1H1zM6 6h1v1H6zM2 7h4v1H2zM7 7h1v1H7zM8 8h1v1H8zM9 9h1v1H9zM10 10h1v1H10z',
  ],
  drop: [11, 11, 'M4 0h3v3h3v1h-1v1h-1v1h-1v1h-1v1h-1v-1h-1v-1h-1v-1h-1v-1h-1v-1h3zM0 7h1v3h9v-3h1v4h-11z'],
  menu: [11, 11, 'M0 1h11v1H0zM0 5h11v1H0zM0 9h11v1H0z'],
  previous: [
    11,
    11,
    'M6 1h2v1h-2zM5 2h2v1h-2zM4 3h2v1h-2zM3 4h2v1h-2zM2 5h2v1h-2zM6 9h2v1h-2zM5 8h2v1h-2zM4 7h2v1h-2zM3 6h2v1h-2z',
  ],
  next: [
    11,
    11,
    'M3 1h2v1h-2zM4 2h2v1h-2zM5 3h2v1h-2zM6 4h2v1h-2zM7 5h2v1h-2zM3 9h2v1h-2zM4 8h2v1h-2zM5 7h2v1h-2zM6 6h2v1h-2z',
  ],
} satisfies Record<string, [columns: number, rows: number, path: string]>;
export type Pictogram = keyof typeof ICONS;
export default ICONS;
