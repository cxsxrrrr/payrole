import { ClerkProvider } from '@clerk/react';
import App from './App.jsx';
import ToastProvider from './components/ToastProvider.jsx';
import { clerkDarkTheme, clerkTheme } from './clerkTheme';
import { useTheme } from './theme';

export default function Root() {
  const { theme } = useTheme();
  return (
    <ClerkProvider afterSignOutUrl="/" appearance={theme === 'dark' ? clerkDarkTheme : clerkTheme}>
      <ToastProvider>
        <App />
      </ToastProvider>
    </ClerkProvider>
  );
}
