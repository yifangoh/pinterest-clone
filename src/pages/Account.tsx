import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, Navigate, useLocation, useSearchParams } from "react-router";
import * as api from "../lib/api";
import { ago, forgetFeeds, refreshFeeds, useInstall, useLoad, useTitle } from "../lib/hooks";
import { prepareAvatar, removeFiles, upload } from "../lib/media";
import { useSession, useToast } from "../lib/session";
import { supabase } from "../lib/supabase";
import type { Notice, Profile } from "../lib/types";
import { Avatar, Empty, Field, LoadFailed, Thumb } from "../components/ui";

const USERNAME = /^[a-z0-9_]{3,20}$/;

/** Only follow links back into this app. */
const safeNext = (next: string | null) => (next && /^\/(?!\/|\\)/.test(next) ? next : "/");

export function AuthPage({ mode }: { mode: "join" | "login" }) {
  const joining = mode === "join";
  const { me } = useSession();
  const [params] = useSearchParams();
  const next = safeNext(params.get("next"));
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [username, setUsername] = useState("");
  const [errors, setErrors] = useState<{ email?: string; password?: string; username?: string; form?: string }>({});
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState("");
  useTitle(joining ? "Sign up" : "Log in");
  useEffect(() => setErrors({}), [mode]);

  if (me) return <Navigate to={next} replace />;

  if (sentTo) {
    return (
      <div className="auth">
        <h1>Check your email</h1>
        <p>
          We sent a link to <strong>{sentTo}</strong>. Open it to confirm the address, then log in here.
        </p>
        <Link className="button button-main button-big" to={`/login?next=${encodeURIComponent(next)}`} onClick={() => setSentTo("")}>
          Log in
        </Link>
      </div>
    );
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const found: typeof errors = {};
    const address = email.trim();
    const name = username.trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(address)) found.email = "Enter a full email address, like name@example.com.";
    if (joining && !USERNAME.test(name)) found.username = "Use 3 to 20 letters, numbers or underscores.";
    if (joining && password.length < 8) found.password = "Use at least 8 characters.";
    if (!password) found.password = "Enter your password.";
    setErrors(found);
    if (Object.keys(found).length) return;

    setBusy(true);
    try {
      if (joining) {
        if (await api.isUsernameTaken(name)) return setErrors({ username: "That username is taken. Try another." });
        const { data, error } = await supabase.auth.signUp({
          email: address,
          password,
          options: { data: { username: name, display_name: username.trim() }, emailRedirectTo: location.origin },
        });
        if (error) return setErrors(readAuthError(error));
        // No session means Supabase wants the address confirmed first.
        if (!data.session) setSentTo(address);
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email: address, password });
        if (error) return setErrors(readAuthError(error));
      }
    } catch (error) {
      setErrors({ form: api.explain(error, "That didn't go through. Try again.") });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth">
      <h1>{joining ? "Start a wall" : "Welcome back"}</h1>
      <form className="form" onSubmit={submit} noValidate>
        <Field label="Email" error={errors.email}>
          <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
        </Field>
        {joining && (
          <Field label="Username" error={errors.username} hint="Everyone sees this.">
            <input autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={20} value={username} onChange={(e) => setUsername(e.target.value)} />
          </Field>
        )}
        <Field label="Password" error={errors.password} hint={joining ? "At least 8 characters." : undefined}>
          <input type="password" autoComplete={joining ? "new-password" : "current-password"} maxLength={72} value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        {errors.form && <p className="field-error" role="alert">{errors.form}</p>}
        <button className="button button-main button-big" disabled={busy}>
          {busy ? "One moment" : joining ? "Sign up" : "Log in"}
        </button>
      </form>
      <p>
        {joining ? "Already have an account? " : "New here? "}
        <Link to={`/${joining ? "login" : "join"}?next=${encodeURIComponent(next)}`}>{joining ? "Log in" : "Sign up"}</Link>
      </p>
    </div>
  );
}

function readAuthError(error: { code?: string; message: string; status?: number }) {
  switch (error.code) {
    case "invalid_credentials":
      return { form: "That email and password don't match an account." };
    case "email_not_confirmed":
      return { form: "Confirm your email first. The link is in the message we sent when you signed up." };
    case "user_already_exists":
    case "email_exists":
      return { email: "That email already has an account. Log in instead." };
    case "weak_password":
      return { password: "That password is too easy to guess. Try a longer one." };
    case "email_address_invalid":
    case "email_address_not_authorized":
      return { email: "We can't send a confirmation to that address." };
    case "over_email_send_rate_limit":
    case "over_request_rate_limit":
      return { form: "Too many tries just now. Wait a few minutes and try again." };
    default:
      return { form: api.explain(error, "That didn't go through. Try again in a few minutes.") };
  }
}

