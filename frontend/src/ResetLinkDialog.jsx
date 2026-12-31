import { useEffect, useRef, useState } from "react";
import { api } from "./api";
import { Btn, Field, Note } from "./ui.jsx";

export default function ResetLinkDialog({ user, dismiss }) {
  const dialog = useRef(null);
  const linkField = useRef(null);
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => element.close();
  }, []);

  useEffect(() => {
    if (!link) return;
    const timer = setTimeout(() => {
      setLink("");
      setMessage("The link expired. Generate a new one if needed.");
    }, 30 * 60 * 1000);
    return () => clearTimeout(timer);
  }, [link]);

  async function generate(event) {
    event.preventDefault();
    if (busy) return;
    const input = event.currentTarget.elements.password;
    const password = input.value;
    input.value = "";
    setError(""); setMessage(""); setBusy(true);
    try {
      const result = await api("/super/users/" + user.id + "/reset-link", { password });
      setLink(result.link);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setMessage("Link copied. Share it privately with the account owner.");
    } catch {
      linkField.current?.select();
      setMessage("Copy the selected link manually.");
    }
  }

  return <dialog ref={dialog} className="reset-link-dialog" aria-labelledby="reset-link-heading"
    onCancel={event => { event.preventDefault(); if (!busy) dismiss(); }}>
    <h2 id="reset-link-heading">Reset password</h2>
    <p style={{overflowWrap:"anywhere"}}><strong>{user.name}</strong><br />{user.email}</p>
    {link ? <>
      <p>This link works once and expires in 30 minutes. Anyone who has it can change this account’s password.</p>
      <input ref={linkField} aria-label="Private reset link" readOnly value={link} onFocus={e => e.target.select()} />
      <Btn type="button" onClick={copy}>Copy link</Btn>
      {new URL(link).hostname === "localhost" && <p>Open this local link on this computer in a private window to keep your admin session separate.</p>}
    </> : <form onSubmit={generate}>
      <p>Generating a link replaces earlier reset links. The password stays the same until the link is used.</p>
      <Field label="Your Super Admin password" type="password" name="password" autoComplete="current-password" required disabled={busy}/>
      <Btn type="submit" disabled={busy}>{busy ? "Generating…" : "Generate reset link"}</Btn>
    </form>}
    <div role="status"><Note err={error} msg={message} /></div>
    <Btn type="button" ghost disabled={busy} onClick={dismiss}>{link ? "Done" : "Cancel"}</Btn>
  </dialog>;
}