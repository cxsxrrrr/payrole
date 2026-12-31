export const pageLoaders = {
  '/': () => import('./pages/Dashboard'),
  '/transactions': () => import('./pages/Transactions'),
  '/services': () => import('./pages/Services'),
  '/exchanges': () => import('./pages/Exchanges'),
  '/payments': () => import('./pages/Payments'),
  '/reminders': () => import('./pages/Reminders'),
  '/accounts': () => import('./pages/Accounts'),
  '/calendar': () => import('./pages/Calendar'),
  '/splits': () => import('./pages/Splits'),
  '/savings': () => import('./pages/Savings'),
  '/recurring': () => import('./pages/Recurring'),
};

export function prefetchPage(path) {
  const loader = pageLoaders[path];
  if (loader) loader().catch(() => {});
}

export function prefetchAllPages() {
  Object.values(pageLoaders).forEach((loader) => {
    loader().catch(() => {});
  });
}
