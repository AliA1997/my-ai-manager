import { useSuspenseQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useMemo, type ReactNode } from 'react';
import { parseUsage } from '../../lib/help';
import { helpQuery } from '../../lib/queries';
import { SEVERITY_TITLES } from '../../lib/severity';
import { SEVERITIES } from '../../lib/types';
import { CopyCode, CLAUDE_LOGIN_SNIPPET } from '../shared/CopyCode';
import { linkClass, PageHeader } from '../shared/PageHeader';
import { SEVERITY_DESCRIPTIONS } from '../shared/SeverityFieldset';

const h2 = 'text-lg font-semibold text-fg';
const h3 = 'font-semibold text-fg scroll-mt-24';

/** The "Using the dashboard" sections, each with an anchor other pages can link to (for example /help#severity). */
const GUIDE: readonly { id: string; title: string }[] = [
  { id: 'annotate', title: 'Leaving notes on a page' },
  { id: 'claude-log', title: 'The Claude log' },
  { id: 'logging-errors', title: 'Logging errors' },
  { id: 'severity', title: 'What each severity means' },
  { id: 'error-tabs', title: 'The Error logs tabs' },
  { id: 'notifications', title: 'Notifications and deleting data' },
  { id: 'themes', title: 'Colour themes' },
];

function Guide({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h3 id={id} className={h3}>
        {title}
      </h3>
      {children}
    </section>
  );
}

