import { Link } from 'react-router-dom'
import type { EngineId } from '../../core/engine/adapter'
import { readiness, setVerified, STAGE_LABEL, STAGES, versionText, type StageState, type Todo, type TodoKind } from '../../core/engine/readiness'
import type { Project } from '../../core/model/types'
import { useStore } from '../../core/store/store'
import { placeOf } from './prototypePanel'
import { KNOWN_ISSUES, profileFit, SUPPORT_PROFILE } from '../../core/engine/supportProfile'

/**
 * Engine export › Readiness (plans/UNITY_PLAYABLE_GAME_GENERATION_PLAN.md, phase 23): per chosen system whether it is
 * generated, wired, compiled, tested automatically and checked by a person — on which version — with placeholders,
 * frames, missing pieces and failed tests kept apart, and the to-do list with each item's source, reason, fix and last
 * checked version. Only “checked by hand” is stored (meta, one undo step); the status never changes the plan.
 */
const MARK: Record<StageState, { icon: string; label: string; tone: string }> = {
  yes: { icon: '✓', label: 'yes', tone: 'ok' },
  no: { icon: '✗', label: 'no', tone: 'bad' },
  stale: { icon: '◌', label: 'on an older version', tone: 'warn' },
  unknown: { icon: '?', label: 'not known', tone: 'muted' },
}
const KIND: Record<TodoKind, string> = {
  missing: 'Missing',
  frame: 'Frame',
  placeholder: 'Placeholder',
  failedTest: 'Failed test',
  stale: 'Out of date',
  notCompiled: 'Does not compile',
  notWired: 'Not wired',
  notTested: 'Not tested',
  unverified: 'Not checked by hand',
}

const markVerified = (system: string, label: string, on: boolean) =>
  useStore.getState().mutate((p) => setVerified(p, system, on), undefined, `${on ? 'Mark' : 'Unmark'} ${label} as checked by hand`)

function TodoItem({ project, t }: { project: Project; t: Todo }) {
  const place = t.where ? placeOf(project, t.where) : undefined
  return (
    <li className={'engine-issue ' + (t.kind === 'placeholder' || t.kind === 'unverified' ? 'info' : t.kind === 'frame' || t.kind === 'stale' || t.kind === 'notTested' || t.kind === 'notWired' ? 'warning' : 'error')}>
      <span className="engine-badge muted">{KIND[t.kind]}</span> <strong>{t.source}</strong>: {t.reason}.
      <div className="muted">
        Fix: {t.fix}
        {place && (
          <>
            {' '}
            <Link to={place.to}>Open {place.label} →</Link>
          </>
        )}
        {t.lastChecked && <> · Last checked: {t.lastChecked}</>}
      </div>
    </li>
  )
}

/** Phase 24: the support profile the “almost done base” is stated for, whether this plan is it, and the known issues. */
function ProfileDetails({ project }: { project: Project }) {
  const fit = profileFit(project)
  return (
    <details aria-label="Support profile and known issues">
      <summary>
        Support profile: {SUPPORT_PROFILE.label} — {fit.fits ? 'this plan is the profile' : 'this plan is outside it'} · {KNOWN_ISSUES.length} known issues
      </summary>
      {!fit.fits && <p className="engine-note">Outside the profile: {fit.differences.join('; ')}. The gate’s checks do not cover it.</p>}
      <ul>
        {SUPPORT_PROFILE.editors.map((e) => (
          <li key={e.line}>
            <strong>{e.label}</strong>: {e.checks}.
          </li>
        ))}
        <li>Packages: {SUPPORT_PROFILE.packages.map((pk) => `${pk.label} ≥ ${pk.min['2022']} (2022.3) / ${pk.min['6000']} (Unity 6)`).join(', ')}.</li>
      </ul>
      <strong>Known issues</strong>
      <ul aria-label="Known issues">
        {KNOWN_ISSUES.map((k, i) => (
          <li key={i}>
            {k.kind === 'bug' ? 'Bug: ' : ''}
            {k.text}
          </li>
        ))}
      </ul>
    </details>
  )
}

