import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { api } from "../api/client";
import { useAction, useOutputs, useServer } from "../api/hooks";
import { useAuth } from "../app/AuthGate";
import { useCurrentFile } from "../lib/currentFile";
import type { Company } from "../api/types";
import { useUi } from "../lib/ui";
import { cleanInput, CompanyFields } from "./CompanyFields";
import { Dialog } from "./Dialog";
import { Icon, type IconName } from "./Icon";
import { Logo } from "./Brand";
import { CallLayer } from "./CallLayer";

const PAGES: [string, string, IconName][] = [
  ["/", "Dashboard", "dashboard"], ["/boardroom", "Boardroom", "boardroom"], ["/agents", "Agents", "network"], ["/approvals", "Approvals", "approvals"],
  ["/documents", "Documents", "documents"], ["/pitch-kit", "Pitch kit", "pitch"], ["/schemes", "Schemes", "schemes"], ["/knowledge", "Knowledge", "search"],
  ["/investor-room", "Investor room", "investor"], ["/ask", "Ask", "ask"], ["/calls", "Calls", "phone"],
];

function Navigation({ onGo, onNewFile, mode }: { onGo?: () => void; onNewFile: () => void; mode: Company["mode"] }) {
  const pending = useOutputs().filter((o) => o.approval === "pending").length;
  const server = useServer();
  return (
    <>
      <nav aria-label="Company file" className="grid gap-1">
        {PAGES.map(([to, label, icon]) => (
          <NavLink key={to} to={to} end={to === "/"} onClick={onGo} className="nav-item">
            <Icon name={icon} />
            <span className="flex-1">{label}</span>
            {to === "/approvals" && pending > 0 && (
              <span className="min-w-6 rounded-full bg-stamp px-2 text-center text-13 leading-6 text-sheet">{pending}<span className="sr-only"> waiting</span></span>
            )}
          </NavLink>
        ))}
      </nav>
      <div className="mt-7 border-t border-on-frame/30 px-3.5 pt-5 text-13">
        <p className="flex items-center gap-2 font-semibold"><span aria-hidden="true" className={`size-2.5 rounded-full ${mode === "ai" ? "bg-seal" : "bg-on-frame/40"}`} />{mode === "ai" ? "AI mode" : "Template mode"}</p>
        <p className="mt-1">{mode === "ai"
          ? <>Departments write with {server?.models ? <span className="break-all font-semibold">{server.models.chat.split("/").pop()}</span> : "NVIDIA’s models"}{server?.demo_mode ? ", replaying saved answers" : ""}.</>
          : "Documents are drafts filled with your details. Add an NVIDIA key to .env for AI-written ones."}</p>
        <button className="link mt-2 min-h-9" onClick={onNewFile}>Start a new file</button>
        <SignOut />
      </div>
    </>
  );
}

/** Shown only when sign-in is on (LOGIN_EMAIL in .env). */
function SignOut() {
  const auth = useAuth();
  const client = useQueryClient();
  if (!auth?.auth_required || !auth.signed_in) return null;
  return (
    <p className="mt-1">
      <span className="block truncate" title={auth.email ?? undefined}>Signed in as {auth.email}</span>
      <button className="link min-h-9" onClick={async () => {
        await api.signOut().catch(() => undefined);
        client.setQueryData(["auth"], { auth_required: true, signed_in: false, email: null }); // the gate watches this
        client.removeQueries({ predicate: (q) => q.queryKey[0] !== "auth" }); // nothing from this session stays
      }}>Sign out</button>
    </p>
  );
}

function HealthRing({ overall }: { overall: number }) {
  const color = overall >= 75 ? "var(--seal)" : overall >= 40 ? "var(--brass)" : "var(--stamp)";
  return (
    <svg width="44" height="44" viewBox="0 0 44 44" aria-hidden="true" className="shrink-0">
      <circle cx="22" cy="22" r="18" fill="var(--sheet)" stroke="color-mix(in srgb, var(--on-frame) 14%, transparent)" strokeWidth="4" />
      {overall > 0 && <circle cx="22" cy="22" r="18" fill="none" stroke={color} strokeWidth="4" strokeLinecap="round" pathLength="100"
        strokeDasharray={`${Math.max(overall, 2)} 100`} transform="rotate(-90 22 22)" />}
      <text x="22" y="26.5" textAnchor="middle" fontSize="13" fontWeight="700" fill="var(--ink)">{overall}</text>
    </svg>
  );
}

function SideLogo({ onGo }: { onGo?: () => void }) {
  return <Link to="/" onClick={onGo} aria-label="OneFold, go to the dashboard" className="mb-6 inline-flex min-h-14 items-center px-2"><Logo size={36} tone="inherit" /></Link>;
}

/** Foot of the side bar: whose company this is and how healthy it is. */
function CompanyCard({ company, onEdit, onGo }: { company: Company; onEdit: () => void; onGo?: () => void }) {
  return (
    <div className="mt-6 px-1">
      <div className="rounded-[10px] bg-on-frame/10 p-3">
        <button className="group flex w-full items-start justify-between gap-2 text-left" onClick={onEdit}>
          <span className="min-w-0"><span className="block truncate text-17 font-semibold group-hover:underline group-hover:underline-offset-4">{company.name}</span>
            <span className="block truncate text-13">{company.founder_name}, {company.city}</span></span>
          <span className="mt-1"><Icon name="edit" size={16} /></span>
          <span className="sr-only">Change company details</span>
        </button>
        <Link to="/" onClick={onGo} className="mt-3 flex items-center gap-2.5 border-t border-on-frame/20 pt-3">
          <HealthRing overall={company.health.overall} />
          <span className="text-13 leading-tight"><span className="block font-semibold">Company health</span>out of 100</span>
        </Link>
      </div>
    </div>
  );
}

