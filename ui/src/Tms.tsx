import { Route, Routes } from 'react-router-dom';
import { ItemsPage } from './items/ItemsPage.tsx';

/** The page module web renders under `/tms/*` (loaded as `tms_ui/tms`). */
export const Tms = () => (
  <Routes>
    <Route index element={<ItemsPage />} />
  </Routes>
);
