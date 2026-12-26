import { useSaveOnLeave } from '@cadrel/ui';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Attachment, UserView } from '../shared/api';
import { IMAGE_MIME } from '@cadrel/kernel';
import { formatBytes } from './format';
import { Avatar } from './Avatar';

const api = window.cadrel.user;

const clean = (e: unknown) => String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

/** Who you are in Cadrel, and the files that go with you (a photo, an author bio, a contract). */
export function Profile() {
  const [view, setView] = useState<UserView | null>(null);
  const [error, setError] = useState<string | null>(null);
  // the names already in the app, so a pen name is picked, not typed again (docs/UX-PLAN.md step 11)
  const [known, setKnown] = useState<string[]>([]);
  useEffect(() => void window.cadrel.knownNames?.().then(setKnown, () => undefined), []);
  const [form, setForm] = useState({ displayName: '', email: '', penNames: '', bio: '', patreonUrl: '', patreonCta: '' });
  const [saved, setSaved] = useState(false);
  const [over, setOver] = useState(false);
  const loaded = useRef(false);

  const take = useCallback((v: UserView) => {
    setView(v);
    // Fill the form once; later updates from outside (a photo change) must not overwrite what is being typed.
    if (!loaded.current) {
      loaded.current = true;
      setForm({ displayName: v.profile.displayName, email: v.profile.email, penNames: v.profile.penNames.join(', '), bio: v.profile.bio, patreonUrl: v.profile.patreonUrl, patreonCta: v.profile.patreonCta });
    }
  }, []);

  useEffect(() => {
    void api.get().then(take, (e) => setError(clean(e)));
    return api.onChange(take);
  }, [take]);

  /** Runs a change and shows a refusal as text. */
  const run = async (job: () => Promise<UserView | null | void>) => {
    setError(null);
    try {
      const v = await job();
      if (v) setView(v);
      return true;
    } catch (e) {
      setError(clean(e));
      return false;
    }
  };

  const save = async () => {
    const ok = await run(() => api.update({ displayName: form.displayName, email: form.email, penNames: form.penNames.split(/[,\n]/).map((x) => x.trim()).filter(Boolean), bio: form.bio, patreonUrl: form.patreonUrl, patreonCta: form.patreonCta }));
    if (ok) {
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    }
  };

  const dirty = !!view && (
    form.displayName.trim() !== view.profile.displayName || form.email.trim() !== view.profile.email || form.penNames.split(/[,\n]/).map((x) => x.trim()).filter(Boolean).join(', ') !== view.profile.penNames.join(', ') || form.bio.trim() !== view.profile.bio || form.patreonUrl.trim() !== view.profile.patreonUrl || form.patreonCta.trim() !== view.profile.patreonCta);
  useSaveOnLeave(dirty, () => save());
  if (!view) return <p className="muted">{error ?? 'Loading…'}</p>;
  const p = view.profile;

  const problem = (a: Attachment) => view.problems.find((x) => x.id === a.id);

  const have = new Set(form.penNames.split(/[,\n]/).map((x) => x.trim().toLowerCase()));
  const others = known.filter((n) => !have.has(n.toLowerCase()));
  return (
    <div className="profile">
      {error && <div className="banner error" role="alert">{error} <button type="button" onClick={() => setError(null)}>Dismiss</button></div>}

      <section className="card" aria-labelledby="pf-you">
        <div className="profile-head">
          <Avatar size={72} onClick={() => void run(() => api.chooseAvatar())} />
          <div>
            <h3 id="pf-you">{view.name}</h3>
            <p className="muted small">{view.nameIsDefault ? 'Using your Windows user name until you set one below.' : 'This is the name on your notes, comments and approvals.'}</p>
          </div>
        </div>
        <form className="profile-form" noValidate onSubmit={(e) => (e.preventDefault(), void save())}>
          <label className="field">
            <span className="field-label">Name</span>
            <input value={form.displayName} maxLength={80} onChange={(e) => setForm({ ...form, displayName: e.target.value })} placeholder="Your name" />
          </label>
          <label className="field">
            <span className="field-label">Email</span>
            <input type="email" value={form.email} maxLength={200} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="you@example.com" />
            <span className="field-hint">Used to sign you in to a studio and to send you invitations. Never shown on notes.</span>
          </label>
          <label className="field">
            <span className="field-label">Pen names</span>
            <input value={form.penNames} onChange={(e) => setForm({ ...form, penNames: e.target.value })} placeholder="Separate with commas" />
          </label>
          {others.length > 0 && (
            <label className="field">
              <span className="field-label">Add a name the app already knows</span>
              <select value="" onChange={(e) => e.target.value && setForm({ ...form, penNames: [...form.penNames.split(/[,\n]/).map((x) => x.trim()).filter(Boolean), e.target.value].join(', ') })}>
                <option value="">Choose…</option>
                {others.map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
          )}
          <label className="field">
            <span className="field-label">About me</span>
            <textarea rows={4} value={form.bio} maxLength={2000} onChange={(e) => setForm({ ...form, bio: e.target.value })} placeholder="A short author bio, or how you like to write." />
          </label>
          <label className="field">
            <span className="field-label">Patreon link</span>
            <input value={form.patreonUrl} maxLength={300} onChange={(e) => setForm({ ...form, patreonUrl: e.target.value })} placeholder="https://www.patreon.com/yourname" />
          </label>
          <label className="field">
            <span className="field-label">Patreon call to action</span>
            <textarea rows={3} value={form.patreonCta} maxLength={600} onChange={(e) => setForm({ ...form, patreonCta: e.target.value })} placeholder="Read the next chapters early and help me write more." />
            <span className="field-hint">In Book Details → Back matter, switch on the Patreon page and this link and wording go at the end of the book.</span>
          </label>
          <div className="row">
            <button type="submit" className="primary" disabled={!dirty}>Save</button>
            {saved && <span role="status" className="muted">Saved</span>}
          </div>
        </form>
      </section>

      {p.assistantReads.length > 0 && (
        <section className="card" aria-labelledby="pf-ai">
          <h3 id="pf-ai">Opened by the AI assistant</h3>
          <p className="muted small">Through Cadrel’s AI connection the assistant can read the attached files you have not hidden from it. Every time it opens one, it is listed here.</p>
          <ul className="reads">
            {[...p.assistantReads].reverse().slice(0, 20).map((r, i) => (
              <li key={i} className="small"><strong>{r.by}</strong> opened {r.name} <span className="muted">· {new Date(r.at).toLocaleString()}</span></li>
            ))}
          </ul>
        </section>
      )}

      <section
        className={`card drop${over ? ' over' : ''}`}
        aria-labelledby="pf-files"
        onDragOver={(e) => (e.preventDefault(), setOver(true))}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          const files = [...e.dataTransfer.files];
          if (files.length) void run(() => api.attachDropped(files));
        }}
      >
        <div className="card-head">
          <h3 id="pf-files">Your files</h3>
          <button type="button" onClick={() => void run(() => api.attach())}>Attach files…</button>
        </div>
        <p className="muted small">A photo, an author bio, a signed contract, a tax form. They are copied into Cadrel; the originals stay where they are. Drop files here too, and Download saves a copy wherever you choose. Your photo is kept here as well: click your picture at the top to choose it.</p>
        {p.attachments.length === 0 ? (
          <p className="muted">Nothing attached yet.</p>
        ) : (
          <ul className="attachments">
            {p.attachments.map((a) => (
              <li key={a.id}>
                <div className="att-main">
                  <strong className="att-name">{a.name}</strong>
                  <span className="muted small">{formatBytes(a.size)} · added {new Date(a.addedAt).toLocaleDateString()}</span>
                  {p.avatarId === a.id && <span className="chip">your photo</span>}
                  {a.origin === 'assistant' && <span className="chip ai">added by AI</span>}
                  {problem(a) && <span className="warn small">{problem(a)!.problem === 'missing' ? 'the copy is missing' : 'the copy has changed'}</span>}
                </div>
                <input
                  className="att-note"
                  defaultValue={a.note}
                  maxLength={300}
                  placeholder="What is this for?"
                  aria-label={`Note on ${a.name}`}
                  onBlur={(e) => e.target.value.trim() !== a.note && void run(() => api.editAttachment(a.id, { note: e.target.value }))}
                />
                <div className="att-actions">
                  <button type="button" onClick={() => void run(() => api.open(a.id))}>Open</button>
                  <button type="button" onClick={() => void run(async () => void (await api.download(a.id)))}>Download</button>
                  <button type="button" onClick={() => void run(() => api.reveal(a.id))}>Show in folder</button>
                  <label className="inline small" title="Untick to hide this file from the AI assistant. A hidden file is not listed to it and cannot be opened by it.">
                    <input type="checkbox" checked={a.assistant} onChange={(e) => void run(() => api.editAttachment(a.id, { assistant: e.target.checked }))} /> AI can read
                  </label>
                  {IMAGE_MIME.test(a.mime) && (p.avatarId === a.id ? (
                    <button type="button" onClick={() => void run(() => api.setAvatar(null))}>Remove as photo</button>
                  ) : (
                    <button type="button" onClick={() => void run(() => api.setAvatar(a.id))}>Use as photo</button>
                  ))}
                  <button type="button" className="quiet" onClick={() => void run(() => api.removeAttachment(a.id))}>Remove</button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
