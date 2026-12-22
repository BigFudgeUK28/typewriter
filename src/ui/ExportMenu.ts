import type { ExportFormat } from '../platform/Export';

const formats: [ExportFormat, string][] = [
  ['txt', 'Plain text'],
  ['rtf', 'Rich text'],
  ['docx', 'Word document'],
  ['odt', 'OpenDocument text'],
];

export function attachExportMenu(
  trigger: HTMLButtonElement,
  menu: HTMLElement,
  onSelect: (format: ExportFormat) => void,
): void {
  const items = formats.map(([format, label]) => {
    const item = document.createElement('button');
    item.type = 'button';
    item.setAttribute('role', 'menuitem');
    item.tabIndex = -1;
    const extension = document.createElement('span');
    extension.textContent = `.${format}`;
    item.append(label, extension);
    item.addEventListener('click', () => {
      close();
      onSelect(format);
    });
    menu.append(item);
    return item;
  });

  function close(): void {
    menu.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
  }

  function open(index = 0): void {
    menu.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
    items.at(index)?.focus();
  }

  trigger.addEventListener('click', () => (menu.hidden ? open() : close()));
  trigger.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      open(event.key === 'ArrowUp' ? -1 : 0);
    }
  });

  menu.addEventListener('keydown', (event) => {
    const index = items.findIndex((item) => item === document.activeElement);
    switch (event.key) {
      case 'ArrowDown':
        items.at((index + 1) % items.length)?.focus();
        break;
      case 'ArrowUp':
        items.at(index - 1)?.focus();
        break;
      case 'Home':
        items.at(0)?.focus();
        break;
      case 'End':
        items.at(-1)?.focus();
        break;
      case 'Tab':
      case 'Escape':
        close();
        trigger.focus();
        if (event.key === 'Tab') return;
        break;
      default:
        return;
    }
    event.preventDefault();
  });

  function dismissOutside(event: Event): void {
    if (menu.hidden || !(event.target instanceof Node)) return;
    if (!trigger.contains(event.target) && !menu.contains(event.target)) close();
  }

  document.addEventListener('pointerdown', dismissOutside);
  document.addEventListener('focusin', dismissOutside);
}
