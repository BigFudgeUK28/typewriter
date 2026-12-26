import './styles/main.css';
import { createAutosave, type SaveState } from './core/Autosave';
import type { DraftStore } from './platform/DraftStore';
import { runWritingSession } from './platform/WritingSession';
import { downloadDraft } from './platform/Export';
import { InvalidXmlTextError } from './platform/OfficeDocuments';
import { attachExportMenu } from './ui/ExportMenu';
import { attachWritingArea } from './ui/WritingArea';

function element<T extends HTMLElement>(id: string, type: new () => T): T {
  const node = document.getElementById(id);
  if (!(node instanceof type)) throw new Error(`Missing or invalid #${id}`);
  return node;
}

const area = element('draft', HTMLTextAreaElement);
const status = element('save-status', HTMLSpanElement);
const label = element('save-label', HTMLSpanElement);
const notice = element('notice', HTMLSpanElement);
const retry = element('retry', HTMLButtonElement);
const exportButton = element('export', HTMLButtonElement);
const exportMenu = element('export-menu', HTMLDivElement);
const newButton = element('new-draft', HTMLButtonElement);
const dialog = element('confirm-new', HTMLDialogElement);
const cancel = element('cancel', HTMLButtonElement);
const confirm = element('clear', HTMLButtonElement);
const warning = element('warning', HTMLParagraphElement);
const normalWarning = warning.textContent;

function warnBeforeLeaving(event: BeforeUnloadEvent): void {
  event.preventDefault();
}

function start(store: DraftStore): void {
  let text = store.initial;
  let recovering = store.state !== 'verified';
  let clearing = false;
  let stopped = store.state === 'unavailable';
  let warningText = '';
  let savedTimer: number | undefined;
  let save = createAutosave(text, store.save, report);
  let detach: (() => void) | undefined;

  function updateButtons(): void {
    exportButton.disabled = !text || clearing;
    newButton.disabled = (!text && !recovering) || clearing || stopped;
    confirm.disabled = cancel.disabled = clearing;
  }

  function report(state: SaveState): void {
    window.clearTimeout(savedTimer);
    status.dataset.state = state;
    if (state === 'saved') {
      if (!clearing) window.removeEventListener('beforeunload', warnBeforeLeaving);
      // Delay the label, never the write, so it stays still during continuous typing.
      savedTimer = window.setTimeout(() => {
        label.textContent = 'Saved locally';
        status.removeAttribute('aria-busy');
      }, 450);
      return;
    }

    window.addEventListener('beforeunload', warnBeforeLeaving);
    if (state === 'saving') {
      status.setAttribute('aria-busy', 'true');
      label.textContent = 'Saving…';
      return;
    }

    // Preserve the unsaved version. Releasing the caret also allows emergency copying.
    stopped = true;
    clearing = false;
    detach?.();
    area.readOnly = true;
    store.close();
    dialog.close();
    updateButtons();
    warningText =
      state === 'conflict'
        ? 'The saved draft changed unexpectedly. Export or copy your text before reloading.'
        : 'Saving failed. Export or copy your text before reloading.';
    notice.textContent = warningText;
  }

  function accepted(next: string): void {
    text = next;
    if (!stopped) notice.textContent = '';
    updateButtons();
    void save(next);
  }

  function ready(): void {
    window.clearTimeout(savedTimer);
    window.removeEventListener('beforeunload', warnBeforeLeaving);
    area.value = text;
    area.readOnly = recovering;
    if (!recovering) detach = attachWritingArea(area, accepted);
    warningText = '';
    if (stopped) {
      warningText =
        'Could not check the saved draft. Export any visible text, then try again.';
      retry.hidden = false;
    } else if (recovering) {
      warningText = text
        ? 'Could not verify this saved draft. It is read-only. Export or copy it before starting a new draft.'
        : 'Could not verify the saved draft. No text could be recovered. Choose New draft to start over.';
    }
    notice.textContent = warningText;
    warning.textContent = recovering
      ? 'This permanently clears the unverified draft. Export any text you want to keep first.'
      : normalWarning;
    status.dataset.state = recovering ? 'unverified' : text ? 'saved' : 'ready';
    status.removeAttribute('aria-busy');
    label.textContent = recovering ? 'Read-only' : text ? 'Saved locally' : 'Autosave on';
    updateButtons();
    area.disabled = false;
    area.focus();
    area.scrollTop = area.scrollHeight;
  }

  attachExportMenu(exportButton, exportMenu, async (format) => {
    try {
      // Export the in-memory draft or recovery copy, never provisional typing.
      await downloadDraft(text, format);
      notice.textContent = warningText;
    } catch (error) {
      let message: string;
      if (error instanceof InvalidXmlTextError) {
        message =
          'This format cannot store every character. Export as plain text to keep them all.';
      } else {
        message =
          stopped || recovering
            ? 'Export failed. Select and copy your text before reloading.'
            : 'Export failed. Check your save location and try again.';
      }
      notice.textContent = [warningText, message].filter(Boolean).join(' ');
    }
    area.focus();
  });

  newButton.addEventListener('click', () => dialog.showModal());
  cancel.addEventListener('click', () => dialog.close());
  dialog.addEventListener('cancel', (event) => {
    if (clearing) event.preventDefault();
  });
  dialog.addEventListener('close', () => area.focus());

  confirm.addEventListener('click', async () => {
    if (clearing || stopped) return;
    clearing = true;
    updateButtons();
    window.addEventListener('beforeunload', warnBeforeLeaving);

    // Never erase the on-screen text until both the pending save and clear succeed.
    await save(text);
    if (stopped) return;
    try {
      if (!(await store.clear(text))) {
        report('conflict');
        return;
      }
    } catch {
      report('failed');
      return;
    }

    detach?.();
    text = '';
    recovering = false;
    save = createAutosave(text, store.save, report);
    clearing = false;
    dialog.close();
    ready();
  });

  ready();
}

function unavailable(message: string): void {
  area.disabled = true;
  status.dataset.state = 'failed';
  notice.textContent = message;
  retry.hidden = false;
}

// A page restored from history has released its lock. Start from storage again
// before accepting input or offering an export from that old window.
window.addEventListener('pagehide', () => {
  document.body.inert = true;
});
window.addEventListener('pageshow', (event) => {
  if (event.persisted) window.location.reload();
});
retry.addEventListener('click', () => window.location.reload());
runWritingSession(start)
  .then((result) => {
    if (result === 'busy') {
      unavailable(
        'Typewriter is open in another window or tab. Close it, then try again.',
      );
    } else if (result === 'unsupported') {
      unavailable(
        'This browser cannot protect your draft here. Use an up-to-date browser on HTTPS or localhost.',
      );
    }
  })
  .catch(() => {
    unavailable('Could not open your draft. Check browser storage or close other tabs.');
  });