/** The Help page: how to start, how to use each part of the dashboard, and the CLI's own command list. */
export function HelpPage() {
  const { data } = useSuspenseQuery(helpQuery());
  const commands = useMemo(() => parseUsage(data.usage), [data.usage]);
  return (
    <>
      <title>Help · My AI Manager</title>
      <PageHeader title="Help" />
      <main className="mx-auto flex max-w-5xl flex-col gap-6 px-6 pb-12">
        <section aria-labelledby="start-title" className="flex flex-col gap-2">
          <h2 id="start-title" className={h2}>
            Getting started
          </h2>
          <p className="text-muted">
            My AI Manager is run by one command, <code>see</code> (the older name <code>see-plan</code> still
            works as an alias). There are two ways to start a piece of work:
          </p>
          <ol className="list-decimal pl-5 text-fg">
            <li>
              Open the dashboard with <code>npm start</code>, or <code>see</code> with no arguments.
            </li>
            <li>
              <strong>As a feature:</strong> write what you want in a file and run{' '}
              <code>see feature start &lt;name&gt; --requirements &lt;file&gt;</code> in your project (add{' '}
              <code>--with-claude</code> to start Claude too). The feature runs Plan → Interrogation →
              Implementation → Verification and shows up on the dashboard.
            </li>
            <li>
              <strong>From Claude Code:</strong> ask Claude to run <code>see &lt;plan file&gt;</code>. The plan
              opens as a review session on the dashboard.
            </li>
            <li>Click the plan to leave notes, then press Send to Agent. Claude answers in the same page.</li>
          </ol>
        </section>

        <section aria-labelledby="login-title" className="flex flex-col gap-2">
          <h2 id="login-title" className={h2}>
            Connecting Claude: sign in
          </h2>
          <p className="text-muted">
            Connect Claude uses the Claude Code login on this computer. Sign in once with your company's Claude
            account (enterprise SSO), then press Connect Claude. There is no token to create or paste.
          </p>
          <CopyCode code={CLAUDE_LOGIN_SNIPPET} label="Commands that sign Claude Code in" />
          <p className="text-muted">
            Claude then runs in the background, with no terminal window and no polling. The server watches your
            Claude sessions (<code>~/.claude/projects</code>) and updates the page the moment a transcript changes.
            Each batch of feedback you send runs one Claude turn.
          </p>
          <p className="text-muted">
            <strong>What it costs:</strong> every turn counts toward your company's Claude plan usage and nothing is
            billed per token. The <em>Claude usage</em> panel on each review shows the tokens in and out
            for every turn, the session total, and what the same tokens would cost on the pay-as-you-go API.
          </p>
        </section>

        <section aria-labelledby="guide-title" className="flex flex-col gap-4">
          <h2 id="guide-title" className={h2}>
            Using the dashboard
          </h2>
          <nav aria-label="Using the dashboard">
            <ul className="flex flex-wrap gap-x-4 gap-y-1">
              {GUIDE.map((g) => (
                <li key={g.id}>
                  <a href={`#${g.id}`} className={linkClass}>
                    {g.title}
                  </a>
                </li>
              ))}
            </ul>
          </nav>

          <Guide id="annotate" title="Leaving notes on a page">
            <p className="text-fg">
              Click any part of the plan to comment on it. Your notes queue up until you press Send to Agent.
            </p>
            <p className="text-fg">
              <strong>With the keyboard:</strong> press <kbd>Tab</kbd> (or the arrow keys) to move to an
              element, then <kbd>Enter</kbd> to comment on it. <kbd>Ctrl</kbd>+<kbd>I</kbd> switches
              between commenting and using the page normally (following links, pressing its buttons).
            </p>
          </Guide>

          <Guide id="claude-log" title="The Claude log">
            <p className="text-fg">
              The{' '}
              <Link to="/claude" className={linkClass}>
                Claude logs
              </Link>{' '}
              page (also at <code>/logs</code>) shows the transcript of any Claude Code session on this computer,
              newest at the bottom. Search and filter to find a session. Inside a review session, the Claude log
              tab shows the session attached to that review; use <em>Change session</em> to attach another.
            </p>
          </Guide>

          <Guide id="logging-errors" title="Logging errors">
            <p className="text-fg">
              Click a transcript entry to open <em>Send or log this entry</em>. Pick a severity and press{' '}
              <em>Log as error</em> to add it to the error log, or <em>Log and send to agent</em> to also tell
              Claude about it. Without a severity, <em>Send to agent</em> only passes your note to Claude. Keys
              1–4 pick a severity. Each entry is logged once: a second log keeps the first severity and reason.
            </p>
          </Guide>

          <Guide id="severity" title="What each severity means">
            <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[max-content_1fr]">
              {SEVERITIES.map((s, i) => (
                <div key={s} className="contents">
                  <dt className="font-medium text-fg">
                    {i + 1}. {SEVERITY_TITLES[s]}
                  </dt>
                  <dd className="text-fg">{SEVERITY_DESCRIPTIONS[s]}</dd>
                </div>
              ))}
            </dl>
          </Guide>

          <Guide id="error-tabs" title="The Error logs tabs">
            <p className="text-fg">
              Run <code>see error-logs</code> in a project folder to open{' '}
              <Link to="/errors" className={linkClass}>
                Error logs
              </Link>{' '}
              for that project. <em>Session Error Logs</em> lists errors logged from review sessions,{' '}
              <em>Plan Error Logs</em> those logged from planning sessions, <em>Plans</em> the project&apos;s
              superpowers plans (open one as a review session), and <em>Sessions</em> the recent Claude sessions.
              Your search text stays when you switch tabs. Outside a project only <em>Sessions</em> is shown.
              Unrated errors can be rated once.
            </p>
          </Guide>

          <Guide id="notifications" title="Notifications and deleting data">
            <p className="text-fg">
              <Link to="/notifications" className={linkClass}>
                Notifications
              </Link>{' '}
              tell you when an error is logged and when a data set reaches its threshold. The data settings on
              that page decide what happens then: <em>only notify me</em> deletes nothing;{' '}
              <em>wait for a download</em> deletes the records only after you download them (you are asked to
              confirm first); <em>delete the oldest</em> removes that many old records with no download (1,000 at
              a time unless you change it). Deleted records cannot be brought back.
            </p>
          </Guide>

          <Guide id="themes" title="Colour themes">
            <p className="text-fg">
              Choose White, Dark, Monochrome or Black Blue in the <em>Theme</em> list at the top of any page.{' '}
              <em>Default (system)</em> follows your computer&apos;s light or dark mode. The choice is kept in
              this browser and applies to all its tabs. HTML plans keep their own colours.
            </p>
          </Guide>
        </section>

        <section aria-labelledby="commands-title" className="flex flex-col gap-2">
          <h2 id="commands-title" className={h2}>
            Commands <span className="text-sm font-normal text-muted">see {data.version}</span>
          </h2>
          <p className="text-muted">
            The same list as <code>see --help</code>. Agents use these; you rarely need to.
          </p>
          <table className="w-full table-fixed border-collapse text-left text-sm">
            <caption className="sr-only">see commands</caption>
            <thead>
              <tr className="border-b border-line text-muted">
                <th scope="col" className="w-2/5 py-1 pr-4 font-medium">
                  Command
                </th>
                <th scope="col" className="py-1 font-medium">
                  What it does
                </th>
              </tr>
            </thead>
            <tbody>
              {commands.map((c) => (
                <tr key={c.command} className="border-b border-line align-top">
                  <th scope="row" className="py-2 pr-4 font-mono font-normal text-fg [overflow-wrap:anywhere]">
                    {c.command}
                  </th>
                  <td className="py-2 text-fg [overflow-wrap:anywhere]">{c.about}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </main>
    </>
  );
}