export function ReadinessPanel({ project, engine }: { project: Project; engine: EngineId }) {
  const r = readiness(project, engine)
  if (r.verdict === 'notWanted') return null
  const ok = r.verdict === 'playable' || r.verdict === 'ready'
  return (
    <section aria-label="Readiness" className="engine-map engine-status" id="readiness">
      <strong>Readiness</strong>
      <p role="status" className={ok ? '' : 'engine-note'}>
        <span aria-hidden="true">{ok ? '✓ ' : r.verdict === 'failing' || r.verdict === 'notPlayable' ? '✗ ' : '◌ '}</span>
        {r.summary}
      </p>
      <p className="muted">
        {r.report
          ? `Engine report of ${r.report.at.slice(0, 10)}${r.report.irHash ? `, from export ${r.report.irHash.slice(0, 8)}` : ''}; this plan exports ${r.report.current.slice(0, 8)}${r.report.stale ? ' — out of date' : ''}.`
          : 'No engine report yet: import hoh-engine-report.json in Engine status below.'}
      </p>
      {r.systems.length > 0 && (
        <table aria-label="Readiness per system">
          <thead>
            <tr>
              <th scope="col">System</th>
              {STAGES.map((s) => (
                <th scope="col" key={s}>
                  {STAGE_LABEL[s]}
                </th>
              ))}
              <th scope="col">Last passed</th>
            </tr>
          </thead>
          <tbody>
            {r.systems.map((s) => (
              <tr key={s.id}>
                <th scope="row">{s.label}</th>
                {STAGES.map((st) => {
                  const res = s.stages[st]
                  const m = MARK[res.state]
                  return (
                    <td key={st} title={res.why}>
                      {st === 'verified' ? (
                        <label className="row" style={{ margin: 0, alignItems: 'center' }}>
                          <input type="checkbox" aria-label={`Checked by hand: ${s.label}`} checked={res.state === 'yes'} onChange={(e) => markVerified(s.id, s.label, e.target.checked)} />
                          <span className={`engine-badge ${m.tone}`}>
                            <span aria-hidden="true">{m.icon}</span> <span className="sr-only">{m.label}</span>
                            {s.verified && res.state === 'stale' ? versionText(s.verified) : ''}
                          </span>
                        </label>
                      ) : (
                        <span className={`engine-badge ${m.tone}`}>
                          <span aria-hidden="true">{m.icon}</span> <span className="sr-only">{STAGE_LABEL[st]}: </span>
                          {m.label}
                          {res.why && res.state !== 'yes' ? <span className="sr-only">, {res.why}</span> : null}
                        </span>
                      )}
                    </td>
                  )
                })}
                <td className="muted">{s.lastPassed ? versionText(s.lastPassed) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p aria-label="Kinds of work left">
        {[
          ['Missing', r.missing.length],
          ['Frames', r.frames.length],
          ['Placeholders', r.placeholders.length],
          ['Failed tests', r.failedTests.length],
        ].map(([label, n]) => (
          <span key={label} className={`engine-badge ${n ? (label === 'Placeholders' ? 'muted' : label === 'Frames' ? 'warn' : 'bad') : 'ok'}`}>
            {label}: {n}
          </span>
        ))}
      </p>
      <details id="readiness-todo">
        <summary>To-do ({r.todo.length})</summary>
        {r.todo.length === 0 ? (
          <p className="muted">Nothing left to do on this version.</p>
        ) : (
          <ul aria-label="To-do" style={{ margin: '4px 0 0', paddingLeft: 0, listStyle: 'none' }}>
            {r.todo.map((t, k) => (
              <TodoItem key={k} project={project} t={t} />
            ))}
          </ul>
        )}
      </details>
      {engine === 'unity' && <ProfileDetails project={project} />}
      <p className="muted">The status is read from the plan and the engine report; it never changes the plan. Only “checked by hand” is kept, with the version you checked.</p>
    </section>
  )
}