function EditCompany({ company, onClose }: { company: Company; onClose: () => void }) {
  const { name, founder_name, idea, sector, city, state, team_size, budget_inr } = company;
  const [input, setInput] = useState({ name, founder_name, idea, sector, city, state, team_size, budget_inr });
  const save = useAction(api.updateCompany);
  const notify = useUi((s) => s.notify);
  return (
    <form onSubmit={async (e) => {
      e.preventDefault();
      if (!input.idea.trim()) return notify("Describe your idea in one line first.");
      await save.run(company.id, cleanInput(input));
      onClose();
      notify("Company details saved.");
    }}>
      <p className="mb-5 text-soft">New documents use these details. Documents already in the file keep their text.</p>
      <CompanyFields input={input} onChange={setInput} lockSector />
      <div className="mt-6 flex gap-3"><button className="btn btn-primary" disabled={save.busy}>Save details</button><button type="button" className="btn" onClick={onClose}>Cancel</button></div>
    </form>
  );
}

export function AppShell({ company }: { company: Company }) {
  const menu = useRef<HTMLDialogElement>(null);
  const [dialog, setDialog] = useState<"company" | "new" | null>(null);
  const queries = useQueryClient();
  const notify = useUi((s) => s.notify);
  const openFile = useCurrentFile((s) => s.open);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const page = PAGES.find(([to]) => to !== "/" && pathname.startsWith(to))?.[1] ?? "Dashboard";
  // The Agents board uses the whole width of the page; reading pages keep a comfortable column.
  const wide = pathname.startsWith("/agents");
  const dashboard = pathname === "/";

  useEffect(() => {
    window.scrollTo(0, 0);
    document.title = `${page}, ${company.name} | OneFold`;
  }, [pathname, page, company.name]);

  const askNew = () => { menu.current?.close(); setDialog("new"); };

  return (
    <div className="max-lg:pb-20">
      <a href="#main" className="btn btn-primary no-print absolute left-2 top-2 z-20 -translate-y-20 focus:translate-y-0">Skip to content</a>
      <div className="shell lg:grid lg:grid-cols-[232px_minmax(0,1fr)]">
        <aside className="on-frame no-print sticky top-0 flex h-dvh flex-col self-start overflow-y-auto px-3 py-5 max-lg:hidden">
          <SideLogo />
          <Navigation onNewFile={askNew} mode={company.mode} />
          <div className="mt-auto"><CompanyCard company={company} onEdit={() => setDialog("company")} /></div>
        </aside>
        <div className="px-4 pb-20 pt-5 sm:px-10">
          {/* Phones have no side bar, so the logo and health sit above the stages. */}
          <div className="no-print mb-4 flex items-center justify-between gap-3 lg:hidden">
            <Link to="/" aria-label="OneFold, go to the dashboard"><Logo size={30} /></Link>
            <button className="flex min-h-11 items-center gap-2 font-semibold" onClick={() => setDialog("company")}>
              <span className="max-w-[40vw] truncate">{company.name}</span><span className="text-soft">{company.health.overall}</span>
            </button>
          </div>
          <main id="main" className={wide ? "pt-5" : dashboard ? "max-w-[1600px] pt-5" : pathname.startsWith("/boardroom") ? "max-w-[1180px] pt-5" : "max-w-[1080px] pt-5"}><Outlet context={company} /></main>
          <CallLayer company={company} />
        </div>
      </div>
      <div className="no-print fixed inset-x-0 bottom-0 z-10 border-t border-rule bg-sheet p-2.5 lg:hidden">
        <button className="btn w-full justify-between" aria-haspopup="dialog" onClick={() => menu.current?.showModal()}>{page} <span className="text-soft">All pages</span></button>
      </div>
      <dialog ref={menu} className="bottom-sheet on-frame" aria-label="Company file pages" onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}>
        <SideLogo onGo={() => menu.current?.close()} />
        <Navigation onGo={() => menu.current?.close()} onNewFile={askNew} mode={company.mode} />
        <CompanyCard company={company} onEdit={() => { menu.current?.close(); setDialog("company"); }} onGo={() => menu.current?.close()} />
        <button className="btn mt-4 w-full" onClick={() => menu.current?.close()}>Close</button>
      </dialog>
      <Dialog open={dialog === "company"} onClose={() => setDialog(null)} title="Company details"><EditCompany company={company} onClose={() => setDialog(null)} /></Dialog>
      <Dialog open={dialog === "new"} onClose={() => setDialog(null)} title="Start a new file?">
        <p className="font-doc text-17">This deletes {company.name} and all its documents from the server. You cannot undo it. Download the file from Documents first if you want to keep it.</p>
        <div className="mt-6 flex flex-wrap gap-3">
          <button className="btn btn-stamp" onClick={async () => {
            try {
              await api.deleteCompany(company.id);
            } catch (error) {
              return notify(error instanceof Error ? error.message : "The file could not be deleted. Try again.");
            }
            openFile(null);
            queries.clear();
            navigate("/");
          }}>Delete and start again</button>
          <button className="btn" onClick={() => setDialog(null)}>Keep this file</button>
        </div>
      </Dialog>
    </div>
  );
}