/** Pages that need an account. */
export function SignedIn({ children }: { children: React.ReactNode }) {
  const { me, ready } = useSession();
  const location = useLocation();
  if (!ready) return <div className="page-loading" role="status" aria-label="Loading" />;
  if (!me) return <Navigate to={`/join?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  return <>{children}</>;
}

/* ---------------------------------------------------------------- activity */

const VERBS: Record<Notice["kind"], string> = {
  save: "saved",
  like: "liked",
  comment: "commented on",
  follow: "started following you",
};

export function Activity() {
  const { clearUnread } = useSession();
  const { data: notices, failed, retry } = useLoad(api.fetchNotices, []);
  useTitle("Activity");
  useEffect(() => {
    if (notices?.some((notice) => !notice.read_at)) api.markAllRead().then(clearUnread, () => {});
  }, [notices]);

  if (failed) return <LoadFailed what="Your activity" retry={retry} />;
  return (
    <div className="narrow">
      <h1 className="page-title">Activity</h1>
      {notices?.length === 0 && (
        <Empty title="Quiet so far">
          <p>When someone saves, likes or comments on your pins, or follows you, it shows up here.</p>
        </Empty>
      )}
      <ul className="notices">
        {notices?.map((notice) => (
          <li key={notice.id} className={notice.read_at ? "" : "is-new"}>
            <Link to={notice.pin ? `/pin/${notice.pin.id}` : `/u/${notice.actor.username}`}>
              <Avatar person={notice.actor} size={44} />
              <span>
                <strong>{notice.actor.display_name}</strong> {VERBS[notice.kind]} {notice.pin && notice.pin.title}
                <span className="quiet">{ago(notice.created_at)}</span>
              </span>
              {notice.pin && <Thumb cover={notice.pin} />}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ---------------------------------------------------------------- settings */

export function Settings() {
  const { me, email } = useSession();
  const notify = useToast();
  useTitle("Settings");
  return (
    <div className="narrow settings">
      <h1 className="page-title">Settings</h1>
      <ProfileForm me={me!} />
      <InstallSection />
      <PasswordForm />
      <section>
        <h2>Account</h2>
        <p>You're logged in as {email}.</p>
        <button
          type="button"
          className="button"
          onClick={async () => {
            await supabase.auth.signOut({ scope: "local" });
            forgetFeeds();
            notify("Logged out");
          }}
        >
          Log out
        </button>
      </section>
    </div>
  );
}

function ProfileForm({ me }: { me: Profile }) {
  const { setMe } = useSession();
  const notify = useToast();
  const picker = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(me.display_name);
  const [username, setUsername] = useState(me.username);
  const [bio, setBio] = useState(me.bio);
  const [errors, setErrors] = useState<{ name?: string; username?: string }>({});
  const [busy, setBusy] = useState(false);

  async function changePhoto(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    try {
      const path = await upload("avatars", me.id, crypto.randomUUID(), await prepareAvatar(file));
      const old = me.avatar_path;
      setMe(await api.updateProfile(me.id, { avatar_path: path }));
      if (old) removeFiles("avatars", [old]).catch(() => {});
      refreshFeeds();
      notify("Photo updated");
    } catch (error) {
      notify(error instanceof Error && /open that image/.test(error.message) ? error.message : api.explain(error, "The photo didn't upload. Try again."));
    }
    setBusy(false);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const handle = username.trim().toLowerCase();
    const found: typeof errors = {};
    if (!name.trim()) found.name = "Enter the name to show on your profile.";
    if (!USERNAME.test(handle)) found.username = "Use 3 to 20 letters, numbers or underscores.";
    setErrors(found);
    if (Object.keys(found).length) return;
    setBusy(true);
    try {
      setMe(await api.updateProfile(me.id, { display_name: name.trim(), username: handle, bio: bio.trim() }));
      refreshFeeds();
      notify("Profile saved");
    } catch (error) {
      if (error instanceof api.ApiError && error.code === "23505") setErrors({ username: "That username is taken. Try another." });
      else notify(api.explain(error, "Your profile didn't save. Try again."));
    }
    setBusy(false);
  }

  return (
    <section>
      <h2>Profile</h2>
      <div className="row photo-row">
        <Avatar person={me} size={72} />
        <button type="button" className="button" disabled={busy} onClick={() => picker.current!.click()}>
          Change photo
        </button>
        <input ref={picker} type="file" accept="image/*" hidden onChange={(e) => {
          changePhoto(e.target.files?.[0]);
          e.target.value = "";
        }} />
      </div>
      <form className="form" onSubmit={submit}>
        <Field label="Name" error={errors.name}>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={50} />
        </Field>
        <Field label="Username" error={errors.username}>
          <input value={username} onChange={(e) => setUsername(e.target.value)} maxLength={20} autoCapitalize="none" spellCheck={false} />
        </Field>
        <Field label="About you" hint="Optional">
          <textarea value={bio} onChange={(e) => setBio(e.target.value)} maxLength={240} rows={3} />
        </Field>
        <button className="button button-main" disabled={busy}>
          Save profile
        </button>
      </form>
    </section>
  );
}

function InstallSection() {
  const { installed, canInstall, install, isApple } = useInstall();
  if (installed) return null;
  return (
    <section>
      <h2>Install Washi</h2>
      {canInstall ? (
        <>
          <p>Put Washi on your home screen or desktop and open it like any other app.</p>
          <button type="button" className="button" onClick={install}>
            Install app
          </button>
        </>
      ) : isApple ? (
        <p>In Safari, open the Share menu and choose Add to Home Screen. On a Mac, choose Add to Dock.</p>
      ) : (
        <p>Open your browser's menu and choose Install app or Add to Home screen.</p>
      )}
    </section>
  );
}

function PasswordForm() {
  const notify = useToast();
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (password.length < 8) return setError("Use at least 8 characters.");
    setBusy(true);
    setError("");
    const { error } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (error) {
      setError(
        error.code === "same_password"
          ? "That's already your password."
          : error.code === "reauthentication_needed"
            ? "Log out and back in, then change it."
            : api.explain(error, "The password didn't change. Try again."),
      );
      return;
    }
    setPassword("");
    notify("Password changed");
  }

  return (
    <section>
      <h2>Password</h2>
      <form className="form" onSubmit={submit}>
        <Field label="New password" error={error}>
          <input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} maxLength={72} />
        </Field>
        <button className="button" disabled={busy}>
          Change password
        </button>
      </form>
    </section>
  );
}
