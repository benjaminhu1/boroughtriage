import { lazy, Suspense } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { AppShell } from "./components/layout/AppShell";
import Inbox from "./pages/Inbox";

// The inbox is the landing view; other pages load on first visit
// (Analytics carries the charting library, the Lab carries the evaluation set).
const NewRequest = lazy(() => import("./pages/NewRequest"));
const WorkOrders = lazy(() => import("./pages/WorkOrders"));
const Analytics = lazy(() => import("./pages/Analytics"));
const ClassificationLab = lazy(() => import("./pages/ClassificationLab"));
const NotFound = lazy(() => import("./pages/NotFound"));

function PageLoading() {
  return (
    <p className="px-6 py-10 text-[13px] text-muted" role="status">
      Loading…
    </p>
  );
}

export default function App() {
  return (
    <AppShell>
      <Suspense fallback={<PageLoading />}>
        <Routes>
          <Route path="/" element={<Navigate to="/inbox" replace />} />
          <Route path="/inbox" element={<Inbox />} />
          <Route path="/inbox/:requestId" element={<Inbox />} />
          <Route path="/new" element={<NewRequest />} />
          <Route path="/work-orders" element={<WorkOrders />} />
          <Route path="/analytics" element={<Analytics />} />
          <Route path="/lab" element={<ClassificationLab />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
    </AppShell>
  );
}
