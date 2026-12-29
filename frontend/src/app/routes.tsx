import { useEffect } from "react";
import { Link, Route, Routes } from "react-router-dom";
import { useCompanyQuery, useLiveUpdates } from "../api/hooks";
import { AppShell } from "../components/AppShell";
import { Empty, Loading } from "../components/bits";
import { Toast } from "../components/Toast";
import { useCurrentFile } from "../lib/currentFile";
import { Agents } from "../pages/Agents";
import { Approvals } from "../pages/Approvals";
import { Ask } from "../pages/Ask";
import { Boardroom } from "../pages/Boardroom";
import { Calls } from "../pages/Calls";
import { Dashboard } from "../pages/Dashboard";
import { DocumentPage, Documents } from "../pages/Documents";
import { InvestorRoom } from "../pages/InvestorRoom";
import { Onboarding } from "../pages/Onboarding";
import { PitchKitPage } from "../pages/PitchKit";
import { Schemes } from "../pages/Schemes";
import { Knowledge } from "../pages/Knowledge";

export function AppRoutes() {
  const { id, open } = useCurrentFile();
  const { data: company, error, isPending, refetch } = useCompanyQuery();
  useLiveUpdates(company ? company.id : null);
  const status = (error as { status?: number } | null)?.status;

  useEffect(() => {
    if (status === 404) open(null); // the file was deleted on the server
  }, [status, open]);

  let page;
  if (id === null || status === 404) page = <Routes><Route path="*" element={<Onboarding />} /></Routes>;
  else if (error) {
    page = (
      <main className="mx-auto max-w-[640px] px-5 py-20">
        <Empty title="The OneFold server is not answering">
          <p>Start it from the project folder with <code className="font-semibold">make dev</code>, then try again.</p>
          <button className="btn btn-primary mt-5 font-ui text-15" onClick={() => refetch()}>Try again</button>
        </Empty>
      </main>
    );
  } else if (isPending || !company) page = <main className="px-10"><Loading /></main>;
  else {
    page = (
      <Routes>
        <Route element={<AppShell company={company} />}>
          <Route index element={<Dashboard />} />
          <Route path="boardroom" element={<Boardroom />} />
          <Route path="agents" element={<Agents />} />
          <Route path="approvals" element={<Approvals />} />
          <Route path="documents" element={<Documents />} />
          <Route path="documents/:id" element={<DocumentPage />} />
          <Route path="pitch-kit" element={<PitchKitPage />} />
          <Route path="schemes" element={<Schemes />} />
          <Route path="knowledge" element={<Knowledge />} />
          <Route path="investor-room" element={<InvestorRoom />} />
          <Route path="ask" element={<Ask />} />
          <Route path="calls" element={<Calls />} />
          <Route path="*" element={<Empty title="This page is not in the file"><Link className="link" to="/">Go to the dashboard</Link></Empty>} />
        </Route>
      </Routes>
    );
  }
  return <>{page}<Toast /></>;
}
