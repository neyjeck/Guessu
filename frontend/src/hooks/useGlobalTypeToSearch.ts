import { RefObject, useEffect } from 'react';

export interface UseGlobalTypeToSearchOptions {
  enabled: boolean;
}

function isEditableElement(el: Element | null): boolean {
  if (!el) return false;
  const tag = el.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
    return true;
  }
  if ((el as HTMLElement).isContentEditable) {
    return true;
  }
  return Boolean(el.closest('[contenteditable="true"]'));
}

function isInteractiveButtonOrLink(el: Element | null): boolean {
  if (!el) return false;
  const tag = el.tagName;
  if (tag === 'BUTTON' || tag === 'A') return true;
  const role = el.getAttribute('role');
  return role === 'button' || role === 'tab' || role === 'menuitem';
}

function isTouchOnlyDevice(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(pointer: coarse) and (hover: none)').matches;
}

/**
 * Listens globally on `window` `keydown` during active gameplay rounds and
 * immediately focuses `inputRef.current` on printable characters or `Backspace`,
 * letting the first keystroke flow naturally into the anime search input without
 * needing to click it first.
 *
 * Automatically ignores modifier shortcuts (Ctrl/Meta/Alt), already-focused form
 * inputs, open modal dialogs, pure mobile touch devices, and accessibility keys
 * (`Escape`, `Tab`, `Space` on focused buttons).
 */
export function useGlobalTypeToSearch(
  inputRef: RefObject<HTMLInputElement | null>,
  options: UseGlobalTypeToSearchOptions,
): void {
  const { enabled } = options;

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') {
      return;
    }

    if (isTouchOnlyDevice()) {
      return;
    }

    const handleWindowKeyDown = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        event.isComposing
      ) {
        return;
      }

      const input = inputRef.current;
      if (!input || input.disabled) {
        return;
      }

      // Skip if the view is hidden (e.g. inactive tab kept mounted via display:none)
      if (input.offsetParent === null) {
        return;
      }

      // Never steal focus when any modal/dialog overlay is open
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) {
        return;
      }

      const activeEl = document.activeElement;
      if (activeEl === input || isEditableElement(activeEl)) {
        return;
      }

      const isBackspace = event.key === 'Backspace';
      const isSinglePrintable = event.key.length === 1;

      if (!isBackspace && !isSinglePrintable) {
        return;
      }

      // Do not hijack Space when a button/link/tab is focused or when starting from an empty query
      if (event.key === ' ') {
        if (
          isInteractiveButtonOrLink(activeEl) ||
          input.value.trim().length === 0
        ) {
          return;
        }
      }

      // Focus synchronously without preventDefault so the browser inserts the
      // keystroke directly into the input without losing the first character.
      input.focus({ preventScroll: true });
      try {
        const len = input.value.length;
        input.setSelectionRange(len, len);
      } catch {
        // Ignore selection range errors on unsupported input types
      }
    };

    window.addEventListener('keydown', handleWindowKeyDown);
    return () => {
      window.removeEventListener('keydown', handleWindowKeyDown);
    };
  }, [enabled, inputRef]);
}
