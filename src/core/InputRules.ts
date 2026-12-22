export function isTyping(inputType: string): boolean {
  return (
    inputType === 'insertText' ||
    inputType === 'insertFromComposition' ||
    inputType === 'insertLineBreak' ||
    inputType === 'insertParagraph'
  );
}

export function nextDraft(current: string, candidate: string, inputType: string): string {
  if (!isTyping(inputType) || !candidate.startsWith(current)) {
    return current;
  }

  return candidate;
}
