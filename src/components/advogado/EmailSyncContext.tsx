'use client';

import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import PreLawsuitEmailSyncModal from '@/components/advogado/PreLawsuitEmailSyncModal';
import type { ClientFolder } from '@/lib/types';

export const CLIENT_FOLDER_UPDATED_EVENT = 'ts-client-folder-updated';

interface OpenEmailSyncArgs {
  clientName: string;
  folder: ClientFolder | null;
}

interface EmailSyncContextValue {
  openEmailSync: (args: OpenEmailSyncArgs) => void;
}

const EmailSyncContext = createContext<EmailSyncContextValue | null>(null);

export function useEmailSync(): EmailSyncContextValue {
  const ctx = useContext(EmailSyncContext);
  if (!ctx) {
    return {
      openEmailSync: () => {},
    };
  }
  return ctx;
}

export function EmailSyncProvider({ children }: { children: ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);
  const [sessionKey, setSessionKey] = useState(0);
  const [clientName, setClientName] = useState('COSTA & FONSECA');
  const [folder, setFolder] = useState<ClientFolder | null>(null);

  const openEmailSync = useCallback((args: OpenEmailSyncArgs) => {
    setClientName(args.clientName || 'COSTA & FONSECA');
    setFolder(args.folder);
    setIsOpen((wasOpen) => {
      if (!wasOpen) setSessionKey((k) => k + 1);
      return true;
    });
  }, []);

  const handleFolderUpdated = useCallback(async (updated: ClientFolder) => {
    setFolder(updated);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent<ClientFolder>(CLIENT_FOLDER_UPDATED_EVENT, { detail: updated })
      );
    }
  }, []);

  const handleEnsureFolder = useCallback(async () => folder, [folder]);

  return (
    <EmailSyncContext.Provider value={{ openEmailSync }}>
      {children}
      {isOpen && (
        <PreLawsuitEmailSyncModal
          key={sessionKey}
          clientName={clientName}
          folder={folder}
          onClose={() => setIsOpen(false)}
          onEnsureFolder={handleEnsureFolder}
          onFolderUpdated={handleFolderUpdated}
        />
      )}
    </EmailSyncContext.Provider>
  );
}
