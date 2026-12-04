import { useEffect, useRef, useSyncExternalStore } from 'react'
import { moveRoam, startGuidedTour, skipToEnding, nudgeScroll, playIntro, seq, smoothstep, turnRoam } from '../animations/sequence'
import { getAudioStatus, subscribeAudio, toggleAudio, unlockAudio } from '../audio/audioManager'
import { getRepairResult } from '../integrations/repairResult'
import { graveStories } from '../objects/graveStories'
import { GRAVE_STOP_SECONDS } from '../animations/guidedWalk'
import { GRAVE_READING_SECONDS } from '../animations/graveEncounter'
import { soulCue, SOUL_STARTS } from '../animations/soulChoreography'

const keepers = [
  { role: 'ANALYST — INVESTIGATING', line: '“Let me discover what killed it.”', task: 'Read the dependency history. Find the change that broke the build.', ink: '#a9efff', rim: 'rgba(169,239,255,.7)' },
  { role: 'FIXER — REPAIRING', line: '“Let me bring it back.”', task: 'Repair the broken dependencies. Rebuild what was left behind.', ink: '#ffbe7a', rim: 'rgba(255,176,91,.75)' },
  { role: 'TESTER — VERIFYING', line: '“But first, let me prove it’s alive.”', task: 'Run the project’s build and tests before calling it alive.', ink: '#e0a0ff', rim: 'rgba(222,131,255,.75)' },
]

function writeText(node: HTMLElement | null, value: string) {
  if (node && node.textContent !== value) node.textContent = value
}

function SoundControl() {
  const status = useSyncExternalStore(subscribeAudio, getAudioStatus)
  const label = { on: 'SOUND ON', muted: 'SOUND OFF', locked: 'ENABLE SOUND', retry: 'RETRY SOUND' }[status]
  const action = status === 'on' ? 'Mute atmosphere' : status === 'retry' ? 'Retry atmosphere playback' : 'Unmute atmosphere'
  return (
    <button
      className={`audio-control audio-control--${status} halloween-button halloween-button--compact`}
      type="button"
      aria-pressed={status === 'on'}
      aria-label={action}
      title={status === 'retry' ? 'Sound could not start. Select to retry playback.' : action}
      onClick={() => {
        if (status === 'locked' || status === 'retry') unlockAudio(true)
        else toggleAudio()
      }}
    >
      <span className="audio-control__bars" aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
      </span>
      <span className="halloween-button__label">{label}</span>
    </button>
  )
}

