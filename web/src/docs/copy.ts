const SAID_FOR_MS = 1400;

export async function copyFrom(button: HTMLElement, getText: () => string | Promise<string>): Promise<void> {
  const label = button.dataset.label ?? button.textContent;
  button.dataset.label = label;
  let said = 'Copied';
  try {
    await navigator.clipboard.writeText(await getText());
  } catch {
    said = 'Not copied';
  }
  button.textContent = said;
  setTimeout(() => (button.textContent = label), SAID_FOR_MS);
}
