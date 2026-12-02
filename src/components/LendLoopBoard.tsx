'use client';

import { Show, SignInButton, UserButton } from '@clerk/nextjs';
import { useMutation, useQuery } from 'convex/react';
import { CheckCircle2, Hammer, ShieldCheck, Wrench } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import { formatAutomationActivity } from '@convex/security';
import {
  TOOL_CATEGORIES,
  TOOL_CONDITIONS,
  type LoanStatus,
  type ToolCategory,
  type ToolCondition,
} from '@/lib/domain';
import { useBackendConfigured } from './Providers';

type DashboardTab =
  | 'browse'
  | 'my-listings'
  | 'my-requests'
  | 'incoming'
  | 'new-tool'
  | 'admin';

function statusBadgeClass(status: LoanStatus): string {
  switch (status) {
    case 'approved':
      return 'badge badge-ok';
    case 'pending':
      return 'badge badge-warn';
    case 'declined':
      return 'badge badge-danger';
    default:
      return 'badge';
  }
}

function LoanActivityLine({
  summary,
  timestamp,
}: {
  summary?: string;
  timestamp?: number;
}) {
  const text = formatAutomationActivity(summary, timestamp);
  if (!text) return null;
  return <div className="meta-row">Automation: {text}</div>;
}

function PublicReadOnlyBoard() {
  const tools = useQuery(api.tools.listPublicAvailable);

  return (
    <section>
      <div className="hero-card">
        <div>
          <h2 className="card-title">Available neighborhood tools</h2>
          <p className="tagline">
            Public view shows tool names and categories only. Sign in to view descriptions, borrow, or list your own tools.
          </p>
        </div>
        <SignInButton mode="modal">
          <button type="button" className="btn btn-primary">
            Sign in to lend or borrow
          </button>
        </SignInButton>
      </div>

      {tools === undefined ? (
        <p className="tagline">Loading available tools...</p>
      ) : tools.length === 0 ? (
        <div className="card">
          <p className="tagline">No available tools listed yet. Sign in to list the first tool in your neighborhood.</p>
        </div>
      ) : (
        <div className="grid">
          {tools.map((tool) => (
            <article key={tool._id} className="card">
              <h3 className="card-title">{tool.name}</h3>
              <div className="meta-row">
                <span className="badge">{tool.category}</span>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

function AuthenticatedWorkspace() {
  const syncUser = useMutation(api.users.syncCurrentUser);
  const currentUser = useQuery(api.users.getCurrentUser);

  const [tab, setTab] = useState<DashboardTab>('browse');
  const [selectedCategory, setSelectedCategory] = useState<ToolCategory | 'all'>('all');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Borrow form state keyed per tool ID
  const [borrowToolId, setBorrowToolId] = useState<Id<'tools'> | null>(null);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  // New / edit tool state
  const [editingToolId, setEditingToolId] = useState<Id<'tools'> | null>(null);
  const [toolName, setToolName] = useState('');
  const [toolCategory, setToolCategory] = useState<ToolCategory>('power tools');
  const [toolCondition, setToolCondition] = useState<ToolCondition>('good');
  const [toolDescription, setToolDescription] = useState('');

  useEffect(() => {
    void syncUser().catch(() => {});
  }, [syncUser]);

  const boardTools = useQuery(
    api.tools.listAllForBoard,
    selectedCategory === 'all' ? {} : { category: selectedCategory }
  );
  const myListings = useQuery(api.tools.listMyListings);
  const myRequests = useQuery(api.loans.listMyRequests);
  const incomingRequests = useQuery(api.loans.listIncomingRequests);
  const allLoansAdmin = useQuery(
    api.loans.listAllLoansAdmin,
    currentUser?.role === 'admin' ? {} : 'skip'
  );
  const neighborsAdmin = useQuery(
    api.users.listNeighborsForAdmin,
    currentUser?.role === 'admin' ? {} : 'skip'
  );

  const createTool = useMutation(api.tools.createTool);
  const updateTool = useMutation(api.tools.updateTool);
  const deleteTool = useMutation(api.tools.deleteTool);
  const requestBorrow = useMutation(api.loans.requestBorrow);
  const decideRequest = useMutation(api.loans.decideRequest);
  const markReturned = useMutation(api.loans.markReturned);
  const setTrustedLender = useMutation(api.users.setTrustedLender);

  async function runAction(fn: () => Promise<unknown>) {
    setErrorMessage(null);
    try {
      await fn();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Action failed');
    }
  }

  async function handleToolSubmit(event: FormEvent) {
    event.preventDefault();
    await runAction(async () => {
      if (editingToolId) {
        await updateTool({
          toolId: editingToolId,
          name: toolName,
          category: toolCategory,
          condition: toolCondition,
          description: toolDescription,
        });
      } else {
        await createTool({
          name: toolName,
          category: toolCategory,
          condition: toolCondition,
          description: toolDescription,
        });
      }
      setEditingToolId(null);
      setToolName('');
      setToolDescription('');
      setTab('my-listings');
    });
  }

  async function handleBorrowSubmit(event: FormEvent, toolId: Id<'tools'>) {
    event.preventDefault();
    await runAction(async () => {
      await requestBorrow({ toolId, startDate, endDate });
      setBorrowToolId(null);
      setStartDate('');
      setEndDate('');
      setTab('my-requests');
    });
  }

  return (
    <section>
      <div className="tabs">
        <button
          type="button"
          className={`tab-btn ${tab === 'browse' ? 'active' : ''}`}
          onClick={() => setTab('browse')}
        >
          Browse Tools
        </button>
        <button
          type="button"
          className={`tab-btn ${tab === 'my-listings' ? 'active' : ''}`}
          onClick={() => setTab('my-listings')}
        >
          My Listings ({myListings?.length ?? 0})
        </button>
        <button
          type="button"
          className={`tab-btn ${tab === 'my-requests' ? 'active' : ''}`}
          onClick={() => setTab('my-requests')}
        >
          My Requests ({myRequests?.length ?? 0})
        </button>
        <button
          type="button"
          className={`tab-btn ${tab === 'incoming' ? 'active' : ''}`}
          onClick={() => setTab('incoming')}
        >
          Incoming Requests ({incomingRequests?.length ?? 0})
        </button>
        <button
          type="button"
          className={`tab-btn ${tab === 'new-tool' ? 'active' : ''}`}
          onClick={() => {
            setEditingToolId(null);
            setToolName('');
            setToolDescription('');
            setTab('new-tool');
          }}
        >
          + List a Tool
        </button>
        {currentUser?.role === 'admin' && (
          <button
            type="button"
            className={`tab-btn ${tab === 'admin' ? 'active' : ''}`}
            onClick={() => setTab('admin')}
          >
            Admin
          </button>
        )}
      </div>

      {errorMessage && (
        <div className="notice">
          <p className="error-text">{errorMessage}</p>
        </div>
      )}

      {tab === 'browse' && (
        <div>
          <div className="tabs">
            <button
              type="button"
              className={`tab-btn ${selectedCategory === 'all' ? 'active' : ''}`}
              onClick={() => setSelectedCategory('all')}
            >
              All Categories
            </button>
            {TOOL_CATEGORIES.map((category) => (
              <button
                key={category}
                type="button"
                className={`tab-btn ${selectedCategory === category ? 'active' : ''}`}
                onClick={() => setSelectedCategory(category)}
              >
                {category}
              </button>
            ))}
          </div>

          <div className="grid">
            {(boardTools ?? []).map((tool) => (
              <article key={tool._id} className="card">
                <div className="meta-row">
                  <span className="badge">{tool.category}</span>
                  <span className={tool.available ? 'badge badge-ok' : 'badge badge-warn'}>
                    {tool.available ? 'Available' : 'Currently Lent'}
                  </span>
                  {tool.ownerTrusted && (
                    <span className="badge badge-ok">
                      <ShieldCheck size={12} /> Trusted Lender
                    </span>
                  )}
                </div>
                <h3 className="card-title">{tool.name}</h3>
                <p className="tagline">{tool.description}</p>
                <div className="meta-row">
                  <span>Condition: {tool.condition}</span>
                  <span>·</span>
                  <span>Owner: {tool.ownerDisplayName}</span>
                </div>

                {borrowToolId === tool._id && !tool.isOwner && (
                  <form
                    className="field"
                    onSubmit={(e) => void handleBorrowSubmit(e, tool._id)}
                  >
                    <label className="field">
                      Start date
                      <input
                        type="date"
                        required
                        className="input"
                        value={startDate}
                        onChange={(e) => setStartDate(e.target.value)}
                      />
                    </label>
                    <label className="field">
                      End date
                      <input
                        type="date"
                        required
                        className="input"
                        value={endDate}
                        onChange={(e) => setEndDate(e.target.value)}
                      />
                    </label>
                    <div className="row-actions">
                      <button type="submit" className="btn btn-primary">
                        Send request
                      </button>
                      <button
                        type="button"
                        className="btn"
                        onClick={() => setBorrowToolId(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                )}

                <div className="row-actions">
                  {!tool.isOwner && borrowToolId !== tool._id && (
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={!tool.available}
                      onClick={() => setBorrowToolId(tool._id)}
                    >
                      Request to borrow
                    </button>
                  )}
                  {tool.canDelete && (
                    <button
                      type="button"
                      className="btn btn-danger"
                      onClick={() => void runAction(() => deleteTool({ toolId: tool._id }))}
                    >
                      Remove
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        </div>
      )}

      {tab === 'new-tool' && (
        <form className="form-panel" onSubmit={(e) => void handleToolSubmit(e)}>
          <h2 className="card-title">
            {editingToolId ? 'Edit tool listing' : 'List a tool for neighbors'}
          </h2>
          <label className="field">
            Tool name
            <input
              className="input"
              required
              maxLength={80}
              placeholder="e.g. DeWalt 20V Cordless Drill"
              value={toolName}
              onChange={(e) => setToolName(e.target.value)}
            />
          </label>
          <label className="field">
            Category
            <select
              className="select"
              value={toolCategory}
              onChange={(e) => setToolCategory(e.target.value as ToolCategory)}
            >
              {TOOL_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Condition
            <select
              className="select"
              value={toolCondition}
              onChange={(e) => setToolCondition(e.target.value as ToolCondition)}
            >
              {TOOL_CONDITIONS.map((cond) => (
                <option key={cond} value={cond}>
                  {cond}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Short description
            <textarea
              className="textarea"
              rows={3}
              required
              maxLength={280}
              placeholder="Battery included, ideal for drywall and wood projects."
              value={toolDescription}
              onChange={(e) => setToolDescription(e.target.value)}
            />
          </label>
          <div className="row-actions">
            <button type="submit" className="btn btn-primary">
              {editingToolId ? 'Save changes' : 'Publish listing'}
            </button>
          </div>
        </form>
      )}

      {tab === 'my-listings' && (
        <div className="grid">
          {(myListings ?? []).map((tool) => (
            <article key={tool._id} className="card">
              <div className="meta-row">
                <span className="badge">{tool.category}</span>
                <span className={tool.available ? 'badge badge-ok' : 'badge badge-warn'}>
                  {tool.available ? 'Available' : 'On Loan'}
                </span>
              </div>
              <h3 className="card-title">{tool.name}</h3>
              <p className="tagline">{tool.description}</p>
              <div className="row-actions">
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    setEditingToolId(tool._id);
                    setToolName(tool.name);
                    setToolCategory(tool.category);
                    setToolCondition(tool.condition);
                    setToolDescription(tool.description);
                    setTab('new-tool');
                  }}
                >
                  Edit
                </button>
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={() => void runAction(() => deleteTool({ toolId: tool._id }))}
                >
                  Delete
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {tab === 'my-requests' && (
        <div className="grid">
          {(myRequests ?? []).map((loan) => (
            <article key={loan._id} className="card">
              <div className="meta-row">
                <span className={statusBadgeClass(loan.status)}>{loan.status}</span>
                <span>
                  {loan.startDate} → {loan.endDate}
                </span>
              </div>
              <h3 className="card-title">{loan.toolName}</h3>
              <LoanActivityLine
                summary={loan.lastAutomationSummary}
                timestamp={loan.lastAutomationAt}
              />
              {loan.status === 'approved' && (
                <div className="row-actions">
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => void runAction(() => markReturned({ loanId: loan._id }))}
                  >
                    Mark as returned
                  </button>
                </div>
              )}
            </article>
          ))}
        </div>
      )}

      {tab === 'incoming' && (
        <div className="grid">
          {(incomingRequests ?? []).map((loan) => (
            <article key={loan._id} className="card">
              <div className="meta-row">
                <span className={statusBadgeClass(loan.status)}>{loan.status}</span>
                <span>Borrower: {loan.borrowerDisplayName}</span>
              </div>
              <h3 className="card-title">{loan.toolName}</h3>
              <div className="meta-row">
                Dates: {loan.startDate} → {loan.endDate}
              </div>
              <LoanActivityLine
                summary={loan.lastAutomationSummary}
                timestamp={loan.lastAutomationAt}
              />
              <div className="row-actions">
                {loan.status === 'pending' && (
                  <>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() =>
                        void runAction(() =>
                          decideRequest({ loanId: loan._id, decision: 'approved' })
                        )
                      }
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger"
                      onClick={() =>
                        void runAction(() =>
                          decideRequest({ loanId: loan._id, decision: 'declined' })
                        )
                      }
                    >
                      Decline
                    </button>
                  </>
                )}
                {loan.status === 'approved' && (
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => void runAction(() => markReturned({ loanId: loan._id }))}
                  >
                    Mark as returned
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      {tab === 'admin' && currentUser?.role === 'admin' && (
        <div className="grid">
          <section className="card">
            <h3 className="card-title">Neighbors (Trusted Lender)</h3>
            {(neighborsAdmin ?? []).map((neighbor) => (
              <div key={neighbor._id} className="row-actions">
                <span>
                  {neighbor.displayName} ({neighbor.role})
                </span>
                <button
                  type="button"
                  className="btn"
                  onClick={() =>
                    void runAction(() =>
                      setTrustedLender({
                        targetClerkId: neighbor.clerkId,
                        trustedLender: !neighbor.trustedLender,
                      })
                    )
                  }
                >
                  <CheckCircle2 size={14} />
                  {neighbor.trustedLender ? 'Revoke Trusted' : 'Mark Trusted Lender'}
                </button>
              </div>
            ))}
          </section>

          <section className="card">
            <h3 className="card-title">All Neighborhood Loans</h3>
            {(allLoansAdmin ?? []).map((loan) => (
              <div key={loan._id} className="meta-row">
                <span className={statusBadgeClass(loan.status)}>{loan.status}</span>
                <span>{loan.toolName}</span>
                <span>
                  ({loan.startDate} → {loan.endDate})
                </span>
              </div>
            ))}
          </section>
        </div>
      )}
    </section>
  );
}

export function LendLoopBoard() {
  const configured = useBackendConfigured();

  return (
    <main className="container">
      <header className="topbar">
        <div>
          <h1 className="brand-title">
            <Wrench size={24} /> LendLoop
          </h1>
          <p className="tagline">Borrow what you need. Lend what you don&apos;t.</p>
        </div>

        {configured ? (
          <Show when="signed-in">
            <UserButton />
          </Show>
        ) : (
          <span className="badge badge-warn">
            <Hammer size={12} /> Local Setup Required
          </span>
        )}
      </header>

      {!configured ? (
        <section>
          <div className="notice">
            Configure <code>NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY</code> and{' '}
            <code>NEXT_PUBLIC_CONVEX_URL</code> in <code>.env.local</code> (see{' '}
            <code>.env.example</code> and <code>README.md</code>) to connect live Clerk auth and Convex data.
          </div>
          <div className="hero-card">
            <div>
              <h2 className="card-title">Public Tool Board Preview</h2>
              <p className="tagline">
                Read-only public view displays available tool names and categories only — zero neighbor PII.
              </p>
            </div>
            <span className="btn btn-primary">Sign in to lend or borrow</span>
          </div>
        </section>
      ) : (
        <>
          <Show when="signed-out">
            <PublicReadOnlyBoard />
          </Show>
          <Show when="signed-in">
            <AuthenticatedWorkspace />
          </Show>
        </>
      )}
    </main>
  );
}
