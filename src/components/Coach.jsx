import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useApp } from '../appContext.js'
import { streamCoach } from '../lib/ai.js'
import { buildCoachContext } from '../lib/coachContext.js'
import { buildRefs, correctionRefs } from '../lib/foodSearch.js'
import { BUILTIN_FOODS } from '../data/foods.js'
import { glp1Plan } from '../lib/glp1.js'
import { Icon, MiniMarkdown, PageHeader, Penguin, PenguinFace, Spinner, Thinking } from './ui.jsx'
import { ProfileButton } from './ProfileButton.jsx'
import MimiCheckin, { useMimi } from './MimiCheckin.jsx'

const GLP1_PROMPTS = [
  'What should I eat on dose day?',
  'Help me with nausea',
  'Am I eating enough protein?',
  'Exercise plan to keep muscle on my GLP-1',
  'Review my last 7 days',
  'How has this month compared with last month?',
  'Small high-protein Jamaican meals',
]

const PROMPTS = [
  'Review my last 7 days',
  'How has this month compared with last month?',
  'What should I eat for the rest of today?',
  'Plan my meals for a busy day',
  "Why isn't my weight moving?",
  'Healthier cookshop order?',
  'Give me 3 high-protein Jamaican breakfasts',
]

export default function Coach({ active = true }) {
  const app = useApp()
  const { store, mode, toast, prefs } = app
  const [messages, setMessages] = useState(null)
  const [input, setInput] = useState('')
  const [streaming, setStreaming] = useState(null) // text while a reply is arriving
  const [status, setStatus] = useState('Mimi is thinking…')
  const [busy, setBusy] = useState(false)
  const abortRef = useRef()
  // Follow new text only while you're at the bottom, so scrolling up to
  // re-read an answer isn't yanked back down mid-reply.
  const stickRef = useRef(true)
  const inputRef = useRef()
  const onGlp1 = !!glp1Plan(app.profile)
  const mimi = useMimi()

  // The message box grows with what you type (up to its max-height), and
  // shrinks back once it's sent.
  useLayoutEffect(() => {
    const el = inputRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [input, active])

  // Opening the Mimi section reads the latest check-in (clears the bubble's dot).
  useEffect(() => {
    if (active && mimi.unseen) mimi.markSeen()
  }, [active, mimi])

  useEffect(() => {
    store
      .listCoachMessages(60)
      .then(setMessages)
      .catch((e) => {
        toast(e.message, 'error')
        setMessages([])
      })
    return () => abortRef.current?.abort()
  }, [store, toast])

  useEffect(() => {
    if (!active) return
    const onScroll = () => {
      const el = document.documentElement
      stickRef.current = el.scrollHeight - (window.scrollY + window.innerHeight) < 160
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [active])

  // Opening Mimi (or the history arriving) jumps straight to the latest
  // messages, before paint, so you never see the top of the chat first.
  const loaded = messages !== null
  useLayoutEffect(() => {
    if (!active || !loaded) return
    stickRef.current = true
    window.scrollTo({ top: document.documentElement.scrollHeight })
  }, [active, loaded])

  // Scroll the page to its end, not an end marker into view: the page's
  // bottom padding clears the fixed composer and tab bar, so the newest
  // message lands just above them instead of underneath.
  useEffect(() => {
    if (!active || !stickRef.current) return
    const top = document.documentElement.scrollHeight
    window.scrollTo({ top, behavior: streaming ? 'auto' : 'smooth' })
  }, [messages, streaming, status, active, mimi.insight, mimi.busy])

  // A question asked from elsewhere (e.g. a check-in): send it once the history has loaded
  // (so it lands after earlier messages), or just focus the box.
  // Asked while Mimi is still replying: it waits for that reply instead of being dropped.
  const ask = app.coachAsk
  useEffect(() => {
    if (!ask || !active || messages === null || busy) return
    app.clearCoachAsk()
    if (ask.text && mode === 'cloud') send(ask.text)
    else setTimeout(() => inputRef.current?.focus(), 350)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ask?.id, active, messages === null, busy])

  if (mode !== 'cloud') {
    return (
      <div>
        <PageHeader lead={<PenguinFace size={44} />} eyebrow="Your coach" title="Mimi">
          <ProfileButton />
        </PageHeader>
        <section className="card empty-state">
          <div className="pg-wrap">
            <Penguin kind="thinking" size={130} />
          </div>
          <p className="headline">Mimi needs an account</p>
          <p className="small muted">
            Mimi the Penguin, your AI coach, runs on the server where the Claude API key is kept secret. Sign out from Settings and create an account to
            use it. Your local data can be exported first and imported after.
          </p>
          <button type="button" className="btn secondary sm" onClick={() => app.setTab('settings')}>Open Settings</button>
        </section>
      </div>
    )
  }

  // `typed`: it came from the message box. A suggestion or a question from
  // another tab leaves whatever is half-written there alone.
  async function send(text, typed = false) {
    const question = text.trim()
    if (!question || busy) return
    if (typed) setInput('')
    stickRef.current = true
    setBusy(true)
    setStatus('Mimi is thinking…')
    const prior = (messages || []).slice(-20).map(({ role, content }) => ({ role, content }))
    let saved
    try {
      saved = await store.addCoachMessage({ role: 'user', content: question })
    } catch (e) {
      if (typed) setInput(question) // nothing was sent: give the text back
      toast(e.message, 'error')
      setBusy(false)
      return
    }
    try {
      setMessages((m) => [...(m || []), saved])
      setStreaming('')
      const [context, foods, feedback, waiting] = await Promise.all([
        buildCoachContext({ store, profile: app.profile, series: app.series, weights: app.weights, targets: app.targets, today: app.today }),
        store.listFoods().catch(() => []),
        store.listFoodFeedback().catch(() => []),
        // She looks up older logs in the account, so send what's still on the phone.
        store.pushWaiting(),
      ])
      const mine = [...correctionRefs(feedback), ...foods]
      abortRef.current = new AbortController()
      const reply = await streamCoach({
        message: question,
        history: prior,
        context: { ...context, changes_not_synced_yet: waiting || undefined },
        refs: buildRefs(BUILTIN_FOODS, mine),
        sources: { usda: prefs.usda, off: prefs.off },
        onText: setStreaming,
        onStatus: setStatus,
        signal: abortRef.current.signal,
      })
      if (reply.trim()) {
        const savedReply = await store.addCoachMessage({ role: 'assistant', content: reply })
        setMessages((m) => [...(m || []), savedReply])
      } else {
        toast('No reply came back. Try asking again.', 'error')
      }
    } catch (e) {
      if (e.name !== 'AbortError') toast(e.message, 'error')
    } finally {
      setStreaming(null)
      setBusy(false)
    }
  }

  async function clear() {
    if (!window.confirm('Clear the whole conversation?')) return
    try {
      await store.clearCoachMessages()
      setMessages([])
    } catch (e) {
      toast(e.message, 'error')
    }
  }

  const checking = status.startsWith('Checking')

  return (
    <div>
      <PageHeader lead={<PenguinFace size={44} />} eyebrow="Your coach" title="Mimi">
        {messages?.length > 0 && !busy && (
          <button className="btn sm gray" onClick={clear}>Clear</button>
        )}
        <ProfileButton />
      </PageHeader>

      {messages === null ? (
        <div className="loading-block">
          <Spinner />
        </div>
      ) : (
        <div className="chat">
          {messages.length === 0 && (
            <div className="card empty-state">
              <div className="pg-wrap">
                <Penguin kind="thinking" size={130} />
              </div>
              <p className="headline">Hi, I’m Mimi the Penguin</p>
              <p className="small muted">
                Your coach. Ask me about food, exercise, your numbers{onGlp1 ? ', your GLP-1 medicine' : ''} or how you’re feeling. I can look back through
                everything you’ve logged since you started, and I check foods against USDA and Open Food Facts.
              </p>
              <p className="tiny muted">
                General guidance, not medical advice. Check with your doctor if you have a medical condition or take medication.
              </p>
            </div>
          )}
          {messages.map((m, i) =>
            m.role === 'assistant' ? (
              <div key={m.id} className="bubble-row">
                {/* Penguin beside the first reply in a run */}
                {messages[i - 1]?.role !== 'assistant' ? <PenguinFace size={28} className="bubble-face" /> : <span className="bubble-face" />}
                <div className="bubble assistant">
                  <MiniMarkdown text={m.content} />
                </div>
              </div>
            ) : (
              <div key={m.id} className="bubble-row mine">
                <div className="bubble user">{m.content}</div>
              </div>
            ),
          )}
          {streaming !== null &&
            (streaming ? (
              <>
                <div className="bubble-row">
                  <PenguinFace size={28} className="bubble-face" />
                  <div className="bubble assistant">
                    <MiniMarkdown text={streaming} />
                    {!checking && <span className="typing" />}
                  </div>
                </div>
                {checking && <Thinking status={status} size={52} />}
              </>
            ) : (
              <Thinking status={status} />
            ))}
        </div>
      )}

      {/* The check-in sits after the conversation, just above the prompts and the message box. */}
      {messages !== null && !busy && <MimiCheckin />}

      {!busy && (
        <div className="chips prompt-chips">
          {(onGlp1 ? GLP1_PROMPTS : PROMPTS).map((p) => (
            <button key={p} className="chip" onClick={() => send(p)}>
              {p}
            </button>
          ))}
        </div>
      )}

      {active && (
        <form
          className="composer"
          onSubmit={(e) => {
            e.preventDefault()
            send(input, true)
          }}
        >
          <div className="composer-inner">
            <textarea
              ref={inputRef}
              className="input grow"
              rows={1}
              placeholder="Ask Mimi anything…"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && window.matchMedia('(pointer: fine)').matches) {
                  e.preventDefault()
                  send(input, true)
                }
              }}
            />
            <button className="send-btn" disabled={busy || !input.trim()} aria-label="Send">
              {busy ? <Spinner /> : <Icon name="up" strokeWidth={2} />}
            </button>
          </div>
        </form>
      )}
    </div>
  )
}
