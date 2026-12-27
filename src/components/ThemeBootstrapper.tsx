'use client';

import { useEffect } from 'react';
import {
  APPEARANCE_STORAGE_KEY,
  applyAppearanceToDocument,
  loadAppearanceSettings,
} from '@/lib/appearanceTheme';

export default function ThemeBootstrapper() {
  useEffect(() => {
    const sync = () => {
      const current = loadAppearanceSettings();
      applyAppearanceToDocument(current);
    };

    sync();

    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    const onMediaChange = () => {
      const current = loadAppearanceSettings();
      if (current.mode === 'system') {
        applyAppearanceToDocument(current);
      }
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === APPEARANCE_STORAGE_KEY) sync();
    };

    mq?.addEventListener?.('change', onMediaChange);
    window.addEventListener('storage', onStorage);
    return () => {
      mq?.removeEventListener?.('change', onMediaChange);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  return null;
}
