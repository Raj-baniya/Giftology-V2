import { useEffect } from 'react';

interface SavedBodyStyles {
  position: string;
  top: string;
  left: string;
  right: string;
  width: string;
  overflow: string;
  touchAction: string;
}

let activeLockCount = 0;
let savedScrollY = 0;
let savedStyles: SavedBodyStyles | null = null;

function acquireLock(): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return;
  }

  if (activeLockCount === 0) {
    const { body } = document;
    savedScrollY = window.scrollY;
    savedStyles = {
      position: body.style.position,
      top: body.style.top,
      left: body.style.left,
      right: body.style.right,
      width: body.style.width,
      overflow: body.style.overflow,
      touchAction: body.style.touchAction,
    };

    body.style.position = 'fixed';
    body.style.top = `-${savedScrollY}px`;
    body.style.left = '0';
    body.style.right = '0';
    body.style.width = '100%';
    body.style.overflow = 'hidden';
    body.style.touchAction = 'none';
  }

  activeLockCount += 1;
}

function releaseLock(): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return;
  }

  if (activeLockCount <= 0) {
    activeLockCount = 0;
    return;
  }

  activeLockCount -= 1;

  if (activeLockCount === 0 && savedStyles) {
    const { body } = document;
    body.style.position = savedStyles.position;
    body.style.top = savedStyles.top;
    body.style.left = savedStyles.left;
    body.style.right = savedStyles.right;
    body.style.width = savedStyles.width;
    body.style.overflow = savedStyles.overflow;
    body.style.touchAction = savedStyles.touchAction;

    const restoreY = savedScrollY;
    savedStyles = null;
    savedScrollY = 0;
    window.scrollTo(0, restoreY);
  }
}

/**
 * Locks document body scroll cleanly for iOS Safari without scroll-position drift.
 * Supports nested overlays via a module-level reference count.
 */
export function useBodyScrollLock(isLocked: boolean): void {
  useEffect(() => {
    if (!isLocked) {
      return;
    }

    acquireLock();
    return () => {
      releaseLock();
    };
  }, [isLocked]);
}
