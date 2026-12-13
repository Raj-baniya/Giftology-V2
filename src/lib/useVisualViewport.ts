import { useEffect, useState } from 'react';

interface VisualViewportState {
  keyboardOffset: number;
  viewportHeight: number;
}

function readVisualViewport(): VisualViewportState {
  if (typeof window === 'undefined') {
    return { keyboardOffset: 0, viewportHeight: 0 };
  }

  const vv = window.visualViewport;
  if (!vv) {
    return {
      keyboardOffset: 0,
      viewportHeight: Math.round(window.innerHeight),
    };
  }

  const keyboardOffset = Math.max(
    0,
    Math.round(window.innerHeight - vv.height - vv.offsetTop),
  );

  return {
    keyboardOffset,
    viewportHeight: Math.round(vv.height),
  };
}

/**
 * Tracks iOS Safari / mobile visual viewport dimensions and software keyboard inset.
 */
export function useVisualViewport(): { keyboardOffset: number; viewportHeight: number } {
  const [state, setState] = useState<VisualViewportState>(() => readVisualViewport());

  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }

    const update = () => {
      const next = readVisualViewport();
      setState((prev) =>
        prev.keyboardOffset === next.keyboardOffset &&
        prev.viewportHeight === next.viewportHeight
          ? prev
          : next,
      );
    };

    update();

    const vv = window.visualViewport;
    if (vv) {
      vv.addEventListener('resize', update);
      vv.addEventListener('scroll', update);
    }
    window.addEventListener('resize', update);

    return () => {
      if (vv) {
        vv.removeEventListener('resize', update);
        vv.removeEventListener('scroll', update);
      }
      window.removeEventListener('resize', update);
    };
  }, []);

  return state;
}