/** DOM layer: darkness veil, title typography, chapter marks. Everything is driven by refs, not React state. */
export function OpeningOverlay({ ready }: { ready: boolean }) {
  const veil = useRef<HTMLDivElement>(null)
  const copy = useRef<HTMLElement>(null)
  const title = useRef<HTMLHeadingElement>(null)
  const tagline = useRef<HTMLParagraphElement>(null)
  const supporting = useRef<HTMLParagraphElement>(null)
  const cue = useRef<HTMLButtonElement>(null)
  const chrome = useRef<HTMLDivElement>(null)
  const chapter = useRef<HTMLSpanElement>(null)
  const meter = useRef<HTMLSpanElement>(null)
  const readingFill = useRef<HTMLSpanElement>(null)
  const readingLabel = useRef<HTMLSpanElement>(null)
  const exploreTitle = useRef<HTMLSpanElement>(null)
  const visited = useRef(new Set<number>())
  const graveRecord = useRef<HTMLDivElement>(null)
  const epitaph = useRef<HTMLParagraphElement>(null)
  const graveStoryLine = useRef<HTMLParagraphElement>(null)
  const agentPanel = useRef<HTMLDivElement>(null)
  const agentName = useRef<HTMLSpanElement>(null)
  const agentLine = useRef<HTMLParagraphElement>(null)
  const agentPurpose = useRef<HTMLSpanElement>(null)
  const timeline = useRef<HTMLDivElement>(null)
  const finale = useRef<HTMLElement>(null)
  const finaleHeadline = useRef<HTMLHeadingElement>(null)
  const finaleSubhead = useRef<HTMLParagraphElement>(null)
  const finaleStatus = useRef<HTMLParagraphElement>(null)
  const tourControls = useRef<HTMLDivElement>(null)
  const tourActionLabel = useRef<HTMLSpanElement>(null)
  const explorePad = useRef<HTMLDivElement>(null)
  const nearbyTrace = useRef<HTMLDivElement>(null)
  const nearbyName = useRef<HTMLElement>(null)
  const nearbyEpitaph = useRef<HTMLElement>(null)
  const nearbyStory = useRef<HTMLElement>(null)
  const nearbyCause = useRef<HTMLElement>(null)
  const lastNearby = useRef(-2)

  // start scene 1 only once the world has loaded
  useEffect(() => {
    if (!ready) return
    const tl = playIntro({
      title: title.current,
      tagline: tagline.current,
      supporting: supporting.current,
      cue: cue.current,
      chrome: chrome.current,
    })
    return () => {
      tl.kill()
    }
  }, [ready])

  // Narrative text and meters update independently of the 3D animation.
  useEffect(() => {
    let raf = 0
    let lastChapter = ''
    let lastPaint = -Infinity
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick)
      if (now - lastPaint < 1000 / 30 - 1) return
      lastPaint = now
      if (veil.current) veil.current.style.opacity = String(seq.reveal.veil)
      const s = seq.scroll
      if (copy.current) {
        copy.current.classList.toggle('is-ready', seq.introDone)
        const out = smoothstep(0.0, 0.085, s)
        copy.current.style.opacity = String(1 - out)
        copy.current.style.transform = `translate3d(0, ${-out * 38}px, 0) scale(${1 + out * 0.06})`
        copy.current.style.filter = out > 0.01 ? `blur(${out * 6}px)` : 'none'
        copy.current.style.visibility = out >= 1 ? 'hidden' : 'visible'
      }
      if (meter.current) meter.current.style.transform = `scaleY(${seq.cam})`
      const mainFocus = smoothstep(0.25, 0.48, seq.exploration.nearMain)
      const recordIn = mainFocus
      const recordOut = smoothstep(2.5, 3.2, seq.exploration.readingSeconds)
      if (readingFill.current) readingFill.current.style.transform = `scaleX(${Math.min(1, seq.exploration.readingSeconds / GRAVE_READING_SECONDS)})`
      writeText(readingLabel.current, seq.exploration.readingSeconds > 0 ? 'READ THE RECORD · THE RITUAL FOLLOWS' : 'FACE THE GRAVE · PAUSE TO AWAKEN THE KEEPERS')
      const encounterFade = 1 - smoothstep(0, 0.035, seq.exploration.storyProgress)
      const storyFade = 1 - smoothstep(0.03, 0.22, seq.ending.progress)
      if (graveRecord.current) {
        graveRecord.current.style.opacity = String(recordIn * (1 - recordOut) * storyFade * encounterFade)
        graveRecord.current.style.transform = `translate3d(0, ${(1 - recordIn) * 20}px, 0)`
        for (let row = 2; row < 5; row++) {
          const element = graveRecord.current.children[row] as HTMLElement | undefined
          if (element) element.style.opacity = String(smoothstep(0.35 + (row - 2) * 0.115, 0.58 + (row - 2) * 0.115, seq.exploration.nearMain))
        }
      }
      if (epitaph.current) {
        const alpha = smoothstep(0.5, 0.9, seq.exploration.nearMain) * (1 - recordOut) * storyFade * encounterFade
        epitaph.current.style.opacity = String(alpha)
        // Preserve the CSS horizontal centering while the line rises in.
        epitaph.current.style.transform = `translate3d(-50%, ${(1 - alpha) * 12}px, 0)`
      }
      if (graveStoryLine.current) {
        const alpha = smoothstep(3.2, 3.8, seq.exploration.readingSeconds) * storyFade * encounterFade
        graveStoryLine.current.style.opacity = String(alpha)
        const cue = graveStoryLine.current.querySelector('small')
        writeText(cue, seq.exploration.readingSeconds >= 5 ? 'THE KEEPERS AWAKEN IN ' + Math.max(1, Math.ceil(GRAVE_READING_SECONDS - seq.exploration.readingSeconds)) + ' · KEEP WATCHING' : 'THE CAUSE IS BURIED HERE · THE RITUAL IS NEXT')
      }
      if (tourControls.current) {
        const visible = ((seq.exploration.storyStarted && seq.exploration.storyProgress > 0.08) || (seq.guided && seq.exploration.entered && !seq.exploration.storyStarted && seq.exploration.nearMain < 0.75)) && !seq.ending.started
        tourControls.current.style.visibility = visible ? 'visible' : 'hidden'
        const label = seq.exploration.storyStarted ? 'Skip to outcome' : 'Take control'
        if (tourActionLabel.current && tourActionLabel.current.textContent !== label) tourActionLabel.current.textContent = label
      }
      const story = seq.exploration.storyProgress
      const agent = story >= 0.48 ? 2 : story >= 0.24 ? 1 : 0
      const keeper = keepers[agent]
      const showAgent = soulCue(story, SOUL_STARTS[agent]).caption * storyFade
      if (agentPanel.current) {
        agentPanel.current.style.opacity = String(showAgent)
        agentPanel.current.style.transform = `translate3d(0, ${(1 - showAgent) * 18}px, 0)`
        agentPanel.current.style.borderColor = keeper.rim
      }
      if (agentName.current) agentName.current.style.color = keeper.ink
      writeText(agentName.current, keeper.role)
      writeText(agentLine.current, keeper.line)
      writeText(agentPurpose.current, keeper.task)
      if (timeline.current) timeline.current.style.opacity = String((agent === 0 ? smoothstep(0.12, 0.17, story) * (1 - smoothstep(0.21, 0.26, story)) : 0) * storyFade)
      const endingProgress = seq.ending.progress
      const finalAlpha = seq.ending.started ? smoothstep(seq.ending.outcome === 'success' ? 0.96 : 0.78, 1, endingProgress) : 0
      if (finale.current) { finale.current.style.opacity = String(finalAlpha); finale.current.style.visibility = finalAlpha > 0.01 ? 'visible' : 'hidden' }
      if (chrome.current && seq.ending.started) chrome.current.style.opacity = String(1 - smoothstep(0.78, 0.9, endingProgress))
      if (seq.ending.started) {
        const result = getRepairResult()
        const success = seq.ending.outcome === 'success'
        const attempted = seq.ending.outcome === 'failure'
        writeText(finaleHeadline.current, success ? 'IT’S ALIVE!' : attempted ? 'THE GRAVE REMAINS CLOSED' : 'OPEN A CASE')
        writeText(finaleStatus.current, success ? 'REPAIR VERIFIED' : attempted ? 'REPAIR UNVERIFIED' : 'THE KEEPERS ARE READY')
        writeText(finaleSubhead.current, success ? `${result?.repositoryName || 'The repaired project'} passed its build and original tests.` : attempted ? 'The repair could not be verified. The investigation report has the findings.' : 'Bring a repository to the keepers. Trace the failed build, examine the patch and see if it passes.')
      }
      if (explorePad.current) {
        explorePad.current.classList.toggle('is-reading', seq.exploration.nearMain > 0.75)
        const cinematicLock = smoothstep(0.01, 0.08, seq.exploration.storyProgress)
        const roamAlpha = Number(seq.exploration.entered) * (1 - cinematicLock) * (1 - smoothstep(0.75, 0.9, endingProgress))
        explorePad.current.style.opacity = String(roamAlpha)
        explorePad.current.style.visibility = roamAlpha > 0.01 ? 'visible' : 'hidden'
        explorePad.current.style.pointerEvents = roamAlpha > 0.3 ? 'auto' : 'none'
      }
      const graveIndex = seq.exploration.nearGrave
      if (graveIndex !== lastNearby.current) {
        lastNearby.current = graveIndex
        if (graveIndex >= 0) visited.current.add(graveIndex)
        const story = graveIndex >= 0 ? graveStories[graveIndex] : undefined
        if (nearbyName.current) nearbyName.current.textContent = story?.name || ''
        if (nearbyEpitaph.current) nearbyEpitaph.current.textContent = story ? `“${story.inscription}”` : ''
        if (nearbyStory.current) nearbyStory.current.textContent = story?.story || ''
        if (nearbyCause.current) nearbyCause.current.textContent = story ? `CAUSE · ${story.cause}` : ''
      }
      // Ordinary graves and the final grave never show two information panels
      // at once. The ordinary panel fades before the central record appears.
      const ordinaryFocus = Number(seq.exploration.entered && graveIndex >= 0) * seq.exploration.graveFocus * (1 - smoothstep(0.34, 0.5, seq.exploration.nearMain))
      if (nearbyTrace.current) {
        const reading = seq.guidedWalk.reading
        const guidedFocus = seq.guided
          ? smoothstep(0, 0.35, reading) * (1 - smoothstep(GRAVE_STOP_SECONDS - 0.4, GRAVE_STOP_SECONDS, reading))
          : 1
        const panelFocus = ordinaryFocus * storyFade * guidedFocus
        nearbyTrace.current.style.opacity = String(panelFocus)
      }
      writeText(exploreTitle.current, seq.guided ? 'GUIDED WALK · FOLLOWING THE LANTERNS' : visited.current.size ? `MEMORIES FOUND · ${visited.current.size} / ${graveStories.length}` : 'EXPLORE THE GROUNDS')
      // Invisible narrative layers must also leave the accessibility tree.
      for (const panel of [graveRecord.current, epitaph.current, graveStoryLine.current, agentPanel.current, timeline.current, nearbyTrace.current]) {
        if (!panel) continue
        const hidden = Number(panel.style.opacity || 0) < 0.02
        panel.style.visibility = hidden ? 'hidden' : 'visible'
        if (panel.getAttribute('aria-hidden') !== String(hidden)) panel.setAttribute('aria-hidden', String(hidden))
      }
      const next = seq.ending.started ? 'V — THE VERDICT' : seq.exploration.storyStarted ? 'IV — THE KEEPERS' : seq.exploration.nearMain > 0.75 ? 'III — THE FORGOTTEN GRAVE' : s < 0.5 ? 'I — THE GATE' : 'II — THE GROUNDS'
      if (chapter.current && next !== lastChapter) {
        chapter.current.textContent = next
        lastChapter = next
      }
    }
    function syncVisibility() {
      cancelAnimationFrame(raf)
      if (!document.hidden) raf = requestAnimationFrame(tick)
    }
    syncVisibility()
    document.addEventListener('visibilitychange', syncVisibility)
    return () => {
      cancelAnimationFrame(raf)
      document.removeEventListener('visibilitychange', syncVisibility)
    }
  }, [])

  return (
    <>
      <div ref={veil} className="opening-veil" aria-hidden="true" />
      <div className="screen-grade" aria-hidden="true" />

      <section ref={copy} className="opening-copy" aria-label="GRAVEYARD introduction">
        <h1 ref={title}><span className="opening-copy__edition">ALL HALLOWS’ EVE · ENTER AFTER DARK</span>GRAVEYARD</h1>
        <p ref={tagline} className="opening-copy__tagline">
          Every dead repo has a cause of death.
        </p>
        <p ref={supporting} className="opening-copy__supporting">
          Some repositories don&apos;t get deleted. They just stop breathing.
        </p>
        <button ref={cue} className="opening-copy__cue halloween-button" type="button" onClick={() => nudgeScroll(0.54)} aria-label="Enter the graveyard">
          <span className="halloween-button__label">ENTER THE GRAVEYARD</span>
        </button>
        <div className="opening-actions">
          <button className="guided-entry halloween-button halloween-button--compact" type="button" aria-describedby="tour-guide-hint" onClick={() => { unlockAudio(); startGuidedTour() }}><span className="halloween-button__label">Take the guided tour</span></button>
          <a className="intro-workspace-link halloween-button halloween-button--compact" href="#/workspace"><span className="halloween-button__label">Open repair workspace</span></a>
        </div>
        <p className="tour-guide-hint" id="tour-guide-hint">Follow the lanterns · read the grave · witness the ritual</p>
      </section>
      <div ref={tourControls} className="tour-controls" style={{ visibility: 'hidden' }}>
        <button className="halloween-button halloween-button--compact" type="button" onClick={() => { if (seq.exploration.storyStarted) skipToEnding(); else seq.guided = false }}>
          <span ref={tourActionLabel} className="halloween-button__label">Skip to outcome</span>
        </button>
      </div>

      <div ref={chrome} className="chrome" style={{ opacity: 0 }}>
        <span className="chrome__chapter" ref={chapter}>
          I — THE GATE
        </span>
        <span className="chrome__meter" aria-hidden="true">
          <span ref={meter} />
        </span>
      </div>
      <div ref={graveRecord} className="grave-record" aria-live="polite">
        <span className="grave-record__eyebrow">FOUND BENEATH THE TREE</span>
        <strong>OLD-PORTFOLIO</strong>
        <span>LAST ALIVE: 2019</span>
        <span>STATUS: ABANDONED</span>
        <span>CAUSE OF DEATH: UNKNOWN</span>
        <div className="reading-cue"><span ref={readingLabel}>FACE THE GRAVE · PAUSE TO AWAKEN THE KEEPERS</span><i aria-hidden="true"><span ref={readingFill} /></i></div>
      </div>
      <p ref={epitaph} className="grave-epitaph">“It wasn&apos;t abandoned. It was broken.”</p>
      <p ref={graveStoryLine} className="grave-story-line">A dependency update caused a chain reaction. The build failed, and the original cause remained undiscovered.<small>STAY AND READ · THE SOULS WILL AWAKEN · FICTIONAL DEMONSTRATION</small></p>
      <div ref={agentPanel} className="agent-dialogue" aria-live="polite">
        <span ref={agentName} className="agent-dialogue__name">ANALYST — INVESTIGATING</span>
        <p ref={agentLine}>“Let me discover what killed it.”</p>
        <span ref={agentPurpose} className="agent-dialogue__purpose">Reconstruct dependency history and locate the breaking release.</span>
      </div>
      <div ref={timeline} className="dependency-timeline" aria-label="Dependency investigation timeline">
        <span className="dependency-timeline__title">TRACING THE LAST KNOWN CHANGE</span>
        <div className="dependency-timeline__line"><i /><i /><i /><i /></div>
        <div className="dependency-timeline__labels"><span>ROOT CAUSE</span><span>DEPENDENCY</span><span>BREAKING CHANGE</span><span>VERIFICATION</span></div>
      </div>
      <div ref={explorePad} className="explore-pad" aria-label="Cemetery exploration controls">
        <span ref={exploreTitle} className="explore-pad__title">EXPLORE THE GROUNDS</span>
        <span className="explore-pad__guide"><b>W A S D</b> MOVE · <b>MOUSE</b> LOOK · <b>ESC</b> RELEASE</span>
        <span className="explore-pad__hint">Follow the lanterns to the old tree.</span>
        <div className="explore-pad__keys">
          <button className="halloween-button halloween-button--icon" type="button" aria-label="Look left" onClick={() => turnRoam(-0.18)}>↶</button>
          <button className="halloween-button halloween-button--icon" type="button" aria-label="Move forward" onClick={() => moveRoam(0, -2)}>↑</button>
          <button className="halloween-button halloween-button--icon" type="button" aria-label="Look right" onClick={() => turnRoam(0.18)}>↷</button>
          <button className="halloween-button halloween-button--icon" type="button" aria-label="Move left" onClick={() => moveRoam(-2, 0)}>←</button>
          <button className="halloween-button halloween-button--icon" type="button" aria-label="Move backward" onClick={() => moveRoam(0, 2)}>↓</button>
          <button className="halloween-button halloween-button--icon" type="button" aria-label="Move right" onClick={() => moveRoam(2, 0)}>→</button>
        </div>
      </div>
      <section ref={nearbyTrace} className="nearby-trace grave-story-panel" aria-live="polite" aria-label="Discovered grave story">
        <span className="grave-story-panel__eyebrow">DISCOVERED GRAVE · FICTIONAL CASE FILE</span>
        <strong ref={nearbyName}>THE UNFINISHED PROJECT · 01</strong>
        <em ref={nearbyEpitaph}>“Started with ambition. Never reached completion.”</em>
        <span ref={nearbyStory}>The developer began something ambitious, but left before its central features were finished.</span>
        <b ref={nearbyCause}>CAUSE · INCOMPLETE DEVELOPMENT</b>
        <small>FICTIONAL CEMETERY STORY</small>
      </section>
      <section ref={finale} className="finale" aria-live="polite">
        <p ref={finaleStatus} className="finale__status">THE KEEPERS ARE READY</p>
        <h2 ref={finaleHeadline}>OPEN A CASE</h2>
        <p ref={finaleSubhead}>Bring a repository to the keepers. Trace the failed build, examine the patch and see if it passes.</p>
        <div className="finale__last-word">EVERY DEAD REPO HAS A CAUSE OF DEATH.<span>Some deserve a second life.</span></div>
        <div className="finale-actions">
          <a className="github-connect halloween-button" href="#/workspace"><span className="halloween-button__label">Open repair workspace</span></a>
          <button className="replay-experience halloween-button halloween-button--compact" type="button" onClick={() => window.location.assign(window.location.pathname)}><span className="halloween-button__label">Explore again</span></button>
        </div>
      </section>
      <SoundControl />
    </>
  )
}
