/// <reference types="vite/client" />

declare module 'virtual:svg-icons-register';

declare module 'virtual:svg-icons-names' {
  const ids: string[];
  export default ids;
}

interface Window {
  voexTabs?: {
    openDocument(href: string): void;
    closeDocument(): void;
  };
}
