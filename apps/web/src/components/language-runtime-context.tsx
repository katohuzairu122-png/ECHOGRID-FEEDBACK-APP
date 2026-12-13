'use client';

import { createContext, useContext } from 'react';

const LanguageRuntimeContext = createContext(false);
export const useLanguagePreview = () => useContext(LanguageRuntimeContext);

export function LanguagePreviewProvider({ enabled, children }: { enabled: boolean; children: React.ReactNode }) {
  return <LanguageRuntimeContext.Provider value={enabled}>{children}</LanguageRuntimeContext.Provider>;
}
