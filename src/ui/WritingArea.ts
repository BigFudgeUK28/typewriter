import { isTyping, nextDraft } from '../core/InputRules';

export function attachWritingArea(
  area: HTMLTextAreaElement,
  onAccepted: (text: string) => void,
): () => void {
  const listeners = new AbortController();
  const options = { signal: listeners.signal };
  let committed = area.value;
  let composing = false;

  function moveToEnd(): void {
    if (composing) return;

    const end = area.value.length;

    if (area.selectionStart !== end || area.selectionEnd !== end) {
      area.setSelectionRange(end, end);
    }
  }

  function settle(inputType: string): void {
    const next =
      area.disabled || area.readOnly
        ? committed
        : nextDraft(committed, area.value, inputType);

    if (area.value !== next) {
      area.value = next;
    }

    moveToEnd();
    if (next !== committed) {
      committed = next;
      area.scrollTop = area.scrollHeight;
      onAccepted(committed);
    }
  }

  // Keyboards can replace their own provisional text before committing a character.
  function isPreview(inputType: string): boolean {
    return (
      composing &&
      (isTyping(inputType) ||
        inputType === 'insertCompositionText' ||
        inputType === 'deleteCompositionText')
    );
  }

  for (const type of ['paste', 'cut', 'drop', 'dragover', 'dragstart']) {
    area.addEventListener(type, (event) => event.preventDefault(), options);
  }

  area.addEventListener('focus', moveToEnd, options);
  area.addEventListener('click', moveToEnd, options);
  area.addEventListener('selectionchange', moveToEnd, options);

  function beforeInput(event: InputEvent): void {
    if (isPreview(event.inputType)) return;

    if (!isTyping(event.inputType)) {
      event.preventDefault();
      return;
    }

    moveToEnd();
  }

  function handleInput(event: InputEvent): void {
    if (isPreview(event.inputType)) return;

    // Some browser changes cannot be cancelled in beforeinput.
    composing = false;
    settle(event.inputType);
  }

  function startComposition(): void {
    moveToEnd();
    composing = true;
  }

  function endComposition(event: CompositionEvent): void {
    if (!composing) return;

    composing = false;
    settle(event.data ? 'insertFromComposition' : 'cancel');
  }

  area.addEventListener('beforeinput', beforeInput, options);
  area.addEventListener('input', handleInput, options);
  area.addEventListener('compositionstart', startComposition, options);
  area.addEventListener('compositionend', endComposition, options);

  moveToEnd();
  area.scrollTop = area.scrollHeight;

  return () => {
    if (listeners.signal.aborted) return;
    listeners.abort();
    if (area.value !== committed) area.value = committed;
  };
}
