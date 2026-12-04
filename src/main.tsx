import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { watchSignOut } from './lib/signed-out';
import { createAppRouter } from './router';

const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 5_000 } } });
const router = createAppRouter(queryClient);

watchSignOut();

const root = document.getElementById('root');
if (!root) throw new Error('The page has no #root element');

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
